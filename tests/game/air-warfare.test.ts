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

  it.each([['anti-air', 150], ['cruiser', 180]] as const)('%s fires at airborne aircraft without taking return damage', (type, damage) => {
    const ctx = fixture();
    const gun = army('gun', 1, 100, 100, 0, type, 1);
    if (type === 'cruiser') gun.status = 'atSea';
    const wing = army('wing', 2, 200, 100);
    wing.air = { mode: 'airborne' };
    ctx.state.armies = { gun, wing };
    ctx.state.relations['1:2'] = 'war';
    const before = gun.units[0].hp;
    stepCombat(ctx, 0.1);
    expect(wing.units[0].hp).toBeCloseTo(300 - damage * 0.1);
    expect(gun.units[0].hp).toBe(before);
  });

  it('lets cruisers bombard surface ships without targeting submarines beyond close range', () => {
    const ctx = fixture();
    const fleet = army('fleet', 1, 100, 100, 0, 'cruiser', 1);
    const target = army('target', 2, 170, 100, 0, 'destroyer', 1);
    const submarine = army('submarine', 2, 160, 100, 0, 'submarine', 1);
    for (const ship of [fleet, target, submarine]) ship.status = 'atSea';
    ctx.state.armies = { fleet, target, submarine };
    ctx.state.relations['1:2'] = 'war';
    stepCombat(ctx, 0.1);
    expect(submarine.units[0].hp).toBe(170);
    expect(target.units[0].hp).toBeCloseTo(285);
  });
});
