import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import type { AddressInfo } from 'node:net';
import { GameRuntime } from '../../apps/game-server/src/runtime';
import { createInternalApiServer } from '../../apps/game-server/src/internal-api';
import { GameplayGateway } from '../../apps/game-server/src/gameplay-gateway';
import { AuthoritativeGameClock } from '../../apps/game-server/src/game-clock';
import { ProjectionPublisher } from '../../apps/game-server/src/publisher';
import type { WorldData, WorldProvince } from '../../src/game/world-data';
import { PROTOCOL_VERSION } from '../../packages/protocol/src/version';

const origin = 'http://127.0.0.1:5173';
const gameId = 'world-at-war-2';
const ticketSecret = 'isolated-multiplayer-qa-ticket-secret';
const internalSecret = 'isolated-multiplayer-qa-internal-secret';
const password = 'SyntheticQaPassword123!';

function miniatureWorld(): WorldData {
  const provinces: WorldProvince[] = Array.from({ length: 12 }, (_, id) => ({
    id, center: [80 + id * 70, 100] as const, terrainId: 4, population: 10_000 - id,
    coastal: false, urban: true,
  }));
  const edges: number[] = [];
  for (let id = 0; id < 11; id++) {
    edges.push(provinces[id].center[0], 100, provinces[id + 1].center[0], 100, 1, 0, 0, 0);
  }
  return {
    width: 1200, height: 500, provinces,
    countries: [
      { id: 1, name: 'Alpha', color: '#aa0000', capitalProvinceId: 0 },
      { id: 2, name: 'Beta', color: '#0000aa', capitalProvinceId: 5 },
      { id: 3, name: 'Minor', color: '#888888', capitalProvinceId: 10 },
    ],
    provinceOwner: (id) => id < 5 ? 1 : id < 10 ? 2 : 3,
    provinceAt: (x) => Math.max(0, Math.min(11, Math.round((x - 80) / 70))),
    terrainClassAt: () => 4,
    connections: Float32Array.from(edges),
  };
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return (server.address() as AddressInfo).port;
}

async function freePort(): Promise<number> {
  const server = createServer();
  const port = await listen(server);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

async function waitForHealth(port: number, child: ChildProcess): Promise<void> {
  for (let attempt = 0; attempt < 75; attempt++) {
    if (child.exitCode !== null) throw new Error('Temporary auth server exited before becoming ready.');
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(500) });
      if (response.ok) return;
    } catch { /* The child may still be starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Temporary auth server did not start.');
}

interface QaAccount { readonly cookie: string; readonly name: string }
interface QaWire {
  readonly socket: WebSocket;
  readonly messages: Array<Record<string, any>>;
  readonly hello: Record<string, any>;
  readonly baseline: Record<string, any>;
  send(command: Record<string, unknown>, id?: string): Promise<Record<string, any>>;
  waitFor(predicate: (message: Record<string, any>) => boolean, timeoutMs?: number): Promise<Record<string, any>>;
}

function connectWire(url: string, ticket: string): Promise<QaWire> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { headers: { origin } });
    const messages: Array<Record<string, any>> = [];
    const waiters = new Set<{ predicate: (m: Record<string, any>) => boolean; resolve: (m: Record<string, any>) => void }>();
    let hello: Record<string, any> | undefined;
    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) { settled = true; reject(new Error('WebSocket baseline timeout')); }
      socket.close();
    }, 8_000);
    const waitFor = (predicate: (m: Record<string, any>) => boolean, timeoutMs = 5_000) =>
      new Promise<Record<string, any>>((yes, no) => {
        let active = true;
        const listener = { predicate, resolve: (message: Record<string, any>) => {
          if (!active) return;
          active = false;
          clearTimeout(timer);
          waiters.delete(listener);
          yes(message);
        } };
        const timer = setTimeout(() => {
          if (!active) return;
          active = false; waiters.delete(listener);
          no(new Error('Timed out waiting for a gameplay message.'));
        }, timeoutMs);
        waiters.add(listener);
      });
    const send = async (command: Record<string, unknown>, id = crypto.randomUUID()) => {
      const acknowledgement = waitFor((message) => message.type === 'commandAck' && message.commandId === id);
      socket.send(JSON.stringify({ type: 'command', commandId: id, command }));
      return acknowledgement;
    };
    socket.on('open', () => {
      socket.send(JSON.stringify({ type: 'authenticate', protocolVersion: PROTOCOL_VERSION, ticket }));
    });
    socket.on('message', (raw) => {
      const message = JSON.parse(String(raw)) as Record<string, any>;
      messages.push(message);
      for (const waiter of [...waiters]) if (waiter.predicate(message)) waiter.resolve(message);
      if (message.type === 'hello') hello = message;
      if (message.type === 'baseline' && !settled) {
        clearTimeout(timeout);
        settled = true;
        resolve({ socket, messages, hello: hello!, baseline: message, send, waitFor });
      }
      if (message.type === 'error' && !settled) {
        clearTimeout(timeout); settled = true;
        reject(new Error(message.message || 'Game connection rejected.'));
        socket.close();
      }
    });
    socket.on('error', (error) => {
      if (!settled) { clearTimeout(timeout); settled = true; reject(error); }
    });
  });
}

describe('real HTTP accounts + authenticated two-player WebSocket campaign', () => {
  let runtime: GameRuntime;
  let gateway: GameplayGateway;
  let server: Server;
  let auth: ChildProcess;
  let authPort: number;
  let tmp: string;
  const connected: WebSocket[] = [];

  const api = async (pathname: string, cookie: string | null, payload?: object) => {
    const response = await fetch(`http://127.0.0.1:${authPort}${pathname}`, {
      method: payload ? 'POST' : 'GET',
      headers: { origin, ...(cookie ? { cookie } : {}), ...(payload ? { 'content-type': 'application/json' } : {}) },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    return { status: response.status, cookie: response.headers.get('set-cookie'), body: await response.json() as any };
  };

  beforeAll(async () => {
    tmp = await mkdtemp(path.join(tmpdir(), 'ironfronts-multiplayer-qa-'));
    runtime = new GameRuntime(miniatureWorld());
    let publisher!: ProjectionPublisher;
    server = createInternalApiServer({
      runtime, internalSecret, revision: () => publisher.revision,
      afterJoin: async () => {}, log: () => {},
    });
    const gamePort = await listen(server);
    const clock = new AuthoritativeGameClock(() => runtime.session.state);
    gateway = new GameplayGateway({
      server, runtime, clientOrigin: origin, ticketSecret, debugControlsEnabled: false,
      world: { version: 'qa', hash: 'qa-hash', artifactHashes: {}, assetBaseUrl: origin + '/world' },
      clock, revision: () => publisher.revision,
      publishNow: () => publisher.publish(),
      saveGameInBackground: () => {}, beforeDebugChange: () => {},
      devSimSpeed: { get: () => 50, set: () => {}, enabled: false },
      devDiagnostics: { get: () => ({
        requestedSpeed: 50, effectiveSpeed: 50, pendingSimulationSeconds: 0,
        lastPumpSteps: 0, lastPumpMilliseconds: 0, overloaded: false,
      }) }, log: () => {},
    });
    publisher = new ProjectionPublisher(runtime, () => gateway.connections,
      (connection, message) => gateway.send(connection, message), () => 50);
    authPort = await freePort();
    auth = spawn(process.execPath, ['--import', 'tsx', 'apps/auth-server/src/main.ts'], {
      cwd: process.cwd(), stdio: 'ignore',
      env: {
        ...process.env, NODE_ENV: 'test',
        AUTH_PORT: String(authPort), CLIENT_ORIGIN: origin,
        GAME_INTERNAL_URL: `http://127.0.0.1:${gamePort}`,
        GAME_PUBLIC_WS_URL: `ws://127.0.0.1:${gamePort}/v2/game`,
        AUTH_DATABASE_PATH: path.join(tmp, 'auth.sqlite'),
        TICKET_SECRET: ticketSecret, INTERNAL_SERVICE_SECRET: internalSecret,
        IRONFRONTS_ADMIN_PASSWORD: '',
      },
    });
    await waitForHealth(authPort, auth);
  }, 20_000);

  afterAll(async () => {
    for (const socket of connected) socket.close();
    if (gateway) gateway.closeAll();
    if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (auth?.exitCode === null) {
      auth.kill('SIGTERM');
      await Promise.race([
        new Promise((resolve) => auth.once('exit', resolve)),
        new Promise((resolve) => setTimeout(resolve, 2_000)),
      ]);
      if (auth.exitCode === null) auth.kill('SIGKILL');
    }
    if (tmp) await rm(tmp, { recursive: true, force: true });
  }, 10_000);

  it('creates three real accounts, claims two independent seats and commands over distinct WebSockets', async () => {
    const register = async (name: string): Promise<QaAccount> => {
      const response = await api('/v1/auth/register', null, { username: name, password });
      expect(response.status).toBe(201);
      expect(response.cookie).toContain('ironfronts_session=');
      return { cookie: response.cookie!.split(';')[0], name };
    };
    const alice = await register('QaAlice');
    const bob = await register('QaBob');
    const charlie = await register('QaCharlie');

    expect((await api(`/v2/game/join?gameId=${gameId}`, alice.cookie, { countryId: 1 })).status).toBe(200);
    expect((await api(`/v2/game/join?gameId=${gameId}`, bob.cookie, { countryId: 2 })).status).toBe(200);
    expect((await api(`/v2/game/join?gameId=${gameId}`, charlie.cookie, { countryId: 1 })).status).toBe(409);
    expect((await api(`/v2/game/join?gameId=${gameId}`, alice.cookie, { countryId: 2 })).status).toBe(409);

    const makeWire = async (account: QaAccount) => {
      const result = await api(`/v2/game/connect?gameId=${gameId}`, account.cookie, {});
      expect(result.status).toBe(200);
      const wire = await connectWire(result.body.websocketUrl as string, result.body.ticket as string);
      connected.push(wire.socket);
      return wire;
    };
    const a = await makeWire(alice);
    const b = await makeWire(bob);
    expect(a.hello.countryId).toBe(1);
    expect(b.hello.countryId).toBe(2);
    expect(a.baseline.state.ownCountry.id).toBe(1);
    expect(b.baseline.state.ownCountry.id).toBe(2);

    const aliceArmy = Object.values(runtime.session.state.armies).find((army) => army.ownerCountryId === 1)!;
    const bobArmy = Object.values(runtime.session.state.armies).find((army) => army.ownerCountryId === 2)!;
    expect((await a.send({ type: 'renameArmy', armyId: bobArmy.id, name: 'Forged owner' })).ok).toBe(false);
    expect((await b.send({ type: 'renameArmy', armyId: aliceArmy.id, name: 'Forged owner' })).ok).toBe(false);
    expect((await a.send({ type: 'renameArmy', armyId: aliceArmy.id, name: 'Alpha spearhead' })).ok).toBe(true);
    expect(runtime.session.state.armies[aliceArmy.id].name).toBe('Alpha spearhead');

    expect((await a.send({ type: 'proposeDiplomacy', targetCountryId: 2, proposal: 'alliance' })).ok).toBe(true);
    const proposal = Object.values(runtime.session.state.diplomacyProposals ?? {}).find((item) => item.status === 'pending')!;
    expect((await b.send({ type: 'respondDiplomacy', proposalId: proposal.id, accept: true })).ok).toBe(true);

    const first = runtime.session.state.countries[1].stockpile;
    const beforeFunds = first.funds;
    const tradeId = 'stable-test-market-trade-id';
    const ack = await a.send({ type: 'marketTrade', action: 'buy', resource: 'oil', amount: 1 }, tradeId);
    expect(ack.ok).toBe(true);
    const fundsAfter = first.funds;
    expect(fundsAfter).toBe(beforeFunds - 10);
    expect((await a.send({ type: 'marketTrade', action: 'buy', resource: 'oil', amount: 1 }, tradeId)).ok).toBe(true);
    expect(first.funds).toBe(fundsAfter); // same ID cannot double-charge on replay

    expect((await a.send({ type: 'declareWar', targetCountryId: 2 })).ok).toBe(true);
    for (let step = 0; step < 60; step++) runtime.tick(1 / 3600);
    expect(runtime.session.gameTimeHours).toBeGreaterThan(0);
    expect(runtime.session.state.relations['1:2']).toBe('war');
    // Server publishes state changes to both players without swapping private sides.
    gateway.broadcast({ type: 'clockSync', clock: clockSnapshot() });
    function clockSnapshot() { return new AuthoritativeGameClock(() => runtime.session.state).snapshot(); }
    expect(a.socket.readyState).toBe(WebSocket.OPEN);
    expect(b.socket.readyState).toBe(WebSocket.OPEN);

    a.socket.close();
    await new Promise<void>((resolve) => a.socket.once('close', () => resolve()));
    const resumed = await makeWire(alice);
    expect(resumed.hello.countryId).toBe(1);
    expect(resumed.baseline.state.ownCountry.id).toBe(1);
    expect(resumed.baseline.state.armies[aliceArmy.id].name).toBe('Alpha spearhead');
    expect((await b.send({ type: 'renameArmy', armyId: bobArmy.id, name: 'Beta guard' })).ok).toBe(true);
    expect(runtime.session.state.armies[bobArmy.id].name).toBe('Beta guard');
    expect(resumed.socket.readyState).toBe(WebSocket.OPEN);
  }, 30_000);
});
