import { PREVIOUS_FACILITY_LEVEL_BY_TIER } from '../building-ids';
import { COMPRESSED_BUILDING_IDS, previousBuildingCost } from '../building-recipes';
import type { ConstructionOrder, GameState, Stockpile } from './game-state';

function compressedTier(previousLevel: number): number {
  return PREVIOUS_FACILITY_LEVEL_BY_TIER.findIndex(level => level >= previousLevel);
}

/** Preserve existing progress and the original price of retained construction orders. */
export function migrateBuildingTiers(state: GameState): void {
  for (const buildings of Object.values(state.provinceBuildings)) {
    for (const id of COMPRESSED_BUILDING_IDS) {
      const previous = buildings[id];
      if (previous !== undefined) buildings[id] = compressedTier(previous);
    }
  }

  for (const [provinceId, queue] of Object.entries(state.constructionQueues)) {
    const currentTiers = { ...state.provinceBuildings[Number(provinceId)] };
    const retained: ConstructionOrder[] = [];
    for (const order of queue) {
      const previousTier = order.targetTier ?? 1;
      const paidCost = order.paidCost ?? previousBuildingCost(order.buildingId, previousTier);
      if (!COMPRESSED_BUILDING_IDS.some(id => id === order.buildingId)) {
        retained.push({ ...order, paidCost });
        continue;
      }

      const targetTier = compressedTier(previousTier);
      if (targetTier > (currentTiers[order.buildingId] ?? 0)) {
        currentTiers[order.buildingId] = targetTier;
        retained.push({ ...order, targetTier, paidCost });
      } else {
        const owner = state.countries[order.ownerCountryId];
        if (!owner || state.provinceOwners[Number(provinceId)] !== owner.id) continue;
        for (const [resource, amount] of Object.entries(paidCost ?? {})) {
          owner.stockpile[resource as keyof Stockpile] += amount;
        }
      }
    }
    if (retained.length) state.constructionQueues[Number(provinceId)] = retained;
    else delete state.constructionQueues[Number(provinceId)];
  }
}
