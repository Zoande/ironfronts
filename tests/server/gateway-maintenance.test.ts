import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { PROTOCOL_VERSION } from '@ironfronts/protocol';
import { GameplayGateway } from '../../apps/game-server/src/gameplay-gateway';

class Socket extends EventEmitter {
  readyState: number = WebSocket.OPEN;
  bufferedAmount = 0;
  sent: Array<Record<string, unknown>> = [];
  send(value: string) { this.sent.push(JSON.parse(value)); }
  close = vi.fn((code = 1000, reason = '') => {
    this.readyState = WebSocket.CLOSED; this.emit('close', code, Buffer.from(reason));
  });
  terminate = vi.fn(() => {
    this.readyState = WebSocket.CLOSED; this.emit('close', 1006, Buffer.from(''));
  });
  message(value: unknown) { this.emit('message', Buffer.from(JSON.stringify(value))); }
}
const cleanups: Array<() => void> = [];
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); });

function harness() {
  const server = createServer();
  let speed = 1;
  const sockets: Socket[] = [];
  const projection = { simulationTick: 0, viewerCountryId: 1, startCamera: { x: 0, z: 0, distance: 1 },
    countries: {}, provinceOwners: {}, provinceBuildings: {}, provinceActions: {}, productionQueues: {},
    constructionQueues: {}, rallyPoints: {}, armies: {}, ownCountry: null, relations: {} };
  const command = vi.fn(() => ({ ok: false, reason: 'Fixture order.' }));
  const diagnostics = vi.fn(() => ({ requestedSpeed: 1, effectiveSpeed: 1, pendingSimulationSeconds: 0,
    lastPumpSteps: 1, lastPumpMilliseconds: 0, overloaded: false }));
  const accept = vi.fn(async (ticket: string) => ({ accountId: ticket, data: { countryId: 1, debugEntitled: ticket === 'debug' } }));
  const gateway = new GameplayGateway({
    server, clientOrigin: 'http://client', runtime: { seat: () => 1, projection: () => projection, command,
      catalogs: { units: [], buildings: [] } } as never,
    tickets: { accept } as never, watchSession: () => vi.fn(),
    ticketAuthority: { replay: { consume: () => true }, isSessionActive: () => true },
    world: { version: '1', hash: 'a'.repeat(64), assetBaseUrl: 'http://world', artifactHashes: {} },
    clock: { snapshot: () => ({ gameStartedAtEpochMs: 0, gameEpochMs: 0, serverEpochMs: 0,
      speed: 1, generation: 0, utcOffsetMinutes: 0 }) } as never,
    revision: () => 0, publishNow: vi.fn(), saveGameInBackground: vi.fn(), beforeDebugChange: vi.fn(),
    debugControlsEnabled: true, debugPassword: 'unused',
    devSimSpeed: { get: () => speed, set: value => { speed = value; }, enabled: true },
    devDiagnostics: { get: diagnostics }, log: vi.fn(),
  });
  const open = (ticket = 'player') => {
    const socket = new Socket(); sockets.push(socket);
    (gateway as unknown as { handleConnection(socket: WebSocket): void }).handleConnection(socket as unknown as WebSocket);
    socket.message({ type: 'authenticate', protocolVersion: PROTOCOL_VERSION, ticket });
    return socket;
  };
  cleanups.push(() => { sockets.forEach(socket => socket.close()); gateway.closeAll(); server.close(); });
  return { gateway, server, diagnostics, command, accept, open, setSpeed: (value: number) => { speed = value; } };
}

describe('gateway maintenance traffic', () => {
  it('sends initial speed and subsequent changes, while keeping diagnostics private to debug-enabled connections', async () => {
    const h = harness();
    const player = h.open();
    const debug = h.open('debug');
    await vi.waitFor(() => expect(h.gateway.connections.size).toBe(2));
    expect(player.sent.filter(message => message.type === 'devSimSpeed')).toHaveLength(1);
    expect(player.sent.some(message => message.type === 'devDiagnostics')).toBe(false);
    expect(debug.sent.filter(message => message.type === 'devDiagnostics')).toHaveLength(1);
    h.gateway.broadcastDebugState(); h.gateway.broadcastDebugState();
    expect(player.sent.filter(message => message.type === 'devSimSpeed')).toHaveLength(1);
    expect(debug.sent.filter(message => message.type === 'devSimSpeed')).toHaveLength(1);
    expect(debug.sent.filter(message => message.type === 'devDiagnostics')).toHaveLength(3);
    expect(h.diagnostics).toHaveBeenCalledTimes(3);
    h.setSpeed(5); h.gateway.broadcastDebugState();
    expect(player.sent.filter(message => message.type === 'devSimSpeed')).toHaveLength(2);
    expect(debug.sent.filter(message => message.type === 'devSimSpeed')).toHaveLength(2);
  });
  it('retries a speed change after send backpressure and sends access changes without a speed change', async () => {
    const h = harness(); const socket = h.open();
    await vi.waitFor(() => expect(h.gateway.connections.size).toBe(1));
    socket.bufferedAmount = 9 * 1024 * 1024;
    h.setSpeed(7); h.gateway.broadcastDebugState();
    expect(socket.sent.filter(message => message.type === 'devSimSpeed')).toHaveLength(1);
    socket.bufferedAmount = 0; h.gateway.broadcastDebugState();
    expect(socket.sent.at(-1)).toMatchObject({ type: 'devSimSpeed', multiplier: 7, devControlsEnabled: false });
    const connection = [...h.gateway.connections][0]; connection.debugEnabled = true;
    h.gateway.broadcastDebugState();
    expect(socket.sent.slice(-2)).toMatchObject([
      { type: 'devSimSpeed', multiplier: 7, devControlsEnabled: true }, { type: 'devDiagnostics', devControlsEnabled: true },
    ]);
  });
  it('does not execute messages after shutdown starts even before the peer finishes closing', async () => {
    const h = harness(); const socket = h.open();
    await vi.waitFor(() => expect(h.gateway.connections.size).toBe(1));
    h.gateway.closeAll();
    socket.message({ type: 'command', commandId: 'late-command', command: { type: 'stopArmy', armyId: 'army' } });
    expect(h.command).not.toHaveBeenCalled();
    const late = h.open('late');
    expect(late.close).toHaveBeenCalledWith(1001, 'Server shutting down');
    expect(h.accept).toHaveBeenCalledTimes(1);
  });
  it('does not finish admission if shutdown starts while authority verification is pending', async () => {
    const h = harness();
    let accept!: (claims: { accountId: string; data: { countryId: number; debugEntitled: boolean } }) => void;
    h.accept.mockImplementationOnce(() => new Promise(resolve => { accept = resolve; }));
    const socket = h.open();
    h.gateway.closeAll();
    accept({ accountId: 'player', data: { countryId: 1, debugEntitled: false } });
    await Promise.resolve();
    expect(h.gateway.connections.size).toBe(0);
    expect(socket.sent.some(message => message.type === 'hello')).toBe(false);
  });
  it('starts a normal close before allowing the shutdown owner to terminate unresponsive peers', async () => {
    const h = harness(); const socket = h.open();
    await vi.waitFor(() => expect(h.gateway.connections.size).toBe(1));
    socket.close.mockImplementation(() => { socket.readyState = WebSocket.CLOSING; });
    const clients = (h.gateway as unknown as { sockets: { clients: Set<WebSocket> } }).sockets.clients;
    clients.add(socket as unknown as WebSocket);
    socket.on('close', () => clients.delete(socket as unknown as WebSocket));
    h.gateway.terminateRemaining();
    expect(socket.terminate).not.toHaveBeenCalled();
    h.gateway.closeAll();
    expect(socket.close).toHaveBeenCalledWith(1001, 'Server shutting down');
    expect(socket.terminate).not.toHaveBeenCalled();
    h.gateway.terminateRemaining();
    expect(socket.terminate).toHaveBeenCalledOnce();
    expect(h.gateway.connections.size).toBe(0);
  });
});
