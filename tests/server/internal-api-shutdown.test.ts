import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInternalApiServer } from '../../apps/game-server/src/internal-api';
import type { GameRuntime } from '../../apps/game-server/src/runtime';

const servers: ReturnType<typeof createInternalApiServer>[] = [];

async function setup() {
  const lifecycle = { closing: false };
  const runtime = {
    lobby: vi.fn(() => ({ gameId: 'test-campaign' })),
    join: vi.fn(() => ({ ok: true, countryId: 1 })),
    backfillSeatUsernames: vi.fn(() => true),
  };
  const afterJoin = vi.fn(async () => undefined);
  const server = createInternalApiServer({ runtime: runtime as unknown as GameRuntime,
    internalSecret: 'test-secret', revision: () => 1, afterJoin,
    isClosing: () => lifecycle.closing, log: vi.fn() });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { server, origin, lifecycle, runtime, afterJoin };
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  })));
});

describe('quiescing the campaign before its final save', () => {
  it('marks readiness unavailable and rejects new joins while closing', async () => {
    const h = await setup();
    expect((await fetch(`${h.origin}/health`)).status).toBe(200);
    h.lifecycle.closing = true;
    const health = await fetch(`${h.origin}/health`);
    expect(health.status).toBe(503);
    expect(health.headers.get('retry-after')).toBe('1');
    const join = await fetch(`${h.origin}/internal/v2/join`, {
      method: 'POST', headers: { authorization: 'Bearer test-secret' },
      body: JSON.stringify({ accountId: 'test-player', countryId: 1 }),
    });
    expect(join.status).toBe(503);
    expect(h.runtime.join).not.toHaveBeenCalled();
    expect(h.afterJoin).not.toHaveBeenCalled();
  });

  it.each(['/internal/v2/join', '/internal/v2/seat-usernames'])(
    'does not mutate seats when shutdown starts while %s is receiving its body', async path => {
      const h = await setup();
      const receiving = new Promise<void>(resolve => h.server.once('request', () => resolve()));
      let finish!: () => void;
      const result = new Promise<number | undefined>((resolve, reject) => {
        const outgoing = request(`${h.origin}${path}`, {
          method: 'POST', headers: { authorization: 'Bearer test-secret', 'content-type': 'application/json' },
        }, response => {
          response.resume();
          response.on('end', () => resolve(response.statusCode));
        });
        outgoing.on('error', reject);
        outgoing.write('{');
        finish = () => outgoing.end(path.endsWith('/join')
          ? '"accountId":"test-player","countryId":1}'
          : '"usernames":[{"accountId":"test-player","username":"Commander"}]}');
      });
      await receiving;
      h.lifecycle.closing = true;
      finish();
      expect(await result).toBe(503);
      expect(h.runtime.join).not.toHaveBeenCalled();
      expect(h.runtime.backfillSeatUsernames).not.toHaveBeenCalled();
      expect(h.afterJoin).not.toHaveBeenCalled();
    },
  );
});
