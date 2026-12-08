import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { PROTOCOL_VERSION } from '@ironfronts/protocol';
import { GameplayGateway } from '../../apps/game-server/src/gameplay-gateway';
import type { SessionEndReason } from '../../apps/server/eliteauth-session';

class Socket extends EventEmitter {
  readyState: number = WebSocket.OPEN;
  bufferedAmount = 0;
  sent: Array<{ type: string }> = [];
  send(value: string) { this.sent.push(JSON.parse(value)); }
  close = vi.fn((code: number, reason: string) => {
    this.readyState = WebSocket.CLOSED;
    this.emit('close', code, Buffer.from(reason));
  });
}

describe('gameplay session termination', () => {
  it.each([['revoked', 4401], ['unavailable', 1013]] as const)(
    'distinguishes %s from a reconnectable authority outage', async (reason, code) => {
      const server = createServer();
      let end!: (reason: SessionEndReason) => void;
      const stop = vi.fn();
      const projection = { simulationTick: 0, viewerCountryId: 1,
        startCamera: { x: 0, z: 0, distance: 1 }, countries: {}, provinceOwners: {},
        provinceBuildings: {}, provinceActions: {}, productionQueues: {}, constructionQueues: {},
        rallyPoints: {}, armies: {}, ownCountry: null, relations: {} };
      const gateway = new GameplayGateway({
        server, clientOrigin: 'http://client', runtime: {
          seat: () => 1, projection: () => projection, catalogs: { units: [], buildings: [] },
        } as never,
        tickets: { accept: async () => ({ accountId: 'player', data: { countryId: 1, debugEntitled: false } }) } as never,
        watchSession: (_claims, callback) => { end = callback; return stop; },
        ticketAuthority: { replay: { consume: () => true }, isSessionActive: () => true },
        world: { version: '1', hash: 'a'.repeat(64), assetBaseUrl: 'http://world', artifactHashes: {} },
        clock: { snapshot: () => ({ gameStartedAtEpochMs: 0, gameEpochMs: 0, serverEpochMs: 0,
          speed: 1, generation: 0, utcOffsetMinutes: 0 }) } as never,
        revision: () => 0, publishNow: vi.fn(), saveGameInBackground: vi.fn(), beforeDebugChange: vi.fn(),
        debugControlsEnabled: false, debugPassword: 'unused',
        devSimSpeed: { get: () => 1, set: vi.fn(), enabled: false },
        devDiagnostics: { get: () => ({ requestedSpeed: 1, effectiveSpeed: 1, pendingSimulationSeconds: 0,
          lastPumpSteps: 1, lastPumpMilliseconds: 0, overloaded: false }) }, log: vi.fn(),
      });
      try {
        const socket = new Socket();
        (gateway as unknown as { handleConnection(socket: WebSocket): void }).handleConnection(socket as unknown as WebSocket);
        socket.emit('message', Buffer.from(JSON.stringify({ type: 'authenticate', protocolVersion: PROTOCOL_VERSION, ticket: 'ticket' })));
        await vi.waitFor(() => expect(socket.sent.some(message => message.type === 'baseline')).toBe(true));
        expect(gateway.connections.size).toBe(1);
        end(reason);
        expect(socket.close).toHaveBeenCalledWith(code, reason === 'revoked' ? 'Session ended' : 'Session verification unavailable');
        expect(gateway.connections.size).toBe(0);
        expect(stop).toHaveBeenCalledOnce();
      } finally { gateway.closeAll(); server.close(); }
    },
  );
});
