import type { GameState, Stockpile } from '../game-state';
import { unitType } from '../units/unit-catalog';
import type { WorldData } from '../world-data';

/** Restore aviation sites using the province's current city classification. */
export function migrateAircraftFacilities(state: GameState, world: WorldData): void {
  for (const { id, urban } of world.provinces) {
    if (urban) {
      const buildings = state.provinceBuildings[id];
      if (buildings?.airbase !== undefined) {
        if (buildings.airbase > 0) buildings.aircraftFactory = Math.max(buildings.airbase, buildings.aircraftFactory ?? 0);
        delete buildings.airbase;
      }
      for (const order of state.constructionQueues[id] ?? []) {
        if (order.buildingId === 'airbase') Object.assign(order, { buildingId: 'aircraftFactory' });
      }
      continue;
    }

    const queue = state.productionQueues[id];
    if (!queue) continue;
    const remaining = queue.filter(order => {
      const type = unitType(order.unitTypeId);
      if (type.domain !== 'air') return true;
      // These paid orders can no longer run here. Refund the full investment
      // while leaving completed aircraft and the rural runway in place.
      const country = state.countries[order.ownerCountryId];
      if (country && state.provinceOwners[id] === order.ownerCountryId) {
        for (const [resource, value] of Object.entries(order.paidCost ?? type.buildCost)) {
          country.stockpile[resource as keyof Stockpile] += value ?? 0;
        }
      }
      return false;
    });
    if (remaining.length) state.productionQueues[id] = remaining;
    else delete state.productionQueues[id];
  }
}
