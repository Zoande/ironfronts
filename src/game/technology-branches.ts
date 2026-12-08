import { FACILITY_IDS } from './building-ids';

export const UNIT_TECHNOLOGY_BRANCHES = ['infantry', 'militia', 'armoredCar', 'artillery', 'lightTank', 'mediumTank', 'heavyTank', 'navy', 'battleship', 'destroyer', 'submarine', 'antiAir', 'cruiser', 'lightFighter', 'mediumBomber', 'heavyBomber', 'navalBomber'] as const;
export const TECHNOLOGY_BRANCHES = [...UNIT_TECHNOLOGY_BRANCHES, ...FACILITY_IDS] as const;
export type UnitTechnologyBranch = (typeof UNIT_TECHNOLOGY_BRANCHES)[number];
export type TechnologyBranch = (typeof TECHNOLOGY_BRANCHES)[number];
export type TechnologyLevels = Record<TechnologyBranch, number>;

export const TECHNOLOGY_MAX_LEVEL = 8;
export const AIRCRAFT_FACTORY_MAX_LEVEL = 5;
export const ARMORED_CAR_MAX_LEVEL = 5;
export const MILITIA_MAX_LEVEL = 4;

export function technologyLevelCap(branch: TechnologyBranch): number {
  if (branch === 'aircraftFactory') return AIRCRAFT_FACTORY_MAX_LEVEL;
  if (branch === 'militia') return MILITIA_MAX_LEVEL;
  return branch === 'armoredCar' ? ARMORED_CAR_MAX_LEVEL : TECHNOLOGY_MAX_LEVEL;
}

export function initialTechnologyLevels(mode: 'campaign' | 'unlocked' = 'campaign'): TechnologyLevels {
  const startingUnlock = mode === 'campaign' ? 0 : 1;
  return {
    infantry: 1, armoredCar: 1, artillery: 1, lightTank: 1, mediumTank: 1, heavyTank: 1,
    militia: startingUnlock, antiAir: startingUnlock,
    navy: startingUnlock, battleship: startingUnlock, destroyer: startingUnlock, submarine: startingUnlock, cruiser: startingUnlock,
    lightFighter: startingUnlock, mediumBomber: startingUnlock, heavyBomber: startingUnlock, navalBomber: startingUnlock,
    aircraftFactory: 1, barracks: 1, tankPlant: 1, ordnance: 1, shipyard: 1,
  };
}
