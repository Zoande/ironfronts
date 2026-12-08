import type { SimulationSpeeds } from '../../../src/game/session/simulation-speeds';
import type { BuildingId } from '../../../src/game/building-ids';
import type { ProvinceBuildings } from '../../../src/game/state/game-state';
import type { MarketFill, MarketOrder, MarketResource } from '../../../src/game/economy/market-rules';
import type { Treaty, TreatyQuotes } from '../../../src/game/treaty-rules';
import type { CombatRecord } from '../../../src/game/combat/records';

export interface CountryTerritory {
  controlled: number;
  homeland: number;
  retained: number;
  rank: number | null;
  capital?: { name?: string; controlled: boolean };
  locate?: { x: number; z: number };
}

export interface CampaignProfileContext {
  landProvinces: number;
  rankedCountries: number;
  combatStartedAtTick?: number;
}

export interface PublicCountry {
  id: number;
  name: string;
  username?: string;
  color: string;
  controller: 'player' | 'ai' | 'neutral';
  territory?: CountryTerritory;
  power?: CountryPower;
  combatRecord?: CombatRecord;
}

export type MarketOfferView = MarketOrder & { fillable: number };

export interface DiplomacyMessage {
  id: string;
  fromCountryId: number;
  toCountryId: number;
  body: string;
  sentAtTick: number;
}

export interface DiplomacyProposal {
  id: string;
  fromCountryId: number;
  toCountryId: number;
  kind: 'alliance' | 'peace';
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn';
  createdAtTick: number;
  resolvedAtTick?: number;
}

export interface TradeLeg {
  resource: 'funds' | 'manpower' | 'food' | 'stone' | 'metal' | 'oil';
  amount: number;
}

export interface ResourceTradeProposal {
  id: string;
  fromCountryId: number;
  toCountryId: number;
  offer: TradeLeg;
  request: TradeLeg;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn';
  createdAtTick: number;
  resolvedAtTick?: number;
}

export interface CountryPower {
  total: number;
  military: number;
  territory: number;
  economy: number;
}

export interface CombatRateModifiers {
  frontageUsed: number;
  frontageLimit: number;
  coordination: number;
  stanceOutput: number;
  supply: number;
  protection: number;
  terrain: number;
  devastation: number;
  fortification: number;
}

export type QueuedArmyOrder =
  | { kind: 'move'; x: number; z: number }
  | { kind: 'attackProvince'; provinceId: number; x: number; z: number }
  | { kind: 'attackArmy'; targetArmyId: string };

export interface ArmyUpgradeQuote {
  key: string;
  entries: Array<{ typeId: string; targetTypeId: string; count: number }>;
  cost: Partial<Record<'funds' | 'manpower' | 'food' | 'stone' | 'metal' | 'oil', number>>;
  totalHours: number; canStart: boolean; reason?: string;
}
export interface ProjectedArmy {
  upgradeQuote?: ArmyUpgradeQuote;
  upgrade?: { remainingHours: number; totalHours: number } | null;
  queuedOrders?: QueuedArmyOrder[];
  queuedOrderError?: string | null;
  id: string;
  name: string;
  ownerCountryId: number;
  ownerName: string;
  ownerColor: string;
  x: number;
  z: number;
  own: boolean;
  contact: 'contact' | 'visible';
  air?: { homeProvinceId?: number; homeName?: string; home?: { x: number; z: number }; radius: number; mission?: string;
    pendingMission?: { kind: 'transfer' | 'return' | 'divert'; provinceId: number }
      | { kind: 'attack'; targetArmyId: string; repeat: boolean }
      | { kind: 'patrol'; center: { x: number; z: number } };
    pendingGroundOrder?: { x: number; z: number };
    patrolCenter?: { x: number; z: number }; repeat?: boolean; refuelRemaining?: number; refuelTotal?: number; lastError?: string };
  /** Detection radii projected only for forces that share the viewer's vision. */
  vision?: { inner: number; outer: number };
  status: string;
  /** Current road-graph node. Own armies only (server projection fills it);
   *  the client needs it to tell whether the stack is actually on a deposit's
   *  access node before offering Extract. */
  graphNodeId?: number;
  /** Number of detectable troop types, available for unidentified contacts. */
  contactTypeCount?: number;
  composition: null | {
    unitCount: number;
    health: number;
    hp: number;
    maxHp: number;
    /** Combat posture; see game/units/army.ts ArmyStance. */
    stance: 'attack' | 'attack-defend' | 'defend' | 'defend-retreat' | 'retreat';
    /** Within reach of the owner's own territory. */
    inSupply: boolean;
    speed: number;
    groups: ReadonlyArray<{ typeId: string; count: number; health: number; truck?: true }>;
    /** Combat/movement domain of the currently manifested unit. */
    domain?: 'land' | 'naval' | 'air';
    airMode?: 'grounded' | 'airborne' | 'truck';
    airDefensePerPass?: number;
    antiAirRange?: number;
    combatProfile?: {
      attack: { soft: number; light: number; heavy: number; ship?: number; submarine?: number; aircraft?: number };
      defense: { soft: number; light: number; heavy: number; ship?: number; submarine?: number; aircraft?: number };
    };
    transport?: {
      kind: 'transport'; level: number; shipCount: number; hp: number; maxHp: number; health: number;
      cargo: ReadonlyArray<{ typeId: string; shipCount: number; health: number }>;
    } | null;
  };
  moveOrder: { x: number; z: number } | null;
  /** Remaining planned route for an own army's active or suspended order,
   *  from its authoritative position to the planned endpoint. */
  moveRoute?: ReadonlyArray<{ x: number; z: number }>;
  /** Compact canonical route; the client expands stable edges from its verified world package. */
  moveRoadRoute?: ReadonlyArray<{
    edgeId: number; from: number; to: number; startDistance: number; endDistance?: number;
  }>;
  moveIntent?: 'move' | 'attack';
  /** Full authoritative wall-clock estimate to the final order destination. */
  arrival?: { remainingMs: number; sampledAtEpochMs: number; travelRemainingMs?: number };
  /** Private to the order's owner, even when the army is visible to an ally. */
  movementDelay?: {
    orderSerial?: number;
    destinationProvinceId?: number;
    unavailable?: string;
    wait?: { scheduledAtEpochMs: number; resumeAtEpochMs: number };
  };
  /** Next authoritative movement waypoint and wall-clock time remaining. */
  motion?: {
    targetX: number; targetZ: number; durationMs: number;
    /** 0..1 progress through the current road/sea edge at sample time. */
    progress?: number;
    /** Remaining authoritative road polyline, beginning at the sampled position. */
    route?: ReadonlyArray<{ x: number; z: number }>;
    sampledAtEpochMs?: number; generation?: number;
  };
  /** Authoritative timed port phase. The normal motion projection resumes
   * while the army is at sea. */
  navalPhase?: {
    kind: 'embarking' | 'disembarking';
    durationMs: number; remainingMs: number; sampledAtEpochMs: number;
  };
  supply?: {
    capacity: number;
    current: number;
    connected: boolean;
    refillMultiplier: number;
    shortfalls: ReadonlyArray<'funds' | 'food' | 'metal' | 'oil'>;
    effectiveness: number;
    depletionPerHour: number;
  };
  suspendedOrder?: { x: number; z: number; intent: 'move' | 'attack' } | null;
  battleFronts?: ReadonlyArray<{
    id: string;
    directionNodeId: number;
    role: 'attack' | 'defense';
    friendlyHp: number;
    friendlyBaselineHp: number;
    enemyHp: number;
    enemyBaselineHp: number;
    reinforcementCount: number;
    outgoingDamagePerGameHour: number;
    incomingDamagePerGameHour: number;
    friendlyCasualties: number;
    enemyCasualties: number;
    estimatedGameHours: number | null;
    estimatedRealSeconds: number | null;
    friendlyModifiers: CombatRateModifiers;
    enemyModifiers: CombatRateModifiers;
  }>;
  legalRetreatExits?: ReadonlyArray<{
    firstNodeId: number; destinationProvinceId: number; x: number; z: number;
    /** 8-point compass label for the withdrawal direction (server-computed). */
    bearing?: string;
  }>;
  artillery?: {
    range: number;
    targetArmyId: string | null;
    manualTarget: boolean;
    outgoingDamagePerGameHour?: number;
  } | null;
}

export interface ProvinceDailyProduction {
  resource: 'food' | 'stone' | 'metal' | 'oil';
  amount: number;
  funds: number;
  manpower: number;
}

export interface PlayerProjection {
  /** Countries providing full territorial vision. Null means fog is disabled. */
  visionCountryIds?: number[] | null;
  simulationTick: number;
  timeline?: { elapsedSeconds: number; speed: number; speeds?: SimulationSpeeds; sampledAtEpochMs: number; generation: number };
  viewerCountryId: number;
  startCamera: { x: number; z: number; distance: number };
  countries: Record<number, PublicCountry>;
  campaignProfile?: CampaignProfileContext;
  provinceOwners: Record<number, number>;
  /** Full building details, present at owned provinces and in close recon range. */
  provinceBuildings: Record<number, ProvinceBuildings>;
  /** Public count of completed buildings. Missing entries have zero buildings. */
  provinceBuildingCounts?: Record<number, number>;
  provinceActions: Record<number, {
    production: ReadonlyArray<{ unitTypeId: string; available: boolean; affordable: boolean; reason?: string; workRate?: number }>;
    construction: ReadonlyArray<{ buildingId: BuildingId; available: boolean; affordable: boolean; targetTier?: number; reason?: string }>;
    constructionWorkRate?: number;
    canSetRally: boolean;
    rallyReason?: string;
    /** Held by someone other than its original owner — produces less (see
     *  game/economy.ts's OCCUPIED_INCOME_MULTIPLIER). */
    occupied: boolean;
  }>;
  productionQueues: Record<number, unknown[]>;
  constructionQueues: Record<number, unknown[]>;
  // `route` is the server-derived road polyline from the province's node to the
  // rally point — the same planner a produced unit will actually walk. Derived
  // per projection, not persisted; absent until the graph resolves one.
  rallyPoints: Record<number, { x: number; z: number; route?: Array<{ x: number; z: number }> }>;
  armies: Record<string, ProjectedArmy>;
  provinceEconomies?: Record<number, ProvinceDailyProduction>;
  ownCountry: null | Record<string, unknown>;
  relations: Record<string, 'peace' | 'allied' | 'war'>;
  weather?: { mode: 'automatic' | 'forced-clear' | 'forced-rain'; raining: boolean;
    scheduleDay: string; rainStartMinute: number; rainDurationMinutes: number };
  diplomacy?: {
    messages: DiplomacyMessage[];
    proposals: DiplomacyProposal[];
    tradeProposals: ResourceTradeProposal[];
    treaties?: Treaty[];
    treatyQuotes?: Record<number, TreatyQuotes>;
  };
  marketOrders?: Record<string, MarketOfferView>;
  marketSummary?: { prices: Partial<Record<MarketResource, number>>; history: MarketFill[] };
  /** Set once the campaign is decided from the viewer's point of view. */
}

/**
 * Sparse visual-world-clock sample. Clients advance it at one second per real
 * second. Campaign elapsed time is carried separately for the day counter.
 */
export interface GameClockSync {
  gameStartedAtEpochMs: number;
  gameEpochMs: number;
  campaignElapsedSeconds?: number;
  speed: number;
  generation: number;
  serverEpochMs: number;
  utcOffsetMinutes: number;
  timezoneLinked?: boolean;
  timeZone?: string;
}

export interface PresentationCatalogs {
  units: ReadonlyArray<Record<string, unknown>>;
  buildings: ReadonlyArray<Record<string, unknown>>;
}

export interface WorldDescriptor {
  artifactHashes: Record<string, string>;
  version: string;
  hash: string;
  assetBaseUrl: string;
}

export type ProjectionCollection = 'countries' | 'provinceOwners' | 'provinceBuildings' | 'provinceBuildingCounts' | 'provinceEconomies' | 'provinceActions' | 'productionQueues' | 'constructionQueues' | 'rallyPoints' | 'armies' | 'relations' | 'marketOrders';
export type ProjectionDelta = {
  changed: Partial<Omit<PlayerProjection, ProjectionCollection>>;
  upserts: Partial<{ [K in ProjectionCollection]: Record<string, unknown> }>;
  removals: Partial<Record<ProjectionCollection, string[]>>;
  redactions: string[];
};
