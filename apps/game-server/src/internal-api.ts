/** Service-to-service game lobby/join HTTP API. */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { credentialsSchema } from '@ironfronts/protocol';
import { z } from 'zod';
import type { GameRuntime } from './runtime';
import { failureFields } from '../../server/diagnostic-log';
import { observeResponse, requestRoute } from '../../server/http-diagnostics';

const routes = new Set(['/health', '/internal/v2/lobby', '/internal/v2/join', '/internal/v2/seat-usernames']);

const usernameSchema = credentialsSchema.shape.username;
const seatUsernamesSchema = z.array(z.object({ accountId: z.string().min(1), username: usernameSchema }));

const jsonHeaders = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > 32_768) throw new Error('Request body is too large.');
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>;
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, jsonHeaders);
  response.end(JSON.stringify(value));
}

export interface InternalApiOptions {
  readonly runtime: GameRuntime;
  readonly internalSecret: string;
  readonly revision: () => number;
  readonly afterJoin: () => Promise<void>;
  readonly diagnostics?: boolean;
  readonly log: (
    level: 'info' | 'warn' | 'error', event: string, fields?: Record<string, unknown>,
  ) => void;
}

export function createInternalApiServer(options: InternalApiOptions) {
  return createServer(async (request, response) => {
    const route = requestRoute(request, routes);
    if (options.diagnostics) observeResponse(request, response, route, (fields, completed) =>
      options.log(completed ? 'info' : 'warn', 'http_request', fields));
    try {
      const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
      if (url.pathname === '/health') {
        sendJson(response, 200, {
          ok: true, service: 'game-server', gameId: options.runtime.lobby().gameId,
          revision: options.revision(),
        });
        return;
      }
      if (!url.pathname.startsWith('/internal/v2/')) {
        sendJson(response, 404, { error: 'Not found.' });
        return;
      }
      if (request.headers.authorization !== `Bearer ${options.internalSecret}`) {
        sendJson(response, 401, { error: 'Invalid service credentials.' });
        return;
      }
      if (request.method === 'GET' && url.pathname === '/internal/v2/lobby') {
        const lobby = options.runtime.lobby(url.searchParams.get('accountId') ?? undefined);
        sendJson(response, 200, url.searchParams.get('includeMissingUsernames') === '1'
          ? { ...lobby, missingUsernameAccountIds: options.runtime.seatsWithoutUsernames() }
          : lobby);
        return;
      }
      if (request.method === 'POST' && url.pathname === '/internal/v2/join') {
        const input = await body(request);
        if (typeof input.accountId !== 'string' || !Number.isInteger(input.countryId)) {
          sendJson(response, 400, { error: 'accountId and countryId are required.' });
          return;
        }
        const username = usernameSchema.optional().safeParse(input.username);
        if (!username.success) { sendJson(response, 400, { error: 'Invalid username.' }); return; }
        const result = options.runtime.join(input.accountId, Number(input.countryId), username.data);
        if (result.ok) await options.afterJoin();
        sendJson(response, result.ok ? 200 : 409, result);
        if (result.ok) options.log('info', 'country_claimed', { countryId: result.countryId });
        return;
      }
      if (request.method === 'POST' && url.pathname === '/internal/v2/seat-usernames') {
        const usernames = seatUsernamesSchema.safeParse((await body(request)).usernames);
        if (!usernames.success) { sendJson(response, 400, { error: 'Invalid seat usernames.' }); return; }
        if (options.runtime.backfillSeatUsernames(usernames.data)) await options.afterJoin();
        sendJson(response, 200, { ok: true });
        return;
      }
      sendJson(response, 404, { error: 'Not found.' });
    } catch (error) {
      options.log('error', 'request_failed', { route, ...failureFields(error) });
      const message = error instanceof Error ? error.message : 'Unexpected server error.';
      sendJson(response, 500, { error: message });
    }
  });
}
