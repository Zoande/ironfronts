import { describe, expect, it } from 'vitest';
import { applyCommand, type CommandResult, type GameCommand } from '../../src/game/commands';
import { MAX_TRADE_AMOUNT, MAX_TRADE_PROPOSALS_PER_PAIR } from '../../src/game/trade';
import { GAME_STATE_VERSION, emptyStockpile, setRelation, type GameState } from '../../src/game/game-state';
import { deserializeGameState } from '../../src/game/state-schema';
import { MARKET_MAX_AMOUNT, MARKET_RESOURCES, marketTotals } from '../../src/game/economy/market-rules';
import { clampStockpile } from '../../src/game/economy/stockpile-cap';
import { stepAiMarket } from '../../src/game/ai/policies/market';
import type { SimContext } from '../../src/game/sim-context';

function state(): GameState {
  const country = (id: number, controller: 'player' | 'ai' = 'player') => ({
    id, name: `Country ${id}`, color: '#fff', controller,
    stockpile: { ...emptyStockpile(), funds: 10_000, metal: 500, oil: 500 }, income: emptyStockpile(), industryCapacity: 1,
  });
  return {
    version: GAME_STATE_VERSION, seed: 1, scenarioId: 'OP-1939-01', mode: 'campaign',
    fogOfWar: false, economyEnabled: false,
    clock: { gameTimeHours: 0, startDate: 'x' }, simulationTick: 0,
    countries: { 1: country(1), 2: country(2), 3: country(3, 'ai'), 4: country(4) },
    provinceOwners: { 10: 1, 20: 2, 30: 3 },
    provinceBuildings: {}, productionQueues: {}, constructionQueues: {}, rallyPoints: {},
    armies: {}, battles: {}, battleFronts: {}, relations: {},
    diplomacyMessages: {}, diplomacyProposals: {}, resourceTradeProposals: {}, nextDiplomacyId: 1,
    nextArmyId: 1, nextBattleId: 1, nextOrderId: 1, nextEventId: 1,
  };
}

function commandState(): { state: GameState; command: (command: GameCommand) => CommandResult } {
  const gameState = state();
  const context = { state: gameState } as unknown as SimContext;
  return { state: gameState, command: (command) => applyCommand(context, command) };
}

describe('market order book', () => {
  it('settles a partial player trade with 10% seller tax and refunds only unfilled escrow', () => {
    const c = commandState();
    const sale = c.command({ type: 'marketPlaceOrder', countryId: 1, side: 'sell', resource: 'oil', amount: 100, priceCents: 500 });
    expect(sale.ok).toBe(true);
    expect(c.state.countries[1].stockpile.oil).toBe(400);
    const orderId = sale.orderId!;
    expect(c.command({ type: 'marketFillOrder', countryId: 1, orderId, amount: 20 }).ok).toBe(false);
    expect(c.command({ type: 'marketFillOrder', countryId: 2, orderId, amount: 40 }).ok).toBe(true);
    expect(c.state.market!.orders[orderId].remaining).toBe(60);
    expect(c.state.countries[1].stockpile.funds).toBe(10_180);
    expect(c.state.countries[2].stockpile).toMatchObject({ oil: 540, funds: 9_800 });
    expect(c.state.market!.history[1]).toEqual(c.state.market!.history[2]);
    expect(c.command({ type: 'marketCancelOrder', countryId: 2, orderId }).ok).toBe(false);
    expect(c.command({ type: 'marketCancelOrder', countryId: 1, orderId }).ok).toBe(true);
    expect(c.state.countries[1].stockpile.oil).toBe(460);
    expect(c.command({ type: 'marketFillOrder', countryId: 2, orderId, amount: 1 }).ok).toBe(false);
  });

  it('crosses resting asks in price and time priority and refunds the limit price difference', () => {
    const c = commandState();
    const ask = (countryId: number, priceCents: number) =>
      c.command({ type: 'marketPlaceOrder', countryId, side: 'sell', resource: 'metal', amount: 50, priceCents });
    const expensive = ask(1, 900).orderId!;
    const cheap = ask(3, 600).orderId!;
    const later = ask(1, 600).orderId!;
    const bid = c.command({ type: 'marketPlaceOrder', countryId: 2, side: 'buy', resource: 'metal', amount: 125, priceCents: 800 });
    expect(bid.ok).toBe(true);
    const book = c.state.market!;
    expect(book.orders[cheap]).toBeUndefined();
    expect(book.orders[later]).toBeUndefined();
    expect(book.orders[expensive].remaining).toBe(50);
    expect(book.orders[bid.orderId!].remaining).toBe(25);
    expect(book.history[2].map(({ sellerId, priceCents }) => [sellerId, priceCents])).toEqual([[1, 600], [3, 600]]);
    expect(c.state.countries[2].stockpile).toMatchObject({ metal: 600, funds: 9_200 });
    expect(c.state.countries[2].marketReserved?.funds).toBe(200);
  });

  it('protects market escrow across save reloads, storage clamps, and rejected fills', () => {
    const c = commandState();
    const submit = (amount: number, priceCents = 500) =>
      c.command({ type: 'marketPlaceOrder', countryId: 1, side: 'buy', resource: 'oil', amount, priceCents });
    for (const invalid of [0, -5, 1.5, Number.NaN, Infinity, MARKET_MAX_AMOUNT + 1, 5000]) expect(submit(invalid).ok).toBe(false);
    expect(submit(100, 8.5).ok).toBe(false);
    const bid = submit(100);
    expect(bid.ok).toBe(true);
    const restored = deserializeGameState(JSON.stringify(c.state));
    const player = restored.countries[1];
    expect(player.marketReserved?.funds).toBe(500);
    player.stockpileCap = { ...player.stockpile, funds: 10_000, oil: 510 };
    player.stockpile.funds = 10_000;
    clampStockpile(player);
    expect(player.stockpile.funds).toBe(9_500);
    const run = (command: GameCommand) => applyCommand({ state: restored } as SimContext, command);
    expect(run({ type: 'marketFillOrder', countryId: 2, orderId: bid.orderId!, amount: 11 }).ok).toBe(false);
    expect(restored.countries[2].stockpile.oil).toBe(500);
    expect(run({ type: 'marketCancelOrder', countryId: 1, orderId: bid.orderId! }).ok).toBe(true);
    expect(player.stockpile.funds).toBe(10_000);
  });

  it('lets neutral AI economies post both sides and fill a player offer on their own cadence', () => {
    const c = commandState();
    const state = { ...c.state, economyEnabled: true };
    const trader = state.countries[3];
    trader.controller = 'neutral';
    trader.stockpile.stone = 1400;
    trader.income.funds = 100;
    trader.income.stone = 40;
    state.countries[1].stockpile.food = 200;
    expect(c.command({ type: 'marketPlaceOrder', countryId: 1, side: 'sell', resource: 'food', amount: 20, priceCents: 50 }).ok).toBe(true);
    state.market = c.state.market;
    stepAiMarket(state, 1_000);
    expect(state.market!.history[3]).toBeUndefined();
    stepAiMarket(state, 32_000);
    expect(state.market!.history[3][0]).toMatchObject({ buyerId: 3, sellerId: 1, resource: 'food', amount: 20 });
    const offers = Object.values(state.market!.orders).filter((order) => order.countryId === 3);
    expect(offers.map((order) => order.side)).toEqual(expect.arrayContaining(['buy', 'sell']));
    const nextSequence = state.market!.nextSequence;
    stepAiMarket(state, 90_000);
    expect(state.market!.nextSequence).toBe(nextSequence);
    expect(trader.controller).toBe('neutral');
  });

  it('lets a well-stocked AI place funded buy and sell offers without a shortage or surplus', () => {
    const game = { ...state(), economyEnabled: true };
    const trader = game.countries[3];
    trader.income.funds = 100;
    for (const resource of MARKET_RESOURCES) {
      trader.income[resource] = 100;
      trader.stockpile[resource] = 300;
    }
    stepAiMarket(game, 1_000);
    stepAiMarket(game, 32_000);

    const orders = Object.values(game.market!.orders);
    expect(orders).toHaveLength(2);
    const buy = orders.find((order) => order.side === 'buy')!;
    const sell = orders.find((order) => order.side === 'sell')!;
    expect(buy.countryId).toBe(3);
    expect(sell.countryId).toBe(3);
    expect(buy.resource).not.toBe(sell.resource);
    const escrow = marketTotals(buy.remaining, buy.priceCents).gross;
    expect(trader.marketReserved?.funds).toBe(escrow);
    expect(trader.stockpile.funds).toBe(10_000 - escrow);
    expect(trader.marketReserved?.[sell.resource]).toBe(sell.remaining);
    expect(trader.stockpile[sell.resource]).toBe(300 - sell.remaining);
    expect(trader.stockpile[sell.resource]).toBeGreaterThanOrEqual(250);
    expect(game.market!.history[3]).toBeUndefined();
  });
});

describe('ally-to-ally resource trade proposals', () => {
  it('requires an alliance to propose', () => {
    const c = commandState();
    expect(c.command({
      type: 'proposeResourceTrade', countryId: 1, targetCountryId: 2,
      offer: { resource: 'metal', amount: 100 }, request: { resource: 'oil', amount: 100 },
    }).ok).toBe(false);
    expect(c.command({ type: 'declareWar', countryId: 1, targetCountryId: 2 }).ok).toBe(true);
    expect(c.command({
      type: 'proposeResourceTrade', countryId: 1, targetCountryId: 2,
      offer: { resource: 'metal', amount: 100 }, request: { resource: 'oil', amount: 100 },
    }).ok).toBe(false);
  });

  it('rejects self-targets, unknown or non-player targets, no-op offers, and out-of-range amounts', () => {
    const c = commandState();
    setRelation(c.state, 1, 2, 'allied');
    setRelation(c.state, 1, 3, 'allied');
    const legs = { offer: { resource: 'metal' as const, amount: 100 }, request: { resource: 'oil' as const, amount: 100 } };
    expect(c.command({ type: 'proposeResourceTrade', countryId: 1, targetCountryId: 1, ...legs }).ok).toBe(false);
    expect(c.command({ type: 'proposeResourceTrade', countryId: 1, targetCountryId: 3, ...legs }).ok).toBe(false); // AI, not a player
    expect(c.command({ type: 'proposeResourceTrade', countryId: 1, targetCountryId: 99, ...legs }).ok).toBe(false);
    expect(c.command({
      type: 'proposeResourceTrade', countryId: 1, targetCountryId: 2,
      offer: { resource: 'metal', amount: 0 }, request: { resource: 'oil', amount: 0 },
    }).ok).toBe(false);
    expect(c.command({
      type: 'proposeResourceTrade', countryId: 1, targetCountryId: 2,
      offer: { resource: 'metal', amount: MAX_TRADE_AMOUNT + 1 }, request: { resource: 'oil', amount: 0 },
    }).ok).toBe(false);
    expect(c.command({
      type: 'proposeResourceTrade', countryId: 1, targetCountryId: 2,
      offer: { resource: 'metal', amount: -1 }, request: { resource: 'oil', amount: 0 },
    }).ok).toBe(false);
    expect(Object.values(c.state.resourceTradeProposals ?? {})).toHaveLength(0);
  });

  it('atomically transfers both legs with an ally that has lost its territory and rejects a second response', () => {
    const c = commandState();
    setRelation(c.state, 1, 2, 'allied');
    c.state.provinceOwners[20] = 1;
    expect(c.command({
      type: 'proposeResourceTrade', countryId: 1, targetCountryId: 2,
      offer: { resource: 'metal', amount: 150 }, request: { resource: 'oil', amount: 80 },
    }).ok).toBe(true);
    const proposal = Object.values(c.state.resourceTradeProposals ?? {})[0];

    expect(c.command({ type: 'respondResourceTrade', countryId: 1, proposalId: proposal.id, accept: true }).ok).toBe(false); // not the recipient

    c.state.simulationTick = 5;
    expect(c.command({ type: 'respondResourceTrade', countryId: 2, proposalId: proposal.id, accept: true }).ok).toBe(true);
    expect(c.state.countries[1].stockpile).toMatchObject({ metal: 350, oil: 580 });
    expect(c.state.countries[2].stockpile).toMatchObject({ metal: 650, oil: 420 });
    expect(proposal).toMatchObject({ status: 'accepted', resolvedAtTick: 5 });

    expect(c.command({ type: 'respondResourceTrade', countryId: 2, proposalId: proposal.id, accept: true }).ok).toBe(false);
  });

  it('declines without mutating any stockpile', () => {
    const c = commandState();
    setRelation(c.state, 1, 2, 'allied');
    expect(c.command({
      type: 'proposeResourceTrade', countryId: 1, targetCountryId: 2,
      offer: { resource: 'metal', amount: 150 }, request: { resource: 'oil', amount: 80 },
    }).ok).toBe(true);
    const proposal = Object.values(c.state.resourceTradeProposals ?? {})[0];
    const before1 = { ...c.state.countries[1].stockpile };
    const before2 = { ...c.state.countries[2].stockpile };
    expect(c.command({ type: 'respondResourceTrade', countryId: 2, proposalId: proposal.id, accept: false }).ok).toBe(true);
    expect(proposal.status).toBe('declined');
    expect(c.state.countries[1].stockpile).toEqual(before1);
    expect(c.state.countries[2].stockpile).toEqual(before2);
  });

  it('withdraws a pending trade offer the moment the alliance it depends on ends', () => {
    const c = commandState();
    setRelation(c.state, 1, 2, 'allied');
    expect(c.command({
      type: 'proposeResourceTrade', countryId: 1, targetCountryId: 2,
      offer: { resource: 'metal', amount: 150 }, request: { resource: 'oil', amount: 80 },
    }).ok).toBe(true);
    const proposal = Object.values(c.state.resourceTradeProposals ?? {})[0];
    expect(c.command({ type: 'endAlliance', countryId: 1, targetCountryId: 2 }).ok).toBe(true);
    expect(proposal.status).toBe('withdrawn');
    expect(c.command({ type: 'respondResourceTrade', countryId: 2, proposalId: proposal.id, accept: true }).ok).toBe(false);
  });

  it('rejects acceptance — without mutating stockpiles or resolving the proposal — once a side can no longer afford it', () => {
    const c = commandState();
    setRelation(c.state, 1, 2, 'allied');
    expect(c.command({
      type: 'proposeResourceTrade', countryId: 1, targetCountryId: 2,
      offer: { resource: 'metal', amount: 400 }, request: { resource: 'oil', amount: 80 },
    }).ok).toBe(true);
    const proposal = Object.values(c.state.resourceTradeProposals ?? {})[0];
    // Country 1 spends its metal on something else before country 2 answers.
    c.state.countries[1].stockpile.metal = 10;
    const before1 = { ...c.state.countries[1].stockpile };
    const before2 = { ...c.state.countries[2].stockpile };

    const result = c.command({ type: 'respondResourceTrade', countryId: 2, proposalId: proposal.id, accept: true });
    expect(result.ok).toBe(false);
    expect(c.state.countries[1].stockpile).toEqual(before1);
    expect(c.state.countries[2].stockpile).toEqual(before2);
    expect(proposal.status).toBe('pending');
  });

  it('bounds trade proposal history while retaining transitions', () => {
    const c = commandState();
    setRelation(c.state, 1, 2, 'allied');
    for (let index = 0; index < MAX_TRADE_PROPOSALS_PER_PAIR + 2; index += 1) {
      c.state.simulationTick = index * 2;
      expect(c.command({
        type: 'proposeResourceTrade', countryId: 1, targetCountryId: 2,
        offer: { resource: 'metal', amount: 1 }, request: { resource: 'oil', amount: 0 },
      }).ok).toBe(true);
      const pending = Object.values(c.state.resourceTradeProposals ?? {})
        .find((proposal) => proposal.status === 'pending')!;
      expect(c.command({ type: 'respondResourceTrade', countryId: 2, proposalId: pending.id, accept: false }).ok).toBe(true);
    }
    expect(Object.values(c.state.resourceTradeProposals ?? {})).toHaveLength(MAX_TRADE_PROPOSALS_PER_PAIR);
  });
});
