import {
  PROTOCOL_VERSION, GAMEPLAY_MAX_PAYLOAD_BYTES, serverMessageSchema, type ClientMessage, type CommandPayload, type FilteredEvent,
  type PlayerProjection, type PresentationCatalogs, type ServerMessage, type WorldDescriptor,
  type ArmyCommandOutcome, type DelayBatchAcknowledgement,
} from '@ironfronts/protocol';
import { NORMAL_GAME_SPEED } from '../game/pacing';
import { SIMULATION_SPEED_TRACKS } from '../game/session/simulation-speeds';
import { connectGame } from './auth-api';
import { AuthApiError } from './api-error';
import { refreshClientOnce } from './refresh-client';
import { applyDelta } from './replica-store';
import { InterpolatedGameClock, type GameClockReading } from './game-clock';
import { CommandQueue } from './command-queue';

type ResultCallback = (
  ok: boolean, reason?: string, wars?: readonly number[], appliedRevision?: number, armyId?: string,
  armyResults?: readonly ArmyCommandOutcome[],
  delayBatch?: DelayBatchAcknowledgement,
) => void;
interface PendingCommand { timer: number; settle: ResultCallback; startedAt: number; commandType: string }
type DiagnosticFields = Record<string, string | number | boolean | null>;
export type ConnectionStatus = 'connecting' | 'ready' | 'resyncing' | 'disconnected' | 'closed' | 'incompatible';
// Five seconds was shorter than legitimate full-campaign simulation stalls
// and caused the client to close a healthy socket before queued pongs could be
// processed. Native socket close events still detect ordinary outages at once.
const CONNECTION_STALE_MS = 15_000;
const COMMAND_ACK_TIMEOUT_MS = 15_000;

export class GameConnection extends EventTarget {
  state!: PlayerProjection;
  catalogs!: PresentationCatalogs;
  world!: WorldDescriptor;
  revision = 0;
  baselineGeneration = 0;
  status: ConnectionStatus = 'connecting';
  /** A terminal failure needs the player to return to command/rejoin, not another automatic retry. */
  failureReason?: string;
  /** Granted by the authenticated server handshake for this connection. */
  debugEnabled = false;
  authoritativeOrderQueues = false;
  stagedArmyDelays = false;
  debugUnlockAvailable = false;
  devSimSpeed: number = NORMAL_GAME_SPEED;
  devSimSpeedEnabled = false;
  devDiagnostics = {
    requestedSpeed: this.devSimSpeed, effectiveSpeed: this.devSimSpeed, pendingSimulationSeconds: 0,
    lastPumpSteps: 0, lastPumpMilliseconds: 0, overloaded: false,
  };
  lastDevCheatResult?: { action: 'build' | 'spawn' | 'resource'; ok: boolean; message: string };
  private readonly gameClock = new InterpolatedGameClock();
  private socket: WebSocket | null = null;
  private closed = false;
  private attempt = 0;
  private retryTimer?: number;
  private reconnectFailures = 0;
  private descriptorAbort?: AbortController;
  private resyncTimer?: number;
  private heartbeat?: number;
  private cancelConnect?: () => void;
  private lastMessageMs = 0;
  private serverEpochMs = 0;
  private serverSampleAt = 0;
  private lastServerNow = 0;
  private readonly pending = new Map<string, PendingCommand>();
  private readonly commandQueue = new CommandQueue(() =>
    !this.closed && this.status === 'ready' && this.socket?.readyState === WebSocket.OPEN);
  private readonly seenEvents = new Set<string>();
  private connectedAtMs = 0;
  private receivedMessages = 0;
  private receivedDeltas = 0;
  private lastHeartbeatAt = 0;
  private lastHealthLogAt = 0;
  private readonly diagnosticSessionId = crypto.randomUUID();
  private diagnosticSequence = 0;
  private readonly diagnosticBacklog: Array<{
    level: 'debug' | 'info' | 'warn' | 'error'; event: string;
    clientEpochMs: number; fields: DiagnosticFields;
  }> = [];
  private diagnosticUploadEnabled = false;
  private diagnosticTimer?: number;
  private readonly diagnosticSentAt: number[] = [];
  private gameId = 'world-at-war-2';

  static async open(onStage?: (stage: string) => void, gameId = 'world-at-war-2'): Promise<GameConnection> {
    const connection = new GameConnection();
    connection.gameId = gameId;
    try { await connection.connect(onStage); return connection; }
    catch (error) { connection.close(); throw error; }
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.status === status) return;
    this.status = status;
    if (status !== 'ready') this.gameClock.freeze();
    this.dispatchEvent(new Event('connection-status'));
  }

  get fresh(): boolean {
    return this.status === 'ready' && this.socket?.readyState === WebSocket.OPEN
      && performance.now() - this.lastMessageMs < CONNECTION_STALE_MS;
  }
  serverNow(): number {
    this.lastServerNow = Math.max(this.lastServerNow,
      this.serverEpochMs + Math.max(0, performance.now() - this.serverSampleAt));
    return this.lastServerNow;
  }

  private async connect(onStage?: (stage: string) => void): Promise<void> {
    if (this.closed) return;
    const attempt = ++this.attempt;
    this.diagnosticUploadEnabled = false;
    this.authoritativeOrderQueues = false;
    this.stagedArmyDelays = false;
    if (this.debugEnabled || this.debugUnlockAvailable) {
      this.debugEnabled = false;
      this.debugUnlockAvailable = false;
      this.dispatchEvent(new Event('debug-access'));
    }
    this.setStatus('connecting');
    this.trace('info', 'connection_attempt_started', { attempt });
    onStage?.('Contacting command server');
    const descriptorStarted = performance.now();
    let descriptor: Awaited<ReturnType<typeof connectGame>>;
    const descriptorAbort = new AbortController();
    this.descriptorAbort = descriptorAbort;
    const descriptorTimeout = window.setTimeout(() => descriptorAbort.abort(), 10_000);
    try {
      descriptor = await connectGame(this.gameId, descriptorAbort.signal);
    } catch (error) {
      this.trace('error', 'connection_descriptor_failed', {
        attempt, milliseconds: performance.now() - descriptorStarted,
        status: error instanceof AuthApiError ? error.status : null,
        message: error instanceof Error ? error.message : String(error),
      });
      throw error;
    } finally {
      window.clearTimeout(descriptorTimeout);
      if (this.descriptorAbort === descriptorAbort) this.descriptorAbort = undefined;
    }
    this.trace('info', 'connection_descriptor_received', {
      attempt, milliseconds: performance.now() - descriptorStarted,
      websocketUrl: new URL(descriptor.websocketUrl).origin,
    });
    if (this.closed || attempt !== this.attempt) return;
    if (descriptor.protocolVersion !== PROTOCOL_VERSION) {
      const message = refreshClientOnce() ? 'Updating the game client…'
        : 'The game client and server are on different versions. Try again shortly.';
      this.stopReconnecting(message, 'incompatible');
      throw new Error(message);
    }
    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(descriptor.websocketUrl);
      this.socket = socket;
      let ready = false;
      let settled = false;
      let hello = false;
      const current = (): boolean => !this.closed && attempt === this.attempt;
      const settleError = (error: Error, code = 1000, reason = 'Connection failed'): void => {
        if (!settled) { settled = true; window.clearTimeout(timeout); reject(error); }
        if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) {
          try { socket.close(code, reason); } catch { /* Connecting socket may already be closed. */ }
        }
      };
      const timeout = window.setTimeout(() => settleError(new Error('Game connection timed out.'), 4000, 'Connection timeout'), 10_000);
      this.cancelConnect = () => settleError(new Error('Connection cancelled.'));
      socket.addEventListener('open', () => {
        if (!current()) { socket.close(); return; }
        this.connectedAtMs = performance.now();
        this.receivedMessages = 0;
        this.receivedDeltas = 0;
        this.trace('info', 'websocket_opened', { attempt });
        onStage?.('Authenticating operation');
        socket.send(JSON.stringify({ type: 'authenticate', protocolVersion: PROTOCOL_VERSION, ticket: descriptor.ticket }));
      });
      socket.addEventListener('message', (event) => {
        if (!current()) return;
        this.receivedMessages++;
        const rawBytes = typeof event.data === 'string' ? event.data.length : 0;
        let message: ServerMessage;
        try { message = serverMessageSchema.parse(JSON.parse(String(event.data))); }
        catch (error) {
          this.dispatchEvent(new CustomEvent('connection-error', {
            detail: 'The server sent an invalid protocol message.',
          }));
          this.trace('error', 'invalid_server_message', {
            attempt, bytes: rawBytes, message: error instanceof Error ? error.message : String(error),
          });
          settleError(new Error('Invalid response from game server.'), 1002, 'Invalid server message');
          return;
        }
        this.lastMessageMs = performance.now();
        if (message.type === 'hello') {
          hello = true;
          this.authoritativeOrderQueues = message.capabilities.includes('authoritative-order-queues');
          this.stagedArmyDelays = message.capabilities.includes('staged-army-delays');
          this.diagnosticUploadEnabled = message.capabilities.includes('client-diagnostics');
          if (!this.diagnosticUploadEnabled) this.diagnosticBacklog.length = 0;
          this.debugEnabled = message.debugEnabled;
          this.debugUnlockAvailable = message.debugUnlockAvailable ?? message.debugEnabled;
          this.dispatchEvent(new Event('debug-access'));
          if (this.world && this.world.hash !== message.world.hash) {
            this.stopReconnecting('The world changed. Return to command and rejoin.', 'incompatible');
            settleError(new Error('World changed.'), 1008, 'World changed'); return;
          }
          this.world = message.world;
          this.trace('info', 'server_hello_received', {
            attempt, gameVersion: message.gameVersion, protocolVersion: message.protocolVersion,
            countryId: message.countryId, bytes: rawBytes,
          });
          onStage?.('Receiving battlefield state');
        } else if (message.type === 'baseline') {
          if (!hello) { settleError(new Error('Baseline arrived before handshake.'), 1002); return; }
          this.state = message.state; this.catalogs = message.catalogs; this.revision = message.revision;
          this.devSimSpeed = this.state.timeline?.speed ?? NORMAL_GAME_SPEED;
          this.baselineGeneration++;
          window.clearTimeout(this.resyncTimer);
          this.serverEpochMs = message.clock.serverEpochMs; this.serverSampleAt = performance.now();
          this.lastServerNow = this.serverEpochMs;
          this.gameClock.synchronize(message.clock);
          this.setStatus('ready');
          this.reconnectFailures = 0;
          this.failureReason = undefined;
          this.commandQueue.resume();
          this.flushDiagnosticBacklog();
          this.trace('info', 'baseline_applied', {
            attempt, revision: message.revision, armies: Object.keys(message.state.armies).length,
            bytes: rawBytes, connectionMilliseconds: performance.now() - this.connectedAtMs,
          });
          this.dispatchEvent(new CustomEvent('state', { detail: { baseline: true } }));
          this.dispatchEvent(new Event('dev-sim-speed'));
          if (!ready) {
            ready = true; settled = true; window.clearTimeout(timeout); this.cancelConnect = undefined;
            this.startHeartbeat(); resolve();
          }
        } else if (message.type === 'delta') {
          if (!ready) { settleError(new Error('Delta arrived before baseline.'), 1002); return; }
          if (this.status === 'resyncing') return;
          if (message.fromRevision !== this.revision || message.revision <= this.revision) {
            this.trace('warn', 'revision_mismatch', {
              localRevision: this.revision, fromRevision: message.fromRevision,
              receivedRevision: message.revision, bytes: rawBytes,
            });
            this.resync(); return;
          }
          const previousTimeline = this.state.timeline;
          this.state = applyDelta(this.state, message.delta); this.revision = message.revision;
          this.receivedDeltas++;
          this.dispatchEvent(new CustomEvent('state', { detail: { baseline: false } }));
          const timeline = this.state.timeline;
          if (previousTimeline?.speed !== timeline?.speed || SIMULATION_SPEED_TRACKS.some(track =>
            previousTimeline?.speeds?.[track] !== timeline?.speeds?.[track])) {
            this.devSimSpeed = timeline?.speed ?? this.devSimSpeed;
            this.dispatchEvent(new Event('dev-sim-speed'));
          }
          for (const entry of message.events) this.emitEvent(entry);
        } else if (message.type === 'commandAck') {
          const pending = this.pending.get(message.commandId);
          if (pending) {
            window.clearTimeout(pending.timer); this.pending.delete(message.commandId);
            this.trace(message.ok ? 'info' : 'warn', 'command_acknowledged', {
              commandId: message.commandId, commandType: pending.commandType, ok: message.ok,
              milliseconds: performance.now() - pending.startedAt,
              appliedRevision: message.appliedRevision ?? null, reason: message.reason ?? null,
            });
            pending.settle(message.ok, message.reason, message.requiredWarCountryIds, message.appliedRevision, message.armyId, message.armyResults, message.delayBatch);
          }
        } else if (message.type === 'event') this.emitEvent(message.event);
        else if (message.type === 'clockSync') {
          if (this.status === 'ready') this.gameClock.synchronize(message.clock);
          this.dispatchEvent(new Event('clock-sync'));
        } else if (message.type === 'pong') {
          const now = performance.now();
          this.serverEpochMs = message.serverEpochMs + Math.max(0, now - message.sentAt) / 2;
          this.serverSampleAt = now;
        } else if (message.type === 'devDebugAccess') {
          this.debugEnabled = message.enabled;
          this.dispatchEvent(new Event('debug-access'));
          this.dispatchEvent(new CustomEvent('debug-unlock-result', { detail: message }));
        } else if (message.type === 'devSimSpeed') {
          this.devSimSpeed = message.multiplier;
          this.devSimSpeedEnabled = message.devControlsEnabled;
          this.dispatchEvent(new Event('dev-sim-speed'));
        } else if (message.type === 'devDiagnostics') {
          this.devDiagnostics = message;
          this.dispatchEvent(new Event('dev-diagnostics'));
        } else if (message.type === 'devCheatResult') {
          this.lastDevCheatResult = message;
          this.dispatchEvent(new CustomEvent('dev-cheat-result', { detail: message }));
        } else if (message.type === 'error') {
          this.trace('warn', 'server_error_received', { code: message.code, message: message.message });
          if (!ready) settleError(new Error(message.message), 1008, 'Server rejected connection');
          else this.dispatchEvent(new CustomEvent('connection-error', { detail: message.message }));
        }
      });
      socket.addEventListener('error', () => {
        this.trace('error', 'websocket_error', { attempt, readyState: socket.readyState });
        if (!ready) settleError(new Error('Unable to connect to game server.'));
      });
      socket.addEventListener('close', (event) => {
        this.trace(event.code === 1000 ? 'info' : 'warn', 'websocket_closed', {
          attempt, code: event.code, reason: event.reason || null, wasClean: event.wasClean,
          readyState: socket.readyState, receivedMessages: this.receivedMessages,
          receivedDeltas: this.receivedDeltas,
          connectedMilliseconds: this.connectedAtMs ? performance.now() - this.connectedAtMs : 0,
          lastMessageAgeMilliseconds: this.lastMessageMs ? performance.now() - this.lastMessageMs : -1,
          pendingCommands: this.pending.size,
        });
        window.clearTimeout(timeout); window.clearTimeout(this.resyncTimer);
        if (attempt !== this.attempt) return;
        window.clearInterval(this.heartbeat); this.heartbeat = undefined;
        window.clearTimeout(this.diagnosticTimer); this.diagnosticTimer = undefined;
        this.commandQueue.clear('Connection lost; queued order was not sent.');
        this.failPending('Connection lost; command outcome may be unknown.');
        if (!ready) { settleError(new Error('Game connection closed before the battlefield state arrived.')); return; }
        if (!this.closed) {
          if (event.code === 4401) {
            this.stopReconnecting('Your session has ended. Return to command and sign in again.');
          } else if (event.code === 1008 || event.code === 1002) {
            this.stopReconnecting(event.reason || 'The server rejected this connection. Return to command and rejoin.');
          } else {
            this.setStatus('disconnected'); this.scheduleReconnect();
          }
        }
      });
    });
  }

  private startHeartbeat(): void {
    window.clearInterval(this.heartbeat);
    this.send({ type: 'ping', sentAt: performance.now() });
    this.lastHeartbeatAt = performance.now();
    this.lastHealthLogAt = this.lastHeartbeatAt;
    this.heartbeat = window.setInterval(() => {
      const now = performance.now();
      const heartbeatDelay = Math.max(0, now - this.lastHeartbeatAt - 1_000);
      this.lastHeartbeatAt = now;
      const messageAge = now - this.lastMessageMs;
      if (now - this.lastHealthLogAt >= 5_000) {
        this.lastHealthLogAt = now;
        this.trace(heartbeatDelay >= 1_000 || messageAge >= 5_000 ? 'warn' : 'debug', 'browser_health', {
          status: this.status, readyState: this.socket?.readyState ?? -1,
          revision: this.revision, pendingCommands: this.pending.size,
          receivedMessages: this.receivedMessages, receivedDeltas: this.receivedDeltas,
          lastMessageAgeMilliseconds: messageAge, mainThreadDelayMilliseconds: heartbeatDelay,
          online: typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean'
            ? true : navigator.onLine,
          visibility: typeof document === 'undefined' ? 'unknown' : document.visibilityState,
        });
      }
      if (messageAge > CONNECTION_STALE_MS) {
        this.trace('error', 'connection_declared_stale', {
          lastMessageAgeMilliseconds: messageAge, mainThreadDelayMilliseconds: heartbeatDelay,
          revision: this.revision, pendingCommands: this.pending.size,
        });
        this.socket?.close(4000, 'Connection stale'); return;
      }
      this.send({ type: 'ping', sentAt: now });
    }, 1_000);
  }
  private stopReconnecting(message: string, status: 'closed' | 'incompatible' = 'closed'): void {
    this.failureReason = message;
    this.terminate(status);
    this.dispatchEvent(new CustomEvent('connection-error', { detail: message }));
  }
  private scheduleReconnect(retryAfterMs = 0): void {
    window.clearTimeout(this.retryTimer);
    if (this.closed) return;
    const backoff = Math.min(30_000, 1_000 * 2 ** Math.min(this.reconnectFailures++, 5));
    // Keep the first reconnect fast; spread repeated failures so all players
    // do not hammer a recovering service on the same 2.5-second boundary.
    const delay = Math.max(Math.min(retryAfterMs, 300_000), this.reconnectFailures === 1
      ? backoff : Math.round(backoff * (0.75 + Math.random() * 0.25)));
    this.trace('warn', 'reconnect_scheduled', { delayMilliseconds: delay, attempt: this.attempt + 1 });
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = undefined;
      if (!this.closed) void this.connect().catch((error: unknown) => {
        if (this.closed) return;
        if (error instanceof AuthApiError && error.status >= 400 && error.status < 500
          && error.status !== 408 && error.status !== 429) {
          this.stopReconnecting(error.status === 401
            ? 'Your session has ended. Return to command and sign in again.' : error.message);
          return;
        }
        this.setStatus('disconnected');
        this.scheduleReconnect(error instanceof AuthApiError ? error.retryAfterMs : undefined);
      });
    }, delay);
  }
  private emitEvent(event: FilteredEvent): void {
    if (this.seenEvents.has(event.id)) return;
    this.seenEvents.add(event.id);
    if (this.seenEvents.size > 2_048) this.seenEvents.delete(this.seenEvents.values().next().value!);
    this.dispatchEvent(new CustomEvent('game-event', { detail: event }));
  }
  private send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }
  private resync(): void {
    if (this.status === 'resyncing') return;
    this.trace('warn', 'resync_started', { revision: this.revision, pendingCommands: this.pending.size });
    this.setStatus('resyncing'); this.send({ type: 'resync', afterRevision: this.revision });
    this.resyncTimer = window.setTimeout(() => this.socket?.close(4000, 'Resync timeout'), 5_000);
  }
  command(command: CommandPayload, onResult: ResultCallback, signal?: AbortSignal): string {
    const commandId = crypto.randomUUID();
    // The heartbeat owns stale-link detection. A shorter command threshold
    // rejected healthy sockets during brief server-load or scheduling lulls.
    if (this.closed || this.status !== 'ready' || this.socket?.readyState !== WebSocket.OPEN) {
      queueMicrotask(() => onResult(false, 'Connection unavailable.')); return commandId;
    }
    const payload = JSON.stringify({ type: 'command', commandId, command } satisfies ClientMessage);
    if (new TextEncoder().encode(payload).byteLength > GAMEPLAY_MAX_PAYLOAD_BYTES) {
      queueMicrotask(() => onResult(false, 'This order is too large to send. Reduce the selection and try again.'));
      return commandId;
    }
    this.commandQueue.enqueue(() => this.transmitCommand(commandId, command.type, payload, onResult),
      reason => onResult(false, reason), signal);
    return commandId;
  }

  private transmitCommand(commandId: string, commandType: string, payload: string, onResult: ResultCallback): void {
    // Queue time is not network latency: start the acknowledgement deadline
    // only when this specific command is actually sent.
    const timer = window.setTimeout(() => {
      this.pending.delete(commandId); this.resync();
      this.trace('error', 'command_ack_timeout', {
        commandId, commandType, timeoutMilliseconds: COMMAND_ACK_TIMEOUT_MS,
        revision: this.revision,
      });
      onResult(false, 'Command outcome unknown; synchronizing with the server.');
    }, COMMAND_ACK_TIMEOUT_MS);
    this.pending.set(commandId, { timer, settle: onResult, startedAt: performance.now(), commandType });
    try { this.socket!.send(payload); }
    catch {
      window.clearTimeout(timer); this.pending.delete(commandId);
      queueMicrotask(() => onResult(false, 'Connection unavailable; order was not sent.'));
      return;
    }
    this.trace('info', 'command_sent', { commandId, commandType, revision: this.revision });
  }
  reportDiagnostic(level: 'debug' | 'info' | 'warn' | 'error', event: string,
    fields: DiagnosticFields = {}): void { this.trace(level, event, fields); }

  cancelArmyDelayBatch(batchId: string): void { this.send({ type: 'cancelArmyDelayBatch', batchId }); }

  private trace(level: 'debug' | 'info' | 'warn' | 'error', event: string,
    fields: DiagnosticFields = {}): void {
    const boundedFields = Object.fromEntries(Object.entries(fields).slice(0, 30).map(([key, value]) => [
      key.slice(0, 80), typeof value === 'string' ? value.slice(0, 1_000) : value,
    ])) as DiagnosticFields;
    const consoleFields = Object.fromEntries(Object.entries(boundedFields).map(([key, value]) => [
      key, typeof value === 'string' ? value.slice(0, 240) : value,
    ]));
    if (level === 'error') console.error('[ironfronts]', {
      timestamp: new Date().toISOString(), source: 'browser', event, ...consoleFields,
    });
    const entry = { level, event: event.slice(0, 80), clientEpochMs: Date.now(), fields: {
      ...boundedFields, browserSessionId: this.diagnosticSessionId,
      eventSequence: ++this.diagnosticSequence,
      connectionAttempt: typeof fields.attempt === 'number' ? fields.attempt : this.attempt,
      clientMonotonicMs: performance.now(),
    } };
    if (this.status !== 'ready' || this.socket?.readyState !== WebSocket.OPEN) {
      this.diagnosticBacklog.push(entry);
      if (this.diagnosticBacklog.length > 100) this.diagnosticBacklog.shift();
      return;
    }
    if (!this.diagnosticUploadEnabled) return;
    this.diagnosticBacklog.push(entry);
    if (this.diagnosticBacklog.length > 100) this.diagnosticBacklog.shift();
    this.flushDiagnosticBacklog();
  }

  private transmitDiagnostic(entry: {
    level: 'debug' | 'info' | 'warn' | 'error'; event: string;
    clientEpochMs: number; fields: DiagnosticFields;
  }): void {
    const payload = JSON.stringify({
      type: 'clientDiagnostic', level: entry.level, event: entry.event,
      clientEpochMs: entry.clientEpochMs,
      fields: entry.fields,
    } satisfies ClientMessage);
    // Diagnostic text may expand under JSON escaping; optional telemetry must
    // never close the gameplay connection by exceeding its payload contract.
    if (new TextEncoder().encode(payload).byteLength <= GAMEPLAY_MAX_PAYLOAD_BYTES) {
      try { this.socket?.send(payload); }
      catch { /* Optional telemetry must never interrupt gameplay or reconnect cleanup. */ }
    }
  }

  private flushDiagnosticBacklog(): void {
    window.clearTimeout(this.diagnosticTimer); this.diagnosticTimer = undefined;
    if (!this.diagnosticUploadEnabled || this.status !== 'ready' || this.socket?.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    while (this.diagnosticSentAt.length && now - this.diagnosticSentAt[0] >= 1_000) this.diagnosticSentAt.shift();
    while (this.diagnosticBacklog.length && this.diagnosticSentAt.length < 2) {
      this.transmitDiagnostic(this.diagnosticBacklog.shift()!);
      this.diagnosticSentAt.push(now);
    }
    if (this.diagnosticBacklog.length) {
      this.diagnosticTimer = window.setTimeout(() => this.flushDiagnosticBacklog(), Math.max(1, 1_000 - (now - this.diagnosticSentAt[0])));
    }
  }
  readEpochMs(): number { return this.gameClock.readEpochMs(); }
  readClock(): GameClockReading { return this.gameClock.read(); }
  unlockDebug(password: string): void { this.send({ type: 'devUnlockDebug', password }); }
  setDevSimSpeed(multiplier: number, track?: import('../game/session/simulation-speeds').SimulationSpeedTrack): void {
    this.send({ type: 'devSetSimSpeed', multiplier, track });
  }
  setDevClock(epochMs: number): void { this.send({ type: 'devSetClock', epochMs }); }
  linkDevClockToTimezone(timeZone: string): void {
    this.send({ type: 'devLinkClockTimezone', timeZone });
  }
  setDevWeather(mode: 'automatic' | 'forced-clear' | 'forced-rain'): void {
    this.send({ type: 'devSetWeather', mode });
  }
  devCheatBuild(provinceId: number, buildingId: import('../game/building-ids').BuildingId, level: number): void {
    this.send({ type: 'devCheatBuild', provinceId, buildingId, level });
  }
  devCheatSpawnUnit(provinceId: number, countryId: number, unitTypeId: string): void {
    this.send({ type: 'devCheatSpawnUnit', provinceId, countryId, unitTypeId });
  }
  devCheatGiveResource(countryId: number, resource: 'funds' | 'manpower' | 'food' | 'stone' | 'metal' | 'oil', amount: number): void {
    this.send({ type: 'devCheatGiveResource', countryId, resource, amount });
  }
  private failPending(reason: string): void {
    for (const entry of this.pending.values()) { window.clearTimeout(entry.timer); entry.settle(false, reason); }
    this.pending.clear();
  }
  close(): void { this.terminate('closed'); }
  private terminate(status: 'closed' | 'incompatible'): void {
    if (this.closed) return;
    this.closed = true; this.attempt++;
    this.descriptorAbort?.abort(); this.descriptorAbort = undefined;
    window.clearTimeout(this.retryTimer); window.clearTimeout(this.resyncTimer); window.clearInterval(this.heartbeat);
    window.clearTimeout(this.diagnosticTimer); this.diagnosticTimer = undefined;
    this.cancelConnect?.(); this.cancelConnect = undefined;
    this.commandQueue.clear('Connection closed; queued order was not sent.');
    this.failPending('Connection closed.'); this.setStatus(status);
    this.socket?.close(1000, 'Client closed'); this.socket = null;
  }
}
