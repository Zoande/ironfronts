import { describe, expect, it } from 'vitest';
import { aiMemory, assess, combatStrength, indexArmies, indexProvinces } from '../../src/game/ai/assessment';
import { observeArmies } from '../../src/game/ai/observations';
import { availableStacks } from '../../src/game/ai/policies/defense';
import { produceUnits } from '../../src/game/ai/policies/economy';
import { commandAirForces, developAirForces } from '../../src/game/ai/policies/air-warfare';
import { assessDiplomacy, assessTreaty } from '../../src/game/diplomacy/assessment';
import { createTransportManifestation } from '../../src/game/naval/transport';
import { unitType } from '../../src/game/units/unit-catalog';
import { makeGroup } from '../../src/game/units/army';
import { army, fixture } from '../helpers/simulation';

function campaign() {
  const sim = fixture();
  const ctx = { ...sim, wallTimeMs: 1_700_000_000_000,
    world: { ...sim.world, provinceAt: (x: number) => x < 120 ? 10 : 11 } };
  Object.assign(ctx.state, { fogOfWar: true });
  ctx.state.provinceOwners = { 10: 1, 11: 2, 12: 1, 13: 2 };
  ctx.state.countries[1].controller = 'ai';
  ctx.state.relations['1:2'] = 'war';
  return ctx;
}
const situation = (ctx: ReturnType<typeof campaign>) =>
  assess(ctx, aiMemory(ctx.state), 1, indexArmies(ctx.state), indexProvinces(ctx));

describe('fair and modest AI planning', () => {
  it('ignores hidden armies and treats partial contacts independently of secret composition', () => {
    const ctx = campaign();
    const observer = army('observer', 1, 100, 100, 0, 'infantry', 3);
    const sight = unitType('infantry');
    const contact = army('contact', 2, 100 + (sight.visionInner + sight.visionOuter) / 2, 100, 1, 'infantry', 1);
    const hidden = army('hidden', 2, 900, 600, 1, 'heavy-tank', 100);
    ctx.state.armies = { observer, contact, hidden };
    const known = observeArmies(ctx.state, ctx.world, 1);
    expect(known.find(item => item.id === 'hidden')).toBeUndefined();
    expect(known.find(item => item.id === 'contact')).toEqual({ id: 'contact', ownerCountryId: 2,
      x: contact.x, z: contact.z, contact: 'contact' });
    const first = situation(ctx);
    const treatyScore = () => assessTreaty(ctx.state, assessDiplomacy(ctx.state, ctx.world), 2, 1, 'ceasefire').base;
    const firstScore = treatyScore();
    contact.units[0].count = 500;
    contact.units[0].hp = 50_000;
    contact.supply = 0;
    contact.order = { path: [0], destX: 100, destZ: 100, intent: 'attack', edgeProgress: 0 };
    hidden.x = 800;
    hidden.units[0].count = 1_000;
    const second = situation(ctx);
    expect(second.enemyArmies).toEqual(first.enemyArmies);
    expect(second.capital?.threatStrength).toBe(first.capital?.threatStrength);
    expect(treatyScore()).toBe(firstScore);
    contact.x = 110;
    expect(observeArmies(ctx.state, ctx.world, 1).find(item => item.id === contact.id)?.units?.[0].count).toBe(500);
  });

  it('never counts ships, embarked troops or a stale road node as a land capital garrison', () => {
    const ctx = campaign();
    const garrison = army('garrison', 1, 100, 100, 0, 'infantry', 3);
    const fleet = army('fleet', 1, 700, 100, 0, 'battleship', 1);
    fleet.status = 'atSea';
    const transport = army('cargo', 1, 800, 100, 0, 'infantry', 30);
    transport.transport = createTransportManifestation(transport, 1);
    transport.status = 'atSea';
    const stale = army('stale', 1, 700, 300, 0, 'infantry', 20);
    ctx.state.armies = { garrison, fleet, transport, stale };
    const assessed = situation(ctx);
    expect(assessed.capital?.garrison.map(item => item.id)).toEqual(['garrison']);
    expect(assessed.capital?.garrisonStrength).toBeCloseTo(300);
    expect(assessed.armies).not.toContain(fleet);
    expect(assessed.armies).not.toContain(transport);
    expect(availableStacks(assessed)).not.toContain(garrison);
  });

  it('uses readiness and observed armor matchups without turning ship HP into land power', () => {
    const force = army('force', 1, 100, 100, 0, 'infantry', 3);
    const soft = army('soft', 2, 100, 100, 0, 'infantry', 3);
    const armored = army('armor', 2, 100, 100, 0, 'heavy-tank', 3);
    expect(combatStrength(force, armored)).toBeLessThan(combatStrength(force, soft));
    const full = combatStrength(force);
    force.supply = 0;
    expect(combatStrength(force)).toBeCloseTo(full * .4);
    expect(combatStrength(army('ship', 1, 100, 100, 0, 'battleship', 30))).toBe(0);
  });

  it('retains the one-order ordinary recruitment budget and prefers an idle eligible facility', () => {
    const ctx = campaign();
    ctx.state.provinceOwners[11] = 1;
    ctx.state.provinceBuildings[11] = { barracks: 1, tankPlant: 0, ordnance: 0, missileSite: 0 };
    Object.assign(ctx.state.countries[1].stockpile, { funds: 10_000, food: 10_000, manpower: 1_000 });
    Object.assign(ctx.state.countries[1].income, { funds: 100, food: 100 });
    produceUnits(ctx, situation(ctx));
    expect(Object.values(ctx.state.productionQueues).flat()).toHaveLength(1);
    produceUnits(ctx, situation(ctx));
    expect(Object.values(ctx.state.productionQueues).flat()).toHaveLength(2);
    expect(ctx.state.productionQueues[10]).toHaveLength(1);
    expect(ctx.state.productionQueues[11]).toHaveLength(1);
  });

  it('does not tailor air recruitment to hidden enemy aircraft or expand beyond its small roster budget', () => {
    const setup = (withHiddenAir: boolean) => {
      const ctx = campaign();
      ctx.state.provinceBuildings[10].aircraftFactory = 1;
      Object.assign(ctx.state.countries[1].stockpile, { funds: 25_000, metal: 5_000, oil: 3_000, manpower: 1_000 });
      if (withHiddenAir) {
        const hidden = army('hidden', 2, 900, 600, 1, 'light-fighter', 10);
        hidden.air = { mode: 'airborne' };
        ctx.state.armies.hidden = hidden;
      }
      developAirForces(ctx, situation(ctx), Object.values(ctx.state.armies));
      return ctx;
    };
    expect(setup(true).state.productionQueues).toEqual(setup(false).state.productionQueues);
    const ctx = setup(false);
    ctx.state.productionQueues = {};
    const wing = army('wing', 1, 100, 100, 0, 'light-fighter', 4);
    wing.air = { mode: 'grounded', homeProvinceId: 10 };
    ctx.state.armies.wing = wing;
    developAirForces(ctx, situation(ctx), []);
    expect(Object.values(ctx.state.productionQueues).flat()).toHaveLength(0);
  });

  it.each([
    { label: 'destroyer-only', types: ['destroyer'], attacks: true },
    { label: 'exposed mixed fleet', types: ['destroyer', 'submarine'], attacks: true },
    { label: 'wholly submerged fleet', types: ['submarine'], attacks: false },
  ])('uses the observed submerged classification for a $label', ({ types, attacks }) => {
    const ctx = campaign();
    Object.assign(ctx.state, { fogOfWar: false });
    ctx.state.provinceBuildings[10].airbase = 1;
    const wing = army('wing', 1, 100, 100, 0, 'light-fighter', 1);
    wing.air = { mode: 'grounded', homeProvinceId: 10 };
    const target = army('target', 2, 150, 100, 1, types[0], 1);
    target.status = 'atSea';
    target.units = types.map(type => makeGroup(type, 1));
    ctx.state.armies = { wing, target };
    commandAirForces(ctx, situation(ctx), [wing], []);
    if (attacks) expect(wing.air.mission).toMatchObject({ kind: 'attack', targetArmyId: target.id });
    else expect(wing.air.mission).toBeUndefined();
  });

  it('recalls a stale AI patrol after a quiet interval but retains a useful patrol', () => {
    const setup = (useful: boolean) => {
      const ctx = campaign();
      ctx.state.provinceBuildings[10].airbase = 1;
      const wing = army('patrol', 1, 200, 100, 1, 'light-fighter', 1);
      wing.air = { mode: 'airborne', homeProvinceId: 10, mission: { kind: 'patrol', center: { x: 200, z: 100 } } };
      ctx.state.armies[wing.id] = wing;
      if (useful) ctx.state.armies.enemy = army('enemy', 2, 210, 100, 1, 'infantry', 3);
      commandAirForces(ctx, situation(ctx), [wing], []);
      expect(wing.air.mission?.kind).toBe('patrol');
      ctx.wallTimeMs += 10 * 60_000 + 1;
      commandAirForces(ctx, situation(ctx), [wing], []);
      return wing;
    };
    expect(setup(false).air?.mission?.kind).toBe('return');
    expect(setup(true).air?.mission?.kind).toBe('patrol');
  });
});
