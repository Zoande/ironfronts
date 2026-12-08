import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GameRuntime } from '../../apps/game-server/src/runtime';
import { GamePersistence } from '../../apps/game-server/src/persistence';
import { diffProjection, projectFor } from '../../apps/game-server/src/projection';
import type { WorldData, WorldProvince } from '../../src/game/world-data';
import { projectionSchema, serverMessageSchema } from '../../packages/protocol/src/server-schema';
import { applyDelta } from '../../src/client/replica-store';
import { commandPayloadSchema } from '../../packages/protocol/src/client-messages';
import { BUILDINGS } from '../../src/game/construction';
import { groupMaxHp, makeGroup } from '../../src/game/units/army';
import { beginTransportManifestation, damageTransport, endTransportManifestation, transportHp } from '../../src/game/naval/transport';
import { army } from '../helpers/simulation';
import { stepCombat } from '../../src/game/combat';
import { hasPassage } from '../../src/game/diplomacy/treaty-effects';
import { parseGameState } from '../../src/game/state-schema';
import { unitType } from '../../src/game/units/unit-catalog';

function tinyWorld(): WorldData {
  const provinces: WorldProvince[] = Array.from({ length: 12 }, (_, id) => ({
    id, center: [80 + id * 70, 100] as const, terrainId: 4, population: 10_000 - id,
    coastal: false, urban: true,
  }));
  const owners = Object.fromEntries(provinces.map((province) => [province.id, province.id < 5 ? 1 : province.id < 10 ? 2 : 3]));
  const edges: number[] = [];
  for (let id = 0; id < provinces.length - 1; id += 1) {
    edges.push(provinces[id].center[0], 100, provinces[id + 1].center[0], 100, 1, 0, 0, 0);
  }
  return {
    width: 1_200, height: 500, provinces,
    countries: [
      { id: 1, name: 'Alpha', color: '#aa0000', capitalProvinceId: 0 },
      { id: 2, name: 'Beta', color: '#0000aa', capitalProvinceId: 5 },
      { id: 3, name: 'Minor', color: '#888888', capitalProvinceId: 10 },
    ],
    provinceOwner: (id) => owners[id] ?? 0,
    provinceAt: (x) => Math.max(0, Math.min(11, Math.round((x - 80) / 70))),
    terrainClassAt: () => 4,
    connections: Float32Array.from(edges)
  };
}

describe('single authoritative game runtime', () => {
  it('heals continuously at 15% per real day with Combat at 6× and doubles at 12×', () => {
    const { session } = new GameRuntime(tinyWorld());
    const infantry = army('wounded', 1, 80, 100, 0, 'infantry', 1);
    const group = infantry.units[0];
    group.hp = 40;
    session.state.armies = { wounded: infantry };
    const elapsed = { planAi: false };

    session.tick(6, elapsed);
    expect(group.hp).toBeCloseTo(43.75, 8);
    session.tick(18, elapsed);
    expect(group.hp).toBeCloseTo(55, 8);

    session.setSimulationSpeed('combat', 12);
    session.tick(24, elapsed);
    expect(group.hp).toBeCloseTo(85, 8);
    session.tick(24, elapsed);
    expect(group.hp).toBe(groupMaxHp(group));
    expect(group.count).toBe(1);
  });

  it('heals moving armies in owned territory and pauses for allies, right of way, and naval transports', () => {
    const runtime = new GameRuntime(tinyWorld());
    const { session } = runtime;
    const own = army('own', 1, 80, 100, 0, 'infantry', 1);
    const allied = army('allied', 1, 430, 100, 5, 'infantry', 1);
    const passage = army('passage', 1, 780, 100, 10, 'infantry', 1);
    const embarked = army('embarked', 1, 360, 100, 4, 'infantry', 1);
    session.state.armies = { own, allied, passage, embarked };
    for (const unit of [own, allied, passage, embarked]) unit.units[0].hp = 50;
    session.state.relations['1:2'] = 'allied';
    const proposal = runtime.command(3, { type: 'proposeTreaty', targetCountryId: 1, durationDays: 1,
      articles: { from: [{ kind: 'rightOfWay' }], to: [{ kind: 'rightOfWay' }] } });
    expect(proposal.ok).toBe(true);
    expect(runtime.command(1, { type: 'respondTreaty', action: 'accept', treatyId: proposal.orderId! }).ok).toBe(true);
    expect(hasPassage(session.state, 1, 3)).toBe(true);
    beginTransportManifestation(embarked, session.state.countries[1]);
    embarked.status = 'embarking';
    expect(runtime.command(1, { type: 'moveArmy', armyId: own.id, x: 290, z: 100 }).ok).toBe(true);

    session.tick(0.005, { planAi: false });

    expect(own.status).toBe('moving');
    expect(own.x).toBeGreaterThan(80);
    expect(own.units[0].hp).toBeCloseTo(50.003125, 8);
    for (const unit of [allied, passage, embarked]) expect(unit.units[0].hp).toBe(50);
  });

  it('pauses healing when a march crosses allied land between two owned positions in one step', () => {
    const map = tinyWorld();
    const world = { ...map, provinceAt: (x: number, z: number) => x > 83 && x < 86 ? 5 : map.provinceAt(x, z) };
    const runtime = new GameRuntime(world);
    const { session } = runtime;
    const infantry = army('wounded', 1, 80, 100, 0, 'infantry', 1);
    const group = infantry.units[0];
    group.hp = 50;
    session.state.armies = { wounded: infantry };
    session.state.relations['1:2'] = 'allied';
    expect(runtime.command(1, { type: 'moveArmy', armyId: infantry.id, x: 150, z: 100 }).ok).toBe(true);

    session.tick(0.005, { planAi: false });
    expect(infantry.x).toBeGreaterThan(86);
    expect(group.hp).toBe(50);

    session.tick(0.005, { planAi: false });
    expect(group.hp).toBeCloseTo(50.003125, 8);
  });

  it.each(['close', 'artillery', 'naval'] as const)('pauses healing for both sides of %s combat', (kind) => {
    const makeSession = () => {
      const { session } = new GameRuntime(tinyWorld());
      const first = army('defender', 1, 360, 100, 4, kind === 'artillery' ? 'artillery' : 'infantry', 1);
      const x = kind === 'close' ? 361 : kind === 'artillery' ? 430 : 374;
      const second = army('attacker', 2, x, 100, kind === 'artillery' ? 5 : 4, kind === 'naval' ? 'destroyer' : 'infantry', 1);
      first.units[0].hp = groupMaxHp(first.units[0]) * 0.9;
      // End close combat in the same step to catch healing after the front closes.
      second.units[0].hp = kind === 'close' ? 0.001 : groupMaxHp(second.units[0]) * 0.9;
      if (kind === 'naval') second.status = 'atSea';
      session.state.armies = { defender: first, attacker: second };
      session.state.relations['1:2'] = 'war';
      return session;
    };
    const session = makeSession();
    const withoutHealing = makeSession();
    const realHours = 0.005;
    stepCombat(withoutHealing, realHours * 6);
    session.tick(realHours, { planAi: false });

    for (const id of ['defender', 'attacker']) {
      expect(session.state.armies[id]?.units[0].hp).toBe(withoutHealing.state.armies[id]?.units[0].hp);
    }
    if (kind === 'close') {
      const defender = session.state.armies.defender;
      expect(defender.status).toBe('idle');
      expect(session.state.armies.attacker).toBeUndefined();
      const afterCombat = defender.units[0].hp;
      session.tick(realHours, { planAi: false });
      expect(defender.units[0].hp).toBeGreaterThan(afterCombat);
    }
  });

  it('merges debug-spawned aircraft at an aircraft factory runway', () => {
    const runtime = new GameRuntime(tinyWorld());
    runtime.session.state.armies = {};
    expect(runtime.cheatBuild(4, 'aircraftFactory', 1).ok).toBe(true);
    expect(runtime.cheatSpawnUnit(4, 1, 'light-fighter').ok).toBe(true);
    expect(runtime.cheatSpawnUnit(4, 1, 'medium-bomber').ok).toBe(true);
    const formations = Object.values(runtime.session.state.armies);
    expect(formations).toHaveLength(1);
    expect(formations[0].air).toMatchObject({ mode: 'grounded', homeProvinceId: 4 });
    expect(formations[0].units.map(group => group.typeId)).toEqual(['light-fighter', 'medium-bomber']);
  });

  it('restores legacy aviation buildings, aircraft, queues and research across the facility split', () => {
    const map = tinyWorld();
    const world = { ...map, provinces: map.provinces.map(province => ({ ...province, urban: province.id !== 1 })) };
    const runtime = new GameRuntime(world);
    expect(runtime.cheatBuild(4, 'aircraftFactory', 2).ok).toBe(true);
    expect(runtime.cheatBuild(1, 'airbase', 3).ok).toBe(true);
    expect(runtime.cheatSpawnUnit(4, 1, 'light-fighter').ok).toBe(true);
    expect(runtime.cheatSpawnUnit(1, 1, 'light-fighter').ok).toBe(true);
    const snapshot = runtime.snapshot();
    const { state } = snapshot;
    const city = state.provinceBuildings[4];
    city.airbase = 2;
    delete city.aircraftFactory;
    const country = state.countries[1];
    Object.assign(country.technologies!, { airbase: 2 });
    Reflect.deleteProperty(country.technologies!, 'aircraftFactory');
    Object.assign(country, { researchSlots: [{ branch: 'airbase', targetLevel: 3, progressHours: 4, totalHours: 10 }, null] });
    state.constructionQueues[4] = [{ id: 'legacy-airbase-upgrade', buildingId: 'airbase', ownerCountryId: 1,
      targetTier: 3, progressWork: 10, totalWork: 56 }];
    const paidCost = unitType('light-fighter').buildCost;
    state.productionQueues[4] = [{ id: 'city-aircraft', unitTypeId: 'light-fighter', ownerCountryId: 1,
      progressWork: 1, totalWork: 2.5, paidCost }];
    state.productionQueues[1] = [{ ...state.productionQueues[4][0], id: 'rural-aircraft' }];
    const fundsBefore = country.stockpile.funds;

    const restored = new GameRuntime(world, { ...snapshot, state: parseGameState(state) });
    const after = restored.session.state;
    expect(after.provinceBuildings[1].airbase).toBe(3);
    expect(after.provinceBuildings[4]).toMatchObject({ aircraftFactory: 2 });
    expect(after.provinceBuildings[4].airbase).toBeUndefined();
    expect(after.armies).toEqual(state.armies);
    expect(after.constructionQueues[4]).toEqual([{ ...state.constructionQueues[4][0], buildingId: 'aircraftFactory' }]);
    expect(after.productionQueues[4]).toEqual(state.productionQueues[4]);
    expect(after.productionQueues[1]).toBeUndefined();
    expect(after.countries[1].stockpile.funds).toBe(fundsBefore + paidCost.funds!);
    expect(after.countries[1].technologies?.aircraftFactory).toBe(2);
    expect(after.countries[1].researchSlots?.[0]).toMatchObject({ branch: 'aircraftFactory', targetLevel: 3, progressHours: 4 });

    const wire = projectionSchema.parse(restored.projection(1));
    expect(wire.provinceBuildings[4]?.aircraftFactory).toBe(2);
    expect(wire.ownCountry?.technologies?.aircraftFactory).toBe(2);
    expect(wire.ownCountry?.researchSlots?.[0]?.branch).toBe('aircraftFactory');
    expect(commandPayloadSchema.safeParse({ type: 'research', branch: 'aircraftFactory' }).success).toBe(true);
    expect(commandPayloadSchema.safeParse({ type: 'research', branch: 'airbase' }).success).toBe(false);
    const loadedAgain = new GameRuntime(world, restored.snapshot());
    expect(loadedAgain.session.state.countries[1].stockpile).toEqual(after.countries[1].stockpile);
  });

  it('removes concealed troops from the client replica when a detector moves out of range', () => {
    const runtime = new GameRuntime(tinyWorld());
    const { state } = runtime.session;
    const mixed = army('mixed', 1, 220, 100, 2, 'infantry', 5);
    mixed.units.push(makeGroup('militia-l2', 3));
    const scout = army('scout', 2, 250, 100, 2, 'armored-car-l2', 1);
    const observer = army('observer', 2, 250, 100, 2, 'infantry', 1);
    state.fogOfWar = true;
    state.armies = { mixed, scout, observer };

    const before = projectionSchema.parse(runtime.projection(2));
    expect(before.armies.mixed.composition).toMatchObject({ unitCount: 8,
      groups: [{ typeId: 'infantry', count: 5 }, { typeId: 'militia-l2', count: 3 }] });
    scout.z = 450;
    const after = projectionSchema.parse(runtime.projection(2));
    const wire = serverMessageSchema.parse({ type: 'delta', fromRevision: 1, revision: 2,
      delta: diffProjection(before, after), events: [] });
    if (wire.type !== 'delta') throw new Error('Expected an army visibility delta.');
    const replica = applyDelta(before, wire.delta);
    expect(replica.armies.mixed).toEqual(after.armies.mixed);
    expect(replica.armies.mixed.composition).toMatchObject({ unitCount: 5, hp: 500, maxHp: 500,
      groups: [{ typeId: 'infantry', count: 5 }] });
    expect(runtime.projection(1).armies.mixed.composition?.unitCount).toBe(8);
    mixed.units.pop();
    expect(projectionSchema.parse(runtime.projection(2)).armies.mixed).toEqual(after.armies.mixed);
  });

  it('saves missions and refuelling, redacts foreign flight plans, and resumes repeats without a duplicate pass', () => {
    const world = tinyWorld();
    const runtime = new GameRuntime(world);
    const { state } = runtime.session;
    Object.assign(state, { economyEnabled: false, fogOfWar: false });
    expect(runtime.cheatBuild(4, 'aircraftFactory', 1).ok).toBe(true);
    expect(runtime.cheatSpawnUnit(4, 1, 'light-fighter').ok).toBe(true);
    const wing = Object.values(state.armies).find(army => army.air)!;
    expect(wing.air).toMatchObject({ mode: 'grounded', homeProvinceId: 4 });
    const target = army('target', 2, 430, 100, 5, 'infantry', 4);
    state.armies = { [wing.id]: wing, target };
    state.relations['1:2'] = 'war';
    expect(runtime.command(1, { type: 'attackArmy', armyId: wing.id, target: { kind: 'army', armyId: target.id }, repeat: true }).ok).toBe(true);
    const project = (match: GameRuntime, viewer: number) => projectionSchema.parse(projectFor(
      match.session.state, match.world, match.session.graph, viewer,
    ));
    const owner = project(runtime, 1).armies[wing.id];
    const other = project(runtime, 2).armies[wing.id];
    expect(owner.air).toMatchObject({ mission: 'attack', repeat: true, homeProvinceId: 4, radius: 700 });
    expect(owner.arrival?.remainingMs).toBeGreaterThan(0);
    expect(other.composition?.airMode).toBe('airborne');
    expect(other.air).toBeUndefined();
    expect(other.moveRoute).toEqual([]);
    expect(other.motion).toBeUndefined();

    const inFlight = new GameRuntime(world, runtime.snapshot());
    inFlight.session.tick(0.012, { planAi: false });
    const afterPass = inFlight.session.state.armies.target.units[0].hp;
    expect(afterPass).toBeCloseTo(378, 1);
    const landed = inFlight.session.state.armies[wing.id];
    expect(landed.air).toMatchObject({ mode: 'grounded', queued: { kind: 'attack', repeat: true } });
    expect(landed.air?.refuelRemaining).toBeGreaterThan(1.9);
    const reconnected = new GameRuntime(world, inFlight.snapshot());
    expect(project(reconnected, 1).armies[wing.id].air?.refuelRemaining).toBe(landed.air?.refuelRemaining);
    reconnected.session.setSimulationSpeed('combat', 12);
    reconnected.session.tick(0.08, { planAi: false });
    expect(reconnected.session.state.armies.target.units[0].hp).toBeGreaterThanOrEqual(afterPass);
    expect(reconnected.session.pendingCombat).toEqual([]);
    reconnected.session.tick(0.10, { planAi: false });
    expect(reconnected.session.state.armies.target.units[0].hp).toBeLessThan(378);
    expect(reconnected.session.pendingCombat.filter(event => event.kind === 'bombardment' && event.weapon === 'air')).toHaveLength(1);

    Object.assign(state, { fogOfWar: true });
    wing.x = 100;
    wing.z = 490;
    expect(project(runtime, 2).armies[wing.id]).toBeUndefined();
  });

  it('heals grounded aircraft and trucks on owned land but pauses for flight and air combat', () => {
    const world = tinyWorld();
    const runtime = new GameRuntime(world);
    const { session } = runtime;
    Object.assign(session.state, { economyEnabled: false, fogOfWar: false });
    runtime.cheatBuild(0, 'aircraftFactory', 1);
    runtime.cheatBuild(5, 'aircraftFactory', 1);
    const ground = army('ground', 1, 80, 100, 0, 'light-fighter', 1);
    ground.air = { mode: 'grounded', homeProvinceId: 0, refuelRemaining: 2, refuelTotal: 2 };
    const truck = army('truck', 1, 220, 100, 2, 'light-fighter', 1);
    truck.air = { mode: 'truck' };
    const wing = army('wing', 2, 180, 100, 1, 'light-fighter', 1);
    wing.air = { mode: 'airborne', homeProvinceId: 5, mission: { kind: 'patrol', center: { x: 180, z: 100 } } };
    for (const army of [ground, truck, wing]) army.units[0].hp = 50;
    session.state.armies = { ground, truck, wing };
    session.tick(0.01, { planAi: false });
    expect(ground.units[0].hp).toBeCloseTo(50.0040625, 8);
    expect(truck.units[0].hp).toBeCloseTo(50.0040625, 8);
    expect(wing.units[0].hp).toBe(50);

    session.state.relations['1:2'] = 'war';
    const control = new GameRuntime(world, runtime.snapshot());
    const comparison = control.session.state;
    const combatants = new Set<string>();
    stepCombat(control.session, 0.0006, undefined, combatants);
    session.tick(0.0001, { planAi: false });
    expect([...combatants]).toEqual(expect.arrayContaining(['ground', 'truck', 'wing']));
    expect(ground.units[0].hp).toBeCloseTo(comparison.armies.ground.units[0].hp, 10);
    expect(truck.units[0].hp).toBeCloseTo(comparison.armies.truck.units[0].hp, 10);
  });

  it('projects Power from all unit types, current HP, held cities, and gross income', () => {
    const map = tinyWorld();
    const world = { ...map, provinces: map.provinces.map(province => (
      province.id === 5 ? { ...province, urban: false } : province
    )) };
    const runtime = new GameRuntime(world);
    const { state } = runtime.session;
    state.armies = {};
    const readScore = () => projectionSchema.parse(runtime.projection(1)).ownCountry!.power!;
    const baseline = readScore();
    expect(baseline.territory).toBe(5 * 1200);
    expect(baseline.military).toBe(0);
    expect(baseline.economy).toBeGreaterThan(0);
    expect(baseline.economy).toBeLessThan(baseline.territory);

    const infantry = army('garrison', 1, 80, 100, 0, 'infantry', 2);
    state.armies.garrison = infantry;
    const trained = readScore().military;
    expect(trained).toBeGreaterThan(0);
    const transport = beginTransportManifestation(infantry, state.countries[1]);
    infantry.status = 'atSea';
    expect(readScore().military).toBe(trained);
    damageTransport(infantry, transportHp(transport) / 2);
    expect(Math.abs(readScore().military * 2 - trained)).toBeLessThanOrEqual(1);
    endTransportManifestation(infantry);
    infantry.status = 'idle';
    infantry.units = [makeGroup('infantry-l2', 2)];
    const upgraded = readScore().military;
    expect(upgraded).toBeGreaterThan(trained);
    state.armies.fleet = army('fleet', 1, 80, 100, 0, 'submarine', 1);
    state.armies.fleet.status = 'atSea';
    expect(readScore().military).toBeGreaterThan(upgraded);

    state.provinceOwners[5] = 1;
    state.provinceOwners[6] = 1;
    state.countries[1].income.funds += 100;
    const after = runtime.projection(1);
    const before = { ...after, ownCountry: { ...after.ownCountry!, power: baseline } };
    const wire = serverMessageSchema.parse({ type: 'delta', fromRevision: 1, revision: 2,
      delta: diffProjection(before, after), events: [] });
    if (wire.type !== 'delta') throw new Error('Expected Power delta.');
    const replica = applyDelta(before, wire.delta);
    const score = projectionSchema.parse(replica).ownCountry!.power!;
    expect(score.territory).toBe(baseline.territory + 400 + 1200);
    expect(score.economy).toBe(baseline.economy + 40);
    expect(score.total).toBe(score.military + score.territory + score.economy);
    expect(runtime.projection(2).countries[1].power).toMatchObject({ military: score.military });
  });

  it('publishes the six live defaults and catches up downtime at 1×', () => {
    const runtime = new GameRuntime(tinyWorld());
    const live = { movement: 30, training: 2, construction: 7, combat: 6, research: 1, resources: 3 };
    expect(runtime.projection(1).timeline).toMatchObject({ speed: 1, speeds: live });
    const country = runtime.session.state.countries[1];
    const startingFunds = country.stockpileCap!.funds * 0.75;
    country.stockpile.funds = startingFunds;
    const restored = new GameRuntime(runtime.world, runtime.snapshot());
    const clock = restored.session.state.clock;
    const restoredCountry = restored.session.state.countries[1];
    expect(restoredCountry.stockpile.funds).toBe(startingFunds);
    const combatBefore = clock.combatHours ?? clock.gameTimeHours;
    restored.catchUp(0.5, Date.now());
    expect(clock.combatHours).toBeCloseTo(combatBefore + 0.5);
    expect(restoredCountry.stockpile.funds).toBeGreaterThanOrEqual(startingFunds);
    expect(restored.projection(1).timeline).toMatchObject({ speed: 1, speeds: live });
  });

  it('replicates public market offers and partial removals with private fill history', () => {
    const runtime = new GameRuntime(tinyWorld());
    for (const country of Object.values(runtime.session.state.countries)) delete country.stockpileCap;
    const buyerBefore = projectionSchema.parse(runtime.projection(2));
    const order = runtime.command(1, commandPayloadSchema.parse({
      type: 'marketPlaceOrder', side: 'sell', resource: 'oil', priceCents: 500, amount: 40, countryId: 2,
    }));
    expect(order.ok).toBe(true);
    const orderId = order.orderId!;
    const buyerWithOrder = projectionSchema.parse(runtime.projection(2));
    const wire = (previous: typeof buyerBefore, next: typeof buyerBefore) => {
      const envelope = serverMessageSchema.parse({ type: 'delta', fromRevision: 1, revision: 2,
        delta: diffProjection(previous, next), events: [] });
      if (envelope.type !== 'delta') throw new Error('Expected market delta.');
      return applyDelta(previous, envelope.delta);
    };
    expect(wire(buyerBefore, buyerWithOrder).marketOrders?.[orderId]).toMatchObject({ countryId: 1, fillable: 40 });
    expect(runtime.command(2, { type: 'marketFillOrder', orderId, amount: 25 }).ok).toBe(true);
    const partial = projectionSchema.parse(runtime.projection(2));
    expect(wire(buyerWithOrder, partial).marketOrders?.[orderId].remaining).toBe(15);
    expect(partial.marketSummary?.history).toMatchObject([{ sellerId: 1, buyerId: 2, amount: 25 }]);
    expect(runtime.projection(3).marketSummary?.history).toEqual([]);
    expect(runtime.command(1, { type: 'marketCancelOrder', orderId }).ok).toBe(true);
    const cancelled = projectionSchema.parse(runtime.projection(2));
    expect(wire(partial, cancelled).marketOrders).toEqual({});
  });

  it('keeps a commander’s seat, diplomacy and open market orders after losing the last province', () => {
    const runtime = new GameRuntime(tinyWorld());
    expect(runtime.join('alpha', 1).ok).toBe(true);
    expect(runtime.join('bravo', 2).ok).toBe(true);
    const { state } = runtime.session;
    state.countries[2].stockpile.oil = 100;
    const order = runtime.command(2, { type: 'marketPlaceOrder', side: 'sell', resource: 'oil', priceCents: 500, amount: 10 });
    expect(order.ok).toBe(true);
    for (const province of runtime.world.provinces) {
      if (state.provinceOwners[province.id] === 2) state.provinceOwners[province.id] = 1;
    }

    expect(runtime.join('bravo', 2)).toEqual({ ok: true, countryId: 2 });
    expect(runtime.lobby('bravo')).toMatchObject({
      assignedCountryId: 2, countries: expect.arrayContaining([expect.objectContaining({ id: 2, claimed: true, startingCities: 0 })]),
    });
    const view = projectionSchema.parse(runtime.projection(1));
    expect(view.countries[2].territory?.controlled).toBe(0);
    expect(view.diplomacy?.treatyQuotes?.[2].articles.rightOfWay.unavailable).toBeUndefined();
    expect(view.marketOrders?.[order.orderId!]).toMatchObject({ countryId: 2, remaining: 10 });
    expect(runtime.command(1, { type: 'marketFillOrder', orderId: order.orderId!, amount: 10 }).ok).toBe(true);
    expect(runtime.command(2, { type: 'sendDiplomaticMessage', targetCountryId: 1, body: 'Requesting passage.' }).ok).toBe(true);
    const offer = runtime.command(2, { type: 'proposeTreaty', targetCountryId: 1, durationDays: 1,
      articles: { from: [], to: [{ kind: 'rightOfWay' }] } });
    expect(offer.ok).toBe(true);
    expect(runtime.command(1, { type: 'respondTreaty', action: 'accept', treatyId: offer.orderId! }).ok).toBe(true);
    expect(hasPassage(state, 2, 1)).toBe(true);
  });

  it('cancels the projected active training order once and promotes the next order', () => {
    const runtime = new GameRuntime(tinyWorld());
    const { state } = runtime.session;
    const country = state.countries[1];
    state.provinceBuildings[0].barracks = 1;
    Object.assign(country.stockpile, { funds: 2_000, manpower: 2_000, food: 2_000, metal: 2_000 });
    delete country.stockpileCap;
    const produce = { type: 'produce', provinceId: 0, unitTypeId: 'infantry' } as const;
    expect(runtime.command(1, produce).ok).toBe(true);
    const fundsAfterFirst = country.stockpile.funds;
    expect(runtime.command(1, produce).ok).toBe(true);
    const [active, next] = projectionSchema.parse(runtime.projection(1)).productionQueues[0];
    const cancel = commandPayloadSchema.parse({ type: 'cancelProvinceOrder', provinceId: 0, queue: 'training', orderId: active.id });

    expect(runtime.command(2, cancel).ok).toBe(false);
    expect(runtime.command(1, cancel).ok).toBe(true);
    expect(runtime.command(1, cancel).ok).toBe(false);
    expect(country.stockpile.funds).toBe(fundsAfterFirst);
    expect(state.productionQueues[0].map((order) => order.id)).toEqual([next.id]);
  });

  it('cancels dependent construction levels and returns unused resources within the cap', () => {
    const runtime = new GameRuntime(tinyWorld());
    const { state } = runtime.session;
    const country = state.countries[1];
    Object.assign(state.provinceBuildings[0], { barracks: 0, industry: 0 });
    Object.assign(country.stockpile, { funds: 10_000, stone: 2_000, metal: 2_000 });
    for (const buildingId of ['industry', 'barracks', 'industry'] as const) {
      expect(runtime.command(1, { type: 'build', provinceId: 0, buildingId }).ok).toBe(true);
    }
    const [active, next, upgrade] = state.constructionQueues[0];
    expect(upgrade.targetTier).toBe(2);
    active.progressWork = active.totalWork! / 2;
    const before = { ...country.stockpile };
    country.stockpileCap = { ...before, funds: before.funds + 100, stone: before.stone + 1_000 };

    expect(runtime.command(1, { type: 'cancelProvinceOrder', provinceId: 0, queue: 'construction', orderId: active.id }).ok).toBe(true);
    expect(state.constructionQueues[0].map((order) => order.id)).toEqual([next.id]);
    expect(country.stockpile.funds).toBe(before.funds + 100);
    expect(country.stockpile.stone).toBe(before.stone + BUILDINGS.industry.tiers[0].cost.stone! / 2 + BUILDINGS.industry.tiers[1].cost.stone!);
  });

  it('passes swept contact times through the live runtime before charging combat damage', () => {
    const runtime=new GameRuntime(tinyWorld());
    runtime.session.setCampaignSpeed(1);
    const state=runtime.session.state;
    state.armies={};Object.assign(state,{fogOfWar:false,economyEnabled:false});
    runtime.cheatSpawnUnit(0,1,'infantry');runtime.cheatSpawnUnit(1,2,'infantry');
    const [mover,defender]=Object.values(state.armies);
    state.relations['1:2']='war';
    defender.x=mover.x+21;defender.graphNodeId=mover.graphNodeId;
    defender.edge={edgeId:0,from:mover.graphNodeId,to:1,distanceAlongEdge:21};
    expect(runtime.command(1,{type:'moveArmy',armyId:mover.id,x:150,z:100}).ok).toBe(true);
    runtime.tick(0.25);
    expect(mover.status).toBe('engaged');
    expect(defender.units[0].hp).toBeCloseTo(100-(0.25-19/(70*1.35*0.9))*75,5);
  });
  it('selects five-city countries, initializes them equally, and assigns seats atomically', () => {
    const runtime = new GameRuntime(tinyWorld());
    // The lobby map includes the ineligible minor in grey; join remains gated.
    expect(runtime.lobby().countries.map((country) => country.id)).toEqual([1, 2, 3]);
    expect(runtime.session.state.countries[1].stockpile).toEqual(runtime.session.state.countries[2].stockpile);
    expect(Object.values(runtime.session.state.armies).filter((army) => army.ownerCountryId === 1)).toHaveLength(4);
    expect(Object.values(runtime.session.state.armies).filter((army) => army.ownerCountryId === 2)).toHaveLength(4);
    expect(runtime.join('account-a', 1)).toEqual({ ok: true, countryId: 1 });
    expect(runtime.join('account-b', 1)).toMatchObject({ ok: false });
    expect(runtime.join('account-a', 2)).toMatchObject({ ok: false });
    expect(runtime.join('account-b', 3)).toMatchObject({ ok: false });
    expect(runtime.seat('account-a')).toBe(1);
  });

  it('projects private state per viewer and emits change-only removals/redactions', () => {
    const runtime = new GameRuntime(tinyWorld());
    const before = projectFor(runtime.session.state, runtime.world, runtime.session.graph, 1);
    expect(before.ownCountry?.id).toBe(1);
    expect(Object.keys(before.provinceBuildings).every((id) => before.provinceOwners[Number(id)] === 1)).toBe(true);
    const foreign = Object.values(runtime.session.state.armies).find((army) => army.ownerCountryId === 2)!;
    foreign.x = 1_100;
    foreign.z = 450;
    const after = projectFor(runtime.session.state, runtime.world, runtime.session.graph, 1);
    const delta = diffProjection(before, after);
    if (before.armies[foreign.id]) {
      expect(delta?.removals.armies).toContain(foreign.id);
      expect(delta?.redactions).toContain(`armies.${foreign.id}`);
    }
    expect(after.ownCountry).not.toHaveProperty('password');
  });

  it('projects usernames for new and existing seats without exposing account IDs', () => {
    const world = tinyWorld();
    const runtime = new GameRuntime(world);
    expect(runtime.join('first-account', 1, 'FieldMarshal').ok).toBe(true);
    expect(runtime.join('older-account', 2).ok).toBe(true);
    const restored = new GameRuntime(world, runtime.snapshot());
    expect(restored.seatsWithoutUsernames()).toEqual(['older-account']);
    const before = restored.projection(1);
    expect(before.countries[1].username).toBe('FieldMarshal');
    expect(before.countries[2].username).toBeUndefined();

    expect(restored.backfillSeatUsernames([{ accountId: 'older-account', username: 'Commander' }])).toBe(true);
    const after = projectionSchema.parse(restored.projection(1));
    expect(diffProjection(before, after)?.upserts.countries?.[2]).toMatchObject({ username: 'Commander' });
    expect(after.countries[3].username).toBeUndefined();
    expect(JSON.stringify(after.countries)).not.toContain('older-account');
    expect(new GameRuntime(world, restored.snapshot()).projection(1).countries[2].username).toBe('Commander');
  });

  it('keeps advancing with no connected clients', () => {
    const runtime = new GameRuntime(tinyWorld());
    runtime.tick(1 / 1800);
    expect(runtime.session.gameTimeHours).toBeCloseTo(1 / 1800);
  });

  it('advances queues, research, combat timers and income at independent speeds', () => {
    const runtime = new GameRuntime(tinyWorld());
    const { session } = runtime;
    session.setCampaignSpeed(1);
    session.setSimulationSpeed('training', 4);
    session.setSimulationSpeed('construction', 2);
    session.setSimulationSpeed('research', 6);
    session.setSimulationSpeed('combat', 8);
    const { state } = session;
    const country = state.countries[1];
    for (const resource of Object.keys(country.stockpile) as Array<keyof typeof country.stockpile>) {
      country.stockpile[resource] = 100_000;
    }
    state.provinceBuildings[0].barracks = 1;
    expect(runtime.command(1, { type: 'produce', provinceId: 0, unitTypeId: 'infantry' }).ok).toBe(true);
    expect(runtime.command(1, { type: 'build', provinceId: 0, buildingId: 'industry' }).ok).toBe(true);
    expect(runtime.command(1, { type: 'research', branch: 'infantry' }).ok).toBe(true);

    const domesticCap = country.income.funds * 78;
    session.setSimulationSpeed('resources', 10);
    expect(country.stockpileCap!.funds).toBeCloseTo(Math.max(50_000, domesticCap * 10));
    country.stockpile.funds = 1_000;
    const before = runtime.projection(1);
    const training = before.productionQueues[0][0] as { workRate: number };
    const construction = before.constructionQueues[0][0] as { workRate: number };
    const elapsedHours = 0.01;
    runtime.tick(elapsedHours);

    expect(state.productionQueues[0][0].progressWork).toBeCloseTo(0.04 * training.workRate);
    expect(state.constructionQueues[0][0].progressWork).toBeCloseTo(0.02 * construction.workRate);
    expect(country.researchSlots?.[0]?.progressHours).toBeCloseTo(0.06);
    expect(state.clock.combatHours).toBeCloseTo(0.08);
    expect(state.clock.gameTimeHours).toBeCloseTo(elapsedHours);
    expect(country.stockpile.funds).toBeCloseTo(1_000 + 0.1 * country.netIncome!.funds);
    expect(runtime.projection(1).timeline?.speeds).toEqual({
      movement: 1, training: 4, construction: 2, combat: 8, research: 6, resources: 10,
    });
  });

  it('projects the next movement waypoint with a sim-speed-aware wall-clock ETA', () => {
    const runtime = new GameRuntime(tinyWorld());
    runtime.session.setCampaignSpeed(1);
    const army = Object.values(runtime.session.state.armies).find((candidate) => candidate.ownerCountryId === 1)!;
    const targetNode = runtime.session.graph.adjacency[army.graphNodeId][0];
    const finalNode = runtime.session.graph.adjacency[targetNode]
      .find((node) => node !== army.graphNodeId) ?? targetNode;
    army.order = {
      path: [targetNode, finalNode],
      destX: runtime.session.graph.nodeX[finalNode],
      destZ: runtime.session.graph.nodeZ[finalNode],
      intent: 'move',
      edgeProgress: 0,
    };
    army.status = 'moving';
    army.order.edgeProgress = 10;
    const normal = runtime.projection(1, 1).armies[army.id].motion!;
    const fast = runtime.projection(1, 2).armies[army.id].motion!;
    const normalArrival = runtime.projection(1, 1).armies[army.id].arrival!;
    const fastArrival = runtime.projection(1, 2).armies[army.id].arrival!;
    expect(normal.targetX).toBe(runtime.session.graph.nodeX[targetNode]);
    expect(normal.targetZ).toBe(runtime.session.graph.nodeZ[targetNode]);
    expect(normal.durationMs).toBeGreaterThan(0);
    expect(normal.progress).toBeGreaterThan(0);
    expect(fast.durationMs).toBeCloseTo(normal.durationMs / 2);
    expect(normalArrival.remainingMs).toBeGreaterThan(normal.durationMs);
    expect(Math.abs(fastArrival.remainingMs - normalArrival.remainingMs / 2)).toBeLessThanOrEqual(1);
    runtime.session.setCampaignSpeed(1);
    runtime.session.setSimulationSpeed('combat', 80);
    expect(runtime.projection(1).armies[army.id].arrival!.remainingMs).toBeCloseTo(normalArrival.remainingMs);
    runtime.session.setSimulationSpeed('movement', 4);
    expect(Math.abs(runtime.projection(1).armies[army.id].arrival!.remainingMs - normalArrival.remainingMs / 4)).toBeLessThanOrEqual(1);
  });

  it('projects authoritative embark timing at the active simulation speed', () => {
    const runtime = new GameRuntime(tinyWorld());
    runtime.session.setCampaignSpeed(1);
    const army = Object.values(runtime.session.state.armies).find((candidate) => candidate.ownerCountryId === 1)!;
    const targetNode = runtime.session.graph.adjacency[army.graphNodeId][0];
    army.order = {
      path: [targetNode], destX: runtime.session.graph.nodeX[targetNode],
      destZ: runtime.session.graph.nodeZ[targetNode], intent: 'move', edgeProgress: 0,
    };
    army.status = 'embarking';
    army.navalCrossing = { fromNodeId: army.graphNodeId, toNodeId: targetNode, hoursRemaining: 0.25 };
    const normal = runtime.projection(1, 1).armies[army.id].navalPhase!;
    const fast = runtime.projection(1, 2).armies[army.id].navalPhase!;
    expect(normal).toMatchObject({ kind: 'embarking', durationMs: 1_800_000, remainingMs: 900_000 });
    expect(fast.durationMs).toBe(normal.durationMs / 2);
    expect(fast.remainingMs).toBe(normal.remainingMs / 2);
  });

  it('projects detached authoritative province capabilities', () => {
    const runtime = new GameRuntime(tinyWorld());
    const provinceId = Number(Object.keys(runtime.session.state.provinceBuildings).find((id) =>
      runtime.session.state.provinceOwners[Number(id)] === 1)!);
    const first = runtime.projection(1).provinceActions[provinceId];
    expect(first.production.some((option) => option.available)).toBe(true);
    expect(first.production.some(option => (option.workRate ?? 0) > 0)).toBe(true);
    expect(first.constructionWorkRate).toBeGreaterThan(0);
    expect(first.construction.every((option) => typeof option.available === 'boolean')).toBe(true);
    expect(first.canSetRally).toBe(true);
    runtime.session.state.countries[1].stockpile.funds = 0;
    const second = runtime.projection(1).provinceActions[provinceId];
    expect(second.production.filter((option) => option.available).some((option) => !option.affordable)).toBe(true);
    (second.production as Array<unknown>).splice(0);
    expect(runtime.projection(1).provinceActions[provinceId].production.length).toBeGreaterThan(0);

    const country = runtime.session.state.countries[1];
    for (const resource of Object.keys(country.stockpile) as Array<keyof typeof country.stockpile>) {
      country.stockpile[resource] = 50_000;
    }
    const unitTypeId = first.production.find(option => option.available)!.unitTypeId;
    for (let i = 0; i < 8; i++) {
      expect(runtime.command(1, { type: 'produce', provinceId, unitTypeId }).ok).toBe(true);
    }
    const full = runtime.projection(1).provinceActions[provinceId];
    expect(full.production.find(option => option.unitTypeId === unitTypeId)).toMatchObject({
      available: false, affordable: true, reason: expect.stringContaining('Training queue is full'),
    });
    expect(full.construction.some(option => option.available)).toBe(true);
  });

  it('projects daily production with Industry and redacts it when the province is lost', () => {
    const runtime = new GameRuntime(tinyWorld());
    const before = runtime.projection(1).provinceEconomies![0];
    expect(before).toMatchObject({ resource: expect.any(String), amount: expect.any(Number) });
    expect(runtime.cheatBuild(0, 'industry', 1).ok).toBe(true);
    const developed = runtime.projection(1).provinceEconomies![0];
    expect(developed.funds).toBeCloseTo(before.funds * 1.3);
    expect(developed.amount).toBeCloseTo(before.amount * 1.2);
    expect(developed.manpower).toBe(before.manpower);
    runtime.session.state.provinceOwners[0] = 2;
    expect(runtime.projection(1).provinceEconomies![0]).toBeUndefined();
    const occupied = runtime.projection(2).provinceEconomies![0];
    expect(occupied.funds).toBeCloseTo(developed.funds * 0.5);
    expect(occupied.amount).toBeCloseTo(developed.amount * 0.5);
    expect(occupied.manpower).toBeCloseTo(developed.manpower * 0.25);
  });

  it('builds and restores rural Recruitment Offices and Forts through level five', () => {
    const provinceId = 1;
    const original = tinyWorld();
    const world = { ...original, provinces: original.provinces.map((province) => (
      province.id === provinceId ? { ...province, urban: false } : province
    )) };
    const runtime = new GameRuntime(world);
    const state = runtime.session.state;
    const country = state.countries[1];
    const baseManpower = runtime.projection(1).provinceEconomies![provinceId].manpower;
    expect(runtime.catalogs.buildings.find((building) => building.id === 'recruitmentOffice')?.tiers).toHaveLength(5);
    expect(runtime.catalogs.buildings.find((building) => building.id === 'fort')?.tiers).toHaveLength(5);

    for (const [buildingId, realHours] of [
      ['recruitmentOffice', [1, 2, 4, 8, 16]],
      ['fort', [0.5, 2, 6, 16, 32]],
    ] as const) {
      for (let tier = 1; tier <= 5; tier += 1) {
        Object.assign(country.stockpile, { funds: 100_000, stone: 100_000, metal: 100_000 });
        const command = commandPayloadSchema.parse({ type: 'build', provinceId, buildingId });
        expect(runtime.command(1, command).ok).toBe(true);
        const queued = projectionSchema.parse(runtime.projection(1)).constructionQueues[provinceId][0];
        expect(queued.targetTier).toBe(tier);
        expect(queued.totalWork! / queued.workRate! / runtime.session.simulationSpeeds.construction).toBe(realHours[tier - 1]);

        const elapsed = realHours[tier - 1];
        runtime.session.tick(elapsed - 1 / 3600, { planAi: false });
        expect(state.provinceBuildings[provinceId]?.[buildingId] ?? 0).toBe(tier - 1);
        runtime.session.tick(1.1 / 3600, { planAi: false });
        expect(state.provinceBuildings[provinceId][buildingId]).toBe(tier);
      }
      expect(runtime.command(1, { type: 'build', provinceId, buildingId })).toMatchObject({
        ok: false, reason: 'Maximum level reached.',
      });
    }

    const restored = new GameRuntime(world, runtime.snapshot());
    const projection = projectionSchema.parse(restored.projection(1));
    expect(projection.provinceBuildings[provinceId]).toMatchObject({ recruitmentOffice: 5, fort: 5 });
    expect(projection.provinceEconomies![provinceId].manpower).toBeCloseTo(baseManpower * 8);
  });

  it('updates projected storage caps with campaign speed and keeps resource grants within them', () => {
    const runtime = new GameRuntime(tinyWorld());
    const country = runtime.session.state.countries[1];
    runtime.session.setCampaignSpeed(1);
    const cap = Math.max(50_000, country.income.funds * 78);
    expect(runtime.projection(1).ownCountry?.stockpileCap).toMatchObject({ funds: cap });
    country.stockpile.funds = 1_000;
    expect(runtime.cheatGiveResource(1, 'funds', cap).ok).toBe(false);
    runtime.session.setCampaignSpeed(10);
    expect(runtime.projection(1).ownCountry?.stockpileCap).toMatchObject({ funds: Math.max(50_000, country.income.funds * 78 * 10) });
    expect(runtime.cheatGiveResource(1, 'funds', cap).ok).toBe(true);
    runtime.session.setCampaignSpeed(1);
    expect(country.stockpile.funds).toBe(cap);
  });

  it('applies validated authoritative debug cheats', () => {
    const runtime = new GameRuntime(tinyWorld());
    expect(runtime.cheatBuild(0, 'barracks', 5)).toMatchObject({ ok: true });
    expect(runtime.session.state.provinceBuildings[0].barracks).toBe(5);
    const beforeArmies = Object.keys(runtime.session.state.armies).length;
    expect(runtime.cheatSpawnUnit(0, 2, 'medium-tank')).toMatchObject({ ok: true });
    expect(Object.keys(runtime.session.state.armies)).toHaveLength(beforeArmies + 1);
    const beforeFunds = runtime.session.state.countries[2].stockpile.funds;
    expect(runtime.cheatGiveResource(2, 'funds', 1234.5)).toMatchObject({ ok: true });
    expect(runtime.session.state.countries[2].stockpile.funds).toBe(beforeFunds + 1234.5);
    expect(runtime.cheatBuild(999, 'industry', 5)).toMatchObject({ ok: false });
  });

  it('keeps two claimed player campaigns isolated through diplomacy, trade, conflict, and save/reconnect', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'ironfronts-multiplayer-smoke-'));
    const persistence = new GamePersistence(path.join(directory, 'game.json'));
    try {
      const runtime = new GameRuntime(tinyWorld());
      expect(runtime.join('player-alice', 1, 'Alice')).toMatchObject({ ok: true });
      expect(runtime.join('player-bob', 2, 'Bob')).toMatchObject({ ok: true });
      expect(runtime.join('player-charlie', 1)).toMatchObject({ ok: false });
      expect(runtime.join('player-alice', 2)).toMatchObject({ ok: false });
      expect(runtime.join('player-alice', 1)).toMatchObject({ ok: true });

      const aliceArmy = Object.values(runtime.session.state.armies).find((a) => a.ownerCountryId === 1)!;
      const bobArmy = Object.values(runtime.session.state.armies).find((a) => a.ownerCountryId === 2)!;
      expect(runtime.command(1, { type: 'stopArmy', armyId: bobArmy.id })).toMatchObject({ ok: false, reason: 'Not your army.' });
      expect(runtime.command(2, { type: 'stopArmy', armyId: aliceArmy.id })).toMatchObject({ ok: false, reason: 'Not your army.' });
      expect(runtime.command(1, { type: 'build', provinceId: 5, buildingId: 'barracks' })).toMatchObject({ ok: false, reason: 'Not your province.' });

      const viewAlice = runtime.projection(1);
      const viewBob = runtime.projection(2);
      expect(viewAlice.ownCountry?.id).toBe(1);
      expect(viewBob.ownCountry?.id).toBe(2);
      expect(viewAlice.countries[1].username).toBe('Alice');
      expect(viewBob.countries[2].username).toBe('Bob');
      expect(Object.keys(viewAlice.provinceBuildings).every((p) => runtime.session.state.provinceOwners[Number(p)] === 1)).toBe(true);
      expect(Object.keys(viewBob.provinceBuildings).every((p) => runtime.session.state.provinceOwners[Number(p)] === 2)).toBe(true);

      const alice = runtime.session.state.countries[1];
      const bob = runtime.session.state.countries[2];
      Object.assign(alice.stockpile, { metal: 300, oil: 300 });
      Object.assign(bob.stockpile, { metal: 300, oil: 300 });
      delete alice.stockpileCap;
      delete bob.stockpileCap;
      expect(runtime.command(1, {
        type: 'proposeTreaty', targetCountryId: 2, durationDays: 2,
        articles: {
          from: [{ kind: 'rightOfWay' }, { kind: 'transfer', resource: 'metal', amount: 40 }],
          to: [{ kind: 'transfer', resource: 'oil', amount: 10 }],
        },
      }).ok).toBe(true);
      const treaty = Object.values(runtime.session.state.treaties ?? {}).find((item) => item.status === 'pending')!;
      expect(runtime.command(1, { type: 'respondTreaty', treatyId: treaty.id, action: 'accept' }).ok).toBe(false);
      expect(runtime.command(2, { type: 'respondTreaty', treatyId: treaty.id, action: 'accept' }).ok).toBe(true);
      expect(runtime.command(2, { type: 'respondTreaty', treatyId: treaty.id, action: 'accept' }).ok).toBe(false);
      expect(alice.stockpile).toMatchObject({ metal: 260, oil: 310 });
      expect(bob.stockpile).toMatchObject({ metal: 340, oil: 290 });

      expect(runtime.command(1, { type: 'declareWar', targetCountryId: 2 }).ok).toBe(true);
      for (let step = 0; step < 20; step++) runtime.tick(1 / 3600);
      const tickBeforeSave = runtime.session.state.simulationTick;

      await persistence.save({ formatVersion: 2, gameId: 'world-at-war-2', gameVersion: 'world-at-war@4',
        worldHash: 'qa-world', savedAtEpochMs: Date.now(), gameStartedAtEpochMs: Date.UTC(1939, 8, 1),
        runtime: runtime.snapshot() });
      const saved = await persistence.load();
      const resumed = new GameRuntime(tinyWorld(), saved!.runtime);
      expect(resumed.seat('player-alice')).toBe(1);
      expect(resumed.seat('player-bob')).toBe(2);
      expect(resumed.seat('player-charlie')).toBeNull();
      expect(resumed.session.state.treaties?.[treaty.id].status).toBe('breached');
      expect(resumed.projection(1).ownCountry?.id).toBe(1);
      expect(resumed.projection(2).ownCountry?.id).toBe(2);
      expect(resumed.session.state.simulationTick).toBe(tickBeforeSave);
      resumed.tick(1 / 3600);
      expect(resumed.session.state.simulationTick).toBeGreaterThan(tickBeforeSave);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('round-trips authoritative state and permanent seats through game.json', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'ironfronts-game-'));
    const persistence = new GamePersistence(path.join(directory, 'game.json'));
    try {
      const runtime = new GameRuntime(tinyWorld());
      expect(runtime.join('account-a', 1, 'FieldMarshal')).toMatchObject({ ok: true });
      expect(runtime.join('account-b', 2)).toMatchObject({ ok: true });
      runtime.session.state.provinceOwners[5] = 1;
      runtime.tick(2 / 1800);
      await persistence.save({
        formatVersion: 2,
        gameId: 'world-at-war-2',
        gameVersion: 'world-at-war@2',
        worldHash: 'test-world',
        savedAtEpochMs: 2_000,
        gameStartedAtEpochMs: 1_000,
        runtime: runtime.snapshot(),
      });
      const saved = await persistence.load();
      const restored = new GameRuntime(tinyWorld(), saved!.runtime);
      expect(restored.seat('account-a')).toBe(1);
      expect(restored.seat('account-b')).toBe(2);
      expect(restored.projection(1).countries[1].username).toBe('FieldMarshal');
      expect(restored.seatsWithoutUsernames()).toEqual(['account-b']);
      expect(restored.session.gameTimeHours).toBeCloseTo(2 / 1800, 5);
      expect(restored.session.state.countries[1].controller).toBe('player');
      expect(restored.session.state.provinceOwners[5]).toBe(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
