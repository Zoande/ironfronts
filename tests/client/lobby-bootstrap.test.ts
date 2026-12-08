import { afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getGame: vi.fn(), updateLobbies: vi.fn(), mountMenu: vi.fn(), required: vi.fn(() => ({ hidden: true })),
}));
vi.mock('../../src/audio/audio-manager', () => ({ AudioManager: class { prime() {} installLifecycle() {} } }));
vi.mock('../../src/audio/music-director', () => ({ MusicDirector: class { setState() { return Promise.resolve(); } } }));
vi.mock('../../src/client/auth-api', () => ({
  getSession: async () => ({ authenticated: true, account: { id: 'player', username: 'Player' } }),
  getGame: mocks.getGame, logout: vi.fn(),
}));
vi.mock('../../src/menu/menu', () => ({ mountMenu: mocks.mountMenu }));
vi.mock('../../src/app/campaign-launcher', () => ({ createCampaignLauncher: vi.fn(() => ({})) }));
vi.mock('../../src/app/dom', () => ({ required: mocks.required, safeLocalStorage: () => undefined }));

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('opens one menu and ends the loading screen even when a campaign is unavailable', async () => {
  vi.stubGlobal('document', { getElementById: () => null, addEventListener: vi.fn() });
  vi.stubGlobal('window', { addEventListener: vi.fn(), location: { replace: vi.fn() } });
  mocks.mountMenu.mockReturnValue({ show: vi.fn(), updateLobbies: mocks.updateLobbies });
  mocks.getGame.mockImplementation(async (id: string) => {
    if (id === 'europe-at-war-1') throw new Error('Europe server unavailable');
    return { gameId: id, assignedCountryId: 1 };
  });
  await expect(import('../../src/app/bootstrap')).resolves.toBeDefined();
  await vi.waitFor(() => expect(mocks.updateLobbies).toHaveBeenLastCalledWith({
    lobbies: [{ gameId: 'world-at-war-2', assignedCountryId: 1 }],
    loading: [], unavailable: ['europe-at-war-1'],
  }));
  expect(mocks.mountMenu).toHaveBeenCalledTimes(1);
  const bootIndex = mocks.required.mock.calls.findIndex(args => (args as unknown[])[0] === 'boot-loading');
  expect(bootIndex).toBeGreaterThanOrEqual(0);
  expect(mocks.required.mock.results[bootIndex].value.hidden).toBe(true);
  const retry = mocks.mountMenu.mock.calls[0][0].onRetryLobbies;
  mocks.getGame.mockImplementation(async (id: string) => ({ gameId: id, assignedCountryId: 1 }));
  retry();
  await vi.waitFor(() => expect(mocks.updateLobbies.mock.lastCall?.[0].lobbies).toHaveLength(2));
  expect(mocks.mountMenu).toHaveBeenCalledTimes(1);
});
