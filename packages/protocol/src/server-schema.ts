import { PROTOCOL_VERSION } from './version';
import { SIMULATION_SPEED_TRACKS } from '../../../src/game/session/simulation-speeds';
import { technologyLevelCap, TECHNOLOGY_BRANCHES, TECHNOLOGY_MAX_LEVEL, UNIT_TECHNOLOGY_BRANCHES, type TechnologyBranch } from '../../../src/game/technology-branches';
import { BUILDING_IDS, BUILDING_MAX_LEVEL } from '../../../src/game/building-ids';
import { marketFillSchema, marketOrderSchema, marketPricesSchema } from '../../../src/game/economy/market-schema';
import { MARKET_HISTORY_SIZE } from '../../../src/game/economy/market-rules';
import { treatyQuotesSchema, treatySchema } from '../../../src/game/treaty-schema';
import { z } from 'zod';
import type { ServerMessage } from './server-messages';

const finite = z.number().finite();
const nonnegative = finite.nonnegative();
const integer = z.number().int().nonnegative();
const countryPower = z.object({ total: integer, military: integer, territory: integer, economy: integer });
const technologyLevel = integer.min(1).max(TECHNOLOGY_MAX_LEVEL);
const branchLevel = (branch: TechnologyBranch, minimum = 0) => integer.min(minimum).max(technologyLevelCap(branch));
const point = z.object({ x: finite, z: finite });
const buildingId = z.enum(BUILDING_IDS);
const stockpile = z.object({ funds: finite, manpower: finite, food: finite, stone: finite, metal: finite, oil: finite });
const profile = z.object({ soft: nonnegative, light: nonnegative, heavy: nonnegative, ship: nonnegative.optional(), submarine: nonnegative.optional(), aircraft: nonnegative.optional() });
const country = z.object({
  id: integer, name: z.string(), username: z.string().optional(), color: z.string(),
  controller: z.enum(['player', 'ai', 'neutral']),
  territory: z.object({ controlled: integer, homeland: integer, retained: integer, rank: integer.positive().nullable(),
    capital: z.object({ name: z.string().optional(), controlled: z.boolean() }).optional(), locate: point.optional() }).optional(),
  power: countryPower.optional(),
  combatRecord: z.object({ kills: integer, deaths: integer }).optional(),
});
const buildings = z.object({
  barracks: integer.max(BUILDING_MAX_LEVEL), tankPlant: integer.max(BUILDING_MAX_LEVEL), ordnance: integer.max(BUILDING_MAX_LEVEL), missileSite: integer.max(BUILDING_MAX_LEVEL),
  industry: integer.max(BUILDING_MAX_LEVEL).optional(), recruitmentOffice: integer.max(BUILDING_MAX_LEVEL).optional(), fort: integer.max(BUILDING_MAX_LEVEL).optional(), shipyard: integer.max(BUILDING_MAX_LEVEL).optional(), airbase: integer.max(3).optional(),
  aircraftFactory: integer.max(BUILDING_MAX_LEVEL).optional(),
});
const queue = z.object({ id: z.string(), ownerCountryId: integer, progressWork: nonnegative.optional(), totalWork: finite.positive().optional(), progressHours: nonnegative.optional(), totalHours: finite.positive().optional(), targetTier: integer.optional(), workRate: nonnegative.optional() });
const unitQueue = queue.extend({ unitTypeId: z.string() });
const buildingQueue = queue.extend({ buildingId, targetTier: integer.max(BUILDING_MAX_LEVEL).optional() });
const record = <T extends z.ZodType>(schema: T) => z.record(z.string(), schema);
const combatRateModifiers = z.object({
  frontageUsed: integer, frontageLimit: integer, coordination: nonnegative,
  stanceOutput: nonnegative, supply: nonnegative,
  protection: nonnegative, terrain: nonnegative, devastation: nonnegative, fortification: nonnegative,
});
const army = point.extend({ queuedOrders: z.array(z.discriminatedUnion('kind', [point.extend({kind:z.literal('move')}),
  point.extend({kind:z.literal('attackProvince'),provinceId:z.number().int().nonnegative()}),
  z.object({kind:z.literal('attackArmy'),targetArmyId:z.string().min(1)})])).max(32).optional(), queuedOrderError: z.string().nullable().optional(),
  upgradeQuote: z.object({key:z.string(),entries:z.array(z.object({typeId:z.string(),targetTypeId:z.string(),count:integer.positive()})),cost:stockpile.partial(),totalHours:nonnegative,canStart:z.boolean(),reason:z.string().optional()}).optional(),
  upgrade: z.object({remainingHours:nonnegative,totalHours:finite.positive()}).nullable().optional(),
  id: z.string(), name: z.string(), ownerCountryId: integer, ownerName: z.string(), ownerColor: z.string(), own: z.boolean(),
  contact: z.enum(['contact', 'visible']), status: z.enum(['idle', 'moving', 'engaged', 'retreating', 'embarking', 'atSea', 'disembarking', 'unknown']),
  air: z.object({ homeProvinceId: integer.optional(), homeName: z.string().optional(), home: point.optional(), radius: nonnegative, mission: z.string().optional(),
    patrolCenter: point.optional(), repeat: z.boolean().optional(), refuelRemaining: nonnegative.optional(),
    pendingMission: z.union([
      z.object({ kind: z.enum(['transfer', 'return', 'divert']), provinceId: integer }),
      z.object({ kind: z.literal('attack'), targetArmyId: z.string(), repeat: z.boolean() }),
      z.object({ kind: z.literal('patrol'), center: point }),
    ]).optional(),
    pendingGroundOrder: point.optional(),
    refuelTotal: nonnegative.optional(), lastError: z.string().optional() }).optional(),
  vision: z.object({ inner: nonnegative, outer: nonnegative }).optional(),
  graphNodeId: integer.optional(),
  contactTypeCount: integer.optional(),
  composition: z.object({ unitCount: integer, health: nonnegative.max(1),
    hp: nonnegative, maxHp: nonnegative,
    stance: z.enum(['attack', 'attack-defend', 'defend', 'defend-retreat', 'retreat']), inSupply: z.boolean(), speed: nonnegative,
    groups: z.array(z.object({ typeId: z.string(), count: integer, health: nonnegative.max(1), truck: z.literal(true).optional() })),
    domain: z.enum(['land', 'naval', 'air']).optional(),
    airMode: z.enum(['grounded', 'airborne', 'truck']).optional(),
    airDefensePerPass: nonnegative.optional(),
    antiAirRange: nonnegative.optional(),
    combatProfile: z.object({ attack: profile, defense: profile }).optional(),
    transport: z.object({ kind: z.literal('transport'), level: branchLevel('navy', 1), shipCount: integer,
      hp: nonnegative, maxHp: nonnegative, health: nonnegative.max(1),
      cargo: z.array(z.object({ typeId: z.string(), shipCount: integer, health: nonnegative.max(1) })) }).nullable().optional(),
  }).nullable(),
  moveOrder: point.nullable(), moveRoute: z.array(point).optional(),
  moveRoadRoute: z.array(z.object({ edgeId: integer, from: integer, to: integer, startDistance: nonnegative, endDistance: nonnegative.optional() })).optional(),
  moveIntent: z.enum(['move', 'attack']).optional(),
  arrival: z.object({ remainingMs: nonnegative, sampledAtEpochMs: finite, travelRemainingMs: nonnegative.optional() }).optional(),
  movementDelay: z.object({
    orderSerial: integer.optional(), destinationProvinceId: z.number().int().min(-1).optional(), unavailable: z.string().optional(),
    wait: z.object({ scheduledAtEpochMs: integer, resumeAtEpochMs: integer }).optional(),
  }).optional(),
  motion: z.object({ targetX: finite, targetZ: finite, durationMs: nonnegative, progress: nonnegative.max(1).optional(), route: z.array(point).optional(), sampledAtEpochMs: finite.optional(), generation: integer.optional() }).optional(),
  navalPhase: z.object({ kind: z.enum(['embarking', 'disembarking']), durationMs: nonnegative,
    remainingMs: nonnegative, sampledAtEpochMs: finite }).optional(),
  supply: z.object({ capacity: nonnegative, current: nonnegative, connected: z.boolean(), refillMultiplier: nonnegative.max(1), shortfalls: z.array(z.enum(['funds', 'food', 'metal', 'oil'])), effectiveness: nonnegative.max(1), depletionPerHour: nonnegative }).optional(),
  suspendedOrder: point.extend({ intent: z.enum(['move', 'attack']) }).nullable().optional(),
  battleFronts: z.array(z.object({ id: z.string(), directionNodeId: integer, role: z.enum(['attack', 'defense']),
    friendlyHp: nonnegative, friendlyBaselineHp: nonnegative, enemyHp: nonnegative, enemyBaselineHp: nonnegative,
    reinforcementCount: integer, outgoingDamagePerGameHour: nonnegative, incomingDamagePerGameHour: nonnegative,
    friendlyCasualties: nonnegative, enemyCasualties: nonnegative,
    estimatedGameHours: nonnegative.nullable(), estimatedRealSeconds: nonnegative.nullable(),
    friendlyModifiers: combatRateModifiers, enemyModifiers: combatRateModifiers })).optional(),
  legalRetreatExits: z.array(point.extend({ firstNodeId: integer, destinationProvinceId: integer, bearing: z.string().optional() })).optional(),
  artillery: z.object({
    range: nonnegative, targetArmyId: z.string().nullable(), manualTarget: z.boolean(),
    outgoingDamagePerGameHour: nonnegative.optional(),
  }).nullable().optional(),
});
const timeline = z.object({ elapsedSeconds: nonnegative, speed: finite.min(1).max(10_000),
  speeds: z.record(z.enum(SIMULATION_SPEED_TRACKS), finite.min(1).max(10_000)).optional(),
  sampledAtEpochMs: finite, generation: integer });
const ownCountry = z.object({ id: integer, name: z.string(), color: z.string(), controller: z.enum(['player', 'ai', 'neutral']),
  power: countryPower.optional(),
  stockpile, stockpileCap: stockpile.optional(), income: stockpile, industryCapacity: nonnegative, warheads: nonnegative.optional(),
  marketReserved: stockpile.optional(),
  technologies: z.object({
    infantry: branchLevel('infantry', 1), militia: branchLevel('militia').optional(), navy: branchLevel('navy'),
    armoredCar: branchLevel('armoredCar', 1), artillery: branchLevel('artillery', 1), lightTank: branchLevel('lightTank', 1),
    mediumTank: branchLevel('mediumTank', 1), heavyTank: branchLevel('heavyTank', 1),
    battleship: branchLevel('battleship').optional(), destroyer: branchLevel('destroyer').optional(), submarine: branchLevel('submarine').optional(),
    antiAir: branchLevel('antiAir').optional(), cruiser: branchLevel('cruiser').optional(),
    lightFighter: branchLevel('lightFighter').optional(), mediumBomber: branchLevel('mediumBomber').optional(),
    heavyBomber: branchLevel('heavyBomber').optional(), navalBomber: branchLevel('navalBomber').optional(),
  }).optional(),
  researchSlots: z.array(z.object({
    branch: z.enum(TECHNOLOGY_BRANCHES), targetLevel: technologyLevel,
    progressHours: nonnegative, totalHours: finite.positive(), legacyFleetUnlock: z.boolean().optional(),
    legacyGroundUnlock: z.enum(['armored', 'hybrid']).optional(),
    legacyUnitUnlock: z.enum(['militia', 'submarine']).optional(),
  }).refine(research => research.targetLevel <= technologyLevelCap(research.branch), 'Research level exceeds the branch cap.').nullable()).max(2).optional(),
  upkeep: stockpile.optional(), netIncome: stockpile.optional(), coverage: z.record(z.string(), nonnegative).optional(),
  reserveHours: z.record(z.string(), nonnegative.nullable()).optional(), shortages: z.record(z.string(), z.object({ severity: nonnegative, notifiedThreshold: nonnegative })).optional() });
const diplomacyMessage = z.object({ id: z.string(), fromCountryId: integer, toCountryId: integer, body: z.string(), sentAtTick: integer });
const diplomacyProposal = z.object({ id: z.string(), fromCountryId: integer, toCountryId: integer,
  kind: z.enum(['alliance', 'peace']), status: z.enum(['pending', 'accepted', 'declined', 'withdrawn']),
  createdAtTick: integer, resolvedAtTick: integer.optional() });
const tradeLeg = z.object({ resource: z.enum(['funds', 'manpower', 'food', 'stone', 'metal', 'oil']), amount: nonnegative });
const resourceTradeProposal = z.object({ id: z.string(), fromCountryId: integer, toCountryId: integer,
  offer: tradeLeg, request: tradeLeg, status: z.enum(['pending', 'accepted', 'declined', 'withdrawn']),
  createdAtTick: integer, resolvedAtTick: integer.optional() });
const weather = z.object({ mode: z.enum(['automatic', 'forced-clear', 'forced-rain']), raining: z.boolean(),
  scheduleDay: z.string(), rainStartMinute: integer.max(1439), rainDurationMinutes: integer.min(60).max(120) });
export const projectionSchema = z.object({ simulationTick: integer, timeline: timeline.optional(), viewerCountryId: integer,
  visionCountryIds: z.array(integer).nullable().optional(),
  startCamera: point.extend({ distance: finite.positive() }), countries: record(country), provinceOwners: record(integer),
  campaignProfile: z.object({ landProvinces: integer, rankedCountries: integer, combatStartedAtTick: integer.optional() }).optional(),
  provinceBuildings: record(buildings), provinceBuildingCounts: record(integer).optional(), provinceActions: record(z.object({
    production: z.array(z.object({ unitTypeId: z.string(), available: z.boolean(), affordable: z.boolean(),
      reason: z.string().optional(), workRate: nonnegative.optional() })),
    construction: z.array(z.object({ buildingId, available: z.boolean(), affordable: z.boolean(), targetTier: integer.optional(), reason: z.string().optional() })),
    constructionWorkRate: nonnegative.optional(),
    canSetRally: z.boolean(), rallyReason: z.string().optional(), occupied: z.boolean(),
  })), productionQueues: record(z.array(unitQueue)), constructionQueues: record(z.array(buildingQueue)),
  rallyPoints: record(point.extend({ route: z.array(point).optional() })), armies: record(army),
  provinceEconomies: record(z.object({
    resource: z.enum(['food', 'stone', 'metal', 'oil']), amount: nonnegative, funds: nonnegative, manpower: nonnegative,
  })).optional(),
  ownCountry: ownCountry.nullable(), relations: record(z.enum(['peace', 'allied', 'war'])),
  weather: weather.optional(),
  diplomacy: z.object({ messages: z.array(diplomacyMessage), proposals: z.array(diplomacyProposal), tradeProposals: z.array(resourceTradeProposal),
    treaties: z.array(treatySchema).optional(), treatyQuotes: record(treatyQuotesSchema).optional() }).optional(),
  marketOrders: record(marketOrderSchema.extend({ fillable: integer })).optional(),
  marketSummary: z.object({ prices: marketPricesSchema, history: z.array(marketFillSchema).max(MARKET_HISTORY_SIZE) }).optional() });
const collectionSchemas = projectionSchema.pick({ countries: true, provinceOwners: true, provinceBuildings: true, provinceBuildingCounts: true, provinceActions: true,
  productionQueues: true, constructionQueues: true, rallyPoints: true, armies: true, provinceEconomies: true, relations: true, marketOrders: true });
const delta = z.object({ changed: projectionSchema.pick({ simulationTick: true, timeline: true, viewerCountryId: true, visionCountryIds: true, startCamera: true, ownCountry: true, weather: true, diplomacy: true, marketSummary: true, campaignProfile: true }).partial(),
  upserts: collectionSchemas.partial(), removals: z.object(Object.fromEntries(Object.keys(collectionSchemas.shape).map((key) => [key, z.array(z.string()).optional()]))),
  redactions: z.array(z.string()) });
const cost = stockpile.partial();
const catalogs = z.object({ units: z.array(z.object({ id: z.string(), baseId: z.string(), level: technologyLevel, technology: z.enum(UNIT_TECHNOLOGY_BRANCHES), name: z.string(), category: z.enum(['infantry', 'recon', 'armor', 'artillery', 'naval', 'air']),
  domain: z.enum(['land','naval','air']).optional(), camouflageLevel: integer.max(8).optional(), revealLevel: integer.max(8).optional(), armorClass: z.enum(['soft', 'light', 'heavy', 'ship', 'submarine', 'aircraft']), icon: z.string(), maxHp: finite.positive(), speed: nonnegative, attack: profile, defense: profile,
  visionOuter: nonnegative, visionInner: nonnegative, engagementRange: nonnegative, airDefense: nonnegative.optional(), airRange: nonnegative.optional(), airDamage: nonnegative.optional(), operationalRadius: nonnegative.optional(), buildCost: cost, buildWork: finite.positive(), upkeep: z.record(z.string(), nonnegative), cost, buildTimeHours: finite.positive(), requiredBuilding: buildingId, stackPriority: finite })
  .refine(unit => unit.level <= technologyLevelCap(unit.technology), 'Unit level exceeds the branch cap.')),
  buildings: z.array(z.object({ id: buildingId, label: z.string(), kind: z.enum(['military', 'industry', 'recruitment', 'fortification']), tiers: z.array(z.unknown()), cost, buildWork: finite.positive(), buildTimeHours: finite.positive() })) });
const eventBase = { id: z.string(), message: z.string().optional() };
const locatedEvent = { ...eventBase, x: finite, z: finite };
const combatCountries = { attacker: integer, defender: integer };
const event = z.discriminatedUnion('kind', [
  z.object({ ...locatedEvent, kind: z.literal('unitCompleted'), ownerCountryId: integer, provinceId: integer, unitTypeId: z.string(), armyId: z.string() }),
  z.object({ ...locatedEvent, kind: z.literal('buildingCompleted'), ownerCountryId: integer, provinceId: integer, buildingId }),
  z.object({ ...locatedEvent, kind: z.literal('capture'), provinceId: integer, fromCountryId: integer, toCountryId: integer, liberatedByCountryId: integer.optional() }),
  ...(['engaged', 'combatPulse', 'retreat', 'battleEnded'] as const).map((kind) =>
    z.object({ ...locatedEvent, ...combatCountries, kind: z.literal(kind), battleId: z.string(), frontId: z.string() })),
  z.object({ ...locatedEvent, ...combatCountries, kind: z.literal('reinforced'), battleId: z.string(), frontId: z.string(), armyId: z.string() }),
  z.object({ ...locatedEvent, ...combatCountries, kind: z.literal('destroyed'), armyId: z.string(), battleId: z.string().optional(), frontId: z.string().optional() }),
  z.object({ ...locatedEvent, ...combatCountries, kind: z.literal('bombardment'), armyId: z.string(), targetArmyId: z.string(), weapon: z.enum(['air', 'antiAir']).optional() }),
  z.object({ ...locatedEvent, ...combatCountries, kind: z.literal('airEmergency'), armyId: z.string(),
    action: z.enum(['diverted', 'crashed', 'evacuated', 'lost']) }),
  z.object({ ...locatedEvent, ...combatCountries, kind: z.literal('strike'), provinceId: integer }),
]);
const clock = z.object({
  gameStartedAtEpochMs: finite, gameEpochMs: finite, campaignElapsedSeconds: nonnegative.default(0),
  serverEpochMs: finite, speed: z.literal(1), generation: integer,
  utcOffsetMinutes: z.number().int().min(-840).max(840), timezoneLinked: z.boolean().default(false),
  timeZone: z.string().min(1).max(100).optional(),
});
export const serverMessageSchema: z.ZodType<ServerMessage> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), gameId: z.string(), gameVersion: z.string(), protocolVersion: z.literal(PROTOCOL_VERSION), capabilities: z.array(z.string()),
    world: z.object({ version: z.string(), hash: z.string().regex(/^[a-f0-9]{64}$/), assetBaseUrl: z.url(),
      artifactHashes: record(z.string().regex(/^[a-f0-9]{64}$/)) }), countryId: integer, debugEnabled: z.boolean(), debugUnlockAvailable: z.boolean().optional() }),
  z.object({ type: z.literal('baseline'), revision: integer, state: projectionSchema, catalogs, clock }),
  z.object({ type: z.literal('delta'), fromRevision: integer, revision: integer, delta, events: z.array(event) }),
  z.object({ type: z.literal('clockSync'), clock }),
  z.object({
    type: z.literal('commandAck'), commandId: z.string(), ok: z.boolean(), appliedRevision: integer.optional(),
    armyId: z.string().optional(), reason: z.string().optional(), requiredWarCountryIds: z.array(integer).optional(),
    armyResults: z.array(z.object({ armyId: z.string(), ok: z.boolean(), reason: z.string().optional() })).optional(),
    delayBatch: z.object({ id: z.string(), status: z.enum(['staged', 'complete']) }).optional(),
  }),
  z.object({ type: z.literal('event'), event }),
  z.object({ type: z.literal('pong'), sentAt: finite, serverEpochMs: finite }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string(), retryable: z.boolean().optional() }),
  z.object({ type: z.literal('devDebugAccess'), enabled: z.boolean(), message: z.string() }),
  z.object({ type: z.literal('devSimSpeed'), multiplier: finite.min(1).max(10_000), devControlsEnabled: z.boolean() }),
  z.object({ type: z.literal('devDiagnostics'), requestedSpeed: finite.min(1).max(10_000), effectiveSpeed: nonnegative,
    pendingSimulationSeconds: nonnegative, lastPumpSteps: integer, lastPumpMilliseconds: nonnegative,
    overloaded: z.boolean(), devControlsEnabled: z.boolean() }),
  z.object({ type: z.literal('devCheatResult'), action: z.enum(['build', 'spawn', 'resource']),
    ok: z.boolean(), message: z.string() }),
]);
