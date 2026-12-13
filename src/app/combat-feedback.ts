import { airExchange, actorLoss, type AirExchange } from '../rendering/air-effects';
import { firstActor, lossFrame, type ActorFrame } from '../rendering/visible-actor';
import { landMuzzlePosition } from '../rendering/land-animation';
import type { AudioManager } from '../audio/audio-manager';
import type { RemoteGameSession } from '../client/remote-session';
import { wrappedDistance, wrappedDeltaX } from '../game/geometry';
import type { WorldRenderer } from '../renderer';
import { CombatEffectPool, EFFECT_KIND, effectDensityForDistance } from '../rendering/combat-effects';
import { createCatalogPresentation } from './catalog-presentation';
import type { Notify } from './notifications';
import type { Selection } from './selection';

/** Converts server events into transient effects, audio, and notifications. */
export function createCombatFeedback(
  session: RemoteGameSession, renderer: WorldRenderer,
  selection: Pick<Selection, 'selectedProvinceId' | 'refreshProvince'>,
  audio: AudioManager, pushNotification: Notify, combatEffects: CombatEffectPool,
  models: {
    cameraDistance(): number;
    aimAtRelease?(key:string):number|undefined;
    reactNear?(x:number,z:number,delayMs:number):void;
    hasVisibleShooter(armyId: string): boolean;
    landBombardmentTargets: Map<string, { target: string; at: number; air?: boolean }>;
    lastArmyLandModels: Map<string, ActorFrame>;
    onPass?(id: string, target: { x:number; z:number }): void;
  },
) {
  const { buildingLabel, gameUnitLabel } = createCatalogPresentation(session);
  const { cameraDistance, hasVisibleShooter, landBombardmentTargets, lastArmyLandModels } = models;
  const terrain = (x:number,z:number) => renderer.sampleHeight?.(x,z) ?? .35;
  const water = (x:number,z:number) => renderer.provinceIdAtWorld(x,z)<0;
  function visibleModel(id: string | undefined, requestedKind?: number) {
    if (!id || session.state.armies[id]?.contact !== 'visible') return;
    return firstActor(lastArmyLandModels.get(id),renderer.unitAnimationTime,terrain,requestedKind);
  }

  type Release = Pick<AirExchange,'amount'|'sequence'|'type'> & {
    at:number; source?:string; target?:string; spot:{x:number;z:number};
  };
  const pendingAir: Release[]=[];
  function releaseAir():void{
    const time=renderer.unitAnimationTime;
    for(let i=pendingAir.length-1;i>=0;i--){
      const cue=pendingAir[i];
      if(cue.at>time)continue;
      pendingAir.splice(i,1);
      if(time-cue.at>.75 || effectDensityForDistance(cameraDistance())<=0)continue;
      const flak=cue.type==='flak';
      const source=visibleModel(cue.source,flak?13:-1);
      if(!source && cue.sequence>0)continue;
      const target=visibleModel(cue.target,flak?-1:undefined);
      const end=target??{...cue.spot,height:flak || cue.type==='air'?17:.4};
      const width=renderer.manifest?.world.wrapX?renderer.manifest.world.width:0;
      let from:AirExchange['from']=source;
      if(source){
        if(flak) {
          const socket=renderer.landWeaponSocket(source.kind,0,source.design);
          const key=JSON.stringify([cue.source,source.family,0]);
          const heading=models.aimAtRelease?.(key)??Math.atan2(wrappedDeltaX(source.x,end.x,width),source.z-end.z);
          if(socket)from=landMuzzlePosition(source.x,source.z,heading,socket.point,socket.scale,socket.pivot,source.heading,source.pitch);
        } else {
          const side=(cue.sequence%2===0?-1:1)*(cue.type==='drop'?.36:1.75)*source.size;
          from={ x:source.x+Math.cos(source.heading)*side, z:source.z+Math.sin(source.heading)*side,
            height:Math.max(.5,source.height-(cue.type==='drop'?.63:.04)) };
        }
      }
      const duration=airExchange(combatEffects,{...cue,now:Date.now(),width,water,from,target:end});
      if(end.height<3 && !cue.sequence)models.reactNear?.(end.x,end.z,duration);
    }
  }

  const timers = new Set<number>();

  function schedule(work: () => void, delay: number): void {
    const id = window.setTimeout(() => {
      timers.delete(id);
      work();
    }, delay);
    timers.add(id);
  }

  // A shared cooldown keeps simultaneous battle alerts from overlapping.
  let lastCombatAlertAt = 0;
  const lastBombardmentNoticeAt = new Map<string, number>();
  function maybePlayCombatAlert(): void {
    const now = Date.now();
    if (now - lastCombatAlertAt < 3_000) return;
    lastCombatAlertAt = now;
    void audio.playCombatAlert();
  }

  /**
   * Reconcile one persistent battle marker per engaged cluster (armies grouped to
   * a ~70u grid so two stacks trading fire share a marker). The marker's compass
   * direction points at the nearest engaged enemy stack.
   */
  function syncCombatMarkers(): void {
    const engaged = Object.values(session.state.armies).filter((a) => a.status === 'engaged');
    const seen = new Map<string, { id: string; x: number; z: number; intensity: number; dir: number }>();
    for (const a of engaged) {
      const key = `${Math.round(a.x / 70)}:${Math.round(a.z / 70)}`;
      if (seen.has(key)) continue;
      let dir = Number.NaN;
      let best = Number.POSITIVE_INFINITY;
      for (const other of engaged) {
        if (other === a || other.ownerCountryId === a.ownerCountryId) continue;
        const d = (other.x - a.x) ** 2 + (other.z - a.z) ** 2;
        if (d < best) { best = d; dir = Math.atan2(other.z - a.z, other.x - a.x); }
      }
      seen.set(key, { id: key, x: a.x, z: a.z, intensity: 1, dir });
    }
    combatEffects.syncBattles([...seen.values()]);
  }

  /**
   * Keep a live front visually active without mirroring every simulated round.
   * Infantry gets frequent sampled tracers; armor/artillery only emit their
   * heavier layered cues when that unit type actually exists in the visible
   * front. All effects stay inside CombatEffectPool's hard instance cap.
   */
  function drainSessionEvents(): void {
    const player = session.playerCountryId;

    for (const alert of session.pendingShortages.splice(0)) {
      const resource = alert.resource[0].toUpperCase() + alert.resource.slice(1);
      pushNotification('warning', `${resource} shortage`,
        `National shortage pressure crossed ${alert.threshold}%. Unpaid upkeep is reducing supported army reserves; low reserves reduce effectiveness.`);
    }

    for (const done of session.pendingCompletions.splice(0)) {
      // Only the player's own production is player news.
      if (session.state.provinceOwners[done.provinceId] !== player) continue;
      const name = gameUnitLabel(done.unitTypeId);
      pushNotification('completed', `${name} ready`, 'Reinforcements have joined the line.');
    }
    for (const done of session.pendingBuildings.splice(0)) {
      if (session.state.provinceOwners[done.provinceId] !== player) continue;
      pushNotification('completed', `${buildingLabel(done.buildingId)} complete`,
        'The site is operational.');
      if (selection.selectedProvinceId === done.provinceId) selection.refreshProvince();
    }
    // A world spot for a fight between two countries: the first engaged stack we
    // can see that belongs to either side. null when neither is visible.
    const battleSpotFor = (a: number, b: number): { x: number; z: number } | null => {
      for (const army of Object.values(session.state.armies)) {
        if (army.status !== 'engaged') continue;
        if (army.ownerCountryId === a || army.ownerCountryId === b) return { x: army.x, z: army.z };
      }
      return null;
    };
    const fxDensity = effectDensityForDistance(cameraDistance());
    for (const ev of session.pendingCombat.splice(0)) {
      // Only fights the player is in are player news. 'engaged' is gated to the
      // moment contact is made, so it fires once per battle, not every tick.
      if (ev.attacker !== player && ev.defender !== player) continue;
      const mine = ev.defender === player;
      if (ev.kind === 'strike') {
        // Missing coords means the event lost its payload in transit — surface the
        // news without detonating a blast at the world origin.
        const sx = ev.x;
        const sz = ev.z;
        if (sx === undefined || sz === undefined || !Number.isFinite(sx) || !Number.isFinite(sz)) {
          pushNotification('combat',
            mine ? 'Strategic strike on our soil' : 'Strategic strike lands',
            mine ? 'An enemy warhead has devastated one of your provinces.'
              : 'Your warhead has devastated the target province.');
          maybePlayCombatAlert();
          continue;
        }
        // Always shown — a strategic strike is never LOD-culled. Choreographed in
        // phases so it reads as a real detonation with motion: a blinding flash
        // and core fireball, a shockwave of dust racing outward along the ground,
        // a stalk of smoke climbing from the impact point (smoke rises with age,
        // so older puffs sit higher), then a slow mushroom cap and lingering haze.
        // Held in a closure and fired either immediately or after the travelling
        // warhead below reaches the target, so the strike reads as something that
        // actually flew in rather than an instant flash at the target.
        const detonate = (): void => {
          combatEffects.spawn(EFFECT_KIND.targetFlash, sx, sz, { scale: 3.0 });
          combatEffects.spawn(EFFECT_KIND.explosion, sx, sz, { scale: 2.8 });
          for (let ring = 0; ring < 3; ring += 1) {
            schedule(() => {
              const rad = 40 + ring * 70;
              for (let k = 0; k < 8; k += 1) {
                const ang = (k / 8) * Math.PI * 2 + ring * 0.4;
                combatEffects.spawn(EFFECT_KIND.dust, sx + Math.cos(ang) * rad, sz + Math.sin(ang) * rad,
                  { scale: 1.6 - ring * 0.3, lifetimeMs: 1_600 });
              }
            }, 40 + ring * 130);
          }
          for (let step = 0; step < 6; step += 1) {
            schedule(() => {
              const jitter = (step % 2 === 0 ? 1 : -1) * (6 + step * 3);
              combatEffects.spawn(EFFECT_KIND.smoke, sx + jitter, sz - jitter * 0.5,
                { scale: 1.6 + step * 0.35, lifetimeMs: 6_500 });
              if (step === 2 || step === 4) {
                combatEffects.spawn(EFFECT_KIND.explosion, sx + jitter, sz + jitter, { scale: 1.4 });
              }
            }, 120 + step * 140);
          }
          schedule(() => {
            combatEffects.spawn(EFFECT_KIND.smoke, sx, sz, { scale: 4.2, lifetimeMs: 8_000 });
            for (let k = 0; k < 4; k += 1) {
              const ang = (k / 4) * Math.PI * 2;
              combatEffects.spawn(EFFECT_KIND.smoke, sx + Math.cos(ang) * 34, sz + Math.sin(ang) * 34,
                { scale: 3.0, lifetimeMs: 7_000 });
            }
          }, 900);
          // The province keeps smouldering: a lazy plume every few seconds for ~45s
          // so a freshly struck city reads as devastated well after the blast.
          for (let wisp = 0; wisp < 9; wisp += 1) {
            schedule(() => {
              const drift = (Math.random() - 0.5) * 40;
              combatEffects.spawn(EFFECT_KIND.smoke, sx + drift, sz + (Math.random() - 0.5) * 40,
                { scale: 2.0 + Math.random() * 1.4, lifetimeMs: 5_500 });
            }, 2_500 + wisp * 4_800);
          }
          pushNotification('combat',
            mine ? 'Strategic strike on our soil' : 'Strategic strike lands',
            mine ? 'An enemy warhead has devastated one of your provinces.'
              : 'Your warhead has devastated the target province.',
            { focus: { x: sx, z: sz } });
          maybePlayCombatAlert();
        };
        // Client-only visual: find the launching country's nearest Missile Site
        // to the target so the warhead has a place to visibly fly from. Purely
        // cosmetic re-derivation — the server (src/game/strike.ts) already
        // validated a real site was in range when it resolved the strike.
        let launchX: number | undefined;
        let launchZ: number | undefined;
        let bestDist = Infinity;
        const worldWidth = renderer.manifest?.world.width ?? 0;
        for (const [pidRaw, buildings] of Object.entries(session.state.provinceBuildings)) {
          if (!buildings.missileSite) continue;
          const pid = Number(pidRaw);
          if (session.state.provinceOwners[pid] !== ev.attacker) continue;
          const center = renderer.provinceCenter(pid);
          if (!center) continue;
          const d = wrappedDistance(center[0], center[1], sx, sz, worldWidth);
          if (d < bestDist) { bestDist = d; launchX = center[0]; launchZ = center[1]; }
        }
        if (launchX !== undefined && launchZ !== undefined) {
          // A visible warhead travels from the launch site to the target over a
          // few seconds before the detonation choreography above plays.
          const travelMs = 2_800;
          const start = performance.now();
          const lx = launchX;
          const lz = launchZ;
          // Shortest signed X delta, not a raw subtraction — the map wraps
          // horizontally, and a site near one edge can legitimately be in range
          // of a target near the other.
          const dx = wrappedDeltaX(lx, sx, worldWidth);
          const dz = sz - lz;
          const dir = Math.atan2(dz, dx);
          combatEffects.spawn(EFFECT_KIND.muzzleFlash, lx, lz, { dir, scale: 1.4 });
          const step = (): void => {
            const t = Math.min(1, (performance.now() - start) / travelMs);
            const px = lx + dx * t;
            const pz = lz + dz * t;
            combatEffects.spawn(EFFECT_KIND.projectile, px, pz, { dir, scale: 1.6, lifetimeMs: 260 });
            if (t < 1) schedule(step, 70);
            else detonate();
          };
          step();
        } else {
          detonate();
        }
        continue;
      }
      // World-space visuals for the same event, near-camera only (LOD gated).
      if (fxDensity > 0) {
        const atkSpot = battleSpotFor(ev.attacker, ev.attacker);
        const defSpot = battleSpotFor(ev.defender, ev.defender) ?? battleSpotFor(ev.attacker, ev.defender);
        const spot = ev.x !== undefined && ev.z !== undefined ? { x: ev.x, z: ev.z } : defSpot ?? atkSpot;
        if (spot) {
          if (ev.kind === 'engaged') {
            if (mine) combatEffects.spawn(EFFECT_KIND.targetFlash, spot.x, spot.z, { scale: 1.1 });

          } else if (ev.kind === 'bombardment') {
            if (!ev.weapon && ev.armyId && ev.targetArmyId) {
              landBombardmentTargets.set(ev.armyId, { target: ev.targetArmyId, at: Date.now() });
            }
            const visibleShooter = ev.armyId && hasVisibleShooter(ev.armyId);
            if (ev.weapon === 'air' || ev.weapon === 'antiAir') {
              const flak=ev.weapon==='antiAir';
              const allowed=visibleModel(ev.armyId,flak?13:-1);
              if(flak && allowed && ev.armyId && ev.targetArmyId){
                landBombardmentTargets.set(ev.armyId,{target:ev.targetArmyId,at:Date.now(),air:true});
              }
              const target=visibleModel(ev.targetArmyId);
              const type=flak?'flak':target && target.flying>.35?'air':allowed?.kind===14?'ground':'drop';
              const close=cameraDistance()<670;
              const amount=allowed && close ? type==='drop' ? (allowed.kind===16?3:2) : type==='ground'?3:1 : 1;
              if(!flak && allowed && type!=='air' && ev.armyId)models.onPass?.(ev.armyId,target??spot);
              for(let sequence=0;sequence<amount;sequence++){
                if(pendingAir.length>=64)pendingAir.shift();
                pendingAir.push({at:renderer.unitAnimationTime+(flak&&allowed?.kind===13?.82:0)+sequence*(type==='drop'?.158:.106),
                  source:allowed?ev.armyId:undefined,target:ev.targetArmyId,spot,type,sequence,amount});
              }
            } else if (!visibleShooter) {
              combatEffects.spawn(EFFECT_KIND.explosion,spot.x,spot.z,{height:.4,worldSize:3,lifetimeMs:650});
              combatEffects.spawn(EFFECT_KIND.smoke,spot.x,spot.z,{height:.5,worldSize:2.5,lifetimeMs:2400});
            }
          }
        }
      }
      if (ev.kind === 'airEmergency') {
        const title = ev.action === 'diverted' ? 'Aircraft diverted'
          : ev.action === 'crashed' ? 'Aircraft crash-landed'
            : ev.action === 'evacuated' ? 'Airbase evacuated' : 'Aircraft lost';
        pushNotification('warning', title, undefined,
          ev.x !== undefined && ev.z !== undefined ? { focus: { x: ev.x, z: ev.z } } : {});
      } else if (ev.kind === 'engaged') {
        // Locate the fight on one of the player's engaged stacks so the toast can
        // jump the camera there. 'engaged' fires once per battle server-side, so
        // the only client-side guard needed is a global alert-sound cooldown.
        const spot = mine
          ? Object.values(session.state.armies).find((a) => a.own && a.status === 'engaged')
          : undefined;
        pushNotification('combat', mine ? 'Force under attack' : 'Contact',
          mine ? 'Enemy forces have engaged your line.' : 'Your forces have made contact.',
          spot ? { focus: { x: spot.x, z: spot.z } } : {});
        if (mine) maybePlayCombatAlert();
      } else if (ev.kind === 'retreat') {
        pushNotification('combat', mine ? 'Forces withdrawing' : 'Enemy in retreat',
          mine ? 'A battered stack is pulling back to friendly ground.'
            : 'An enemy stack has broken off and is falling back.');
      } else if (ev.kind === 'destroyed') {
        const id=ev.armyId ?? '';
        const last=lossFrame(lastArmyLandModels.get(id),renderer.unitAnimationTime,terrain);
        lastArmyLandModels.delete(id);
        if(last && session.state.armies[id]?.contact!=='contact') {
          renderer.showArmyDestruction(last.records,last.designs,last.poses);
          if(fxDensity>0)for(const actor of last.actors)actorLoss(combatEffects,actor,Date.now(),water,terrain);
        }
        pushNotification('combat', mine ? 'Stack destroyed' : 'Enemy stack destroyed',
          mine ? 'One of your armies has been wiped out.' : 'You have annihilated an enemy army.');
      } else if (ev.kind === 'bombardment') {
        // Continuous artillery emits frequent visual pulses. Keep those effects,
        // but rate-limit the corresponding toast per pair of belligerents.
        const noticeKey = `${ev.attacker}:${ev.defender}:${ev.weapon ?? 'artillery'}`;
        const now = Date.now();
        if (now - (lastBombardmentNoticeAt.get(noticeKey) ?? 0) >= 30_000) {
          lastBombardmentNoticeAt.set(noticeKey, now);
          const title = ev.weapon === 'antiAir' ? mine ? 'Under Anti-Air fire' : 'Anti-Air firing'
            : ev.weapon === 'air' ? mine ? 'Under air attack' : 'Air attack'
            : mine ? 'Under bombardment' : 'Artillery firing';
          pushNotification('combat', title, undefined,
            ev.x !== undefined && ev.z !== undefined ? { focus: { x: ev.x, z: ev.z } } : {});
        }
      } else if (ev.kind === 'reinforced') {
        pushNotification('combat', 'Battle reinforced', 'Another army has joined an active direction.');
      } else if (ev.kind === 'battleEnded') {
        const involved = ev.attacker === player || ev.defender === player;
        if (!involved) {
          pushNotification('information', 'Battle ended', 'Surviving armies are resuming valid orders.');
        } else if (ev.survivorCountryId === player) {
          pushNotification('combat', 'Battle won', 'Your forces held the field; survivors are resuming orders.');
        } else if (ev.survivorCountryId === null) {
          pushNotification('combat', 'Battle ended in mutual destruction', 'Neither side held the field.');
        } else {
          pushNotification('warning', 'Battle lost', 'Your forces were driven from the field.');
        }
      }
    }
    for (const cap of session.pendingCaptures.splice(0)) {
      if (selection.selectedProvinceId === cap.provinceId) selection.refreshProvince();
      // Only surface captures the player is involved in.
      if (cap.toCountryId !== player && cap.fromCountryId !== player && cap.liberatedByCountryId !== player) continue;
      const to = session.state.countries[cap.toCountryId]?.name ?? '?';
      const from = session.state.countries[cap.fromCountryId]?.name ?? '?';
      if (cap.liberatedByCountryId !== undefined && cap.fromCountryId !== player) {
        const liberator = session.state.countries[cap.liberatedByCountryId]?.name ?? 'Your partner';
        pushNotification('combat', 'Province liberated',
          cap.liberatedByCountryId === player ? `Returned the province to ${to}.` : `${liberator} returned the province to you.`);
        continue;
      }
      pushNotification('combat',
        cap.toCountryId === player ? 'Province captured' : 'Province lost',
        cap.toCountryId === player ? `Taken from ${from}` : `${to} took it from you`);
    }
  }


  function clear(): void {
    for (const id of timers) window.clearTimeout(id);
    timers.clear();pendingAir.length=0;
    lastCombatAlertAt = 0;
    lastBombardmentNoticeAt.clear();
  }

  return { syncCombatMarkers, drainSessionEvents, releaseAir, clear };
}
