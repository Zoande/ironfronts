import type { SimContext } from '../sim-context';
import { combatDomain } from '../naval/transport';
import { isNativeNavy, mergeStacks, normalizeAircraftTrucks, type ArmyStack } from './army';

function orderKey(army: ArmyStack): string {
  const { order, air } = army;
  const target = order?.target;
  const destination = target?.kind === 'army' ? [target.kind, target.armyId]
    : target?.kind === 'province' ? [target.kind, target.provinceId] : null;
  return JSON.stringify([
    order ? [order.intent, order.destX, order.destZ, destination, order.wait ?? null,
      order.path, order.roadDestination ?? null, order.seaDestination ?? null] : null,
    army.queuedOrders ?? [],
    air?.mode !== 'truck' ? [air?.mission ?? null, air?.queued ?? null, air?.groundOrder ?? null] : [null, null, null],
    army.navalTargetArmyId ?? null,
    army.artillery?.manualTarget ? army.artillery.targetArmyId : null,
    army.airDefenseTargetArmyId ?? null,
  ]);
}

function mergeKey(army: ArmyStack): string | undefined {
  if (!army.units.length || army.upgrade || army.retreat || army.battleFrontIds?.length || army.air?.stranded
    || !['idle', 'moving', 'atSea'].includes(army.status)) return;
  const wing = army.air && army.air.mode !== 'truck' ? army.air : undefined;
  return JSON.stringify([
    army.ownerCountryId, army.x, army.z, combatDomain(army), wing?.mode ?? null, wing?.homeProvinceId ?? null,
    isNativeNavy(army), army.navalCrossing ?? null, army.transport?.level ?? null, orderKey(army),
  ]);
}

function absorb(ctx: SimContext, target: ArmyStack, source: ArmyStack): void {
  if (target.transport && source.transport) {
    for (const cargo of source.transport.cargo) {
      const existing = target.transport.cargo.find(group => group.cargoTypeId === cargo.cargoTypeId);
      if (existing) existing.shipHp.push(...cargo.shipHp);
      else target.transport.cargo.push(cargo);
    }
  }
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
  const key = mergeKey(source);
  if (key === undefined) return source.id;
  const target = Object.values(ctx.state.armies).find(other => other !== source
    && other.ownerCountryId === source.ownerCountryId && other.x === source.x && other.z === source.z && mergeKey(other) === key);
  if (!target) return source.id;
  absorb(ctx, target, source);
  redirectTargets(ctx, new Map([[source.id, target.id]]));
  return target.id;
}

/** Reconcile formations already sharing an exact position, including stationary stacks in saves. */
export function mergeCoLocatedFormations(ctx: SimContext): void {
  const positions = new Map<string, ArmyStack[]>();
  const replacements = new Map<string, string>();
  for (const army of Object.values(ctx.state.armies)) {
    const position = JSON.stringify([army.ownerCountryId, army.x, army.z]);
    const occupants = positions.get(position);
    if (!occupants) {
      positions.set(position, [army]);
      continue;
    }
    const key = mergeKey(army);
    const target = key === undefined ? undefined : occupants.find(other => mergeKey(other) === key);
    if (target) {
      absorb(ctx, target, army);
      replacements.set(army.id, target.id);
    } else occupants.push(army);
  }
  redirectTargets(ctx, replacements);
}
