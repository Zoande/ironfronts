import { describe, expect, it } from 'vitest';
import { createCatalogPresentation } from '../../../src/app/catalog-presentation';
import type { RemoteGameSession } from '../../../src/client/remote-session';
import { BUILDINGS } from '../../../src/game/construction';
import { unitType } from '../../../src/game/units/unit-catalog';

describe('province production and construction catalogue', () => {
  it('uses the relevant speed and facility throughput for each queue ETA', () => {
    const session = { speedFor: (track: string) => track === 'training' ? 10 : 2 } as RemoteGameSession;
    const { orderEtaSeconds } = createCatalogPresentation(session);
    const order = { totalWork: 22, progressWork: 2, workRate: 2 };
    expect(orderEtaSeconds(order, 'training')).toBe(3_600);
    expect(orderEtaSeconds(order, 'construction')).toBe(18_000);
  });

  it('shows the server-supported unit tier and facility time, with missing facilities visible as locked', () => {
    const session = {
      catalogs: { units: [unitType('infantry'), unitType('infantry-l2'), unitType('battleship'), unitType('battleship-l3'), unitType('militia'), unitType('light-fighter')] },
      ownCountry: { technologies: { infantry: 8, battleship: 3, militia: 4, lightFighter: 0 } },
      unit: unitType,
      building: (id: keyof typeof BUILDINGS) => BUILDINGS[id],
      productionOptions: () => [{ unitTypeId: 'infantry-l2', available: false, affordable: true,
        workRate: 2, reason: 'Training queue is full.' }],
      speedFor: () => 10,
    } as unknown as RemoteGameSession;
    const [infantry, navy, militia, fighter] = createCatalogPresentation(session).trainingCatalogue(10);
    expect(infantry).toMatchObject({
      id: 'infantry-l2', name: 'Infantry', category: 'infantry', affordable: true, available: false,
      reason: 'Training queue is full.', etaSeconds: unitType('infantry-l2').buildWork * 180,
    });
    expect(navy).toMatchObject({
      id: 'battleship-l3', category: 'naval', available: false, reason: expect.stringContaining('Shipyard'),
    });
    expect(navy.etaSeconds).toBeUndefined();
    expect(militia).toMatchObject({ id: 'militia-l4', available: false, reason: expect.stringContaining('Barracks') });
    expect(fighter).toMatchObject({
      id: 'light-fighter', available: false, reason: 'Requires Light Fighters Level 1 research.',
    });
  });

  it('derives building costs and real work time for the exact quoted tier', () => {
    const session = {
      buildable: () => [{ id: 'barracks', available: false, affordable: false, targetTier: 2, reason: 'Insufficient resources.' }],
      state: { provinceActions: { 10: { constructionWorkRate: 2 } } },
      building: (id: keyof typeof BUILDINGS) => BUILDINGS[id],
      speedFor: () => 12,
    } as unknown as RemoteGameSession;
    expect(createCatalogPresentation(session).constructionCatalogue(10)).toMatchObject([{
      name: 'Barracks', targetTier: 2, affordable: false, available: false, reason: 'Insufficient resources.',
      etaSeconds: 1_200, costItems: [{ resource: 'funds', amount: 1100 }, { resource: 'stone', amount: 280 }],
    }]);
  });
});
