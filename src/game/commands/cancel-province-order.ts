import { BUILDINGS } from '../construction';
import type { ConstructionOrder, CountryState, ProductionOrder, Stockpile } from '../game-state';
import type { SimContext } from '../sim-context';
import { UNIT_TYPE_BY_ID } from '../units/unit-catalog';
import type { CancelProvinceOrderCommand, CommandResult } from './types';
import { stockpileRoom } from '../economy/stockpile-cap';

function refundUnusedCost(country: CountryState, order: ConstructionOrder | ProductionOrder): void {
  const cost = 'buildingId' in order
    ? order.paidCost ?? BUILDINGS[order.buildingId]?.tiers[(order.targetTier ?? 1) - 1]?.cost
    : order.paidCost ?? UNIT_TYPE_BY_ID.get(order.unitTypeId)?.buildCost;
  if (!cost) return;

  const total = order.totalWork ?? order.totalHours ?? 1;
  const progress = order.progressWork ?? order.progressHours ?? 0;
  const unused = 1 - Math.min(1, Math.max(0, progress / total));
  for (const [key, amount] of Object.entries(cost)) {
    const resource = key as keyof Stockpile;
    country.stockpile[resource] += Math.min(stockpileRoom(country, resource), (amount ?? 0) * unused);
  }
}

export function cancelProvinceOrder(ctx: SimContext, command: CancelProvinceOrderCommand): CommandResult {
  const { provinceId, countryId, orderId } = command;
  const country = ctx.state.countries[countryId];
  if (!country || ctx.state.provinceOwners[provinceId] !== countryId) {
    return { ok: false, reason: 'Not your province.' };
  }

  const queues = command.queue === 'training' ? ctx.state.productionQueues : ctx.state.constructionQueues;
  const queue = queues[provinceId];
  const active = queue?.[0];
  if (!active || active.id !== orderId || active.ownerCountryId !== countryId) {
    return { ok: false, reason: 'That order is no longer active.' };
  }

  // Later levels of this building would skip a level without the active order.
  if ('buildingId' in active) {
    for (let index = queue.length - 1; index > 0; index--) {
      const order = queue[index];
      if ('buildingId' in order && order.buildingId === active.buildingId && order.ownerCountryId === countryId) {
        refundUnusedCost(country, order);
        queue.splice(index, 1);
      }
    }
  }
  refundUnusedCost(country, active);
  queue.shift();
  if (!queue.length) delete queues[provinceId];
  return { ok: true };
}
