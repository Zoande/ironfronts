import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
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
const consoleInfoEvents = new Set(['listening', 'diagnostics_file_enabled']);
const fileOnlyEvents = new Set(['server_health', 'slow_projection_publish']);
function log(level: DiagnosticLevel, event: string, fields: Record<string, unknown> = {}): void {
  fields = { gameId: config.gameId, ...fields };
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
  log('info', 'diagnostics_file_enabled', { path: config.diagnosticsPath });
}

const loaded = await loadWorld(config.worldDirectory);
const gamePersistence = new GamePersistence(config.gameDataPath);
const { runtime, persisted, migratedWorldHash, migrationBackupPath } = await restoreCampaign({
  persistence: gamePersistence, gameId: config.gameId, gameVersion: config.gameVersion,
  worldHash: loaded.hash, allowLegacyWorldHash: config.allowLegacyWorldHash,
  legacyWorldHashes: [
    { gameVersion: config.gameVersion, hash: loaded.previousHash },
    { gameVersion: 'world-at-war@2', hash: loaded.legacyHash },
  ],
  createRuntime: (snapshot) => new GameRuntime(loaded.world, snapshot),
});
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

const syncedCommanderXp = new Map<string, number>();
let syncingCommanderXp = false;
async function syncCommanderXp(snapshot: PersistedGame): Promise<void> {
  if (syncingCommanderXp) return;
  const totals: Array<[string, number]> = [];
  for (const [accountId, countryId] of snapshot.runtime.seats) {
    const xp = snapshot.runtime.state.countries[countryId]?.commanderXp ?? 0;
    if (xp > (syncedCommanderXp.get(accountId) ?? 0)) totals.push([accountId, xp]);
  }
  if (!totals.length) return;
  syncingCommanderXp = true;
  try {
    const response = await fetch(`${config.authInternalOrigin}/internal/v1/commander-xp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${config.internalSecret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ campaignId: commanderXpCampaignId, totals }),
      signal: AbortSignal.timeout(3_000),
    });
    await response.arrayBuffer();
    if (!response.ok) throw new Error(`Profile service returned HTTP ${response.status}.`);
    for (const [accountId, xp] of totals) syncedCommanderXp.set(accountId, xp);
  } catch (error) {
    log('warn', 'commander_xp_sync_failed', failureFields(error));
  } finally {
    syncingCommanderXp = false;
  }
}

async function saveGame(): Promise<void> {
  const started = performance.now();
  const snapshot = persistedGame();
  await gamePersistence.save(snapshot);
  if (config.diagnosticsPath) log('debug', 'campaign_saved', {
    tick: snapshot.runtime.state.simulationTick,
    seats: snapshot.runtime.seats.length, durationMs: performance.now() - started,
  });
  // Only publish durable totals. A missed send is retried from the next save.
  void syncCommanderXp(snapshot);
}
function saveGameInBackground(): void {
  void saveGame().catch((error) => log('error', 'game_save_failed', {
    ...failureFields(error),
  }));
}
if (!persisted?.commanderXpCampaignId || migratedWorldHash || offlineCatchupHours > 0) await saveGame();
if (migratedWorldHash) log('warn', 'legacy_world_identity_migrated', {
  backupPath: migrationBackupPath, previousGameVersion: persisted?.gameVersion,
  previousWorldHash: persisted?.worldHash, worldHash: loaded.hash,
});

const server = createInternalApiServer({
  diagnostics: Boolean(config.diagnosticsPath),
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
  clearInterval(rulesTimer);
  gateway.closeAll();
  ticketDb.close();
  void saveGame().then(() => gamePersistence.flush()).then(() => diagnosticLog.flush()).then(() => {
    server.close(() => process.exit(0));
  }).catch((error) => {
    log('error', 'final_game_save_failed', failureFields(error));
    server.close(() => process.exit(1));
  });
  setTimeout(() => process.exit(1), 5_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
