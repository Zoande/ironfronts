import type { PROTOCOL_VERSION } from './version';
import type { BuildingId } from '../../../src/game/building-ids';
import type { GameClockSync, PlayerProjection, PresentationCatalogs, ProjectionDelta, WorldDescriptor } from './projection';

export interface ArmyCommandOutcome { armyId: string; ok: boolean; reason?: string }
export interface DelayBatchAcknowledgement { id: string; status: 'staged' | 'complete' }

export type ServerMessage =
  | { type: 'hello'; gameId: string; gameVersion: string; protocolVersion: typeof PROTOCOL_VERSION; capabilities: string[]; world: WorldDescriptor; countryId: number; debugEnabled: boolean; debugUnlockAvailable?: boolean }
  | { type: 'baseline'; revision: number; state: PlayerProjection; catalogs: PresentationCatalogs; clock: GameClockSync }
  | { type: 'delta'; fromRevision: number; revision: number; delta: ProjectionDelta; events: FilteredEvent[] }
  | { type: 'clockSync'; clock: GameClockSync }
  | { type: 'commandAck'; commandId: string; ok: boolean; appliedRevision?: number; armyId?: string; reason?: string; requiredWarCountryIds?: readonly number[]; armyResults?: readonly ArmyCommandOutcome[]; delayBatch?: DelayBatchAcknowledgement }
  | { type: 'event'; event: FilteredEvent }
  | { type: 'pong'; sentAt: number; serverEpochMs: number }
  | { type: 'error'; code: string; message: string; retryable?: boolean }
  | { type: 'devDebugAccess'; enabled: boolean; message: string }
  // Sent right after `baseline` and again whenever the multiplier changes.
  // `devControlsEnabled: false` in production — the server ignores
  // devSetSimSpeed there regardless, but the client uses this to hide the
  // control entirely rather than offer a lever that silently does nothing.
  | { type: 'devSimSpeed'; multiplier: number; devControlsEnabled: boolean }
  | { type: 'devDiagnostics'; requestedSpeed: number; effectiveSpeed: number; pendingSimulationSeconds: number;
      lastPumpSteps: number; lastPumpMilliseconds: number; overloaded: boolean; devControlsEnabled: boolean }
  | { type: 'devCheatResult'; action: 'build' | 'spawn' | 'resource'; ok: boolean; message: string };

type EventBase = { id: string; message?: string };
type LocatedEvent = EventBase & { x: number; z: number };
type CombatCountries = { attacker: number; defender: number };
export type FilteredEvent =
  | LocatedEvent & { kind: 'unitCompleted'; ownerCountryId: number; provinceId: number; unitTypeId: string; armyId: string }
  | LocatedEvent & { kind: 'buildingCompleted'; ownerCountryId: number; provinceId: number; buildingId: BuildingId }
  | LocatedEvent & { kind: 'capture'; provinceId: number; fromCountryId: number; toCountryId: number; liberatedByCountryId?: number }
  | LocatedEvent & CombatCountries & { kind: 'engaged' | 'combatPulse' | 'retreat' | 'battleEnded'; battleId: string; frontId: string }
  | LocatedEvent & CombatCountries & { kind: 'reinforced'; battleId: string; frontId: string; armyId: string }
  | LocatedEvent & CombatCountries & { kind: 'destroyed'; armyId: string; battleId?: string; frontId?: string }
  | LocatedEvent & CombatCountries & { kind: 'bombardment'; armyId: string; targetArmyId: string; weapon?: 'air' | 'antiAir' }
  | LocatedEvent & CombatCountries & { kind: 'airEmergency'; armyId: string; action: 'diverted' | 'crashed' | 'evacuated' | 'lost' }
  | LocatedEvent & CombatCountries & { kind: 'strike'; provinceId: number };
