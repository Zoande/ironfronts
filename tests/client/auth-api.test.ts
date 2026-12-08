import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectGame, getCommanderProfile } from '../../src/client/auth-api';
import { AuthApiError } from '../../src/client/api-error';

afterEach(() => vi.unstubAllGlobals());

describe('authentication API error contract', () => {
  it('preserves authentication status for reconnection policy', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({ error: 'Authentication required.' }, { status: 401 })));
    await expect(connectGame('europe-at-war-1')).rejects.toBeInstanceOf(AuthApiError);
    await expect(connectGame('europe-at-war-1')).rejects.toMatchObject({ status: 401, message: 'Authentication required.' });
  });
  it('retains non-JSON outage status and a Retry-After delay', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('gateway unavailable', {
      status: 503, headers: { 'Retry-After': '5' },
    })));
    await expect(connectGame()).rejects.toMatchObject({ status: 503, retryAfterMs: 5_000 });
  });
  it('passes cancellation to the descriptor request', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ ticket: 'ticket' }));
    vi.stubGlobal('fetch', fetch);
    const controller = new AbortController();
    await connectGame('europe-at-war-1', controller.signal);
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('gameId=europe-at-war-1'),
      expect.objectContaining({ credentials: 'include', signal: controller.signal }));
  });
  it('does not treat invalid successful JSON as valid profile data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not json')));
    await expect(getCommanderProfile()).rejects.toThrow('invalid response');
  });
});
