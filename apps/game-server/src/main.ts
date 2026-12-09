import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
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
import { SaveCoordinator } from './save-coordinator';
import { CommanderXpSync } from './commander-xp-sync';
import { restoreCampaign } from './campaign-restore';
import { createInternalApiServer } from './internal-api';
import { GameplayGateway } from './gameplay-gateway';
import { DiagnosticLog, failureFields, type DiagnosticLevel } from '../../server/diagnostic-log';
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
const processInstanceId = randomUUID();
const consoleInfoEvents = new Set(['listening', 'diagnostics_file_enabled']);
const fileOnlyEvents = new Set(['server_health', 'slow_projection_publish']);
function log(level: DiagnosticLevel, event: string, fields: Record<string, unknown> = {}): void {
  fields = { gameId: config.gameId, processInstanceId, ...fields };
  const record = { ...fields, timestamp: new Date().toISOString(), level, service: 'game-server', event };
  if (consoleInfoEvents.has(event) || (!config.diagnosticsPath && !fileOnlyEvents.has(event) && (level === 'warn' || level === 'error'))) {
    console[level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'log'](JSON.stringify(record));
  }
  diagnosticLog.write(level, 'game-server', event, fields);
}
function clientLog(level: DiagnosticLevel, event: string, fields: Record<string, unknown> = {}): void {
  diagnosticLog.write(level, 'browser', event, fields);
}

process.on('uncaughtExceptionMonitor', (error, origin) => log('error', 'uncaught_exception', {
  origin, ...failureFields(error),
}));
process.on('unhandledRejection', (reason) => log('error', 'unhandled_rejection', {
  ...failureFields(reason),
}));
if (config.diagnosticsPath) {
  log('info', 'diagnostics_file_enabled', { path: config.diagnosticsPath, processId: process.pid });
}

async function startupPhase<T>(phase: string, operation: () => T | Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    const result = await operation();
    log('info', 'startup_phase_completed', { phase, durationMs: performance.now() - started });
    return result;
  } catch (error) {
    log('error', 'startup_phase_failed', { phase, durationMs: performance.now() - started, ...failureFields(error) });
    await diagnosticLog.flush();
    throw error;
  }
}

const loaded = await startupPhase('load_world', () => loadWorld(config.worldDirectory));
const gamePersistence = new GamePersistence(config.gameDataPath);
const { runtime, persisted, migratedWorldHash, migrationBackupPath } = await startupPhase('restore_campaign', () => restoreCampaign({
  persistence: gamePersistence, gameId: config.gameId, gameVersion: config.gameVersion,
  worldHash: loaded.hash, allowLegacyWorldHash: config.allowLegacyWorldHash,
  legacyWorldHashes: [
    { gameVersion: config.gameVersion, hash: loaded.previousHash },
    { gameVersion: 'world-at-war@2', hash: loaded.legacyHash },
  ],
  createRuntime: (snapshot) => new GameRuntime(loaded.world, snapshot),
}));
let offlineCatchupHours = 0;
if (persisted) {
  const restartAt = Date.now();
  offlineCatchupHours = offlineSimulationHours(persisted.savedAtEpochMs, restartAt);
  if (offlineCatchupHours > 0) {
    await startupPhase('offline_catchup', () => runtime.catchUp(offlineCatchupHours, restartAt));
    runtime.session.pendingCompletions.length = 0;
    runtime.session.pendingBuildings.length = 0;
    runtime.session.pendingCaptures.length = 0;
    runtime.session.pendingCombat.length = 0;
    log('info', 'offline_simulation_caught_up', { offlineHours: offlineCatchupHours });
  }
}
const gameClock = new AuthoritativeGameClock(() => runtime.session.state);
const commanderXpCampaignId = persisted?.commanderXpCampaignId ?? randomUUID();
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
    commanderXpCampaignId,
    runtime: runtime.snapshot(),
  };
}

const commanderXpSync = new CommanderXpSync({
  origin: config.authInternalOrigin, secret: config.internalSecret, campaignId: commanderXpCampaignId,
  onFailure: (error, fields) => log('warn', 'commander_xp_sync_failed', { ...fields, ...failureFields(error) }),
});

const saves = new SaveCoordinator(async (requestMetrics) => {
  const started = performance.now();
  const snapshot = persistedGame();
  const snapshotMilliseconds = performance.now() - started;
  const persistenceMetrics = await gamePersistence.save(snapshot);
  if (config.diagnosticsPath) log('debug', 'campaign_saved', {
    tick: snapshot.runtime.state.simulationTick,
    seats: snapshot.runtime.seats.length,
    durationMs: requestMetrics.queueWaitMilliseconds + performance.now() - started,
    snapshotMilliseconds, ...requestMetrics, ...persistenceMetrics,
  });
  // Only submit successfully saved absolute totals; the synchronizer holds no
  // campaign snapshot and safely retries an ambiguous HTTP timeout.
  commanderXpSync.submit(snapshot.runtime.seats.map(([accountId, countryId]) =>
    [accountId, snapshot.runtime.state.countries[countryId]?.commanderXp ?? 0] as const));
}, error => log('error', 'game_save_failed', failureFields(error)));

function saveGame(): Promise<void> {
  return saves.request();
}
function saveGameInBackground(): void {
  void saves.request();
}
if (!persisted?.commanderXpCampaignId || migratedWorldHash || offlineCatchupHours > 0) await saveGame();
if (migratedWorldHash) log('warn', 'legacy_world_identity_migrated', {
  backupPath: migrationBackupPath, previousGameVersion: persisted?.gameVersion,
  previousWorldHash: persisted?.worldHash, worldHash: loaded.hash,
});

let shuttingDown = false;
const server = createInternalApiServer({
  diagnostics: Boolean(config.diagnosticsPath),
  runtime,
  internalSecret: config.internalSecret,
  revision: () => publisher.revision,
  afterJoin: saveGame,
  isClosing: () => shuttingDown,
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
const eliteAuthSession = simpleAuth ? undefined : (await import('../../server/eliteauth-session'))
  .createEliteAuthSessionAuthority(config.authInternalOrigin, config.internalSecret,
    config.diagnosticsPath ? (status, durationMs) => log('debug', 'eliteauth_probe', { status, durationMs }) : undefined);
const gateway: GameplayGateway = new GameplayGateway({
  server,
  runtime,
  clientOrigin: config.clientOrigin,
  tickets: campaignTickets(config.gameId, config.ticketSecret),
  watchGameSession,
  watchSession: eliteAuthSession?.watch,
  ticketAuthority: {
    replay: createSqliteTicketReplayStore(ticketDb),
    isSessionActive: eliteAuthSession?.isSessionActive ?? createGameSessionClient({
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
  (connection, message) => gateway.send(connection, message), campaignSpeed,
  config.diagnosticsPath ? (batch, revision) => {
    const tick = runtime.session.state.simulationTick;
    for (const { event } of batch.countryEvents) log('debug', 'simulation_event', { tick, revision, eventData: event });
    for (const event of batch.publicEvents) log('debug', 'simulation_event', { tick, revision, eventData: event });
    for (const event of batch.combatEvents) log('debug', 'simulation_event', { tick, revision, eventData: event });
  } : undefined);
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
const eventLoopDelay = monitorEventLoopDelay({ resolution: 20 });
eventLoopDelay.enable();
let previousHealthAt = performance.now();
let previousEventLoopUtilization = performance.eventLoopUtilization();
let previousCpuUsage = process.cpuUsage();
const healthTimer = setInterval(() => {
  const now = performance.now();
  const intervalMilliseconds = now - previousHealthAt;
  previousHealthAt = now;
  const memory = process.memoryUsage();
  const cpu = process.cpuUsage();
  const eventLoopUtilization = performance.eventLoopUtilization();
  const loopUsage = performance.eventLoopUtilization(eventLoopUtilization, previousEventLoopUtilization);
  log(intervalMilliseconds >= 7_500 || lastPumpMilliseconds >= 250 ? 'warn' : 'info', 'server_health', {
    // Keep the original timer-drift field for existing readers. The histogram
    // below measures event-loop scheduling throughout the whole interval.
    eventLoopDelayMilliseconds: Math.max(0, intervalMilliseconds - 5_000),
    eventLoopDelayP50Milliseconds: eventLoopDelay.percentile(50) / 1e6,
    eventLoopDelayP95Milliseconds: eventLoopDelay.percentile(95) / 1e6,
    eventLoopDelayP99Milliseconds: eventLoopDelay.percentile(99) / 1e6,
    eventLoopDelayMaxMilliseconds: eventLoopDelay.max / 1e6,
    eventLoopUtilization: loopUsage.utilization,
    cpuUtilization: (cpu.user - previousCpuUsage.user + cpu.system - previousCpuUsage.system)
      / Math.max(1, intervalMilliseconds * 1_000),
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
    heapTotalBytes: memory.heapTotal,
    externalBytes: memory.external,
    arrayBuffersBytes: memory.arrayBuffers,
    persistence: saves.stats,
    diagnostics: diagnosticLog.stats,
  });
  eventLoopDelay.reset();
  previousEventLoopUtilization = eventLoopUtilization;
  previousCpuUsage = cpu;
  maximumPublishMilliseconds = 0;
}, 5_000);

const rulesTimer = config.diagnosticsPath ? setInterval(() => {
  const state = runtime.session.state;
  for (const country of Object.values(state.countries)) {
    if (country.controller !== 'player') continue;
    log('debug', 'country_rules_snapshot', {
      tick: state.simulationTick, revision: publisher.revision, countryId: country.id,
      stockpile: country.stockpile, storage: country.stockpileCap, escrow: country.marketReserved,
      grossIncome: country.income, upkeep: country.upkeep, netIncome: country.netIncome,
      supplyCoverage: country.supplyCoverage, shortages: country.shortages,
      technologies: country.technologies, research: country.researchSlots, commanderXp: country.commanderXp,
    });
  }
}, 30_000).unref() : undefined;

server.listen(config.port, '127.0.0.1', () => log('info', 'listening', {
  port: config.port, gameId: config.gameId, simulationSpeed: campaignSpeed(), simulationSpeeds: runtime.session.simulationSpeeds,
}));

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
  eventLoopDelay.disable();
  clearInterval(rulesTimer);
  // Stop new HTTP joins/upgrades before taking the final snapshot. Requests
  // already reading a body also check isClosing before they mutate a seat.
  const serverClosed = new Promise<void>(resolve => server.close(() => resolve()));
  gateway.closeAll();
  void (async () => {
    await saveGame();
    await saves.flush();
    await gamePersistence.flush();
    await commanderXpSync.flush();
    commanderXpSync.close();
    log('info', 'shutdown_saved', { persistence: saves.stats });
    await diagnosticLog.flush();
    gateway.terminateRemaining();
    server.closeAllConnections();
    await serverClosed;
    // Transport teardown can enqueue its own close/request records after the
    // durable-save message was flushed. Preserve those final diagnostics too.
    await diagnosticLog.flush();
    ticketDb.close();
    process.exit(0);
  })().catch(async (error) => {
    log('error', 'final_game_save_failed', failureFields(error));
    commanderXpSync.close();
    await diagnosticLog.flush();
    gateway.terminateRemaining();
    server.closeAllConnections();
    await serverClosed;
    await diagnosticLog.flush();
    process.exit(1);
  });
  setTimeout(() => {
    commanderXpSync.close();
    log('error', 'shutdown_timeout', { timeoutMilliseconds: config.shutdownTimeoutMs, persistence: saves.stats });
    process.exit(1);
  }, config.shutdownTimeoutMs).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
