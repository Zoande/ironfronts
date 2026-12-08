import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/game/commands';
import { emptyStockpile } from '../../src/game/game-state';
import { recomputeIncome } from '../../src/game/economy';
import { refreshStockpileCaps } from '../../src/game/economy/stockpile-cap';
import { assessDiplomacy, assessTreaty, assessTreatyPackage } from '../../src/game/diplomacy/assessment';
import { breakCeasefire } from '../../src/game/diplomacy/war';
import { maintainTreaties, MAX_PENDING_TREATIES_PER_PAIR, MAX_PENDING_TREATIES_PER_SENDER, MAX_RECENT_TREATY_HISTORY, TREATY_OFFER_LIFETIME_MS } from '../../src/game/diplomacy/treaty-effects';
import { deserializeGameState } from '../../src/game/state-schema';
import { packageAcceptance, type TreatyArticles } from '../../src/game/treaty-rules';
import { stepAiTreaties } from '../../src/game/ai/policies/treaties';
import { fixture } from '../helpers/simulation';

const START = 1_700_000_000_000;
function campaign() {
  const sim = fixture();
  sim.state.provinceOwners = { 10: 1, 11: 2, 12: 1, 13: 2 };
  sim.state.countries[1].stockpile.funds = 100_000;
  return { ...sim, wallTimeMs: START, world: { ...sim.world,
    countries: sim.world.countries.map(country => ({ ...country, capitalProvinceId: country.id === 2 ? 11 : 10 })),
    provinceOwner: (id: number): number => id === 10 || id === 12 ? 1 : 2 } };
}
function offer(ctx: ReturnType<typeof campaign>, articles: TreatyArticles) {
  return applyCommand(ctx, { type: 'proposeTreaty', countryId: 1, targetCountryId: 2, durationDays: 1, articles });
}
function gift(ctx: ReturnType<typeof campaign>, amount = 1) {
  return offer(ctx, { from: [{ kind: 'transfer', resource: 'funds', amount }], to: [] });
}
function accept(ctx: ReturnType<typeof campaign>, treatyId: string) {
  return applyCommand(ctx, { type: 'respondTreaty', countryId: 2, treatyId, action: 'accept' });
}

describe('bounded and settled diplomacy', () => {
  it('rejects duplicate and excessive negotiations before allocating another ID', () => {
    const ctx = campaign();
    expect(gift(ctx).ok).toBe(true);
    const sequence = ctx.state.nextDiplomacyId;
    expect(gift(ctx)).toMatchObject({ ok: false, reason: expect.stringContaining('identical') });
    expect(ctx.state.nextDiplomacyId).toBe(sequence);
    for (let amount = 2; amount <= MAX_PENDING_TREATIES_PER_PAIR; amount++) expect(gift(ctx, amount).ok).toBe(true);
    const before = JSON.stringify(ctx.state);
    expect(gift(ctx, 99)).toMatchObject({ ok: false, reason: expect.stringContaining('Too many') });
    expect(JSON.stringify(ctx.state)).toBe(before);
  });

  it('bounds withdrawn history across restore and expires unpaid offers on the live clock', () => {
    const ctx = campaign();
    for (let index = 0; index < MAX_RECENT_TREATY_HISTORY + 40; index++) {
      ctx.wallTimeMs++;
      const result = gift(ctx);
      expect(result.ok).toBe(true);
      expect(applyCommand(ctx, { type: 'respondTreaty', countryId: 1, treatyId: result.orderId!, action: 'withdraw' }).ok).toBe(true);
    }
    expect(Object.keys(ctx.state.treaties!)).toHaveLength(MAX_RECENT_TREATY_HISTORY);
    expect(Object.keys(deserializeGameState(JSON.stringify(ctx.state)).treaties!)).toHaveLength(MAX_RECENT_TREATY_HISTORY);
    expect(ctx.state.countries[1].stockpile.funds).toBe(100_000);
    const pending = gift(ctx).orderId!;
    ctx.wallTimeMs += TREATY_OFFER_LIFETIME_MS;
    expect(accept(ctx, pending).ok).toBe(false);
    expect(ctx.state.treaties![pending].status).toBe('expired');
    expect(ctx.state.countries[1].stockpile.funds).toBe(100_000);
  });

  it('bounds total offers from one sender across different recipients', () => {
    const ctx = campaign();
    for (let target = 2; target <= 8; target++) {
      ctx.state.countries[target] = { ...structuredClone(ctx.state.countries[2]), id: target };
      ctx.state.provinceOwners[100 + target] = target;
    }
    for (let index = 0; index < MAX_PENDING_TREATIES_PER_SENDER; index++) {
      expect(applyCommand(ctx, { type: 'proposeTreaty', countryId: 1,
        targetCountryId: 2 + Math.floor(index / MAX_PENDING_TREATIES_PER_PAIR), durationDays: 1,
        articles: { from: [{ kind: 'transfer', resource: 'funds', amount: index + 1 }], to: [] } }).ok).toBe(true);
    }
    const before = JSON.stringify(ctx.state);
    expect(applyCommand(ctx, { type: 'proposeTreaty', countryId: 1, targetCountryId: 8, durationDays: 1,
      articles: { from: [{ kind: 'transfer', resource: 'funds', amount: 99 }], to: [] } }).ok).toBe(false);
    expect(JSON.stringify(ctx.state)).toBe(before);
  });

  it('compacts an oversized legacy pending map without reusing discarded treaty IDs', () => {
    const ctx = campaign();
    ctx.state.treaties = Object.fromEntries(Array.from({ length: 1_000 }, (_, i) => [`treaty-${i + 1}`, {
      id: `treaty-${i + 1}`, fromCountryId: 1, toCountryId: 2, durationDays: 1, status: 'pending' as const,
      articles: { from: [{ kind: 'transfer' as const, resource: 'funds' as const, amount: 1 }], to: [] },
      createdAtTick: 0, createdAtEpochMs: START,
    }]));
    const restored = deserializeGameState(JSON.stringify(ctx.state));
    expect(Object.values(restored.treaties!).filter(treaty => treaty.status === 'pending')).toHaveLength(MAX_PENDING_TREATIES_PER_PAIR);
    expect(Object.keys(restored.treaties!)).toHaveLength(MAX_PENDING_TREATIES_PER_PAIR + MAX_RECENT_TREATY_HISTORY);
    expect(restored.nextDiplomacyId).toBeGreaterThan(1_000);
  });

  it.each([undefined, 1, 100])('restores a small treaty map without reusing IDs when its allocator is %s', sequence => {
    const ctx = campaign();
    expect(gift(ctx, 1).orderId).toBe('treaty-1');
    expect(gift(ctx, 2).orderId).toBe('treaty-2');
    // The allocator is shared with messages and must keep a previously higher
    // sequence even when records beyond the retained history were discarded.
    ctx.state.diplomacyMessages = { 'message-50': { id: 'message-50', fromCountryId: 1,
      toCountryId: 2, body: 'Existing message', sentAtTick: 0 } };
    ctx.state.nextDiplomacyId = sequence;
    ctx.state = deserializeGameState(JSON.stringify(ctx.state));
    const retained = structuredClone(ctx.state.treaties);
    const next = sequence === 100 ? 100 : 51;
    expect(ctx.state.nextDiplomacyId).toBe(next);
    expect(gift(ctx, 3).orderId).toBe(`treaty-${next}`);
    expect(ctx.state.treaties!['treaty-1']).toEqual(retained!['treaty-1']);
    expect(ctx.state.treaties!['treaty-2']).toEqual(retained!['treaty-2']);
    expect(Object.keys(ctx.state.treaties!)).toHaveLength(3);
    expect(ctx.state.nextDiplomacyId).toBe(next + 1);
  });

  it('settles transfers once and keeps a betrayal penalty despite gifts and history spam', () => {
    const ctx = campaign();
    const payment = gift(ctx, 500).orderId!;
    expect(accept(ctx, payment).ok).toBe(true);
    expect(ctx.state.treaties![payment].status).toBe('completed');
    expect(deserializeGameState(JSON.stringify(ctx.state)).treaties![payment].status).toBe('completed');
    expect(accept(ctx, payment).ok).toBe(false);
    expect(applyCommand(ctx, { type: 'declareWar', countryId: 1, targetCountryId: 2 }).ok).toBe(true);
    const ceasefire = applyCommand(ctx, { type: 'proposeTreaty', countryId: 1, targetCountryId: 2, durationDays: 1, kind: 'ceasefire' }).orderId!;
    expect(accept(ctx, ceasefire).ok).toBe(true);
    breakCeasefire(ctx.state, 1, 2, ++ctx.wallTimeMs);
    const assessment = () => assessTreaty(ctx.state, assessDiplomacy(ctx.state, ctx.world), 1, 2, 'ceasefire').base;
    const afterBreach = assessment();
    const legacyExchange = ctx.state.treaties![payment];
    ctx.state.treaties = { ...ctx.state.treaties, [payment]: { ...legacyExchange, status: 'active' } };
    expect(assessment()).toBe(afterBreach);
    maintainTreaties(ctx.state, ctx.wallTimeMs);
    expect(ctx.state.treaties[payment].status).toBe('completed');
    for (let i = 0; i < MAX_RECENT_TREATY_HISTORY + 10; i++) {
      ctx.wallTimeMs++;
      const result = gift(ctx);
      expect(applyCommand(ctx, { type: 'respondTreaty', countryId: 1, treatyId: result.orderId!, action: 'withdraw' }).ok).toBe(true);
    }
    expect(ctx.state.treaties[ceasefire].status).toBe('breached');
    expect(Object.keys(ctx.state.treaties).length).toBeLessThanOrEqual(MAX_RECENT_TREATY_HISTORY + 1);
    expect(assessment()).toBe(afterBreach);
  });
});

describe('territorial economic integrity', () => {
  it('uses the same strategic valuation in the preview and actual AI refusal', () => {
    const ctx = campaign();
    ctx.state.countries[2].controller = 'ai';
    ctx.world = { ...ctx.world, provinces: ctx.world.provinces.map(province => ({ ...province,
      population: province.id === 11 ? 10_000_000 : 1_000, urban: province.id === 11 })) };
    ctx.state.provinceBuildings[11] = { barracks: 8, tankPlant: 8, ordnance: 8, missileSite: 8, industry: 5, fort: 5 };
    const terms = { durationDays: 1, articles: { from: [{ kind: 'provinceTransfer', provinceId: 12 }],
      to: [{ kind: 'provinceTransfer', provinceId: 11 }] } satisfies TreatyArticles };
    const quote = assessTreatyPackage(ctx.state, assessDiplomacy(ctx.state, ctx.world), 1, 2);
    expect(packageAcceptance(quote, terms)).toBeLessThan(65);
    const proposal = offer(ctx, terms.articles).orderId!;
    ctx.state.treatyAiSchedule = { 2: { checkAt: 0, offerAt: START + 1_000_000 } };
    stepAiTreaties(ctx, START);
    expect(ctx.state.treaties![proposal].status).toBe('rejected');
    expect(ctx.state.provinceOwners[11]).toBe(2);
    expect(ctx.state.provinceOwners[12]).toBe(1);
  });

  it('prices noncapital improvements and still permits balanced provincial exchanges', () => {
    const ctx = campaign();
    ctx.world = { ...ctx.world, provinceOwner: () => 0,
      provinces: ctx.world.provinces.map(province => ({ ...province, population: 1_000, urban: false })) };
    const terms = { durationDays: 1, articles: { from: [{ kind: 'provinceTransfer', provinceId: 12 }],
      to: [{ kind: 'provinceTransfer', provinceId: 13 }] } satisfies TreatyArticles };
    const quote = () => assessTreatyPackage(ctx.state, assessDiplomacy(ctx.state, ctx.world), 1, 2);
    expect(packageAcceptance(quote(), terms)).toBeGreaterThanOrEqual(65);
    ctx.state.provinceBuildings[13] = { barracks: 8, tankPlant: 8, ordnance: 8, missileSite: 0, industry: 5 };
    expect(packageAcceptance(quote(), terms)).toBeLessThan(65);
    ctx.state.countries[2].income.funds = 1_000_000_000;
    expect(packageAcceptance(quote(), terms)).toBeLessThan(65);
    expect(Object.values(quote().provinceValues!).every(value => value % 5_000 === 0)).toBe(true);
  });

  it('publishes only coarse automated-government quotes under fog, never a human opponent’s private land values', () => {
    const ctx = campaign();
    Object.assign(ctx.state, { fogOfWar: true });
    const quote = () => assessTreatyPackage(ctx.state, assessDiplomacy(ctx.state, ctx.world), 1, 2);
    expect(quote().provinceValues).toBeUndefined();
    ctx.state.countries[2].controller = 'ai';
    expect(Object.values(quote().provinceValues!).every(value => value % 5_000 === 0)).toBe(true);
    const incoming = quote().provinceValues![12];
    ctx.state.provinceBuildings[12] = { barracks: 8, tankPlant: 8, ordnance: 8, missileSite: 8, industry: 5 };
    expect(quote().provinceValues![12]).toBe(incoming);
  });

  it('rejects a payment that final ownership cannot store without changing balances or territory', () => {
    const ctx = campaign();
    Object.assign(ctx.state, { economyEnabled: true });
    ctx.state.countries[1].stockpile.funds = 0;
    ctx.state.countries[2].stockpile.funds = 75_000;
    ctx.state.provinceEconomies = Object.fromEntries([10, 11, 12].map(id => [id, {
      resource: 'food' as const, baseProduction: { ...emptyStockpile(), funds: id === 12 ? 1 : 2_000 },
      productionCapacity: 1, constructionCapacity: 1,
    }]));
    recomputeIncome(ctx.state, ctx.world);
    refreshStockpileCaps(ctx.state, 1);
    const articles = (amount: number): TreatyArticles => ({ from: [{ kind: 'provinceTransfer', provinceId: 10 }],
      to: [{ kind: 'transfer', resource: 'funds', amount }] });
    const proposal = offer(ctx, articles(75_000)).orderId!;
    const before = JSON.stringify(ctx.state);
    expect(accept(ctx, proposal)).toMatchObject({ ok: false, reason: expect.stringContaining('storage') });
    expect(JSON.stringify(ctx.state)).toBe(before);
    expect(applyCommand(ctx, { type: 'respondTreaty', countryId: 1, treatyId: proposal, action: 'withdraw' }).ok).toBe(true);
    const fair = offer(ctx, articles(50_000)).orderId!;
    expect(accept(ctx, fair).ok).toBe(true);
    expect(ctx.state.countries[1].stockpile.funds).toBe(50_000);
    expect(ctx.state.countries[1].stockpileCap?.funds).toBe(50_000);
    expect(ctx.state.countries[2].stockpile.funds).toBe(25_000);
    expect(ctx.state.provinceOwners[10]).toBe(2);
    expect(ctx.state.treaties![fair].status).toBe('completed');
  });
});
