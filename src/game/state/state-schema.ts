import { z } from 'zod';
import { STARTING_COUNTRY_REPUTATION, type GameState, type ResearchState } from './game-state';
import { INITIAL_GAME_EPOCH_MS } from '../time';
import { baseUnitId, legacyAircraftMaxHp, legacyTrainingCost, retiredUnitLevel, UNIT_TYPE_BY_ID, unitLevelCap, unitMaxHpAtLevel, unitType } from '../units/unit-catalog';
import { inferLegacyTechnologyLevels, legacyResearchCovers, scaledTechnologyCost, technologyCost } from '../technology';
import { STARTING_TRANSPORT_LEVEL } from '../technology-branches';
import { technologyLevelCap, TECHNOLOGY_BRANCHES } from '../technology-branches';
import { BUILDING_IDS, BUILDING_MAX_LEVEL, FACILITY_IDS } from '../building-ids';
import { migrateBuildingTiers } from './building-migration';
import { createTransportManifestation, migrateTransportLevel, transportType } from '../naval/transport';
import { MAX_ARMY_WAIT_MS } from '../movement/delay-schedule';
import { ensureArmyNameOrigin, SUPPLY_CAPACITY_PER_UNIT, type ArmyStack } from '../units/army';
import { rebuildMarketReservations } from '../economy/market';
import { marketFillSchema, marketOrderSchema, marketPricesSchema } from '../economy/market-schema';
import { MARKET_HISTORY_SIZE } from '../economy/market-rules';
import { treatySchema } from '../treaty-schema';
import { migrateLegacyTreaties } from '../diplomacy/treaties';
import { normalizeDiplomacySequence } from '../diplomacy';

const number = z.number().finite();
const positive = number.nonnegative();
const id = z.number().int().nonnegative();
const record = <T extends z.ZodType>(schema: T) => z.record(z.string(), schema);
const point = z.object({ x: number, z: number });
const airMission = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['transfer', 'return', 'divert']), provinceId: id }),
  z.object({ kind: z.literal('attack'), targetArmyId: z.string().min(1), repeat: z.boolean() }),
  z.object({ kind: z.literal('patrol'), center: point }),
]);
const resourceKey = z.enum(['funds', 'manpower', 'food', 'stone', 'metal', 'oil']);
const stockpile = z.object({ funds: positive, manpower: positive, food: positive, stone: positive, metal: positive, oil: positive });
const signedStockpile = z.object({ funds: number, manpower: number, food: number, stone: number, metal: number, oil: number });
const legacyEngineer = /^engineer(?:-l[2-8])?$/;
const unit = z.string().refine(value => UNIT_TYPE_BY_ID.has(value)
  || legacyEngineer.test(value) || retiredUnitLevel(value) !== undefined, 'Unknown unit type');
function infantryForLegacyEngineer(id: string): string {
  return legacyEngineer.test(id) ? id.replace('engineer', 'infantry') : id;
}

function savedUnitLevel(id: string): number {
  return UNIT_TYPE_BY_ID.get(id)?.level ?? retiredUnitLevel(id) ?? 1;
}

function activeUnitId(id: string): string {
  const resolvedId = infantryForLegacyEngineer(id);
  if (retiredUnitLevel(resolvedId) === undefined) return resolvedId;
  const family = baseUnitId(resolvedId);
  return `${family}-l${unitLevelCap(family)}`;
}

function savedGroupMaxHp(id: string, previousAircraftBalance: boolean): number {
  const resolvedId = infantryForLegacyEngineer(id);
  const family = baseUnitId(resolvedId);
  const level = savedUnitLevel(resolvedId);
  if (previousAircraftBalance) {
    const aircraftHp = legacyAircraftMaxHp(family, level);
    if (aircraftHp !== undefined) return aircraftHp;
  }
  return unitMaxHpAtLevel(family, level)! * (resolvedId === id ? 1 : 0.8);
}
const building = z.enum([...BUILDING_IDS, 'fields', 'quarry', 'mine', 'oilPump']);
const order = z.object({ path: z.array(id), destX: number, destZ: number, intent: z.enum(['move', 'attack']), edgeProgress: positive,
  serial: id.optional(),
  wait: z.object({ scheduledAtEpochMs: id, resumeAtEpochMs: id }).refine(
    wait => wait.resumeAtEpochMs >= wait.scheduledAtEpochMs
      && wait.resumeAtEpochMs - wait.scheduledAtEpochMs <= MAX_ARMY_WAIT_MS, 'Invalid movement wait.',
  ).optional(),
  roadDestination: z.object({ edgeId: id, from: id, to: id, distanceAlongEdge: positive }).optional(),
  seaDestination: point.extend({ anchorNodeId: id }).optional(),
  target: z.discriminatedUnion('kind', [point.extend({ kind: z.literal('position') }),
    z.object({ kind: z.literal('province'), provinceId: id, x: number.optional(), z: number.optional() }),
    z.object({ kind: z.literal('army'), armyId: z.string(), lastKnownX: number, lastKnownZ: number })]).optional() });
const side = z.object({ countryId: id, directionNodeId: id, role: z.enum(['attack', 'defense']), armyIds: z.array(z.string()), entryMaxHpByArmy: record(positive) });
const queue = z.object({ id: z.string(), ownerCountryId: id, progressWork: positive.optional(), totalWork: number.positive().optional(), progressHours: positive.optional(), totalHours: number.positive().optional(), targetTier: id.min(1).max(8).optional() });
const shortage = z.object({ severity: positive.max(100), notifiedThreshold: z.union([z.literal(0), z.literal(25), z.literal(50), z.literal(75)]) });
const upkeepAmounts = z.object({ funds: positive, food: positive, metal: positive, oil: positive });
const upkeepCoverage = z.object({ funds: positive.max(1), food: positive.max(1), metal: positive.max(1), oil: positive.max(1) });
const supplyPayment = z.object({ hours: positive, paid: upkeepAmounts, required: upkeepAmounts }).refine(payment =>
  (['funds', 'food', 'metal', 'oil'] as const).every(resource => payment.paid[resource] <= payment.required[resource] + 1e-9),
  'Recorded supply payments cannot exceed required upkeep.');
const technologyBranch = z.enum([...TECHNOLOGY_BRANCHES, ...FACILITY_IDS, 'airbase', 'armored', 'hybrid', 'training', 'resources', 'resourceBuildings']);
const retiredBuildingResearchMultipliers = {
  barracks: .4, tankPlant: .5, ordnance: .55, shipyard: .6, airbase: .65, aircraftFactory: .65, training: .4,
} as const;
const technologyLevel = id.min(1).max(8);
const unlockLevel = id.max(8);
const technologyLevelsSchema = z.object({
  infantry: technologyLevel, hybrid: technologyLevel.optional(), armored: technologyLevel.optional(),
  militia: unlockLevel.optional(),
  armoredCar: technologyLevel.optional(), artillery: technologyLevel.optional(), lightTank: technologyLevel.optional(),
  mediumTank: technologyLevel.optional(), heavyTank: technologyLevel.optional(),
  navy: unlockLevel.optional(), battleship: unlockLevel.optional(), destroyer: unlockLevel.optional(), submarine: unlockLevel.optional(),
  antiAir: unlockLevel.optional(), cruiser: unlockLevel.optional(),
  lightFighter: unlockLevel.optional(), mediumBomber: unlockLevel.optional(), heavyBomber: unlockLevel.optional(), navalBomber: unlockLevel.optional(),
});
const research = z.object({
  branch: technologyBranch, targetLevel: technologyLevel, progressHours: positive, totalHours: number.positive(),
  legacyFleetUnlock: z.boolean().optional(),
  legacyGroundUnlock: z.enum(['armored', 'hybrid']).optional(),
  legacyUnitUnlock: z.enum(['militia', 'submarine']).optional(),
});
const stateSchema = z.object({ version: z.literal(4), aircraftBalanceVersion: z.literal(1).optional(), buildingBalanceVersion: z.literal(1).optional(), seed: number, scenarioId: z.string(), mode: z.enum(['campaign', 'sandbox']),
  fogOfWar: z.boolean(), economyEnabled: z.boolean(),
  clock: z.object({
    gameTimeHours: positive, startDate: z.string(),
    combatHours: positive.optional(),
    initialEpochMs: number.min(-8.64e15).max(8.64e15).optional(), generation: id.optional(), pendingHours: positive.optional(),
    cadence: z.object({ incomeHours: positive, supplyHours: positive }).optional(),
    visualEpochMs: number.min(-8.64e15).max(8.64e15).optional(),
    visualAnchorRealEpochMs: number.min(-8.64e15).max(8.64e15).optional(),
    visualUtcOffsetMinutes: number.int().min(-840).max(840).optional(),
    visualTimeZone: z.string().min(1).max(100).optional(),
    visualTimezoneLinked: z.boolean().optional(),
    visualGeneration: id.optional(),
  }),
  weather: z.object({
    mode: z.enum(['automatic', 'forced-clear', 'forced-rain']), raining: z.boolean(),
    scheduleDay: z.string(), rainStartMinute: id.max(1439), rainDurationMinutes: id.min(60).max(120),
  }).optional(),
  simulationTick: id,
  stockpileCapBaseline: z.object({ day: id, average: stockpile }).optional(),
  countries: record(z.object({ id, name: z.string(), color: z.string(), controller: z.enum(['player', 'ai', 'neutral']), stockpile, stockpileCap: stockpile.optional(), income: stockpile, industryCapacity: positive, upkeep: stockpile.optional(), netIncome: signedStockpile.optional(),
    commanderXp: id.optional(),
    coverage: upkeepCoverage.optional(), supplyPayment: supplyPayment.optional(), supplyCoverage: upkeepCoverage.optional(),
    reserveHours: z.object({ funds: positive.nullable(), food: positive.nullable(), metal: positive.nullable(), oil: positive.nullable() }).optional(), shortages: z.object({ funds: shortage, food: shortage, metal: shortage, oil: shortage }).optional(), warheads: positive.default(0), technologies: technologyLevelsSchema.optional(), research: research.optional(), researchSlots: z.array(research.nullable()).max(2).optional() })),
  provinceOwners: record(id), provinceBuildings: record(z.object({
    barracks: id.max(8), tankPlant: id.max(8), ordnance: id.max(8), missileSite: id.max(8).default(0),
    industry: id.max(5).optional(), recruitmentOffice: id.max(5).optional(), fort: id.max(5).optional(), shipyard: id.max(8).optional(), airbase: id.max(3).optional(),
    aircraftFactory: id.max(BUILDING_MAX_LEVEL).optional(),
  })),
  productionQueues: record(z.array(queue.extend({ unitTypeId: unit, paidCost: stockpile.partial().optional() }))),
  constructionQueues: record(z.array(queue.extend({ buildingId: building, paidCost: stockpile.partial().optional() }))), rallyPoints: record(point),
  armies: record(point.extend({ air: z.object({
    mode: z.enum(['grounded', 'airborne', 'truck']), homeProvinceId: id.optional(),
    mission: airMission.optional(), queued: airMission.optional(), refuelRemaining: positive.optional(),
    refuelTotal: positive.optional(), lastError: z.string().optional(), truckBaseId: id.optional(), stranded: z.boolean().optional(),
    groundOrder: point.extend({ confirmed: z.array(id) }).optional(),
  }).optional(),
  queuedOrders: z.array(z.discriminatedUnion('kind', [point.extend({kind:z.literal('move')}),
  point.extend({kind:z.literal('attackProvince'),provinceId:z.number().int().nonnegative()}),
  z.object({kind:z.literal('attackArmy'),targetArmyId:z.string().min(1)})])).max(32).optional(), queuedOrderError: z.string().nullable().optional(), id: z.string(), ownerCountryId: id, name: z.string(),
    nameOrigin: z.discriminatedUnion('kind', [z.object({ kind: z.literal('generated') }),
      z.object({ kind: z.literal('custom'), namedAtEpochMs: positive, armyId: z.string().min(1), legacy: z.literal(true).optional() })]).optional(),
    graphNodeId: id,
    edge: z.object({ from: id, to: id, edgeId: id.optional(), distanceAlongEdge: positive.optional() }).nullable().optional(),
    units: z.array(z.object({ typeId: unit, count: id, hp: positive, experience: positive })), status: z.enum(['idle', 'moving', 'engaged', 'retreating', 'extracting', 'embarking', 'atSea', 'disembarking']).transform(status => status === 'extracting' ? 'idle' : status), order: order.nullable(),
    airfieldStop: point.extend({ provinceId: id }).optional(),
    airDefenseTargetArmyId: z.string().optional(),
    revealedUntilHours: positive.optional(), navalLandingNodeId: id.optional(), navalRoute: z.array(point).max(10000).optional(), navalTargetArmyId: z.string().nullable().optional(),
    upgrade: z.object({ entries: z.array(z.object({typeId: unit, targetTypeId: unit, count: id.positive()})).min(1), totalHours: number.positive(), remainingHours: positive }).nullable().optional(),
    lastGraphNodeId: id.nullable().optional(), suspendedOrder: order.nullable().optional(), battleFrontIds: z.array(z.string()).optional(),
    retreat: z.object({ destinationProvinceId: id, protectedUntilNodeId: id, protected: z.boolean() }).nullable().optional(),
    artillery: z.object({ targetArmyId: z.string().nullable(), manualTarget: z.boolean() }).optional(),
    // Older engines could save an embarkation timer that had passed zero.
    navalCrossing: z.object({ fromNodeId: id, toNodeId: id,
      hoursRemaining: number.transform(hours => Math.max(0, hours)),
      returningToAnchor: z.boolean().optional() }).nullable().default(null),
    transport: z.object({ kind: z.literal('transport'), hpScale: z.literal(10).optional(), level: id.min(1).max(8), cargo: z.array(z.object({
      cargoTypeId: unit, shipHp: z.array(number.positive()),
    })) }).nullable().optional(),
    stance: z.enum(['attack', 'attack-defend', 'defend', 'defend-retreat', 'retreat']).optional(),
    inSupply: z.boolean().optional(), supply: positive.optional(), supplyCapacity: positive.optional(),
    supplyStores: z.object({ funds: positive, food: positive, metal: positive, oil: positive }).partial().optional() })),
  battles: record(z.object({ id: z.string(), frontIds: z.array(z.string()) })),
  battleFronts: record(point.extend({ id: z.string(), battleId: z.string(), anchorNodeId: id, kind: z.enum(['road', 'province']), provinceId: id.nullable(), edgeId: id.optional(), distanceAlongEdge: positive.optional(), sideA: side, sideB: side })),
  provinceEconomies: record(z.object({ resource: z.enum(['food', 'stone', 'metal', 'oil']).optional(), baseProduction: stockpile,
    productionCapacity: number.positive(), constructionCapacity: number.positive() })).default({}),
  combatRecords: z.object({ countries: record(z.object({ kills: id, deaths: id })), startedAtTick: id.optional() }).optional(),
  relations: record(z.enum(['peace', 'allied', 'war'])),
  warStartedAtEpochMs: record(positive).default({}),
  aiSchedule: record(z.object({
    strategyAtMs: positive, lastStrategyAtMs: positive.optional(), economyAtMs: positive,
  })).optional(),
  provinceDevastation: record(positive).default({}),
  diplomacyMessages: record(z.object({ id: z.string(), fromCountryId: id, toCountryId: id, body: z.string(), sentAtTick: id })).default({}),
  diplomacyProposals: record(z.object({ id: z.string(), fromCountryId: id, toCountryId: id, kind: z.enum(['alliance', 'peace']), status: z.enum(['pending', 'accepted', 'declined', 'withdrawn']), createdAtTick: id, resolvedAtTick: id.optional() })).default({}),
  treaties: record(treatySchema).optional(),
  countryReputation: record(number).default({}),
  treatyAiSchedule: record(z.object({ checkAt: positive, offerAt: positive })).optional(),
  resourceTradeProposals: record(z.object({ id: z.string(), fromCountryId: id, toCountryId: id,
    offer: z.object({ resource: resourceKey, amount: positive }), request: z.object({ resource: resourceKey, amount: positive }),
    status: z.enum(['pending', 'accepted', 'declined', 'withdrawn']), createdAtTick: id, resolvedAtTick: id.optional() })).default({}),
  market: z.object({ orders: record(marketOrderSchema), history: record(z.array(marketFillSchema).max(MARKET_HISTORY_SIZE)),
    prices: marketPricesSchema, nextSequence: id.positive(), nextAiAtMs: record(positive) }).optional(),
  nextDiplomacyId: id.default(1), nextArmyId: id, nextBattleId: id, nextFrontId: id.optional(), nextOrderId: id, nextEventId: id,
});

/** V4 is a deliberate reset; older snapshots are rejected by the ruleset gate. */
export function parseGameState(input: unknown, initialEpochMs = INITIAL_GAME_EPOCH_MS): GameState {
  const parsed = stateSchema.parse(input);
  const migrateAircraft = parsed.aircraftBalanceVersion === undefined;
  parsed.combatRecords ??= { countries: {}, startedAtTick: parsed.simulationTick };
  parsed.clock.initialEpochMs ??= initialEpochMs;
  parsed.clock.generation ??= 0;
  parsed.clock.cadence ??= { incomeHours: 0, supplyHours: 0 };
  parsed.clock.visualGeneration ??= 0;
  parsed.nextFrontId ??= 1;
  parsed.provinceDevastation ??= {};
  parsed.diplomacyMessages ??= {};
  parsed.diplomacyProposals ??= {};
  parsed.resourceTradeProposals ??= {};
  parsed.nextDiplomacyId ??= 1;
  const nowEpochMs = Date.now();
  for (const [pair, relation] of Object.entries(parsed.relations)) {
    if (relation === 'war') parsed.warStartedAtEpochMs[pair] ??= nowEpochMs;
  }
  for (const country of Object.values(parsed.countries)) {
    parsed.countryReputation[country.id] ??= STARTING_COUNTRY_REPUTATION;
    country.warheads ??= 0;
    country.upkeep ??= { funds: 0, manpower: 0, food: 0, stone: 0, metal: 0, oil: 0 };
    country.netIncome ??= { ...country.income };
    country.coverage ??= { funds: 1, food: 1, metal: 1, oil: 1 };
    country.reserveHours ??= { funds: null, food: null, metal: null, oil: null };
    country.shortages ??= {
      funds: { severity: 0, notifiedThreshold: 0 }, food: { severity: 0, notifiedThreshold: 0 },
      metal: { severity: 0, notifiedThreshold: 0 }, oil: { severity: 0, notifiedThreshold: 0 },
    };
    const sharedFleet = country.technologies?.battleship === undefined && country.technologies?.destroyer === undefined;
    const sharedMilitia = country.technologies?.militia === undefined;
    const sharedSubmarine = country.technologies?.submarine === undefined;
    country.technologies ??= inferLegacyTechnologyLevels(parsed as unknown as GameState, country.id);
    if (sharedMilitia) country.technologies.militia = Math.min(technologyLevelCap('militia'),
      Math.max(country.technologies.militia ?? 1, country.technologies.infantry));
    country.technologies.navy ??= 1;
    if (sharedSubmarine) country.technologies.submarine = Math.max(country.technologies.submarine ?? 1, country.technologies.navy);
    country.technologies.battleship ??= country.technologies.navy;
    country.technologies.destroyer ??= country.technologies.navy;
    country.technologies.armoredCar = Math.min(
      country.technologies.armoredCar ?? country.technologies.hybrid ?? 1, technologyLevelCap('armoredCar'),
    );
    country.technologies.artillery ??= country.technologies.hybrid ?? 1;
    country.technologies.lightTank ??= country.technologies.armored ?? 1;
    country.technologies.mediumTank ??= country.technologies.armored ?? 1;
    country.technologies.heavyTank ??= 1;
    country.technologies.antiAir ??= 1;
    country.technologies.cruiser ??= 1;
    country.technologies.lightFighter ??= 1;
    country.technologies.mediumBomber ??= 1;
    country.technologies.heavyBomber ??= 1;
    country.technologies.navalBomber ??= 1;
    delete country.technologies.hybrid;
    delete country.technologies.armored;
    for (const branch of TECHNOLOGY_BRANCHES) {
      const currentLevel = country.technologies[branch];
      if (currentLevel !== undefined) country.technologies[branch] = Math.min(currentLevel, technologyLevelCap(branch));
    }
    const grantStartingTransport = country.technologies.navy < STARTING_TRANSPORT_LEVEL;
    country.technologies.navy = Math.max(country.technologies.navy, STARTING_TRANSPORT_LEVEL);
    const slots = country.researchSlots ?? [country.research ?? null, null];
    const activeSlots = slots.map(project => {
      if (!project || project.branch === 'resources' || project.branch === 'resourceBuildings') return null;
      switch (project.branch) {
        case 'airbase': case 'training': case 'aircraftFactory': case 'barracks': case 'tankPlant': case 'ordnance': case 'shipyard': {
          const cost = scaledTechnologyCost(project.targetLevel, retiredBuildingResearchMultipliers[project.branch]);
          for (const resource of resourceKey.options) country.stockpile[resource] += cost[resource] ?? 0;
          return null;
        }
      }
      const branch = project.branch === 'armored' ? 'mediumTank'
        : project.branch === 'hybrid' ? 'artillery' : project.branch;
      const migrated: ResearchState = {
        ...project, branch,
        ...(project.branch === 'armored' || project.branch === 'hybrid' ? { legacyGroundUnlock: project.branch } : {}),
        ...(sharedFleet && branch === 'navy' ? { legacyFleetUnlock: true } : {}),
        ...(sharedMilitia && branch === 'infantry' ? { legacyUnitUnlock: 'militia' as const } : {}),
        ...(sharedSubmarine && branch === 'navy' ? { legacyUnitUnlock: 'submarine' as const } : {}),
      };
      if (grantStartingTransport && branch === 'navy' && project.targetLevel === STARTING_TRANSPORT_LEVEL
        && !migrated.legacyFleetUnlock && !migrated.legacyUnitUnlock) {
        const cost = technologyCost(branch, project.targetLevel);
        for (const resource of resourceKey.options) country.stockpile[resource] += cost[resource] ?? 0;
        return null;
      }
      if (project.targetLevel <= technologyLevelCap(branch)) return migrated;

      // Preserve older shared projects when another branch can still reach the paid level.
      const supportedBranch = TECHNOLOGY_BRANCHES.find(candidate =>
        project.targetLevel <= technologyLevelCap(candidate) && legacyResearchCovers(migrated, candidate));
      if (supportedBranch) return { ...migrated, branch: supportedBranch };
      const cost = technologyCost(branch, project.targetLevel);
      for (const resource of resourceKey.options) country.stockpile[resource] += cost[resource] ?? 0;
      return null;
    });
    while (activeSlots.length < 2) activeSlots.push(null);
    const migratedCountry = country as unknown as GameState['countries'][number];
    migratedCountry.researchSlots = activeSlots;
    delete country.research;
  }
  for (const buildings of Object.values(parsed.provinceBuildings)) buildings.missileSite ??= 0;
  for (const [provinceId, queue] of Object.entries(parsed.constructionQueues)) {
    const active = queue.filter(order => !['fields', 'quarry', 'mine', 'oilPump'].includes(order.buildingId));
    if (active.length) parsed.constructionQueues[provinceId] = active;
    else delete parsed.constructionQueues[provinceId];
  }
  for (const queue of Object.values(parsed.productionQueues)) {
    for (const order of queue) {
      const previousId = infantryForLegacyEngineer(order.unitTypeId);
      const typeId = activeUnitId(previousId);
      order.paidCost ??= legacyTrainingCost(previousId);
      order.unitTypeId = typeId;
      const type = unitType(typeId);
      if (retiredUnitLevel(previousId) !== undefined
        || migrateAircraft && legacyAircraftMaxHp(type.baseId, type.level) !== undefined) {
        const previousWork = order.totalWork ?? order.totalHours ?? type.buildWork;
        const progressFraction = (order.progressWork ?? order.progressHours ?? 0) / previousWork;
        order.totalWork = type.buildWork;
        order.progressWork = Math.min(1, progressFraction) * type.buildWork;
        if (order.totalHours !== undefined) order.totalHours = order.totalWork;
        if (order.progressHours !== undefined) order.progressHours = order.progressWork;
      }
    }
  }
  const migratedHealthRatios = new Map<string, number>();
  for (const army of Object.values(parsed.armies)) {
    const hadEngineers = army.units.some(group => legacyEngineer.test(group.typeId));
    const needsMigration = army.units.some(group => activeUnitId(group.typeId) !== group.typeId
      || migrateAircraft && legacyAircraftMaxHp(baseUnitId(group.typeId), savedUnitLevel(group.typeId)) !== undefined);
    if (needsMigration) {
      const units = new Map<string, typeof army.units[number]>();
      const previousHp = army.units.reduce((total, group) => total + group.hp, 0);
      for (const group of army.units) {
        const typeId = activeUnitId(group.typeId);
        const hp = group.hp * unitType(typeId).maxHp / savedGroupMaxHp(group.typeId, migrateAircraft);
        const existing = units.get(typeId);
        if (existing) {
          existing.experience = (existing.experience * existing.count + group.experience * group.count) / (existing.count + group.count);
          existing.count += group.count;
          existing.hp += hp;
        } else units.set(typeId, { ...group, typeId, hp });
      }
      army.units = [...units.values()];
      if (previousHp > 0) migratedHealthRatios.set(army.id, army.units.reduce((total, group) => total + group.hp, 0) / previousHp);
      if (army.transport) {
        const cargo = new Map<string, number[]>();
        for (const entry of army.transport.cargo) {
          const typeId = activeUnitId(entry.cargoTypeId);
          if (!cargo.has(typeId)) cargo.set(typeId, []);
          cargo.get(typeId)!.push(...entry.shipHp);
        }
        army.transport.cargo = [...cargo].map(([cargoTypeId, shipHp]) => ({ cargoTypeId, shipHp }));
      }
    }
    if (hadEngineers) army.upgrade = null;
    else if (army.upgrade) {
      const entries = army.upgrade.entries.map(entry => ({
        ...entry, typeId: activeUnitId(entry.typeId), targetTypeId: activeUnitId(entry.targetTypeId),
      })).filter(entry => entry.typeId !== entry.targetTypeId);
      if (entries.length) army.upgrade.entries = entries;
      else army.upgrade = null;
    }
    if (army.supply === undefined && army.supplyStores) {
      const capacity = army.units.reduce((sum, group) => sum + group.count * SUPPLY_CAPACITY_PER_UNIT, 0);
      army.supply = Math.min(capacity, Object.values(army.supplyStores).reduce((sum, value) => sum + value, 0));
    }
    delete army.supplyStores;
    for (const movement of [army.order, army.suspendedOrder]) {
      if (movement && movement.serial === undefined) movement.serial = parsed.nextOrderId++;
    }
    ensureArmyNameOrigin(army as ArmyStack);
    army.navalCrossing ??= null;
    const aircraft = army.units.filter(group => UNIT_TYPE_BY_ID.get(group.typeId)?.domain === 'air').length;
    if (army.air && aircraft !== army.units.length) throw new Error('Invalid aircraft formation.');
    if (aircraft && aircraft === army.units.length && !army.air) army.air = { mode: 'truck' };
    if (army.air && army.air.mode !== 'truck' && (army.order || army.edge || army.transport || army.navalCrossing
      || army.status !== 'idle' && army.status !== (army.air.mode === 'airborne' ? 'moving' : 'engaged'))) {
      throw new Error('Invalid aircraft manifestation.');
    }
    const native = army.units.some(group => UNIT_TYPE_BY_ID.get(group.typeId)?.domain === 'naval');
    const cargoGroups = army.units.filter(group => UNIT_TYPE_BY_ID.get(group.typeId)?.domain !== 'naval');
    const naval = army.status === 'embarking' || army.status === 'atSea' || army.status === 'disembarking';
    if (native && (army.status !== 'atSea' || army.navalCrossing || army.edge
      || army.navalLandingNodeId !== undefined || Boolean(cargoGroups.length) !== Boolean(army.transport))) {
      throw new Error('Invalid native fleet.');
    }
    if (naval && !native && !army.transport) {
      army.transport = createTransportManifestation(
        army as unknown as ArmyStack,
        parsed.countries[army.ownerCountryId]?.technologies?.navy ?? 1,
      );
    } else army.transport ??= null;
    army.stance ??= 'attack-defend';
    army.inSupply ??= true;
    const types = new Set<string>();
    for (const group of army.units) {
      if (!group.count || !group.hp || group.hp > group.count * UNIT_TYPE_BY_ID.get(group.typeId)!.maxHp + 1e-6 || types.has(group.typeId)) throw new Error('Invalid army composition.');
      types.add(group.typeId);
    }
    if (army.transport) {
      if (!army.transport.hpScale) {
        for (const cargo of army.transport.cargo) cargo.shipHp = cargo.shipHp.map(hp => hp * 10);
        army.transport.hpScale = 10;
      }
      army.transport = migrateTransportLevel(army.transport);
      const stats = transportType(army.transport.level);
      const cargoTypes = new Set<string>();
      const landByType = new Map(cargoGroups.map(group => [group.typeId, group]));
      for (const cargo of army.transport.cargo) {
        const land = landByType.get(cargo.cargoTypeId);
        const expectedLandHp = cargo.shipHp.reduce(
          (sum, hp) => sum + hp / stats.maxHp * UNIT_TYPE_BY_ID.get(cargo.cargoTypeId)!.maxHp, 0,
        );
        if (cargoTypes.has(cargo.cargoTypeId) || !cargo.shipHp.length
          || cargo.shipHp.some((hp) => hp <= 0 || hp > stats.maxHp + 1e-6)
          || !land || land.count !== cargo.shipHp.length || Math.abs(land.hp - expectedLandHp) > 1e-5) {
          throw new Error('Invalid transport manifestation.');
        }
        cargoTypes.add(cargo.cargoTypeId);
      }
      if (!naval || cargoTypes.size !== cargoGroups.length
        || cargoGroups.some(group => !cargoTypes.has(group.typeId))) {
        throw new Error('Invalid transport manifestation.');
      }
    }
    if (!parsed.countries[army.ownerCountryId] || army.units.length === 0) throw new Error('Invalid army owner or empty army.');
  }
  for (const front of Object.values(parsed.battleFronts ?? {})) {
    for (const side of [front.sideA, front.sideB]) {
      for (const [armyId, entryHp] of Object.entries(side.entryMaxHpByArmy)) {
        const ratio = migratedHealthRatios.get(armyId);
        if (ratio !== undefined) side.entryMaxHpByArmy[armyId] = entryHp * ratio;
      }
    }
  }
  for (const [key, country] of Object.entries(parsed.countries)) if (String(country.id) !== key) throw new Error('Country key mismatch.');
  for (const [key, army] of Object.entries(parsed.armies)) if (army.id !== key) throw new Error('Army key mismatch.');
  for (const owner of Object.values(parsed.provinceOwners)) if (owner !== 0 && !parsed.countries[owner]) throw new Error('Unknown province owner.');
  for (const [key, order] of Object.entries(parsed.market?.orders ?? {})) {
    if (key !== order.id || !parsed.countries[order.countryId]) throw new Error('Invalid market order ownership.');
  }
  const state = { ...parsed, version: 4, aircraftBalanceVersion: 1, buildingBalanceVersion: 1 } as GameState;
  if (parsed.buildingBalanceVersion === undefined) migrateBuildingTiers(state);
  rebuildMarketReservations(state);
  normalizeDiplomacySequence(state);
  migrateLegacyTreaties(state);
  return state;
}

export function deserializeGameState(json: string): GameState {
  return parseGameState(JSON.parse(json));
}
