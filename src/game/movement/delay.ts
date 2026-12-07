import { GAME_PACE } from '../pacing';
import type { SimContext } from '../sim-context';
import { isNativeNavy, type ArmyStack, type MoveOrder } from '../units/army';
import type { CommandResult } from '../commands/types';
import { isNavalStatus, isSeaEdge } from './naval';
import { movementEdgeAllowed } from './policy';
import { leadingEdgeValid, routeLeg } from './position';
import { remainingOrderTravelHours } from './speed';
import { planArmyArrival, type DelayArmyOrder, type DelaySchedule } from './delay-schedule';

export interface MovementWait {
  readonly scheduledAtEpochMs: number;
  readonly resumeAtEpochMs: number;
}

export interface MovementWallInterval {
  readonly startEpochMs: number;
  readonly endEpochMs: number;
}

export function activeMovementWait(order: MoveOrder | null | undefined, now = Date.now()): MovementWait | undefined {
  return order?.wait && order.wait.resumeAtEpochMs > now ? order.wait : undefined;
}

export function movementHoursAfterWait(order: MoveOrder, hours: number, interval: MovementWallInterval): number {
  const wait = order.wait;
  if (!wait) return hours;
  if (wait.resumeAtEpochMs >= interval.endEpochMs) return 0;
  delete order.wait;
  const span = interval.endEpochMs - interval.startEpochMs;
  return span > 0 && wait.resumeAtEpochMs > interval.startEpochMs
    ? hours * (interval.endEpochMs - wait.resumeAtEpochMs) / span : hours;
}

/** Retain the cutoff until the movement integrator has consumed the elapsed wait. */
function releaseMovementWait(order: MoveOrder, now: number): void {
  const wait = activeMovementWait(order, now);
  if (wait) order.wait = { ...wait, resumeAtEpochMs: now };
}

export function delayUnavailable(
  ctx: SimContext, army: ArmyStack, travelHours: number | null,
): string | undefined {
  if (army.upgrade) return 'This army is upgrading.';
  if (army.status === 'engaged' || army.battleFrontIds?.length || army.navalCombatTargetArmyId) {
    return 'This army is in close combat.';
  }
  if (army.status === 'retreating') return 'This army is retreating.';
  const native = isNativeNavy(army);
  if (!native && (isNavalStatus(army.status) || army.navalCrossing || army.transport)) {
    return 'This army is in naval transport.';
  }
  const order = army.order;
  if (!order) return 'Issue a movement order first.';
  if (order.target?.kind === 'army' || army.navalTargetArmyId) return 'This army is pursuing an enemy.';
  const [next] = order.path;
  if (order.serial === undefined || travelHours === null || !Number.isFinite(travelHours) || travelHours <= 0
    || (!native && army.status !== 'moving')) return 'The movement route is no longer available.';
  if (!native && next !== undefined) {
    const allowed = movementEdgeAllowed(ctx, army.ownerCountryId, false);
    const valid = isSeaEdge(ctx.graph, army.graphNodeId, next)
      ? allowed(army.graphNodeId, next)
      : leadingEdgeValid(ctx, army, next, allowed, order.path.length === 1 ? order.roadDestination : undefined);
    if (!valid) return 'The movement route is no longer available.';
    for (let i = 1; i < order.path.length; i++) {
      const from = order.path[i - 1];
      const to = order.path[i];
      const leg = routeLeg(ctx.graph, from, to, null, i === order.path.length - 1 ? order.roadDestination : undefined);
      if ((!isSeaEdge(ctx.graph, from, to) && !ctx.graph.adjacency[from]?.includes(to)) || !allowed(from, to, leg.segment)) {
        return 'The movement route is no longer available.';
      }
    }
  }
  return undefined;
}

export function scheduleArmyDelays(
  ctx: SimContext, countryId: number, requests: readonly DelayArmyOrder[], schedule: DelaySchedule,
): CommandResult {
  const now = ctx.wallTimeMs ?? Date.now();
  const rate = GAME_PACE.clock.simulationHoursPerRealSecond * (ctx.simulationSpeeds?.movement ?? 1);
  const eligible: { order: MoveOrder; travelMs: number }[] = [];
  const skipped = new Map<string, string>();
  const result = (ok: boolean, reason?: string): CommandResult => ({
    ok, reason,
    armyResults: requests.map(({ armyId }) => {
      const failure = skipped.get(armyId) ?? (!ok ? reason : undefined);
      return { armyId, ok: ok && !skipped.has(armyId), ...(failure ? { reason: failure } : {}) };
    }),
  });
  if (new Set(requests.map(request => request.armyId)).size !== requests.length) {
    return { ok: false, reason: 'Each army may be scheduled once per command.' };
  }
  for (const { armyId, orderSerial } of requests) {
    const army = ctx.state.armies[armyId];
    if (!army || army.ownerCountryId !== countryId) {
      skipped.set(armyId, 'An army is no longer available.');
      continue;
    }
    const order = army.order;
    if (order?.serial !== orderSerial) {
      skipped.set(armyId, `${army.name}: the movement order changed.`);
      continue;
    }
    const travelHours = remainingOrderTravelHours(ctx, army);
    const reason = delayUnavailable(ctx, army, travelHours);
    if (reason) {
      skipped.set(armyId, `${army.name}: ${reason}`);
      continue;
    }
    if (schedule.kind !== 'resume' || activeMovementWait(order, now)) {
      eligible.push({ order, travelMs: Math.ceil(travelHours! / rate * 1_000) });
    } else skipped.set(armyId, `${army.name}: the delay has already ended.`);
  }
  const firstSkipped = skipped.values().next().value;
  if (eligible.length === 0) return result(false, firstSkipped ?? 'No eligible armies.');
  const reason = skipped.size ? `${eligible.length} scheduled, ${skipped.size} skipped. ${firstSkipped}` : undefined;
  if (schedule.kind === 'resume') {
    for (const { order } of eligible) releaseMovementWait(order, now);
    return result(true, skipped.size ? `${eligible.length} resumed, ${skipped.size} skipped. ${firstSkipped}` : undefined);
  }
  const { arrival, error } = planArmyArrival(now, eligible.map(entry => entry.travelMs), schedule);
  if (error) return result(false, error);
  for (const { order, travelMs } of eligible) {
    const resumeAtEpochMs = arrival - travelMs;
    if (resumeAtEpochMs > now) order.wait = { scheduledAtEpochMs: now, resumeAtEpochMs };
    else releaseMovementWait(order, now);
  }
  return result(true, reason);
}
