/**
 * Authoritative game state.
 *
 * This is PLAIN DATA: no class instances, no DOM nodes, no GPU handles, no
 * functions. Everything here round-trips through JSON. `GameSession` owns a
 * single `GameState` and is the only writer; the renderer and HUD read a
 * projection of it and cache a GPU/DOM representation — they never own it.
 *
 * Keys that map ids -> records use `Record<number, T>` (JSON object) rather
 * than `Map` so `JSON.stringify` works directly.
 */

import type { MarketState } from '../economy/market';
import type { Treaty } from '../treaty-rules';
import type { ArmyStack } from '../units/army';
import type { TechnologyBranch, TechnologyLevels } from '../technology-branches';

export type { TechnologyBranch, TechnologyLevels } from '../technology-branches';

export const GAME_STATE_VERSION = 4;

export type ResourceKey = 'funds' | 'manpower' | 'food' | 'stone' | 'metal' | 'oil';

export const RESOURCE_KEYS: readonly ResourceKey[] = [
  'funds', 'manpower', 'food', 'stone', 'metal', 'oil',
];

export type Stockpile = Record<ResourceKey, number>;
export type PhysicalResource = 'food' | 'stone' | 'metal' | 'oil';
export type UpkeepResource = 'funds' | 'food' | 'metal' | 'oil';
export type ResourcePotential = Record<PhysicalResource, number>;

export interface ResearchState {
  branch: TechnologyBranch;
  targetLevel: number;
  progressHours: number;
  totalHours: number;
  /** Navy research purchased before Battleships and Destroyers became separate branches. */
  legacyFleetUnlock?: boolean;
  /** Shared Military Facilities project paid for in a previous version. */
  legacyFacilityUnlock?: boolean;
  /** Shared ground research paid for before the troop families separated. */
  legacyGroundUnlock?: 'armored' | 'hybrid';
}

export interface ResourceShortageState {
  severity: number;
  /** Highest alert threshold currently armed/issued. */
  notifiedThreshold: 0 | 25 | 50 | 75;
}

export type ShortageLedger = Record<UpkeepResource, ResourceShortageState>;

/** Funding accumulated since the last supply refresh; survives mid-interval saves. */
export interface SupplyPaymentLedger {
  hours: number;
  paid: Record<UpkeepResource, number>;
  required: Record<UpkeepResource, number>;
}

export interface ProvinceEconomy {
  resource?: PhysicalResource;
  /** Permanent scenario-start baseline; it transfers with the province. */
  baseProduction: Stockpile;
  productionCapacity: number;
  constructionCapacity: number;
}

/**
 * Who drives a country. The player/AI/neutral split is authoritative here so
 * nothing hardcodes "player vs everyone else" — AI countries issue the SAME
 * GameSession commands the player does.
 */
export type ControllerType = 'player' | 'ai' | 'neutral';

export interface CountryState {
  readonly id: number;
  readonly name: string;
  readonly color: string;
  controller: ControllerType;
  stockpile: Stockpile;
  stockpileCap?: Stockpile;
  /** Offer escrow counts toward warehouse capacity and is unavailable for spending. */
  marketReserved?: Stockpile;
  /** Passive per-game-hour income, recomputed by the economy system. */
  income: Stockpile;
  upkeep?: Stockpile;
  netIncome?: Stockpile;
  coverage?: Record<UpkeepResource, number>;
  supplyPayment?: SupplyPaymentLedger;
  /** Coverage of the most recently settled supply interval, distinct from the last income tick. */
  supplyCoverage?: Record<UpkeepResource, number>;
  reserveHours?: Record<UpkeepResource, number | null>;
  shortages?: ShortageLedger;
  /** Abstract build-throughput stat, not a stockpile. */
  industryCapacity: number;
  /**
   * Ready strategic warheads. Accrues slowly while the country holds an
   * Ordnance Workshop; one is spent per strategic strike. Optional and
   * defaulted on load so pre-strike v2 saves keep working (no GAME_VERSION
   * bump — the save gate checks version/id, not shape).
   */
  warheads?: number;
  /**
   * Progression tier — 1 (Local Command), 2 (Industrial Mobilization), or 3
   * (Total War). Gates the more advanced buildings (see phase.ts); advances
   * automatically as the country invests in industry or as time passes, never
   * by manual player action, so it can't get permanently stuck. Optional and
   * defaulted on load (see state-schema.ts, computed from buildings already
   * owned so no existing save is retroactively locked out of anything it has
   * already built) — no GAME_VERSION bump.
   */
  phase?: number;
  /** All branches begin at I. Two paid research projects may advance together. */
  technologies?: TechnologyLevels;
  /** Legacy single-slot field, migrated into researchSlots when a save loads. */
  research?: ResearchState;
  researchSlots?: Array<ResearchState | null>;
}

export interface ProvinceBuildings {
  barracks: number;
  tankPlant: number;
  ordnance: number;
  shipyard?: number;
  airbase?: number;
  /** Rocket-launch site: accrues strategic warheads and defines the reach a
   *  strike can be aimed within. Additive field — pre-missile v2 saves default
   *  it to 0 on load (see GameSession.restore), no GAME_VERSION bump. */
  missileSite: number;
  industry?: number;
  recruitmentOffice?: number;
  fort?: number;
}

/** One queued building. Same capture rule as a `ProductionOrder`: it belongs to
 *  the country that paid, and is voided if that country loses the province. */
export interface ConstructionOrder {
  readonly id: string;
  readonly buildingId: keyof ProvinceBuildings;
  readonly ownerCountryId: number;
  progressWork?: number;
  readonly totalWork?: number;
  /** Queued upgrades record the intended level. */
  readonly targetTier?: number;
  /** @deprecated v3 fixture compatibility. */
  progressHours?: number;
  /** @deprecated v3 fixture compatibility. */
  readonly totalHours?: number;
}

export interface ProductionOrder {
  readonly id: string;
  readonly unitTypeId: string;
  /**
   * Country that paid for this order. The completed unit is delivered to this
   * country, not to whoever owns the province at completion time — so capturing
   * a factory mid-build does not hand you the previous owner's unit.
   */
  readonly ownerCountryId: number;
  /** Amount charged when queued, used to refund unused work. */
  readonly paidCost?: Partial<Stockpile>;
  /** Game-hours of work already applied. */
  progressWork?: number;
  /** Total game-hours required (from the unit type, at this building level). */
  readonly totalWork?: number;
  /** @deprecated v3 fixture compatibility. */
  progressHours?: number;
  /** @deprecated v3 fixture compatibility. */
  readonly totalHours?: number;
}

export type Relation = 'peace' | 'allied' | 'war';

export interface DiplomacyMessage {
  readonly id: string;
  readonly fromCountryId: number;
  readonly toCountryId: number;
  readonly body: string;
  readonly sentAtTick: number;
}

export interface DiplomacyProposal {
  readonly id: string;
  readonly fromCountryId: number;
  readonly toCountryId: number;
  readonly kind: 'alliance' | 'peace';
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn';
  readonly createdAtTick: number;
  resolvedAtTick?: number;
}

export interface TradeLeg {
  readonly resource: ResourceKey;
  readonly amount: number;
}

/** Ally-only peer trade offer: `fromCountryId` gives `offer` and receives
 *  `request` if `toCountryId` accepts. Requires an active alliance both when
 *  proposed and, re-checked, when accepted — see `respondResourceTrade`. */
export interface ResourceTradeProposal {
  readonly id: string;
  readonly fromCountryId: number;
  readonly toCountryId: number;
  readonly offer: TradeLeg;
  readonly request: TradeLeg;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn';
  readonly createdAtTick: number;
  resolvedAtTick?: number;
}

export type BattleRole = 'attack' | 'defense';

export interface BattleFrontSideState {
  readonly countryId: number;
  readonly directionNodeId: number;
  role: BattleRole;
  armyIds: string[];
  /** Full HP brought into this front, retained after casualties. */
  entryMaxHpByArmy: Record<string, number>;
}

export interface BattleFrontState {
  readonly id: string;
  readonly battleId: string;
  readonly anchorNodeId: number;
  readonly kind: 'road' | 'province';
  readonly provinceId: number | null;
  readonly x: number;
  readonly z: number;
  /** Canonical road contact coordinate when both forces share an edge. */
  readonly edgeId?: number;
  readonly distanceAlongEdge?: number;
  sideA: BattleFrontSideState;
  sideB: BattleFrontSideState;
}

export interface BattleState {
  readonly id: string;
  frontIds: string[];
}

export interface GameClock {
  /** Scenario epoch retained for campaign metadata, not sunlight progression. */
  initialEpochMs?: number;
  generation?: number;
  pendingHours?: number;
  /** Persisted cadence debt keeps slow systems stable across saves/restarts. */
  cadence?: { incomeHours: number; supplyHours: number; phaseHours?: number };
  /** Monotonic simulation time in hours since scenario start. Drives gameplay. */
  gameTimeHours: number;
  combatHours?: number;
  researchHours?: number;
  readonly startDate: string;
  /** Visual world clock anchor. It advances at real 1x even while servers are down. */
  visualEpochMs?: number;
  visualAnchorRealEpochMs?: number;
  visualUtcOffsetMinutes?: number;
  /** IANA timezone used by linked visual time, including daylight-saving changes. */
  visualTimeZone?: string;
  visualTimezoneLinked?: boolean;
  visualGeneration?: number;
}

export interface WorldWeather {
  mode: 'automatic' | 'forced-clear' | 'forced-rain';
  raining: boolean;
  scheduleDay: string;
  rainStartMinute: number;
  rainDurationMinutes: number;
}

export interface GameState {
  readonly version: number;
  readonly aircraftBalanceVersion?: 1;
  readonly seed: number;
  readonly scenarioId: string;
  readonly mode: 'campaign' | 'sandbox';
  readonly fogOfWar: boolean;
  readonly economyEnabled: boolean;

  clock: GameClock;
  /** Persistent real-time weather; automatic rain occurs once per UTC day for 1–2 hours. */
  weather?: WorldWeather;
  /** Fixed authoritative 10 Hz step number, used for sequencing and presentation effects. */
  simulationTick: number;

  /** Every country with territory, keyed by id. */
  countries: Record<number, CountryState>;
  combatRecords?: import('../combat/records').CampaignCombatRecords;
  /** Dense: province id -> owning country id (authority). */
  provinceOwners: Record<number, number>;
  /** Sparse: only provinces that have at least one building. */
  provinceBuildings: Record<number, ProvinceBuildings>;
  /** Sparse: province id -> ordered production queue. */
  productionQueues: Record<number, ProductionOrder[]>;
  /** Sparse: province id -> ordered building-construction queue. */
  constructionQueues: Record<number, ConstructionOrder[]>;
  /** Sparse: province id -> world-space point newly produced units march to. */
  rallyPoints: Record<number, { x: number; z: number }>;

  armies: Record<string, ArmyStack>;
  battles: Record<string, BattleState>;
  battleFronts: Record<string, BattleFrontState>;
  /** Permanent provincial production and local throughput. */
  provinceEconomies?: Record<number, ProvinceEconomy>;
  /** Domestic hourly production averaged at the start of this campaign day. */
  stockpileCapBaseline?: { day: number; average: Stockpile };
  /** Undirected-pair relation key "a:b" with a < b (absent = peace). */
  relations: Record<string, Relation>;
  /** Real timestamp of the current declaration, indexed like relations. */
  warStartedAtEpochMs?: Record<string, number>;
  aiSchedule?: Record<number, { strategyAtMs: number; lastStrategyAtMs?: number; economyAtMs: number }>;

  /**
   * Sparse: province id -> game-hour at which strike devastation lifts. While a
   * province is devastated, defending stacks have sharply reduced combat
   * strength but still must be fought. Additive optional field — pre-strike v2
   * saves default it to `{}` on load, no GAME_VERSION bump.
   */
  provinceDevastation?: Record<number, number>;

  /** Optional for compatibility with v2 snapshots created before diplomacy. */
  diplomacyMessages?: Record<string, DiplomacyMessage>;
  /** Optional for compatibility with v2 snapshots created before diplomacy. */
  diplomacyProposals?: Record<string, DiplomacyProposal>;
  treaties?: Record<string, Treaty>;
  treatyAiSchedule?: Record<number, { checkAt: number; offerAt: number }>;
  /** Optional additive field — absent on saves from before resource trading. */
  resourceTradeProposals?: Record<string, ResourceTradeProposal>;
  market?: MarketState;
  /** Shared monotonic id source for diplomacy and trade records. */
  nextDiplomacyId?: number;

  nextArmyId: number;
  nextBattleId: number;
  nextFrontId?: number;
  nextOrderId: number;
  nextEventId: number;
}

export function emptyStockpile(): Stockpile {
  return { funds: 0, manpower: 0, food: 0, stone: 0, metal: 0, oil: 0 };
}

export function relationKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export function relationOf(state: GameState, a: number, b: number): Relation {
  if (a === b) return 'peace';
  return state.relations[relationKey(a, b)] ?? 'peace';
}

export function setRelation(state: GameState, a: number, b: number, relation: Relation, now = Date.now()): void {
  if (a === b) return;
  const key = relationKey(a, b);
  const previous = state.relations[key];
  const wasAllied = relationOf(state, a, b) === 'allied';
  if (relation === 'peace') delete state.relations[key];
  else state.relations[key] = relation;
  if (relation === 'war') {
    const starts = state.warStartedAtEpochMs ??= {};
    if (previous !== 'war' || starts[key] === undefined) starts[key] = now;
    // `a` is the aggressor at every authoritative war-declaration call site.
    // An unclaimed defender starts planning immediately instead of remaining
    // inert for the rest of the war.
    const defender = state.countries[b];
    if (defender?.controller === 'neutral') defender.controller = 'ai';
    for (const proposal of Object.values(state.diplomacyProposals ?? {})) {
      if (proposal.status !== 'pending'
        || relationKey(proposal.fromCountryId, proposal.toCountryId) !== key) continue;
      proposal.status = 'withdrawn';
      proposal.resolvedAtTick = state.simulationTick;
    }
  } else if (state.warStartedAtEpochMs) {
    delete state.warStartedAtEpochMs[key];
  }
  // A trade offer only makes sense between allies — pull any still-pending
  // one the moment the alliance it depended on ends, so neither side is left
  // staring at an offer that can no longer be accepted.
  if (wasAllied && relation !== 'allied') {
    for (const proposal of Object.values(state.resourceTradeProposals ?? {})) {
      if (proposal.status !== 'pending'
        || relationKey(proposal.fromCountryId, proposal.toCountryId) !== key) continue;
      proposal.status = 'withdrawn';
      proposal.resolvedAtTick = state.simulationTick;
    }
  }
}

/**
 * Serialize to a plain JSON string. Because `GameState` is already plain data
 * this is a thin wrapper, but keeping it explicit documents the contract
 * and gives one place to add a schema/version migration later.
 */
export function serializeGameState(state: GameState): string {
  return JSON.stringify(state);
}

/** Trusted runtime state is already plain data; validation belongs to restore. */
export function cloneGameState(state: GameState): GameState { return structuredClone(state); }
