import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameLobby } from '@ironfronts/protocol';
import { createCampaignLobbyLoader, type CampaignAvailability } from '../../../src/menu/campaign-availability';

const world = 'world-at-war-2';
const europe = 'europe-at-war-1';
const lobby = (gameId: string): GameLobby => ({ gameId, countries: [], assignedCountryId: null } as unknown as GameLobby);
afterEach(() => vi.useRealTimers());

describe('independent campaign availability', () => {
  it('publishes the healthy campaign while the other request is still pending, then times out and aborts only that request', async () => {
    vi.useFakeTimers();
    const observations: CampaignAvailability[] = [];
    let stalledSignal: AbortSignal | undefined;
    const loader = createCampaignLobbyLoader((id, signal) => {
      if (id === world) return Promise.resolve(lobby(id));
      stalledSignal = signal;
      return new Promise(() => {});
    }, state => observations.push(state), 100);
    const pending = loader.retryUnavailable();
    await vi.advanceTimersByTimeAsync(1);
    expect(loader.snapshot()).toMatchObject({ lobbies: [{ gameId: world }], loading: [europe], unavailable: [] });
    expect(observations.some(state => state.lobbies.length === 1 && state.loading.includes(europe))).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    await pending;
    expect(stalledSignal?.aborted).toBe(true);
    expect(loader.snapshot()).toMatchObject({ lobbies: [{ gameId: world }], loading: [], unavailable: [europe] });
  });

  it.each([world, europe])('keeps the other theater playable when %s rejects and retries only the unavailable theater', async (failed) => {
    let recovered = false;
    const fetch = vi.fn(async (id: string) => {
      if (id === failed && !recovered) throw new Error('Temporarily offline');
      return lobby(id);
    });
    const loader = createCampaignLobbyLoader(fetch, () => {});
    await loader.retryUnavailable();
    expect(loader.snapshot().lobbies.map(item => item.gameId)).toEqual([failed === world ? europe : world]);
    expect(loader.snapshot().unavailable).toEqual([failed]);
    recovered = true;
    await loader.retryUnavailable();
    expect(loader.snapshot().lobbies.map(item => item.gameId)).toEqual([world, europe]);
    expect(fetch.mock.calls.filter(([id]) => id !== failed)).toHaveLength(1);
  });

  it('recovers when both campaigns fail without duplicating requests from repeated retry clicks', async () => {
    let recovered = false;
    const fetch = vi.fn(async (id: string) => {
      if (!recovered) throw new Error('Offline');
      return lobby(id);
    });
    const loader = createCampaignLobbyLoader(fetch, () => {});
    await Promise.all([loader.retryUnavailable(), loader.retryUnavailable()]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(loader.snapshot()).toEqual({ lobbies: [], loading: [], unavailable: [world, europe] });
    recovered = true;
    await Promise.all([loader.retryUnavailable(), loader.retryUnavailable()]);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(loader.snapshot().unavailable).toEqual([]);
    expect(loader.snapshot().lobbies).toHaveLength(2);
  });

  it('does not open a different campaign if a server returns the wrong lobby', async () => {
    const loader = createCampaignLobbyLoader(async () => lobby(world), () => {});
    await loader.retryUnavailable();
    expect(loader.snapshot()).toMatchObject({ lobbies: [{ gameId: world }], unavailable: [europe] });
  });
});
