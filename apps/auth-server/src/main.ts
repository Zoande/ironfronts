import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { simpleAuth } from '../../server/auth-mode';
import { DiagnosticLog, failureFields, type DiagnosticLevel } from '../../server/diagnostic-log';
import { observeResponse, requestRoute } from '../../server/http-diagnostics';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { credentialsSchema, GAME_ID, joinGameSchema, PROTOCOL_VERSION, type GameLobby, type SessionResponse } from '@ironfronts/protocol';

import { config } from './config';
import { clientAddress } from './client-address';

import { isDebugEntitledUsername } from './debug-entitlement';
import { HttpRequestError, publicRequestError } from './http-errors';
import { gameServiceRequest } from './game-service-request';

const { Store, RegistrationError, createRateLimiter, readSessionCookie, createGameSessionEndpoint,
  campaignTickets, ticketApplication } = simpleAuth
  ? {
      ...await import('./simple-auth-store'),
      ...await import('../../server/simple-game-auth'),
      Store: (await import('./simple-auth-store')).SimpleAuthStore,
    }
  : {
      ...await import('@elitedevs-org/auth'),
      ...await import('@elitedevs-org/auth/http'),
      ...await import('@elitedevs-org/auth/game-ticket'),
      ...await import('../../server/game-auth'),
      Store: (await import('./auth-store')).AuthStore,
    };

await mkdir(path.dirname(config.authDatabasePath), { recursive: true });
const store = new Store(config.authDatabasePath, config.sessionTtlMs);
if (process.env.IRONFRONTS_ADMIN_PASSWORD) await store.ensureAdminAccount(process.env.IRONFRONTS_ADMIN_PASSWORD);
const limiter = createRateLimiter({ limit: 20, windowMs: 15 * 60_000 });
const checkGameSession = createGameSessionEndpoint({
  application: ticketApplication, secret: config.internalSecret,
  isSessionActive: store.auth.isGameSessionActive,
});
const SESSION_COOKIE = simpleAuth ? 'ironfronts_simple_session' : 'ironfronts_session';
const campaignXpSchema = z.object({
  campaignId: z.uuid(),
  totals: z.array(z.tuple([z.string().min(1), z.number().int().positive()])),
});

const authDiagnosticsPath = process.env.AUTH_DIAGNOSTICS_PATH?.trim();
const diagnosticLog = new DiagnosticLog(authDiagnosticsPath ? path.resolve(authDiagnosticsPath) : undefined);
const routes = new Set([
  '/health', '/v1/auth/register', '/v1/auth/login', '/v1/auth/logout', '/v1/auth/session',
  '/v1/profile', '/v2/game', '/v2/game/join', '/v2/game/connect', '/internal/v1/commander-xp',
  '/internal/eliteauth/game-session', '/internal/simpleauth/game-session',
]);

function log(level: DiagnosticLevel, event: string, fields: Record<string, unknown> = {}): void {
  diagnosticLog.write(level, 'auth-server', event, fields);
  if (!diagnosticLog.filePath || event === 'listening' || event === 'shutdown') {
    console.log(JSON.stringify({ timestamp: new Date().toISOString(), level, service: 'auth-server', event, ...fields }));
  }
}

function corsHeaders(): Record<string, string> {
  return {
    'access-control-allow-origin': config.clientOrigin,
    'access-control-allow-credentials': 'true',
    'access-control-expose-headers': 'Retry-After',
    'vary': 'Origin',
  };
}

function sendJson(response: ServerResponse, status: number, value: unknown, headers: Record<string, string> = {}): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...corsHeaders(), ...headers });
  response.end(JSON.stringify(value));
}

async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  // Preserve the response socket when rejecting an oversized streaming body.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > 16_384) {
      request.resume();
      throw new HttpRequestError(413, 'Request body is too large.');
    }
    chunks.push(buffer);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>; }
  catch { throw new HttpRequestError(400, 'Request body must be valid JSON.'); }
}

function cookie(token: string, maxAgeSeconds: number): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSeconds}${config.production ? '; Secure' : ''}`;
}

function requireOrigin(request: IncomingMessage): boolean {
  return request.method === 'GET' || request.method === 'HEAD' || request.headers.origin === config.clientOrigin;
}

/** Short, field-specific copy for credentialsSchema failures; ZodError.message is raw JSON and must never reach the client. */
function credentialsValidationMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  const field = issue?.path[0];
  if (field === 'username') {
    if (issue.code === 'too_small') return 'Username must be at least 3 characters.';
    if (issue.code === 'too_big') return 'Username must be 32 characters or fewer.';
  }
  if (field === 'password') {
    if (issue.code === 'too_small') return 'Password must be at least 8 characters.';
    if (issue.code === 'too_big') return 'Password must be 256 characters or fewer.';
  }
  return 'Please check your username and password and try again.';
}

const EUROPE_GAME_ID = 'europe-at-war-1';
const issuer = new Map([GAME_ID, EUROPE_GAME_ID].map((id) => [id, campaignTickets(id, config.ticketSecret)]));
function gameService(gameId: string) {
  if (gameId === GAME_ID) return { internalUrl: config.gameInternalUrl, websocketUrl: config.gamePublicWsUrl };
  if (gameId === EUROPE_GAME_ID) return { internalUrl: config.europeInternalUrl, websocketUrl: config.europePublicWsUrl };
  throw new HttpRequestError(400, 'Unknown campaign.');
}

async function gameRequest<T>(gameId: string, pathname: string, init?: RequestInit): Promise<T> {
  return gameServiceRequest<T>(`${gameService(gameId).internalUrl}${pathname}`, config.internalSecret, init);
}

async function assignment(
  accountId: string, gameId: string = GAME_ID, backfillUsernames = false,
): Promise<{ gameId: string; countryId: number } | null> {
  const query = new URLSearchParams({ accountId });
  if (backfillUsernames) query.set('includeMissingUsernames', '1');
  const lobby = await gameRequest<GameLobby & { missingUsernameAccountIds?: string[] }>(
    gameId, `/internal/v2/lobby?${query}`,
  );
  if (lobby.assignedCountryId === null) return null;
  if (backfillUsernames && lobby.missingUsernameAccountIds?.length) {
    const usernames = await store.accountUsernames(lobby.missingUsernameAccountIds);
    if (usernames.length) {
      await gameRequest(gameId, '/internal/v2/seat-usernames', {
        method: 'POST', body: JSON.stringify({ usernames }),
      }).catch(() => log('warn', 'seat_usernames_backfill_failed', { gameId }));
    }
  }
  return { gameId: lobby.gameId, countryId: lobby.assignedCountryId };
}

async function sessionResponse(account: { id: string; username: string } | null): Promise<SessionResponse> {
  if (!account) return { authenticated: false };
  const assignments = await Promise.all([GAME_ID, EUROPE_GAME_ID]
    .map((gameId) => assignment(account.id, gameId).catch(() => null)));
  return {
    authenticated: true,
    account: { id: account.id, username: account.username },
    assignment: assignments.find((item) => item !== null) ?? null,
    profile: store.commanderProfile(account.id),
  };
}

const server = createServer(async (request, response) => {
  const route = requestRoute(request, routes);
  if (diagnosticLog.filePath) observeResponse(request, response, route, (fields, completed) =>
    log(completed ? 'info' : 'warn', 'http_request', fields));
  try {
    if (await checkGameSession(request, response)) return;
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    if (request.method === 'POST' && url.pathname === '/internal/v1/commander-xp') {
      if (request.headers.authorization !== `Bearer ${config.internalSecret}`) {
        sendJson(response, 401, { error: 'Invalid service credentials.' });
        return;
      }
      const progress = campaignXpSchema.safeParse(await body(request));
      if (!progress.success) {
        sendJson(response, 400, { error: 'Invalid campaign XP totals.' });
        return;
      }
      const { campaignId, totals } = progress.data;
      const knownAccounts: Array<{ accountId: string }> = await store.accountUsernames(totals.map(([accountId]) => accountId));
      const accounts = new Set(knownAccounts.map(({ accountId }) => accountId));
      store.syncCampaignXp(campaignId, totals.filter(([accountId]) => accounts.has(accountId)));
      sendJson(response, 200, { ok: true });
      return;
    }
    if (request.method === 'OPTIONS') {
      if (request.headers.origin !== config.clientOrigin) { sendJson(response, 403, { error: 'Origin not allowed.' }); return; }
      response.writeHead(204, { ...corsHeaders(), 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' });
      response.end();
      return;
    }
    if (!requireOrigin(request)) { sendJson(response, 403, { error: 'Origin not allowed.' }); return; }
    if (url.pathname === '/health') { sendJson(response, 200, { ok: true, service: 'auth-server' }); return; }
    const sessionToken = readSessionCookie(request.headers.cookie, SESSION_COOKIE);
    const current = sessionToken ? await store.auth.session(sessionToken) : null;
    const account = current?.account ?? null;

    if (request.method === 'POST' && (url.pathname === '/v1/auth/register' || url.pathname === '/v1/auth/login')) {
      const retry = limiter(`${clientAddress(request, config.trustedProxyAddresses)}:${url.pathname}`, Date.now());
      if (retry) {
        sendJson(response, 429, { error: 'Too many attempts. Try again later.' }, { 'retry-after': String(retry) });
        return;
      }
      const input = credentialsSchema.parse(await body(request));
      const registering = url.pathname.endsWith('/register');
      if (registering && config.adminReserved && isDebugEntitledUsername(input.username)) {
        sendJson(response, 400, { error: 'This account is reserved for the administrator.' });
        return;
      }
      const authenticated = registering ? await store.auth.register(input) : await store.auth.login(input);
      if (!authenticated) { sendJson(response, 401, { error: 'Invalid username or password.' }); return; }
      sendJson(response, registering ? 201 : 200, await sessionResponse(authenticated.account), {
        'set-cookie': cookie(authenticated.token, Math.floor(config.sessionTtlMs / 1_000)),
      });
      log('info', registering ? 'registered' : 'logged_in', { accountId: authenticated.account.id });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/v1/auth/logout') {
      if (sessionToken) await store.auth.logout(sessionToken);
      sendJson(response, 200, { ok: true }, { 'set-cookie': cookie('', 0) });
      return;
    }
    if (request.method === 'GET' && url.pathname === '/v1/auth/session') {
      sendJson(response, 200, await sessionResponse(account));
      return;
    }
    if (!account) { sendJson(response, 401, { error: 'Authentication required.' }); return; }
    if (request.method === 'GET' && url.pathname === '/v1/profile') {
      sendJson(response, 200, store.commanderProfile(account.id));
      return;
    }
    if (request.method === 'GET' && url.pathname === '/v2/game') {
      const gameId = url.searchParams.get('gameId') ?? GAME_ID;
      sendJson(response, 200, await gameRequest<GameLobby>(gameId, `/internal/v2/lobby?accountId=${encodeURIComponent(account.id)}`));
      return;
    }
    if (request.method === 'POST' && url.pathname === '/v2/game/join') {
      const input = joinGameSchema.parse(await body(request));
      const gameId = url.searchParams.get('gameId') ?? GAME_ID;
      const joined = await gameRequest<{ ok: true; countryId: number }>(gameId, '/internal/v2/join', {
        method: 'POST', body: JSON.stringify({ accountId: account.id, countryId: input.countryId, username: account.username }),
      });
      sendJson(response, 200, { assignment: { gameId, countryId: joined.countryId } });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/v2/game/connect') {
      const gameId = url.searchParams.get('gameId') ?? GAME_ID;
      const assigned = await assignment(account.id, gameId, true);
      if (!assigned) { sendJson(response, 409, { error: 'Choose a country before connecting.' }); return; }
      const tickets = issuer.get(assigned.gameId);
      if (!tickets || !current) { sendJson(response, 409, { error: 'Campaign not available.' }); return; }
      const ticket = tickets.issue(current.authority, {
        countryId: assigned.countryId, debugEntitled: isDebugEntitledUsername(account.username),
      });
      sendJson(response, 200, { ticket, websocketUrl: gameService(gameId).websocketUrl, protocolVersion: PROTOCOL_VERSION });
      return;
    }
    sendJson(response, 404, { error: 'Not found.' });
  } catch (error) {
    if (error instanceof RegistrationError) {
      const message = error.code === 'username_taken' ? 'Username is already registered.'
        : error.code === 'invalid_username' ? 'Username must be 3–32 characters.'
        : 'Please check your username and password and try again.';
      sendJson(response, error.code === 'username_taken' ? 409 : 400, { error: message });
      return;
    }
    if (error instanceof z.ZodError) {
      const message = credentialsValidationMessage(error);
      sendJson(response, 400, { error: message });
      log('warn', 'request_failed', { route, errorType: 'ValidationError' });
      return;
    }
    const { status, message } = publicRequestError(error);
    sendJson(response, status, { error: message }, status === 503 || status === 504 ? { 'retry-after': '5' } : {});
    log(status >= 500 ? 'error' : 'warn', 'request_failed', { route, status, ...failureFields(error) });
  }
});

const cleanupTimer = setInterval(async () => {
  try { await store.auth.cleanup(); }
  catch (error) { log('warn', 'session_cleanup_failed', failureFields(error)); }
}, 60_000);
server.listen(config.port, '127.0.0.1', () => log('info', 'listening', { port: config.port }));

function shutdown(signal: string): void {
  log('info', 'shutdown', { signal });
  clearInterval(cleanupTimer);
  server.close(() => { store.close(); void diagnosticLog.flush().then(() => process.exit(0)); });
  setTimeout(() => process.exit(1), 5_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
