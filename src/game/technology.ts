/** Country technology progression: two paid, time-based research slots. */
import type { CommandResult } from './commands/types';
import type { CountryState, GameState, ResearchState, Stockpile, TechnologyBranch, TechnologyLevels } from './game-state';
import { baseUnitId, retiredUnitLevel, UNIT_TYPE_BY_ID } from './units/unit-catalog';
import { initialTechnologyLevels, technologyLevelCap, TECHNOLOGY_BRANCHES, TECHNOLOGY_MAX_LEVEL, TECHNOLOGY_REQUIRED_PHASE } from './technology-branches';
import { FACILITY_IDS } from './building-ids';

export { initialTechnologyLevels, technologyLevelCap, TECHNOLOGY_BRANCHES, TECHNOLOGY_MAX_LEVEL } from './technology-branches';
export const RESEARCH_SLOT_COUNT = 2;

export const TECHNOLOGY_LABELS: Record<TechnologyBranch, string> = {
  infantry: 'Infantry Doctrine',
  barracks: 'Barracks',
  tankPlant: 'Tank Plant',
  ordnance: 'Ordnance Workshop',
  shipyard: 'Shipyard',
  armoredCar: 'Armored Cars',
  artillery: 'Artillery',
  lightTank: 'Light Tanks',
  mediumTank: 'Medium Tanks',
  heavyTank: 'Heavy Tanks',
  navy: 'Naval Logistics',
  battleship: 'Battleships',
  destroyer: 'Destroyers',
  antiAir: 'Anti-Air',
  cruiser: 'Cruisers',
  lightFighter: 'Light Fighters', mediumBomber: 'Medium Bombers', heavyBomber: 'Heavy Bombers', navalBomber: 'Naval Bombers', airbase: 'Airbase',
};

/** Time for the project that unlocks each target level. Level I is universal. */
export const TECHNOLOGY_HOURS_BY_LEVEL = [0, 0, 6, 10, 16, 24, 32, 40, 48] as const;

const BASE_RESEARCH_COST_BY_LEVEL: ReadonlyArray<Partial<Stockpile>> = [
  {}, {},
  { funds: 250, food: 60 },
  { funds: 450, food: 100, metal: 40 },
  { funds: 750, food: 160, metal: 80 },
  { funds: 1_150, food: 240, metal: 130, oil: 35 },
  { funds: 1_700, food: 340, metal: 200, oil: 70 },
  { funds: 2_450, food: 480, metal: 300, oil: 120 },
  { funds: 3_500, food: 650, metal: 440, oil: 190 },
];

const BRANCH_COST_MULTIPLIER: Record<TechnologyBranch, number> = {
  infantry: 1,
  barracks: .4, tankPlant: .5, ordnance: .55, shipyard: .6,
  armoredCar: 1.2, artillery: 1.2, lightTank: 1.35, mediumTank: 1.35, heavyTank: 1.35,
  navy: 1.25,
  battleship: 1.25,
  destroyer: 1.25,
  antiAir: 1.15, cruiser: 1.25,
  lightFighter: 1.15, mediumBomber: 1.35, heavyBomber: 1.6, navalBomber: 1.45, airbase: .65,
};

export function technologyCost(branch: TechnologyBranch, targetLevel: number): Partial<Stockpile> {
  const base = BASE_RESEARCH_COST_BY_LEVEL[targetLevel] ?? {};
  const multiplier = BRANCH_COST_MULTIPLIER[branch];
  return Object.fromEntries(Object.entries(base).map(([resource, amount]) => [
    resource, Math.ceil((amount ?? 0) * multiplier / 5) * 5,
  ])) as Partial<Stockpile>;
}

export function inferLegacyTechnologyLevels(state: GameState, countryId: number): TechnologyLevels {
  const levels = initialTechnologyLevels();

  for (const [provinceIdText, buildings] of Object.entries(state.provinceBuildings)) {
    const provinceId = Number(provinceIdText);
    if (state.provinceOwners[provinceId] !== countryId) continue;
    for (const facility of FACILITY_IDS) levels[facility] = Math.max(levels[facility], buildings[facility] ?? 0);
    levels.ordnance = Math.max(levels.ordnance, buildings.missileSite);
    if (buildings.missileSite > 0) {
      // A legacy Missile Site required the shared Mobile Support research.
      levels.artillery = TECHNOLOGY_MAX_LEVEL;
      levels.armoredCar = technologyLevelCap('armoredCar');
    }
  }

  for (const army of Object.values(state.armies)) {
    if (army.ownerCountryId !== countryId) continue;
    for (const group of army.units) {
      const retiredLevel = retiredUnitLevel(group.typeId);
      const definition = UNIT_TYPE_BY_ID.get(retiredLevel === undefined ? group.typeId : baseUnitId(group.typeId));
      if (!definition) continue;
      const branch = definition.technology;
      const level = Math.min(retiredLevel ?? definition.level, technologyLevelCap(branch));
      levels[branch] = Math.max(levels[branch], level);
    }
  }

  return levels;
}

export function technologyLevels(country: CountryState | undefined): TechnologyLevels {
  return country?.technologies ?? initialTechnologyLevels();
}

function ensureResearchSlots(country: CountryState): Array<ResearchState | null> {
  const slots = country.researchSlots ?? [];
  if (country.research && !slots.some(Boolean)) slots[0] = country.research;
  country.research = undefined;
  while (slots.length < RESEARCH_SLOT_COUNT) slots.push(null);
  if (slots.length > RESEARCH_SLOT_COUNT) slots.length = RESEARCH_SLOT_COUNT;
  country.researchSlots = slots;
  return slots;
}

function canAfford(stockpile: Stockpile, cost: Partial<Stockpile>): boolean {
  return Object.entries(cost).every(([resource, amount]) =>
    stockpile[resource as keyof Stockpile] >= (amount ?? 0));
}

export function legacyResearchCovers(project: ResearchState, branch: TechnologyBranch): boolean {
  return (project.legacyFleetUnlock === true && (branch === 'battleship' || branch === 'destroyer'))
    || (project.legacyGroundUnlock === 'armored' && (branch === 'lightTank' || branch === 'mediumTank'))
    || (project.legacyGroundUnlock === 'hybrid' && (branch === 'armoredCar' || branch === 'artillery'))
    || (project.legacyFacilityUnlock === true && (branch === 'barracks' || branch === 'tankPlant' || branch === 'ordnance'));
}

export function researchProjectLabel(project: ResearchState): string {
  if (project.legacyFacilityUnlock) return 'Military Facilities';
  if (project.legacyGroundUnlock === 'armored') return 'Armored Warfare';
  if (project.legacyGroundUnlock === 'hybrid') return 'Mobile Support';
  return TECHNOLOGY_LABELS[project.branch];
}

export function startResearch(country: CountryState | undefined, branch: TechnologyBranch): CommandResult {
  if (!country) return { ok: false, reason: 'Unknown country.' };
  if (!TECHNOLOGY_BRANCHES.includes(branch)) return { ok: false, reason: 'Unknown research branch.' };
  const phase = TECHNOLOGY_REQUIRED_PHASE[branch] ?? 1;
  if ((country.phase ?? 1) < phase) return { ok: false, reason: `Requires Phase ${phase}.` };
  const levels = country.technologies ??= initialTechnologyLevels();
  const targetLevel = levels[branch] + 1;
  if (targetLevel > technologyLevelCap(branch)) return { ok: false, reason: 'Maximum technology level reached.' };
  const slots = ensureResearchSlots(country);
  if (slots.some((research) => research?.branch === branch)) {
    return { ok: false, reason: `${TECHNOLOGY_LABELS[branch]} is already developing.` };
  }
  const covered = slots.find((research) => research && research.targetLevel >= targetLevel && legacyResearchCovers(research, branch));
  if (covered) {
    return { ok: false, reason: `The current ${researchProjectLabel(covered)} project already covers this level.` };
  }
  const freeSlot = slots.findIndex((research) => research === null);
  if (freeSlot < 0) return { ok: false, reason: 'Both research slots are occupied.' };
  const cost = technologyCost(branch, targetLevel);
  if (!canAfford(country.stockpile, cost)) return { ok: false, reason: 'Insufficient resources for this research.' };
  for (const [resource, amount] of Object.entries(cost)) {
    country.stockpile[resource as keyof Stockpile] -= amount ?? 0;
  }
  slots[freeSlot] = {
    branch, targetLevel, progressHours: 0, totalHours: TECHNOLOGY_HOURS_BY_LEVEL[targetLevel],
  };
  return { ok: true };
}

/** Pick the next project on the AI's planning cadence. */
export function chooseAiResearch(country: CountryState): void {
  const slots = ensureResearchSlots(country);
  if (slots.every(Boolean)) return;
  const levels = country.technologies ??= initialTechnologyLevels();
  const available = TECHNOLOGY_BRANCHES.filter((branch) => (country.phase ?? 1) >= (TECHNOLOGY_REQUIRED_PHASE[branch] ?? 1)
    && levels[branch] < technologyLevelCap(branch)
    && !slots.some((research) => research && (research.branch === branch
      || (research.targetLevel > levels[branch] && legacyResearchCovers(research, branch)))));
  if (available.length) {
    startResearch(country, available[(country.id + (country.phase ?? 1) + levels.infantry) % available.length]);
  }
}

/** Advance projects with the research speed, independently of project selection. */
export function stepTechnology(countries: Record<number, CountryState>, dtHours: number): void {
  for (const country of Object.values(countries)) {
    country.technologies ??= initialTechnologyLevels();
    const slots = ensureResearchSlots(country);
    for (let index = 0; index < slots.length; index += 1) {
      const research = slots[index];
      if (!research) continue;
      research.progressHours = Math.min(research.totalHours, research.progressHours + dtHours);
      if (research.progressHours + 1e-9 < research.totalHours) continue;
      for (const branch of TECHNOLOGY_BRANCHES) {
        if (branch === research.branch || legacyResearchCovers(research, branch)) {
          country.technologies[branch] = Math.min(
            Math.max(country.technologies[branch], research.targetLevel), technologyLevelCap(branch),
          );
        }
      }
      slots[index] = null;
    }
  }
}
