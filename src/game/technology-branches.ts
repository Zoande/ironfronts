export const UNIT_TECHNOLOGY_BRANCHES = ['infantry', 'militia', 'armoredCar', 'artillery', 'lightTank', 'mediumTank', 'heavyTank', 'navy', 'battleship', 'destroyer', 'submarine', 'antiAir', 'cruiser', 'lightFighter', 'mediumBomber', 'heavyBomber', 'navalBomber'] as const;
export const TECHNOLOGY_BRANCHES = UNIT_TECHNOLOGY_BRANCHES;
export type UnitTechnologyBranch = (typeof UNIT_TECHNOLOGY_BRANCHES)[number];
export type TechnologyBranch = (typeof TECHNOLOGY_BRANCHES)[number];
export type TechnologyLevels = Record<TechnologyBranch, number>;

export const TECHNOLOGY_MAX_LEVEL = 8;
export const STARTING_TRANSPORT_LEVEL = 1;
const TECHNOLOGY_LEVEL_CAPS: Partial<Record<TechnologyBranch, number>> = {
  infantry: 7,
  militia: 4,
  armoredCar: 5,
  artillery: 6,
  lightTank: 6,
  mediumTank: 7,
  heavyTank: 7,
  navy: 5,
  battleship: 6,
  antiAir: 6,
  cruiser: 6,
  mediumBomber: 4,
};

export function technologyLevelCap(branch: TechnologyBranch): number {
  return TECHNOLOGY_LEVEL_CAPS[branch] ?? TECHNOLOGY_MAX_LEVEL;
}

export function initialTechnologyLevels(mode: 'campaign' | 'unlocked' = 'campaign'): TechnologyLevels {
  const startingUnlock = mode === 'campaign' ? 0 : 1;
  return {
    infantry: 1, armoredCar: 1, artillery: 1, lightTank: 1, mediumTank: 1, heavyTank: 1,
    militia: startingUnlock, antiAir: startingUnlock,
    navy: STARTING_TRANSPORT_LEVEL, battleship: startingUnlock, destroyer: startingUnlock, submarine: startingUnlock, cruiser: startingUnlock,
    lightFighter: startingUnlock, mediumBomber: startingUnlock, heavyBomber: startingUnlock, navalBomber: startingUnlock,
  };
}
