import { SeaTrails } from '../rendering/sea-trails';
import { EFFECT_KIND } from '../rendering/combat-effects';
import { airFacilityLevel } from '../game/air/bases';
import { growFloat32Buffer } from '../rendering/buffer-capacity';
import { queuedRouteSegments } from '../client/queued-orders';
import { drawOrderRoute, orderRoutePoints } from '../rendering/order-route';
import { ArmyOverlays } from '../rendering/army-overlays';
import { landMuzzlePosition, nextLandShot } from '../rendering/land-animation';
import { AudioManager } from '../audio/audio-manager';
import type { WorldRenderer } from '../renderer';
import { RemoteGameSession } from '../client/remote-session';
import { CombatEffectPool, effectDensityForDistance } from '../rendering/combat-effects';
import { buildArmyCompositionRows, buildArmyFormation, canPresentArtilleryFire, isShipKind, transportDesign } from '../rendering/army-map-presentation';
import { ArmyMotionInterpolator, type ArmyMotionSample, type ArmyPickEntry } from '../rendering/army-motion';
import { buildBattleAnchors, combatHuddleOffset, groupEngagedByFront } from '../rendering/combat-huddle';
import { MISSILE_RANGE } from '../game/strike';
import { NAVAL_CONTACT_RADIUS } from '../game/combat/constants';
import { AIR_PATROL_RADIUS } from '../game/air/state';
import type { VisionCircle } from '../rendering/campaign-fog';
import { wrapX, wrappedDeltaX, wrappedDistance } from '../game/geometry';
import type { Notify } from './notifications';
import type { Selection } from './selection';
import { createCombatFeedback } from './combat-feedback';
import { diplomacyRelation } from './diplomacy-presentation';
import { activeTreatyColors, diplomacyColor } from '../rendering/diplomacy';
import { SpatialIndex } from '../game/spatial-index';
import { relationKey } from '../game/game-state';
import { treatyHasArticle } from '../game/treaty-rules';
import { displayedPosition, displayedYaw, turnDelta } from '../rendering/exchange-pose';
import { firstActor, type ActorFrame } from '../rendering/visible-actor';
import { arrangeFlights, projectFlight } from './flight-presentation';
import { FlightTrails } from '../rendering/flight-trails';
import { FlightMotion, writeFlightPose } from '../rendering/flight-motion';
import { POSE_SIZE } from '../shaders/actor-support';
import { boardingOrder, crossingLegSeconds, deckRepresentative, dockShift, fittedDock, lashCargo, mooredCargo, passengerLeg, transported, writeGangway } from '../rendering/shore-convoy';
import { displayedVessel,type VesselLeg, transferProgress, shorePoint, type TransferSite } from '../rendering/shore-transfer';
import { MarchingColumn, representativeKeys } from '../rendering/marching-column';
import { cameraSubject } from '../rendering/follow-camera';
import { Suspension } from '../rendering/running-gear';
import { contactSize, GroundMotion, nearestClearSlot, type GroundPose } from '../rendering/ground-clearance';
import { Fieldworks, approachAmount, fieldSlot, isFoot, deploymentSeconds } from '../rendering/engagement-motion';
import { stoppedColumnOffset } from '../rendering/land-contact-formation';

const isEscort = (kind:number) => kind>=9 && kind<=12;

export function createArmyPresentation(
  session: RemoteGameSession,
  renderer: WorldRenderer,
  selection: Selection,
  audio: AudioManager,
  pushNotification: Notify,
) {
  const flightMotion = new FlightMotion();
  const flightTrails = new FlightTrails();
  const seaTrails = new SeaTrails();
  const fieldMotion=new GroundMotion();
  const columns=new Map<string,MarchingColumn>();
  const suspension=new Suspension();

  const fieldworks=new Fieldworks();
  const battleFacing=new Map<string,number>();
  const fought=new Set<string>();
  const combatEffects = new CombatEffectPool(320);
  let lastCombatCameraDistance = 3_000;

  let armyMarkerScratch: Float32Array = new Float32Array(28 * 1_024);
  let armyModelScratch: Float32Array = new Float32Array(16 * 4_096);
  const docks=new Map<string,{revision:number;anchor:{x:number;z:number};site:TransferSite|null;approach?:GroundPose}>();
  const lastVessels=new Map<string,VesselLeg>();
  const embarkationPiers = new Float32Array(256 * 16);
  const shoreProps=new Float32Array(256*16);
  let poses:Float32Array=new Float32Array(4096*POSE_SIZE);
  let designs:Float32Array=new Float32Array(4096);
  let meshDetails:Float32Array=new Float32Array(4096*2);
  const reactions=new Map<string,number>();
  const armyMotionInterpolator = new ArmyMotionInterpolator();
  /**
   * buildArmyFormation/buildArmyCompositionRows only depend on an army's troop
   * composition (unit types/counts/health), which changes far less often than
   * this function runs (every ~250-400ms marker sync, driven by position and
   * camera state that have nothing to do with composition) — rebuilding both
   * from scratch for every army on every sync was pure waste for a stack that
   * hasn't produced, lost, split or merged anything since the last sync.
   */
  const armyPresentationCache = new Map<string, {
    key: string;
    formation: ReturnType<typeof buildArmyFormation>;
    compositionRows: ReturnType<typeof buildArmyCompositionRows>;
  }>();
  function armyCompositionKey(groups: readonly { typeId: string; count: number; health: number; truck?: boolean }[]): string {
    let key = '';
    for (const group of groups) key += `${group.truck?"packed-":""}${group.typeId}:${group.count}:${group.health.toFixed(3)}|`;
    return key;
  }
  /** LineRecord (8 f32) per own-army route segment — see renderer.setOrderRoutes. */
  const routeScratch = new Float32Array(8 * 4_096);
  const artilleryTargetScratch = new Float32Array(8 * ArmyOverlays.ARTILLERY_TARGET_CAPACITY);

  function packRgb(hex: string): number {
    const value = Number.parseInt(hex.replace('#', ''), 16);
    if (!Number.isFinite(value)) return 0x888888;
    return value & 0xffffff;
  }

  /**
   * Nudges a foreign country's map colour toward red (at war) or blue (allied)
   * so an army's standing reads at a glance without losing which country it
   * belongs to — own armies and neutral-relation ones keep their plain colour.
   */
  function relationTintedColor(hex: string, relation: 'neutral' | 'allied' | 'war'): string {
    if (relation === 'neutral') return hex;
    const accent = relation === 'war' ? [214, 64, 48] : [66, 133, 244];
    const blend = 0.4;
    const value = Number.parseInt(hex.replace('#', ''), 16);
    if (!Number.isFinite(value)) return hex;
    const r = (value >> 16) & 0xff;
    const g = (value >> 8) & 0xff;
    const b = value & 0xff;
    const mix = (channel: number, target: number): number => Math.round(channel * (1 - blend) + target * blend);
    const packed = (mix(r, accent[0]) << 16) | (mix(g, accent[1]) << 8) | mix(b, accent[2]);
    return `#${packed.toString(16).padStart(6, '0')}`;
  }

  /** Deterministic 0..1 from a string — used for stable per-unit formation jitter. */
  function hashUnit(key: string): number {
    let h = 2166136261;
    for (let i = 0; i < key.length; i += 1) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 100000) / 100000;
  }

  /**
   * Rebuild the renderer's army-stack marker buffer from authoritative GameState,
   * fog-gated: own stacks always shown; foreign stacks only when in
   * contact/vision; hidden stacks omitted entirely.
   */
  const armyPickScratch: ArmyPickEntry[] = [];
  const previousArmyModelPositions = new Map<string, { x: number; z: number }>();
  /** Last rendered facing per army, so the column turns a road corner over a
   *  second or so instead of snapping when the server shifts the leading node. */
  const previousArmyHeading = new Map<string, number>();

  /** Shortest-arc step from `from` toward `to` (radians), covering `frac` of the gap. */
  function dampAngle(from: number, to: number, frac: number): number {
    let delta = to - from;
    delta -= Math.PI * 2 * Math.round(delta / (Math.PI * 2));
    return from + delta * frac;
  }

  /**
   * Facing for a marching column: a point a short way ahead along the actual road
   * polyline (not the far destination), so the heading already eases toward the
   * next leg before the army reaches a bend. Falls back to the straight-line
   * bearing to the order target. `worldW` handles the x-seam.
   */
  function routeLookaheadHeading(
    route: ReadonlyArray<{ x: number; z: number }> | undefined,
    order: { x: number; z: number } | null | undefined,
    fromX: number, fromZ: number, worldW: number,
  ): number | null {
    const unwrap = (dx: number): number => {
      if (!worldW) return dx;
      if (dx > worldW / 2) return dx - worldW;
      if (dx < -worldW / 2) return dx + worldW;
      return dx;
    };
    if (route && route.length >= 2) {
      const LOOKAHEAD = 16;
      let travelled = 0;
      let px = route[0].x;
      let pz = route[0].z;
      for (let i = 1; i < route.length; i += 1) {
        const dx = unwrap(route[i].x - px);
        const dz = route[i].z - pz;
        const segLen = Math.hypot(dx, dz) || 1;
        if (travelled + segLen >= LOOKAHEAD || i === route.length - 1) {
          const need = Math.min(1, (LOOKAHEAD - travelled) / segLen);
          const aimX = px + dx * need;
          const aimZ = pz + dz * need;
          return Math.atan2(unwrap(aimX - fromX), -(aimZ - fromZ));
        }
        travelled += segLen;
        px += dx;
        pz += dz;
      }
    }
    if (order) return Math.atan2(unwrap(order.x - fromX), -(order.z - fromZ));
    return null;
  }

  function syncArmyMarkers(
    session: RemoteGameSession, renderer: WorldRenderer,
  ): void {
    const { selectedArmyIds, selectedProvinceId, targetingMode } = selection;
    let cursor = 0;
    let count = 0;
    let modelCursor = 0;
    let modelCount = 0;
    let trailBudget = 16;
    let routeCursor = 0;
    let routeCount = 0;
    let propCount=0;
    const activeAirTrails = new Set<string>();
    const activeDocks=new Set<string>();
    let pierCount = 0;
    const prop=(values:number[])=>{
      if(propCount<256){shoreProps.fill(0,propCount*16,(propCount+1)*16);shoreProps.set(values,propCount++*16);}
    };
    for(const id of docks.keys()){
      const owner=session.state.armies[id];
      if(owner?.contact!=='visible'||!owner.navalPhase)docks.delete(id);
    }
    fieldMotion.beginSync();
    const motionNow = session.serverNow();
    const worldWidth = renderer.manifest?.world.width ?? 0;
    const routeWidth = renderer.manifest?.world.wrapX ? worldWidth : 0;
    const activeArmyIds = new Set<string>();
    const visibleColumns = new Set<string>();
    const activeModelKeys = new Set<string>();
    let selectedCenter: ArmyMotionSample | undefined;
    armyPickScratch.length = 0;

    function writeRangeRing(
      x: number, z: number, radius: number,
      motion: { targetX: number; targetZ: number; remainingMs: number } | undefined,
      dotted: boolean,
    ): void {
      armyMarkerScratch = growFloat32Buffer(armyMarkerScratch, cursor + 28);
      armyMarkerScratch.fill(0, cursor, cursor + 28);
      armyMarkerScratch[cursor] = x;
      armyMarkerScratch[cursor + 1] = z;
      armyMarkerScratch[cursor + 3] = 3;
      armyMarkerScratch[cursor + 4] = radius;
      armyMarkerScratch[cursor + 5] = dotted ? 1 : 0;
      if (motion) {
        armyMarkerScratch[cursor + 24] = motion.targetX;
        armyMarkerScratch[cursor + 25] = motion.targetZ;
        armyMarkerScratch[cursor + 26] = motion.remainingMs / 1_000;
      }
      cursor += 28;
      count += 1;
    }

    // F2: past a far-zoom threshold, friendly stacks whose markers visually
    // overlap pile into an unreadable blob. Greedily merge any stack within one
    // marker-width (in world units at this zoom) of an already-kept
    // representative; the rest fold their strength into its badge. Individual
    // markers return on zoom-in, or when the selected army is in the group.
    const clusterSuppressed = new Set<string>();
    const clusterAggregate = new Map<string, number>();
    const clusterDistance = renderer.camera.distance;
    if (clusterDistance > 3_800) {
      // ~ one on-screen marker width, in world units (camera px->world ~ dist*0.00145).
      const mergeRadius = clusterDistance * 0.11;
      const mergeRadiusSq = mergeRadius * mergeRadius;
      const own = Object.values(session.state.armies)
        .filter((a) => a.own && a.contact === 'visible');
      // Bucket representatives into a grid sized to the merge radius so each new
      // stack only checks its own + neighbouring cells instead of every
      // representative found so far — was O(n^2) against every own army with a
      // large campaign (a full-map strategic zoom with hundreds of stacks made
      // this the dominant cost of every marker sync).
      const cellSize = Math.max(1, mergeRadius);
      const cellKey = (x: number, z: number): string => `${Math.floor(x / cellSize)}:${Math.floor(z / cellSize)}`;
      const grid = new Map<string, string[]>(); // cell key -> representative ids
      const groupsByRep = new Map<string, string[]>(); // representative id -> member ids
      for (const a of own) {
        const cx = Math.floor(a.x / cellSize);
        const cz = Math.floor(a.z / cellSize);
        let joinedRep: string | undefined;
        for (let dx = -1; dx <= 1 && !joinedRep; dx += 1) {
          for (let dz = -1; dz <= 1; dz += 1) {
            const reps = grid.get(`${cx + dx}:${cz + dz}`);
            if (!reps) continue;
            for (const repId of reps) {
              const rep = session.state.armies[repId];
              if (rep && (rep.x - a.x) ** 2 + (rep.z - a.z) ** 2 <= mergeRadiusSq) { joinedRep = repId; break; }
            }
            if (joinedRep) break;
          }
        }
        if (joinedRep) {
          groupsByRep.get(joinedRep)!.push(a.id);
        } else {
          groupsByRep.set(a.id, [a.id]);
          const key = cellKey(a.x, a.z);
          const bucket = grid.get(key);
          if (bucket) bucket.push(a.id); else grid.set(key, [a.id]);
        }
      }
      for (const ids of groupsByRep.values()) {
        if (ids.length < 2 || ids.some(id => selectedArmyIds.has(id))) continue;
        let repId = ids[0];
        let repCount = -1;
        let sum = 0;
        for (const id of ids) {
          const c = session.state.armies[id]?.composition?.unitCount ?? 0;
          sum += c;
          if (c > repCount) { repCount = c; repId = id; }
        }
        for (const id of ids) if (id !== repId) clusterSuppressed.add(id);
        clusterAggregate.set(repId, sum);
      }
    }

    // Close land combat holds its physical position. The huddle is still useful for fleets.
    const battleAnchors = buildBattleAnchors(groupEngagedByFront(
      Object.values(session.state.armies)
        .filter((a) => a.status === 'engaged' && a.composition?.domain === 'naval')
        .map((a) => ({
          id: a.id, x: a.x, z: a.z, ownerCountryId: a.ownerCountryId,
          frontIds: (a.battleFronts ?? []).map((f) => f.id),
        })), worldWidth,
    ));

    landCombatVisuals.clear();
    const allArmies = Object.values(session.state.armies);
    const squadrons = arrangeFlights(allArmies, renderer);
    const armies = selectedArmyIds.size === 0 ? allArmies : [
      ...[...selectedArmyIds].flatMap(id => session.state.armies[id] ? [session.state.armies[id]] : []),
      ...allArmies.filter(army => !selectedArmyIds.has(army.id)),
    ];
    // Selection order can change the draw order. Berth priority follows the
    // observed start of the operation, so reconnecting recreates the same queue.
    const transfers=allArmies.filter(army=>army.contact==='visible' && army.navalPhase?.kind===army.status
      && renderer.camera.distance<1900 && renderer.isWorldPointVisible(army.x,army.z,300));
    const started=(army:typeof transfers[number])=>{
      const phase=army.navalPhase!;
      return phase.sampledAtEpochMs+phase.remainingMs-phase.durationMs;
    };
    transfers.sort((a,b)=>Math.round(started(a)/1000)-Math.round(started(b)/1000)||a.id.localeCompare(b.id));
    for(const army of transfers){
      const existing=docks.get(army.id);
      if(existing && existing.revision===renderer.sceneryRevision && wrappedDistance(existing.anchor.x,existing.anchor.z,army.x,army.z,worldWidth)<=10)continue;
      const occupied=Array.from(docks.entries()).flatMap(([id,d])=>id!==army.id&&d.site?[d.site.berth]:[]);
      const site=renderer.transferSite(army.x,army.z,occupied);
      const underway=lastVessels.get(army.id);
      const approach=army.navalPhase?.kind==='disembarking' && underway && renderer.unitAnimationTime-underway.at<1.6
        ? displayedVessel(underway,renderer.unitAnimationTime,worldWidth):undefined;
      docks.set(army.id,{revision:renderer.sceneryRevision,anchor:{x:army.x,z:army.z},site,approach});
    }
    const treaties = session.state.diplomacy?.treaties ?? [];
    const treatyColors = activeTreatyColors(treaties, session.playerCountryId);
    const ceasefirePairs = new Set(treaties.filter(treaty => treaty.status === 'active' && treatyHasArticle(treaty, 'ceasefire'))
      .map(treaty => relationKey(treaty.fromCountryId, treaty.toCountryId)));
    const landPositions = new SpatialIndex(armies.filter((army) => army.contact==='visible' && army.composition && army.composition.domain !== 'naval' && !['airborne','grounded'].includes(army.composition.airMode ?? '') && army.status!=='retreating'
      && !['atSea', 'embarking', 'disembarking'].includes(army.status)), worldWidth);
    const displayedPositions = new Map<string, { x: number; z: number }>();
    const visionCountries = session.state.visionCountryIds;
    const visionCircles: VisionCircle[] = [];
    for (const army of armies) {
      const selected = selectedArmyIds.has(army.id);
      const vision = visionCountries && army.vision ? { x: army.x, z: army.z, ...army.vision } : undefined;
      if (vision) visionCircles.push(vision);
      const identified = army.contact === 'visible';
      const relation = army.own ? 'neutral' : diplomacyRelation(session, army.ownerCountryId);
      const modelColor = army.own ? army.ownerColor : relationTintedColor(army.ownerColor, relation);
      let markerColor = packRgb(army.ownerColor);
      if (!army.own) {
        const [r, g, b] = diplomacyColor(army.ownerCountryId, session.playerCountryId, relation, treatyColors.get(army.ownerCountryId));
        markerColor = (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255);
      }
      activeArmyIds.add(army.id);
      if (clusterSuppressed.has(army.id)
        && !(army.own && (army.moveOrder || army.suspendedOrder))) continue;
      const moveRoute = army.moveRoute?.length
        ? army.moveRoute
        : renderer.expandRoadRoute(army.moveRoadRoute, army.x, army.z);
      const wait = army.own ? army.movementDelay?.wait : undefined;
      const waiting = wait !== undefined && wait.resumeAtEpochMs > motionNow;
      const armyMotionRaw = armyMotionInterpolator.sample(
        army.id,
        army.x,
        army.z,
        !wait && army.motion ? { ...army.motion, verifiedRoute:moveRoute } : undefined,
        motionNow,
        renderer.manifest?.world.width ?? 0,
        wait ? undefined : session.state.timeline,
      );
      if (vision) {
        vision.x = armyMotionRaw.x;
        vision.z = armyMotionRaw.z;
      }
      if (selected && selectedArmyIds.size === 1) selectedCenter = armyMotionRaw;
      const battleAnchor = army.status === 'engaged' ? battleAnchors.get(army.id) : undefined;
      const huddle = battleAnchor ? combatHuddleOffset({ x: army.x, z: army.z }, battleAnchor, undefined, undefined, worldWidth) : null;
      // Nudge the displayed x/z (and the in-flight motion target, so a stack
      // still easing toward a waypoint when combat starts doesn't un-huddle
      // mid-ease) toward the shared battle anchor. remainingMs is untouched.
      const armyMotion = huddle && (huddle.x !== 0 || huddle.z !== 0)
        ? {
            ...armyMotionRaw,
            x: armyMotionRaw.x + huddle.x,
            z: armyMotionRaw.z + huddle.z,
            targetX: armyMotionRaw.targetX + huddle.x,
            targetZ: armyMotionRaw.targetZ + huddle.z,
          }
        : { ...armyMotionRaw };
      const phaseInfo=identified && army.navalPhase?.kind===army.status ? army.navalPhase : undefined;
      const reservation=phaseInfo?docks.get(army.id):undefined;
      const site=reservation?.site,arrival=reservation?.approach;
      if(reservation)activeDocks.add(army.id);
      const progress=phaseInfo?transferProgress(phaseInfo,motionNow):0;
      const unloading=phaseInfo?.kind==='disembarking';
      const crossing = site && phaseInfo ? { site, level: army.composition?.transport?.level ?? 0,
        duration: phaseInfo.durationMs, progress, unloading, now: renderer.unitAnimationTime } : undefined;
      if(site && crossing){
        const marker=shorePoint(site,site.length*.4,0);
        Object.assign(armyMotion,marker,{targetX:marker.x,targetZ:marker.z,remainingMs:0});
        if(selected && selectedArmyIds.size===1)selectedCenter=armyMotion;
        if (pierCount < 256) writeGangway(embarkationPiers, pierCount++, crossing);
      }
      const squadron = squadrons.get(army.id);
      const sortie = squadron && projectFlight(flightMotion,army,squadron,renderer,armyMotionRaw,motionNow,
        hashUnit(army.id),routeWidth,previousArmyHeading.get(army.id));
      if (sortie) {
        Object.assign(armyMotion,sortie.marker);
        if (selected && selectedArmyIds.size === 1) selectedCenter = armyMotion;
      }
      displayedPositions.set(army.id, armyMotion);

      const destination = army.moveOrder ?? army.suspendedOrder;
      if (army.own && destination && routeCount < 4_096) {
        const color = (army.moveIntent ?? army.suspendedOrder?.intent) === 'attack' ? 1 : 0;
        const retreat = army.status === 'retreating' ? 1 : 0;
        const dimmed = !selected || !army.moveOrder;
        const points = orderRoutePoints(armyMotion, moveRoute, routeWidth);
        drawOrderRoute(points, routeWidth, !dimmed, (ax, az, bx, bz, arrow, fraction) => {
          if (routeCount >= 4_096) return;
          routeScratch.set([ax, az, bx, bz, color, fraction, retreat, arrow + (dimmed ? 2 : 0)], routeCursor);
          routeCursor += 8;
          routeCount += 1;
        });
      }
      if (selected) {
        for (const line of queuedRouteSegments(army, session.state.armies, worldWidth)) {
          if (routeCount >= 4096) break;
          routeScratch.set([line.from.x,line.from.z,line.to.x,line.to.z,line.attack ? 1 : 0,0.45,0,3],routeCursor);
          routeCursor += 8; routeCount++;
        }
      }
      if (clusterSuppressed.has(army.id)) continue;
      armyMarkerScratch = growFloat32Buffer(armyMarkerScratch, cursor + 28);
      let formation: ReturnType<typeof buildArmyFormation> = [];
      let passengerDesign: typeof formation[number] | undefined;
      let compositionRows: ReturnType<typeof buildArmyCompositionRows> = [];
      if (identified) {
        const comp = army.composition;
        const convoy = army.status === 'atSea' ? comp?.transport : undefined;
        const cargo = new Set(convoy?.cargo.map(group => group.typeId));
        const groups = (comp?.groups ?? []).filter(group => !cargo.has(group.typeId))
          .map(group => unloading ? transported(group) : group);
        if (convoy) groups.push({ typeId: transportDesign(convoy.level).id, count: convoy.shipCount, health: convoy.health });
        const key = armyCompositionKey(groups);
        const cached = armyPresentationCache.get(army.id);
        if (cached && cached.key === key) {
          formation = cached.formation;
          compositionRows = cached.compositionRows;
        } else {
          formation = squadron?.row ?? buildArmyFormation(groups);
          compositionRows = buildArmyCompositionRows(groups);
          armyPresentationCache.set(army.id, { key, formation, compositionRows });
        }
        // A convoy uses one hull representative while escort families keep their own slots.
        if(convoy){
          const manifest=(comp?.groups ?? []).filter(group=>cargo.has(group.typeId)).map(transported);
          passengerDesign=deckRepresentative(buildArmyFormation(manifest));
          const lead=formation.findIndex(g=>g.kind===5);
          formation=formation.filter((g,i)=>g.kind!==5 || i===lead);
        }
        if(site && formation.length && phaseInfo){
          formation=[...boardingOrder(formation),{kind:5,design:transportDesign(comp?.transport?.level),count:1,health:army.composition?.health??1}];
        }
      }
      armyMarkerScratch.fill(0, cursor, cursor + 28);
      armyMarkerScratch[cursor] = armyMotion.x;
      armyMarkerScratch[cursor + 1] = armyMotion.z;
      armyMarkerScratch[cursor + 2] = markerColor;
      armyMarkerScratch[cursor + 3] = identified ? 1 : 2;
      // Contact markers render as '?'; don't ship the real strength/health.
      const clusterSum = clusterAggregate.get(army.id);
      armyMarkerScratch[cursor + 4] = clusterSum ?? (identified ? army.composition?.unitCount ?? 0 : 0);
      armyMarkerScratch[cursor + 5] = identified ? army.composition?.health ?? 0 : 0;
      // Marker flags: bit 0 selected, bit 1 engaged, bit 2 cluster, bit 3 waiting, bit 4 foreign tint.
      armyMarkerScratch[cursor + 6] = (selected ? 1 : 0)
        | (army.status === 'engaged' ? 2 : 0)
        | (clusterSum !== undefined ? 4 : 0)
        | (waiting ? 8 : 0)
        | (army.own ? 0 : 16);
      armyMarkerScratch[cursor + 7] = Math.min(6, compositionRows.length);
      for (let row = 0; row < 6; row += 1) {
        const lane = row < 4 ? row : row - 4;
        const countBase = row < 4 ? cursor + 8 : cursor + 12;
        const kindBase = row < 4 ? cursor + 16 : cursor + 20;
        armyMarkerScratch[countBase + lane] = compositionRows[row]?.count ?? 0;
        armyMarkerScratch[kindBase + lane] = compositionRows[row]?.kind ?? -1;
      }
      armyMarkerScratch[cursor + 24] = armyMotion.targetX;
      armyMarkerScratch[cursor + 25] = armyMotion.targetZ;
      armyMarkerScratch[cursor + 26] = armyMotion.remainingMs / 1_000;
      armyMarkerScratch[cursor + 27] = 0;
      cursor += 28;
      count += 1;
      armyPickScratch.push({
        id: army.id, x: armyMotion.x, z: armyMotion.z,
        targetX: armyMotion.targetX, targetZ: armyMotion.targetZ,
        remainingMs: armyMotion.remainingMs,
      });

      if (identified && selected && army.artillery
        && (army.composition?.domain !== 'naval' || army.artillery.range > NAVAL_CONTACT_RADIUS)) {
        writeRangeRing(armyMotion.x, armyMotion.z, army.artillery.range, armyMotion, false);
        if (army.moveOrder) {
          writeRangeRing(army.moveOrder.x, army.moveOrder.z, army.artillery.range, undefined, true);
        }
      }
      if (identified && selected && army.composition?.antiAirRange) {
        writeRangeRing(armyMotion.x, armyMotion.z, army.composition.antiAirRange, armyMotion, true);
      }
      if (identified && selected && army.air?.home && army.composition?.airMode !== 'truck') {
        writeRangeRing(army.air.home.x, army.air.home.z, army.air.radius, undefined, targetingMode === 'patrol');
        if (army.air.patrolCenter) {
          writeRangeRing(army.air.patrolCenter.x, army.air.patrolCenter.z, AIR_PATROL_RADIUS, undefined, true);
        }
      }
      if (identified && formation.length) {
        const firstModelCursor=modelCursor;
        const target = army.moveOrder;
        const marching = !wait && army.status !== 'engaged' && (Boolean(target) || army.status==='moving' || army.status==='retreating');
        // Head along the actual first leg of the authoritative road route (own
        // armies only) so the column sits on the road even where it bends;
        // fall back to a straight line at the destination.
        const route = moveRoute?.length ? moveRoute : army.motion?.route;
        const worldW = renderer.manifest?.world.width ?? 0;
        const previousHeading = previousArmyHeading.get(army.id);
        // A stopped army keeps its last facing; a marching one aims a little way
        // along the road and eases toward it, so corners are a turn, not a snap.
        const observed=landBombardmentTargets.get(army.id);
        const rangedTargetId=army.own && army.artillery?.targetArmyId ? army.artillery.targetArmyId
          : observed && !observed.air && Date.now()-observed.at<10000 ? observed.target : undefined;
        const rangedCandidate=rangedTargetId ? session.state.armies[rangedTargetId] : undefined;
        const navalPulse=army.composition?.domain==='naval' && !!observed && observed.target===rangedTargetId && Date.now()-observed.at<2200;
        const rangedTarget=rangedCandidate?.contact==='visible' && (navalPulse || canPresentArtilleryFire(army, rangedCandidate, worldWidth))
          && (!army.own || diplomacyRelation(session,rangedCandidate.ownerCountryId)==='war') ? rangedCandidate : undefined;
        const aircraft = army.composition?.airMode === 'grounded' || army.composition?.airMode === 'airborne';
        const land = !aircraft && army.composition?.domain !== 'naval' && army.status !== 'atSea';
        const closeCombat = land && army.status === 'engaged';
        const opponent = army.status === 'engaged' ? armies.find((other) =>
          other.contact==='visible' && other.ownerCountryId !== army.ownerCountryId
          && other.battleFronts?.some((front) => army.battleFronts?.some((own) => own.id === front.id)))
          : rangedTarget;
        const opponentAnchor = opponent ? battleAnchors.get(opponent.id) : undefined;
        const opponentHuddle = opponent && opponentAnchor ? combatHuddleOffset(opponent, opponentAnchor, undefined, undefined, worldWidth) : { x: 0, z: 0 };
        let opponentDx = opponent ? opponent.x + opponentHuddle.x - armyMotion.x : 0;
        if (worldW) opponentDx -= Math.round(opponentDx / worldW) * worldW;
        const opponentDz = opponent ? opponent.z + opponentHuddle.z - armyMotion.z : 0;
        const observedTarget=target??(army.motion && {x:army.motion.targetX,z:army.motion.targetZ});
        let desiredHeading = routeLookaheadHeading(route, observedTarget, armyMotion.x, armyMotion.z, worldW) ?? previousHeading ?? 0;
        if (opponent && !(marching && army.composition?.domain==='naval')) {
          desiredHeading = Math.hypot(opponentDx, opponentDz) < .001
            ? (army.id < opponent.id ? 0 : Math.PI) : Math.atan2(opponentDx, -opponentDz);
        }
        let contactDistance=Infinity;
        let contactAhead=0;
        if(land && army.status!=='retreating' && !['embarking','disembarking'].includes(army.status)){
          for(const other of landPositions.query(armyMotion.x,armyMotion.z,46)){
            if(other.ownerCountryId===army.ownerCountryId || (!marching && other.status!=='moving' && !other.moveOrder && !closeCombat))continue;
            const key=relationKey(army.ownerCountryId,other.ownerCountryId);
            if(session.state.relations[key]!=='war'||ceasefirePairs.has(key))continue;
            const dx=wrappedDeltaX(armyMotion.x,other.x,worldW),dz=other.z-armyMotion.z;
            const distance=Math.hypot(dx,dz),ahead=dx*Math.sin(desiredHeading)-dz*Math.cos(desiredHeading);
            if(distance>=contactDistance || (marching && (ahead<0 || ahead<distance*.66)))continue;
            if(!marching && !closeCombat && other.moveOrder){
              const hx=wrappedDeltaX(other.x,other.moveOrder.x,worldW),hz=other.moveOrder.z-other.z;
              if(hx*dx+hz*dz>=0)continue;
            }
            contactDistance=distance;
            contactAhead=marching ? (other.moveOrder || other.status==='moving' ? distance*.5 : distance) : 0;
            if(distance>3)desiredHeading=Math.atan2(dx,-dz);
          }
        }
        if(closeCombat){
          desiredHeading=battleFacing.get(army.id)??desiredHeading;
          battleFacing.set(army.id,desiredHeading);fought.add(army.id);
        } else if(Number.isFinite(contactDistance))battleFacing.set(army.id,desiredHeading);
        else battleFacing.delete(army.id);
        if(army.status==='retreating'||marching)fought.delete(army.id);
        const front=army.battleFronts?.[0];
        const pressure=closeCombat && front && front.friendlyBaselineHp>0 && front.enemyBaselineHp>0
          ? Math.max(-1,Math.min(1,front.friendlyHp/front.friendlyBaselineHp-front.enemyHp/front.enemyBaselineHp))*8 : 0;
        const spread=closeCombat?1:approachAmount(contactDistance);
        const heading = previousHeading === undefined
          ? desiredHeading
          : dampAngle(previousHeading, desiredHeading, marching ? 0.4 : 0.25);
        previousArmyHeading.set(army.id, heading);
        const formationHeading = closeCombat ? desiredHeading : heading;
        const forwardX = Math.sin(formationHeading);
        const forwardZ = -Math.cos(formationHeading);
        const rightX = Math.cos(formationHeading);
        const rightZ = Math.sin(formationHeading);
        const stoppingAt = land && !spread && marching && target && wrappedDistance(armyMotion.x, armyMotion.z, target.x, target.z, worldW) < 28
          ? target : undefined;
        let road:MarchingColumn|undefined;
        if(land && marching){
          road=columns.get(army.id)??new MarchingColumn();
          columns.set(army.id,road);
          visibleColumns.add(army.id);
          road.update(armyMotion,route??[],desiredHeading,worldW);
        } else columns.delete(army.id);
        const keys=representativeKeys(army.id,formation);
        const march=road?.layout(formation,keys,key=>fieldMotion.current(key,renderer.unitAnimationTime),
          armyMotion,routeWidth,desiredHeading,army.status==='retreating',renderer.unitAnimationTime);
        const restSlots: ReadonlyArray<readonly [number, number]> = [
          [-5, 4.5], [5, 4.5], [-5, -5], [5, -5], [-15, 4.5], [15, 4.5], [-15, -5], [15, -5],
        ];
        let along=13.5;
        const assigned:Array<{x:number;z:number;radius:number}>=[];
        const jitterR = marching ? 0.9 : 1.9;
        const jitterF = marching ? 2.8 : 2.2;
        const province=renderer.provinceIdAtWorld(armyMotion.x,armyMotion.z);
        const rally=land && !closeCombat && !marching && fought.has(army.id) &&
          session.state.provinceOwners[province]===army.ownerCountryId ? renderer.provinceCenter(province) : null;
        const capacity = modelCount + formation.length + (passengerDesign ? 1 : 0);
        const waitingPassengers=crossing ? formation.filter(g=>g.kind!==5 && !isEscort(g.kind)) : undefined;
        const passengers=waitingPassengers?.length??0;
        if(crossing && waitingPassengers && renderer.camera.distance<380) {
          const cart=dockShift(crossing,waitingPassengers);
          if(cart)prop(cart);
        }
        const ferry=crossing && formation.find(g=>g.kind===5);
        const vessel=crossing && ferry ? fittedDock(crossing,arrival,routeWidth,
          (leg,anchor,direction)=>renderer.placeNavalModel(5,leg,anchor,direction,ferry.design)) : undefined;
        let passenger=0;
        armyModelScratch = growFloat32Buffer(armyModelScratch, capacity * 16);
        meshDetails=growFloat32Buffer(meshDetails,2*capacity);
        designs=growFloat32Buffer(designs,capacity);
        poses=growFloat32Buffer(poses,capacity*POSE_SIZE);
        poses.fill(0,modelCount*POSE_SIZE,capacity*POSE_SIZE);
        for (let index = 0; index < formation.length; index += 1) {
          const group = formation[index];
          const { key:modelKey,ordinal }=keys[index];
          const slot=march?.[index];
          const phase=hashUnit(modelKey);
          if(index)along-=9;
          const [restR,restF]=restSlots[index%restSlots.length];
          const [slotR,slotF]=slot?[slot.right,slot.along]:formation.length===1?[0,0]:marching?[index%3===0?0:index%3===1?-.3:.3,along]
            :[restR,restF-19*Math.floor(index/restSlots.length)];
          const [fieldR,fieldF]=fieldSlot(index,group.kind,phase);
          const jr = (hashUnit(modelKey+':r') - 0.5) * (slot ? isFoot(group.kind) ? .34 : .18 : jitterR);
          const jf = (hashUnit(modelKey+':f') - 0.5) * (slot ? .69 : jitterF);
          const lane=slotR*(land?1:3)+jr;
          const right=lane+(fieldR-lane)*spread;
          const forward=slotF*(land?1:4)+jf;
          const startOffset = stoppingAt ? stoppedColumnOffset(armyMotion, stoppingAt, forwardX, forwardZ, forward, index, group.kind, worldW,slot?.stop) : forward;
          const motionTarget = { x: armyMotion.targetX, z: armyMotion.targetZ };
          const endOffset = stoppingAt ? stoppedColumnOffset(motionTarget, stoppingAt, forwardX, forwardZ, forward, index, group.kind, worldW,slot?.stop) : forward;
          // Foot representatives can arrive at their field position before their center.
          // Vehicles shed the column lead progressively; their center catches up with the nose.
          const contactOffset=closeCombat?fieldF+pressure:isFoot(group.kind)?Math.min(forward,contactAhead+fieldF):Math.min(0,fieldF);
          const offset=(v:number)=>v+(contactOffset-v)*spread;
          let x=armyMotion.x+rightX*right+forwardX*offset(startOffset);
          let z=armyMotion.z+rightZ*right+forwardZ*offset(startOffset);
          let targetX=motionTarget.x+rightX*right+forwardX*offset(endOffset);
          let targetZ=motionTarget.z+rightZ*right+forwardZ*offset(endOffset);
          let legSeconds=armyMotion.remainingMs/1000;
          let placing=false, traversing=false;
          let modelHeading=heading,fromHeading=previousHeading??heading;
          const handling=!!crossing && !isEscort(group.kind);
          const flight = sortie?.legs[index];
          if (flight) {
            writeFlightPose(poses, modelCount, flight);
            x = flight.start.x; z = flight.start.z;
            targetX = flight.end.x; targetZ = flight.end.z;
            legSeconds = flight.duration;
            if(renderer.camera.distance<380 && renderer.isWorldPointVisible(x,z,54)){
              flightTrails.follow(modelKey,flight,group.design.index,group.health);
              activeAirTrails.add(modelKey);
            }
            fromHeading = flight.start.heading; modelHeading = flight.end.heading;
            traversing = Math.hypot(targetX-x,targetZ-z) > .018 || flight.end.flying > .01;
            armyPickScratch.push({ id: army.id,x,z,targetX,targetZ,remainingMs: legSeconds*1000,
              y: flight.start.y + flight.start.size, targetY: flight.end.y + flight.end.size });
          } else if(crossing && handling){
            const { site, now } = crossing;
            legSeconds = crossingLegSeconds(crossing);
            const tied=!!vessel && group.kind!==5 && passenger===passengers-1 && mooredCargo(crossing,vessel);
            if(vessel && (group.kind===5 || tied)){
              const { start, end }=vessel;
              x=start.x;z=start.z;targetX=end.x;targetZ=end.z;
              fromHeading=start.heading;modelHeading=end.heading;
              if(tied) {
                passenger++;
                lashCargo(poses,modelCount,crossing.level);
              } else lastVessels.set(army.id, { x, z, endX: targetX, endZ: targetZ, heading: fromHeading,
                turnTo: modelHeading, at: now, duration: legSeconds });
            } else {
              const apron = site.apron ?? 0;
              const heading = site.heading;
              const row = Math.floor(passenger / 2);
              const lane = (unloading ? 1 : -1) * (passenger % 2 ? -1 : 1);
              const target = shorePoint(site, -apron - 6 - row * 8, lane * (unloading ? 6.4 : 3.2));
              const gate = shorePoint(site, -apron, 0);
              const radius = Math.hypot(...contactSize(group.kind,group.design));
              const legal = nearestClearSlot({ ...target, heading }, { ...target, heading },
                (qx,qz,h,pad)=>renderer.clearGroundPose(qx,qz,h,group.kind,pad,group.design)
                  && assigned.every(other=>wrappedDistance(qx,qz,other.x,other.z,routeWidth)>radius+other.radius+.5))
                ?? { ...gate, heading };
              assigned.push({ ...legal, radius });
              const leg = passengerLeg(crossing, legal, passenger++, passengers, isFoot(group.kind), phase,
                (x,z)=>renderer.sampleHeight(x,z),{motion:fieldMotion,key:modelKey,width:routeWidth,group,
                  clear:(qx,qz,h,pad)=>renderer.clearGroundPose(qx,qz,h,group.kind,pad,group.design)});
              const { start, end } = leg;
              if(!start.visible && !end.visible) continue;
              poses.set(leg.pose,modelCount*POSE_SIZE);
              x=start.x;z=start.z;targetX=end.x;targetZ=end.z;
              if(end.onLand && renderer.clearGroundPose(end.x,end.z,end.heading,group.kind,0,group.design)){
                fieldMotion.rebase(modelKey,start,now,end,legSeconds);
              }
              modelHeading=end.heading;fromHeading=start.heading;
              if(start.crate || end.crate){
                prop([x,z,3,1,leg.a,1,leg.b,start.heading,targetX-x,targetZ-z,now,
                  start.wave,end.wave,end.heading,site.berth.x,site.berth.z]);
              }
            }
            traversing=!tied && Math.hypot(targetX-x,targetZ-z)>.025;
          } else if(land){
            const center=rally?{x:rally[0],z:rally[1]}:armyMotion;
            const lookahead=Math.min(1,.46/Math.max(.001,legSeconds));
            const advance=Math.hypot(wrappedDeltaX(armyMotion.x,motionTarget.x,worldW),motionTarget.z-armyMotion.z)*lookahead;
            const routePose=(at:number,side:number)=>road?.sample(at,side);
            const first=routePose(startOffset,lane),last=routePose(endOffset+advance,lane);
            // Fade from the local road tangent into the contact layout. Both
            // endpoints use the same frame so the lead does not cut the bend.
            const blend=(pose:GroundPose|undefined,px:number,pz:number):GroundPose=>pose
              ? {x:pose.x+wrappedDeltaX(pose.x,px,worldW)*spread,z:pose.z+(pz-pose.z)*spread,
                heading:dampAngle(pose.heading,formationHeading,spread)}
              : {x:px,z:pz,heading:formationHeading};
            const desired=blend(last,center.x+(x-armyMotion.x)+wrappedDeltaX(x,targetX,worldW)*lookahead,
              center.z+(z-armyMotion.z)+(targetZ-z)*lookahead);
            const initial=blend(first,x,z);
            const existing=fieldworks.get(modelKey);
            if(existing && spread>.6 && isFoot(group.kind)){
              const drift=closeCombat?pressure:0;
              desired.x=existing.x+Math.sin(existing.heading)*(drift-1.75);
              desired.z=existing.z-Math.cos(existing.heading)*(drift-1.75);
            }
            const parked=!marching && !waiting;
            const clear=(px:number,pz:number,h:number,pad:number)=>renderer.clearGroundPose(px,pz,h,group.kind,pad,group.design,parked);
            const radius=Math.hypot(...contactSize(group.kind,group.design,parked))+.6;
            const inProvince=(px:number,pz:number)=>!(spread>.5 || rally) || province<0
              || renderer.provinceIdAtWorld(px,pz)===province;
            const free=(px:number,pz:number,h:number,pad:number)=>clear(px,pz,h,pad) && inProvince(px,pz)
              && assigned.every(other=>wrappedDistance(px,pz,other.x,other.z,worldW)>radius+other.radius+.5);
            const spine=road && spread<.5 ? road.sample(endOffset+advance) : desired;
            // At a waterfront keep the assigned depth. Try the inland wing
            // before compressing everybody onto the road through the middle.
            const mirror={x:desired.x-2*rightX*right,z:desired.z-2*rightZ*right,heading:desired.heading};
            const preferMirror=spread>.5 && !existing && !free(desired.x,desired.z,desired.heading,0)
              && free(mirror.x,mirror.z,mirror.heading,0);
            const goal=nearestClearSlot(preferMirror?mirror:desired,spine,free);
            const start=free(initial.x,initial.z,initial.heading,0)?initial:goal??initial;
            const speed=advance/Math.max(.01,Math.min(.46,legSeconds));
            const leg=fieldMotion.follow(modelKey,start,goal,renderer.unitAnimationTime,worldW,Math.max(7,speed*1.35),group.kind,clear,group.design,parked);
            if(!leg)continue;
            x=leg.start.x;z=leg.start.z;targetX=leg.end.x;targetZ=leg.end.z;legSeconds=leg.duration;
            fromHeading=leg.start.heading;modelHeading=leg.end.heading;
            assigned.push({...goal??leg.end,radius}, {...leg.end,radius});
            traversing=Math.hypot(targetX-x,targetZ-z)>.22;
            const firstArrival=spread>.70 && index<2 && Math.hypot((goal?.x??x)-x,(goal?.z??z)-z)<3.8;
            const atPost=Math.hypot((goal?.x??x)-x,(goal?.z??z)-z)<1.9;
            if(spread>.62 && isFoot(group.kind) && (existing || firstArrival || (closeCombat && atPost))){
              const siteX=x+Math.sin(formationHeading)*1.75,siteZ=z-Math.cos(formationHeading)*1.75;
              const work=existing || renderer.clearGroundPose(siteX,siteZ,formationHeading,0,.65)
                ? fieldworks.place(modelKey,army.id,{x,z},formationHeading,renderer.unitAnimationTime) : undefined;
              if(work && !existing && renderer.isWorldPointVisible(x,z,12)){
                for(const delay of [220,690,1110])combatEffects.spawn(EFFECT_KIND.dust,work.x,work.z,
                  {now:Date.now()+delay,worldSize:.52,height:.16,lifetimeMs:420,intensity:.65});
              }
              placing=!!work && (!closeCombat || renderer.unitAnimationTime-work.at<deploymentSeconds);
            }
          }
          if (!handling && !land && !aircraft) {
            const placement = renderer.placeNavalModel(group.kind,
              { start: { x, z }, end: { x: targetX, z: targetZ } },
              { start: armyMotion, end: motionTarget },
              { x: forwardX, z: forwardZ }, group.design);
            if (!placement) continue;
            ({ x, z } = placement.start);
            ({ x: targetX, z: targetZ } = placement.end);
          }
          if(!handling && group.kind===5 && ordinal===0){
            const prev=lastVessels.get(army.id),now=renderer.unitAnimationTime;
            if(prev && now-prev.at<1.6){
              const start=displayedVessel(prev,now,worldW);
              const d=wrappedDistance(start.x,start.z,targetX,targetZ,worldW);
              const speed=legSeconds>.01?wrappedDistance(x,z,targetX,targetZ,worldW)/legSeconds:0;
              const fraction=Math.min(1,.46*Math.max(14,speed*1.35+d*.6)/Math.max(.001,d));
              const next={x:start.x+wrappedDeltaX(start.x,targetX,worldW)*fraction,z:start.z+(targetZ-start.z)*fraction};
              const safe=renderer.placeNavalModel(5,{start,end:next},{start,end:start},{x:forwardX,z:forwardZ},group.design);
              if(safe){
                x=safe.start.x;z=safe.start.z;targetX=safe.end.x;targetZ=safe.end.z;legSeconds=.46;
                fromHeading=start.heading;
                modelHeading=dampAngle(fromHeading,modelHeading,.55);
              }
            }
            lastVessels.set(army.id,{x,z,endX:targetX,endZ:targetZ,at:now,duration:legSeconds,heading:fromHeading,turnTo:modelHeading});
          }
          const modelMarching = handling || flight ? traversing : land ? !waiting && traversing && !placing && (!closeCombat || Math.hypot(targetX-x,targetZ-z)>1.4) : marching;
          activeModelKeys.add(modelKey);
          designs[modelCount]=group.design.index;
          meshDetails[modelCount*2]=isFoot(group.kind)?(reactions.get(modelKey)??-1)+1:fromHeading;
          meshDetails[modelCount*2+1]=1;
          if(handling || (group.kind===5 && passengerDesign)){
            armyPickScratch.push({id:army.id,x,z,targetX,targetZ,remainingMs:legSeconds*1000});
          }
          const previous = previousArmyModelPositions.get(modelKey) ?? { x, z };
          let previousX = previous.x;
          const worldWidth = renderer.manifest.world.width;
          if (previousX - x > worldWidth / 2) previousX -= worldWidth;
          else if (x - previousX > worldWidth / 2) previousX += worldWidth;
          armyModelScratch[modelCursor] = x;
          armyModelScratch[modelCursor + 1] = z;
          armyModelScratch[modelCursor + 2] = packRgb(modelColor);
          armyModelScratch[modelCursor + 3] = group.kind;
          armyModelScratch[modelCursor + 4] = group.count;
          armyModelScratch[modelCursor + 5] = group.health;
          // Flags: selected, moving, retreating, firing; renderer adds transition state.
          armyModelScratch[modelCursor + 6] = (selected ? 1 : 0)
            | (modelMarching ? 2 : 0)
            | (army.status === 'retreating' ? 4 : 0)
            | (army.composition?.airMode === 'airborne' ? 128 : 0)
            | (army.composition?.airMode === 'airborne' && army.status === 'idle' ? 64 : 0)
            | (handling ? 64 : 0) | (placing ? 32 : 0) | (group.kind!==17 && !placing && (army.status === 'engaged' || (opponent && (!marching || navalPulse))) ? 8 : 0);
          let elevation=0;
          const flakTarget=group.kind===13 && observed?.air && Date.now()-observed.at<1400
            ? session.state.armies[observed.target] : undefined;
          if(flakTarget?.contact==='visible'){
            armyModelScratch[modelCursor+6] |= 8 | 2048;
            const plane=firstActor(lastArmyLandModels.get(flakTarget.id),renderer.unitAnimationTime,
              (x,z)=>renderer.sampleHeight(x,z),-1);
            const aim=plane??flakTarget;
            const desired=Math.atan2(wrappedDeltaX(x,aim.x,worldW),z-aim.z);
            const socket=renderer.landWeaponSocket(group.kind,0,group.design.index);
            if(socket){
              const d=wrappedDistance(x,z,aim.x,aim.z,worldW);
              const nominal=Math.atan2(socket.point[1]-socket.pivot[1],socket.point[2]-socket.pivot[2]);
              const targetHeight=(plane?.height??17)+Math.max(.35,renderer.sampleHeight(aim.x,aim.z))-renderer.sampleHeight(x,z);
              elevation=Math.max(-.35,Math.min(.78,Math.atan2(targetHeight-socket.pivot[1]*socket.scale,Math.max(1,d))-nominal));
            }
            const prior=turns.get(modelKey),time=renderer.unitAnimationTime;
            const start=prior?displayedYaw(prior.from,prior.to,time-prior.at):fromHeading;
            meshDetails[modelCount*2]=start;
            armyModelScratch[modelCursor+7]=desired;
            turns.set(modelKey,{from:start,to:desired,at:time});
          } else armyModelScratch[modelCursor + 7] = modelHeading;
          if(!handling && land && !isFoot(group.kind)){
            const grade=(px:number,pz:number,h:number)=>renderer.vehicleGrade(px,pz,h,group.kind,group.design,!modelMarching);
            const a=grade(x,z,fromHeading);
            const b=traversing || Math.abs(modelHeading-fromHeading)>.01 ? grade(targetX,targetZ,modelHeading) : a;
            suspension.write(poses,modelCount,modelKey,group.design,renderer.unitAnimationTime,legSeconds,
              modelMarching,fromHeading,modelHeading,a,b);
          }
          const previousTravel = landTravel.get(modelKey) ?? 0;
          const travelled = previousTravel + (modelMarching ? Math.min(30, Math.hypot(x-previousX,z-previous.z)) : 0);
          // Emission follows distance travelled, so paused or stationary columns leave no trail.
          if(land && !handling && modelMarching && !isFoot(group.kind) && trailBudget>0 && renderer.camera.distance<420){
            const retreatSmoke=army.status==='retreating' && group.kind!==3;
            const spacing=retreatSmoke ? 2.8 : 6.5;
            if(Math.floor(previousTravel/spacing+phase)!==Math.floor(travelled/spacing+phase)
              && renderer.isWorldPointVisible(x,z,12)){
              const rear=group.kind===6?4.4:group.kind===2?3.5:2.4;
              const lateral=retreatSmoke ? .56 : Math.floor(travelled/spacing)%2===0 ? -1.05 : 1.05;
              combatEffects.spawn(retreatSmoke?EFFECT_KIND.smoke:EFFECT_KIND.dust,
                x-Math.sin(fromHeading)*rear+Math.cos(fromHeading)*lateral,z+Math.cos(fromHeading)*rear+Math.sin(fromHeading)*lateral,{
                  height:retreatSmoke?1.65:.12,worldSize:retreatSmoke?1.25:.72,
                  lifetimeMs:retreatSmoke?1350:620,intensity:retreatSmoke?.74:.46,
                });
              trailBudget--;
            }
          }
          if(isShipKind(group.kind)) {
            const firing=(armyModelScratch[modelCursor+6]&8)!==0 && group.kind!==5 && group.kind!==11;
            seaTrails.write(poses,modelCount,modelKey,group.design,{
              x,z,endX:targetX,endZ:targetZ,heading:fromHeading,turnTo:firing?fromHeading:modelHeading,
              at:renderer.unitAnimationTime,duration:legSeconds,
            },worldW,modelMarching,handling);
          }
          landTravel.set(modelKey, travelled);
          armyModelScratch[modelCursor + 8] = flakTarget?.contact==='visible'?elevation:travelled;
          armyModelScratch[modelCursor + 9] = phase;
          if (!handling && !aircraft && group.kind !== 5) {
            landCombatVisuals.set(modelKey, { recordOffset: modelCursor, key:modelKey, synced:renderer.unitAnimationTime, armyId: army.id, kind: group.kind, design:group.design.index, x, z, heading:modelHeading, phase,
              hullHeading:fromHeading,
              firing:group.kind!==17 && !placing && (!modelMarching || !!navalPulse) && (army.status==='engaged'||(!!opponent)),targetArmyId:opponent?.id });
          }
          armyModelScratch[modelCursor + 10] = 0;
          // Facing before this update — the shader eases from it to slot +7 over
          // the same window it uses to slide the model, so the turn is smooth
          // between the 2.5 Hz marker syncs.
          armyModelScratch[modelCursor + 11] = fromHeading;
          armyModelScratch[modelCursor + 12] = targetX;
          armyModelScratch[modelCursor + 13] = targetZ;
          armyModelScratch[modelCursor + 14] = legSeconds;
          armyModelScratch[modelCursor + 15] = 0;
          previousArmyModelPositions.set(modelKey, { x, z });
          modelCursor += 16;
          modelCount += 1;
          // The cargo is an attachment, with no count, targeting or effects
          // of its own. Copy the hull leg so both share heading even in a turn.
          if(group.kind===5 && passengerDesign){
            armyModelScratch.copyWithin(modelCursor,modelCursor-16,modelCursor);
            armyModelScratch[modelCursor+3]=passengerDesign.kind;
            armyModelScratch[modelCursor+4]=0;
            armyModelScratch[modelCursor+6]=selected?1:0;
            armyModelScratch[modelCursor+9]=hashUnit(army.id+'/deck');
            meshDetails.set([0,1],modelCount*2);
            designs[modelCount]=passengerDesign.design.index;
            lashCargo(poses,modelCount,group.design.level);
            modelCursor+=16;
            modelCount++;
          }
        }
        lastArmyLandModels.set(army.id,{records:armyModelScratch.slice(firstModelCursor,modelCursor),
          designs:designs.slice(firstModelCursor/16,modelCount),at:Date.now(),synced:renderer.unitAnimationTime,
          poses:poses.slice(firstModelCursor/16*POSE_SIZE,modelCount*POSE_SIZE) });
      }
    }
    // Aim at the same visible model used by the shot effects, including across the map seam.
    const aimTargets = new Map<string, Array<(typeof landCombatVisuals extends Map<string, infer V> ? V : never)>>();
    for (const visual of landCombatVisuals.values()) {
      const group = aimTargets.get(visual.armyId) ?? [];
      group.push(visual);
      aimTargets.set(visual.armyId, group);
    }
    const aimWorldWidth = renderer.manifest?.world.width ?? 0;
    for (const [key, visual] of landCombatVisuals) {
      const candidates = visual.targetArmyId ? aimTargets.get(visual.targetArmyId) : undefined;
      const target = candidates?.reduce((a,b)=>wrappedDistance(visual.x,visual.z,a.x,a.z,aimWorldWidth)<wrappedDistance(visual.x,visual.z,b.x,b.z,aimWorldWidth)?a:b);
      if (visual.firing && target) {
        const point=fieldworks.get(target.key)??target;
        let dx = point.x - visual.x;
        if (aimWorldWidth) dx -= Math.round(dx / aimWorldWidth) * aimWorldWidth;
        visual.targetKey=target.key;
        const prior=turns.get(key);
        const start=prior?displayedYaw(prior.from,prior.to,visual.synced-prior.at):visual.hullHeading;
        const desired=Math.atan2(dx, -(point.z - visual.z));
        visual.heading=start+Math.max(-1.5,Math.min(1.5,turnDelta(start,desired)));
        turns.set(key,{from:start,to:visual.heading,at:visual.synced});
        if(!isFoot(visual.kind))meshDetails[visual.recordOffset/8]=start;
        armyModelScratch[visual.recordOffset + 7] = visual.heading;
        if (isFoot(visual.kind)) {
          armyModelScratch[visual.recordOffset + 11] = start;
          visual.hullHeading = visual.heading;
        }
      }
      if(!visual.firing && !(armyModelScratch[visual.recordOffset+6]&2048))turns.delete(key);
    }
    for(const key of turns.keys())if(!activeModelKeys.has(key))turns.delete(key);
    for(const [key,at] of reactions)if(!activeModelKeys.has(key)||renderer.unitAnimationTime-at>1)reactions.delete(key);
    for(const [id,last] of lastArmyLandModels) {
      const current=session.state.armies[id];
      if(Date.now()-last.at>10000 || (current && (current.contact!=='visible' || !current.composition)))
        lastArmyLandModels.delete(id);
    }
    for (const key of previousArmyModelPositions.keys()) {
      if (!activeModelKeys.has(key)) { previousArmyModelPositions.delete(key); landTravel.delete(key); }
    }
    suspension.retain(activeModelKeys);
    fieldMotion.retain(activeModelKeys);
    flightMotion.retain(activeModelKeys);
    flightTrails.retain(activeAirTrails);
    seaTrails.retain(activeModelKeys);
    for(const id of columns.keys())if(!visibleColumns.has(id))columns.delete(id);
    for(const id of fought)if(!activeArmyIds.has(id))fought.delete(id);
    for(const id of battleFacing.keys())if(!activeArmyIds.has(id))battleFacing.delete(id);
    const works=fieldworks.collect(renderer.unitAnimationTime,new Set(armies.filter(a=>a.contact==='visible').map(a=>a.id)),(x,z)=>renderer.isWorldPointVisible(x,z,12));
    // Cover and cargo share a batch; embarkation piers have their own draw range.
    const retainWorks=Math.min(works.count,256-propCount);
    if(propCount)shoreProps.set(works.records.subarray(0,retainWorks*16),propCount*16);
    renderer.setFieldworks(propCount ? shoreProps : works.records, propCount + retainWorks, embarkationPiers, pierCount);
    for(const id of docks.keys())if(!activeDocks.has(id))docks.delete(id);
    for(const [id,v] of lastVessels)if(session.state.armies[id]?.contact!=='visible'||renderer.unitAnimationTime-v.at>2)lastVessels.delete(id);
    armyMotionInterpolator.retain(activeArmyIds);
    for (const id of previousArmyHeading.keys()) {
      if (!activeArmyIds.has(id)) {previousArmyHeading.delete(id);}
    }
    for (const id of armyPresentationCache.keys()) {
      if (!activeArmyIds.has(id)) armyPresentationCache.delete(id);
    }
    // Rally route for the selected production city only: city node -> rally point
    // along the real road network (server-derived), plus a chevron at the rally
    // end. Hidden the moment the city is deselected.
    if (selectedProvinceId !== null && session.ownsProvince(selectedProvinceId)) {
      const rally = session.rallyPoint(selectedProvinceId);
      const rroute = rally?.route;
      if (rroute && rroute.length >= 2) {
        const worldW = renderer.manifest?.world.width ?? 0;
        const emitRally = (ax: number, az: number, bx: number, bz: number, arrow: number): void => {
          if (routeCount >= 4_096) return;
          routeScratch[routeCursor] = ax;
          routeScratch[routeCursor + 1] = az;
          routeScratch[routeCursor + 2] = bx;
          routeScratch[routeCursor + 3] = bz;
          routeScratch[routeCursor + 4] = 2; // rally colour flag
          routeScratch[routeCursor + 5] = 0;
          routeScratch[routeCursor + 6] = 0;
          routeScratch[routeCursor + 7] = arrow;
          routeCursor += 8;
          routeCount += 1;
        };
        for (let i = 0; i + 1 < rroute.length; i += 1) {
          emitRally(rroute[i].x, rroute[i].z, rroute[i + 1].x, rroute[i + 1].z, 0);
        }
        const tip = rroute[rroute.length - 1];
        const prev = rroute[rroute.length - 2];
        let tdx = tip.x - prev.x;
        if (worldW) {
          if (tdx > worldW / 2) tdx -= worldW;
          else if (tdx < -worldW / 2) tdx += worldW;
        }
        const tdz = tip.z - prev.z;
        const tl = Math.hypot(tdx, tdz) || 1;
        const rx = tdx / tl;
        const rz = tdz / tl;
        // Rally point itself is a constant-px screen-space marker (army-marker
        // layer, type 4) so it keeps size and contrast against terrain at full
        // strategic zoom (F15c). A short world-space chevron just short of it
        // keeps the incoming route direction.
        {
          armyMarkerScratch = growFloat32Buffer(armyMarkerScratch, cursor + 28);
          armyMarkerScratch.fill(0, cursor, cursor + 28);
          armyMarkerScratch[cursor] = tip.x;
          armyMarkerScratch[cursor + 1] = tip.z;
          armyMarkerScratch[cursor + 2] = packRgb('#e9d3aa');
          armyMarkerScratch[cursor + 3] = 4; // rally marker
          cursor += 28;
          count += 1;
        }
        const C = Math.cos(2.5);
        const S = Math.sin(2.5);
        const cbx = tip.x - rx * 26;
        const cbz = tip.z - rz * 26;
        const CW = 14;
        emitRally(cbx + CW * (rx * C - rz * S), cbz + CW * (rx * S + rz * C), cbx, cbz, 1);
        emitRally(cbx + CW * (rx * C + rz * S), cbz + CW * (-rx * S + rz * C), cbx, cbz, 1);
      }
    }
    // Missile Site range ring(s) — reuses the exact selected-artillery range-ring
    // mechanism (marker state 3, b.x = radius) while the player is aiming a
    // strategic strike, or has a friendly Missile Site province selected.
    const showMissileRange = targetingMode === 'strike'
      || (selectedProvinceId !== null && session.ownsProvince(selectedProvinceId)
        && (session.state.provinceBuildings[selectedProvinceId]?.missileSite ?? 0) > 0);
    if (showMissileRange) {
      for (const [pidRaw, buildings] of Object.entries(session.state.provinceBuildings)) {
        if (!buildings.missileSite) continue;
        const pid = Number(pidRaw);
        if (session.state.provinceOwners[pid] !== session.playerCountryId) continue;
        const center = renderer.provinceCenter(pid);
        if (!center) continue;
        writeRangeRing(center[0], center[1], MISSILE_RANGE, undefined, true);
      }
    }
    // Compatibility with old unversioned maps without district sites.
    if (!renderer.hasDistrictSites) for (const [id, buildings] of Object.entries(session.state.provinceBuildings)) {
      if (!airFacilityLevel(buildings) || !session.ownsProvince(Number(id))) continue;
      const center = renderer.provinceCenter(Number(id));
      if (!center) continue;
      const [x, z] = center;
      armyModelScratch = growFloat32Buffer(armyModelScratch, modelCursor + 16);
      meshDetails=growFloat32Buffer(meshDetails,2*(modelCount+1));
      armyModelScratch.set([x, z, packRgb('#a3a99c'), 18, 0, 1, 0, 0.6,
        0, hashUnit(`airbase:${id}`), 0, 0.6, x, z, 0, 0], modelCursor);
      designs=growFloat32Buffer(designs,modelCount+1);
      poses=growFloat32Buffer(poses,POSE_SIZE*(modelCount+1));
      poses.fill(0,modelCount*POSE_SIZE,(modelCount+1)*POSE_SIZE);
      designs[modelCount]=0;
      meshDetails[modelCount*2]=0;meshDetails[modelCount*2+1]=1;
      modelCursor += 16;
      modelCount += 1;
    }
    renderer.setCampaignVision(visionCountries, visionCircles);
    renderer.setArmyMarkers(armyMarkerScratch, count, armyPickScratch, armyModelScratch, modelCount,meshDetails,designs,poses);
    renderer.setSelectedArmyCenter(selectedCenter);
    renderer.setOrderRoutes(routeScratch, routeCount);
    let targetCount = 0;
    const now = Date.now();
    for (const army of armies) {
      if (targetCount >= ArmyOverlays.ARTILLERY_TARGET_CAPACITY) break;
      if (army.moveOrder || army.upgrade || !army.artillery) continue;
      if (army.composition?.domain === 'naval' && army.artillery.range <= NAVAL_CONTACT_RADIUS) continue;
      const observed = landBombardmentTargets.get(army.id);
      const targetId = army.own ? army.artillery.targetArmyId
        : observed && !observed.air && now - observed.at < 2_500 ? observed.target : undefined;
      const target = targetId ? session.state.armies[targetId] : undefined;
      if (!target || (army.own && diplomacyRelation(session, target.ownerCountryId) !== 'war')
        || !canPresentArtilleryFire(army, target, worldWidth)) continue;
      const from = displayedPositions.get(army.id) ?? army;
      const to = displayedPositions.get(target.id) ?? target;
      const fromX = routeWidth ? wrapX(from.x, routeWidth) : from.x;
      const dx = routeWidth ? wrappedDeltaX(fromX, wrapX(to.x, routeWidth), routeWidth) : to.x - fromX;
      if (Math.hypot(dx, to.z - from.z) < 0.1) continue;
      artilleryTargetScratch.set([
        fromX, from.z, fromX + dx, to.z, selectedArmyIds.has(army.id) ? 1 : 0, 0, 0, 0,
      ], targetCount * 8);
      targetCount += 1;
    }
    renderer.setArtilleryTargets(artilleryTargetScratch, targetCount);
  }
  const landBombardmentTargets=new Map<string,{target:string;at:number;air?:boolean}>();
  const lastArmyLandModels = new Map<string, ActorFrame>();
  const landCombatVisuals = new Map<string, {
    recordOffset: number; design:number; key:string; synced:number; targetKey?:string; armyId: string; kind: number; x: number; z: number; heading: number; phase: number; hullHeading:number; firing:boolean; targetArmyId?:string;
  }>();
  const scheduledLandShots = new Map<string, number[]>();
  const landTravel = new Map<string, number>();
  const turns=new Map<string,{from:number;to:number;at:number}>();
  function spawnOngoingBattleFx(session: RemoteGameSession, renderer: WorldRenderer): void {
    // The renderer already suspends GPU frames for hidden tabs; also stop creating
    // cosmetic battle records so background play costs essentially nothing here.
    if (document.hidden) return;
    const density = effectDensityForDistance(lastCombatCameraDistance);
    if (density <= 0) return;
    const worldWidth = renderer.manifest?.world.width ?? 0;
    const clusters = groupEngagedByFront(
      Object.values(session.state.armies)
        .filter((a) => a.status === 'engaged')
        .map((a) => ({
          id: a.id, x: a.x, z: a.z, ownerCountryId: a.ownerCountryId,
          frontIds: (a.battleFronts ?? []).map((f) => f.id),
        })), worldWidth,
    );
    const closeBattle = lastCombatCameraDistance <= 1_400
      && worldWidth > 0
      && [...clusters.values()].some((cluster) => wrappedDistance(
        renderer.camera.target[0], renderer.camera.target[2], cluster.x, cluster.z, worldWidth,
      ) <= 700);
    if (closeBattle) void audio.playEffectCue('close-battle');

  }

  function releaseShots():void {
    const nowSeconds=renderer.unitAnimationTime,now=Date.now(),worldWidth=renderer.manifest.world.width;
    for(const [key,visual] of landCombatVisuals){
      const target=visual.targetKey && landCombatVisuals.get(visual.targetKey);
      if(!visual.firing || !target || !renderer.isWorldPointVisible(visual.x,visual.z,40))continue;
      const primary=renderer.landWeaponSocket(visual.kind,0,visual.design),turn=turns.get(key);
      if(!primary || !turn)continue;
      const aim=displayedYaw(turn.from,turn.to,nowSeconds-turn.at);
      const source=displayedPosition(armyModelScratch,visual.recordOffset,nowSeconds-visual.synced);
      const targetPose=displayedPosition(armyModelScratch,target.recordOffset,nowSeconds-target.synced);
      const hit=fieldworks.get(target.key)??targetPose;
      const dx=wrappedDeltaX(source.x,hit.x,worldWidth),dz=hit.z-source.z;
      if(Math.abs(turnDelta(aim,Math.atan2(dx,-dz)))>.22)continue;
      const released=scheduledLandShots.get(key)??[];
      for(let mount=0;mount<(primary.mountCount??1);mount++){
        const clock=nowSeconds-mount*.20;
        const shot=nextLandShot(clock-.12,visual.phase,visual.kind);
        if(shot.at>clock || released[mount]===shot.cycle)continue;
        const socket=mount===0?primary:renderer.landWeaponSocket(visual.kind,mount,visual.design);
        if(!socket)continue;
        const rest=socket.restYaw??0;
        if(visual.kind>=9 && visual.kind<=12 && Math.abs(turnDelta(visual.hullHeading+rest,aim))>2.62)continue;
        released[mount]=shot.cycle;
        scheduledLandShots.set(key,released);
        const muzzle=landMuzzlePosition(source.x,source.z,aim-rest,socket.point,socket.scale,
          isFoot(visual.kind)?[0,0,0]:socket.pivot,isFoot(visual.kind)?aim:visual.hullHeading);
        const water=renderer.provinceIdAtWorld(hit.x,hit.z)<0;
        const flight=combatEffects.spawnWeaponShot(visual.kind,muzzle.x,muzzle.z,muzzle.x+wrappedDeltaX(muzzle.x,hit.x,worldWidth),hit.z,
          {now,height:muzzle.height},water);
        if(flight && isFoot(target.kind))reactions.set(target.key,nowSeconds+flight/1000);
      }
    }
    for(const key of scheduledLandShots.keys())if(!landCombatVisuals.get(key)?.firing)scheduledLandShots.delete(key);
    for(const [key,entry] of landBombardmentTargets)if(now-entry.at>10000)landBombardmentTargets.delete(key);

  }

  const feedback = createCombatFeedback(session, renderer, selection, audio, pushNotification, combatEffects, {
    cameraDistance: () => lastCombatCameraDistance,
    onPass: (id,target) => flightMotion.onPass(id,target,renderer.unitAnimationTime,
      renderer.manifest.world.wrapX ? renderer.manifest.world.width : 0),
    aimAtRelease:key=>{
      const turn=turns.get(key);
      return turn?displayedYaw(turn.from,turn.to,renderer.unitAnimationTime-turn.at):undefined;
    },
    reactNear:(x,z,delay)=>{
      let radius=9,nearest:string|undefined;
      for(const [key,actor] of landCombatVisuals){
        if(!isFoot(actor.kind))continue;
        const distance=wrappedDistance(x,z,actor.x,actor.z,renderer.manifest.world.width);
        if(distance<radius){radius=distance;nearest=key;}
      }
      if(nearest)reactions.set(nearest,renderer.unitAnimationTime+delay/1000);
    },
    hasVisibleShooter: (id) => [...landCombatVisuals.values()].some((model) => model.armyId === id),
    landBombardmentTargets, lastArmyLandModels,
  });

  function resetBaseline(): void {
    renderer.resetActors?.();
    feedback.clear();
    combatEffects.clear();
    armyMotionInterpolator.clear();
    flightMotion.clear();
    flightTrails.clear();
    seaTrails.clear();
    armyPresentationCache.clear();
    previousArmyModelPositions.clear();
    previousArmyHeading.clear();
    docks.clear();lastVessels.clear();columns.clear();suspension.clear();fieldMotion.retain(new Set());fieldworks.clear();fought.clear();battleFacing.clear();
    landBombardmentTargets.clear();
    renderer.camera.follow?.clear();
    lastArmyLandModels.clear();
    landCombatVisuals.clear();
    scheduledLandShots.clear();
    landTravel.clear();
    reactions.clear();turns.clear();
  }

  function renderFrame(): void {
    const follow=renderer.camera.follow;
    if(follow?.id) {
      const current=session.state.armies[follow.id];
      if(!current || current.contact!=='visible' || !current.composition ||
        selection.selectedArmyIds.size!==1 || !selection.selectedArmyIds.has(follow.id)) {
        follow.stop();
      } else {
        follow.observe(cameraSubject(lastArmyLandModels.get(follow.id),follow.slot,renderer.unitAnimationTime,
          {x:current.x,z:current.z},(x,z)=>renderer.sampleRoadHeight(x,z)));
      }
    }
    feedback.releaseAir();
    if(renderer.manifest && renderer.camera.distance<380) {
      flightTrails.update(combatEffects,renderer.unitAnimationTime,
        renderer.manifest.world.wrapX?renderer.manifest.world.width:0,
        design=>renderer.aircraftTip?.(design),(x,z)=>renderer.sampleHeight(x,z));
    }
    if(renderer.manifest && effectDensityForDistance(renderer.camera.distance)>0)releaseShots();
    lastCombatCameraDistance = renderer.camera.distance;
    const packed = combatEffects.collect(
      Date.now(), { x: renderer.camera.target[0], z: renderer.camera.target[2] },
      renderer.combatEffectMaxDistance, undefined, (x, z) => renderer.isWorldPointVisible(x, z, 160), renderer.manifest?.world.wrapX?renderer.manifest.world.width:0,
    );
    renderer.setCombatEffects(packed.floats, packed.count);
  }

  return {
    renderFrame, combatEffects,
    syncArmyMarkers: () => syncArmyMarkers(session, renderer),
    syncCombatMarkers: feedback.syncCombatMarkers,
    spawnOngoingBattleFx: () => spawnOngoingBattleFx(session, renderer),
    drainSessionEvents: feedback.drainSessionEvents,
    resetBaseline,
  };
}

export type ArmyPresentation = ReturnType<typeof createArmyPresentation>;
