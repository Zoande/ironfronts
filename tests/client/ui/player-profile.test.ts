import { describe, expect, it } from 'vitest';
import { diffProjection, projectFor } from '../../../apps/game-server/src/projection';
import { projectTerritory } from '../../../apps/game-server/src/territorial-profile';
import { serverMessageSchema } from '../../../packages/protocol/src/server-schema';
import { createPlayerProfilePresentation, projectPlayerProfile } from '../../../src/app/player-profile-presentation';
import { applyDelta } from '../../../src/client/replica-store';
import type { RemoteGameSession } from '../../../src/client/remote-session';
import { combatWheel } from '../../../src/ui/player-profile';
import { createInitialState, createUiStore } from '../../../src/ui/ui-state';
import { army, fixture } from '../../helpers/simulation';

describe('player profile data', () => {
  it('handles empty, one-sided and proportional combat records', () => {
    expect(combatWheel(0, 0)).toEqual({ ratio: '—', share: null });
    expect(combatWheel(8, 0)).toEqual({ ratio: '∞', share: 1 });
    expect(combatWheel(0, 8)).toEqual({ ratio: '0.00', share: 0 });
    expect(combatWheel(8, 5)).toEqual({ ratio: '1.60', share: 8 / 13 });
  });

  it('ranks current land control, distinguishes homeland from occupation, and invalidates after capture', () => {
    const { state, world: map } = fixture();
    const world = {
      ...map, provinceOwner: (id: number) => ({ 10: 1, 11: 1, 12: 2, 13: 3 }[id] ?? 0),
      provinces: map.provinces.map(province => ({ ...province, name: `Province ${province.id}` })),
      countries: map.countries.map(country => ({ ...country, capitalProvinceId: country.id === 1 ? 10 : country.id === 2 ? 12 : 13 })),
    };
    state.provinceOwners = { 10: 1, 11: 2, 12: 2, 13: 0 };
    const first = projectTerritory(state, world);
    expect(projectTerritory(state, world)).toBe(first);
    expect(first).toMatchObject({ landProvinces: 4, rankedCountries: 2 });
    expect(first.countries.get(1)).toMatchObject({ rank: 2, controlled: 1, homeland: 2, retained: 1,
      capital: { name: 'Province 10', controlled: true }, locate: { x: 100, z: 100 } });
    expect(first.countries.get(2)).toMatchObject({ rank: 1, controlled: 2, homeland: 1, retained: 1 });
    expect(first.countries.get(3)).toMatchObject({ rank: null, controlled: 0, homeland: 1, retained: 0,
      capital: { controlled: false }, locate: { x: 500, z: 100 } });
    state.provinceOwners[13] = 1;
    expect(projectTerritory(state, world).countries.get(1)?.rank).toBe(1);
    expect(projectTerritory(state, world).countries.get(2)?.rank).toBe(1);
    expect(first.countries.get(1)?.controlled).toBe(1);
  });

  it('synchronizes public records through the wire without disclosing foreign military or development totals', () => {
    const { state, world, graph } = fixture();
    state.provinceOwners[13] = 2;
    state.armies.enemy = army('enemy', 2, 500, 100, 3);
    state.armies.own = army('own', 1, 100, 100, 0);
    state.combatRecords = { countries: {}, startedAtTick: 1 };
    const before = projectFor(state, world, graph, 1);
    state.combatRecords.countries[2] = { kills: 16, deaths: 10 };
    const after = projectFor(state, world, graph, 1);
    const delta = diffProjection(before, after);
    if (!delta) throw new Error('Combat record changes must publish a delta.');
    const envelope = serverMessageSchema.parse({ type: 'delta', fromRevision: 1, revision: 2, delta, events: [] });
    if (envelope.type !== 'delta') throw new Error('Expected a delta.');
    const replica = applyDelta(before, envelope.delta);
    expect(replica.countries[2].combatRecord).toEqual({ kills: 16, deaths: 10 });
    expect(before.countries[2].combatRecord).toEqual({ kills: 0, deaths: 0 });
    expect(replica.countries[2]).not.toHaveProperty('stockpile');
    expect(replica.countries[2]).not.toHaveProperty('technologies');
    const session = { state: replica, playerCountryId: 1, fresh: true,
      ownCountry: replica.ownCountry } as unknown as RemoteGameSession;
    expect(projectPlayerProfile(session, 2)).toMatchObject({ own: false, campaign: { combatStartedAtTick: 1 } });
    expect(projectPlayerProfile(session, 2)?.military).toBeUndefined();
    expect(projectPlayerProfile(session, 2)?.development).toBeUndefined();
    expect(projectPlayerProfile(session, 1)?.military).toMatchObject({ landUnits: 3, navalUnits: 0, formations: 1, condition: 1 });
    expect(projectPlayerProfile(session, 1)?.development).toMatchObject({ industryCapacity: 1 });
  });

  it('opens your own profile from any panel and keeps foreign profiles in Diplomacy', () => {
    const { state, world, graph } = fixture();
    const projection = projectFor(state, world, graph, 1);
    const session = { state: projection, ownCountry: projection.ownCountry, playerCountryId: 1, fresh: true } as unknown as RemoteGameSession;
    const store = createUiStore(createInitialState());
    const profile = createPlayerProfilePresentation(session, store);
    expect(profile.open(2)).toBe(false);
    expect(profile.open(1)).toBe(true);
    expect(store.get().playerProfile).toMatchObject({ own: true, country: { id: 1 } });
    expect(store.get().activeSidePanel).toBeNull();
    profile.close();
    store.patch({ activeSidePanel: 'diplomacy' });
    expect(profile.open(2)).toBe(true);
    expect(profile.open(3)).toBe(true);
    session.state = { ...session.state, countries: { ...session.state.countries,
      3: { ...session.state.countries[3], combatRecord: { kills: 5, deaths: 2 } } } };
    profile.refresh();
    expect(store.get().playerProfile?.country).toMatchObject({ id: 3, combatRecord: { kills: 5, deaths: 2 } });
    profile.close();
    expect(store.get().activeSidePanel).toBe('diplomacy');
    expect(store.get().playerProfile).toBeNull();
  });
});
