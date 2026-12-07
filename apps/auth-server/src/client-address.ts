import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';

function normalizedAddress(value: string): string | null {
  const address = value.trim().replace(/^::ffff:(?=\d+\.)/i, '');
  const family = isIP(address);
  if (family === 4) return address;
  if (family !== 6) return null;
  // Use one spelling for equivalent IPv6 literals in the allowlist and headers.
  try { return new URL(`http://[${address}]/`).hostname.slice(1, -1); }
  catch { return null; }
}

/** Exact proxy IPs only; an absent configuration never trusts forwarding headers. */
export function trustedProxyAddresses(value: string | undefined): ReadonlySet<string> {
  if (!value?.trim()) return new Set();
  return new Set(value.split(',').map((entry) => {
    const address = normalizedAddress(entry);
    if (!address) throw new Error('AUTH_TRUSTED_PROXY_ADDRESSES must contain comma-separated IP addresses.');
    return address;
  }));
}

export function clientAddress(request: IncomingMessage, trusted: ReadonlySet<string>): string {
  const peer = normalizedAddress(request.socket.remoteAddress ?? '') ?? 'unknown';
  if (!trusted.has(peer)) return peer;
  const forwarded = request.headers['x-forwarded-for'];
  if (!forwarded) return peer;
  const entries = (Array.isArray(forwarded) ? forwarded.join(',') : forwarded).split(',');
  if (entries.length > 16) return peer;
  const addresses = entries.map(normalizedAddress);
  if (addresses.some((address) => address === null)) return peer;
  // A trusted proxy appends its observed peer. Stop at the first untrusted hop,
  // so a client-supplied prefix cannot choose the rate-limit identity.
  let address = peer;
  for (let index = addresses.length - 1; index >= 0 && trusted.has(address); index -= 1) {
    address = addresses[index]!;
  }
  return address;
}
