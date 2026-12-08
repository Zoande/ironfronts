/** Gameplay WebSocket transport: upgrades, authentication, commands, and connections. */

import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  PROTOCOL_VERSION, GAMEPLAY_MAX_PAYLOAD_BYTES, clientMessageSchema,
  type PlayerProjection, type ServerMessage, type WorldDescriptor,
} from '@ironfronts/protocol';
import type { SimulationSpeedTrack } from '@ironfronts/game-core';
import type { GameTicketClaims, watchGameSession, createGameTickets } from '@elitedevs-org/auth/game-ticket';
import { z } from 'zod';
import type { GameRuntime } from './runtime';
import { createAuthenticatedDispatch } from './authenticated-dispatch';
import { config } from './config';
import type { AuthoritativeGameClock } from './game-clock';
import { deliverBaseline } from './baseline-delivery';
import { diagnosticMessage, failureFields, type DiagnosticLevel } from '../../server/diagnostic-log';
import { browserDiagnostic } from './diagnostic-context';
import type { SessionEndReason } from '../../server/eliteauth-session';

const DEBUG_MESSAGE_TYPES = new Set([
  'devSetSimSpeed', 'devSetClock', 'devLinkClockTimezone', 'devSetWeather',
  'devCheatBuild', 'devCheatSpawnUnit', 'devCheatGiveResource',
]);
const ticketData = z.strictObject({ countryId: z.number().int().nonnegative(), debugEntitled: z.boolean() });
const BACKPRESSURE_SOFT_LIMIT_BYTES = 8 * 1024 * 1024;
const BACKPRESSURE_GRACE_MILLISECONDS = 10_000;
/** Bounded work per socket, including unauthenticated JSON and schema parsing. */
const INBOUND_WINDOW_MILLISECONDS = 10_000;
const MAX_INBOUND_MESSAGES_PER_WINDOW = 240;
/** Resynchronizing projects the entire current world for one player. */
const RESYNC_COOLDOWN_MILLISECONDS = 2_000;
/** One user cannot hold an unbounded number of concurrent state streams. */
const MAX_CONNECTIONS_PER_ACCOUNT = 6;

function requestedMessageType(value: unknown): string | null {
  if (!value || typeof value !== 'object' || !('type' in value)) return null;
  return typeof value.type === 'string' ? value.type : null;
}

export interface GameplayConnection {
  readonly socket: WebSocket;
  readonly accountId: string;
  readonly countryId: number;
  readonly debugEntitled: boolean;
  debugEnabled: boolean;
  projection: PlayerProjection;
  revision: number;
  pendingBaseline?: Extract<ServerMessage, { type: 'baseline' }>;
}

export interface GameplayGatewayOptions {
  readonly server: HttpServer;
  readonly runtime: GameRuntime;
  readonly clientOrigin: string;
  readonly tickets: ReturnType<typeof createGameTickets>;
  readonly watchGameSession?: typeof watchGameSession;
  readonly watchSession?: (claims: GameTicketClaims, onEnded: (reason: SessionEndReason) => void) => () => void;
  readonly ticketAuthority: Parameters<ReturnType<typeof createGameTickets>['accept']>[1];
  /** Deployment gate; a signed account entitlement and password are also required. */
  readonly debugControlsEnabled: boolean;
  readonly debugPassword?: string;
  readonly world: WorldDescriptor;
  readonly clock: AuthoritativeGameClock;
  readonly revision: () => number;
  readonly publishNow: () => void;
  readonly beforeDebugChange: () => void;
  readonly saveGameInBackground: () => void;
  readonly devSimSpeed: { get(): number; set(multiplier: number, track?: SimulationSpeedTrack): void; enabled: boolean };
  readonly devDiagnostics: { get(): {
    requestedSpeed: number; effectiveSpeed: number; pendingSimulationSeconds: number;
    lastPumpSteps: number; lastPumpMilliseconds: number; overloaded: boolean;
  } };
  readonly log: (
    level: DiagnosticLevel, event: string, fields?: Record<string, unknown>,
  ) => void;
  readonly clientLog?: (
    level: 'debug' | 'info' | 'warn' | 'error', event: string, fields?: Record<string, unknown>,
  ) => void;
}

export class GameplayGateway {
  readonly connections = new Set<GameplayConnection>();

  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: GAMEPLAY_MAX_PAYLOAD_BYTES });
  private readonly dispatch: ReturnType<typeof createAuthenticatedDispatch>;
  private readonly socketIds = new WeakMap<WebSocket, number>();
  private readonly backpressureStartedAt = new WeakMap<WebSocket, number>();
  private readonly skippedSendLogged = new WeakSet<WebSocket>();
  private readonly lastSpeedState = new WeakMap<GameplayConnection, { multiplier: number; enabled: boolean }>();
  private nextSocketId = 1;
  private closing = false;

  constructor(private readonly options: GameplayGatewayOptions) {
    this.dispatch = createAuthenticatedDispatch(options, {
      send: (connection, message) => this.send(connection, message),
      broadcast: (message) => this.broadcast(message),
      sendDebugState: (connection) => this.sendDebugState(connection),
      broadcastDebugState: () => this.broadcastDebugState(),
    });
    options.server.on('upgrade', (request, socket, head) => {
      if (this.closing) {
        socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nRetry-After: 5\r\n\r\n');
        socket.destroy();
        return;
      }
      try {
        const target = request.url ?? '/';
        if (!target.startsWith('/') || target.startsWith('//')) throw new Error('Invalid upgrade request target.');
        // Routing needs only the target path. An untrusted Host must never be
        // used as the URL parser's base or escape this per-socket boundary.
        const url = new URL(target, 'http://localhost');
        if (url.pathname !== '/v2/game' || request.headers.origin !== options.clientOrigin) {
          options.log('warn', 'websocket_upgrade_rejected', {
            correctPath: url.pathname === '/v2/game', allowedOrigin: request.headers.origin === options.clientOrigin,
          });
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
        this.sockets.handleUpgrade(
          request, socket, head,
          (webSocket) => this.sockets.emit('connection', webSocket, request),
        );
      } catch (error) {
        options.log('warn', 'websocket_upgrade_failed', {
          ...failureFields(error),
        });
        socket.destroy();
      }
    });
    this.sockets.on('connection', socket => this.handleConnection(socket));
  }

  send(connection: GameplayConnection, message: ServerMessage): boolean {
    return this.sendSocket(connection.socket, message);
  }

  broadcast(message: ServerMessage): void {
    for (const connection of this.connections) this.send(connection, message);
  }

  private sendDebugState(connection: GameplayConnection): void {
    const multiplier = this.options.devSimSpeed.get();
    const previous = this.lastSpeedState.get(connection);
    if (!previous || previous.multiplier !== multiplier || previous.enabled !== connection.debugEnabled) {
      if (this.send(connection, {
        type: 'devSimSpeed', multiplier, devControlsEnabled: connection.debugEnabled,
      })) this.lastSpeedState.set(connection, { multiplier, enabled: connection.debugEnabled });
    }
    if (connection.debugEnabled) {
      this.send(connection, {
        type: 'devDiagnostics', ...this.options.devDiagnostics.get(), devControlsEnabled: true,
      });
    }
  }

  broadcastDebugState(): void {
    for (const connection of this.connections) this.sendDebugState(connection);
  }

  closeAll(code = 1001, reason = 'Server shutting down'): void {
    if (this.closing) return;
    this.closing = true;
    for (const socket of this.sockets.clients) socket.close(code, reason);
    this.sockets.close();
  }

  /** Finish a previously requested shutdown after durable work has completed.
   * An unresponsive peer must not hold the HTTP server open indefinitely. */
  terminateRemaining(): void {
    if (!this.closing) return;
    for (const socket of this.sockets.clients) socket.terminate();
  }

  private sendSocket(socket: WebSocket, message: ServerMessage): boolean {
    if (socket.readyState !== WebSocket.OPEN) {
      if (!this.skippedSendLogged.has(socket)) {
        this.skippedSendLogged.add(socket);
        this.options.log('warn', 'websocket_send_skipped', {
          socketId: this.socketIds.get(socket) ?? null,
          messageType: message.type, readyState: socket.readyState, bufferedAmount: socket.bufferedAmount,
        });
      }
      return false;
    }
    const now = performance.now();
    if (socket.bufferedAmount > BACKPRESSURE_SOFT_LIMIT_BYTES) {
      const startedAt = this.backpressureStartedAt.get(socket);
      if (startedAt === undefined) {
        this.backpressureStartedAt.set(socket, now);
        this.options.log('warn', 'websocket_backpressure_started', {
          socketId: this.socketIds.get(socket) ?? null,
          messageType: message.type, bufferedAmount: socket.bufferedAmount,
          softLimitBytes: BACKPRESSURE_SOFT_LIMIT_BYTES,
        });
      } else if (now - startedAt >= BACKPRESSURE_GRACE_MILLISECONDS) {
        this.options.log('warn', 'websocket_backpressure_close', {
          socketId: this.socketIds.get(socket) ?? null,
          messageType: message.type, bufferedAmount: socket.bufferedAmount,
          durationMilliseconds: now - startedAt,
        });
        socket.close(1013, 'Resynchronize slow connection');
      }
      // Do not add more data while the transport drains. ProjectionPublisher
      // retains the connection's old projection and will send one catch-up
      // delta after recovery.
      return false;
    }
    const backpressureAt = this.backpressureStartedAt.get(socket);
    if (backpressureAt !== undefined) {
      this.backpressureStartedAt.delete(socket);
      this.options.log('info', 'websocket_backpressure_recovered', {
        socketId: this.socketIds.get(socket) ?? null,
        durationMilliseconds: now - backpressureAt,
      });
    }
    const payload = JSON.stringify(message);
    const bufferedBefore = socket.bufferedAmount;
    socket.send(payload, (error) => {
      if (error) this.options.log('warn', 'websocket_send_error', {
        socketId: this.socketIds.get(socket) ?? null,
        messageType: message.type, ...failureFields(error), bufferedAmount: socket.bufferedAmount,
      });
    });
    if (message.type === 'hello' || message.type === 'baseline') {
      this.options.log('info', 'websocket_handshake_sent', {
        socketId: this.socketIds.get(socket) ?? null, messageType: message.type,
        payloadBytes: Buffer.byteLength(payload), bufferedBefore, bufferedAfter: socket.bufferedAmount,
      });
    }
    if (this.options.clientLog && message.type !== 'hello' && message.type !== 'baseline'
      && message.type !== 'clockSync' && message.type !== 'devDiagnostics' && message.type !== 'pong') {
      this.options.log('debug', 'websocket_sent', {
        socketId: this.socketIds.get(socket), messageType: message.type,
        payloadBytes: Buffer.byteLength(payload), bufferedAmount: socket.bufferedAmount,
        ...(message.type === 'delta' ? { fromRevision: message.fromRevision, revision: message.revision, eventCount: message.events.length } : {}),
      });
    }
    return true;
  }

  private handleConnection(socket: WebSocket): void {
    if (this.closing) { socket.close(1001, 'Server shutting down'); return; }
    const socketId = this.nextSocketId++;
    this.socketIds.set(socket, socketId);
    const openedAt = performance.now();
    let receivedMessages = 0;
    let receivedBytes = 0;
    let pingCount = 0;
    let inboundWindowStarted = Date.now();
    let inboundWindowCount = 0;
    let lastResyncAt = -Infinity;
    let closedForAbuse = false;
    let diagnosticWindowStarted = Date.now();
    let diagnosticCount = 0;
    let connection: GameplayConnection | null = null;
    let authenticating = false;
    let stopWatching: (() => void) | undefined;
    this.options.log('info', 'socket_opened', { socketId });
    const authenticationTimeout = setTimeout(() => {
      if (!connection) {
        this.sendSocket(socket, {
          type: 'error', code: 'authentication_required',
          message: 'Authenticate before using the game connection.',
        });
        socket.close(4401, 'Authentication required');
      }
    }, 9_000);

    socket.on('message', async (data) => {
      if (this.closing || closedForAbuse || socket.readyState !== WebSocket.OPEN) return;
      receivedMessages++;
      const now = Date.now();
      if (now - inboundWindowStarted >= INBOUND_WINDOW_MILLISECONDS) {
        inboundWindowStarted = now;
        inboundWindowCount = 0;
      }
      if (++inboundWindowCount > MAX_INBOUND_MESSAGES_PER_WINDOW) {
        closedForAbuse = true;
        this.options.log('warn', 'inbound_message_rate_exceeded', {
          socketId, accountId: connection?.accountId ?? null,
          count: inboundWindowCount, windowMilliseconds: INBOUND_WINDOW_MILLISECONDS,
        });
        socket.close(1008, 'Message rate limit exceeded');
        return;
      }
      receivedBytes += Array.isArray(data)
        ? data.reduce((total, chunk) => total + chunk.byteLength, 0)
        : data.byteLength;
      if (authenticating) return;
      try {
        const raw: unknown = JSON.parse(data.toString());
        const requestedType = requestedMessageType(raw);
        if (!connection && requestedType && (requestedType === 'devUnlockDebug' || DEBUG_MESSAGE_TYPES.has(requestedType))) {
          this.sendSocket(socket, {
            type: 'error', code: 'authentication_required',
            message: 'Authenticate before using the game connection.',
          });
          return;
        }
        if (connection && requestedType && DEBUG_MESSAGE_TYPES.has(requestedType)
          && !connection.debugEnabled) {
          this.sendSocket(socket, {
            type: 'error', code: 'unauthorized_debug',
            message: 'Debug controls are disabled on this deployment.',
          });
          return;
        }
        const message = clientMessageSchema.parse(raw);
        if (this.options.clientLog && message.type !== 'ping' && message.type !== 'clientDiagnostic') {
          this.options.log('debug', 'websocket_received', {
            socketId, messageType: message.type, authenticated: connection !== null,
            ...(message.type === 'authenticate' ? { protocolVersion: message.protocolVersion } : {}),
          });
        }
        if (message.type === 'authenticate') {
          if (connection) throw new Error('Connection is already authenticated.');
          authenticating = true;
          const claims = await this.options.tickets.accept(message.ticket, this.options.ticketAuthority);
          if (this.closing || socket.readyState !== WebSocket.OPEN) return;
          const data = ticketData.parse(claims.data);
          if (this.options.runtime.seat(claims.accountId) !== data.countryId) {
            throw new Error('Ticket does not match the authoritative seat.');
          }
          clearTimeout(authenticationTimeout);
          let sameAccountConnections = 0;
          for (const active of this.connections) {
            if (active.accountId === claims.accountId) sameAccountConnections++;
          }
          if (sameAccountConnections >= MAX_CONNECTIONS_PER_ACCOUNT) {
            this.options.log('warn', 'account_connection_limit', {
              socketId, accountId: claims.accountId, connections: sameAccountConnections,
            });
            this.sendSocket(socket, {
              type: 'error', code: 'connection_limit',
              message: 'Too many sessions are connected to this account.',
            });
            socket.close(1008, 'Account connection limit reached');
            return;
          }
          const debugEntitled = this.options.debugControlsEnabled && data.debugEntitled;
          const debugEnabled = debugEntitled;
          const revision = this.options.revision();
          const projection = this.options.runtime.projection(
            data.countryId, this.options.devSimSpeed.get(),
          );
          connection = {
            socket, accountId: claims.accountId, countryId: data.countryId,
            debugEntitled, debugEnabled, projection, revision,
          };
          this.connections.add(connection);
          const active = connection;
          const watch = this.options.watchSession ? undefined
            : this.options.watchGameSession ?? (await import('@elitedevs-org/auth/game-ticket')).watchGameSession;
          if (this.closing || socket.readyState !== WebSocket.OPEN) {
            this.connections.delete(active);
            return;
          }
          const endSession = (reason: SessionEndReason): void => {
            this.connections.delete(active);
            this.options.log('warn', 'gameplay_session_closed', { socketId, reason });
            socket.close(reason === 'revoked' ? 4401 : 1013,
              reason === 'revoked' ? 'Session ended' : 'Session verification unavailable');
          };
          if (this.options.watchSession) stopWatching = this.options.watchSession(claims, endSession);
          else if (watch) stopWatching = watch(claims, this.options.ticketAuthority.isSessionActive, () => endSession('revoked'));
          this.sendSocket(socket, {
            type: 'hello', gameId: config.gameId, gameVersion: config.gameVersion,
            protocolVersion: PROTOCOL_VERSION,
            capabilities: [
              'filtered-baseline', 'change-only-deltas', 'resync', 'authoritative-order-queues',
              'pending-commands', 'authoritative-timeline',
              'staged-army-delays',
              ...(this.options.clientLog ? ['client-diagnostics'] : []),
            ],
            world: this.options.world,
            countryId: data.countryId,
            debugEnabled,
            debugUnlockAvailable: debugEntitled,
          });
          deliverBaseline(connection, {
            type: 'baseline', revision, state: projection,
            catalogs: this.options.runtime.catalogs, clock: this.options.clock.snapshot(),
          }, (active, message) => this.send(active, message));
          this.sendDebugState(connection);
          this.options.log('info', 'client_connected', {
            socketId, accountId: claims.accountId, countryId: data.countryId,
            revision, baselineArmies: Object.keys(projection.armies).length,
            authenticationMilliseconds: performance.now() - openedAt,
          });
          return;
        }
        if (!connection) {
          this.sendSocket(socket, {
            type: 'error', code: 'authentication_required',
            message: 'Authenticate before using the game connection.',
          });
          return;
        }
        if (message.type === 'ping') {
          pingCount++;
          this.sendSocket(socket, { type: 'pong', sentAt: message.sentAt, serverEpochMs: Date.now() }); return;
        }
        if (message.type === 'resync') {
          if (now - lastResyncAt < RESYNC_COOLDOWN_MILLISECONDS) {
            this.sendSocket(socket, {
              type: 'error', code: 'resync_rate_limited',
              message: 'Please wait before requesting another full resynchronization.',
            });
            return;
          }
          lastResyncAt = now;
        }
        if (message.type === 'clientDiagnostic') {
          const now = Date.now();
          if (now - diagnosticWindowStarted >= 60_000) {
            diagnosticWindowStarted = now;
            diagnosticCount = 0;
          }
          const context = browserDiagnostic(message.event, message.fields);
          if (context && ++diagnosticCount <= 120) {
            this.options.clientLog?.(message.level, message.event, {
              ...context,
              socketId, accountId: connection.accountId, countryId: connection.countryId,
              clientEpochMs: message.clientEpochMs,
              serverReceivedEpochMs: now,
            });
          }
          return;
        }
        this.dispatch(connection, socketId, message);
      } catch (error) {
        this.options.log('warn', 'invalid_client_message', {
          socketId,
          accountId: connection?.accountId ?? null,
          countryId: connection?.countryId ?? null,
          ...failureFields(error),
          receivedMessages,
        });
        this.sendSocket(socket, {
          type: 'error', code: 'invalid_message',
          message: error instanceof Error ? error.message : 'Invalid message.',
        });
      } finally {
        authenticating = false;
      }
    });
    socket.on('error', (error) => this.options.log('warn', 'socket_error', {
      socketId, accountId: connection?.accountId ?? null, countryId: connection?.countryId ?? null,
      ...failureFields(error), bufferedAmount: socket.bufferedAmount,
    }));
    socket.on('close', (code, reason) => {
      stopWatching?.();
      clearTimeout(authenticationTimeout);
      if (connection) {
        this.dispatch.disconnect(connection);
        this.connections.delete(connection);
        this.options.log('info', 'client_disconnected', {
          accountId: connection.accountId,
          countryId: connection.countryId,
          socketId,
          code,
          reason: diagnosticMessage(reason.toString()),
          bufferedAmount: socket.bufferedAmount,
          connectedMilliseconds: performance.now() - openedAt,
          receivedMessages,
          receivedBytes,
          pingCount,
        });
      } else {
        this.options.log('warn', 'unauthenticated_socket_closed', {
          socketId, code, reason: diagnosticMessage(reason.toString()), bufferedAmount: socket.bufferedAmount,
          connectedMilliseconds: performance.now() - openedAt, receivedMessages, receivedBytes,
        });
      }
    });
  }
}
