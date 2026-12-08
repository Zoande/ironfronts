import { describe, expect, it } from 'vitest';
import { commandPayloadSchema } from '../../packages/protocol/src/client-messages';
import { applyCommand } from '../../src/game/commands';
import { relationOf, setRelation } from '../../src/game/game-state';
import { deserializeGameState } from '../../src/game/state-schema';
import { areHostile, hasPassage, sharesVision } from '../../src/game/diplomacy/treaty-effects';
import { REAL_DAY_MS, packageAcceptance, singleTreatyTerms, treatyKinds, type TreatyArticle, type TreatyKind } from '../../src/game/treaty-rules';
import { computeArmyVisibility } from '../../src/game/visibility';
import { stepCapture, stepCombat } from '../../src/game/combat';
import { stepMovement } from '../../src/game/units/movement';
import { movementEdgeAllowed } from '../../src/game/movement/policy';
import { assessDiplomacy, assessTreatyPackage } from '../../src/game/diplomacy/assessment';
import { stepAiTreaties } from '../../src/game/ai/policies/treaties';
import { army, fixture } from '../helpers/simulation';

const START = 1_700_000_000_000;

function campaign() {
  const sim = fixture();
  sim.state.provinceOwners = { 10: 1, 11: 2, 12: 3, 13: 4 };
  sim.state.countries[4] = { ...structuredClone(sim.state.countries[3]), id: 4, name: 'Fourth country' };
  return { ...sim, wallTimeMs: START, world: { ...sim.world,
    provinceAt: (x: number, z: number) => z > 200 ? 12 : x < 155 ? 10 : x < 245 ? 12 : x < 400 ? 11 : 13 } };
}

function propose(sim: ReturnType<typeof campaign>, countryId: number, targetCountryId: number, kind: TreatyKind, durationDays = 1, amendId?: string) {
  return applyCommand(sim, { type: 'proposeTreaty', countryId, targetCountryId, kind, durationDays, amendId });
}

function respond(sim: ReturnType<typeof campaign>, countryId: number, treatyId: string, action: 'accept' | 'reject' | 'withdraw' | 'cancel') {
  return applyCommand(sim, { type: 'respondTreaty', countryId, treatyId, action });
}

function sign(sim: ReturnType<typeof campaign>, from: number, to: number, kind: TreatyKind) {
  const proposal = propose(sim, from, to, kind);
  expect(proposal.ok).toBe(true);
  expect(respond(sim, to, proposal.orderId!, 'accept').ok).toBe(true);
  return proposal.orderId!;
}

describe('territorial treaty articles', () => {
  function territoryCampaign() {
    const base = campaign();
    const sim = { ...base, world: { ...base.world, provinceOwner: (id: number) => id === 13 ? 1 : 3 } };
    Object.assign(sim.state.provinceOwners, { 10: 1, 11: 2, 12: 1, 13: 2 });
    return sim;
  }

  it('signs simultaneous transfers of a province and only the giver’s part of a country’s cores', () => {
    const sim = territoryCampaign();
    const payload = commandPayloadSchema.parse({ type: 'proposeTreaty', targetCountryId: 2, durationDays: 1,
      articles: {
        from: [{ kind: 'countryTransfer', countryId: 3, provinceIds: [11] }],
        to: [{ kind: 'provinceTransfer', provinceId: 13 }],
      },
    });
    if (payload.type !== 'proposeTreaty') throw new Error('Expected treaty proposal');
    const proposed = applyCommand(sim, { ...payload, countryId: 1 });
    expect(proposed.ok).toBe(true);
    const id = proposed.orderId!;
    expect(sim.state.treaties?.[id].articles).toMatchObject({
      from: [{ kind: 'countryTransfer', countryId: 3, provinceIds: [10, 12] }],
    });
    expect(sim.state.provinceOwners).toEqual({ 10: 1, 11: 2, 12: 1, 13: 2 });
    const buildings = structuredClone(sim.state.provinceBuildings);
    sim.state.rallyPoints[10] = { x: 100, z: 100 };
    sim.state.productionQueues[10] = [{ id: 'ord-1', unitTypeId: 'infantry', ownerCountryId: 1, totalWork: 1 }];
    const restored = { ...sim, state: deserializeGameState(JSON.stringify(sim.state)) };
    const accepted = applyCommand(restored, { type: 'respondTreaty', countryId: 2, treatyId: id, action: 'accept' });
    expect(accepted.ok).toBe(true);
    expect(restored.state.provinceOwners).toEqual({ 10: 2, 11: 2, 12: 2, 13: 1 });
    expect(restored.state.provinceBuildings).toEqual(buildings);
    expect(restored.state.rallyPoints[10]).toBeUndefined();
    expect(restored.state.productionQueues[10]).toBeUndefined();
    expect(applyCommand(restored, { type: 'respondTreaty', countryId: 2, treatyId: id, action: 'accept' }).ok).toBe(false);
  });

  it('rewards the giver only for unpriced returns of the receiving country’s original provinces', () => {
    const sim = territoryCampaign();
    const gift = applyCommand(sim, { type: 'proposeTreaty', countryId: 3, targetCountryId: 1,
      durationDays: 1, articles: { from: [], to: [{ kind: 'countryTransfer', countryId: 3 }] } });
    expect(gift.ok).toBe(true);
    expect(sim.state.countryReputation?.[1]).toBeUndefined();
    expect(respond(sim, 1, gift.orderId!, 'accept').ok).toBe(true);
    expect(sim.state.countryReputation).toEqual({ 1: 106 });
    expect(respond(sim, 1, gift.orderId!, 'accept').ok).toBe(false);

    const unrelated = applyCommand(sim, { type: 'proposeTreaty', countryId: 3, targetCountryId: 2,
      durationDays: 1, articles: { from: [{ kind: 'provinceTransfer', provinceId: 10 }], to: [] } });
    expect(unrelated.ok).toBe(true);
    expect(respond(sim, 2, unrelated.orderId!, 'accept').ok).toBe(true);

    sim.state.countries[3].stockpile.funds = 1_000;
    const sale = applyCommand(sim, { type: 'proposeTreaty', countryId: 2, targetCountryId: 3,
      durationDays: 1, articles: { from: [{ kind: 'provinceTransfer', provinceId: 11 }],
        to: [{ kind: 'transfer', resource: 'funds', amount: 1 }] } });
    expect(sale.ok).toBe(true);
    expect(respond(sim, 3, sale.orderId!, 'accept').ok).toBe(true);
    expect(sim.state.countryReputation).toEqual({ 1: 106 });
  });

  it('rejects overlapping transfers and a province the giver does not hold', () => {
    const sim = territoryCampaign();
    const offer = (from: TreatyArticle[]) =>
      applyCommand(sim, { type: 'proposeTreaty', countryId: 1, targetCountryId: 2,
        durationDays: 1, articles: { from, to: [] } });
    expect(offer([{ kind: 'provinceTransfer', provinceId: 11 }])).toMatchObject({ ok: false });
    expect(offer([{ kind: 'countryTransfer', countryId: 3 }, { kind: 'provinceTransfer', provinceId: 10 }]))
      .toMatchObject({ ok: false, reason: 'A province may be transferred only once in the same treaty.' });
  });

  it('revalidates country holdings before debiting funds or applying any ownership changes', () => {
    const sim = territoryCampaign();
    sim.state.countries[2].stockpile.funds = 1_000;
    const result = applyCommand(sim, { type: 'proposeTreaty', countryId: 1, targetCountryId: 2,
      durationDays: 1, articles: {
        from: [{ kind: 'countryTransfer', countryId: 3 }],
        to: [{ kind: 'transfer', resource: 'funds', amount: 500 }],
      } });
    expect(result.ok).toBe(true);
    const id = result.orderId!;
    sim.state.provinceOwners[11] = 1; // An extra core never silently joins the offer.
    const accepted = applyCommand(sim, { type: 'respondTreaty', countryId: 2, treatyId: id, action: 'accept' });
    expect(accepted).toMatchObject({ ok: false, reason: expect.stringContaining('has changed') });
    expect(sim.state.countries[2].stockpile.funds).toBe(1_000);
    expect(sim.state.provinceOwners[12]).toBe(1);
    expect(sim.state.treaties?.[id].status).toBe('pending');
    sim.state.provinceOwners[11] = 2;
    sim.state.countries[2].stockpile.funds = 0;
    expect(applyCommand(sim, { type: 'respondTreaty', countryId: 2, treatyId: id, action: 'accept' }).ok).toBe(false);
    expect(sim.state.provinceOwners[12]).toBe(1);
  });
});

describe('liberating treaty partners’ core provinces', () => {
  it.each(['alliance', 'defensivePact', 'rightOfWay'] as const)('uses the starting owner with %s', (kind) => {
    const base = campaign();
    const sim = { ...base, world: { ...base.world, provinceOwner: (id: number) => id === 11 ? 3 : id === 10 ? 1 : 0 } };
    setRelation(sim.state, 1, 2, 'war', START);
    const proposal = propose(sim, 1, 3, kind);
    expect(proposal.ok).toBe(true);
    expect(applyCommand(sim, { type: 'respondTreaty', countryId: 3, treatyId: proposal.orderId!, action: 'accept' }).ok).toBe(true);
    sim.state.armies.liberty = army('liberty', 1, 300, 100, 1);
    sim.state.rallyPoints[11] = { x: 300, z: 100 };

    const liberated = kind !== 'rightOfWay';
    expect(stepCapture(sim)).toEqual([{
      provinceId: 11, fromCountryId: 2, toCountryId: liberated ? 3 : 1,
      ...(liberated ? { liberatedByCountryId: 1 } : {}),
    }]);
    expect(sim.state.provinceOwners[11]).toBe(liberated ? 3 : 1);
    expect(sim.state.rallyPoints[11]).toBeUndefined();
    expect(stepCapture(sim)).toEqual([]);
  });
});

describe('bilateral treaties', () => {
  it('turns an amendment into a reverse proposal and charges its early cancellation only once', () => {
    const sim = campaign();
    const original = propose(sim, 1, 2, 'alliance', 7).orderId!;
    expect(propose(sim, 3, 1, 'alliance', 2, original).ok).toBe(false);
    expect(respond(sim, 1, original, 'accept').ok).toBe(false);
    const revised = propose(sim, 2, 1, 'alliance', 2, original).orderId!;
    expect(sim.state.treaties?.[original].status).toBe('amended');
    expect(sim.state.treaties?.[revised]).toMatchObject({ fromCountryId: 2, toCountryId: 1, amendedFromId: original });
    expect(respond(sim, 1, revised, 'accept').ok).toBe(true);
    expect(hasPassage(sim.state, 1, 2) && sharesVision(sim.state, 1, 2)).toBe(true);
    sim.state.clock.gameTimeHours += 1_000;
    sim.wallTimeMs += REAL_DAY_MS;
    expect(respond(sim, 3, revised, 'cancel').ok).toBe(false);
    expect(respond(sim, 2, revised, 'cancel').ok).toBe(true);
    expect(respond(sim, 1, revised, 'cancel').ok).toBe(false);
    expect(sim.state.countryReputation).toEqual({ 2: 94 });
    expect(relationOf(sim.state, 1, 2)).toBe('peace');
    const restored = deserializeGameState(JSON.stringify(sim.state));
    expect(restored.treaties?.[original].status).toBe('amended');
    expect(restored.treaties?.[revised].status).toBe('cancelled');
    expect(restored.countryReputation).toEqual({ 1: 100, 2: 94, 3: 100, 4: 100 });
  });

  it('charges more for a larger treaty cancelled at the same time after signing', () => {
    const sim = campaign();
    const small = sign(sim, 1, 2, 'intelligence');
    const large = applyCommand(sim, { type: 'proposeTreaty', countryId: 1, targetCountryId: 3,
      durationDays: 1, articles: { from: [{ kind: 'alliance' }, { kind: 'intelligence' }],
        to: [{ kind: 'alliance' }, { kind: 'intelligence' }] } });
    expect(large.ok).toBe(true);
    expect(respond(sim, 3, large.orderId!, 'accept').ok).toBe(true);
    expect(respond(sim, 2, small, 'cancel').ok).toBe(true);
    expect(respond(sim, 3, large.orderId!, 'cancel').ok).toBe(true);
    expect(sim.state.countryReputation![3]).toBeLessThan(sim.state.countryReputation![2]);
  });

  it('keeps rejected and withdrawn proposals and gives passage and vision distinct effects', () => {
    const sim = campaign();
    Object.assign(sim.state, { fogOfWar: true });
    sim.state.armies.peer = army('peer', 2, 300, 100, 1);
    const cancelled = propose(sim, 1, 2, 'alliance').orderId!;
    expect(respond(sim, 2, cancelled, 'withdraw').ok).toBe(false);
    expect(respond(sim, 1, cancelled, 'withdraw').ok).toBe(true);
    const turnedDown = propose(sim, 1, 2, 'alliance').orderId!;
    expect(respond(sim, 2, turnedDown, 'reject').ok).toBe(true);
    expect(sim.state.treaties?.[cancelled].status).toBe('withdrawn');
    expect(sim.state.treaties?.[turnedDown].status).toBe('rejected');
    const border = { ...sim, world: { ...sim.world, provinceAt: (x: number) => x < 200 ? 10 : 11 } };
    expect(movementEdgeAllowed(border, 1)(0, 1)).toBe(false);
    sign(sim, 1, 2, 'rightOfWay');
    expect(hasPassage(sim.state, 1, 2)).toBe(true);
    expect(movementEdgeAllowed(border, 1)(0, 1)).toBe(true);
    expect(computeArmyVisibility(sim.state, sim.world, 1).get('peer')).toBe('hidden');
    sign(sim, 1, 2, 'intelligence');
    expect(computeArmyVisibility(sim.state, sim.world, 1).get('peer')).toBe('visible');
  });

  it('calls only the directly attacked country’s defensive partners', () => {
    const sim = campaign();
    sign(sim, 2, 3, 'defensivePact');
    sign(sim, 3, 4, 'defensivePact');
    expect(applyCommand(sim, { type: 'declareWar', countryId: 1, targetCountryId: 2 }).ok).toBe(true);
    expect(relationOf(sim.state, 1, 3)).toBe('war');
    expect(relationOf(sim.state, 1, 4)).toBe('peace');
  });

  it('halts ongoing combat in neutral territory and breaks a ceasefire only upon hostile territorial entry', () => {
    const sim = campaign();
    sim.state.armies.a = army('a', 1, 200, 100, 0);
    sim.state.armies.b = army('b', 2, 200, 100, 0);
    setRelation(sim.state, 1, 2, 'war', START);
    stepCombat(sim, .001);
    expect(Object.keys(sim.state.battleFronts)).toHaveLength(1);
    const id = sign(sim, 1, 2, 'ceasefire');
    const hp = sim.state.armies.b.units[0].hp;
    stepCombat(sim, .5);
    expect(sim.state.armies.b.units[0].hp).toBe(hp);
    expect(Object.keys(sim.state.battleFronts)).toHaveLength(0);
    expect(relationOf(sim.state, 1, 2)).toBe('war');
    expect(areHostile(sim.state, 1, 2)).toBe(false);
    sim.state.armies.a.edge = { edgeId: 0, from: 0, to: 1, distanceAlongEdge: 100 };
    sim.state.armies.a.order = { path: [1], destX: 300, destZ: 100, intent: 'move', edgeProgress: 100 };
    stepMovement(sim, .1);
    expect(sim.state.treaties?.[id].status).toBe('active');
    stepMovement(sim, 3);
    expect(sim.state.treaties?.[id]).toMatchObject({ status: 'breached', endedByCountryId: 1 });
    expect(areHostile(sim.state, 2, 1)).toBe(true);
  });

  it('uses the preview assessment for AI acceptance and suggests a shorter commitment', () => {
    const sim = campaign();
    sim.state.countries[2].controller = 'ai';
    const assessment = assessTreatyPackage(sim.state, assessDiplomacy(sim.state, sim.world), 1, 2);
    expect(packageAcceptance(assessment, singleTreatyTerms('intelligence', 30))).toBeLessThan(65);
    expect(packageAcceptance(assessment, singleTreatyTerms('intelligence', 2))).toBeGreaterThanOrEqual(65);
    const id = propose(sim, 1, 2, 'intelligence', 30).orderId!;
    stepAiTreaties(sim, START);
    sim.wallTimeMs += 61_000;
    stepAiTreaties(sim, sim.wallTimeMs);
    expect(sim.state.treaties?.[id].status).toBe('amended');
    expect(Object.values(sim.state.treaties!)).toContainEqual(expect.objectContaining({ status: 'pending', amendedFromId: id,
      fromCountryId: 2, toCountryId: 1, articles: singleTreatyTerms('intelligence', 3).articles, durationDays: 3 }));
  });

  it('signs a named package with directional commitments and settles all exchanges exactly once', () => {
    const sim = campaign();
    const first = sim.state.countries[1], second = sim.state.countries[2];
    first.stockpile.funds = 1_000;
    second.stockpile.oil = 200;
    second.warheads = 1;
    const proposal = applyCommand(sim, { type: 'proposeTreaty', countryId: 1, targetCountryId: 2,
      name: 'Baltic Protocol', durationDays: 3, articles: {
        from: [{ kind: 'rightOfWay' }, { kind: 'transfer', resource: 'funds', amount: 300 }],
        to: [{ kind: 'intelligence' }, { kind: 'transfer', resource: 'oil', amount: 125 }, { kind: 'transfer', resource: 'warheads', amount: 1 }],
      } });
    expect(proposal.ok).toBe(true);
    const id = proposal.orderId!;
    expect(first.stockpile.funds).toBe(1_000);
    first.stockpileCap = { ...first.stockpile, oil: 100 };
    expect(respond(sim, 2, id, 'accept')).toMatchObject({ ok: false, reason: expect.stringContaining('storage') });
    expect(second.stockpile.oil).toBe(200);
    expect(second.warheads).toBe(1);
    expect(sim.state.treaties?.[id].status).toBe('pending');
    first.stockpileCap.oil = 200;
    expect(respond(sim, 2, id, 'accept').ok).toBe(true);
    expect(sim.state.treaties?.[id]).toMatchObject({ name: 'Baltic Protocol', status: 'active' });
    expect(treatyKinds(sim.state.treaties![id])).toEqual(['rightOfWay', 'intelligence']);
    expect(hasPassage(sim.state, 2, 1)).toBe(true);
    expect(hasPassage(sim.state, 1, 2)).toBe(false);
    expect(sharesVision(sim.state, 1, 2)).toBe(true);
    expect(sharesVision(sim.state, 2, 1)).toBe(false);
    expect(first.stockpile).toMatchObject({ funds: 700, oil: 125 });
    expect(second.stockpile).toMatchObject({ funds: 300, oil: 75 });
    expect(first.warheads).toBe(1);
    expect(second.warheads).toBe(0);
    expect(respond(sim, 2, id, 'accept').ok).toBe(false);
    sim.wallTimeMs += REAL_DAY_MS * 3;
    expect(respond(sim, 2, id, 'cancel').ok).toBe(true);
    expect(sim.state.countryReputation?.[2]).toBeUndefined();
    expect(hasPassage(sim.state, 2, 1)).toBe(false);
    expect(first.stockpile).toMatchObject({ funds: 700, oil: 125 });
  });
});
