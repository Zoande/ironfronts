import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GamePersistence } from '../../apps/game-server/src/persistence';
import { GameRuntime } from '../../apps/game-server/src/runtime';
import { applyCommand } from '../../src/game/commands';
import { stepCombat } from '../../src/game/combat';
import { stepArtillery } from '../../src/game/combat/artillery';
import { addDamage, applyPendingDamage, type PendingDamage } from '../../src/game/combat/damage';
import { createTransportManifestation } from '../../src/game/naval/transport';
import { parseGameState } from '../../src/game/state-schema';
import { issueStrike } from '../../src/game/strike';
import { stackUnitCount } from '../../src/game/units/army';
import { unitType } from '../../src/game/units/unit-catalog';
import { army, fixture } from '../helpers/simulation';

function war() {
  const context = fixture();
  context.state.relations['1:2'] = 'war';
  context.state.combatRecords = { countries: {} };
  return context;
}

describe('authoritative campaign combat records', () => {
  it('counts group casualties once and caps credit at real units destroyed', () => {
    const { state } = war();
    const target = army('target', 2, 100, 100, 0, 'infantry', 10);
    const damage = new Map<string, PendingDamage>();
    addDamage(damage, [{ ref: { army: target, group: target.units[0] }, amount: 3 * unitType('infantry').maxHp }], 1);
    applyPendingDamage(state, damage);
    expect(stackUnitCount(target)).toBe(7);
    expect(state.combatRecords?.countries).toEqual({ 1: { kills: 3, deaths: 0 }, 2: { kills: 0, deaths: 3 } });

    addDamage(damage, [{ ref: { army: target, group: target.units[0] }, amount: 50_000 }], 1);
    applyPendingDamage(state, damage);
    expect(stackUnitCount(target)).toBe(0);
    applyPendingDamage(state, damage);
    expect(state.combatRecords?.countries).toEqual({ 1: { kills: 10, deaths: 0 }, 2: { kills: 0, deaths: 10 } });
  });

  it('splits simultaneous allied contributions proportionally and resolves ties by country ID', () => {
    const { state } = war();
    state.relations['2:3'] = 'war';
    state.relations['1:3'] = 'allied';
    const target = army('target', 2, 100, 100, 0, 'infantry', 5);
    const ref = { army: target, group: target.units[0] };
    const hp = unitType('infantry').maxHp;
    const damage = new Map<string, PendingDamage>();
    addDamage(damage, [{ ref, amount: hp }], 3);
    addDamage(damage, [{ ref, amount: 3 * hp }], 1);
    applyPendingDamage(state, damage);
    expect(stackUnitCount(target)).toBe(1);
    expect(state.combatRecords?.countries).toEqual({
      1: { kills: 3, deaths: 0 }, 2: { kills: 0, deaths: 4 }, 3: { kills: 1, deaths: 0 },
    });

    addDamage(damage, [{ ref, amount: hp }], 3);
    addDamage(damage, [{ ref, amount: hp }], 1);
    applyPendingDamage(state, damage);
    expect(state.combatRecords?.countries).toEqual({
      1: { kills: 4, deaths: 0 }, 2: { kills: 0, deaths: 5 }, 3: { kills: 1, deaths: 0 },
    });
  });

  it('credits both sides in a simultaneous land combat destruction', () => {
    const context = war();
    context.state.armies = {
      attackers: army('attackers', 1, 100, 100, 0, 'infantry', 2),
      defenders: army('defenders', 2, 100, 100, 0, 'infantry', 3),
    };
    stepCombat(context, 100);
    expect(Object.keys(context.state.armies)).toHaveLength(0);
    expect(context.state.combatRecords?.countries).toEqual({ 1: { kills: 3, deaths: 2 }, 2: { kills: 2, deaths: 3 } });
    stepCombat(context, 100);
    expect(context.state.combatRecords?.countries[1].kills).toBe(3);
  });

  it('tracks actual artillery losses', () => {
    const context = war();
    context.state.armies = {
      guns: army('guns', 1, 100, 100, 0, 'artillery', 2),
      target: army('target', 2, 140, 100, 0, 'infantry', 3),
    };
    stepArtillery(context, 100, []);
    expect(context.state.armies.target).toBeUndefined();
    expect(context.state.combatRecords?.countries).toEqual({ 1: { kills: 3, deaths: 0 }, 2: { kills: 0, deaths: 3 } });
  });

  it('credits destroyed naval units and counts each lost transport cargo unit once', () => {
    const context = war();
    const cargo = { ...army('cargo', 2, 701, 100, 0, 'infantry', 3), status: 'atSea' as const };
    const transport = createTransportManifestation(cargo, 1);
    const fleet = { ...army('fleet', 1, 700, 100, 0, 'battleship', 1), status: 'atSea' as const };
    context.state.armies = { cargo: { ...cargo, transport }, fleet };
    stepCombat(context, 1000);
    expect(context.state.armies).toEqual({});
    expect(context.state.combatRecords?.countries).toEqual({ 1: { kills: 3, deaths: 1 }, 2: { kills: 1, deaths: 3 } });
  });

  it('tracks hostile strike losses and excludes non-hostile collateral', () => {
    const base = war();
    const context = { ...base, world: { ...base.world, provinceAt: (x: number) => x >= 450 ? 13 : 10 } };
    context.state.provinceOwners[13] = 2;
    context.state.provinceBuildings[10].missileSite = 1;
    context.state.countries[1].warheads = 1;
    context.state.relations['1:3'] = 'allied';
    context.state.armies = {
      defender: army('defender', 2, 500, 100, 3, 'infantry', 4),
      ally: army('ally', 3, 500, 100, 3, 'infantry', 2),
      friendly: army('friendly', 1, 500, 100, 3, 'infantry', 1),
    };
    expect(issueStrike(context, { type: 'strike', countryId: 1, provinceId: 13, x: 500, z: 100 }).ok).toBe(true);
    expect(context.state.armies).toEqual({});
    expect(context.state.combatRecords?.countries).toEqual({ 1: { kills: 4, deaths: 0 }, 2: { kills: 0, deaths: 4 } });
  });

  it('keeps combat totals unchanged during ordinary splitting', () => {
    const context = war();
    context.state.armies.parent = army('parent');
    expect(applyCommand(context, { type: 'splitArmy', countryId: 1, armyId: 'parent',
      groups: [{ typeId: 'infantry', count: 1 }], x: 300, z: 100 }).ok).toBe(true);
    expect(Object.values(context.state.armies).map(stackUnitCount)).toEqual([2, 1]);
    expect(context.state.combatRecords?.countries).toEqual({});
  });

  it('marks migrated campaigns, persists totals in the real save envelope, and retains records for countries without territory', async () => {
    const { state, world } = war();
    delete state.combatRecords;
    const migrated = parseGameState(JSON.parse(JSON.stringify(state)));
    expect(migrated.combatRecords).toEqual({ countries: {}, startedAtTick: state.simulationTick });
    migrated.combatRecords!.countries = { 1: { kills: 3, deaths: 0 }, 2: { kills: 0, deaths: 3 } };
    expect(() => parseGameState({ ...migrated, combatRecords: { countries: { 1: { kills: -1, deaths: 0 } } } }))
      .toThrow();
    const directory = await mkdtemp(join(tmpdir(), 'ironfronts-combat-records-'));
    try {
      const persistence = new GamePersistence(join(directory, 'game.json'));
      await persistence.save({ formatVersion: 2, gameId: 'world-at-war-2', gameVersion: 'world-at-war@4',
        worldHash: 'test', savedAtEpochMs: 0, gameStartedAtEpochMs: 0,
        runtime: { version: 2, state: migrated, seats: [] } });
      const saved = await persistence.load();
      expect(saved?.runtime.state.combatRecords).toEqual(migrated.combatRecords);
      const runtime = new GameRuntime(world, saved!.runtime);
      expect(runtime.projection(1).countries[2]).toMatchObject({ territory: { controlled: 0 }, combatRecord: { kills: 0, deaths: 3 } });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
