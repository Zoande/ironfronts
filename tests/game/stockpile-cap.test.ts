import { describe, expect, it } from 'vitest';
import { applyIncome } from '../../src/game/economy';
import { RESOURCE_KEYS } from '../../src/game/game-state';
import { refreshStockpileCaps } from '../../src/game/economy/stockpile-cap';
import { fillMarketOrder, placeMarketOrder } from '../../src/game/economy/market';
import { fixture } from '../helpers/simulation';

describe('stockpile storage', () => {
  it('guarantees 50,000 of every resource without using another country’s production', () => {
    const state = { ...fixture().state, economyEnabled: true };
    state.countries[2].income.food = 1_000_000;
    state.stockpileCapBaseline = { day: 0, average: { ...state.countries[2].income } };
    for (const speed of [1, 2, 3]) {
      refreshStockpileCaps(state, speed);
      for (const resource of RESOURCE_KEYS) expect(state.countries[1].stockpileCap?.[resource]).toBe(50_000);
    }
    state.countries[1].income.food = 1;
    state.countries[1].stockpile.food = 49_000;
    refreshStockpileCaps(state, 3);
    expect(state.countries[1].stockpileCap?.food).toBe(50_000);
    expect(state.countries[1].stockpile.food).toBe(49_000);
  });

  it('keeps domestic storage scaling above the floor and clamps only actual overflow', () => {
    const state = { ...fixture().state, economyEnabled: true };
    const country = state.countries[1];
    country.income.food = 1_000;
    country.stockpile.food = 90_000;
    refreshStockpileCaps(state, 1);
    expect(country.stockpileCap?.food).toBe(78_000);
    expect(country.stockpile.food).toBe(78_000);
    refreshStockpileCaps(state, 2);
    expect(country.stockpileCap?.food).toBe(156_000);
    applyIncome(state, 120);
    expect(country.stockpile.food).toBe(156_000);
    refreshStockpileCaps(state, 1);
    expect(country.stockpile.food).toBe(78_000);
  });

  it('lets nonproducers import while respecting their own storage limit', () => {
    const state = { ...fixture().state, economyEnabled: true, provinceOwners: { 10: 1, 11: 2 } };
    state.countries[1].income.food = 10;
    state.countries[1].stockpile.food = 50;
    state.countries[1].stockpile.funds = 0;
    state.countries[2].income.funds = 50;
    state.countries[2].stockpile.funds = 1_000;
    refreshStockpileCaps(state, 1);
    expect(state.countries[2].stockpileCap?.food).toBe(50_000);
    const offer = placeMarketOrder(state, 1, 'sell', 'food', 25, 400);
    expect(offer.ok).toBe(true);
    expect(fillMarketOrder(state, 2, offer.orderId!, 25)).toMatchObject({ ok: true });
    state.countries[1].income.food = 100_000;
    refreshStockpileCaps(state, 2);
    expect(state.countries[2].stockpileCap?.food).toBe(50_000);
    state.clock.gameTimeHours = 24;
    refreshStockpileCaps(state, 2);
    expect(state.countries[2].stockpileCap?.food).toBe(50_000);
    expect(state.countries[2].stockpile.food).toBe(25);
    state.countries[2].stockpile.funds = 2_000;
    expect(placeMarketOrder(state, 2, 'buy', 'food', 50_000, 1)).toMatchObject({ ok: false, reason: 'Not enough food storage.' });
    expect(state.countries[2].stockpile.funds).toBe(2_000);
  });
});
