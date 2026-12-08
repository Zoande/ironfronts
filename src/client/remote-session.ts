import {
  MAX_DELAY_ARMIES_PER_COMMAND, MAX_DELAY_ARMIES_PER_BATCH,
  type ArmyCommandOutcome, type DelayBatchAcknowledgement,
  type CommandPayload, type PlayerProjection, type PresentationCatalogs, type ProjectedArmy, type QueuedArmyOrder,
  type CountryPower, type MarketCommandPayload, type ProvinceQueueKind, type TreatyCommandPayload,
} from '@ironfronts/protocol';
import { GameConnection } from './game-connection';
import type { GameClockReading } from './game-clock';
import type { TechnologyBranch } from '../game/technology-branches';
import type { BuildingId } from '../game/building-ids';
import type { MarketResource } from '../game/economy/market-rules';
import type { DelayArmyOrder, DelaySchedule } from '../game/movement/delay-schedule';

type PhysicalResource = 'food' | 'stone' | 'metal' | 'oil';
type ArmyStance = 'attack' | 'attack-defend' | 'defend' | 'defend-retreat' | 'retreat';
export type ResourceKey = 'funds' | MarketResource;

export type GroupArmyCommand = Extract<CommandPayload, {
  type: 'moveArmy' | 'attackArmy' | 'stopArmy' | 'setStance' | 'upgradeArmy';
}>;

interface GroupCommandContext {
  signal: AbortSignal;
  confirmWar(countryIds: readonly number[]): Promise<boolean>;
}

export function armyMapOrderCommand(armyId: string, order: QueuedArmyOrder, enqueue: boolean): GroupArmyCommand {
  if (order.kind === 'move') return { type: 'moveArmy', armyId, x: order.x, z: order.z, enqueue };
  return { type: 'attackArmy', armyId, enqueue, target: order.kind === 'attackArmy'
    ? { kind: 'army', armyId: order.targetArmyId }
    : { kind: 'province', provinceId: order.provinceId, x: order.x, z: order.z } };
}

function isConnectionFailure(reason: string): boolean {
  return /connection (?:unavailable|lost|closed)|command outcome unknown/i.test(reason);
}

interface Stockpile { funds: number; manpower: number; food: number; stone: number; metal: number; oil: number }
interface OwnCountry {
  id: number; name: string; color: string; controller: string;
  power?: CountryPower;
  stockpile: Stockpile; income: Stockpile; industryCapacity: number;
  stockpileCap?: Stockpile;
  marketReserved?: Stockpile;
  upkeep?: Stockpile; netIncome?: Stockpile;
  coverage?: Record<PhysicalResource | 'funds', number>;
  reserveHours?: Record<PhysicalResource | 'funds', number | null>;
  shortages?: Record<PhysicalResource | 'funds', { severity: number; notifiedThreshold: number }>;
  /** Ready strategic warheads (whole count). Absent on pre-strike projections. */
  warheads?: number;
  /** Progression tier — 1, 2, or 3. See game/phase.ts. */
  technologies?: Record<TechnologyBranch, number>;
  researchSlots?: Array<import('../game/game-state').ResearchState | null>;
}
export class RemoteGameSession extends EventTarget {
  state: PlayerProjection;
  get catalogs(): PresentationCatalogs { return this.connection.catalogs; }
  readonly pendingCompletions: Array<{ provinceId: number; unitTypeId: string }> = [];
  readonly pendingBuildings: Array<{ provinceId: number; buildingId: BuildingId }> = [];
  readonly pendingShortages: Array<{ resource: 'funds' | 'food' | 'metal' | 'oil'; threshold: number }> = [];
  readonly pendingCombat: Array<{
    attacker: number; defender: number;
    kind: 'engaged' | 'reinforced' | 'combatPulse' | 'retreat' | 'destroyed'
      | 'bombardment' | 'battleEnded' | 'strike' | 'airEmergency';
    weapon?: 'air' | 'antiAir';
    action?: 'diverted' | 'crashed' | 'evacuated' | 'lost';
    armyId?: string; targetArmyId?: string; battleId?: string; frontId?: string; x?: number; z?: number;
    provinceId?: number; survivorCountryId?: number | null;
  }> = [];
  readonly pendingCaptures: Array<{ provinceId: number; fromCountryId: number; toCountryId: number; liberatedByCountryId?: number }> = [];
  readonly pendingCommands = new Map<string, { command: CommandPayload; appliedRevision?: number }>();
  private readonly listeners = new AbortController();

  constructor(
    private readonly connection: GameConnection,
    private readonly commandFailed: (reason: string) => void,
  ) {
    super();
    this.state = structuredClone(connection.state);
    connection.addEventListener('state', () => this.rebuild(), { signal: this.listeners.signal });
    connection.addEventListener('connection-status', () => this.dispatchEvent(new Event('change')), { signal: this.listeners.signal });
    connection.addEventListener('dev-cheat-result', (event) => {
      this.dispatchEvent(new CustomEvent('dev-cheat-result', {
        detail: (event as CustomEvent).detail,
      }));
    }, { signal: this.listeners.signal });
    connection.addEventListener('game-event', (event) => {
      const detail = (event as CustomEvent<Record<string, unknown>>).detail;
      const kind = String(detail.kind ?? '');
      if (kind === 'unitCompleted') {
        this.pendingCompletions.push({
          provinceId: Number(detail.provinceId), unitTypeId: String(detail.unitTypeId),
        });
      } else if (kind === 'buildingCompleted') {
        this.pendingBuildings.push({
          provinceId: Number(detail.provinceId), buildingId: String(detail.buildingId) as BuildingId,
        });
      } else if (kind === 'capture') {
        this.pendingCaptures.push({
          provinceId: Number(detail.provinceId),
          fromCountryId: Number(detail.fromCountryId),
          toCountryId: Number(detail.toCountryId),
          liberatedByCountryId: typeof detail.liberatedByCountryId === 'number' ? detail.liberatedByCountryId : undefined,
        });
      } else if ([
        'engaged', 'reinforced', 'combatPulse', 'retreat', 'destroyed', 'bombardment', 'airEmergency',
        'battleEnded', 'strike',
      ].includes(kind)) {
        this.pendingCombat.push({
          kind: kind as (typeof this.pendingCombat)[number]['kind'],
          weapon: detail.weapon as (typeof this.pendingCombat)[number]['weapon'],
          action: detail.action as (typeof this.pendingCombat)[number]['action'],
          attacker: Number(detail.attacker),
          defender: Number(detail.defender),
          armyId: detail.armyId as string | undefined, targetArmyId: detail.targetArmyId as string | undefined,
          battleId: detail.battleId as string | undefined, frontId: detail.frontId as string | undefined,
          x: detail.x as number | undefined, z: detail.z as number | undefined,
          provinceId: detail.provinceId as number | undefined,
          survivorCountryId: typeof detail.survivorCountryId === 'number' ? detail.survivorCountryId : null,
        });
      }
    }, { signal: this.listeners.signal });
  }

  get playerCountryId(): number { return this.state.viewerCountryId; }
  get ownCountry(): OwnCountry { return this.state.ownCountry as unknown as OwnCountry; }
  readEpochMs(): number { return this.connection.readEpochMs(); }
  readClock(): GameClockReading { return this.connection.readClock(); }

  /**
   * Live headcount of every unit in the player's own army stacks (infantry,
   * tanks, everything with a unit count) — a real military total, not the
   * flavor "national population" figure shown pre-game. Recomputed from the
   * current projection each read, so it stays correct as armies are built,
   * merged, split or destroyed.
   */
  get armySize(): number {
    let total = 0;
    for (const army of Object.values(this.state.armies)) {
      if (army.own && army.composition) total += army.composition.unitCount;
    }
    return total;
  }

  /** Dev/test only. See GameConnection.setDevSimSpeed. */
  get devSimSpeed(): number { return this.connection.devSimSpeed; }
  get debugEnabled(): boolean { return this.connection.debugEnabled; }
  get debugUnlockAvailable(): boolean { return this.connection.debugUnlockAvailable; }
  unlockDebug(password: string): void { this.connection.unlockDebug(password); }
  get devSimSpeedEnabled(): boolean { return this.connection.devSimSpeedEnabled; }
  speedFor(track: import('../game/session/simulation-speeds').SimulationSpeedTrack): number {
    return this.state.timeline?.speeds?.[track] ?? this.devSimSpeed;
  }
  setDevSimSpeed(multiplier: number, track?: import('../game/session/simulation-speeds').SimulationSpeedTrack): void {
    this.connection.setDevSimSpeed(multiplier, track);
  }
  setDevClock(epochMs: number): void { this.connection.setDevClock(epochMs); }
  linkDevClockToTimezone(timeZone: string): void { this.connection.linkDevClockToTimezone(timeZone); }

  get devDiagnostics() { return this.connection.devDiagnostics; }
  setDevWeather(mode: 'automatic' | 'forced-clear' | 'forced-rain'): void { this.connection.setDevWeather(mode); }
  devCheatBuild(provinceId: number, buildingId: BuildingId, level: number): void {
    this.connection.devCheatBuild(provinceId, buildingId, level);
  }
  devCheatSpawnUnit(provinceId: number, countryId: number, unitTypeId: string): void {
    this.connection.devCheatSpawnUnit(provinceId, countryId, unitTypeId);
  }
  devCheatGiveResource(countryId: number, resource: 'funds' | 'manpower' | 'food' | 'stone' | 'metal' | 'oil', amount: number): void {
    this.connection.devCheatGiveResource(countryId, resource, amount);
  }

  unit(typeId: string): Record<string, unknown> | undefined {
    return this.catalogs.units.find((unit) => unit.id === typeId);
  }
  building(id: BuildingId): Record<string, unknown> | undefined {
    return this.catalogs.buildings.find((building) => building.id === id);
  }

  private rebuild(): void {
    const previous = (this.state.ownCountry as unknown as OwnCountry | undefined)?.shortages;
    const next = this.connection.state;
    const current = (next.ownCountry as unknown as OwnCountry | undefined)?.shortages;
    for (const resource of ['funds', 'food', 'metal', 'oil'] as const) {
      const before = previous?.[resource]?.notifiedThreshold ?? 0;
      const after = current?.[resource]?.notifiedThreshold ?? 0;
      if (after > before) this.pendingShortages.push({ resource, threshold: after });
    }
    this.state = next;
    for (const [id, pending] of this.pendingCommands) {
      if (pending.appliedRevision !== undefined && this.connection.revision >= pending.appliedRevision) this.pendingCommands.delete(id);
    }
    this.dispatchEvent(new Event('change'));
  }

  private groupRebuildPending = false;

  private rebuildAfterCommand(group?: GroupCommandContext): void {
    if (!group) {
      this.rebuild();
    } else if (!this.groupRebuildPending) {
      this.groupRebuildPending = true;
      queueMicrotask(() => {
        this.groupRebuildPending = false;
        this.rebuild();
      });
    }
  }

  private send(
    command: CommandPayload, onAccepted?: (armyId?: string) => void, onRejected?: (reason: string) => void,
    group?: GroupCommandContext,
  ): { ok: boolean; reason?: string } {
    let id = '';
    id = this.connection.command(command, (ok, reason, requiredWarCountryIds, appliedRevision, armyId) => {
      if (ok) {
        const pending = this.pendingCommands.get(id);
        if (pending) pending.appliedRevision = appliedRevision ?? this.connection.revision;
        this.rebuildAfterCommand(group);
        // Server has accepted the order (after any war confirmation) but combat
        // has not started — the right moment to acknowledge the click.
        onAccepted?.(armyId);
      } else if (requiredWarCountryIds?.length) {
        this.pendingCommands.delete(id);
        this.rebuildAfterCommand(group);
        let answered = false;
        const respond = (confirmed: boolean): void => {
          if (answered) return;
          answered = true;
          if (!confirmed) {
            onRejected?.('War declaration cancelled.');
            return;
          }
          const confirmedCommand = {
            ...command, confirmedWarCountryIds: [...new Set([...('confirmedWarCountryIds' in command ? command.confirmedWarCountryIds ?? [] : []), ...requiredWarCountryIds])],
          } as CommandPayload;
          if (group) this.send(confirmedCommand, onAccepted, onRejected, group);
          else if (onRejected) this.send(confirmedCommand, onAccepted, onRejected);
          else this.send(confirmedCommand, onAccepted);
        };
        if (group) void group.confirmWar(requiredWarCountryIds).then(respond);
        else this.dispatchEvent(new CustomEvent('war-confirmation', {
          detail: { countryIds: [...requiredWarCountryIds], reason, respond },
        }));
      } else {
        this.pendingCommands.delete(id);
        this.rebuildAfterCommand(group);
        const failure = reason ?? 'Command failed.';
        onRejected?.(failure);
        // Connection status is surfaced once per outage by the lifecycle UI;
        // do not turn every click while reconnecting into another warning.
        if (!group && !isConnectionFailure(failure)) this.commandFailed(failure);
      }
    }, group?.signal);
    this.pendingCommands.set(id, { command });
    this.rebuildAfterCommand(group);
    return { ok: true };
  }

  /** One batch of individual commands with shared, cancellable declarations. */
  submitArmyCommands(commands: readonly GroupArmyCommand[], signal: AbortSignal) {
    const decisions = new Map<number, Promise<boolean>>();
    let prompt = Promise.resolve(false);
    const group: GroupCommandContext = {
      signal,
      confirmWar: async countryIds => {
        const missing = [...new Set(countryIds)].filter(id => !decisions.has(id));
        if (missing.length) {
          prompt = prompt.then(() => {
            if (signal.aborted || !this.fresh) return false;
            const atWar = missing.every(id => {
              const from = Math.min(this.playerCountryId, id), to = Math.max(this.playerCountryId, id);
              return this.state.relations[`${from}:${to}`] === 'war';
            });
            if (atWar) return true;
            return new Promise<boolean>(resolve => {
              const cancel = (): void => resolve(false);
              const respond = (confirmed: boolean): void => {
                signal.removeEventListener('abort', cancel);
                resolve(confirmed && !signal.aborted);
              };
              signal.addEventListener('abort', cancel, { once: true });
              this.dispatchEvent(new CustomEvent('war-confirmation', {
                detail: { countryIds: missing, respond, signal },
              }));
            });
          });
          for (const id of missing) decisions.set(id, prompt);
        }
        const agreed = await Promise.all(countryIds.map(id => decisions.get(id)));
        return !signal.aborted && this.fresh && agreed.every(value => value === true);
      },
    };
    return Promise.all(commands.map(command => new Promise<{ ok: boolean; reason?: string }>(resolve => {
      if (signal.aborted || !this.fresh || !this.ownsArmy(command.armyId)) {
        resolve({ ok: false, reason: 'Army is no longer available for this order.' });
        return;
      }
      this.send(command, () => resolve({ ok: true }), reason => resolve({ ok: false, reason }), group);
    })));
  }

  /**
   * Diplomacy is authoritative and never painted optimistically: another
   * player may answer or change the relation at the same time. The optional
   * callback only releases local UI busy state; rejected commands still flow
   * through the session's shared commandFailed notification path.
   */
  private sendDiplomacyCommand(
    command: CommandPayload, onResult?: (ok: boolean) => void,
  ): { ok: true } {
    this.connection.command(command, (ok, reason) => {
      if (!ok) {
        const failure = reason ?? 'Diplomacy command failed.';
        if (!isConnectionFailure(failure)) this.commandFailed(failure);
      }
      onResult?.(ok);
    });
    return { ok: true };
  }

  sendDiplomaticMessage(targetCountryId: number, body: string, onResult?: (ok: boolean) => void) {
    return this.sendDiplomacyCommand({
      type: 'sendDiplomaticMessage', targetCountryId, body,
    }, onResult);
  }

  submitMarketOrder(command: MarketCommandPayload): Promise<{ ok: boolean; reason?: string }> {
    return new Promise((resolve) => this.connection.command(command, (ok, reason) => resolve({ ok, reason })));
  }

  submitTreaty(command: TreatyCommandPayload): Promise<{ ok: boolean; reason?: string }> {
    return new Promise((resolve) => this.connection.command(command, (ok, reason) => resolve({ ok, reason })));
  }

  declareWar(targetCountryId: number, onResult?: (ok: boolean) => void): { ok: true } {
    return this.sendDiplomacyCommand({ type: 'declareWar', targetCountryId }, onResult);
  }

  respondResourceTrade(proposalId: string, accept: boolean, onResult?: (ok: boolean) => void) {
    return this.sendDiplomacyCommand({ type: 'respondResourceTrade', proposalId, accept }, onResult);
  }

  ownsArmy(armyId: string): boolean { return this.state.armies[armyId]?.own ?? false; }
  ownsProvince(provinceId: number): boolean { return this.state.provinceOwners[provinceId] === this.playerCountryId; }

  get fresh(): boolean { return this.connection.fresh; }
  get baselineGeneration(): number { return this.connection.baselineGeneration; }
  serverNow(): number { return this.connection.serverNow(); }
  dispose(): void { this.listeners.abort(); this.pendingCommands.clear(); }
  pendingForArmy(armyId: string): boolean { return [...this.pendingCommands.values()].some(({ command }) => 'armyId' in command && command.armyId === armyId); }
  pendingForProvince(provinceId: number): boolean {
    return [...this.pendingCommands.values()].some(({ command }) =>
      'provinceId' in command && command.provinceId === provinceId);
  }
  pendingResearch(): boolean {
    return [...this.pendingCommands.values()].some(({ command }) => command.type === 'research');
  }

  queueArmyOrder(armyId: string, order: QueuedArmyOrder) {
    if (!this.connection.authoritativeOrderQueues) return {ok:false,reason:'Reconnect to the updated server before queuing orders.'};
    return this.send(armyMapOrderCommand(armyId, order, true));
  }

  orderMove(
    armyId: string, x: number, z: number, intent: 'move' | 'attack' = 'move',
    onAccepted?: () => void, onRejected?: (reason: string) => void,
  ) {
    if (intent === 'attack') return { ok: false, reason: 'Choose an attack target.' };
    return this.send({ type: 'moveArmy', armyId, x, z }, onAccepted, onRejected);
  }
  orderAttackProvince(
    armyId: string, provinceId: number, x: number, z: number,
    onAccepted?: () => void, onRejected?: (reason: string) => void,
  ) {
    return this.send(
      { type: 'attackArmy', armyId, target: { kind: 'province', provinceId, x, z } },
      onAccepted, onRejected,
    );
  }
  /**
   * Strategic strike on an enemy province. Country-level order (no army), never
   * painted optimistically — the server consumes the warhead and declares war.
   */
  orderStrike(provinceId: number, x: number, z: number, onAccepted?: () => void) {
    if ((this.ownCountry.warheads ?? 0) < 1) {
      return { ok: false, reason: 'No warhead is ready.' } as const;
    }
    return this.send({ type: 'strike', provinceId, x, z }, onAccepted);
  }
  orderAttackArmy(
    armyId: string, targetArmyId: string,
    onAccepted?: () => void, onRejected?: (reason: string) => void, repeat?: boolean,
  ) {
    return this.send(
      { type: 'attackArmy', armyId, target: { kind: 'army', armyId: targetArmyId }, ...(repeat ? { repeat } : {}) },
      onAccepted, onRejected,
    );
  }
  orderPatrol(armyId: string, x: number, z: number) {
    return this.send({ type: 'patrolArmy', armyId, x, z });
  }
  orderRetreat(armyId: string, x: number, z: number) { return this.send({ type: 'retreatArmy', armyId, x, z }); }
  orderSplit(
    armyId: string, groups: readonly { typeId: string; count: number }[], order: QueuedArmyOrder,
    onAccepted: (armyId?: string) => void,
  ) {
    const split = { type: 'splitArmy' as const, armyId, groups: [...groups] };
    const target = order.kind === 'move' ? { x: order.x, z: order.z }
      : { attackTarget: order.kind === 'attackArmy'
        ? { kind: 'army' as const, armyId: order.targetArmyId }
        : { kind: 'province' as const, provinceId: order.provinceId, x: order.x, z: order.z } };
    return this.send({ ...split, ...target }, onAccepted);
  }
  orderUpgrade(armyId: string, quoteKey: string, groups: Array<{ typeId: string; count: number }>) {
    return this.send({ type: 'upgradeArmy', armyId, quoteKey, groups });
  }
  orderStop(armyId: string): boolean { this.send({ type: 'stopArmy', armyId }); return true; }
  async orderArmyDelay(armies: readonly DelayArmyOrder[], schedule: DelaySchedule, signal?: AbortSignal,
  ): Promise<{ ok: boolean; reason?: string; armyResults?: readonly ArmyCommandOutcome[] }> {
    if (!armies.length) return { ok: false, reason: 'No eligible armies.' };
    if (signal?.aborted) return { ok: false, reason: 'The delay selection was cancelled before it was sent.' };
    if (armies.length > MAX_DELAY_ARMIES_PER_BATCH) {
      return { ok: false, reason: `A delay selection is limited to ${MAX_DELAY_ARMIES_PER_BATCH} armies.` };
    }
    if (new Set(armies.map(army => army.armyId)).size !== armies.length) {
      return { ok: false, reason: 'Each army may be scheduled once per selection.' };
    }
    type Receipt = { ok: boolean; reason?: string; armyResults?: readonly ArmyCommandOutcome[]; delayBatch?: DelayBatchAcknowledgement };
    const outcome = (receipt: Receipt) => {
      const armyResults = receipt.armyResults ?? armies.map(({ armyId }) => ({ armyId, ok: receipt.ok, reason: receipt.reason }));
      return { ok: receipt.ok, reason: receipt.reason, armyResults };
    };
    if (armies.length <= MAX_DELAY_ARMIES_PER_COMMAND) {
      return new Promise(resolve => this.connection.command(
        { type: 'delayArmies', armies: [...armies], schedule },
        (ok, reason, _wars, _revision, _armyId, armyResults) => resolve(outcome({ ok, reason, armyResults })), signal,
      ));
    }
    if (!this.connection.stagedArmyDelays) return { ok: false, reason: 'Reconnect to the updated server before scheduling a large selection.' };
    const batchId = crypto.randomUUID();
    const total = Math.ceil(armies.length / MAX_DELAY_ARMIES_PER_COMMAND);
    const failed = new AbortController();
    const lifetime = signal ? AbortSignal.any([signal, failed.signal]) : failed.signal;
    const cancel = (): void => this.connection.cancelArmyDelayBatch(batchId);
    lifetime.addEventListener('abort', cancel, { once: true });
    let failureReason: string | undefined;
    try {
      const pending: Array<Promise<Receipt>> = [];
      for (let index = 0; index < total; index++) {
        const chunk = armies.slice(index * MAX_DELAY_ARMIES_PER_COMMAND, (index + 1) * MAX_DELAY_ARMIES_PER_COMMAND);
        pending.push(new Promise(resolve => this.connection.command(
          { type: 'delayArmies', armies: [...chunk], schedule, batch: { id: batchId, index, total } },
          (ok, reason, _wars, _revision, _armyId, armyResults, delayBatch) => {
            const expected = index === total - 1 ? 'complete' : 'staged';
            if (!ok || delayBatch?.id !== batchId || delayBatch.status !== expected) {
              failureReason ??= reason ?? 'The server could not complete this delay selection. Refresh the battlefield before retrying.';
              failed.abort();
            }
            resolve({ ok, reason, armyResults, delayBatch });
          }, lifetime,
        )));
      }
      const receipts = await Promise.all(pending);
      const final = receipts.at(-1)!;
      // Earlier acknowledgements confirm receipt only. All selected armies are
      // scheduled together at final commit, using one authoritative wall time.
      if (final.delayBatch?.id === batchId && final.delayBatch.status === 'complete') return outcome(final);
      return outcome({ ok: false, reason: failureReason ?? 'The delay selection was cancelled before it was applied.' });
    } finally { lifetime.removeEventListener('abort', cancel); }
  }
  renameArmy(armyId: string, name: string): void { this.send({ type: 'renameArmy', armyId, name }); }
  orderStance(armyId: string, stance: ArmyStance): boolean {
    this.send({ type: 'setStance', armyId, stance });
    return true;
  }
  produce(provinceId: number, unitTypeId: string, onAccepted?: () => void) {
    return this.send({ type: 'produce', provinceId, unitTypeId }, onAccepted);
  }
  build(provinceId: number, buildingId: BuildingId, onAccepted?: () => void) {
    return this.send({ type: 'build', provinceId, buildingId }, onAccepted);
  }
  cancelProvinceOrder(provinceId: number, queue: ProvinceQueueKind, orderId: string) {
    return this.send({ type: 'cancelProvinceOrder', provinceId, queue, orderId });
  }
  research(branch: TechnologyBranch, onAccepted?: () => void) {
    return this.send({ type: 'research', branch }, onAccepted);
  }
  rallyPoint(provinceId: number): { x: number; z: number; route?: Array<{ x: number; z: number }> } | null {
    return this.state.rallyPoints[provinceId] ?? null;
  }

  productionOptions(provinceId: number) { return this.state.provinceActions[provinceId]?.production ?? []; }
  buildable(provinceId: number): Array<{ id: BuildingId; available: boolean; affordable: boolean; targetTier?: number; reason?: string }> {
    return (this.state.provinceActions[provinceId]?.construction ?? [])
      .map((option) => ({ id: option.buildingId, available: option.available, affordable: option.affordable, targetTier: option.targetTier, reason: option.reason }));
  }
  canSetRally(provinceId: number): boolean { return this.state.provinceActions[provinceId]?.canSetRally ?? false; }
  army(armyId: string): ProjectedArmy | null { return this.state.armies[armyId] ?? null; }
  describeProvince(provinceId: number) {
    const ownerId = this.state.provinceOwners[provinceId] ?? 0;
    const owner = this.state.countries[ownerId];
    const isOwn = ownerId === this.playerCountryId;
    const occupied = isOwn && (this.state.provinceActions[provinceId]?.occupied ?? false);
    return {
      ownerId, ownerName: owner?.name ?? `Country ${ownerId}`, ownerColor: owner?.color ?? '#888888', isOwn,
      dailyProduction: this.state.provinceEconomies?.[provinceId],
      buildingCount: this.state.provinceBuildingCounts ? this.state.provinceBuildingCounts[provinceId] ?? 0 : undefined,
      occupied,
    };
  }
}
