import path from 'node:path';
import { DEFAULT_SIMULATION_SPEEDS, uniformSimulationSpeeds } from '@ironfronts/game-core';
import { clampSimSpeed } from './timing';

function numberEnv(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number.`);
  return value;
}

function secret(name: string, fallback: string): string {
  const value = process.env[name] ?? fallback;
  if (process.env.NODE_ENV === 'production' && value === fallback) throw new Error(`${name} is required in production.`);
  return value;
}

const debugControlsEnabled = process.env.IRONFRONTS_DEBUG_CONTROLS_ENABLED === 'true';
const diagnosticsPath = process.env.DIAGNOSTICS_PATH?.trim();
const europe = process.env.MAP_KIND === 'europe';
const theater = europe ? 'europe' : 'world';
const worldRoot = process.env.IRONFRONTS_MAPS === 'legacy' ? 'public' : '.mapmaker/campaigns';
const debugPassword = process.env.IRONFRONTS_DEBUG_PASSWORD;
const debugSpeed = debugControlsEnabled ? process.env.IRONFRONTS_DEV_SIM_SPEED?.trim() : undefined;
const speedOverride = debugSpeed ? clampSimSpeed(Number(debugSpeed)) : undefined;

export function campaignSavePath(world: { authoredMovement?: boolean; hash: string }): string {
  const file = world.authoredMovement ? `game-${theater}-${world.hash}.json` : europe ? 'game-europe.json' : 'game.json';
  return path.resolve(process.env.GAME_DATA_PATH ?? path.join(process.env.DATA_DIRECTORY ?? 'data', file));
}

export const config = {
  port: numberEnv('GAME_PORT', europe ? 3003 : 3002),
  gameId: europe ? 'europe-at-war-1' : 'world-at-war-2',
  gameVersion: europe ? 'europe-at-war@1' : 'world-at-war@4',
  gameName: europe ? 'Europe at War' : 'World at War',
  scenarioId: europe ? 'OP-EUROPE-01' : 'OP-1939-01',
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://127.0.0.1:5173',
  /** Browser-visible URL of the map package. This belongs to the client/CDN,
   * not the game server; each future game version can declare another URL. */
  worldPublicUrl: (process.env.WORLD_PUBLIC_URL
    ?? `${process.env.CLIENT_ORIGIN ?? 'http://127.0.0.1:5173'}/${theater}`).replace(/\/$/, ''),
  worldDirectory: path.resolve(process.env.WORLD_DIRECTORY ?? path.join(worldRoot, theater)),
  /** JSONL diagnostics are opt-in. Unset or blank means no diagnostic file. */
  diagnosticsPath: diagnosticsPath ? path.resolve(process.cwd(), diagnosticsPath) : undefined,
  authInternalOrigin: process.env.AUTH_INTERNAL_ORIGIN ?? `http://127.0.0.1:${process.env.AUTH_PORT ?? '3001'}`,
  ticketSecret: secret('TICKET_SECRET', 'ironfronts-local-ticket-secret-change-me'),
  internalSecret: secret('INTERNAL_SERVICE_SECRET', 'ironfronts-local-service-secret-change-me'),
  /** Explicit deployment gate layered on top of the signed account claim. */
  debugControlsEnabled,
  /** Optional compatibility secret for older inspector clients; admin access uses authenticated tickets. */
  debugPassword: debugPassword ?? '',
  /** The campaign timeline and each gameplay system have separate clocks. */
  simulationSpeed: speedOverride ?? 1,
  simulationSpeeds: speedOverride === undefined ? DEFAULT_SIMULATION_SPEEDS : uniformSimulationSpeeds(speedOverride),
} as const;
