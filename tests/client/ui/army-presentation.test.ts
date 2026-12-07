import { describe, expect, it } from 'vitest';
import {
  aggregateTroopStat, armyActivityLabel, roundDisplayedHp, summarizeBattleFronts, topCombatProfileRows,
} from '../../../src/ui/army-presentation';
import { supplyTooltip } from '../../../src/ui/army';

describe('selected army presentation', () => {
  it('explains one supply reserve, refill shortfalls, and the active penalty', () => {
    const tooltip = supplyTooltip({ capacity: 100, current: 40, connected: true,
      refillMultiplier: 0.6, shortfalls: ['food', 'oil'], effectiveness: 0.75, depletionPerHour: 2 }, 10);
    expect(tooltip.title).toBe('Supply 40 / 100 (40%)');
    expect(tooltip.children).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: 'Refill', value: '+600 /h' }),
      expect.objectContaining({ label: 'Country shortfalls', value: 'food, oil' }),
      expect.objectContaining({ label: 'Supported reserve', value: '60%' }),
      expect.objectContaining({ value: '75%' }),
      expect.objectContaining({ label: 'Damage taken', value: '133%' }),
    ]));
  });

  it('explains why a connected but unsupported reserve is declining', () => {
    const tooltip = supplyTooltip({ capacity: 100, current: 100, connected: true,
      refillMultiplier: 0, shortfalls: ['funds', 'food'], effectiveness: 1, depletionPerHour: 1 }, 3);
    expect(tooltip.description).toContain('unpaid upkeep');
    expect(tooltip.children).toContainEqual(expect.objectContaining({ label: 'Consumption', value: '-12.5 /h' }));
  });

  it('describes authoritative activities in player-facing language', () => {
    expect(armyActivityLabel('idle', false, true)).toBe('Holding position');
    expect(armyActivityLabel('moving', false, true)).toBe('Moving to destination');
    expect(armyActivityLabel('engaged', false, true)).toBe('Engaged in combat');
    expect(armyActivityLabel('idle', true, true)).toBe('Awaiting destination');
    expect(armyActivityLabel('idle', true, false)).toBe('Holding position');
  });

  it('aggregates troop attack and defence from the public presentation catalog', () => {
    const catalog: Record<string, Record<string, unknown>> = {
      infantry: {
        attack: { soft: 8, light: 4.4, heavy: 2.4 },
        defense: { soft: 6, light: 3.3, heavy: 1.8 },
      },
      artillery: {
        attack: { soft: 29.9, light: 23.4, heavy: 32.5 },
        defense: { soft: 3, light: 2.7, heavy: 3.75 },
      },
    };
    const groups = [
      { typeId: 'infantry', count: 4 },
      { typeId: 'artillery', count: 2 },
    ];
    expect(aggregateTroopStat(groups, 'attack', (id) => catalog[id])).toEqual({
      soft: 91.8, light: 64.4, heavy: 74.6, ship: 0, submarine: 0, aircraft: 0,
    });
    expect(aggregateTroopStat(groups, 'defense', (id) => catalog[id])).toEqual({
      soft: 30, light: 18.6, heavy: 14.7, ship: 0, submarine: 0, aircraft: 0,
    });
    expect(aggregateTroopStat(undefined, 'attack', (id) => catalog[id])).toBeUndefined();
  });

  it('condenses any number of continuous fronts into two battle sides with health', () => {
    const summary = summarizeBattleFronts([
      {
        role: 'attack', friendlyHp: 80, friendlyBaselineHp: 100, enemyHp: 30, enemyBaselineHp: 60,
        reinforcementCount: 1, outgoingDamagePerGameHour: 12, incomingDamagePerGameHour: 5,
        friendlyCasualties: 20, enemyCasualties: 30, estimatedGameHours: 2.5, estimatedRealSeconds: 9_000,
        friendlyModifiers: { frontageUsed: 5, frontageLimit: 10, coordination: 0.45,
          stanceOutput: 1.25, supply: 1, protection: 1, terrain: 1, devastation: 1, fortification: 1 },
      },
      {
        role: 'defense', friendlyHp: 40, friendlyBaselineHp: 50, enemyHp: 20, enemyBaselineHp: 40,
        reinforcementCount: 2, outgoingDamagePerGameHour: 8, incomingDamagePerGameHour: 7,
        friendlyCasualties: 10, enemyCasualties: 20, estimatedGameHours: 3, estimatedRealSeconds: 10_800,
        friendlyModifiers: { frontageUsed: 3, frontageLimit: 10, coordination: 0.6,
          stanceOutput: 1, supply: 0.6, protection: 0.8, terrain: 0.7, devastation: 0.4, fortification: 1 },
      },
    ]);
    expect(summary).toEqual({
      role: 'mixed', frontCount: 2, reinforcementCount: 3,
      friendly: {
        hp: 120, baselineHp: 150, healthPercent: 80, damagePerGameHour: 20,
      },
      enemy: {
        hp: 50, baselineHp: 100, healthPercent: 50, damagePerGameHour: 12,
      },
      outgoingDamagePerGameHour: 20,
      incomingDamagePerGameHour: 12,
      friendlyCasualties: 30,
      enemyCasualties: 50,
      estimatedGameHours: 2.5,
      estimatedRealSeconds: 9_000,
      modifiers: ['Frontage 8 / 20', 'Coordination ×0.53',
        'Stance output ×1.13', 'Supply ×0.80', 'Protection ×0.90',
        'Terrain ×0.85', 'Devastation ×0.70'],
    });
    expect(summarizeBattleFronts([])).toBeNull();
  });

  it('rounds fractional authoritative HP only for display', () => {
    expect(roundDisplayedHp(21.56666)).toBe(22);
    expect(roundDisplayedHp(21.4)).toBe(21);
  });

  it('shows the three classes with the highest attack or defense rates', () => {
    expect(topCombatProfileRows({
      attack: { soft: 5, light: 20, heavy: 8, ship: 70, submarine: 12 },
      defense: { soft: 90, light: 21, heavy: 50, ship: 1, submarine: 12 },
    })).toEqual([
      { label: 'Unarmored', attack: 5, defense: 90 },
      { label: 'Surface ship', attack: 70, defense: 1 },
      { label: 'Heavy armor', attack: 8, defense: 50 },
    ]);
  });

  it('keeps three placeholder rows without exposing an unidentified army’s profile', () => {
    expect(topCombatProfileRows({
      identified: false,
      attack: { soft: 0, light: 0, heavy: 0, ship: 1, submarine: 2 },
    })).toEqual(['Unarmored', 'Light armor', 'Heavy armor'].map((label) => ({
      label, attack: undefined, defense: undefined,
    })));
  });
});
