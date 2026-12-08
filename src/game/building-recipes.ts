import { PREVIOUS_FACILITY_LEVEL_BY_TIER, type BuildingId } from './building-ids';
import type { Stockpile } from './game-state';

export interface TierRecipe { readonly cost: Partial<Stockpile>; readonly work: number }

function extendPreviousTiers(recipes: readonly TierRecipe[]): readonly TierRecipe[] {
  const tiers = [...recipes];
  for (const factor of [1.45, 1.7, 2]) {
    const previous = tiers.at(-1)!;
    tiers.push({
      work: Math.round(previous.work * factor),
      cost: Object.fromEntries(Object.entries(previous.cost).map(([key, value]) => [key, Math.round(value * factor)])),
    });
  }
  return tiers;
}

const PREVIOUS_AIRBASE_TIERS: readonly TierRecipe[] = [
  { work: 7, cost: { funds: 2500, stone: 500, metal: 200 } },
  { work: 21, cost: { funds: 5000, stone: 1000, metal: 450 } },
  { work: 56, cost: { funds: 10000, stone: 2500, metal: 1000 } },
];

const PREVIOUS_ORDNANCE_TIERS = extendPreviousTiers([
  { work: 12, cost: { funds: 2500, stone: 450, metal: 350 } }, { work: 17, cost: { funds: 3600, stone: 675, metal: 525 } },
  { work: 23, cost: { funds: 5200, stone: 950, metal: 750 } }, { work: 31, cost: { funds: 7500, stone: 1400, metal: 1100 } },
  { work: 43, cost: { funds: 10500, stone: 2000, metal: 1600 } },
]);

const PREVIOUS_EIGHT_TIER_RECIPES = {
  barracks: extendPreviousTiers([
    { work: 4, cost: { funds: 700, stone: 180 } }, { work: 8, cost: { funds: 1100, stone: 280 } },
    { work: 14, cost: { funds: 1700, stone: 420 } }, { work: 26, cost: { funds: 2600, stone: 650 } },
    { work: 42, cost: { funds: 4000, stone: 1000 } },
  ]),
  tankPlant: extendPreviousTiers([
    { work: 12, cost: { funds: 2200, stone: 400, metal: 300 } }, { work: 16, cost: { funds: 3200, stone: 600, metal: 450 } },
    { work: 22, cost: { funds: 4500, stone: 850, metal: 650 } }, { work: 30, cost: { funds: 6500, stone: 1200, metal: 900 } },
    { work: 42, cost: { funds: 9000, stone: 1700, metal: 1300 } },
  ]),
  ordnance: PREVIOUS_ORDNANCE_TIERS,
  shipyard: PREVIOUS_ORDNANCE_TIERS,
  missileSite: extendPreviousTiers([
    { work: 27, cost: { funds: 5000, stone: 900, metal: 900 } }, { work: 30, cost: { funds: 7200, stone: 1300, metal: 1300 } },
    { work: 34, cost: { funds: 10000, stone: 1800, metal: 1800 } }, { work: 38, cost: { funds: 14000, stone: 2500, metal: 2500 } },
    { work: 44, cost: { funds: 20000, stone: 3500, metal: 3500 } },
  ]),
} satisfies Partial<Record<BuildingId, readonly TierRecipe[]>>;

const PREVIOUS_FACTORY_TIERS: readonly TierRecipe[] = [
  ...PREVIOUS_AIRBASE_TIERS,
  { work: 84, cost: { funds: 15000, stone: 3500, metal: 1800 } },
  { work: 112, cost: { funds: 24000, stone: 5000, metal: 3000 } },
];

export type CompressedBuildingId = keyof typeof PREVIOUS_EIGHT_TIER_RECIPES;
export const COMPRESSED_BUILDING_IDS = Object.keys(PREVIOUS_EIGHT_TIER_RECIPES) as CompressedBuildingId[];

export function previousBuildingCost(id: BuildingId, tier: number): Partial<Stockpile> | undefined {
  if (id === 'airbase') return PREVIOUS_AIRBASE_TIERS[tier - 1]?.cost;
  if (id === 'aircraftFactory') return PREVIOUS_FACTORY_TIERS[tier - 1]?.cost;
  return PREVIOUS_EIGHT_TIER_RECIPES[id as CompressedBuildingId]?.[tier - 1]?.cost;
}

export function compressedBuildingTiers(id: CompressedBuildingId): readonly TierRecipe[] {
  const previous = PREVIOUS_EIGHT_TIER_RECIPES[id];
  return PREVIOUS_FACILITY_LEVEL_BY_TIER.slice(1).map((level, index) => {
    const merged = previous.slice(PREVIOUS_FACILITY_LEVEL_BY_TIER[index], level);
    const cost: Partial<Stockpile> = {};
    for (const recipe of merged) {
      for (const [key, amount] of Object.entries(recipe.cost)) {
        const resource = key as keyof Stockpile;
        cost[resource] = (cost[resource] ?? 0) + amount;
      }
    }
    return { cost, work: merged.reduce((sum, recipe) => sum + recipe.work, 0) };
  });
}
