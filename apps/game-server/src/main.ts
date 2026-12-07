import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { simpleAuth } from '../../server/auth-mode';
import { config } from './config';
import { loadWorld } from './world-loader';
import { GameRuntime } from './runtime';
import { ProjectionPublisher } from './publisher';
import { SimulationScheduler } from './scheduler';
import { AuthoritativeGameClock } from './game-clock';
import {
  CLOCK_SYNC_INTERVAL_MS, SIMULATION_INTERVAL_MS, clampSimSpeed, offlineSimulationHours,
} from './timing';
import { GamePersistence, type PersistedGame } from './persistence';
import { createInternalApiServer } from './internal-api';
import { GameplayGateway } from './gameplay-gateway';
import { DiagnosticLog, type DiagnosticLevel } from './diagnostic-log';
import type { SimulationSpeedTrack } from '@ironfronts/game-core';

const { campaignTickets, ticketApplication, createGameSessionClient, createSqliteTicketReplayStore,
  watchGameSession } = simpleAuth
  ? await import('../../server/simple-game-auth')
  : {
      ...await import('../../server/game-auth'),
      ...await import('@elitedevs-org/auth/game-ticket'),
      ...await import('@elitedevs-org/auth/sqlite'),
    };

const diagnosticLog = new DiagnosticLog(config.diagnosticsPath);
const consoleInfoEvents = new Set(['listening', 'diagnostics_file_enabled']);
const fileOnlyEvents = new Set(['server_health', 'slow_projection_publish']);
function log(level: 'info' | 'warn' | 'error', event: string, fields: Record<string, unknown> = {}): void {
  const record = { ...fields, timestamp: new Date().toISOString(), level, service: 'game-server', event };
  if (!fileOnlyEvents.has(event) && (level !== 'info' || consoleInfoEvents.has(event))) {
    console[level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'log'](JSON.stringify(record));
  }
  diagnosticLog.write(level, 'game-server', event, fields);
}
function clientLog(level: DiagnosticLevel, event: string, fields: Record<string, unknown> = {}): void {
  diagnosticLog.write(level, 'browser', event, fields);
}

process.on('uncaughtExceptionMonitor', (error, origin) => log('error', 'uncaught_exception', {
  origin, message: error.message, stack: error.stack ?? null,
}));
process.on('unhandledRejection', (reason) => log('error', 'unhandled_rejection', {
  message: reason instanceof Error ? reason.message : String(reason),
  stack: reason instanceof Error ? reason.stack ?? null : null,
}));
if (config.diagnosticsPath) {
  log('info', 'diagnostics_file_enabled', { path: config.diagnosticsPath });
}

const loaded = await loadWorld(config.worldDirectory);
const gamePersistence = new GamePersistence(config.gameDataPath);
let persisted = await gamePersistence.load();
const currentWorld = persisted?.gameVersion === config.gameVersion && persisted.worldHash === loaded.hash;
const migratableV2World = persisted?.gameVersion === 'world-at-war@2' && persisted.worldHash === loaded.legacyHash;
if (persisted && (
  persisted.formatVersion !== 2 || persisted.runtime?.version !== 2
  || persisted.gameId !== config.gameId || !currentWorld && !migratableV2World
)) {
  const archivePath = await gamePersistence.archiveExisting();
  log('warn', 'incompatible_save_archived', { archivePath, previousGameId: persisted.gameId });
  persisted = null;
}
function buildRuntime(snapshot: PersistedGame['runtime'] | undefined): GameRuntime {
  return new GameRuntime(loaded.world, snapshot);
}

let runtime: GameRuntime;
try {
  runtime = buildRuntime(persisted?.runtime);
} catch (error) {
  if (!persisted) throw error;
  // The outer worldHash/gameVersion check above only guards the raw geography
  // artifacts; it can't catch drift in the game-logic that derives the
  // movement graph or resource-node placement from them (e.g. a graph node
  // count that shifted since this save was created). Treat any restore
  // failure as an incompatible save rather than crashing the server.
  const archivePath = await gamePersistence.archiveExisting();
  log('warn', 'incompatible_save_archived', {
    archivePath, previousGameId: persisted.gameId,
    reason: error instanceof Error ? error.message : String(error),
  });
  persisted = null;
  runtime = buildRuntime(undefined);
}
let offlineCatchupHours = 0;
if (persisted) {
  const restartAt = Date.now();
  offlineCatchupHours = offlineSimulationHours(persisted.savedAtEpochMs, restartAt);
  if (offlineCatchupHours > 0) {
    runtime.catchUp(offlineCatchupHours, restartAt);
    runtime.session.pendingCompletions.length = 0;
    runtime.session.pendingBuildings.length = 0;
    runtime.session.pendingCaptures.length = 0;
    runtime.session.pendingCombat.length = 0;
    log('info', 'offline_simulation_caught_up', { offlineHours: offlineCatchupHours });
  }
}
const gameClock = new AuthoritativeGameClock(() => runtime.session.state);
const scheduler = new SimulationScheduler((hours, wallInterval) =>
  runtime.tick(hours * runtime.session.campaignMultiplier / runtime.session.fastestMultiplier, wallInterval));
runtime.updateWeather();

function persistedGame(): PersistedGame {
  return {
    formatVersion: 2,
    gameId: config.gameId,
    gameVersion: config.gameVersion,
    worldHash: loaded.hash,
    savedAtEpochMs: Date.now(),
    gameStartedAtEpochMs: gameClock.gameStartedAtEpochMs,
    runtime: runtime.snapshot(),
  };
}

async function saveGame(): Promise<void> { await gamePersistence.save(persistedGame()); }
function saveGameInBackground(): void {
  void saveGame().catch((error) => log('error', 'game_save_failed', {
    message: error instanceof Error ? error.message : String(error),
  }));
}
if (!persisted || offlineCatchupHours > 0) await saveGame();

const server = createInternalApiServer({
  runtime,
  internalSecret: config.internalSecret,
  revision: () => publisher.revision,
  afterJoin: saveGame,
  log,
});
const devControlsEnabled = config.debugControlsEnabled;
const campaignSpeed = (): number => runtime.session.campaignMultiplier;
const pendingCampaignSeconds = (): number => scheduler.pendingSeconds * campaignSpeed() / runtime.session.fastestMultiplier;
/** Debug changes are clamped to the supported absolute speed range. */
function setDevSimSpeed(multiplier: number, track?: SimulationSpeedTrack): void {
  if (!devControlsEnabled) return;
  const speed = clampSimSpeed(multiplier);
  const previousFastest = runtime.session.fastestMultiplier;
  if (track) runtime.session.setSimulationSpeed(track, speed);
  else runtime.session.setCampaignSpeed(speed);
  scheduler.rescaleDebt(runtime.session.fastestMultiplier / previousFastest);
  log('info', 'dev_sim_speed_changed', { multiplier: speed, track });
}

let lastPumpSteps = 0;
let lastPumpMilliseconds = 0;
let effectiveSpeed = campaignSpeed();
let previousPumpAt = performance.now();
function pumpSimulation(): void {
  const started = performance.now();
  const realElapsedSeconds = Math.max(0, started - previousPumpAt) / 1_000;
  const gameBefore = runtime.session.gameTimeHours;
  lastPumpSteps = scheduler.pump(runtime.session.fastestMultiplier);
  const finished = performance.now();
  lastPumpMilliseconds = finished - started;
  previousPumpAt = started;
  if (realElapsedSeconds >= 0.01) {
    const measured = (runtime.session.gameTimeHours - gameBefore) * 3_600 / realElapsedSeconds;
    effectiveSpeed = effectiveSpeed * 0.8 + measured * 0.2;
  }
}

mkdirSync(dirname(config.gameDataPath), { recursive: true });
const ticketDb = new DatabaseSync(config.gameDataPath + (simpleAuth ? '.simpleauth.tickets.sqlite' : '.tickets.sqlite'));
ticketDb.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
const gateway: GameplayGateway = new GameplayGateway({
  server,
  runtime,
  clientOrigin: config.clientOrigin,
  tickets: campaignTickets(config.gameId, config.ticketSecret),
  watchGameSession,
  ticketAuthority: {
    replay: createSqliteTicketReplayStore(ticketDb),
    isSessionActive: createGameSessionClient({
      origin: config.authInternalOrigin, application: ticketApplication, secret: config.internalSecret,
    }),
  },
  debugControlsEnabled: config.debugControlsEnabled,
  debugPassword: config.debugPassword,
  world: { version: loaded.version, hash: loaded.hash, artifactHashes: loaded.artifactHashes, assetBaseUrl: config.worldPublicUrl },
  clock: gameClock,
  revision: () => publisher.revision,
  saveGameInBackground,
  publishNow: publishProjection,
  beforeDebugChange: pumpSimulation,
  devSimSpeed: { get: campaignSpeed, set: setDevSimSpeed, enabled: devControlsEnabled },
  devDiagnostics: { get: () => ({
    requestedSpeed: campaignSpeed(), effectiveSpeed: Math.max(0, effectiveSpeed),
    pendingSimulationSeconds: pendingCampaignSeconds(), lastPumpSteps, lastPumpMilliseconds,
    overloaded: scheduler.pendingSeconds > 1,
  }) },
  log,
  clientLog: config.diagnosticsPath ? clientLog : undefined,
});

const publisher: ProjectionPublisher = new ProjectionPublisher(runtime, () => gateway.connections,
  (connection, message) => gateway.send(connection, message), campaignSpeed);
let lastPublishMilliseconds = 0;
let maximumPublishMilliseconds = 0;
function publishProjection(): void {
  const started = performance.now();
  publisher.publish();
  lastPublishMilliseconds = performance.now() - started;
  maximumPublishMilliseconds = Math.max(maximumPublishMilliseconds, lastPublishMilliseconds);
  if (lastPublishMilliseconds >= 250) log('warn', 'slow_projection_publish', {
    milliseconds: lastPublishMilliseconds, revision: publisher.revision,
    connections: gateway.connections.size,
  });
}
const simulationTimer = setInterval(
  pumpSimulation,
  SIMULATION_INTERVAL_MS,
);
const persistenceTimer = setInterval(saveGameInBackground, 5_000);
// Visual world time is independent of simulation time. Sparse samples correct
// client interpolation drift and preserve manual/timezone-linked settings.
const clockSyncTimer = setInterval(() => {
  const clock = gameClock.snapshot();
  gateway.broadcast({ type: 'clockSync', clock });
}, CLOCK_SYNC_INTERVAL_MS);
const publishTimer = setInterval(publishProjection, 250);
const weatherTimer = setInterval(() => {
  if (!runtime.updateWeather()) return;
  publishProjection();
  saveGameInBackground();
}, 60_000);
const debugDiagnosticsTimer = setInterval(() => gateway.broadcastDebugState(), 1_000);
let previousHealthAt = performance.now();
const healthTimer = setInterval(() => {
  const now = performance.now();
  const intervalMilliseconds = now - previousHealthAt;
  previousHealthAt = now;
  const memory = process.memoryUsage();
  log(intervalMilliseconds >= 7_500 || lastPumpMilliseconds >= 250 ? 'warn' : 'info', 'server_health', {
    eventLoopDelayMilliseconds: Math.max(0, intervalMilliseconds - 5_000),
    simulationSpeed: campaignSpeed(),
    effectiveSpeed,
    pendingSimulationSeconds: pendingCampaignSeconds(),
    lastPumpSteps,
    lastPumpMilliseconds,
    lastPublishMilliseconds,
    maximumPublishMilliseconds,
    revision: publisher.revision,
    connections: gateway.connections.size,
    rssBytes: memory.rss,
    heapUsedBytes: memory.heapUsed,
  });
  maximumPublishMilliseconds = 0;
}, 5_000);

server.listen(config.port, '127.0.0.1', () => log('info', 'listening', { port: config.port, gameId: config.gameId }));

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  log('info', 'shutdown', { signal });
  clearInterval(simulationTimer);
  clearInterval(persistenceTimer);
  clearInterval(clockSyncTimer);
  clearInterval(publishTimer);
  clearInterval(weatherTimer);
  clearInterval(debugDiagnosticsTimer);
  clearInterval(healthTimer);
  gateway.closeAll();
  ticketDb.close();
  void saveGame().then(() => gamePersistence.flush()).then(() => diagnosticLog.flush()).then(() => {
    server.close(() => process.exit(0));
  }).catch((error) => {
    log('error', 'final_game_save_failed', { message: error instanceof Error ? error.message : String(error) });
    server.close(() => process.exit(1));
  });
  setTimeout(() => process.exit(1), 5_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
