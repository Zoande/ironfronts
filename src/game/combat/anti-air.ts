import { isAirborne } from '../air/state';
import type { SimContext } from '../sim-context';
import { areHostile } from '../diplomacy/treaty-effects';
import { wrappedDistance } from '../geometry';
import { transportStatsForGroup } from '../naval/transport';
import { SpatialIndex } from '../spatial-index';
import { unitType } from '../units/unit-catalog';
import { computeArmyVisibility } from '../visibility';
import { addDamage, calculateDamage, type PendingDamage } from './damage';
import { allowsCombatInitiation } from './targeting';
import type { CombatEvent } from './events';

/** Dedicated air weapons are separate from surface bombardment and return fire. */
export function stepAntiAir(
  ctx: SimContext, dt: number, events: CombatEvent[], pending: Map<string, PendingDamage>, combatants?: Set<string>,
): Set<string> {
  const fired = new Set<string>();
  const aircraft = Object.values(ctx.state.armies).filter(isAirborne);
  if (!aircraft.length || dt <= 0) return fired;
  const index = new SpatialIndex(aircraft, ctx.world.width);
  const visibility = new Map<number, ReturnType<typeof computeArmyVisibility>>();
  for (const army of Object.values(ctx.state.armies)) {
    if (army.air || army.upgrade || army.battleFrontIds?.length || army.order && !army.order.wait
      || (army.status !== 'idle' && army.status !== 'atSea' && !army.order?.wait)) continue;
    const guns = army.units.filter(group => !transportStatsForGroup(army, group.typeId)
      && (unitType(group.typeId).airRange ?? 0) > 0);
    if (!guns.length) continue;
    const range = Math.max(...guns.map(group => unitType(group.typeId).airRange!));
    const nearby = index.query(army.x, army.z, range)
      .filter(target => areHostile(ctx.state, army.ownerCountryId, target.ownerCountryId));
    if (!nearby.length) {
      army.airDefenseTargetArmyId = undefined;
      continue;
    }
    const seen = visibility.get(army.ownerCountryId) ?? computeArmyVisibility(ctx.state, ctx.world, army.ownerCountryId);
    visibility.set(army.ownerCountryId, seen);
    const targets = nearby.filter(candidate => (seen.get(candidate.id) ?? 'hidden') !== 'hidden'
      && allowsCombatInitiation(ctx, army, candidate))
      .map(candidate => ({ army: candidate, distance: wrappedDistance(army.x, army.z, candidate.x, candidate.z, ctx.world.width) }));
    const preferred = targets.find(candidate => candidate.army.id === army.airDefenseTargetArmyId);
    if (!preferred) army.airDefenseTargetArmyId = undefined;
    const target = preferred ?? targets.sort((a, b) => a.distance - b.distance || a.army.id.localeCompare(b.army.id))[0];
    if (!target) continue;
    const battery = { ...army, units: guns.filter(group => (unitType(group.typeId).airRange ?? 0) >= target.distance) };
    const damage = calculateDamage([battery], 'attack', [target.army], dt, undefined, (_army, group) => ({
      soft: 0, light: 0, heavy: 0, aircraft: unitType(group.typeId).airDamage ?? 0,
    }));
    if (!damage.length) continue;
    addDamage(pending, damage, army.ownerCountryId);
    fired.add(army.id);
    combatants?.add(army.id);
    combatants?.add(target.army.id);
    if (ctx.state.simulationTick % 10 === 0) events.push({ kind: 'bombardment', weapon: 'antiAir', attacker: army.ownerCountryId,
      defender: target.army.ownerCountryId, armyId: army.id, targetArmyId: target.army.id, x: target.army.x, z: target.army.z });
  }
  return fired;
}
