import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInternalApiServer } from '../../apps/game-server/src/internal-api';
import type { GameRuntime } from '../../apps/game-server/src/runtime';

const servers: ReturnType<typeof createInternalApiServer>[] = [];

async function setup() {
  const runtime = {
    join: vi.fn((): { ok: boolean; countryId?: number; reason?: string } => ({ ok: true, countryId: 1 })),
    backfillSeatUsernames: vi.fn(() => true),
  };
  const afterJoin = vi.fn(async () => undefined);
  const log = vi.fn();
  const server = createInternalApiServer({ runtime: runtime as unknown as GameRuntime,
    internalSecret: 'test-secret', revision: () => 1, afterJoin, log });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (route: string, body: string) => fetch(`${origin}${route}`, {
    method: 'POST', headers: { authorization: 'Bearer test-secret', 'content-type': 'application/json' }, body,
  });
  return { runtime, afterJoin, log, post };
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  })));
});

describe('internal campaign request errors', () => {
  it.each(['/internal/v2/join', '/internal/v2/seat-usernames'])(
    'rejects malformed or non-object JSON at %s without mutating state', async route => {
      const h = await setup();
      for (const body of ['null', '[]', 'true', '42', '"text"', '{']) {
        const response = await h.post(route, body);
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: expect.stringMatching(/^Request body must be/) });
      }
      expect(h.runtime.join).not.toHaveBeenCalled();
      expect(h.runtime.backfillSeatUsernames).not.toHaveBeenCalled();
      expect(h.afterJoin).not.toHaveBeenCalled();
    },
  );

  it('returns an HTTP 413 response for an oversized streamed body', async () => {
    const h = await setup();
    const response = await h.post('/internal/v2/join', JSON.stringify({ padding: 'x'.repeat(65_536) }));
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: 'Request body is too large.' });
    expect(h.runtime.join).not.toHaveBeenCalled();
    expect(h.afterJoin).not.toHaveBeenCalled();
  });

  it('preserves a real claim conflict and its rule-specific reason', async () => {
    const h = await setup();
    h.runtime.join.mockReturnValue({ ok: false, reason: 'Country is already claimed.' });
    const response = await h.post('/internal/v2/join', JSON.stringify({ accountId: 'player', countryId: 1 }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ ok: false, reason: 'Country is already claimed.' });
    expect(h.afterJoin).not.toHaveBeenCalled();
  });

  it('does not expose persistence error paths or credentials in a failed claim response', async () => {
    const h = await setup();
    h.afterJoin.mockRejectedValueOnce(Object.assign(new Error('private-save-path credential=secret'), { code: 'EIO' }));
    const response = await h.post('/internal/v2/join', JSON.stringify({ accountId: 'player', countryId: 1 }));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Unexpected server error. Please try again shortly.' });
    expect(h.log).toHaveBeenCalledWith('error', 'request_failed', expect.objectContaining({ status: 500, errorCode: 'EIO' }));
    expect(JSON.stringify(h.log.mock.calls)).not.toContain('credential');
  });
});
