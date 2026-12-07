import { FACILITY_IDS } from './building-ids';

export const UNIT_TECHNOLOGY_BRANCHES = ['infantry', 'armoredCar', 'artillery', 'lightTank', 'mediumTank', 'heavyTank', 'navy', 'battleship', 'destroyer', 'antiAir', 'cruiser', 'lightFighter', 'mediumBomber', 'heavyBomber', 'navalBomber'] as const;
export const TECHNOLOGY_BRANCHES = [...UNIT_TECHNOLOGY_BRANCHES, ...FACILITY_IDS] as const;
export type UnitTechnologyBranch = (typeof UNIT_TECHNOLOGY_BRANCHES)[number];
export type TechnologyBranch = (typeof TECHNOLOGY_BRANCHES)[number];
export type TechnologyLevels = Record<TechnologyBranch, number>;

export const TECHNOLOGY_MAX_LEVEL = 8;
export const ARMORED_CAR_MAX_LEVEL = 5;

export const TECHNOLOGY_REQUIRED_PHASE: Partial<Record<TechnologyBranch, number>> = {
  cruiser: 2, airbase: 2, lightFighter: 2, mediumBomber: 2, heavyBomber: 3, navalBomber: 2,
};

export function technologyLevelCap(branch: TechnologyBranch): number {
  if (branch === 'airbase') return 3;
  return branch === 'armoredCar' ? ARMORED_CAR_MAX_LEVEL : TECHNOLOGY_MAX_LEVEL;
}

export function initialTechnologyLevels(): TechnologyLevels {
  return {
    infantry: 1, armoredCar: 1, artillery: 1, lightTank: 1, mediumTank: 1, heavyTank: 1,
    navy: 1, battleship: 1, destroyer: 1, antiAir: 1, cruiser: 1, lightFighter: 1, mediumBomber: 1, heavyBomber: 1, navalBomber: 1, airbase: 1, barracks: 1, tankPlant: 1, ordnance: 1, shipyard: 1,
  };
}
