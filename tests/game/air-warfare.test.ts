import { describe, expect, it } from 'vitest';
import { stepCapture, stepCombat } from '../../src/game/combat';
import { issueAttack } from '../../src/game/commands/attack';
import { combatDomain } from '../../src/game/naval/transport';
import { army, fixture } from '../helpers/simulation';

describe('air combat domains', () => {
  it('keeps flights out of surface close combat and ordinary bombardment', () => {
    const ctx = fixture();
    const wing = army('wing', 1);
    wing.air = { mode: 'airborne' };
    const guns = army('guns', 2, 101, 100, 0, 'artillery');
    const fleet = army('fleet', 2, 108, 100, 0, 'battleship');
    fleet.status = 'atSea';
    ctx.state.armies = { wing, guns, fleet };
    ctx.state.relations['1:2'] = 'war';
    expect(combatDomain(wing)).toBe('air');
    expect(issueAttack(ctx, { type: 'attackArmy', countryId: 2, armyId: guns.id,
      target: { kind: 'army', armyId: wing.id } }).ok).toBe(false);
    stepCombat(ctx, 0.1);
    expect(wing.units[0].hp).toBe(300);
    expect(wing.battleFrontIds).toEqual([]);

    wing.air.mode = 'grounded';
    stepCombat(ctx, 0.1);
    expect(wing.units[0].hp).toBeLessThan(300);
  });

  it.each(['airborne', 'grounded', 'truck'] as const)('cannot capture in %s mode', (mode) => {
    const ctx = fixture();
    const wing = army('wing', 2);
    wing.air = { mode };
    ctx.state.armies = { wing };
    ctx.state.relations['1:2'] = 'war';
    expect(stepCapture(ctx)).toEqual([]);
    expect(ctx.state.provinceOwners[10]).toBe(1);
  });
});
