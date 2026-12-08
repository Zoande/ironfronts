import type { SimContext } from '../sim-context';
import { combatDomain, mergeTransportManifests } from '../naval/transport';
import { ensureArmyNameOrigin, isNativeNavy, mergeStacks, normalizeAircraftTrucks, stackUnitCount, type ArmyStack } from './army';

function orderKey(ctx: SimContext, army: ArmyStack): string {
  const { order, air } = army;
  const target = order?.target;
  const destination = target?.kind === 'army' ? [target.kind, target.armyId]
    : target?.kind === 'province' ? [target.kind, target.provinceId] : null;
  const waterOrder = order && army.status === 'atSea' && army.navalLandingNodeId === undefined
    && ctx.world.provinceAt(order.destX, order.destZ) < 0;
  return JSON.stringify([
    order ? [order.intent, order.destX, order.destZ, destination, order.wait ?? null,
      waterOrder ? null : [order.path, order.roadDestination ?? null, order.seaDestination ?? null, army.navalLandingNodeId ?? null]] : null,
    army.queuedOrders ?? [],
    air?.mode !== 'truck' ? [air?.mission ?? null, air?.queued ?? null, air?.groundOrder ?? null] : [null, null, null],
    army.navalTargetArmyId ?? null,
    army.artillery?.manualTarget ? army.artillery.targetArmyId : null,
    army.airDefenseTargetArmyId ?? null,
  ]);
}

function mergeKey(ctx: SimContext, army: ArmyStack): string | undefined {
  if (!army.units.length || army.upgrade || army.retreat || army.battleFrontIds?.length || army.air?.stranded
    || !['idle', 'moving', 'atSea'].includes(army.status)) return;
  const wing = army.air && army.air.mode !== 'truck' ? army.air : undefined;
  const domain = combatDomain(army);
  if (army.transport && army.status !== 'atSea') return;
  return JSON.stringify([
    army.ownerCountryId, army.x, army.z, domain, wing?.mode ?? null, wing?.homeProvinceId ?? null,
    orderKey(ctx, army),
  ]);
}

function canShareNavigation(ctx: SimContext, a: ArmyStack, b: ArmyStack): boolean {
  if (isNativeNavy(a) === isNativeNavy(b)) return true;
  return a.status === 'atSea' && b.status === 'atSea' && ctx.world.provinceAt(a.x, a.z) < 0;
}

function absorb(ctx: SimContext, target: ArmyStack, source: ArmyStack): void {
  const nativeTarget = isNativeNavy(target);
  const nativeSource = isNativeNavy(source);
  if (nativeSource && !nativeTarget) {
    target.order = source.order;
    target.navalRoute = source.navalRoute;
    target.navalCrossing = null;
  }
  if (target.transport && source.transport) target.transport = mergeTransportManifests(target.transport, source.transport);
  else if (source.transport) target.transport = source.transport;
  mergeStacks(target, source);
  if (target.air && source.air && (source.air.refuelRemaining ?? 0) > (target.air.refuelRemaining ?? 0)) {
    target.air.refuelRemaining = source.air.refuelRemaining;
    target.air.refuelTotal = source.air.refuelTotal;
  }
  target.airfieldStop ??= source.airfieldStop;
  normalizeAircraftTrucks(target);
  target.revealedUntilHours = Math.max(target.revealedUntilHours ?? 0, source.revealedUntilHours ?? 0);
  delete ctx.state.armies[source.id];
}

const compareId = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;

/** Decide intent before absorption: accumulated recipient size is not an input. */
function mergeGroup(ctx: SimContext, target: ArmyStack, members: readonly ArmyStack[], replacements: Map<string, string>): void {
  const bySize = [...members].sort((a, b) => stackUnitCount(b) - stackUnitCount(a) || compareId(a.id, b.id));
  const stance = bySize[0].stance ?? 'attack-defend';
  const named = [...bySize].sort((a, b) => {
    const left = ensureArmyNameOrigin(a), right = ensureArmyNameOrigin(b);
    if (left.kind === 'custom' && right.kind === 'custom') {
      return left.namedAtEpochMs - right.namedAtEpochMs || compareId(left.armyId, right.armyId) || compareId(a.id, b.id);
    }
    return Number(right.kind === 'custom') - Number(left.kind === 'custom');
  })[0];
  const name = named.name, nameOrigin = ensureArmyNameOrigin(named);
  for (const source of members) {
    if (source === target) continue;
    absorb(ctx, target, source);
    replacements.set(source.id, target.id);
  }
  target.stance = stance;
  target.name = name;
  target.nameOrigin = { ...nameOrigin };
}

function redirectTargets(ctx: SimContext, replacements: ReadonlyMap<string, string>): void {
  if (!replacements.size) return;
  for (const army of Object.values(ctx.state.armies)) {
    for (const order of [army.order, army.suspendedOrder]) {
      const target = order?.target;
      if (target?.kind === 'army' && replacements.has(target.armyId)) {
        order!.target = { ...target, armyId: replacements.get(target.armyId)! };
      }
    }
    for (const mission of [army.air?.mission, army.air?.queued]) {
      if (mission?.kind === 'attack') mission.targetArmyId = replacements.get(mission.targetArmyId) ?? mission.targetArmyId;
    }
    for (const queued of army.queuedOrders ?? []) {
      if (queued.kind === 'attackArmy') queued.targetArmyId = replacements.get(queued.targetArmyId) ?? queued.targetArmyId;
    }
    if (army.navalTargetArmyId) army.navalTargetArmyId = replacements.get(army.navalTargetArmyId) ?? army.navalTargetArmyId;
    if (army.artillery?.targetArmyId) {
      army.artillery.targetArmyId = replacements.get(army.artillery.targetArmyId) ?? army.artillery.targetArmyId;
    }
    if (army.airDefenseTargetArmyId) {
      army.airDefenseTargetArmyId = replacements.get(army.airDefenseTargetArmyId) ?? army.airDefenseTargetArmyId;
    }
  }
}

/** Adopt an arriving or newly created stack into a compatible local formation. */
export function mergeFormationAt(ctx: SimContext, source: ArmyStack): string {
  const key = mergeKey(ctx, source);
  if (key === undefined) return source.id;
  const members = Object.values(ctx.state.armies).filter(other =>
    other.ownerCountryId === source.ownerCountryId && other.x === source.x && other.z === source.z
    && canShareNavigation(ctx, other, source) && mergeKey(ctx, other) === key);
  const target = members.find(other => other !== source);
  if (!target) return source.id;
  const replacements = new Map<string, string>();
  mergeGroup(ctx, target, members, replacements);
  redirectTargets(ctx, replacements);
  return target.id;
}

/** Reconcile formations already sharing an exact position, including stationary stacks in saves. */
export function mergeCoLocatedFormations(ctx: SimContext): void {
  const groups = new Map<string, ArmyStack[][]>();
  const replacements = new Map<string, string>();
  for (const army of Object.values(ctx.state.armies)) {
    const key = mergeKey(ctx, army);
    if (key === undefined) continue;
    const compatible = groups.get(key) ?? [];
    const group = compatible.find(members => canShareNavigation(ctx, members[0], army));
    if (group) group.push(army);
    else compatible.push([army]);
    groups.set(key, compatible);
  }
  for (const compatible of groups.values()) for (const members of compatible) {
    if (members.length > 1) mergeGroup(ctx, members[0], members, replacements);
  }
  redirectTargets(ctx, replacements);
}
