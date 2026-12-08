import { createGameTickets } from '@elitedevs-org/auth/game-ticket';
import { PROTOCOL_VERSION } from '@ironfronts/protocol';

export const ticketApplication = 'ironfronts';
export const SESSION_ADMISSION_TIMEOUT_MS = 7_000;

export function campaignTickets(gameId: string, secret: string) {
  return createGameTickets({
    application: ticketApplication,
    audience: gameId,
    protocolVersion: PROTOCOL_VERSION,
    signingKeyId: 'current',
    keys: { current: secret },
    lifetimeMs: 30_000,
    admissionTimeoutMs: SESSION_ADMISSION_TIMEOUT_MS,
  });
}
