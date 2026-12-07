import { describe, expect, it } from 'vitest';
import { GameSession } from '../../src/game/game-session';
import { emptyStockpile, type UpkeepResource } from '../../src/game/game-state';
import { supplyEffectiveness } from '../../src/game/combat/supply';
import { UPKEEP_RESOURCES } from '../../src/game/economy/shortages';
import { unitType } from '../../src/game/units/unit-catalog';
import { projectArmyView } from '../../src/game/player-view';
import { army, fixture } from '../helpers/simulation';

const COUNT = 1_000;
const CAPACITY = COUNT * 100;
const QUARTER = .25;
const SMALL_STEP = QUARTER / 100;
const hourlyDemand = (resource: UpkeepResource) => (unitType('infantry').upkeep[`${resource}PerHour`] ?? 0) * COUNT;

function campaign(initialReserve = 0, incomeCoverage = 0): GameSession {
  const ctx = fixture();
  Object.assign(ctx.state, { economyEnabled: true });
  ctx.state.provinceEconomies = Object.fromEntries(ctx.world.provinces.map(province => [province.id, {
    resource: province.id === 10 && incomeCoverage > 0 ? 'food' : 'metal',
    baseProduction: { ...emptyStockpile(),
      ...(province.id === 10 && incomeCoverage > 0
        ? { funds: hourlyDemand('funds') * incomeCoverage, food: hourlyDemand('food') * incomeCoverage }
        : { metal: 1e-9 }) },
    productionCapacity: 1, constructionCapacity: 1,
  }]));
  const force = army('force', 1, 100, 100, 0, 'infantry', COUNT);
  force.supply = initialReserve;
  ctx.state.armies = { force };
  return GameSession.restore(ctx.state, ctx.world, 1);
}

function fundStep(session: GameSession, hours: number): number {
  let paid = 0;
  for (const resource of UPKEEP_RESOURCES) {
    const amount = hourlyDemand(resource) * hours;
    session.state.countries[1].stockpile[resource] += amount;
    paid += amount;
  }
  return paid;
}

describe('actual GameSession supply payment cadence', () => {
  it('cannot fund the last substep to receive a whole quarter-hour of replenishment', () => {
    const session = campaign();
    let paid = 0;
    for (let quarter = 0; quarter < 4; quarter++) {
      for (let tick = 0; tick < 100; tick++) {
        if (tick === 99) paid += fundStep(session, SMALL_STEP);
        session.tick(SMALL_STEP, { planAi: false });
      }
      expect(session.state.armies.force.supply).toBeCloseTo(CAPACITY * .01 * QUARTER * (quarter + 1));
    }
    expect(paid).toBeCloseTo(10);
    expect(session.state.armies.force.supply).toBeCloseTo(1_000);
    expect(supplyEffectiveness(session.state.armies.force)).toBeLessThan(1);
    expect(session.state.countries[1].coverage?.funds).toBeCloseTo(1); // Last income tick alone is misleading.
    expect(session.state.countries[1].supplyCoverage?.funds).toBeCloseTo(.01);
    expect(projectArmyView(session.state, session.world, 1, 'force')?.supply?.refillMultiplier).toBeCloseTo(.01);
  });

  it.each([49, 99])('preserves demand and payment across a midinterval restore with funding at tick %i', fundingTick => {
    const run = (restore: boolean) => {
      let session = campaign();
      for (let tick = 0; tick < 100; tick++) {
        if (tick === fundingTick) fundStep(session, SMALL_STEP);
        session.tick(SMALL_STEP, { planAi: false });
        if (tick === 49 && restore) {
          const ledger = structuredClone(session.state.countries[1].supplyPayment);
          expect(ledger?.hours).toBeCloseTo(.125);
          session.refreshDerivedState();
          expect(session.state.countries[1].supplyPayment).toEqual(ledger);
          session = GameSession.restore(JSON.parse(JSON.stringify(session.state)), session.world, 1);
          expect(session.state.countries[1].supplyPayment).toEqual(ledger);
          expect(session.state.clock.cadence?.supplyHours).toBeCloseTo(.125);
        }
      }
      return session;
    };
    const uninterrupted = run(false);
    const restored = run(true);
    expect(restored.state.armies.force.supply).toBeCloseTo(250);
    expect(restored.state.armies.force.supply).toBeCloseTo(uninterrupted.state.armies.force.supply!);
    expect(restored.state.countries[1].supplyCoverage).toEqual(uninterrupted.state.countries[1].supplyCoverage);
  });

  it('settles the same supported reserves with large, small and boundary-crossing tick partitions', () => {
    const partitions = [[1], Array(10).fill(.1), [.17, .23, .13, .47], Array(100).fill(.01)];
    for (const partition of partitions) {
      const session = campaign(0, .4);
      for (const hours of partition) session.tick(hours, { planAi: false });
      expect(session.state.armies.force.supply).toBeCloseTo(CAPACITY * .4);
      expect(session.state.countries[1].supplyCoverage?.funds).toBeCloseTo(.4);
      expect(session.state.clock.cadence?.supplyHours).toBeCloseTo(0);
      expect(session.state.countries[1].supplyPayment).toBeUndefined();
    }
  });

  it('keeps full-funding refill and gradual complete-nonpayment exhaustion in the session loop', () => {
    const funded = campaign(0, 1);
    funded.tick(1, { planAi: false });
    expect(funded.state.armies.force.supply).toBeCloseTo(CAPACITY);
    expect(supplyEffectiveness(funded.state.armies.force)).toBe(1);
    const unpaid = campaign(CAPACITY);
    unpaid.tick(1, { planAi: false });
    expect(unpaid.state.armies.force.supply).toBeCloseTo(CAPACITY * 23 / 24);
    unpaid.tick(23, { planAi: false });
    expect(unpaid.state.armies.force.supply).toBeCloseTo(0);
    expect(supplyEffectiveness(unpaid.state.armies.force)).toBe(.4);
  });

  it('does not backfill an older snapshot’s unrecorded cadence with a newly funded tick', () => {
    const initial = campaign();
    initial.state.clock.cadence = { incomeHours: 0, supplyHours: .125 };
    delete initial.state.countries[1].supplyPayment;
    delete initial.state.countries[1].supplyCoverage;
    const restored = GameSession.restore(initial.state, initial.world, 1);
    fundStep(restored, .125);
    restored.tick(.125, { planAi: false });
    expect(restored.state.armies.force.supply).toBeCloseTo(CAPACITY * .125);
  });
});
