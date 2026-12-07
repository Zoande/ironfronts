import type { IncomingMessage } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clientAddress, trustedProxyAddresses } from '../../apps/auth-server/src/client-address';
import { createRateLimiter } from '../../apps/auth-server/src/simple-auth-store';
import { serviceSecret } from '../../apps/server/service-secret';

const request = (peer: string, forwarded?: string) => ({
  socket: { remoteAddress: peer }, headers: { 'x-forwarded-for': forwarded },
}) as unknown as IncomingMessage;

afterEach(() => vi.unstubAllEnvs());

describe('trusted authentication proxy addresses', () => {
  it('keeps independent clients independent behind an explicitly trusted loopback proxy', () => {
    const trusted = trustedProxyAddresses('127.0.0.1, ::1');
    const limit = createRateLimiter({ limit: 20, windowMs: 900_000 });
    for (let attempt = 0; attempt < 20; attempt++) {
      expect(limit(clientAddress(request('::ffff:127.0.0.1', '192.0.2.1'), trusted), 1)).toBe(0);
    }
    expect(limit(clientAddress(request('127.0.0.1', '192.0.2.1'), trusted), 1)).toBeGreaterThan(0);
    expect(limit(clientAddress(request('127.0.0.1', '192.0.2.2'), trusted), 1)).toBe(0);
  });

  it('ignores forwarding claims from untrusted peers and stops at the nearest untrusted hop', () => {
    const trusted = trustedProxyAddresses('127.0.0.1, ::1');
    expect(clientAddress(request('192.0.2.1', '192.0.2.2'), trusted)).toBe('192.0.2.1');
    expect(clientAddress(request('127.0.0.1', '192.0.2.2'), trustedProxyAddresses(undefined))).toBe('127.0.0.1');
    expect(clientAddress(request('127.0.0.1', '192.0.2.3, 192.0.2.2, ::1'), trusted)).toBe('192.0.2.2');
  });

  it('uses the peer for malformed forwarding metadata and rejects an invalid allowlist', () => {
    const trusted = trustedProxyAddresses('0:0:0:0:0:0:0:1');
    expect(clientAddress(request('::1', 'invalid'), trusted)).toBe('::1');
    expect(clientAddress(request('::1'), trusted)).toBe('::1');
    expect(() => trustedProxyAddresses('*')).toThrow(/IP addresses/);
  });
});

describe('production service secrets', () => {
  it.each([undefined, '', '   ', 'local-development-secret', 'short', 'replace-with-a-long-random-shared-secret'])(
    'rejects absent, blank, weak and example secrets (%s)', value => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('AUDIT_TEST_SERVICE_SECRET', value);
      expect(() => serviceSecret('AUDIT_TEST_SERVICE_SECRET', 'local-development-secret')).toThrow(/at least 32 bytes/);
    },
  );

  it('accepts a configured production secret and preserves local development defaults', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AUDIT_TEST_SERVICE_SECRET', 'a-test-secret-longer-than-thirty-two-bytes');
    expect(serviceSecret('AUDIT_TEST_SERVICE_SECRET', 'fallback')).toBe('a-test-secret-longer-than-thirty-two-bytes');
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('AUDIT_TEST_SERVICE_SECRET', undefined);
    expect(serviceSecret('AUDIT_TEST_SERVICE_SECRET', 'fallback')).toBe('fallback');
  });
});
