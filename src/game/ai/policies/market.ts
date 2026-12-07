import type { CountryState, GameState } from '../../game-state';
import { cancelMarketOrder, marketFillableAmount, marketState, placeMarketOrder, type MarketState } from '../../economy/market';
import { stockpileRoom } from '../../economy/stockpile-cap';
import {
  marketTotals, marketWholeUnits, MARKET_REFERENCE_CENTS, MARKET_RESOURCES, type MarketResource, type MarketSide,
} from '../../economy/market-rules';

const AI_MARKET_MIN_MS = 120_000;
const AI_MARKET_JITTER_MS = 90_000;
const AI_MARKET_START_SPREAD_MS = 30_000;
const MAX_AI_LOT = 15_000;
const MAX_STANDING_LOT = 1_500;
const MIN_AI_LOT = 10;

function fraction(countryId: number, salt: number): number {
  return (Math.imul(countryId + salt, 0x9e3779b1) >>> 0) / 0x100000000;
}

interface OfferPlan { resource: MarketResource; side: MarketSide; amount: number; priceCents: number; priority: number }

function guidePrice(book: MarketState, resource: MarketResource): number {
  const reference = MARKET_REFERENCE_CENTS[resource];
  const last = Math.max(reference * .65, Math.min(reference * 1.5, book.prices[resource] ?? reference));
  return reference * .55 + last * .45;
}

function planOffer(country: CountryState, book: MarketState, resource: MarketResource, index: number): OfferPlan | null {
  const stock = country.stockpile[resource];
  const upkeep = country.upkeep?.[resource] ?? 0;
  const baseline = Math.max(220, Math.min(7_500, country.income.funds * 5));
  const domestic = country.income[resource];
  const dependence = domestic <= upkeep;
  const preference = fraction(country.id, index * 149);
  const capacity = country.stockpileCap?.[resource];
  // Give importers deeper reserves and let producers specialize. Different
  // comfort levels keep both sides of the book active even in a mature economy.
  const reserveShare = dependence ? .53 + preference * .13 : .12 + preference * .34;
  const target = Math.min((capacity ?? Infinity) * .8,
    Math.max(upkeep * 24, baseline * (dependence ? 1.5 : .6), (capacity ?? 0) * reserveShare));
  const side = stock < target ? 'buy' : 'sell';
  const gap = Math.abs(stock - target);
  if (gap < Math.max(25, target * .18)) return null;

  const guide = guidePrice(book, resource);
  const urgency = Math.min(1, gap / Math.max(150, target));
  const variation = (preference - .5) * .14;
  const urgentImport = side === 'buy' && stock < target * .25;
  const bid = .68 + urgency * .26 + (urgentImport ? .17 : 0);
  const ask = 1.15 - urgency * .20;
  const priceCents = Math.max(1, Math.round(guide * ((side === 'buy' ? bid : ask) + variation)));
  const amount = marketWholeUnits(Math.min(MAX_AI_LOT, gap * .5, side === 'buy'
    ? stockpileRoom(country, resource) : stockpileRoom(country, 'funds') / marketTotals(1, priceCents).proceeds));
  return amount >= MIN_AI_LOT ? { resource, side, amount, priceCents, priority: urgency * (.8 + fraction(country.id, index * 43) * .4) } : null;
}

/** Rest a small order at a safe price even when this country has no urgent trade. */
function standingOffer(
  state: GameState, country: CountryState, book: MarketState, side: MarketSide,
  listedResources: ReadonlySet<MarketResource>, buyBudget: number,
): OfferPlan | undefined {
  const depth = new Map<MarketResource, { count: number; opposite: number }>();
  for (const resource of MARKET_RESOURCES) depth.set(resource, { count: 0, opposite: side === 'buy' ? Infinity : 0 });
  for (const order of Object.values(book.orders)) {
    const maker = state.countries[order.countryId];
    if (!maker || marketFillableAmount(maker, order) === 0) continue;
    const quotes = depth.get(order.resource)!;
    if (order.side === side) quotes.count++;
    else quotes.opposite = side === 'buy' ? Math.min(quotes.opposite, order.priceCents) : Math.max(quotes.opposite, order.priceCents);
  }

  const offers: OfferPlan[] = [];
  for (const resource of MARKET_RESOURCES) {
    if (listedResources.has(resource)) continue;
    const { count, opposite } = depth.get(resource)!;
    const guide = guidePrice(book, resource);
    const priceCents = side === 'buy' ? Math.min(Math.round(guide * .84), opposite - 1)
      : Math.max(Math.round(guide * 1.08), opposite + 1);
    // Keep quotes in a practical range even if a player puts up a very cheap
    // ask or a very expensive bid that would otherwise move our resting price.
    if (priceCents < guide * .55 || priceCents > guide * 1.5) continue;
    const unit = marketTotals(1, priceCents);
    const stock = country.stockpile[resource];
    const reserve = Math.max(25, (country.upkeep?.[resource] ?? 0) * 24, Math.min(250, country.income[resource] * 3));
    const amount = marketWholeUnits(Math.min(MAX_STANDING_LOT, side === 'buy'
      ? Math.min(stockpileRoom(country, resource) * .2, (buyBudget * .3) / unit.gross)
      : Math.min(stock * .08, (stock - reserve) * .25, stockpileRoom(country, 'funds') / unit.proceeds)));
    if (amount < MIN_AI_LOT) continue;
    // Supply the thinnest books first. At equal depth prefer a useful lot.
    offers.push({ resource, side, amount, priceCents, priority: -count + amount / (MAX_STANDING_LOT + 1) });
  }
  return offers.sort((a, b) => b.priority - a.priority)[0];
}

/** Neutral economies participate without waking their military AI. */
export function stepAiMarket(state: GameState, nowMs: number, staggerOverdue = false): void {
  if (!state.economyEnabled) return;
  const book = marketState(state);
  const active = new Set(Object.values(state.provinceOwners));
  for (const army of Object.values(state.armies)) active.add(army.ownerCountryId);
  const ordersByCountry = new Map<number, string[]>();
  for (const order of Object.values(book.orders)) {
    const orders = ordersByCountry.get(order.countryId) ?? [];
    orders.push(order.id);
    ordersByCountry.set(order.countryId, orders);
  }

  for (const country of Object.values(state.countries)) {
    if (country.controller === 'player' || !active.has(country.id)) continue;
    if (book.nextAiAtMs[country.id] === undefined || (staggerOverdue && book.nextAiAtMs[country.id] <= nowMs)) {
      book.nextAiAtMs[country.id] = nowMs + Math.round(fraction(country.id, 0) * AI_MARKET_START_SPREAD_MS);
    }
    if (book.nextAiAtMs[country.id] > nowMs) continue;
    book.nextAiAtMs[country.id] = nowMs + AI_MARKET_MIN_MS + Math.round(fraction(country.id, 313) * AI_MARKET_JITTER_MS);

    for (const id of ordersByCountry.get(country.id) ?? []) cancelMarketOrder(state, country.id, id);
    const plans = MARKET_RESOURCES.map((resource, index) => planOffer(country, book, resource, index))
      .filter((plan) => plan !== null).sort((a, b) => b.priority - a.priority);
    // Keep cash for construction, recruitment and upkeep. Budget from the
    // starting wallet so multiple bids cannot each commit the same fraction.
    let buyBudget = Math.max(0, Math.min(country.stockpile.funds * .18,
      country.stockpile.funds - (country.upkeep?.funds ?? 0) * 12));
    const listedResources = new Set<MarketResource>();
    let posted = 0;
    const post = (plan: OfferPlan | undefined): boolean => {
      if (!plan || listedResources.has(plan.resource)) return false;
      const { side, resource, priceCents } = plan;
      const amount = side === 'sell' ? plan.amount
        : Math.min(plan.amount, marketWholeUnits(buyBudget / marketTotals(1, priceCents).gross));
      if (amount < MIN_AI_LOT) return false;
      const result = placeMarketOrder(state, country.id, side, resource, amount, priceCents);
      if (!result.ok) return false;
      posted++;
      if (side === 'buy') buyBudget -= marketTotals(amount, priceCents).gross;
      const order = result.orderId ? book.orders[result.orderId] : undefined;
      if (!order) return false;
      listedResources.add(resource);
      return marketFillableAmount(country, order) >= MIN_AI_LOT;
    };

    const firstBuy = plans.find((plan) => plan.side === 'buy');
    const firstSell = plans.find((plan) => plan.side === 'sell');
    // First meet real demand. A fully filled order can still leave the book
    // empty for players, so follow it with a smaller resting order.
    if (!post(firstBuy)) post(standingOffer(state, country, book, 'buy', listedResources, buyBudget));
    if (!post(firstSell)) post(standingOffer(state, country, book, 'sell', listedResources, buyBudget));
    for (const plan of plans) {
      if (posted >= 4) break;
      if (plan !== firstBuy && plan !== firstSell) post(plan);
    }
  }
}
