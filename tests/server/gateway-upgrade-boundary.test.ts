import { createServer } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import type { WebSocketServer } from 'ws';
import { GameplayGateway, type GameplayGatewayOptions } from '../../apps/game-server/src/gameplay-gateway';

describe('WebSocket upgrade error boundary', () => {
  it('routes using the request path, preserves the origin gate, and contains transport errors', () => {
    const server = createServer();
    const gateway = new GameplayGateway({ server, clientOrigin: 'https://client.test', log: vi.fn() } as unknown as GameplayGatewayOptions);
    const sockets = (gateway as unknown as { sockets: WebSocketServer }).sockets;
    const upgrade = vi.spyOn(sockets, 'handleUpgrade').mockImplementation(() => undefined);
    const socket = { write: vi.fn(), destroy: vi.fn() };
    const request = { url: '/v2/game', headers: { origin: 'https://client.test', host: 'unusable host' }, socket: { remoteAddress: '127.0.0.1' } };
    try {
      expect(() => server.emit('upgrade', request, socket, Buffer.alloc(0))).not.toThrow();
      expect(upgrade).toHaveBeenCalledTimes(1);
      expect(socket.destroy).not.toHaveBeenCalled();
      server.emit('upgrade', { ...request, headers: { ...request.headers, origin: 'https://other.test' } }, socket, Buffer.alloc(0));
      expect(upgrade).toHaveBeenCalledTimes(1);
      expect(socket.destroy).toHaveBeenCalledTimes(1);
      upgrade.mockImplementation(() => { throw new Error('Socket upgrade failed.'); });
      expect(() => server.emit('upgrade', request, socket, Buffer.alloc(0))).not.toThrow();
      expect(socket.destroy).toHaveBeenCalledTimes(2);
      expect(() => server.emit('upgrade', { ...request, url: 'invalid-target' }, socket, Buffer.alloc(0))).not.toThrow();
      expect(socket.destroy).toHaveBeenCalledTimes(3);
    } finally { gateway.closeAll(); server.close(); }
  });
});
