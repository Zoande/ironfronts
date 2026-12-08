import { emptyStockpile, type CountryState, type GameState, type ResourceKey } from '../game-state';
import type { CommandResult } from '../commands/types';
import { stockpileRoom } from './stockpile-cap';
import {
  compareMarketOrders, marketTotals, marketWholeUnits, MARKET_HISTORY_SIZE, MARKET_MAX_AMOUNT,
  MARKET_MAX_ORDERS, MARKET_MAX_PRICE_CENTS, MARKET_RESOURCES, MARKET_SIDES,
  type MarketFill, type MarketOrder, type MarketResource, type MarketSide,
} from './market-rules';

export interface MarketState {
  orders: Record<string, MarketOrder>;
  history: Record<number, MarketFill[]>;
  prices: Partial<Record<MarketResource, number>>;
  nextSequence: number;
  nextAiAtMs: Record<number, number>;
}

export function marketState(state: GameState): MarketState {
  return state.market ??= { orders: {}, history: {}, prices: {}, nextSequence: 1, nextAiAtMs: {} };
}

function escrow(order: Pick<MarketOrder, 'side' | 'resource' | 'priceCents'>, amount: number): [ResourceKey, number] {
  return order.side === 'buy' ? ['funds', marketTotals(amount, order.priceCents).gross] : [order.resource, amount];
}

export function rebuildMarketReservations(state: GameState): void {
  for (const country of Object.values(state.countries)) delete country.marketReserved;
  for (const order of Object.values(state.market?.orders ?? {})) {
    const country = state.countries[order.countryId];
    if (!country) continue;
    const [key, amount] = escrow(order, order.remaining);
    (country.marketReserved ??= emptyStockpile())[key] += amount;
  }
}

function reserve(country: CountryState, order: MarketOrder): void {
  const [key, amount] = escrow(order, order.remaining);
  country.stockpile[key] = Math.max(0, country.stockpile[key] - amount);
  (country.marketReserved ??= emptyStockpile())[key] += amount;
}

function release(country: CountryState, order: MarketOrder, units: number, refund: number): void {
  const [key, amount] = escrow(order, units);
  const reserved = country.marketReserved!;
  reserved[key] = Math.max(0, reserved[key] - amount);
  country.stockpile[key] += refund;
  order.remaining -= units;
}

function recordFill(book: MarketState, buy: MarketOrder, sell: MarketOrder, amount: number, priceCents: number): void {
  const sequence = book.nextSequence++;
  const fill: MarketFill = {
    id: `fill-${sequence}`, buyerId: buy.countryId, sellerId: sell.countryId, resource: buy.resource, amount, priceCents,
  };
  book.prices[fill.resource] = priceCents;
  for (const countryId of [fill.buyerId, fill.sellerId]) {
    const history = book.history[countryId] ??= [];
    history.unshift(fill);
    if (history.length > MARKET_HISTORY_SIZE) history.length = MARKET_HISTORY_SIZE;
  }
}

function settle(state: GameState, book: MarketState, buy: MarketOrder, sell: MarketOrder, amount: number, priceCents: number): void {
  const buyer = state.countries[buy.countryId], seller = state.countries[sell.countryId];
  const { proceeds } = marketTotals(amount, priceCents);
  release(buyer, buy, amount, marketTotals(amount, buy.priceCents - priceCents).gross);
  release(seller, sell, amount, 0);
  buyer.stockpile[buy.resource] += amount;
  seller.stockpile.funds += proceeds;
  if (!buy.remaining) delete book.orders[buy.id];
  if (!sell.remaining) delete book.orders[sell.id];
  recordFill(book, buy, sell, amount, priceCents);
}

function storageLimit(buyer: CountryState, seller: CountryState, resource: MarketResource, priceCents: number): number {
  return marketWholeUnits(Math.min(stockpileRoom(buyer, resource),
    stockpileRoom(seller, 'funds') / marketTotals(1, priceCents).proceeds));
}

export function marketFillableAmount(country: CountryState, order: MarketOrder): number {
  const room = order.side === 'buy' ? stockpileRoom(country, order.resource)
    : stockpileRoom(country, 'funds') / marketTotals(1, order.priceCents).proceeds;
  return Math.min(order.remaining, marketWholeUnits(room));
}

function validAmount(amount: number): boolean {
  return Number.isInteger(amount) && amount >= 1 && amount <= MARKET_MAX_AMOUNT;
}

export function placeMarketOrder(
  state: GameState, countryId: number, side: MarketSide, resource: MarketResource, amount: number, priceCents: number,
): CommandResult {
  const country = state.countries[countryId];
  if (!country) return { ok: false, reason: 'Your country is unavailable.' };
  if (!MARKET_RESOURCES.includes(resource) || !MARKET_SIDES.includes(side)) return { ok: false, reason: 'Invalid offer.' };
  if (!validAmount(amount) || !Number.isInteger(priceCents) || priceCents < 1 || priceCents > MARKET_MAX_PRICE_CENTS) {
    return { ok: false, reason: 'Invalid amount or unit price.' };
  }
  const book = marketState(state);
  const orders = Object.values(book.orders);
  if (orders.filter((order) => order.countryId === countryId).length >= MARKET_MAX_ORDERS) {
    return { ok: false, reason: `You can have ${MARKET_MAX_ORDERS} open offers.` };
  }
  const [key, held] = escrow({ side, resource, priceCents }, amount);
  if (country.stockpile[key] + 1e-9 < held) return { ok: false, reason: `Insufficient available ${key}.` };
  if (side === 'buy' && amount > marketWholeUnits(stockpileRoom(country, resource))) {
    return { ok: false, reason: `Not enough ${resource} storage.` };
  }
  if (side === 'sell' && marketWholeUnits(stockpileRoom(country, 'funds') / marketTotals(1, priceCents).proceeds) < 1) {
    return { ok: false, reason: 'Not enough funds storage.' };
  }

  const sequence = book.nextSequence++;
  const order: MarketOrder = { id: `offer-${sequence}`, sequence, countryId, side, resource, remaining: amount, priceCents };
  reserve(country, order);
  book.orders[order.id] = order;
  const matches = orders.filter((candidate) => candidate.side !== side && candidate.resource === resource
    && candidate.countryId !== countryId && state.countries[candidate.countryId]
    && (side === 'buy' ? candidate.priceCents <= priceCents : candidate.priceCents >= priceCents)).sort(compareMarketOrders);
  for (const resting of matches) {
    if (!order.remaining) break;
    const [buy, sell] = side === 'buy' ? [order, resting] : [resting, order];
    const capacity = storageLimit(state.countries[buy.countryId], state.countries[sell.countryId], resource, resting.priceCents);
    const units = Math.min(order.remaining, resting.remaining, capacity);
    if (units > 0) settle(state, book, buy, sell, units, resting.priceCents);
  }
  return { ok: true, orderId: order.id };
}

export function fillMarketOrder(state: GameState, countryId: number, orderId: string, amount: number): CommandResult {
  const book = state.market;
  const maker = book?.orders[orderId];
  if (!book || maker?.id !== orderId) return { ok: false, reason: 'This offer is no longer available.' };
  if (maker.countryId === countryId) return { ok: false, reason: 'You cannot trade with your own country.' };
  if (!validAmount(amount) || amount > maker.remaining) return { ok: false, reason: 'The available quantity has changed.' };
  const makerCountry = state.countries[maker.countryId];
  const takerCountry = state.countries[countryId];
  if (!makerCountry || !takerCountry) return { ok: false, reason: 'A trading country is unavailable.' };
  const taker: MarketOrder = { ...maker, id: '', countryId, remaining: amount, side: maker.side === 'buy' ? 'sell' : 'buy' };
  const [key, held] = escrow(taker, amount);
  if (takerCountry.stockpile[key] + 1e-9 < held) return { ok: false, reason: `Insufficient available ${key}.` };
  const [buy, sell] = maker.side === 'buy' ? [maker, taker] : [taker, maker];
  if (amount > storageLimit(state.countries[buy.countryId], state.countries[sell.countryId], maker.resource, maker.priceCents)) {
    return { ok: false, reason: 'A trading country has insufficient storage. Try a smaller amount.' };
  }
  reserve(takerCountry, taker);
  settle(state, book, buy, sell, amount, maker.priceCents);
  return { ok: true };
}

export function cancelMarketOrder(state: GameState, countryId: number, orderId: string): CommandResult {
  const book = state.market;
  const order = book?.orders[orderId];
  const country = state.countries[countryId];
  if (!book || !order || !country || order.countryId !== countryId) return { ok: false, reason: 'Offer is no longer open or belongs to another country.' };
  const [, held] = escrow(order, order.remaining);
  release(country, order, order.remaining, held);
  delete book.orders[orderId];
  return { ok: true };
}

export function cancelCountryMarketOrders(state: GameState, countryId: number): void {
  for (const order of Object.values(state.market?.orders ?? {})) {
    if (order.countryId === countryId) cancelMarketOrder(state, countryId, order.id);
  }
}
