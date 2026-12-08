import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Test the HTTP authority without requiring the separately installed private
// ticket package. Its only runtime dependency here is the application name.
vi.mock('../../apps/server/game-auth', () => ({ ticketApplication: 'ironfronts' }));
import { createEliteAuthSessionAuthority } from '../../apps/server/eliteauth-session';

const session = { accountId: 'player', sessionId: 'session', accountVersion: 1 };
beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('EliteAuth session authority', () => {
  it('retries unavailable admission but still requires a positive confirmation', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new TypeError('connection refused'))
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    const authority = createEliteAuthSessionAuthority('http://127.0.0.1:3001', 'secret');
    const active = authority.isSessionActive(session);
    await vi.advanceTimersByTimeAsync(500);
    expect(await active).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it.each([401, 403])('rejects explicit HTTP %i revocation without retrying', async status => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status }));
    vi.stubGlobal('fetch', fetch);
    const authority = createEliteAuthSessionAuthority('http://127.0.0.1:3001', 'secret');
    expect(await authority.isSessionActive(session)).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('keeps only already-confirmed connections through short outages, then recovers', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockImplementation(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    const authority = createEliteAuthSessionAuthority('http://127.0.0.1:3001', 'secret');
    const ended = vi.fn();
    const stop = authority.watch(session, ended);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ended).not.toHaveBeenCalled();
    expect(fetch.mock.calls.length).toBeGreaterThan(2);
    stop();
  });
  it('fails closed once the last positive confirmation is too old', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(null, { status: 503 })));
    const authority = createEliteAuthSessionAuthority('http://127.0.0.1:3001', 'secret');
    const ended = vi.fn();
    authority.watch(session, ended);
    await vi.advanceTimersByTimeAsync(11_999);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toHaveBeenCalledExactlyOnceWith('unavailable');
  });
  it('ends a confirmed session on explicit revocation without consuming the grace period', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 403 })));
    const authority = createEliteAuthSessionAuthority('http://127.0.0.1:3001', 'secret');
    const ended = vi.fn();
    authority.watch(session, ended);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(ended).toHaveBeenCalledExactlyOnceWith('revoked');
  });
  it('stops checking after socket disposal', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    const authority = createEliteAuthSessionAuthority('http://127.0.0.1:3001', 'secret');
    const ended = vi.fn();
    authority.watch(session, ended)();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).not.toHaveBeenCalled();
    expect(ended).not.toHaveBeenCalled();
  });
});
