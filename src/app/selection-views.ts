import { designFor } from '../../unit-art/collection/catalog';
import type { RemoteGameSession } from '../client/remote-session';
import type { ProjectedArmy } from '@ironfronts/protocol';
import { aggregateTroopStat, armyActivityLabel, summarizeBattleFronts } from '../ui/army-presentation';
import type { ArmyStackView, SelectedProvince } from '../ui/ui-state';
import { formatEta } from '../ui/shell/dom';
import { realSecondsForHours } from '../game/session/simulation-speeds';
import { createCatalogPresentation, type BuildingId, type WorkOrderView } from './catalog-presentation';

const PORT_TRANSIT_STATUSES = new Set(['embarking', 'disembarking']);

export type TargetingMode = 'move' | 'attack' | 'repeat-attack' | 'patrol' | 'retreat' | 'split' | 'strike' | null;

export function armyCommandAvailability(view: ProjectedArmy, fresh: boolean, targetingMode: TargetingMode, now = Date.now()) {
  const inCloseCombat = view.status === 'engaged' && Boolean(view.battleFronts?.length);
  const transport = view.composition?.transport;
  const embarked = view.status === 'atSea' && transport && transport.shipCount === view.composition?.unitCount;
  const inPortTransit = PORT_TRANSIT_STATUSES.has(view.status);
  const ready = fresh && view.own && !view.upgrade;
  const canAct = ready && view.status !== 'engaged' && view.status !== 'retreating' && !inPortTransit;
  const airborne = view.composition?.airMode === 'airborne';
  const delayActive = (view.movementDelay?.wait?.resumeAtEpochMs ?? 0) > now;
  const delayDisabledReason = !fresh ? 'Waiting for an update from the game server.'
    : !view.own ? 'Only your armies can receive orders.'
      : view.movementDelay?.unavailable ?? (view.movementDelay?.orderSerial === undefined
        ? 'Issue a movement order first.' : undefined);
  return {
    canMove: ready && !inCloseCombat && view.status !== 'retreating' && !inPortTransit,
    canAttack: canAct && view.composition?.airMode !== 'truck', canSplit: canAct && !embarked && !delayActive && !airborne,
    canDelay: !delayDisabledReason && !view.composition?.airMode,
    delayDisabledReason,
    delayActive,
    canRetreat: ready && view.status === 'engaged' && Boolean(view.legalRetreatExits?.length),
    canStop: canAct && Boolean(airborne || view.moveOrder || view.artillery?.targetArmyId || view.queuedOrders?.length
      || view.air?.pendingMission || view.air?.pendingGroundOrder || targetingMode),
    canUpgrade: ready && view.upgradeQuote?.canStart === true,
    canSetStance: fresh && view.own,
  };
}

export function pendingAirOrderLabel(air: ProjectedArmy['air']): string | undefined {
  if (air?.pendingGroundOrder) return `Truck move queued (${Math.round(air.pendingGroundOrder.x)}, ${Math.round(air.pendingGroundOrder.z)})`;
  const pending = air?.pendingMission;
  if (!pending) return undefined;
  if (pending.kind === 'patrol') return `Patrol queued (${Math.round(pending.center.x)}, ${Math.round(pending.center.z)})`;
  if (pending.kind === 'attack') return pending.repeat ? 'Repeat attack queued' : 'Attack queued';
  return 'Flight to airbase queued';
}

/** Builds HUD views from the fog-filtered session and local selection details. */
export function createSelectionViews(session: RemoteGameSession) {
  const { gameUnit, gameUnitLabel, buildingLabel, orderPercent, orderEtaSeconds, trainingCatalogue, constructionCatalogue } =
    createCatalogPresentation(session);

  function projectSelectedArmy(
    view: NonNullable<ReturnType<RemoteGameSession['army']>>,
    awaitingMoveTarget: boolean,
    targetingMode: TargetingMode,
    showQueueCount = true,
  ): ArmyStackView {
    const owner = session.state.countries[view.ownerCountryId];
    const now = session.serverNow();
    const wait = view.movementDelay?.wait;
    const isWaiting = wait !== undefined && wait.resumeAtEpochMs > now && view.status !== 'engaged';
    const waitRemainingMs = isWaiting ? wait.resumeAtEpochMs - now : 0;
    const waitDurationMs = isWaiting ? wait.resumeAtEpochMs - wait.scheduledAtEpochMs : 0;
    const comp = view.composition;
    const artillery = view.artillery;
    const artilleryTarget = artillery?.outgoingDamagePerGameHour !== undefined && artillery.targetArmyId
      ? session.army(artillery.targetArmyId)?.composition : undefined;
    const inCloseCombat = view.status === 'engaged' && Boolean(view.battleFronts?.length);
    const combat = view.status === 'moving' && !isWaiting ? 'moving'
      : inCloseCombat ? 'engaged'
      : view.status === 'retreating' ? 'retreating' : 'idle';
    const cargoByType = new Map(comp?.transport?.cargo.map(group => [group.typeId, group]));
    const groups = comp?.groups.map(group => {
      const cargo = cargoByType.get(group.typeId);
      const carrier = Boolean(cargo);
      return {
        typeId: group.typeId,
        visualTypeId: group.truck || carrier ? designFor(group.typeId, true)?.id
          ?? (group.truck ? 'airplane-truck' : undefined) : undefined,
        cargo: carrier,
        label: cargo ? `${gameUnitLabel(group.typeId)} cargo`
          : group.truck ? `Airplane Truck · ${gameUnitLabel(group.typeId)}` : gameUnitLabel(group.typeId),
        count: cargo?.shipCount ?? group.count,
        health: cargo?.health ?? group.health,
      };
    });
    const scaledManifestationProfile = (profile: { soft: number; light: number; heavy: number; ship?: number; submarine?: number; aircraft?: number } | undefined) =>
      profile ? {
        soft: profile.soft * (comp?.unitCount ?? 0),
        light: profile.light * (comp?.unitCount ?? 0),
        heavy: profile.heavy * (comp?.unitCount ?? 0),
        ship: (profile.ship ?? 0) * (comp?.unitCount ?? 0),
        submarine: (profile.submarine ?? 0) * (comp?.unitCount ?? 0),
        aircraft: (profile.aircraft ?? 0) * (comp?.unitCount ?? 0),
      } : undefined;
    const queuedActivity = showQueueCount && view.queuedOrders?.length
      ? `${view.queuedOrders.length} ${view.queuedOrders.length === 1 ? 'order' : 'orders'} queued` : null;
    const baseActivity = [isWaiting ? 'Delayed' : armyActivityLabel(view.status, awaitingMoveTarget, view.own),
      queuedActivity].filter(Boolean).join(' · ');
    const refuelSeconds = view.air?.refuelRemaining ? realSecondsForHours(view.air.refuelRemaining, session.speedFor('combat')) : undefined;
    const airActivity = view.air?.lastError ?? (refuelSeconds !== undefined ? 'Refuelling'
      : comp?.airMode === 'grounded' ? 'Grounded'
      : comp?.airMode === 'truck' && !comp.transport ? `Airplane Truck · ${baseActivity}`
      : view.air?.mission === 'patrol' ? view.status === 'idle' ? 'On patrol' : 'Flying to patrol'
      : view.air?.mission === 'return' ? 'Returning to airbase'
      : view.air?.mission === 'divert' ? 'Diverting to an airbase'
      : view.air?.mission === 'attack' ? 'Flying to attack'
      : comp?.airMode === 'airborne' ? 'In flight' : undefined);
    const activity = !session.fresh ? 'Reconnecting ? state may be stale'
      : session.pendingForArmy(view.id) ? 'Order pending confirmation'
        : view.queuedOrderError ? `Queue stopped: ${view.queuedOrderError}`
          : [airActivity ?? (comp?.transport ? `${baseActivity} · Transport Level ${comp.transport.level}` : baseActivity),
            airActivity ? queuedActivity : null,
            pendingAirOrderLabel(view.air)].filter(Boolean).join(' · ');
    const motionElapsedMs = view.motion?.sampledAtEpochMs === undefined
      ? 0 : Math.max(0, session.serverNow() - view.motion.sampledAtEpochMs);
    const motionDurationMs = view.motion?.durationMs ?? 0;
    const battle = inCloseCombat ? summarizeBattleFronts(view.battleFronts) : null;
    const navalElapsedMs = view.navalPhase
      ? Math.max(0, session.serverNow() - view.navalPhase.sampledAtEpochMs) : 0;
    const navalRemainingMs = view.navalPhase
      ? Math.max(0, view.navalPhase.remainingMs - navalElapsedMs) : 0;
    const movementRemainingMs = view.motion
      ? Math.max(0, motionDurationMs - motionElapsedMs) : 0;
    const arrivalElapsedMs = view.arrival
      ? Math.max(0, session.serverNow() - view.arrival.sampledAtEpochMs) : 0;
    const arrivalRemainingMs = view.arrival
      ? Math.max(0, view.arrival.remainingMs - arrivalElapsedMs) : undefined;
    const movementProgress = view.motion && motionDurationMs > 0
      ? Math.min(1, (view.motion.progress ?? 0)
        + motionElapsedMs / (motionDurationMs / Math.max(0.0001, 1 - (view.motion.progress ?? 0))))
      : undefined;
    const combatProgress = battle
      ? Math.max(0, Math.min(1, Math.max(
        battle.friendly.baselineHp > 0 ? 1 - battle.friendly.hp / battle.friendly.baselineHp : 0,
        battle.enemy.baselineHp > 0 ? 1 - battle.enemy.hp / battle.enemy.baselineHp : 0,
      ))) : undefined;
    const activityKind = view.status === 'engaged' ? 'combat'
      : isWaiting ? 'delayed'
      : view.status === 'retreating' ? 'retreating'
      : view.status === 'embarking' ? 'embarking'
      : view.status === 'atSea' ? 'atSea'
      : view.status === 'disembarking' ? 'disembarking'
      : view.status === 'moving' ? 'moving'
      : 'holding';
    const activityRemainingSeconds = isWaiting ? waitRemainingMs / 1_000 : battle?.estimatedRealSeconds
      ?? refuelSeconds ?? (arrivalRemainingMs !== undefined ? arrivalRemainingMs / 1_000
        : view.navalPhase ? navalRemainingMs / 1_000
          : view.motion ? movementRemainingMs / 1_000 : undefined);
    const activityProgress = view.air?.refuelRemaining && view.air.refuelTotal
      ? 1 - view.air.refuelRemaining / view.air.refuelTotal : isWaiting ? 1 - waitRemainingMs / waitDurationMs : view.navalPhase
      ? Math.min(1, Math.max(0, 1 - navalRemainingMs / Math.max(1, view.navalPhase.durationMs)))
      : battle ? combatProgress : movementProgress;
    const activityDurationSeconds = refuelSeconds !== undefined && view.air?.refuelTotal
      ? realSecondsForHours(view.air.refuelTotal, session.speedFor('combat'))
      : isWaiting ? waitDurationMs / 1_000 : view.navalPhase ? view.navalPhase.durationMs / 1_000
      : battle?.estimatedRealSeconds !== null && battle?.estimatedRealSeconds !== undefined
        ? battle.estimatedRealSeconds / Math.max(0.0001, 1 - (combatProgress ?? 0))
        : view.motion && movementRemainingMs > 0
          ? movementRemainingMs / 1_000 / Math.max(0.0001, 1 - (movementProgress ?? 0)) : undefined;
    const moveDisabledReason = !session.fresh
      ? 'Waiting for an authoritative update from the game server.'
      : inCloseCombat
        ? 'This formation is currently locked in close combat.'
        : view.status === 'retreating'
          ? 'This formation is withdrawing and cannot receive a new move order.'
          : PORT_TRANSIT_STATUSES.has(view.status)
            ? 'This formation is embarking or disembarking.'
            : 'Movement is unavailable in the current state.';
    return {
      id: view.id,
      country: view.ownerName,
      countryColor: view.ownerColor,
      ownerUsername: owner?.username,
      diplomacyCountryId: !view.own && owner?.controller === 'player' ? owner.id : undefined,
      name: view.name,
      identified: comp !== null,
      contactTypeCount: view.contactTypeCount,
      unitCount: comp?.unitCount ?? 0,
      strength: comp ? Math.min(1, comp.unitCount / 12) : 0,
      health: comp?.health ?? 0,
      hp: comp?.hp,
      maxHp: comp?.maxHp,
      stance: comp?.stance,
      inSupply: comp?.inSupply,
      selected: true,
      combat,
      moveOrder: view.moveOrder,
      groups,
      speed: comp?.speed === undefined ? undefined : comp.speed * session.speedFor('movement'),
      combatSpeed: session.speedFor('combat'),
      resourceSpeed: session.speedFor('resources'),
      domain: comp?.domain,
      airMode: comp?.airMode,
      airRange: view.air?.radius,
      antiAirRange: comp?.antiAirRange,
      airDefensePerPass: comp?.airDefensePerPass,
      airHome: view.air?.homeName ?? (view.air?.homeProvinceId === undefined ? undefined : `Province ${view.air.homeProvinceId}`),
      airRepeat: view.air?.repeat,
      transportLevel: comp?.transport?.level,
      transportShipCount: comp?.transport?.shipCount,
      transportHealth: comp?.transport?.health,
      attack: scaledManifestationProfile(comp?.combatProfile?.attack)
        ?? aggregateTroopStat(groups, 'attack', gameUnit),
      defense: scaledManifestationProfile(comp?.combatProfile?.defense)
        ?? aggregateTroopStat(groups, 'defense', gameUnit),
      activity: view.upgrade
        ? `Upgrading · ${formatEta(realSecondsForHours(view.upgrade.remainingHours, session.speedFor('training')))} remaining`
        : activity,
      activityKind,
      upgrading: Boolean(view.upgrade),
      upgradeQuote: view.upgradeQuote,
      activityRemainingSeconds,
      activityDurationSeconds,
      activityProgress,
      activitySampledAtEpochMs: Date.now(),
      arrivalSeconds: arrivalRemainingMs !== undefined ? arrivalRemainingMs / 1_000 : undefined,
      delayedArrivalEpochMs: isWaiting && view.arrival ? view.arrival.sampledAtEpochMs + view.arrival.remainingMs : undefined,
      movementProgress,
      own: view.own,
      awaitingMoveTarget: view.own && awaitingMoveTarget,
      // 'strike' is a nation-level order, not an army targeting mode — the army
      // card never reflects it.
      targetingMode: view.own && targetingMode !== 'strike' ? targetingMode : null,
      ...armyCommandAvailability(view, session.fresh, targetingMode, now),
      moveDisabledReason: view.upgrade ? 'This army is upgrading and cannot move yet.' : moveDisabledReason,
      supply: view.supply,
      legalRetreatExits: view.legalRetreatExits,
      battleFronts: view.battleFronts,
      artillery: artilleryTarget && artillery
        ? { ...artillery, targetHealth: { hp: artilleryTarget.hp, maxHp: artilleryTarget.maxHp } }
        : artillery,
    };
  }

  /** Build the province card from fog-aware GameState + the renderer-supplied
   *  name/terrain for `provinceId` (which must be the selected province). */
  function projectSelectedProvince(
    provinceId: number, name: string, terrain: string,
  ): SelectedProvince {
    const summary = session.describeProvince(provinceId);
    const owner = session.state.countries[summary.ownerId];
    const daily = summary.dailyProduction;
    const resourceSpeed = session.speedFor('resources');
    const buildings = session.state.provinceBuildings[provinceId]
      ?? (summary.isOwn ? { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0 } : null);
    return {
      id: provinceId,
      name,
      owner: summary.ownerName,
      ownerColor: summary.ownerColor,
      ownerUsername: owner?.username,
      diplomacyCountryId: !summary.isOwn && owner?.controller === 'player' ? owner.id : undefined,
      terrain,
      dailyProduction: daily && {
        ...daily, amount: daily.amount * resourceSpeed, funds: daily.funds * resourceSpeed,
        manpower: daily.manpower * resourceSpeed,
      },
      isOwn: summary.isOwn,
      occupied: summary.occupied,
      coastal: false,
      buildingCount: summary.buildingCount,
      buildings,
      producible: summary.isOwn
        ? trainingCatalogue(provinceId)
        : [],
      // Only the head order is being worked; it carries live progress/eta.
      queue: buildings
        ? (session.state.productionQueues[provinceId] as Array<WorkOrderView & { id: string; unitTypeId: string }> ?? []).map((o, i) => ({
            orderId: o.id, id: o.unitTypeId, label: gameUnitLabel(o.unitTypeId),
            progress: i === 0 ? orderPercent(o) / 100 : 0,
            etaSeconds: i === 0 && o.workRate !== 0 ? orderEtaSeconds(o, 'training') : 0,
            paused: i === 0 && o.workRate === 0,
          }))
        : [],
      buildable: summary.isOwn ? constructionCatalogue(provinceId) : [],
      construction: buildings
        ? (session.state.constructionQueues[provinceId] as Array<WorkOrderView & { id: string; buildingId: BuildingId; targetTier?: number }> ?? []).map((o, i) => ({
            orderId: o.id, id: o.buildingId, targetTier: o.targetTier, label: `${buildingLabel(o.buildingId)}${(o.targetTier ?? 1) > 1 ? ` Level ${o.targetTier}` : ''}`,
            progress: i === 0 ? orderPercent(o) / 100 : 0, etaSeconds: i === 0 ? orderEtaSeconds(o, 'construction') : 0,
          }))
        : [],
      rally: summary.isOwn ? session.rallyPoint(provinceId) : null,
      commandPending: session.pendingForProvince(provinceId),
      canSetRally: summary.isOwn && session.canSetRally(provinceId),
    };
  }

  return { projectSelectedArmy, projectSelectedProvince };
}
