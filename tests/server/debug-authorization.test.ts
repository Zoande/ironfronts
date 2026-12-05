import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { GAME_ID, PROTOCOL_VERSION } from '../../packages/protocol/src/index';
import { campaignTickets } from '../../apps/server/game-auth';
import { GameplayGateway } from '../../apps/game-server/src/gameplay-gateway';
import { isDebugEntitledUsername } from '../../apps/auth-server/src/debug-entitlement';
import { NORMAL_GAME_SPEED } from '../../src/game/pacing';

const secret = 'a sufficiently long debug authorization secret';
const debugPassword = 'correct horse battery staple';
const openGateways: Array<{ gateway: GameplayGateway; server: ReturnType<typeof createServer> }> = [];

class FakeSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN;
  bufferedAmount = 0;
  readonly sent: Array<Record<string, unknown>> = [];
  readonly close = vi.fn((code?: number, reason?: string) => {
    this.readyState = WebSocket.CLOSED; this.emit('close', code, Buffer.from(reason ?? ''));
  });
  send(text: string): void { this.sent.push(JSON.parse(text) as Record<string, unknown>); }
  message(value: unknown): void { this.emit('message', Buffer.from(JSON.stringify(value))); }
}

function projection() {
  return { simulationTick: 0, viewerCountryId: 7, startCamera: { x: 0, z: 0, distance: 1 },
    countries: {}, provinceOwners: {}, provinceBuildings: {}, provinceActions: {}, productionQueues: {},
    constructionQueues: {}, rallyPoints: {}, armies: {}, ownCountry: null, relations: {} } as never;
}

function setup(deploymentEnabled = true, diagnosticsEnabled = true) {
  const server = createServer();
  let speed: number = NORMAL_GAME_SPEED;
  const setSpeed = vi.fn((multiplier: number, track?: string) => { if (!track) speed = multiplier; });
  const beforeDebugChange = vi.fn(() => speed);
  const publishNow = vi.fn(() => speed);
  const saveGameInBackground = vi.fn();
  const clientLog = vi.fn();
  const runtime = { seat: () => 7, projection, catalogs: { units: [], buildings: [] }, command: vi.fn(),
    setWeatherMode: vi.fn(), cheatBuild: vi.fn(() => ({ ok: true, message: 'built' })),
    cheatSpawnUnit: vi.fn(() => ({ ok: true, message: 'spawned' })),
    cheatGiveResource: vi.fn(() => ({ ok: true, message: 'granted' })) };
  const tickets = campaignTickets(GAME_ID, secret);
  const gateway = new GameplayGateway({ server, runtime: runtime as never,
    clientOrigin: 'http://client', tickets,
    ticketAuthority: { replay: { consume: () => true }, isSessionActive: () => true },
    world: { version: '1', hash: 'a'.repeat(64), assetBaseUrl: 'http://world', artifactHashes: {} },
    clock: { snapshot: () => ({ gameStartedAtEpochMs: 0, gameEpochMs: 0, serverEpochMs: 0, speed: 1, generation: 0, utcOffsetMinutes: 0 }),
      setEpoch: vi.fn(), linkTimezone: vi.fn() } as never,
    revision: () => 0, publishNow, beforeDebugChange, saveGameInBackground,
    debugControlsEnabled: deploymentEnabled, debugPassword,
    devSimSpeed: { get: () => speed, set: setSpeed, enabled: deploymentEnabled },
    devDiagnostics: { get: () => ({ requestedSpeed: 1, effectiveSpeed: 1, pendingSimulationSeconds: 0,
      lastPumpSteps: 1, lastPumpMilliseconds: 0, overloaded: false }) }, log: vi.fn(),
    clientLog: diagnosticsEnabled ? clientLog : undefined });
  openGateways.push({ gateway, server });
  const connect = async (nonce: string, debugEntitled = false) => {
    const socket = new FakeSocket();
    (gateway as unknown as { handleConnection(socket: WebSocket): void }).handleConnection(socket as unknown as WebSocket);
    socket.message({ type: 'authenticate', protocolVersion: PROTOCOL_VERSION,
      ticket: tickets.issue({ accountId: `account-${nonce}`, sessionId: `session-${nonce}`, accountVersion: 1 },
        { countryId: 7, debugEntitled }) });
    await vi.waitFor(() => expect(socket.sent.some((message) => message.type === 'hello')).toBe(true));
    return socket;
  };
  return { gateway, runtime, setSpeed, clientLog, connect, beforeDebugChange, publishNow, saveGameInBackground };
}

afterEach(() => { for (const { gateway, server } of openGateways.splice(0)) { gateway.closeAll(); server.close(); } });

describe('account + password gated debug authorization', () => {
  it('advertises browser diagnostic uploads only when a sink is configured', async () => {
    const enabled = await setup(false, true).connect('diagnostics-enabled');
    const disabled = await setup(false, false).connect('diagnostics-disabled');
    expect(enabled.sent.find((message) => message.type === 'hello')?.capabilities).toContain('client-diagnostics');
    expect(disabled.sent.find((message) => message.type === 'hello')?.capabilities).not.toContain('client-diagnostics');
    enabled.close(); disabled.close();
  });

  it('preserves both reserved identities case-insensitively', () => {
    expect(isDebugEntitledUsername('admin')).toBe(true);
    expect(isDebugEntitledUsername('AdMiN')).toBe(true);
    expect(isDebugEntitledUsername(' PABLO ')).toBe(true);
    expect(isDebugEntitledUsername('ordinary')).toBe(false);
  });

  it('disables debug when the deployment gate is off even for an entitled account', async () => {
    const socket = await setup(false).connect('disabled', true);
    expect(socket.sent.find((message) => message.type === 'hello')).toMatchObject({
      debugEnabled: false, debugUnlockAvailable: false,
    });
    socket.close();
  });

  it('does not expose an unlock path to an ordinary authenticated account', async () => {
    const socket = await setup(true).connect('ordinary', false);
    expect(socket.sent.find((message) => message.type === 'hello')).toMatchObject({
      debugEnabled: false, debugUnlockAvailable: false,
    });
    socket.message({ type: 'devUnlockDebug', password: debugPassword });
    expect(socket.sent.at(-1)).toMatchObject({ type: 'error', code: 'unauthorized_debug' });
    socket.close();
  });

  it('lets the admin switch the shared campaign between 1x and the default without changing real-time systems', async () => {
    const { connect, setSpeed, beforeDebugChange, publishNow, saveGameInBackground, runtime } = setup(true);
    const socket = await connect('admin', true);
    const player = await connect('player');
    expect(socket.sent.find((message) => message.type === 'hello')).toMatchObject({ debugEnabled: true });
    for (const multiplier of [1, NORMAL_GAME_SPEED]) {
      socket.sent.length = 0;
      player.sent.length = 0;
      socket.message({ type: 'devSetSimSpeed', multiplier });
      expect(setSpeed).toHaveBeenLastCalledWith(multiplier);
      expect(publishNow).toHaveLastReturnedWith(multiplier);
      expect(socket.sent).toContainEqual({ type: 'devSimSpeed', multiplier, devControlsEnabled: true });
      expect(player.sent).toContainEqual({ type: 'devSimSpeed', multiplier, devControlsEnabled: false });
      expect(socket.sent.some(message => message.type === 'clockSync')).toBe(false);
    }
    expect(beforeDebugChange).toHaveNthReturnedWith(1, NORMAL_GAME_SPEED);
    expect(beforeDebugChange).toHaveNthReturnedWith(2, 1);
    socket.message({ type: 'devSetSimSpeed', multiplier: 10, track: 'research' });
    expect(setSpeed).toHaveBeenLastCalledWith(10, 'research');
    expect(publishNow).toHaveLastReturnedWith(NORMAL_GAME_SPEED);
    player.message({ type: 'devSetSimSpeed', multiplier: 20, track: 'movement' });
    expect(player.sent.at(-1)).toMatchObject({ type: 'error', code: 'unauthorized_debug' });
    expect(setSpeed).toHaveBeenCalledTimes(3);
    expect(saveGameInBackground).not.toHaveBeenCalled();
    expect(runtime.setWeatherMode).not.toHaveBeenCalled();
    socket.close();
    player.close();
  });

  it('rejects debug unlock and operations before authentication', () => {
    const { gateway } = setup(); const socket = new FakeSocket();
    (gateway as unknown as { handleConnection(socket: WebSocket): void }).handleConnection(socket as unknown as WebSocket);
    socket.message({ type: 'devUnlockDebug', password: debugPassword });
    expect(socket.sent.at(-1)).toMatchObject({ type: 'error', code: 'authentication_required' });
    socket.message({ type: 'devSetSimSpeed', multiplier: 4 });
    expect(socket.sent.at(-1)).toMatchObject({ type: 'error', code: 'authentication_required' });
    socket.close();
  });

  it('rejects debug operations when the deployment gate is off', async () => {
    const { connect, setSpeed } = setup(false); const socket = await connect('forged');
    for (const request of [
      { type: 'devSetSimSpeed', multiplier: 4 },
      { type: 'devSetClock', epochMs: 0 },
      { type: 'devSetWeather', mode: 'forced-rain' },
      { type: 'devCheatBuild', provinceId: 1, buildingId: 'industry', level: 5 },
    ]) {
      socket.message(request);
      expect(socket.sent.at(-1), request.type).toMatchObject({ type: 'error', code: 'unauthorized_debug' });
    }
    expect(setSpeed).not.toHaveBeenCalled(); socket.close();
  });

  it('records authenticated browser diagnostics with connection identity', async () => {
    const { connect, clientLog } = setup(false); const socket = await connect('diagnostics');
    socket.message({ type: 'clientDiagnostic', level: 'warn', event: 'connection_declared_stale',
      clientEpochMs: 100, fields: { revision: 12 } });
    expect(clientLog).toHaveBeenCalledWith('warn', 'connection_declared_stale', expect.objectContaining({
      accountId: 'account-diagnostics', countryId: 7, clientEpochMs: 100, revision: 12,
    }));
    socket.close();
  });
});
