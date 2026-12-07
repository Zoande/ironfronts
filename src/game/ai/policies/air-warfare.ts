import { operationalAirbase } from '../../air/bases';
import { aircraftRadius, withinOperationalRange } from '../../air/operations';
import { AIR_PATROL_RADIUS, isAirborne, type AirPoint } from '../../air/state';
import { applyCommand } from '../../commands';
import { buildOptions } from '../../construction';
import type { CountryState, Stockpile } from '../../game-state';
import { wrappedDistance } from '../../geometry';
import type { ArmyStack } from '../../units/army';
import { combatDomain } from '../../naval/transport';
import { unitType } from '../../units/unit-catalog';
import { isSubmerged } from '../../naval/navigation';
import { producibleUnits } from '../../production';
import type { SimContext } from '../../sim-context';
import { computeArmyVisibility } from '../../visibility';
import type { Assessment } from '../assessment';

function canSupport(country: CountryState, unitId: string): boolean {
  const definition = unitType(unitId);
  const reserves = Object.entries(definition.buildCost).every(([resource, cost]) =>
    country.stockpile[resource as keyof Stockpile] >= (cost ?? 0) * 1.5);
  const oilDeficit = (country.upkeep?.oil ?? 0) + (definition.upkeep.oilPerHour ?? 0) * 2 - country.income.oil;
  return reserves && (oilDeficit <= 0 || country.stockpile.oil >= oilDeficit * 72);
}

export function developAirForces(ctx: SimContext, situation: Assessment, enemies: readonly ArmyStack[]): void {
  const { countryId, provinces } = situation;
  const country = ctx.state.countries[countryId];
  const phase = country.phase ?? 1;
  const enemyAir = enemies.some(enemy => enemy.air);
  const enemyFleet = enemies.some(enemy => combatDomain(enemy) === 'naval');
  // One specialized surface unit per check leaves the ordinary land budget in place.
  for (const province of provinces) {
    if (ctx.state.productionQueues[province.id]?.length) continue;
    const buildings = ctx.state.provinceBuildings[province.id];
    const antiAir = enemyAir && buildings?.ordnance;
    const cruiser = phase >= 2 && (enemyFleet || enemyAir) && buildings?.shipyard;
    if (!antiAir && !cruiser) continue;
    const unitId = producibleUnits(ctx, province.id, countryId).find(id => {
      const family = unitType(id).baseId;
      return (family === 'anti-air' && antiAir || family === 'cruiser' && cruiser) && canSupport(country, id);
    });
    if (unitId && applyCommand(ctx, { type: 'produce', countryId, provinceId: province.id, unitTypeId: unitId }).ok) break;
  }

  if (phase < 2) return;
  const airbases = provinces.filter(province => ctx.state.provinceBuildings[province.id]?.airbase);
  if (!airbases.length) {
    if (provinces.some(province => ctx.state.constructionQueues[province.id]?.some(order => order.buildingId === 'airbase'))) return;
    // Keep the first runway away from a contested city when possible.
    const sites = [...situation.cities].sort((a, b) => a.threatStrength - b.threatStrength);
    const site = [...sites.map(city => city.province), ...provinces.filter(province => !province.urban)].find(province =>
      !ctx.state.constructionQueues[province.id]?.length
      && buildOptions(ctx, province.id, countryId).some(option => option.id === 'airbase' && !option.reason));
    if (site) applyCommand(ctx, { type: 'build', countryId, provinceId: site.id, buildingId: 'airbase' });
    return;
  }

  if ((enemyAir || enemyFleet) && !provinces.some(province => ctx.state.provinceBuildings[province.id]?.shipyard
    || ctx.state.constructionQueues[province.id]?.some(order => order.buildingId === 'shipyard'))) {
    const port = provinces.find(province => province.coastal && !ctx.state.constructionQueues[province.id]?.length
      && buildOptions(ctx, province.id, countryId).some(option => option.id === 'shipyard' && !option.reason));
    if (port) applyCommand(ctx, { type: 'build', countryId, provinceId: port.id, buildingId: 'shipyard' });
  }
  const strikeRoles = enemyFleet ? ['naval-bomber', 'heavy-bomber', 'medium-bomber']
    : ['medium-bomber', 'heavy-bomber'];
  const roles = enemyAir || !situation.atWar ? ['light-fighter', ...strikeRoles] : [...strikeRoles, 'light-fighter'];
  for (const base of airbases) {
    if (ctx.state.productionQueues[base.id]?.length) continue;
    const available = producibleUnits(ctx, base.id, countryId).filter(id =>
      unitType(id).domain === 'air' && canSupport(country, id));
    const pick = roles.map(family => available.find(id => unitType(id).baseId === family)).find(Boolean);
    if (pick && applyCommand(ctx, { type: 'produce', countryId, provinceId: base.id, unitTypeId: pick }).ok) return;
  }
}

export function commandAirForces(
  ctx: SimContext, situation: Assessment, wings: readonly ArmyStack[], enemies: readonly ArmyStack[],
): void {
  const { countryId, provinces } = situation;
  const ready = wings.filter(wing => wing.air && wing.status === 'idle' && !wing.order
    && !wing.upgrade && !wing.air.mission && !wing.air.queued && !wing.air.groundOrder
    && !wing.air.refuelRemaining && !wing.air.stranded);
  if (!ready.length) return;
  const vision = computeArmyVisibility(ctx.state, ctx.world, countryId);
  const visible = enemies.filter(enemy => (vision.get(enemy.id) ?? 'hidden') !== 'hidden');
  const bases = provinces.filter(province => ctx.state.provinceBuildings[province.id]?.airbase);
  for (const wing of ready) {
    const air = wing.air!;
    const distance = (point: AirPoint) => wrappedDistance(wing.x, wing.z, point.x, point.z, ctx.world.width);
    const move = (point: AirPoint) => applyCommand(ctx, { type: 'moveArmy', countryId, armyId: wing.id, ...point }).ok;
    if (air.mode === 'truck') {
      const destinations = bases.map(base => ({ x: base.center[0], z: base.center[1] }));
      destinations.sort((a, b) => distance(a) - distance(b)).some(move);
      continue;
    }
    const fighter = wing.units.some(group => unitType(group.typeId).baseId === 'light-fighter');
    const navalBomber = wing.units.some(group => unitType(group.typeId).baseId === 'naval-bomber');
    const eligible = visible.filter(target => !target.retreat?.protected && (fighter || !isAirborne(target))
      && (navalBomber || !isSubmerged(target)));
    const targets = eligible.filter(target => fighter || vision.get(target.id) !== 'visible'
      || !target.units.some(group => (unitType(group.typeId).airRange ?? 0) > 0) || eligible.length === 1);
    const priority = (target: ArmyStack) => fighter && isAirborne(target) ? 2
      : navalBomber && combatDomain(target) === 'naval' ? 1 : 0;
    targets.sort((a, b) => priority(b) - priority(a) || distance(a) - distance(b));

    const home = operationalAirbase(ctx, countryId, air.homeProvinceId);
    if (!home) continue;
    const center = { x: home.center[0], z: home.center[1] };
    const nearbyHostiles = eligible.filter(target => distance(target) <= AIR_PATROL_RADIUS);
    if (fighter && nearbyHostiles.length >= 2 && applyCommand(ctx, {
      type: 'patrolArmy', countryId, armyId: wing.id, ...center,
    }).ok) continue;
    if (targets.some(target => withinOperationalRange(ctx, wing, target) && applyCommand(ctx, {
      type: 'attackArmy', countryId, armyId: wing.id, target: { kind: 'army', armyId: target.id },
    }).ok)) continue;

    const radius = aircraftRadius(wing);
    for (const target of targets) {
      const towardsFront = bases.filter(base => base.id !== home.id)
        .map(base => ({ x: base.center[0], z: base.center[1] }))
        .filter(point => distance(point) <= radius
          && wrappedDistance(point.x, point.z, target.x, target.z, ctx.world.width) <= radius);
      if (towardsFront.sort((a, b) => distance(a) - distance(b)).some(move)) break;
    }
  }
}
