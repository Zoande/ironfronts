import { describe, expect, it } from 'vitest';
import { stepCombat } from '../../src/game/combat';
import { GAME_STATE_VERSION, emptyStockpile, type GameState } from '../../src/game/game-state';
import { buildLandGraph } from '../../src/game/movement/graph';
import { projectArmyView } from '../../src/game/player-view';
import { issueAttack } from '../../src/game/commands/attack';
import type { SimContext } from '../../src/game/sim-context';
import { makeGroup, stackHp, type ArmyStack } from '../../src/game/units/army';
import type { WorldData } from '../../src/game/world-data';

function army(id: string, ownerCountryId: number, x: number, node: number): ArmyStack {
  return {
    id, ownerCountryId, name: id, x, z: 100, graphNodeId: node,
    units: [makeGroup('infantry', 4)], status: 'idle', order: null,
  };
}

function context(fogOfWar = false): SimContext {
  const attackers = army('attackers', 1, 100, 0);
  attackers.status = 'moving';
  attackers.stance = 'attack';
  attackers.order = {
    path: [1], destX: 200, destZ: 100, intent: 'attack',
    target: { kind: 'position', x: 200, z: 100 }, edgeProgress: 0,
  };
  const defenders = army('defenders', 2, 100, 0);
  defenders.stance = 'defend';
  const graph = buildLandGraph(new Float32Array([100, 100, 200, 100, 1, 0, 0, 0]), 1_000, 500);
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
    fogOfWar, economyEnabled: false,
    clock: { gameTimeHours: 0, startDate: 'x' }, simulationTick: 1,
    countries: {
      1: { id: 1, name: 'A', color: '#fff', controller: 'player', stockpile: emptyStockpile(), income: emptyStockpile(), industryCapacity: 1 },
      2: { id: 2, name: 'B', color: '#000', controller: 'ai', stockpile: emptyStockpile(), income: emptyStockpile(), industryCapacity: 1 },
    },
    provinceOwners: {}, provinceBuildings: {}, productionQueues: {}, constructionQueues: {}, rallyPoints: {},
    armies: { attackers, defenders }, battles: {}, battleFronts: {}, relations: { '1:2': 'war' },
    nextArmyId: 10, nextBattleId: 1, nextOrderId: 1, nextEventId: 1,
  };
  return { state, graph, world };
}

describe('authoritative combat projection', () => {
  it('lets artillery bombard an unidentified contact and projects its actual fire rate', () => {
    const ctx = context(true);
    const { attackers, defenders } = ctx.state.armies;
    attackers.status = 'idle';
    attackers.units = [makeGroup('artillery', 2)];
    attackers.order = null;
    defenders.x = attackers.x + 120;
    expect(projectArmyView(ctx.state, ctx.world, 1, defenders.id)).toMatchObject({
      contact: 'contact', composition: null,
    });
    expect(issueAttack(ctx, {
      type: 'attackArmy', countryId: 1, armyId: attackers.id,
      target: { kind: 'army', armyId: defenders.id },
    }).ok).toBe(true);

    const before = stackHp(defenders);
    stepCombat(ctx, 0.01);
    const projected = projectArmyView(ctx.state, ctx.world, 1, attackers.id)!;
    expect(projected.battleFronts).toEqual([]);
    expect(projected.artillery?.targetArmyId).toBe(defenders.id);
    expect(projected.artillery?.outgoingDamagePerGameHour).toBeCloseTo((before - stackHp(defenders)) / 0.01, 8);
    expect(before).toBeGreaterThan(stackHp(defenders));
    expect(projectArmyView(ctx.state, ctx.world, 1, defenders.id)?.composition).toBeNull();

    attackers.artillery!.targetArmyId = null;
    attackers.artillery!.manualTarget = false;
    defenders.x = attackers.x + 60;
    stepCombat(ctx, 0.01);
    expect(projectArmyView(ctx.state, ctx.world, 1, attackers.id)?.artillery?.targetArmyId).toBe(defenders.id);
    expect(projectArmyView(ctx.state, ctx.world, 1, defenders.id)?.composition?.hp).toBe(stackHp(defenders));

    defenders.x = attackers.x + 400;
    stepCombat(ctx, 0.01);
    expect(projectArmyView(ctx.state, ctx.world, 1, attackers.id)?.artillery?.outgoingDamagePerGameHour).toBeUndefined();
  });

  it('projects the exact current damage rates used by the next combat step', () => {
    const ctx = context();
    stepCombat(ctx, 0);
    const projected = projectArmyView(ctx.state, ctx.world, 1, 'attackers', undefined, 2)!;
    const front = projected.battleFronts![0];
    const friendlyBefore = stackHp(ctx.state.armies.attackers);
    const enemyBefore = stackHp(ctx.state.armies.defenders);

    stepCombat(ctx, 0.01);

    expect(enemyBefore - stackHp(ctx.state.armies.defenders)).toBeCloseTo(front.outgoingDamagePerGameHour * 0.01, 8);
    expect(friendlyBefore - stackHp(ctx.state.armies.attackers)).toBeCloseTo(front.incomingDamagePerGameHour * 0.01, 8);
    expect(front.estimatedGameHours).toBeCloseTo(Math.min(
      front.enemyHp / front.outgoingDamagePerGameHour,
      front.friendlyHp / front.incomingDamagePerGameHour,
    ), 8);
    expect(front.estimatedRealSeconds).toBeCloseTo(front.estimatedGameHours! / 2, 8);
  });

  it('projects current casualties and the active combat modifiers', () => {
    const ctx = context();
    stepCombat(ctx, 0);
    stepCombat(ctx, 0.01);
    const front = projectArmyView(ctx.state, ctx.world, 1, 'attackers')!.battleFronts![0];

    expect(front.friendlyCasualties).toBeGreaterThan(0);
    expect(front.enemyCasualties).toBeGreaterThan(0);
    expect(front.friendlyModifiers).toMatchObject({
      frontageUsed: 4,
      frontageLimit: 10,
      coordination: 0.5,
      stanceOutput: 1.25,
    });
    expect(front.enemyModifiers).toMatchObject({
      frontageUsed: 4,
      frontageLimit: 10,
      coordination: 0.5,
      protection: 0.8,
    });
  });

  it('projects the firing units selected by the matchup rather than all available troops', () => {
    const ctx = context();
    ctx.state.armies.attackers.units = [makeGroup('heavy-tank', 3), makeGroup('militia', 7)];
    stepCombat(ctx, 0);

    const front = projectArmyView(ctx.state, ctx.world, 1, 'attackers')!.battleFronts![0];
    expect(front.friendlyModifiers).toMatchObject({ frontageUsed: 3, frontageLimit: 10, coordination: 1 / Math.sqrt(3) });
  });

  it.each([[1, 1.1], [2, 1.3], [3, 1.5], [4, 2], [5, 3]])(
    'applies level %i Fort damage to the defending side only',
    (level, multiplier) => {
      const original = context();
      const ctx: SimContext = { ...original, world: {
        ...original.world, provinceAt: () => 1,
        provinces: [{ id: 1, center: [100, 100], terrainId: 0, population: 0, coastal: false, urban: false }],
      } };
      ctx.state.provinceOwners[1] = 2;
      const buildings = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, fort: 0 };
      ctx.state.provinceBuildings[1] = buildings;
      stepCombat(ctx, 0);
      const view = () => projectArmyView(ctx.state, ctx.world, 1, 'attackers')!.battleFronts![0];
      const baseline = view();
      buildings.fort = level;

      const projected = view();
      expect(projected.outgoingDamagePerGameHour).toBeCloseTo(baseline.outgoingDamagePerGameHour);
      expect(projected.incomingDamagePerGameHour).toBeCloseTo(baseline.incomingDamagePerGameHour * multiplier);
      expect(projected.enemyModifiers?.fortification).toBe(multiplier);

      const before = stackHp(ctx.state.armies.attackers);
      stepCombat(ctx, 0.01);
      expect(before - stackHp(ctx.state.armies.attackers)).toBeCloseTo(projected.incomingDamagePerGameHour * 0.01);
      const fortifiedRate = view().incomingDamagePerGameHour;
      ctx.state.armies.defenders.x += 1;
      expect(view().incomingDamagePerGameHour).toBeCloseTo(fortifiedRate / multiplier);
      ctx.state.armies.defenders.x -= 1;
      ctx.state.provinceOwners[1] = 1;
      expect(view().incomingDamagePerGameHour).toBeCloseTo(fortifiedRate / multiplier);
      expect(view().friendlyModifiers.fortification).toBe(1);
    },
  );
});
