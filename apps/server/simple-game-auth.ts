import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { PROTOCOL_VERSION } from '@ironfronts/protocol';
import { z } from 'zod';

export const ticketApplication = 'ironfronts';
const sessionPath = '/internal/simpleauth/game-session';
const lifetimeMs = 30_000;

const authoritySchema = z.object({
  accountId: z.uuid(), sessionId: z.uuid(), accountVersion: z.literal(1),
});
export type SessionAuthority = z.infer<typeof authoritySchema>;
type SessionProbe = (
  session: { accountId: string; sessionId: string; accountVersion: number },
  signal?: AbortSignal,
) => boolean | Promise<boolean>;

const claimsSchema = authoritySchema.extend({
  application: z.literal(ticketApplication), audience: z.string(),
  protocolVersion: z.literal(PROTOCOL_VERSION), issuedAt: z.number().int(),
  expiresAt: z.number().int(), nonce: z.uuid(), data: z.unknown(),
});

export function campaignTickets(audience: string, secret: string) {
  const sign = (payload: string) => createHmac('sha256', secret).update('ironfronts-simpleauth.' + payload).digest();
  return {
    issue(session: { accountId: string; sessionId: string; accountVersion: number }, data?: unknown): string {
      const issuedAt = Date.now();
      const payload = Buffer.from(JSON.stringify({
        ...session, application: ticketApplication, audience, protocolVersion: PROTOCOL_VERSION,
        issuedAt, expiresAt: issuedAt + lifetimeMs, nonce: randomUUID(), data,
      })).toString('base64url');
      return `simple.${payload}.${sign(payload).toString('base64url')}`;
    },
    async accept(ticket: string, authority: {
      replay: { consume(key: string, retainUntil: number, now: number): boolean | Promise<boolean> };
      isSessionActive: SessionProbe;
    }) {
      const [prefix, payload, signature, extra] = ticket.split('.');
      if (ticket.length > 4096 || prefix !== 'simple' || !payload || !signature || extra !== undefined ||
          !/^[\w-]+$/.test(payload) || !/^[\w-]{43}$/.test(signature)) {
        throw new Error('Invalid game ticket.');
      }
      const supplied = Buffer.from(signature, 'base64url');
      if (!timingSafeEqual(supplied, sign(payload))) throw new Error('Invalid game ticket.');
      const claims = claimsSchema.parse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
      const now = Date.now();
      if (claims.audience !== audience || claims.issuedAt > now + 5_000 || claims.expiresAt <= now) {
        throw new Error('Game ticket is expired or has the wrong audience.');
      }
      if (!await authority.isSessionActive(claims, AbortSignal.timeout(1_000))) throw new Error('Session ended.');
      const consumedAt = Date.now();
      if (claims.expiresAt <= consumedAt || !await authority.replay.consume(claims.nonce, claims.expiresAt, consumedAt)) {
        throw new Error('Game ticket expired or was already used.');
      }
      return { ...claims, data: claims.data };
    },
  };
}

export function createSqliteTicketReplayStore(db: DatabaseSync) {
  db.exec('CREATE TABLE IF NOT EXISTS simpleauth_ticket_receipts (nonce TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)');
  const prune = db.prepare('DELETE FROM simpleauth_ticket_receipts WHERE expires_at <= ?');
  const insert = db.prepare('INSERT OR IGNORE INTO simpleauth_ticket_receipts VALUES (?, ?)');
  // Keep expired receipts briefly to tolerate small wall clock corrections.
  return { consume(nonce: string, expiresAt: number, now: number): boolean {
    prune.run(now - 60_000);
    return Number(insert.run(nonce, expiresAt).changes) === 1;
  } };
}

export function createGameSessionEndpoint({ secret, isSessionActive }: {
  application: string; secret: string; isSessionActive: SessionProbe;
}) {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  const expected = digest('Bearer ' + secret);
  return async (request: IncomingMessage, response: ServerResponse): Promise<boolean> => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname !== sessionPath) return false;
    const peer = request.socket.remoteAddress;
    if (request.method !== 'POST' || (peer !== '127.0.0.1' && peer !== '::1' && peer !== '::ffff:127.0.0.1') ||
        !timingSafeEqual(digest(request.headers.authorization ?? ''), expected)) {
      response.writeHead(403, { 'cache-control': 'no-store' }).end();
      return true;
    }
    const session = authoritySchema.safeParse({
      accountId: url.searchParams.get('accountId'), sessionId: url.searchParams.get('sessionId'),
      accountVersion: 1,
    });
    const active = session.success && await isSessionActive(session.data);
    response.writeHead(active ? 204 : 401, { 'cache-control': 'no-store' }).end();
    return true;
  };
}

export function createGameSessionClient({ origin, secret }: { origin: string; application: string; secret: string }): SessionProbe {
  return async ({ accountId, sessionId, accountVersion }, signal) => {
    if (accountVersion !== 1) return false;
    const url = new URL(sessionPath, origin);
    url.search = new URLSearchParams({ accountId, sessionId }).toString();
    try {
      const response = await fetch(url, {
        method: 'POST', headers: { authorization: 'Bearer ' + secret }, redirect: 'error',
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(1_000)]) : AbortSignal.timeout(1_000),
      });
      return response.status === 204;
    } catch { return false; }
  };
}

export function watchGameSession(
  session: Parameters<SessionProbe>[0], isSessionActive: SessionProbe, onRevoked: () => void,
): () => void {
  const controller = new AbortController();
  const check = async () => {
    try {
      if (await isSessionActive(session, controller.signal)) {
        if (!controller.signal.aborted) timer = setTimeout(check, 2_000);
        return;
      }
    } catch { /* Close the connection when the authority cannot be reached. */ }
    if (!controller.signal.aborted) onRevoked();
  };
  let timer = setTimeout(check, 2_000);
  return () => { controller.abort(); clearTimeout(timer); };
}
