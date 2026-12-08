import { describe, expect, it } from 'vitest';
import { stepCombat } from '../../src/game/combat';
import { issueAttack } from '../../src/game/commands/attack';
import { COMBAT_DAMAGE_SCALE } from '../../src/game/combat/constants';
import { calculateFrontageDamage } from '../../src/game/combat/damage';
import { GAME_STATE_VERSION, emptyStockpile, type GameState } from '../../src/game/game-state';
import { buildLandGraph } from '../../src/game/movement/graph';
import type { SimContext } from '../../src/game/sim-context';
import type { ArmyStack } from '../../src/game/units/army';
import { UNIT_TYPES } from '../../src/game/units/unit-catalog';
import type { WorldData } from '../../src/game/world-data';

function army(
  id: string, ownerCountryId: number, typeId: string, count: number, x = 100, node = 0,
): ArmyStack {
  const type = UNIT_TYPES.find((unit) => unit.id === typeId)!;
  return {
    id, ownerCountryId, name: id, x, z: 100, graphNodeId: node,
    units: [{ typeId, count, hp: count * type.maxHp, experience: 0 }],
    status: 'idle', order: null,
  };
}

function context(armies: Record<string, ArmyStack>, relations: Record<string, 'war'>): SimContext {
  const graph = buildLandGraph(
    new Float32Array([100, 100, 200, 100, 1, 0, 0, 0]), 1_000, 500,
  );
  const world: WorldData = {
    width: 1_000, height: 500, provinces: [],
    countries: [
      { id: 1, name: 'A', color: '#fff', capitalProvinceId: -1 },
      { id: 2, name: 'B', color: '#000', capitalProvinceId: -1 },
    ],
    provinceOwner: () => 0, provinceAt: () => -1, terrainClassAt: () => 0,
    connections: new Float32Array(0)
  };
  const state: GameState = {
    version: GAME_STATE_VERSION, seed: 1, scenarioId: 'OP-1939-01', mode: 'campaign',
    fogOfWar: false, economyEnabled: false,
    clock: { gameTimeHours: 0, startDate: 'x' }, simulationTick: 0,
    countries: {
      1: { id: 1, name: 'A', color: '#fff', controller: 'player', stockpile: emptyStockpile(), income: emptyStockpile(), industryCapacity: 1 },
      2: { id: 2, name: 'B', color: '#000', controller: 'ai', stockpile: emptyStockpile(), income: emptyStockpile(), industryCapacity: 1 },
    },
    provinceOwners: {}, provinceBuildings: {}, productionQueues: {},
    constructionQueues: {}, rallyPoints: {}, armies, battles: {}, battleFronts: {},
    relations, nextArmyId: 10, nextBattleId: 1,
    nextOrderId: 1, nextEventId: 1,
  };
  return { state, graph, world };
}

describe('v2 continuous combat', () => {
  it('contains translated armor-specific damage-per-hour profiles', () => {
    const rate = (soft: number, light: number, heavy: number) => ({
      soft: soft * COMBAT_DAMAGE_SCALE,
      light: light * COMBAT_DAMAGE_SCALE,
      heavy: heavy * COMBAT_DAMAGE_SCALE,
      ship: heavy * .2 * COMBAT_DAMAGE_SCALE, submarine: heavy * .04 * COMBAT_DAMAGE_SCALE,
    });
    expect(UNIT_TYPES.filter((unit) => unit.level === 1 && !unit.domain && !['militia', 'anti-air'].includes(unit.id)).map((unit) => [unit.id, unit.attack, unit.defense])).toEqual([
      ['infantry', rate(8, 4.4, 2.4), rate(6, 3.3, 1.8)],

      ['armored-car', rate(6.6, 4.2, 2.1), rate(7.7, 4.9, 2.45)],
      ['light-tank', rate(16.8, 14.7, 9.8), rate(14.4, 12.6, 8.4)],
      ['medium-tank', rate(26.4, 23.1, 15.4), rate(24, 21, 14)],
      ['heavy-tank', rate(31, 28, 21), rate(28, 25, 20)],
      ['artillery', rate(29.9, 23.4, 32.5), rate(3.45, 2.7, 3.75)],
    ]);
  });

  it('applies frontage-capped simultaneous damage on every elapsed-hour step', () => {
    const attackers = army('attackers', 1, 'infantry', 12);
    attackers.status = 'moving';
    attackers.order = {
      path: [1], destX: 200, destZ: 100, intent: 'attack',
      target: { kind: 'position', x: 200, z: 100 }, edgeProgress: 0,
    };
    const defenders = army('defenders', 2, 'infantry', 20);
    const ctx = context({ attackers, defenders }, { '1:2': 'war' });

    stepCombat(ctx, 0.05);
    expect(defenders.units[0].hp).toBeCloseTo(2_000 - (80 * COMBAT_DAMAGE_SCALE / Math.sqrt(10) * 0.05), 8);
    expect(attackers.units[0].hp).toBeCloseTo(1_200 - (60 * COMBAT_DAMAGE_SCALE / Math.sqrt(10) * 0.05), 8);
    expect(defenders.units[0].count).toBe(20); // overflow absorbed pooled damage
    const afterFirstTick = defenders.units[0].hp;
    stepCombat(ctx, 0.05);
    expect(defenders.units[0].hp).toBeLessThan(afterFirstTick);


  });

  it('lets peaceful overlapping armies pass without battle or war', () => {
    const ctx = context({
      a: army('a', 1, 'infantry', 2),
      b: army('b', 2, 'infantry', 2),
    }, {});
    stepCombat(ctx, 0.05);
    expect(ctx.state.battles).toEqual({});
    expect(ctx.state.relations).toEqual({});
    expect(ctx.state.armies.a.status).toBe('idle');
    expect(ctx.state.armies.b.status).toBe('idle');
  });

  it('finds a stronger firing line beyond a weaker intermediate size', () => {
    const strong = army('strong', 1, 'infantry', 1);
    const support = army('support', 1, 'militia', 1);
    const target = army('target', 2, 'infantry', 10);
    const fire = () => calculateFrontageDamage([strong, support], 'attack', [target], 1, undefined,
      (shooter) => ({ soft: shooter === strong ? 100 : 40, light: 0, heavy: 0 }));

    expect(fire()).toMatchObject({ frontageUsed: 1, damage: [{ amount: 100 }] });
    support.units[0].count = 2;
    support.units[0].hp *= 2;
    const result = fire();
    expect(result.frontageUsed).toBe(3);
    expect(result.damage[0].amount).toBeCloseTo(180 / Math.sqrt(3));
  });

  it('uses the targets’ actual protection when deciding whether support adds damage', () => {
    const infantry = army('infantry', 1, 'infantry', 1);
    const support = army('support', 1, 'artillery', 1);
    const garrison = army('garrison', 2, 'infantry', 1);
    garrison.stance = 'defend';
    const tank = army('tank', 2, 'heavy-tank', 1);
    tank.units[0].hp = 100;

    const result = calculateFrontageDamage([infantry, support], 'attack', [garrison, tank], 1, undefined,
      (shooter) => shooter === infantry ? { soft: 100, light: 0, heavy: 0 } : { soft: 0, light: 0, heavy: 40 });

    expect(result.frontageUsed).toBe(2);
    expect(result.damage.reduce((sum, hit) => sum + hit.amount, 0)).toBeCloseTo(60 / Math.sqrt(2));
  });

  it('applies continuous ranged artillery damage without a cooldown', () => {
    const battery = army('battery', 1, 'artillery', 11, 100, 0);
    const target = army('target', 2, 'medium-tank', 1, 200, 1);
    const ctx = context({ battery, target }, { '1:2': 'war' });
    const events = stepCombat(ctx, 0.05);
    expect(ctx.state.armies.target.units[0].hp).toBeLessThan(190);
    expect(events.some((event) => event.kind === 'bombardment')).toBe(true);
    stepCombat(ctx, 2);
    expect(ctx.state.armies.target).toBeUndefined();
  });

  it('automatically targets the nearest enemy and can explicitly bombard a unit in a battle', () => {
    const battery = army('battery', 1, 'artillery', 1, 100, 0);
    const engaged = army('engaged', 2, 'infantry', 4, 200, 1);
    const ally = army('ally', 1, 'infantry', 4, 200, 1);
    const nearer = army('nearer', 2, 'infantry', 4, 160, 1);
    const ctx = context({ battery, engaged, ally, nearer }, { '1:2': 'war' });
    stepCombat(ctx, 0.01);
    expect(engaged.status).toBe('engaged');
    expect(battery.artillery?.targetArmyId).toBe('nearer');

    expect(issueAttack(ctx, {
      type: 'attackArmy', countryId: 1, armyId: battery.id, target: { kind: 'army', armyId: engaged.id },
    })).toMatchObject({ ok: true });
    const events = stepCombat(ctx, 0.01);
    expect(events).toContainEqual(expect.objectContaining({
      kind: 'bombardment', armyId: battery.id, targetArmyId: engaged.id,
    }));
    expect(battery.artillery).toMatchObject({ targetArmyId: engaged.id, manualTarget: true });
  });
});
