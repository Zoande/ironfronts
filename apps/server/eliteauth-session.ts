import { createHmac } from 'node:crypto';
import type { GameTicketClaims } from '@elitedevs-org/auth/game-ticket';
import { ticketApplication } from './game-auth';

type Session = Pick<GameTicketClaims, 'accountId' | 'sessionId' | 'accountVersion'>;
type SessionStatus = 'active' | 'revoked' | 'unavailable';
export type SessionEndReason = Exclude<SessionStatus, 'active'>;
const CHECK_INTERVAL_MS = 2_000;
const REQUEST_TIMEOUT_MS = 3_000;
const RETRY_DELAY_MS = 500;
const LAST_CONFIRMATION_LIMIT_MS = 12_000;

export function createEliteAuthSessionAuthority(
  origin: string, secret: string, onProbe?: (status: number | 'unavailable', durationMs: number) => void,
) {
  const endpoint = new URL('/internal/eliteauth/game-session', origin);
  const localHttp = endpoint.protocol === 'http:'
    && ['127.0.0.1', '[::1]', 'localhost'].includes(endpoint.hostname);
  if (endpoint.origin !== origin || (endpoint.protocol !== 'https:' && !localHttp)) {
    throw new TypeError('Gameplay session authority requires an HTTPS or loopback HTTP origin');
  }
  // Match the EliteAuth endpoint's application-scoped service authentication.
  const key = createHmac('sha256', secret).update('eliteauth-game-session-v1.').update(ticketApplication);
  const authorization = 'Bearer ' + key.digest('base64url');

  async function probe(
    { accountId, sessionId, accountVersion }: Session, signal: AbortSignal, timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<SessionStatus> {
    const started = performance.now();
    const encoded = Buffer.from(JSON.stringify({ accountId, sessionId, accountVersion })).toString('base64url');
    try {
      const response = await fetch(endpoint, {
        method: 'POST', redirect: 'error', cache: 'no-store',
        headers: { authorization, 'x-eliteauth-session': encoded },
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      });
      onProbe?.(response.status, performance.now() - started);
      if (response.status === 204) return 'active';
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403) return 'revoked';
    } catch {
      onProbe?.('unavailable', performance.now() - started);
    }
    return 'unavailable';
  }

  return {
    async isSessionActive(session: Session, signal = new AbortController().signal): Promise<boolean> {
      // Admission always needs a positive response. Only retry an unavailable authority.
      const first = await probe(session, signal);
      if (first !== 'unavailable' || signal.aborted) return first === 'active';
      await new Promise<void>(resolve => setTimeout(resolve, RETRY_DELAY_MS).unref());
      return !signal.aborted && await probe(session, signal) === 'active';
    },

    watch(session: Session, onEnded: (reason: SessionEndReason) => void): () => void {
      const controller = new AbortController();
      let confirmedAt = performance.now();
      let timer: ReturnType<typeof setTimeout>;
      const stop = (): void => {
        controller.abort();
        clearTimeout(timer);
      };
      const end = (reason: SessionEndReason): void => {
        stop();
        onEnded(reason);
      };
      const schedule = (delay: number): void => {
        timer = setTimeout(() => { void check(); }, delay).unref();
      };
      const check = async (): Promise<void> => {
        const remaining = Math.floor(LAST_CONFIRMATION_LIMIT_MS - (performance.now() - confirmedAt));
        if (remaining <= 0) { end('unavailable'); return; }
        const status = await probe(session, controller.signal, Math.min(remaining, REQUEST_TIMEOUT_MS));
        if (controller.signal.aborted) return;
        if (status === 'revoked') { end(status); return; }
        if (status === 'active') {
          confirmedAt = performance.now();
          schedule(CHECK_INTERVAL_MS);
          return;
        }
        // Keep the connection only within the grace period since the last successful check.
        const graceLeft = LAST_CONFIRMATION_LIMIT_MS - (performance.now() - confirmedAt);
        if (graceLeft <= 0) end('unavailable');
        else schedule(Math.min(RETRY_DELAY_MS, graceLeft));
      };
      schedule(CHECK_INTERVAL_MS);
      return stop;
    },
  };
}
