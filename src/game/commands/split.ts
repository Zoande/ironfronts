import { isNativeNavy, normalizeAircraftTrucks } from '../units/army';
import { syncCargoFromTransport } from '../naval/transport';
/** Atomic stack splitting and mid-edge detachment routing. */

import type { SimContext } from '../sim-context';
import {
  ensureArmyRuntimeState, generatedArmyName, stackUnitCount, SUPPLY_CAPACITY_PER_UNIT, type ArmyStack, type UnitGroup,
} from '../units/army';
import { supplyFraction } from '../combat/supply';
import { issueMoveOrder } from '../units/movement';
import { occupiedEdge } from '../movement/position';
import { activeMovementWait } from '../movement/delay';
import type { CommandResult, SplitArmyCommand } from './types';
import { issueAttack } from './attack';

function requestedGroups(
  parent: ArmyStack, requested: SplitArmyCommand['groups'],
): UnitGroup[] | string {
  const byType = new Map<string, number>();
  for (const item of requested) {
    if (!Number.isInteger(item.count) || item.count < 0) {
      return 'Split counts must be whole numbers.';
    }
    byType.set(item.typeId, (byType.get(item.typeId) ?? 0) + item.count);
  }
  const groups: UnitGroup[] = [];
  for (const [typeId, count] of byType) {
    if (count === 0) continue;
    const source = parent.units.find((group) => group.typeId === typeId);
    if (!source || count > source.count) return 'Split exceeds the available units.';
    groups.push({
      typeId, count, hp: source.hp * count / source.count, experience: source.experience,
    });
  }
  const detached = groups.reduce((sum, group) => sum + group.count, 0);
  if (detached < 1 || detached >= stackUnitCount(parent)) {
    return 'The parent and detachment must each retain at least one unit.';
  }
  return groups;
}

export function issueSplit(ctx: SimContext, command: SplitArmyCommand): CommandResult {
  const parent = ctx.state.armies[command.armyId];
  if (parent && activeMovementWait(parent.order, ctx.wallTimeMs)) {
    return { ok: false, reason: 'Remove the movement delay before splitting this army.' };
  }
  ensureArmyRuntimeState(parent);
  if (parent.upgrade) return {ok:false,reason:'Army is upgrading.'};
  if (parent.air?.mode === 'airborne') return { ok: false, reason: 'Land the formation before splitting.' };
  if (parent.status === 'engaged' || parent.status === 'retreating') {
    return { ok: false, reason: 'Cannot split during close combat or retreat.' };
  }
  if (!isNativeNavy(parent) && (parent.status === 'embarking' || parent.status === 'atSea' || parent.status === 'disembarking')) {
    return { ok: false, reason: 'Cannot split mid sea crossing.' };
  }
  const groups = requestedGroups(parent, command.groups);
  if (typeof groups === 'string') return { ok: false, reason: groups };
  const detachingAtSea = isNativeNavy(parent);
  const detachedCargo = parent.transport?.cargo.flatMap(cargo => {
    const count = groups.find(group => group.typeId === cargo.cargoTypeId)?.count ?? 0;
    return count ? [{ ...cargo, shipHp: cargo.shipHp.slice(0, count) }] : [];
  }) ?? [];
  const inheritedSupplyFraction = supplyFraction(parent);
  const childCapacity = groups.reduce((count, group) => count + group.count, 0) * SUPPLY_CAPACITY_PER_UNIT;
  const id = `army-${ctx.state.nextArmyId}`;
  const child: ArmyStack = {
    id,
    ownerCountryId: parent.ownerCountryId,
    name: generatedArmyName(`Detachment ${ctx.state.nextArmyId}`),
    nameOrigin: { kind: 'generated' },
    x: parent.x,
    z: parent.z,
    graphNodeId: parent.graphNodeId,
    edge: detachingAtSea ? null : occupiedEdge(ctx, parent),
    lastGraphNodeId: parent.lastGraphNodeId ?? null,
    units: groups,
    ...(parent.air ? { air: { ...parent.air, queued: undefined, mission: undefined, groundOrder: undefined } } : {}),
    supplyCapacity: childCapacity,
    supply: childCapacity * inheritedSupplyFraction,
    status: detachingAtSea ? 'atSea' : 'idle',
    transport: detachedCargo.length && parent.transport ? { ...parent.transport, cargo: detachedCargo } : null,
    order: null,

    suspendedOrder: null,
    battleFrontIds: [],
    retreat: null,
    artillery: { targetArmyId: null, manualTarget: false },
  };
  if (child.transport) syncCargoFromTransport(child);
  normalizeAircraftTrucks(child);
  ctx.state.armies[id] = child;
  const route = command.attackTarget
    ? issueAttack(ctx, {
      type: 'attackArmy', countryId: command.countryId, armyId: id,
      target: command.attackTarget, confirmedWarCountryIds: command.confirmedWarCountryIds,
    })
    : issueMoveOrder(ctx, id, command.x, command.z, 'move', undefined, command.confirmedWarCountryIds);
  if (!route.ok) {
    delete ctx.state.armies[id];
    return route;
  }
  for (const cargo of detachedCargo) {
    const original = parent.transport!.cargo.find(group => group.cargoTypeId === cargo.cargoTypeId)!;
    original.shipHp.splice(0, cargo.shipHp.length);
  }
  for (const detached of groups) {
    const source = parent.units.find((group) => group.typeId === detached.typeId)!;
    source.count -= detached.count;
    source.hp -= detached.hp;
  }
  if (parent.transport) syncCargoFromTransport(parent);
  parent.units = parent.units.filter(group => group.count > 0 && group.hp > 0);
  normalizeAircraftTrucks(parent);
  parent.supplyCapacity = stackUnitCount(parent) * SUPPLY_CAPACITY_PER_UNIT;
  parent.supply = parent.supplyCapacity * inheritedSupplyFraction;
  ctx.state.nextArmyId += 1;
  return { ...route, armyId: id };
}
