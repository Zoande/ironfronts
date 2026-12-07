import { operationalAirbase } from '../../air/bases';
import { aircraftRadius, withinOperationalRange } from '../../air/operations';
import { AIR_PATROL_RADIUS, type AirPoint } from '../../air/state';
import { applyCommand } from '../../commands';
import { buildOptions } from '../../construction';
import type { CountryState, GameState, Stockpile } from '../../game-state';
import { wrappedDistance } from '../../geometry';
import type { ArmyStack } from '../../units/army';
import { unitType } from '../../units/unit-catalog';
import { producibleUnits } from '../../production';
import type { SimContext } from '../../sim-context';
import type { Assessment } from '../assessment';
import { observeArmies, type ObservedArmy } from '../observations';

const MAX_AI_AIR_UNITS = 4;
const MAX_AI_SUPPORT_UNITS = 4;
const PATROL_IDLE_RECALL_MS = 10 * 60_000;
const patrolUse = new WeakMap<GameState, Map<string, number>>();

function knownEnemies(ctx: SimContext, situation: Assessment): readonly ObservedArmy[] {
  return situation.observedEnemies ?? observeArmies(ctx.state, ctx.world, situation.countryId)
    .filter(army => situation.enemyIds.has(army.ownerCountryId));
}

function rosterCount(ctx: SimContext, countryId: number, accepts: (id: string) => boolean): number {
  return Object.values(ctx.state.armies).filter(army => army.ownerCountryId === countryId).reduce((sum, army) => sum
    + army.units.reduce((count, group) => count + (accepts(group.typeId) ? group.count : 0), 0), 0)
    + Object.values(ctx.state.productionQueues).flat().filter(order => order.ownerCountryId === countryId && accepts(order.unitTypeId)).length;
}

function canSupport(country: CountryState, unitId: string): boolean {
  const definition = unitType(unitId);
  const reserves = Object.entries(definition.buildCost).every(([resource, cost]) =>
    country.stockpile[resource as keyof Stockpile] >= (cost ?? 0) * 1.5);
  const oilDeficit = (country.upkeep?.oil ?? 0) + (definition.upkeep.oilPerHour ?? 0) * 2 - country.income.oil;
  return reserves && (oilDeficit <= 0 || country.stockpile.oil >= oilDeficit * 72);
}

export function developAirForces(ctx: SimContext, situation: Assessment, _enemies: readonly { id: string }[]): void {
  const { countryId, provinces } = situation;
  const country = ctx.state.countries[countryId];
  const enemies = knownEnemies(ctx, situation);
  const enemyAir = enemies.some(enemy => enemy.units?.some(group => unitType(group.typeId).domain === 'air'));
  const enemyFleet = enemies.some(enemy => enemy.domain === 'naval');
  // One specialized surface unit per check leaves the ordinary land budget in place.
  const supportCount = rosterCount(ctx, countryId, id => ['anti-air', 'cruiser'].includes(unitType(id).baseId));
  for (const province of supportCount < MAX_AI_SUPPORT_UNITS ? provinces : []) {
    if (ctx.state.productionQueues[province.id]?.length) continue;
    const buildings = ctx.state.provinceBuildings[province.id];
    const antiAir = enemyAir && buildings?.ordnance;
    const cruiser = (enemyFleet || enemyAir) && buildings?.shipyard;
    if (!antiAir && !cruiser) continue;
    const unitId = producibleUnits(ctx, province.id, countryId).find(id => {
      const family = unitType(id).baseId;
      return (family === 'anti-air' && antiAir || family === 'cruiser' && cruiser) && canSupport(country, id);
    });
    if (unitId && applyCommand(ctx, { type: 'produce', countryId, provinceId: province.id, unitTypeId: unitId }).ok) break;
  }

  if (rosterCount(ctx, countryId, id => unitType(id).domain === 'air') >= MAX_AI_AIR_UNITS) return;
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
  ctx: SimContext, situation: Assessment, wings: readonly ArmyStack[], _enemies: readonly { id: string }[],
): void {
  const { countryId, provinces } = situation;
  const visible = knownEnemies(ctx, situation);
  const now = ctx.wallTimeMs ?? ctx.state.clock.gameTimeHours * 3_600_000;
  const lastUseful = patrolUse.get(ctx.state) ?? new Map<string, number>();
  patrolUse.set(ctx.state, lastUseful);
  for (const id of lastUseful.keys()) if (!ctx.state.armies[id]?.air?.mission
    || ctx.state.armies[id].air!.mission!.kind !== 'patrol') lastUseful.delete(id);
  for (const wing of wings) {
    const mission = wing.air?.mission;
    if (mission?.kind !== 'patrol' || wing.air?.queued) continue;
    const useful = visible.some(enemy => wrappedDistance(enemy.x, enemy.z, mission.center.x, mission.center.z, ctx.world.width) <= AIR_PATROL_RADIUS);
    if (useful || !lastUseful.has(wing.id)) lastUseful.set(wing.id, now);
    if (!useful && now - lastUseful.get(wing.id)! >= PATROL_IDLE_RECALL_MS) {
      applyCommand(ctx, { type: 'stopArmy', countryId, armyId: wing.id });
      lastUseful.delete(wing.id);
    }
  }
  const ready = wings.filter(wing => wing.air && wing.status === 'idle' && !wing.order
    && !wing.upgrade && !wing.air.mission && !wing.air.queued && !wing.air.groundOrder
    && !wing.air.refuelRemaining && !wing.air.stranded);
  if (!ready.length) return;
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
    const eligible = visible.filter(target => {
      const submerged = target.units?.length && target.units.every(group => unitType(group.typeId).baseId === 'submarine');
      return target.status !== 'retreating' && (fighter || target.domain !== 'air') && (navalBomber || !submerged);
    });
    const targets = eligible.filter(target => fighter || target.contact !== 'visible'
      || !target.units?.some(group => (unitType(group.typeId).airRange ?? 0) > 0) || eligible.length === 1);
    const priority = (target: ObservedArmy) => fighter && target.domain === 'air' ? 2
      : navalBomber && target.domain === 'naval' ? 1 : 0;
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
