import { describe, expect, it } from 'vitest';
import { queueUnit, stepProduction } from '../../src/game/production';
import { mergeCoLocatedFormations } from '../../src/game/units/formation-merging';
import { issueMoveOrder } from '../../src/game/movement/orders';
import { army, fixture } from '../helpers/simulation';

describe('formation merging', () => {
  it('puts infantry and militia trained at the same city in one formation', () => {
    const ctx = fixture();
    Object.assign(ctx.state.countries[1].stockpile, { funds: 6000, food: 500, manpower: 500 });
    for (const type of ['infantry', 'militia', 'militia', 'infantry']) {
      expect(queueUnit(ctx, 10, type, 1).ok).toBe(true);
      stepProduction(ctx, 5);
    }
    const formations = Object.values(ctx.state.armies);
    expect(formations).toHaveLength(1);
    expect(formations[0].units).toMatchObject([{ typeId: 'infantry', count: 2 }, { typeId: 'militia', count: 2 }]);
  });

  it('merges matching active orders while keeping nearby and differently ordered groups separate', () => {
    const ctx = fixture();
    const a = army('a');
    const b = army('b', 1, 100, 100, 0, 'militia');
    const c = army('c');
    const d = army('d', 1, 101);
    ctx.state.armies = { a, b, c, d };
    expect(issueMoveOrder(ctx, a.id, 300, 100).ok).toBe(true);
    expect(issueMoveOrder(ctx, b.id, 300, 100).ok).toBe(true);
    expect(issueMoveOrder(ctx, c.id, 100, 300).ok).toBe(true);
    mergeCoLocatedFormations(ctx);
    expect(Object.keys(ctx.state.armies)).toEqual(['a', 'c', 'd']);
    expect(a.units.map(group => group.typeId)).toEqual(['infantry', 'militia']);
    expect(a.order).toMatchObject({ destX: 300, destZ: 100 });
  });
});
