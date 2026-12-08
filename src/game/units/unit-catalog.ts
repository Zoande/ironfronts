/**
 * The land roster and its production and combat balance.
 *
 * Tuning intent:
 *  - Infantry: cheap, slow, holds ground.
 *  - Armored Car: fast scout, big view range, light punch.
 *  - Light Tank: fast armour, strong vs infantry/light, mid cost.
 *  - Medium Tank: expensive frontline armour, slower, heavy metal/oil use.
 *  - Heavy Tank: slow, expensive heavy armour with strong anti-armour fire.
 *  - Artillery: slow ranged support (engagementRange > 0).
 *
 * Speeds are world-units per authoritative simulation hour. Their shared 1x
 * balance lives in pacing.ts; debug speed is applied only by the server clock.
 */

import { technologyLevelCap, TECHNOLOGY_MAX_LEVEL } from '../technology-branches';
import { GAME_PACE } from '../pacing';
import { COMBAT_DAMAGE_SCALE } from '../combat/constants';
import type { DamageProfile, ResourceCost, UnitType } from './unit-types';

/** Continuous HP per timeline hour, integrated every simulation step. */
function damagePerHour(soft: number, light: number, heavy: number, ship = heavy * .2, submarine = heavy * .04): DamageProfile {
  return {
    soft: soft * COMBAT_DAMAGE_SCALE,
    light: light * COMBAT_DAMAGE_SCALE,
    heavy: heavy * COMBAT_DAMAGE_SCALE,
    ship: ship * COMBAT_DAMAGE_SCALE,
    submarine: submarine * COMBAT_DAMAGE_SCALE,
  };
}

const LAND_UNIT_TYPES: readonly UnitType[] = [
  {
    id: 'infantry',
    baseId: 'infantry', level: 1, technology: 'infantry',
    name: 'Infantry',
    category: 'infantry',
    armorClass: 'soft',
    icon: 'unit-infantry',
    maxHp: 100,
    speed: GAME_PACE.movement.unitWorldUnitsPerHour.infantry,
    attack: damagePerHour(8, 4.4, 2.4),
    defense: damagePerHour(6, 3.3, 1.8),
    visionOuter: 180,
    visionInner: 90,
    engagementRange: 0,
    buildCost: { funds: 350, manpower: 45, food: 35 },
    buildWork: GAME_PACE.training.infantryBaseWorkHours,
    upkeep: { fundsPerHour: 0.5, foodPerHour: 0.5 },
    cost: { funds: 350, manpower: 45, food: 35 },
    buildTimeHours: GAME_PACE.training.infantryBaseWorkHours,
    requiredBuilding: 'barracks',
    stackPriority: 10,
  },
  {
    id: 'armored-car',
    baseId: 'armored-car', level: 1, technology: 'armoredCar',
    name: 'Armored Car',
    category: 'recon',
    armorClass: 'light',
    icon: 'unit-armored-car',
    maxHp: 90,
    speed: GAME_PACE.movement.unitWorldUnitsPerHour['armored-car'],
    attack: damagePerHour(6.6, 4.2, 2.1),
    defense: damagePerHour(7.7, 4.9, 2.45),
    visionOuter: 300,
    visionInner: 160,
    engagementRange: 0,
    buildCost: { funds: 650, manpower: 20, metal: 70, oil: 25 },
    buildWork: 0.75,
    upkeep: { fundsPerHour: 1.2, metalPerHour: 0.1, oilPerHour: 0.5 },
    cost: { funds: 650, manpower: 20, metal: 70, oil: 25 },
    buildTimeHours: 0.75,
    requiredBuilding: 'tankPlant',
    stackPriority: 20,
  },
  {
    id: 'light-tank',
    baseId: 'light-tank', level: 1, technology: 'lightTank',
    name: 'Light Tank',
    category: 'armor',
    armorClass: 'light',
    icon: 'unit-light-tank',
    maxHp: 130,
    speed: GAME_PACE.movement.unitWorldUnitsPerHour['light-tank'],
    attack: damagePerHour(16.8, 14.7, 9.8),
    defense: damagePerHour(14.4, 12.6, 8.4),
    visionOuter: 220,
    visionInner: 110,
    engagementRange: 0,
    buildCost: { funds: 1100, manpower: 30, metal: 140, oil: 55 },
    buildWork: 1,
    upkeep: { fundsPerHour: 2, metalPerHour: 0.2, oilPerHour: 1 },
    cost: { funds: 1100, manpower: 30, metal: 140, oil: 55 },
    buildTimeHours: 1,
    requiredBuilding: 'tankPlant',
    stackPriority: 40,
  },
  {
    id: 'medium-tank',
    baseId: 'medium-tank', level: 1, technology: 'mediumTank',
    name: 'Medium Tank',
    category: 'armor',
    armorClass: 'heavy',
    icon: 'unit-medium-tank',
    maxHp: 190,
    speed: GAME_PACE.movement.unitWorldUnitsPerHour['medium-tank'],
    attack: damagePerHour(26.4, 23.1, 15.4),
    defense: damagePerHour(24, 21, 14),
    visionOuter: 200,
    visionInner: 100,
    engagementRange: 0,
    buildCost: { funds: 2000, manpower: 45, metal: 260, oil: 110 },
    buildWork: 1.25,
    upkeep: { fundsPerHour: 3.5, metalPerHour: 0.35, oilPerHour: 2 },
    cost: { funds: 2000, manpower: 45, metal: 260, oil: 110 },
    buildTimeHours: 1.25,
    requiredBuilding: 'tankPlant',
    stackPriority: 70,
  },
  {
    id: 'heavy-tank',
    baseId: 'heavy-tank', level: 1, technology: 'heavyTank',
    name: 'Heavy Tank',
    category: 'armor',
    armorClass: 'heavy',
    icon: 'unit-heavy-tank',
    maxHp: 240,
    speed: GAME_PACE.movement.unitWorldUnitsPerHour['heavy-tank'],
    attack: damagePerHour(31, 28, 21),
    defense: damagePerHour(28, 25, 20),
    visionOuter: 185,
    visionInner: 90,
    engagementRange: 0,
    buildCost: { funds: 3000, manpower: 55, metal: 390, oil: 160 },
    buildWork: 1.75,
    upkeep: { fundsPerHour: 5, metalPerHour: 0.5, oilPerHour: 3 },
    cost: { funds: 3000, manpower: 55, metal: 390, oil: 160 },
    buildTimeHours: 1.75,
    requiredBuilding: 'tankPlant',
    stackPriority: 90,
  },
  {
    id: 'artillery',
    baseId: 'artillery', level: 1, technology: 'artillery',
    name: 'Artillery',
    category: 'artillery',
    armorClass: 'soft',
    icon: 'unit-artillery',
    maxHp: 70,
    speed: GAME_PACE.movement.unitWorldUnitsPerHour.artillery,
    attack: damagePerHour(29.9, 23.4, 32.5),
    defense: damagePerHour(3.45, 2.7, 3.75),
    visionOuter: 170,
    visionInner: 70,
    engagementRange: 140,
    buildCost: { funds: 1400, manpower: 35, food: 15, metal: 180, oil: 20 },
    buildWork: 1,
    upkeep: { fundsPerHour: 1.8, foodPerHour: 0.1, metalPerHour: 0.3, oilPerHour: 0.2 },
    cost: { funds: 1400, manpower: 35, food: 15, metal: 180, oil: 20 },
    buildTimeHours: 1,
    requiredBuilding: 'ordnance',
    stackPriority: 50,
  },
];

/** Warships launch from Shipyards in coastal cities. */
function vessel(id: 'battleship' | 'destroyer' | 'submarine' | 'cruiser', name: string, hp: number, speed: number, range: number,
  attack: DamageProfile, cost: UnitType['buildCost'], work: number): UnitType {
  return { ...LAND_UNIT_TYPES[0], id, baseId: id, name, technology: id, category: 'naval',
    domain: 'naval', armorClass: id === 'submarine' ? 'submarine' : 'ship', icon: `unit-${id}`,
    maxHp: hp, speed, attack, defense: attack, visionOuter: id === 'destroyer' ? 280 : 220, visionInner: 120,
    engagementRange: range, buildCost: cost, cost, buildWork: work, buildTimeHours: work,
    requiredBuilding: 'shipyard', stackPriority: id === 'battleship' ? 100 : 80,
    upkeep: { fundsPerHour: work * 2, oilPerHour: work * .6, metalPerHour: work * .15 },
    ...(id === 'submarine' ? { camouflageLevel: 1 } : {}),
    ...(id === 'destroyer' ? { revealLevel: 1 } : {}),
  };
}

const scaled = (value: number, factor: number): number => Math.round(value * factor * 100) / 100;
const scaleRecord = <T extends object>(record: T, factor: number): T =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, scaled(Number(value ?? 0), factor)])) as T;
// Separate manpower from equipment and supply costs so higher-level units
// use roughly the same personnel while investing more in their firepower.
const RESOURCE_COST_MULTIPLIER = [0, 1, 1.25, 1.5, 1.75, 2, 2.5, 3.25, 4] as const;
const MANPOWER_COST_MULTIPLIER = [0, 1, 1.04, 1.08, 1.12, 1.16, 1.2, 1.25, 1.3] as const;
const DAMAGE_MULTIPLIER = [0, 1, 1.5, 2, 2.5, 3.25, 4, 5, 6] as const;

const AIR_DAMAGE_MULTIPLIER = [0, 1, 1.15, 1.3, 1.45, 1.65, 1.8, 2, 2.2] as const;
const DEDICATED_AA_MULTIPLIER = [0, 1, 1.25, 1.5, 1.75, 2, 2.3, 2.65, 3] as const;
const AIR_HP_MULTIPLIER = [0, 1, 1.3, 1.65, 2, 2.4, 2.8, 3.2, 3.6] as const;
const AIR_RANGE_MULTIPLIER = [0, 1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3, 1.35] as const;

export function ordinaryAirDefenseAtLevel(damage: number, level: number): number {
  return scaled(damage, AIR_DAMAGE_MULTIPLIER[level]);
}

/** Convert existing wings to the current maximum HP without restoring damage. */
export function legacyAircraftMaxHp(baseId: string, level: number): number | undefined {
  const priorBaseHp: Readonly<Record<string, number>> = {
    'light-fighter': 100, 'medium-bomber': 160, 'heavy-bomber': 230,
  };
  const maxHp = priorBaseHp[baseId];
  return maxHp === undefined ? undefined : scaled(maxHp, 1 + (level - 1) * 0.16);
}


function leveledTrainingCost(baseCost: ResourceCost, level: number): ResourceCost {
  const cost = scaleRecord(baseCost, RESOURCE_COST_MULTIPLIER[level]);
  return baseCost.manpower === undefined ? cost
    : { ...cost, manpower: scaled(baseCost.manpower, MANPOWER_COST_MULTIPLIER[level]) };
}

const infantry = LAND_UNIT_TYPES[0];
const militiaCost = scaleRecord(infantry.buildCost, 0.5);
const militiaWork = infantry.buildWork / 3;

const AA_COST = { funds: 1200, metal: 160, oil: 20, manpower: 30 };
const AA_PROFILE = { soft: 5, light: 5, heavy: 20, ship: 0, submarine: 0 };
const CRUISER_PROFILE = { soft: 90, light: 75, heavy: 70, ship: 150, submarine: 125 };
const AIR_DEFENSE: Readonly<Record<string, number>> = {
  infantry: 4, militia: 3, 'armored-car': 7, 'light-tank': 5, 'medium-tank': 6,
  'heavy-tank': 8, artillery: 2, submarine: 1, destroyer: 12, battleship: 15, 'anti-air': 25, cruiser: 30,
};

function aircraft(
  id: string, name: string, technology: UnitType['technology'], maxHp: number, speed: number,
  operationalRadius: number, attack: DamageProfile, cost: UnitType['buildCost'], work: number,
): UnitType {
  return { ...infantry, id, baseId: id, name, technology, maxHp, speed, operationalRadius, attack, defense: attack,
    domain: 'air', category: 'air', armorClass: 'aircraft', icon: `unit-${id}`, requiredBuilding: 'aircraftFactory',
    buildCost: cost, cost, buildWork: work, buildTimeHours: work, engagementRange: 0,
    visionInner: 170, visionOuter: 340, upkeep: { fundsPerHour: work * 1.6, oilPerHour: work * .7, metalPerHour: work * .12 },
    stackPriority: 25 + work };
}

const BASE_UNIT_TYPES: readonly UnitType[] = [
  ...LAND_UNIT_TYPES.map((unit) => unit.id === 'armored-car' ? { ...unit, revealLevel: 1 } : unit),
  { ...infantry, id: 'militia', baseId: 'militia', name: 'Militia', icon: 'unit-militia', technology: 'militia',
    camouflageLevel: 1, maxHp: 75, speed: GAME_PACE.movement.unitWorldUnitsPerHour.militia,
    attack: scaleRecord(infantry.attack, 2 / 3), defense: scaleRecord(infantry.defense, 0.95),
    buildCost: militiaCost, cost: militiaCost,
    buildWork: militiaWork, buildTimeHours: militiaWork, stackPriority: 9 },
  vessel('battleship', 'Battleship', 700, GAME_PACE.movement.unitWorldUnitsPerHour.battleship, 160, damagePerHour(14, 12.6, 11.2, 18, 1.2),
    { funds: 5200, manpower: 90, metal: 650, oil: 180 }, 6),
  vessel('destroyer', 'Destroyer', 300, GAME_PACE.movement.unitWorldUnitsPerHour.destroyer, 0, damagePerHour(7, 6, 4, 7, 20),
    { funds: 2400, manpower: 45, metal: 280, oil: 90 }, 3),
  { ...infantry, id: 'anti-air', baseId: 'anti-air', technology: 'antiAir', name: 'Anti-Air',
    category: 'artillery', icon: 'unit-anti-air', maxHp: 90, speed: GAME_PACE.movement.unitWorldUnitsPerHour['anti-air'], attack: AA_PROFILE, defense: AA_PROFILE,
    airRange: 130, airDamage: 150, requiredBuilding: 'ordnance', stackPriority: 12,
    buildCost: AA_COST, cost: AA_COST, buildWork: 1.25, buildTimeHours: 1.25,
    upkeep: { fundsPerHour: 1.5, foodPerHour: .35, metalPerHour: .2, oilPerHour: .15 } },
  { ...vessel('cruiser', 'Cruiser', 450, GAME_PACE.movement.unitWorldUnitsPerHour.cruiser, 110, CRUISER_PROFILE,
      { funds: 3800, manpower: 65, metal: 450, oil: 135 }, 4.5), airRange: 110, airDamage: 180 },
  aircraft('light-fighter', 'Light Fighter', 'lightFighter', 65, GAME_PACE.movement.unitWorldUnitsPerHour['light-fighter'], 700,
    { soft: 22, light: 14, heavy: 6, ship: 6, submarine: 0, aircraft: 42 },
    { funds: 1800, metal: 180, oil: 100, manpower: 20 }, 2.5),
  aircraft('medium-bomber', 'Medium Bomber', 'mediumBomber', 90, GAME_PACE.movement.unitWorldUnitsPerHour['medium-bomber'], 950,
    { soft: 40, light: 38, heavy: 26, ship: 18, submarine: 4, aircraft: 18 },
    { funds: 3200, metal: 350, oil: 200, manpower: 30 }, 4),
  aircraft('heavy-bomber', 'Heavy Bomber', 'heavyBomber', 125, GAME_PACE.movement.unitWorldUnitsPerHour['heavy-bomber'], 1300,
    { soft: 28, light: 80, heavy: 110, ship: 65, submarine: 5, aircraft: 12 },
    { funds: 5000, metal: 550, oil: 350, manpower: 45 }, 6),
  aircraft('naval-bomber', 'Naval Bomber', 'navalBomber', 100, GAME_PACE.movement.unitWorldUnitsPerHour['naval-bomber'], 1100,
    { soft: 12, light: 10, heavy: 6, ship: 135, submarine: 95, aircraft: 14 },
    { funds: 3600, metal: 425, oil: 250, manpower: 32 }, 4.5),
  vessel('submarine', 'Submarine', 170, GAME_PACE.movement.unitWorldUnitsPerHour.submarine, 0, damagePerHour(1.2, .8, .5, 30, 8),
    { funds: 2100, manpower: 30, metal: 220, oil: 70 }, 3),
];

const BASE_UNIT_TYPE_BY_ID = new Map(BASE_UNIT_TYPES.map(unit => [unit.id, unit]));

export function unitLevelCap(baseId: string): number {
  if (baseId === 'transport') return technologyLevelCap('navy');
  const definition = BASE_UNIT_TYPE_BY_ID.get(baseId);
  return definition ? technologyLevelCap(definition.technology) : TECHNOLOGY_MAX_LEVEL;
}

function scaledMaxHp(base: UnitType, level: number): number {
  const factor = base.domain === 'air' ? AIR_HP_MULTIPLIER[level] : 1 + (level - 1) * 0.16;
  return scaled(base.maxHp, factor);
}

/** Historical caps are accepted by the save parser and use the original HP curve. */
export function unitMaxHpAtLevel(baseId: string, level: number): number | undefined {
  const base = BASE_UNIT_TYPE_BY_ID.get(baseId);
  return base ? scaledMaxHp(base, level) : undefined;
}

/** Separately stackable troop levels sharing one family portrait/model. */
export const UNIT_TYPES: readonly UnitType[] = BASE_UNIT_TYPES.flatMap((base) =>
  Array.from({ length: unitLevelCap(base.id) }, (_, index): UnitType => {
    const level = index + 1;
    const airDefense = AIR_DEFENSE[base.id];
    if (level === 1) return { ...base, airDefense };
    const statStep = level - 1;
    const aircraft = base.domain === 'air';
    const speedFactor = aircraft ? GAME_PACE.movement.aircraftSpeedByLevel[level] : 1 + statStep * 0.025;
    const damageFactor = aircraft ? AIR_DAMAGE_MULTIPLIER[level] : DAMAGE_MULTIPLIER[level];
    const upkeepFactor = 1 + statStep * 0.2;
    const workFactor = aircraft ? GAME_PACE.training.aircraftWorkMultiplierByLevel[level]
      : base.domain === 'naval' ? 1 + statStep * statStep * .4 : GAME_PACE.training.landUnitWorkMultiplierByLevel[level];
    const work = aircraft || base.domain === 'naval'
      ? scaled(base.buildWork, workFactor) : base.buildWork * workFactor;
    const buildCost = leveledTrainingCost(base.buildCost, level);
    const revealLevel = base.technology === 'lightFighter' ? statStep : base.revealLevel ? level : 0;
    return {
      ...base,
      id: `${base.id}-l${level}`,
      name: `${base.name} Level ${level}`,
      level,
      ...(base.camouflageLevel ? { camouflageLevel: level } : {}),
      ...(revealLevel ? { revealLevel } : {}),
      maxHp: scaledMaxHp(base, level),
      speed: scaled(base.speed, speedFactor),
      operationalRadius: base.operationalRadius === undefined ? undefined : scaled(base.operationalRadius, AIR_RANGE_MULTIPLIER[level]),
      attack: scaleRecord(base.attack, damageFactor),
      defense: scaleRecord(base.defense, damageFactor),
      airDefense: airDefense === undefined ? undefined : ordinaryAirDefenseAtLevel(airDefense, level),
      airDamage: base.airDamage === undefined ? undefined : scaled(base.airDamage, DEDICATED_AA_MULTIPLIER[level]),
      buildCost,
      cost: buildCost,
      buildWork: work,
      buildTimeHours: work,
      upkeep: scaleRecord(base.upkeep, upkeepFactor),
      stackPriority: base.stackPriority + statStep,
    };
  }),
);

export const BASE_UNIT_IDS = BASE_UNIT_TYPES.map(unit => unit.id);

export function baseUnitId(id: string): string {
  return id.replace(/-l[2-8]$/, '');
}

export const UNIT_TYPE_BY_ID: ReadonlyMap<string, UnitType> =
  new Map(UNIT_TYPES.map((unit) => [unit.id, unit]));

/** Retired variants are accepted only when migrating a campaign save. */
export function retiredUnitLevel(id: string): number | undefined {
  const match = /^(.+)-l([2-8])$/.exec(id);
  if (!match || !BASE_UNIT_TYPE_BY_ID.has(match[1])) return undefined;
  const level = Number(match[2]);
  return level > unitLevelCap(match[1]) ? level : undefined;
}

/** Prices for saved orders that predate recording the amount paid. */
export function legacyTrainingCost(id: string): ResourceCost | undefined {
  const level = UNIT_TYPE_BY_ID.get(id)?.level ?? retiredUnitLevel(id);
  if (level === undefined) return undefined;
  const baseId = baseUnitId(id);
  const baseCost = baseId === 'militia'
    ? { funds: 220, manpower: 35, food: 25 }
    : unitType(baseId).buildCost;
  const step = level - 1;
  return scaleRecord(baseCost, 1 + step * 0.45 + step * step * 0.08);
}

export function unitType(id: string): UnitType {
  const type = UNIT_TYPE_BY_ID.get(id);
  if (!type) throw new Error(`Unknown unit type: ${id}`);
  return type;
}
