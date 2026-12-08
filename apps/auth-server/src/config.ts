import path from 'node:path';
import { serviceSecret } from '../../server/service-secret';
import { trustedProxyAddresses } from './client-address';

function numberEnv(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number.`);
  return value;
}

export const config = {
  adminReserved: process.env.ADMIN_RESERVED !== 'false',
  port: numberEnv('AUTH_PORT', 3001),
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://127.0.0.1:5173',
  gameInternalUrl: process.env.GAME_INTERNAL_URL ?? 'http://127.0.0.1:3002',
  gamePublicWsUrl: process.env.GAME_PUBLIC_WS_URL ?? 'ws://127.0.0.1:3002/v2/game',
  europeInternalUrl: process.env.EUROPE_INTERNAL_URL ?? 'http://127.0.0.1:3003',
  europePublicWsUrl: process.env.EUROPE_PUBLIC_WS_URL ?? 'ws://127.0.0.1:3003/v2/game',
  sessionTtlMs: numberEnv('SESSION_TTL_SECONDS', 86_400) * 1_000,
  authDatabasePath: path.resolve(
    process.cwd(),
    process.env.AUTH_DATABASE_PATH ?? path.join(process.env.DATA_DIRECTORY ?? 'data', 'auth.sqlite'),
  ),
  ticketSecret: serviceSecret('TICKET_SECRET', 'ironfronts-local-ticket-secret-change-me'),
  internalSecret: serviceSecret('INTERNAL_SERVICE_SECRET', 'ironfronts-local-service-secret-change-me'),
  trustedProxyAddresses: trustedProxyAddresses(process.env.AUTH_TRUSTED_PROXY_ADDRESSES),
  production: process.env.NODE_ENV === 'production',
} as const;
