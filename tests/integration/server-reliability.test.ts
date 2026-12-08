import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, type CommandPayload, type ServerMessage } from '../../packages/protocol/src/index';
import type { PersistedGame } from '../../apps/game-server/src/persistence';

const origin = 'http://127.0.0.1:5173';
const internalSecret = 'isolated-reliability-service-secret';
const ticketSecret = 'isolated-reliability-ticket-secret';
const gameId = 'world-at-war-2';

interface Service {
  child: ChildProcess;
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  output(): string;
}
const services: Service[] = [];
const sockets: WebSocket[] = [];
const directories: string[] = [];

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>(resolve => server.close(() => resolve()));
  return port;
}

function launch(entry: string, env: NodeJS.ProcessEnv): Service {
  const child = spawn(process.execPath, ['--import', 'tsx', entry], {
    cwd: process.cwd(), env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const collect = (chunk: Buffer): void => { output = (output + chunk.toString()).slice(-8_000); };
  child.stdout?.on('data', collect);
  child.stderr?.on('data', collect);
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  // Keep a launch failure handled even when it happens during another await.
  void exited.catch(() => undefined);
  const service = { child, exited, output: () => output };
  services.push(service);
  return service;
}

async function ready(service: Service, port: number): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (service.child.exitCode !== null || service.child.signalCode !== null) {
      throw new Error(`Temporary service exited before readiness: ${service.output()}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(300) });
      await response.arrayBuffer();
      if (response.ok) return;
    } catch { /* The process may still be starting. */ }
    await delay(50);
  }
  throw new Error(`Temporary service did not become ready: ${service.output()}`);
}

async function stop(service: Service): Promise<void> {
  service.child.kill('SIGTERM');
  const result = await Promise.race([service.exited, delay(10_000, undefined, { ref: false })]);
  if (!result) throw new Error(`Temporary service did not shut down: ${service.output()}`);
  expect(result, service.output()).toEqual({ code: 0, signal: null });
}

/** Small self-contained package: no checked-in/generated production map needed. */
async function writeWorld(directory: string): Promise<void> {
  await mkdir(directory);
  const provinces = Array.from({ length: 12 }, (_, id) => ({
    id, center: [50 + id * 100, 100], terrainId: 4, population: 10_000 - id, coastal: false,
  }));
  const connections = provinces.slice(1).flatMap((province, index) => [
    provinces[index].center[0], 100, province.center[0], 100, 1, 0, 0, 0,
  ]);
  const bytes = (array: Uint16Array | Uint32Array | Float32Array) => new Uint8Array(array.buffer);
  const put = (name: string, value: string | Uint8Array) => writeFile(path.join(directory, name), value);
  await Promise.all([
    put('world.json', JSON.stringify({ version: 'reliability-test', world: { width: 1200, height: 200 },
      politics: { countries: [
        { id: 1, name: 'Alpha', color: '#f00', capitalProvinceId: 0 },
        { id: 2, name: 'Beta', color: '#00f', capitalProvinceId: 6 },
      ] }, fields: {
        provinceIds: { url: 'province-ids.u16', width: 12, height: 1 },
        surface: { url: 'surface.rgba8', width: 12, height: 1 },
      } })),
    put('province-details.json', JSON.stringify({ provinces })),
    put('province-owners.u32', bytes(new Uint32Array([0, ...provinces.map(({ id }) => id < 6 ? 1 : 2)]))),
    put('province-ids.u16', bytes(new Uint16Array(provinces.map(({ id }) => id + 1)))),
    put('surface.rgba8', new Uint8Array(provinces.flatMap(() => [4, 0, 0, 255]))),
    put('height.f32', bytes(new Float32Array(12))),
    put('connections.f32', bytes(new Float32Array(connections))),
  ]);
}

async function wire(descriptor: { ticket: string; websocketUrl: string }) {
  const socket = new WebSocket(descriptor.websocketUrl, { headers: { origin } });
  sockets.push(socket);
  const received: ServerMessage[] = [];
  const listeners = new Set<(message: ServerMessage) => void>();
  socket.on('message', raw => {
    const message = JSON.parse(String(raw)) as ServerMessage;
    received.push(message);
    for (const listener of listeners) listener(message);
  });
  socket.on('error', () => { /* Waiters report bounded timeouts; cleanup always terminates sockets. */ });
  socket.on('open', () => socket.send(JSON.stringify({ type: 'authenticate', protocolVersion: PROTOCOL_VERSION,
    ticket: descriptor.ticket })));
  function wait<T extends ServerMessage>(predicate: (message: ServerMessage) => message is T): Promise<T> {
    const existing = received.find(predicate);
    if (existing) return Promise.resolve(existing);
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { listeners.delete(listener); reject(new Error('Timed out waiting for a gameplay message.')); }, 5_000);
      const listener = (message: ServerMessage): void => {
        if (!predicate(message)) return;
        listeners.delete(listener); clearTimeout(timer); resolve(message);
      };
      listeners.add(listener);
    });
  }
  const baseline = await wait((message): message is Extract<ServerMessage, { type: 'baseline' }> => message.type === 'baseline');
  return {
    socket, baseline,
    async command(command: CommandPayload) {
      const commandId = randomUUID();
      const result = wait((message): message is Extract<ServerMessage, { type: 'commandAck' }> =>
        message.type === 'commandAck' && message.commandId === commandId);
      socket.send(JSON.stringify({ type: 'command', commandId, command }));
      return result;
    },
  };
}

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.terminate();
  for (const service of services.splice(0)) {
    if (service.child.exitCode === null && service.child.signalCode === null) service.child.kill('SIGKILL');
    await service.exited.catch(() => undefined);
  }
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

describe('real-service reliability with isolated SimpleAuth', () => {
  it('recovers account/seat access after an auth restart, saves the final command on SIGTERM, and retries durable XP', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'ironfronts-reliability-'));
    directories.push(directory);
    const world = path.join(directory, 'world');
    await writeWorld(world);
    const [authPort, gamePort] = await Promise.all([freePort(), freePort()]);
    const gameFile = path.join(directory, 'campaign.json');
    const gameLog = path.join(directory, 'game.jsonl');
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: 'test', SIMPLEAUTH: 'true', MAP_KIND: '', CLIENT_ORIGIN: origin,
      AUTH_PORT: String(authPort), GAME_PORT: String(gamePort),
      GAME_INTERNAL_URL: `http://127.0.0.1:${gamePort}`, EUROPE_INTERNAL_URL: `http://127.0.0.1:${gamePort}`,
      GAME_PUBLIC_WS_URL: `ws://127.0.0.1:${gamePort}/v2/game`,
      AUTH_INTERNAL_ORIGIN: `http://127.0.0.1:${authPort}`,
      WORLD_DIRECTORY: world, GAME_DATA_PATH: gameFile,
      AUTH_DATABASE_PATH: path.join(directory, 'auth.sqlite'),
      DIAGNOSTICS_PATH: gameLog, AUTH_DIAGNOSTICS_PATH: path.join(directory, 'auth.jsonl'),
      TICKET_SECRET: ticketSecret, INTERNAL_SERVICE_SECRET: internalSecret,
      IRONFRONTS_ADMIN_PASSWORD: '', IRONFRONTS_DEBUG_CONTROLS_ENABLED: 'false', GAME_SHUTDOWN_TIMEOUT_MS: '8000',
    };
    let cookie = '';
    const api = async <T = Record<string, unknown>>(pathname: string, body?: unknown) => {
      const response = await fetch(`http://127.0.0.1:${authPort}${pathname}`, {
        method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(6_000),
        headers: { origin, ...(cookie ? { cookie } : {}), 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, cookie: response.headers.get('set-cookie'), body: await response.json() as T };
    };
    let auth = launch('apps/auth-server/src/main.ts', env);
    let game = launch('apps/game-server/src/main.ts', env);
    await Promise.all([ready(auth, authPort), ready(game, gamePort)]);
    const oversized = await api('/v1/auth/register', { username: 'Oversized', password: 'x'.repeat(65_536) });
    expect(oversized.status).toBe(413);
    expect(oversized.body).toEqual({ error: 'Request body is too large.' });
    const credentials = { username: 'ReliabilityPlayer', password: 'LocalTestPassword123!' };
    expect((await api('/v1/auth/register', credentials)).status).toBe(201);
    const login = await api<{ account: { id: string } }>('/v1/auth/login', credentials);
    expect(login.status).toBe(200);
    cookie = login.cookie!.split(';')[0];
    expect(cookie).toContain('ironfronts_simple_session=');
    const accountId = login.body.account.id;
    expect((await api(`/v2/game/join?gameId=${gameId}`, { countryId: 1 })).status).toBe(200);
    const claimed = JSON.parse(await readFile(gameFile, 'utf8')) as PersistedGame;
    expect(claimed.runtime.seats.some(([account, country]) => account === accountId && country === 1)).toBe(true);
    const connect = async () => {
      const descriptor = await api<{ ticket: string; websocketUrl: string }>(`/v2/game/connect?gameId=${gameId}`, {});
      expect(descriptor.status).toBe(200);
      return wire(descriptor.body);
    };
    const first = await connect();
    const army = Object.values(first.baseline.state.armies).find(item => item.own)!;
    expect(army).toBeDefined();
    expect((await first.command({ type: 'renameArmy', armyId: army.id, name: 'Before auth restart' })).ok).toBe(true);

    // SimpleAuth is local-only and closes an unverifiable connection. The
    // production EliteAuth grace policy is covered by its dedicated tests.
    await stop(auth);
    first.socket.close();
    auth = launch('apps/auth-server/src/main.ts', env);
    await ready(auth, authPort);
    expect((await api('/v1/auth/session')).body.authenticated).toBe(true);
    const recovered = await connect();
    expect(recovered.baseline.state.armies[army.id].name).toBe('Before auth restart');
    expect((await recovered.command({ type: 'renameArmy', armyId: army.id, name: 'Final durable order' })).ok).toBe(true);
    // Do not wait for the five-second autosave. SIGTERM must drain the request
    // that follows the acknowledgement and save the latest authoritative state.
    await stop(game);
    const saved = JSON.parse(await readFile(gameFile, 'utf8')) as PersistedGame;
    expect(saved.runtime.state.armies[army.id].name).toBe('Final durable order');
    expect(saved.runtime.seats.some(([account]) => account === accountId)).toBe(true);

    // Model durable campaign XP awaiting synchronization using only this
    // stopped test campaign, then start with the auth dependency unavailable.
    saved.runtime.state.countries[1].commanderXp = 25;
    await writeFile(gameFile, JSON.stringify(saved));
    await stop(auth);
    game = launch('apps/game-server/src/main.ts', env);
    await ready(game, gamePort);
    await expect.poll(async () => (await readFile(gameLog, 'utf8')).includes('commander_xp_sync_failed'),
      { timeout: 5_000, interval: 50 }).toBe(true);
    auth = launch('apps/auth-server/src/main.ts', env);
    await ready(auth, authPort);
    await expect.poll(async () => (await api<{ xp: number }>('/v1/profile')).body.xp,
      { timeout: 8_000, interval: 100 }).toBe(25);
    const restored = await connect();
    expect(restored.baseline.state.armies[army.id].name).toBe('Final durable order');
    await stop(game);
    const last = JSON.parse(await readFile(gameFile, 'utf8')) as PersistedGame;
    expect(last.runtime.state.countries[1].commanderXp).toBe(25);
    expect((await api<{ xp: number }>('/v1/profile')).body.xp).toBe(25);
    const events = (await readFile(gameLog, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as { event: string });
    expect(events.filter(event => event.event === 'shutdown_saved')).toHaveLength(2);
    expect(events.some(event => event.event === 'final_game_save_failed' || event.event === 'shutdown_timeout')).toBe(false);
    await stop(auth);
  }, 45_000);
});
