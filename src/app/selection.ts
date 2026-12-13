import { showGameConfirmation } from './game-confirmation';
import { airFacilityLevel } from '../game/air/bases';
import { chooseArmyUpgrade, type UpgradeArmyOption } from '../ui/army-upgrade-dialog';
import { showArmyDelayDialog, type DelayArmyRow } from '../ui/army-delay-dialog';
import { chooseSplitArmy, type SplitSelection } from '../ui/split-army-dialog';
import { describeOrderFailure } from '../ui/order-feedback';
import { AudioManager } from '../audio/audio-manager';
import type { UiStore } from '../ui/ui-state';
import type { ArmyPanelCommand } from '../ui/army';
import type { WorldRenderer } from '../renderer';
import type { HoverInfo } from '../rendering/types';
import { armyMapOrderCommand, type GroupArmyCommand, type RemoteGameSession } from '../client/remote-session';
import type { Notify } from './notifications';
import { createCatalogPresentation, type BuildingId } from './catalog-presentation';
import { armyCommandAvailability, createSelectionViews, type TargetingMode } from './selection-views';
import { combineArmyViews } from './combined-army-view';
import { priceSelectedRefits } from '../game/units/group-upgrade-pricing';
import { canAffordArmyUpgrade } from '../game/units/upgrades';
import { diplomacyRelation } from './diplomacy-presentation';
import type { ProjectedArmy, ProvinceQueueKind, QueuedArmyOrder } from '@ironfronts/protocol';

type QueuedAttackOrder = Exclude<QueuedArmyOrder, { kind: 'move' }>;
type AttackChoice = QueuedAttackOrder | { kind: 'invalid'; reason: string };

export function createSelection(
  session: RemoteGameSession,
  renderer: WorldRenderer,
  uiStore: UiStore,
  audio: AudioManager,
  pushNotification: Notify,
  syncArmyMarkers: () => void,
  signal: AbortSignal,
) {
  const { gameUnitLabel, buildingLabel } = createCatalogPresentation(session);
  const { projectSelectedArmy, projectSelectedProvince } = createSelectionViews(session);

  let selectedArmyIds = new Set<string>();
  let inspectingForeignArmy = false;
  let selectionLifetime = new AbortController();
  let delayLifetime = new AbortController();
  let groupDispatch = Promise.resolve();
  let awaitingMoveTarget = false;
  let targetingMode: TargetingMode = null;
  let pendingSplit: SplitSelection | null = null;
  // Selected province: id + the renderer-supplied labels, kept so the card can be
  // re-projected from GameState (e.g. after a capture) without a reselect.
  let selectedProvinceId: number | null = null;
  let selectedProvinceName = '';
  let selectedProvinceTerrain = '';

  function singleArmyId(): string | undefined {
    return selectedArmyIds.size === 1 ? selectedArmyIds.values().next().value : undefined;
  }

  function selectedOwnedArmies(): ProjectedArmy[] {
    return [...selectedArmyIds].flatMap(id => {
      const army = session.army(id);
      return army?.own ? [army] : [];
    });
  }

  function setArmySelection(ids: Iterable<string>, foreign = false, keepTargeting = false, pruned = false): void {
    if (!pruned) {
      // Automatic removal after a merge/loss must not cancel commands already
      // issued to the other selected armies while their paced queue drains.
      selectionLifetime.abort();
      selectionLifetime = new AbortController();
      delayLifetime.abort();
      delayLifetime = new AbortController();
    }
    selectedArmyIds = new Set(ids);
    if(renderer.camera?.follow?.id && singleArmyId()!==renderer.camera.follow.id)renderer.camera.follow.stop();
    inspectingForeignArmy = foreign;
    if (!keepTargeting) {
      targetingMode = null;
      awaitingMoveTarget = false;
      pendingSplit = null;
    }
  }

  function dispatchGroup(
    label: string, commands: readonly GroupArmyCommand[], skipped: readonly string[] = [], onAccepted?: () => void,
  ): void {
    const lifetime = AbortSignal.any([signal, selectionLifetime.signal]);
    // Waypoint clicks can arrive before an earlier request is acknowledged.
    // Preserve click order for each army without serializing the armies in one batch.
    groupDispatch = groupDispatch.then(async () => {
      if (lifetime.aborted) return;
      const results = commands.length ? await session.submitArmyCommands(commands, lifetime) : [];
      if (signal.aborted) return;
      const accepted = results.filter(result => result.ok).length;
      const missed = skipped.length + results.length - accepted;
      const reasons = [...new Set([...skipped, ...results.flatMap(result => result.reason ? [result.reason] : [])])];
      if (accepted > 0) onAccepted?.();
      const units = accepted === 1 ? 'army' : 'armies';
      pushNotification(missed ? 'warning' : 'information', `${label} · ${accepted} ${units}`,
        missed ? `${missed} skipped. ${reasons.slice(0, 2).join(' ')}` : undefined);
    });
  }
  function handleProduce(provinceId: number, unitTypeId: string): void {
    const result = session.produce(provinceId, unitTypeId, () => {
      pushNotification('information', `${gameUnitLabel(unitTypeId)} queued`, 'Added to the training queue.');
    });
    if (!result.ok) {
      pushNotification('warning', 'Production', result.reason ?? 'Cannot build that here.');
      return;
    }
    if (selectedProvinceId === provinceId) refreshSelectedProvince();
  }

  function handleBuild(provinceId: number, buildingId: string): void {
    const result = session.build(provinceId, buildingId as BuildingId, () => {
      pushNotification('information', `${buildingLabel(buildingId as BuildingId)} queued`, 'Added to the construction queue.');
    });
    if (!result.ok) {
      pushNotification('warning', 'Construction', result.reason ?? 'Cannot build that here.');
      return;
    }
    if (selectedProvinceId === provinceId) refreshSelectedProvince();
  }

  function handleCancelProvinceOrder(provinceId: number, queue: ProvinceQueueKind, orderId: string): void {
    const result = session.cancelProvinceOrder(provinceId, queue, orderId);
    if (!result.ok) {
      pushNotification('warning', 'Cancel order', result.reason ?? 'Unable to cancel that order.');
      return;
    }
    if (selectedProvinceId === provinceId) refreshSelectedProvince();
  }
  // ---- army selection + orders --------------------------

  /** Arm strategic-strike targeting: the next map click on an enemy province asks
   *  for confirmation, then spends a warhead. Nation-level, no army selection. */
  function armStrike(session: RemoteGameSession): void {
    const ready = session.ownCountry.warheads ?? 0;
    if (ready < 1) {
      pushNotification('warning', 'No warhead ready',
        'Build a Missile Site to stockpile strategic warheads.');
      return;
    }
    renderer.camera?.follow?.stop();
    targetingMode = 'strike';
    awaitingMoveTarget = false;
    pushNotification('warning', 'Strategic strike armed',
      `Click an enemy province within Missile Site range. ${ready} warhead${ready === 1 ? '' : 's'} ready · Esc to cancel.`);
  }

  /** A one-shot red reticle that snaps onto the click point and fades. Pure DOM,
   *  no renderer pipeline — the immediate "acknowledged" cue for an attack order. */
  let attackFlashEl: HTMLDivElement | null = null;
  function attackArmyAt(clientX: number, clientY: number): string | undefined {
    let neutral: string | undefined;
    for (const id of renderer.pickArmiesAt(clientX, clientY)) {
      const army = session.army(id);
      if (!army || army.own) continue;
      const relation = diplomacyRelation(session, army.ownerCountryId);
      if (relation === 'war') return id;
      if (relation === 'neutral') neutral ??= id;
    }
    return neutral;
  }

  function moveTargetAt(clientX: number, clientY: number) {
    const id = renderer.pickProvinceCenterAt(clientX, clientY);
    const center = id !== null && airFacilityLevel(session.state.provinceBuildings[id]) ? renderer.provinceCenter(id) : null;
    return center ?? renderer.groundPointAt(clientX, clientY);
  }

  function attackTargetAt(clientX: number, clientY: number) {
    const targetArmyId = attackArmyAt(clientX, clientY);
    let landTarget: AttackChoice | undefined;
    return (groups?: readonly { typeId: string }[]): AttackChoice => {
      if (targetArmyId && session.army(targetArmyId)?.composition?.airMode === 'airborne') {
        return { kind: 'attackArmy', targetArmyId };
      }
      const domains = groups?.map(group => session.unit(group.typeId)?.domain);
      if (domains?.length && (domains.includes('naval') || domains.every(domain => domain === 'air'))) {
        return targetArmyId ? { kind: 'attackArmy', targetArmyId }
          : { kind: 'invalid', reason: 'Choose a detected hostile formation.' };
      }
      if (groups?.length && groups.every(group => session.unit(group.typeId)?.baseId === 'artillery')) {
        return targetArmyId ? { kind: 'attackArmy', targetArmyId }
          : { kind: 'invalid', reason: 'Choose an enemy army within artillery range.' };
      }
      return landTarget ??= landAttackTargetAt(clientX, clientY, targetArmyId);
    };
  }

  function landAttackTargetAt(clientX: number, clientY: number, targetArmyId?: string): AttackChoice {
    const ground = renderer.groundPointAt(clientX, clientY);
    const provinceId = ground ? renderer.provinceIdAtWorld(ground[0], ground[1]) : -1;
    const centerProvinceId = renderer.pickProvinceCenterAt(clientX, clientY);
    if (centerProvinceId !== null && !session.ownsProvince(centerProvinceId)) {
      const center = renderer.provinceCenter(centerProvinceId);
      if (center) return {
        kind: 'attackProvince', provinceId: centerProvinceId, x: center[0], z: center[1],
      };
    }
    if (targetArmyId) return { kind: 'attackArmy', targetArmyId };
    if (!ground || provinceId < 0) {
      return { kind: 'invalid', reason: 'Aim at an enemy army or a province centre to attack.' };
    }
    if (session.ownsProvince(provinceId)) {
      return { kind: 'invalid', reason: "That is your own territory — you can't attack it." };
    }
    return { kind: 'attackProvince', provinceId, x: ground[0], z: ground[1] };
  }

  function flashAttackTarget(clientX: number, clientY: number): void {
    if (!attackFlashEl) {
      attackFlashEl = document.createElement('div');
      attackFlashEl.className = 'ifg-attack-flash';
      attackFlashEl.setAttribute('aria-hidden', 'true');
      document.body.append(attackFlashEl);
    }
    const el = attackFlashEl;
    el.style.left = `${clientX}px`;
    el.style.top = `${clientY}px`;
    el.classList.remove('is-firing');
    void el.offsetWidth; // restart the animation
    el.classList.add('is-firing');
  }

  function handleSplitTarget(clientX: number, clientY: number): boolean {
    const split = pendingSplit;
    const parentId = singleArmyId();
    if (targetingMode !== 'split' || !split || !parentId || !session.ownsArmy(parentId)) return false;
    let order: QueuedArmyOrder;
    if (split.action === 'attack') {
      const target = attackTargetAt(clientX, clientY)(split.groups);
      if (target.kind === 'invalid') {
        pushNotification('warning', 'Choose an attack target', target.reason);
        return true;
      }
      order = target;
    } else {
      const ground = moveTargetAt(clientX, clientY);
      if (!ground) return true;
      order = { kind: 'move', x: ground[0], z: ground[1] };
    }

    pendingSplit = null;
    targetingMode = null;
    const lifetime = selectionLifetime.signal;
    const result = session.orderSplit(parentId, split.groups, order, (detachmentId) => {
      if (signal.aborted) return;
      if (split.action === 'attack') flashAttackTarget(clientX, clientY);
      void audio.playUiCue(split.action === 'move' ? 'move' : 'confirm');
      if (detachmentId && !lifetime.aborted && singleArmyId() === parentId && targetingMode === null && session.ownsArmy(detachmentId)) {
        setArmySelection([detachmentId]);
        refreshSelectedArmy(session);
        syncArmyMarkers();
      }
    });
    if (!result.ok) pushNotification('warning', 'Split failed', result.reason);
    refreshSelectedArmy(session);
    return true;
  }

  function handleGroupTarget(clientX: number, clientY: number, enqueue: boolean, mode: 'move' | 'attack'): void {
    const commands: GroupArmyCommand[] = [];
    const skipped: string[] = [];
    const target = mode === 'attack' ? attackTargetAt(clientX, clientY) : undefined;
    const ground = mode === 'move' ? moveTargetAt(clientX, clientY) : null;
    for (const army of selectedOwnedArmies()) {
      const available = armyCommandAvailability(army, session.fresh, mode);
      if (!(mode === 'move' ? available.canMove : available.canAttack)) {
        skipped.push(army.upgrade ? 'Some armies are upgrading.' : 'Some armies cannot receive this order right now.');
        continue;
      }
      const order = target ? target(army.composition?.groups)
        : ground ? { kind: 'move' as const, x: ground[0], z: ground[1] }
          : { kind: 'invalid' as const, reason: 'Choose a destination on the map.' };
      if (order.kind === 'invalid') skipped.push(order.reason);
      else commands.push(armyMapOrderCommand(army.id, order, enqueue));
    }
    if (!enqueue) {
      targetingMode = null;
      awaitingMoveTarget = false;
      pendingSplit = null;
    }
    dispatchGroup(`${mode === 'move' ? 'Move' : 'Attack'} ${enqueue ? 'queued' : 'issued'}`, commands, skipped, () => {
      if (mode === 'attack' && !enqueue) flashAttackTarget(clientX, clientY);
      void audio.playUiCue(mode === 'move' ? 'move' : 'confirm');
    });
    refreshSelectedArmy(session);
    syncArmyMarkers();
  }

  function handleMapClick(
    renderer: WorldRenderer, session: RemoteGameSession, clientX: number, clientY: number,
    shiftKey = false,
  ): boolean {
    // 0. Armed strategic strike -> confirm, then spend a warhead on the province.
    if (targetingMode === 'strike') {
      const ground = renderer.groundPointAt(clientX, clientY);
      const provinceId = renderer.provinceIdAt(clientX, clientY);
      targetingMode = null;
      if (!ground || provinceId < 0) {
        pushNotification('warning', 'Strike aborted', 'Aim at land inside an enemy province.');
        return true;
      }
      if (session.ownsProvince(provinceId)) {
        pushNotification('warning', 'Strike aborted', 'That is your own territory.');
        return true;
      }
      const ownerId = session.state.provinceOwners[provinceId] ?? 0;
      const ownerName = session.state.countries[ownerId]?.name;
      void showGameConfirmation('Launch strategic strike?',
        ownerName
          ? `Devastate ${ownerName}'s province. This expends one warhead and forces open war.`
          : 'Devastate this province. This expends one warhead.',
        signal,
      ).then((confirmed) => {
        if (!confirmed) return;
        const result = session.orderStrike(provinceId, ground[0], ground[1], () => {
          void audio.playUiCue('confirm');
          pushNotification('combat', 'Strike authorised', 'The warhead is away.');
        });
        if (!result.ok) {
          pushNotification('warning', 'Strike failed', result.reason ?? 'The strike could not be ordered.');
        }
      });
      return true;
    }
    if (handleSplitTarget(clientX, clientY)) return true;
    if (selectedArmyIds.size > 1 && (targetingMode === 'move' || targetingMode === 'attack')) {
      handleGroupTarget(clientX, clientY, shiftKey, targetingMode);
      return true;
    }
    const selectedArmyId = singleArmyId();
    const selected = selectedArmyId ? session.army(selectedArmyId) : null;
    if (targetingMode === 'patrol' && selectedArmyId && session.ownsArmy(selectedArmyId)) {
      const ground = renderer.groundPointAt(clientX, clientY);
      if (!ground) return true;
      const result = session.orderPatrol(selectedArmyId, ground[0], ground[1]);
      if (!result.ok) pushNotification('warning', 'Patrol', result.reason);
      targetingMode = null;
      refreshSelectedArmy(session);
      syncArmyMarkers();
      return true;
    }
    // 1. Armed destination order -> issue to the clicked ground point. Holding
    //    Shift queues it as a waypoint after the army's current/last-queued
    //    order instead, and keeps the Move command armed for more waypoints —
    //    like 0ad's shift-click move queue. A plain click always still cancels
    //    aiming and issues (or replaces) the immediate order.
    const queuedMode = shiftKey && selectedArmyId && session.ownsArmy(selectedArmyId)
      && (targetingMode === 'move' || targetingMode === 'attack') ? targetingMode : undefined;
    if (queuedMode && selectedArmyId) {
      const queued = queuedMode === 'move'
        ? (() => {
          const ground = moveTargetAt(clientX, clientY);
          return ground ? { kind: 'move' as const, x: ground[0], z: ground[1] }
            : { kind: 'invalid' as const, reason: 'Choose a destination on the map.' };
        })()
        : attackTargetAt(clientX, clientY)(selected?.composition?.groups);
      if (queued.kind === 'invalid') {
        pushNotification('warning', 'Invalid queued order', queued.reason);
      } else {
        const result = session.queueArmyOrder(selectedArmyId, queued);
        if (!result.ok) { pushNotification('warning', 'Order queue rejected', result.reason); return true; }
        void audio.playUiCue(queuedMode === 'move' ? 'move' : 'confirm');
        pushNotification('information', `${queuedMode === 'move' ? 'Move' : 'Attack'} queued`,
          'Keep Shift held to add more destinations. Dashed arrows mark queued orders.');
        syncArmyMarkers();
        refreshSelectedArmy(session);
      }
      return true;
    }
    if (targetingMode === 'move' && selectedArmyId && session.ownsArmy(selectedArmyId)) {
      const ground = moveTargetAt(clientX, clientY);
      if (ground) {
        const result = session.orderMove(selectedArmyId, ground[0], ground[1], 'move');
        if (!result.ok) {
          const { title, body } = describeOrderFailure(result.reason ?? 'No route.');
          pushNotification('warning', title, body);
        } else {
          void audio.playUiCue('move');
        }
        awaitingMoveTarget = false;
        targetingMode = null;
        pendingSplit = null;
        syncArmyMarkers();
        refreshSelectedArmy(session);
        return true;
      }
    }
    if ((targetingMode === 'attack' || targetingMode === 'repeat-attack') && selectedArmyId && session.ownsArmy(selectedArmyId)) {
      const attack = attackTargetAt(clientX, clientY)(selected?.composition?.groups);
      const targetArmyId = attack.kind === 'attackArmy' ? attack.targetArmyId : null;
      const ground = attack.kind === 'attackProvince' ? [attack.x, attack.z] as const : [0, 0] as const;
      const provinceId = attack.kind === 'attackProvince' ? attack.provinceId : -1;
      // Fired once the server accepts the order — which is *after* any "Declare
      // war?" confirmation but still before combat opens. Do not run it
      // before acceptance: a cancelled war declaration must not leave the player
      // told their attack was "issued". Reticle on the target, an order cue and
      // a toast; pending intent already reports that the command is awaiting confirmation.
      const acknowledgeAttack = (): void => {
        flashAttackTarget(clientX, clientY);
        void audio.playUiCue('confirm');
        pushNotification('information', 'Attack order issued');
      };
      const result = attack.kind === 'invalid'
        ? { ok: false as const, reason: attack.reason }
        : targetArmyId
          ? session.orderAttackArmy(selectedArmyId, targetArmyId, acknowledgeAttack, undefined, targetingMode === 'repeat-attack')
          : session.orderAttackProvince(
            selectedArmyId, provinceId, ground[0], ground[1], acknowledgeAttack,
          );
      if (!result.ok) {
        const { title, body } = describeOrderFailure(result.reason ?? 'Invalid target.');
        pushNotification('warning', title, body);
      }
      targetingMode = null;
      syncArmyMarkers();
      refreshSelectedArmy(session);
      return true;
    }
    if (targetingMode === 'retreat' && selectedArmyId && session.ownsArmy(selectedArmyId)) {
      const ground = renderer.groundPointAt(clientX, clientY);
      if (ground) {
        const result = session.orderRetreat(selectedArmyId, ground[0], ground[1]);
        if (!result.ok) pushNotification('warning', 'Retreat', result.reason ?? 'No legal retreat.');
        targetingMode = null;
        refreshSelectedArmy(session);
        syncArmyMarkers();
        return true;
      }
    }
    // 2. Army pick. Clicking a different army selects it. Clicking the army that
    //    is already selected drops it and falls through to the province beneath —
    //    so a city with a garrison sitting on it is still selectable to queue
    //    production or start a building. Unless another stack is co-located
    //    (e.g. the two sides of a battle occupying the same node), in which
    //    case the repeat click cycles through all stacks instead of dropping
    //    the selection — otherwise the opposing force is never reachable.
    const hit = renderer.pickArmyAt(clientX, clientY);
    if (shiftKey && targetingMode === null && (hit || selectedArmyIds.size)) {
      const ownedHit = hit && (session.ownsArmy(hit) ? hit : renderer.pickArmiesAt(clientX, clientY).find(id => session.ownsArmy(id)));
      if (ownedHit) {
        const ids = new Set(inspectingForeignArmy ? [] : selectedArmyIds);
        if (ids.has(ownedHit)) ids.delete(ownedHit);
        else ids.add(ownedHit);
        setArmySelection(ids);
        clearMapProvinceSelection();
        refreshSelectedArmy(session);
        syncArmyMarkers();
      }
      return true;
    }
    if (hit) {
      // Rendering puts selected stacks first. Use a stable cycle independent
      // of that changing order, while preserving the nearest hit on first pick.
      const hits = [...new Set(renderer.pickArmiesAt(clientX, clientY))].sort();
      if (hits.length > 1) {
        const current = hits.indexOf(selectedArmyId ?? '');
        selectArmy(session, current < 0 ? hit : hits[(current + 1) % hits.length]);
        return true;
      }
      if (hit !== selectedArmyId) {
        selectArmy(session, hit);
        return true;
      }
    }
    // 3. Nothing new picked — drop any army selection and let province
    //    selection proceed on this same click.
    if (selectedArmyIds.size) deselectArmy();
    return false;
  }

  function selectArmy(session: RemoteGameSession, armyId: string): void {
    void audio.playUiCue('select');
    setArmySelection([armyId], !session.ownsArmy(armyId));
    clearMapProvinceSelection();
    refreshSelectedArmy(session);
    syncArmyMarkers();
  }

  function deselectArmy(): void {
    setArmySelection([]);
    uiStore.patch({ selectedArmy: null });
    syncArmyMarkers();
  }

  function clearMapProvinceSelection(): void {
    renderer.clearProvinceSelection();
  }

  function openDelayDialog(armies: readonly ProjectedArmy[]): void {
    delayLifetime.abort();
    delayLifetime = new AbortController();
    const dialogLifetime = delayLifetime;
    const lifetime = AbortSignal.any([signal, dialogLifetime.signal]);
    const opened = armies.map(army => ({
      id: army.id, name: army.name, orderSerial: army.movementDelay?.orderSerial,
    }));
    showArmyDelayDialog({
      signal: lifetime,
      onDismiss: () => dialogLifetime.abort(),
      read: () => {
        const now = Math.floor(session.serverNow());
        const rows = opened.map((original): DelayArmyRow => {
          const army = session.army(original.id);
          if (!army?.own) return { ...original, reason: 'This army is no longer available.' };
          const info = army.movementDelay;
          const reason = armyCommandAvailability(army, session.fresh, null, now).delayDisabledReason;
          const provinceId = info?.destinationProvinceId;
          const destination = provinceId === undefined ? undefined
            : provinceId < 0 ? 'Open water' : renderer.provinceName(provinceId) ?? `Province ${provinceId}`;
          const row = { ...original, name: army.name, destination };
          if (reason) return { ...row, reason };
          if (info?.orderSerial !== original.orderSerial) return { ...row, reason: 'Movement order changed. Reopen Delay to schedule it.' };
          const arrival = army.arrival;
          if (arrival?.travelRemainingMs === undefined) return { ...row, reason: 'Waiting for a travel estimate.' };
          const resumeAt = info?.wait?.resumeAtEpochMs;
          const elapsed = Math.max(0, now - (resumeAt ?? arrival.sampledAtEpochMs));
          // A stopped projection stays at its last sampled position until a new movement sample arrives.
          const travelMs = Math.max(1, arrival.travelRemainingMs - (army.motion ? elapsed : 0));
          return { ...row, travelMs, resumeAt, currentArrival: Math.max(now, resumeAt ?? now) + travelMs };
        });
        return { now, fresh: session.fresh, rows };
      },
      submit: async (orders, schedule) => {
        if (lifetime.aborted || !session.fresh) return { ok: false, reason: 'Waiting for an update from the game server.' };
        const result = await session.orderArmyDelay(orders, schedule, lifetime);
        if (result.ok && !signal.aborted) {
          pushNotification(result.reason ? 'warning' : 'information',
            schedule.kind === 'resume' ? 'Movement resumed' : 'Movement schedule updated', result.reason);
        }
        return result;
      },
    });
  }

  function toggleCamera(): void {
    const id=singleArmyId(), follow=renderer.camera?.follow;
    if(!id || !follow || targetingMode)return;
    const army=session.army(id);
    if(follow.id===id) { follow.stop(); return; }
    if(!army?.composition || army.contact!=='visible')return;
    const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false;
    follow.start(id,reduced,()=>{
      const card=uiStore.get().selectedArmy;
      if(card && 'id' in card && card.id===id && card.following) {
        uiStore.patch({selectedArmy:{...card,following:false}});
      }
    });
    syncArmyMarkers();
    refreshSelectedArmy(session);
  }

  function handleArmyCommand(command: ArmyPanelCommand): void {
    if(command==='follow'){toggleCamera();return;}
    if (command === 'deselect') { deselectArmy(); return; }
    const selectedArmyId = singleArmyId();
    const owned = selectedOwnedArmies();
    if (!owned.length) return;
    const multiple = selectedArmyIds.size > 1;
    const can = (army: ProjectedArmy) => armyCommandAvailability(army, session.fresh, targetingMode, session.serverNow());
    if (command === 'delay') {
      if (owned.some(army => can(army).canDelay)) openDelayDialog(owned);
      return;
    }
    if (command === 'upgrade') {
      const armies = owned.flatMap((army): UpgradeArmyOption[] => army.composition && army.upgradeQuote && can(army).canUpgrade
        ? [{ armyId: army.id, armyName: army.name, quote: army.upgradeQuote,
          healthByType: new Map(army.composition.groups.map(group => [group.typeId, group.health])) }] : []);
      if (!armies.length) return;
      const lifetime = AbortSignal.any([signal, selectionLifetime.signal]);
      void chooseArmyUpgrade({
        armies, selectionCount: selectedArmyIds.size, signal: lifetime,
        stockpile: session.ownCountry.stockpile,
        trainingSpeed: session.speedFor('training'),
      }).then((allocations) => {
        if (!allocations || lifetime.aborted) return;
        if (!multiple) {
          const army = armies[0], groups = allocations.get(army.armyId);
          if (groups && session.fresh && session.ownsArmy(army.armyId)) session.orderUpgrade(army.armyId, army.quote.key, groups);
          return;
        }
        const commands: GroupArmyCommand[] = [];
        const skipped: string[] = [];
        const refits: Array<UpgradeArmyOption['quote']['entries']> = [];
        for (const army of armies) {
          const groups = allocations.get(army.armyId);
          if (!groups) continue;
          const current = session.army(army.armyId);
          if (!current || !can(current).canUpgrade || current.upgradeQuote?.key !== army.quote.key) {
            skipped.push('Some armies or their upgrade quotes changed.');
            continue;
          }
          const counts = new Map(groups.map(group => [group.typeId, group.count]));
          refits.push(army.quote.entries.flatMap(entry => {
            const count = counts.get(entry.typeId);
            return count ? [{ ...entry, count }] : [];
          }));
          commands.push({ type: 'upgradeArmy', armyId: army.armyId, quoteKey: army.quote.key, groups });
        }
        if (!canAffordArmyUpgrade(priceSelectedRefits(refits).cost, session.ownCountry.stockpile)) {
          pushNotification('warning', 'Upgrade unavailable', 'The treasury no longer covers the selected refits.');
          return;
        }
        dispatchGroup('Upgrade started', commands, skipped);
      });
      return;
    }
    if (command === 'move') {
      if (!owned.some(army => can(army).canMove)) return;
      renderer.camera?.follow?.stop();
      targetingMode = 'move'; awaitingMoveTarget = true; refreshSelectedArmy(session); return;
    }
    if (command === 'attack') {
      if (!owned.some(army => can(army).canAttack)) return;
      renderer.camera?.follow?.stop();
      targetingMode = 'attack'; awaitingMoveTarget = false; refreshSelectedArmy(session); return;
    }
    if ((command === 'patrol' || command === 'repeat-attack') && !multiple) {
      const wing = owned[0];
      if (!wing.composition?.airMode || !can(wing).canAttack) return;
      renderer.camera?.follow?.stop();
      targetingMode = command;
      awaitingMoveTarget = false;
      pushNotification('information', command === 'patrol' ? 'Choose a patrol center' : 'Choose a target for repeated attacks');
      refreshSelectedArmy(session);
      syncArmyMarkers();
      return;
    }
    if (command === 'split' && selectedArmyId) {
      const parentId = selectedArmyId;
      const army = session.army(parentId);
      if (!army?.composition || !can(army).canSplit) return;
      const movementSpeed = session.speedFor('movement');
      const supply = army.supply?.effectiveness ?? 1;
      const units = army.composition.groups.filter(group => group.count > 0).map((group) => {
        const definition = session.unit(group.typeId);
        return {
          typeId: group.typeId, count: group.count,
          label: gameUnitLabel(group.typeId),
          hpPerUnit: Number(definition?.maxHp ?? 0) * group.health,
          speed: Math.round(Number(definition?.speed ?? 0) * supply) * movementSpeed,
        };
      });
      const lifetime = AbortSignal.any([signal, selectionLifetime.signal]);
      void chooseSplitArmy(army.name, units, lifetime).then((choice) => {
        if (!choice || lifetime.aborted || singleArmyId() !== parentId) return;
        pendingSplit = choice;
        renderer.camera?.follow?.stop();
        targetingMode = 'split';
        awaitingMoveTarget = false;
        pushNotification('information', choice.action === 'move' ? 'Move detachment' : 'Attack with detachment',
          choice.action === 'move' ? 'Choose its destination on the map.' : 'Choose an enemy army or province on the map.');
        refreshSelectedArmy(session);
      });
      return;
    }
    if (command === 'retreat' && selectedArmyId) {
      renderer.camera?.follow?.stop();
      targetingMode = 'retreat';
      awaitingMoveTarget = false;
      pushNotification('information', 'Choose retreat destination', 'Choose friendly ground away from the enemy line.');
      refreshSelectedArmy(session);
      syncArmyMarkers();
      return;
    }
    if (command === 'stop') {
      if (multiple) {
        const eligible = owned.filter(army => can(army).canStop);
        dispatchGroup('Stop issued', eligible.map(army => ({ type: 'stopArmy', armyId: army.id })),
          owned.filter(army => !can(army).canStop).map(army => army.upgrade ? 'Some armies are upgrading.' : 'Some armies cannot stop now.'));
      } else if (selectedArmyId) session.orderStop(selectedArmyId);
      awaitingMoveTarget = false;
      targetingMode = null;
      refreshSelectedArmy(session);
      return;
    }
    if (command.startsWith('stance-')) {
      const stance = command.slice('stance-'.length) as Parameters<typeof session.orderStance>[1];
      if (multiple) {
        const eligible = owned.filter(army => can(army).canSetStance);
        dispatchGroup('Stance changed', eligible.map(army => ({ type: 'setStance', armyId: army.id, stance })),
          owned.filter(army => !can(army).canSetStance).map(() => 'Waiting for an authoritative server update.'));
      } else if (selectedArmyId) session.orderStance(selectedArmyId, stance);
      refreshSelectedArmy(session);
    }
  }

  function selectionArmies(): ProjectedArmy[] {
    return [...selectedArmyIds].flatMap(id => {
      const view = session.army(id);
      return view && view.own !== inspectingForeignArmy ? [view] : [];
    });
  }

  function refreshSelectedArmy(session: RemoteGameSession, pruneOnly = false): void {
    const armies = selectionArmies();
    if (armies.length !== selectedArmyIds.size) {
      const keepTargeting = targetingMode === 'strike' || (armies.length > 0 && (targetingMode === 'move' || targetingMode === 'attack'));
      setArmySelection(armies.map(army => army.id), inspectingForeignArmy && armies.length > 0, keepTargeting, true);
    } else if (pruneOnly) {
      return;
    }
    if (!armies.length) {
      if (uiStore.get().selectedArmy) uiStore.patch({ selectedArmy: null });
      return;
    }
    const views = armies.map(view => projectSelectedArmy(view, awaitingMoveTarget, targetingMode, armies.length === 1));
    const following=renderer.camera?.follow?.id;
    if(following && (views.length!==1 || !views[0].identified || views[0].id!==following))renderer.camera.follow.stop();
    uiStore.patch({ selectedArmy: views.length === 1
      ? { ...views[0], following:views[0].identified && views[0].id===following }
      : combineArmyViews(armies, views, session.fresh) });
  }

  /** Re-project the province card in place — used after a capture flips the
   *  selected province's owner, so it doesn't need a reselect to update. */
  function refreshSelectedProvince(): void {
    if (selectedProvinceId === null) return;
    if (uiStore.get().selectedProvince?.id !== selectedProvinceId) return;
    uiStore.patch({ selectedProvince: projectSelectedProvince(selectedProvinceId, selectedProvinceName, selectedProvinceTerrain) });
  }

  function selectProvince(info: HoverInfo | null) {
    if (!info) {
      selectedProvinceId = null;
      uiStore.patch({ selectedProvince: null });
      return;
    }
    const isNewProvinceSelection = info.id !== selectedProvinceId;
    if (isNewProvinceSelection) void audio.playUiCue('select');
    selectedProvinceId = info.id;
    selectedProvinceName = info.name;
    selectedProvinceTerrain = info.terrain;
    uiStore.patch({ selectedProvince: projectSelectedProvince(info.id, info.name, info.terrain) });
    if (selectedArmyIds.size) deselectArmy();
  }
  const typingInField = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable));
  };
  function onKey(event: KeyboardEvent): void {
    if (event.repeat || typingInField(event.target)) return;
    // Strategic strike is a nation-level order, not an army order, so it has a
    // keyboard arm (N) — the only keyed order in the game. It needs no
    // selection; the next map click picks the target province.
    if (event.code === 'KeyN' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      armStrike(session);
      return;
    }
    if (event.key === 'Escape' && targetingMode === 'strike') {
      targetingMode = null;
      pushNotification('information', 'Strike cancelled', 'The strategic strike was called off.');
      return;
    }
    if (!selectedArmyIds.size) return;
    if(event.code==='KeyF' && !event.defaultPrevented && !event.ctrlKey && !event.altKey && !event.metaKey
      && !(event.target as HTMLElement|null)?.closest?.('[role="dialog"],select')) {
      toggleCamera();
      return;
    }
    // Army commands are intentionally click-only so camera/navigation keys can
    // never issue an order. Escape remains the universal cancel/deselect key.
    if (event.key === 'Escape') deselectArmy();
  }

  return {
    get selectedArmyIds(): ReadonlySet<string> { return selectedArmyIds; },
    get selectedProvinceId() { return selectedProvinceId; },
    get targetingMode() { return targetingMode; },
    selectProvince, onKey,
    mapClick: (x: number, y: number, shift: boolean) => handleMapClick(renderer, session, x, y, shift),
    handleArmyCommand,
    armStrike: () => armStrike(session),
    refreshArmy: () => refreshSelectedArmy(session),
    pruneArmies: () => refreshSelectedArmy(session, true),
    refreshProvince: () => refreshSelectedProvince(),
    handleProduce, handleBuild, handleCancelProvinceOrder,
    dispose: () => { renderer.camera?.follow?.clear(); selectionLifetime.abort(); delayLifetime.abort(); attackFlashEl?.remove(); },
  };
}

export type Selection = ReturnType<typeof createSelection>;
