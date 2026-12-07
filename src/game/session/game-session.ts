import { stepArmyUpgrades } from '../units/upgrades';
/**
 * `GameSession` — the authoritative owner of gameplay state.
 *
 * The renderer and HUD read a projection of `session.state` and cache a
 * GPU / DOM representation; they never mutate it and are never the source of
 * truth. `main.ts` drives `tick(dtHours)` from a fixed-step accumulator at a
 * lower rate than the render frame.
 *
 * Phase A implements the clock and the passive economy. Movement,
 * production, combat and capture are added by later phases as additional
 * `tick` systems; their hooks are marked below.
 */

import { parseGameState } from '../state-schema';
import { validateWorldState } from '../state-invariants';
import { MAX_SIMULATION_STEP_HOURS } from './time';
import { GAME_PACE, NORMAL_GAME_SPEED } from './pacing';
import { uniformSimulationSpeeds, type SimulationSpeeds, type SimulationSpeedTrack } from './simulation-speeds';
import type { GameState } from '../game-state';
import { cloneGameState, relationOf, serializeGameState } from '../game-state';
import { declareTreatyWar, warDeclarationBlock } from '../diplomacy/war';
import type { LandGraph } from '../movement/graph';
import type { ScenarioSelection } from '../scenario';
import { scenarioById } from '../scenario-catalog';
import { initGameState, type InitResult } from '../scenario-init';
import type { WorldData } from '../world-data';
import { applyIncome, recomputeIncome } from '../economy';
import { refreshUpkeepRates } from '../economy/shortages';
import { refreshStockpileCaps, stockpileCapDay } from '../economy/stockpile-cap';
import { stepMovement } from '../units/movement';
import { stepProduction, type UnitCompletion } from '../production';
import { stepConstruction, type BuildingCompletion } from '../construction';
import { stepCombat, stepCapture, type CaptureEvent, type CombatEvent } from '../combat';
import { stepTroopHealing, troopsEligibleToHeal } from '../combat/healing';
import { stepAirMovement } from '../air/operations';
import { reconcileAirbases } from '../air/emergency';
import { stepSupply } from '../combat/supply';
import { stepPhaseProgression } from '../phase';
import { stepWarheads } from '../strike';
import { stepTechnology } from '../technology';
import { stepAi } from '../ai/simple-ai';
import { canAiIssueMovement, dueAiChecks, staggerOverdueAiChecks } from '../ai/schedule';
import { stepAiMarket } from '../ai/policies/market';
import { stepAiTreaties } from '../ai/policies/treaties';
import { cancelCountryMarketOrders } from '../economy/market';
import { advanceQueuedArmyOrders, applyCommand as runCommand, type CommandResult, type GameCommand } from '../commands';
import { wrappedDistance } from '../geometry';
import type { MovementWallInterval } from '../movement/delay';

/** Longest game-time step a single `tick` will integrate; larger dt is accumulated
 *  so a stall can't teleport armies through provinces. */
const MAX_TICK_HOURS = MAX_SIMULATION_STEP_HOURS;
/** Income is recomputed on this game-hour cadence, not every tick. */
const INCOME_RECOMPUTE_INTERVAL = GAME_PACE.clock.incomeRefreshHours;
/** Supply reach is recomputed on this game-hour cadence — a straight-line
 *  distance scan per army, cheap but no reason to pay it every tick. */
const SUPPLY_INTERVAL = GAME_PACE.clock.supplyRefreshHours;

export class GameSession {
  private campaignSpeed: number;
  private speeds: SimulationSpeeds;
  private tickWallTimeMs?: number;
  private startedAiPlanning = false;
  private nextMarketPassAtMs?: number;
  readonly state: GameState;
  readonly graph: LandGraph;
  readonly world: WorldData;
  readonly diagnostics: InitResult['diagnostics'];

  /** Drained by `main.ts` each frame for HUD notifications. */
  readonly pendingCompletions: UnitCompletion[] = [];
  readonly pendingBuildings: BuildingCompletion[] = [];
  readonly pendingCaptures: CaptureEvent[] = [];
  readonly pendingCombat: CombatEvent[] = [];

  private constructor(init: InitResult, world: WorldData, campaignSpeed: number, speeds: SimulationSpeeds) {
    this.state = init.state;
    this.graph = init.graph;
    this.world = world;
    this.diagnostics = init.diagnostics;
    this.campaignSpeed = campaignSpeed;
    this.speeds = speeds;
    this.refreshEconomy();
  }

  static create(
    selection: ScenarioSelection, world: WorldData, campaignSpeed: number = NORMAL_GAME_SPEED,
    speeds = uniformSimulationSpeeds(campaignSpeed),
  ): GameSession {
    const scenario = scenarioById(selection.scenarioId);
    return new GameSession(initGameState(selection, scenario, world), world, campaignSpeed, speeds);
  }

  /** Restore a validated plain-data snapshot while rebuilding world-derived graph caches. */
  static restore(
    state: GameState, world: WorldData, campaignSpeed: number = NORMAL_GAME_SPEED,
    speeds = uniformSimulationSpeeds(campaignSpeed),
  ): GameSession {
    const restored = parseGameState(state);
    const scenario = scenarioById(restored.scenarioId);
    const scaffold = initGameState({
      scenarioId: restored.scenarioId,
      theater: 'global',
      startDate: restored.clock.startDate,
      playerCountryId: 0,
      sandbox: restored.mode === 'sandbox',
    }, scenario, world);
    restored.provinceEconomies ??= {};
    for (const [id, economy] of Object.entries(scaffold.state.provinceEconomies ?? {})) {
      if (!restored.provinceEconomies[Number(id)]?.resource) restored.provinceEconomies[Number(id)] = economy;
    }
    const session = new GameSession({ ...scaffold, state: restored }, world, campaignSpeed, speeds);
    validateWorldState(session);
    return session;
  }

  get gameTimeHours(): number {
    return this.state.clock.gameTimeHours;
  }

  get wallTimeMs(): number { return this.tickWallTimeMs ?? Date.now(); }
  get campaignMultiplier(): number { return this.campaignSpeed; }
  get simulationSpeeds(): SimulationSpeeds { return this.speeds; }
  get fastestMultiplier(): number { return Math.max(this.campaignSpeed, ...Object.values(this.speeds)); }

  setCampaignSpeed(speed: number): void {
    this.campaignSpeed = speed;
    this.speeds = uniformSimulationSpeeds(speed);
    refreshStockpileCaps(this.state, speed);
  }

  setSimulationSpeed(track: SimulationSpeedTrack, speed: number): void {
    this.speeds = { ...this.speeds, [track]: speed };
    if (track === 'resources') refreshStockpileCaps(this.state, speed);
  }

  refreshEconomy(): void {
    recomputeIncome(this.state, this.world);
    refreshStockpileCaps(this.state, this.speeds.resources);
    refreshUpkeepRates(this.state);
  }

  /** Recompute economy immediately after an authorized developer mutation. */
  refreshDerivedState(): void {
    this.refreshEconomy();
    stepSupply(this);
  }

  /** Advance the simulation by `dtHours` of game time. Safe to call with
   *  a large dt (e.g. after a stall) — it is accumulated and sub-stepped. */
  tick(
    dtHours: number, { wallTimeMs = Date.now(), planAi = true, movementWallInterval, replayRealTime = false }: {
      wallTimeMs?: number; planAi?: boolean; movementWallInterval?: MovementWallInterval; replayRealTime?: boolean;
    } = {},
  ): void {
    if (!Number.isFinite(dtHours)) throw new Error('Simulation duration must be finite.');
    if (!(dtHours > 0)) return;
    const campaignSpeed = replayRealTime ? 1 : this.campaignSpeed;
    const speeds = replayRealTime ? uniformSimulationSpeeds(1) : this.speeds;
    const usualStep = replayRealTime ? MAX_TICK_HOURS
      : MAX_TICK_HOURS * campaignSpeed / this.fastestMultiplier;
    // At essentially all live rates the pump is already shorter than this.
    // Catch-up also subdivides fast flight to resolve short-range contacts.
    const aircraftActive = Object.values(this.state.armies).some(army => army.air?.mode === 'airborne' || army.air?.queued);
    const maxCampaignStep = aircraftActive ? Math.min(usualStep, 0.006 * campaignSpeed / speeds.movement) : usualStep;
    this.state.clock.pendingHours = (this.state.clock.pendingHours ?? 0) + dtHours;
    const endEpochMs = movementWallInterval?.endEpochMs ?? wallTimeMs;
    const startEpochMs = movementWallInterval?.startEpochMs
      ?? endEpochMs - (this.state.clock.pendingHours / campaignSpeed)
        / GAME_PACE.clock.simulationHoursPerRealSecond * 1_000;
    const msPerHour = (endEpochMs - startEpochMs) / this.state.clock.pendingHours;
    let stepStart = startEpochMs;
    this.tickWallTimeMs = wallTimeMs;
    try {
      while ((this.state.clock.pendingHours ?? 0) > 1e-12) {
        const supplyLeft = SUPPLY_INTERVAL - (this.state.clock.cadence?.supplyHours ?? 0);
        const supplyStep = speeds.resources > 0 && supplyLeft > 1e-12
          ? supplyLeft * campaignSpeed / speeds.resources : Infinity;
        // Settle identical funding intervals regardless of caller tick partition.
        const stepHours = Math.min(maxCampaignStep, supplyStep, this.state.clock.pendingHours ?? 0);
        const stepEnd = stepStart + stepHours * msPerHour;
        this.step(stepHours, stepHours / campaignSpeed, speeds, { startEpochMs: stepStart, endEpochMs: stepEnd });
        stepStart = stepEnd;
        this.state.clock.pendingHours = Math.max(0, (this.state.clock.pendingHours ?? 0) - stepHours);
      }
      if (planAi) {
        if (!this.startedAiPlanning) {
          staggerOverdueAiChecks(this.state, wallTimeMs, this.speeds.combat);
          this.startedAiPlanning = true;
        }
        const due = dueAiChecks(this.state, wallTimeMs, this.speeds.combat);
        if (due.size) stepAi(this, due, canAiIssueMovement(wallTimeMs));
        if (wallTimeMs >= (this.nextMarketPassAtMs ?? 0)) {
          const starting = this.nextMarketPassAtMs === undefined;
          stepAiMarket(this.state, wallTimeMs, starting);
          stepAiTreaties(this, wallTimeMs, starting);
          this.nextMarketPassAtMs = wallTimeMs + 5_000;
        }
      }
    } finally {
      this.tickWallTimeMs = undefined;
    }
  }

  private step(dtHours: number, baseHours: number, speeds: SimulationSpeeds, movementWallInterval: MovementWallInterval): void {
    this.state.simulationTick += 1;
    const clock = this.state.clock;
    const movementHours = baseHours * speeds.movement;
    const combatHours = baseHours * speeds.combat;
    const trainingHours = baseHours * speeds.training;
    const resourceHours = baseHours * speeds.resources;
    const researchHours = baseHours * speeds.research;
    clock.combatHours = (clock.combatHours ?? clock.gameTimeHours) + combatHours;
    clock.researchHours = (clock.researchHours ?? clock.gameTimeHours) + researchHours;
    clock.gameTimeHours += dtHours;

    const cadence = clock.cadence ??= { incomeHours: 0, supplyHours: 0 };
    cadence.incomeHours += resourceHours;
    cadence.supplyHours += resourceHours;
    cadence.phaseHours = (cadence.phaseHours ?? 0) + researchHours;

    // --- economy -------------------------------------------------
    if (this.state.economyEnabled) {
      const newDay = this.state.stockpileCapBaseline?.day !== stockpileCapDay(this.state);
      if (newDay || cadence.incomeHours + 1e-12 >= INCOME_RECOMPUTE_INTERVAL) {
        cadence.incomeHours %= INCOME_RECOMPUTE_INTERVAL;
        if (newDay) this.refreshEconomy();
        else recomputeIncome(this.state, this.world);
      }
      if (cadence.phaseHours + 1e-12 >= INCOME_RECOMPUTE_INTERVAL) {
        cadence.phaseHours %= INCOME_RECOMPUTE_INTERVAL;
        stepPhaseProgression(this);
      }
      applyIncome(this.state, resourceHours);
    }

    // --- gameplay systems, fixed order ------------------------------
    advanceQueuedArmyOrders(this);
    // Collect wounded troops that can start healing, then rule out travel and combat interruptions.
    const healingCandidates = troopsEligibleToHeal(this);
    const captureCount = this.pendingCaptures.length;
    const contactTimes = new Map<string, number>();
    for (const cap of stepMovement(this, movementHours, contactTimes, movementWallInterval, healingCandidates)) this.pendingCaptures.push(cap);
    if (combatHours !== movementHours) {
      for (const [id, hours] of contactTimes) contactTimes.set(id, hours * combatHours / movementHours);
    }
    this.pendingCombat.push(...reconcileAirbases(this));
    stepAirMovement(this, movementHours, combatHours);
    if (cadence.supplyHours + 1e-12 >= SUPPLY_INTERVAL) {
      const elapsedSupplyHours = cadence.supplyHours;
      cadence.supplyHours = 0;
      stepSupply(this, elapsedSupplyHours);
    }
    const completed = stepConstruction(this, baseHours * speeds.construction);
    this.pendingBuildings.push(...completed);
    stepWarheads(this, combatHours);
    stepTechnology(this.state.countries, researchHours);
    for (const done of stepProduction(this, trainingHours)) this.pendingCompletions.push(done);
    const combatants = healingCandidates.size ? new Set<string>() : undefined;
    for (const ev of stepCombat(this, combatHours, contactTimes, combatants)) this.pendingCombat.push(ev);
    if (combatants) stepTroopHealing(this, combatHours, healingCandidates, combatants);
    stepArmyUpgrades(this, trainingHours);
    for (const cap of stepCapture(this)) this.pendingCaptures.push(cap);
    if (this.pendingCaptures.length > captureCount) this.pendingCombat.push(...reconcileAirbases(this));
    if (this.state.economyEnabled && (this.pendingCaptures.length > captureCount
      || completed.some(building => building.buildingId === 'industry' || building.buildingId === 'recruitmentOffice'))) {
      this.refreshEconomy();
    }
  }

  /** Only the player's own entities accept commands. */
  ownsArmy(countryId: number, armyId: string): boolean {
    return this.state.armies[armyId]?.ownerCountryId === countryId;
  }

  ownsProvince(countryId: number, provinceId: number): boolean {
    return this.state.provinceOwners[provinceId] === countryId;
  }

  isAtWar(a: number, b: number): boolean {
    return relationOf(this.state, a, b) === 'war';
  }

  /** Entering or capturing foreign land forces war if not already. */
  declareWar(a: number, b: number): void {
    if (!warDeclarationBlock(this.state, a, b)) declareTreatyWar(this.state, a, b, this.wallTimeMs);
  }

  // ---- command boundary --------------------------------------------
  // Every mutation goes through `applyCommand`, which validates the acting
  // country against authoritative ownership. The AI issues the same commands;
  // a future server receives them. The `order*` / `produce` helpers below just
  // stamp the player's countryId onto a command for the HUD's convenience.

  applyCommand(command: GameCommand): CommandResult {
    const result = runCommand(this, command);
    // A strategic strike lands outside the tick loop, so raise its presentation
    // event here — the one place that sees both the result and the feed.
    if (result.strike) {
      this.pendingCombat.push({
        kind: 'strike',
        attacker: result.strike.attacker,
        defender: result.strike.defender,
        provinceId: result.strike.provinceId,
        x: result.strike.x,
        z: result.strike.z,
      });
    }
    if (result.ok && (command.type === 'strike' || command.type === 'respondTreaty')) {
      this.pendingCombat.push(...reconcileAirbases(this));
    }
    return result;
  }

  orderMove(countryId: number, armyId: string, x: number, z: number, intent: 'move' | 'attack' = 'move') {
    if (intent === 'attack') {
      const provinceId = this.world.provinceAt(x, z);
      if (provinceId < 0) return { ok: false, reason: 'No province at that location.' };
      return this.applyCommand({
        type: 'attackArmy', countryId, armyId, target: { kind: 'province', provinceId, x, z },
      });
    }
    return this.applyCommand({ type: 'moveArmy', countryId, armyId, x, z });
  }

  orderStop(countryId: number, armyId: string): boolean {
    return this.applyCommand({
      type: 'stopArmy', countryId, armyId,
    }).ok;
  }

  produce(countryId: number, provinceId: number, unitTypeId: string) {
    return this.applyCommand({
      type: 'produce', countryId, provinceId, unitTypeId,
    });
  }

  build(countryId: number, provinceId: number, buildingId: import('../units/unit-types').BuildingId) {
    return this.applyCommand({
      type: 'build', countryId, provinceId, buildingId,
    });
  }

  setRally(countryId: number, provinceId: number, x: number, z: number) {
    return this.applyCommand({
      type: 'setRally', countryId, provinceId, target: { x, z },
    });
  }

  clearRally(countryId: number, provinceId: number) {
    return this.applyCommand({
      type: 'setRally', countryId, provinceId, target: null,
    });
  }

  rallyPoint(provinceId: number): { x: number; z: number } | null {
    return this.state.rallyPoints[provinceId] ?? null;
  }

  /** Flip the foreign country geographically nearest the player's capital to
   *  'ai' control, so the slice has one active opponent. Returns its id. */
  enableNearbyAi(originCountryId: number): number | null {
    const player = this.state.countries[originCountryId];
    if (!player) return null;
    const capitalId = this.world.countries.find((c) => c.id === originCountryId)
      ?.capitalProvinceId ?? -1;
    const capital = this.world.provinces.find((p) => p.id === capitalId)
      ?? this.world.provinces.find((p) => this.state.provinceOwners[p.id] === player.id);
    if (!capital) return null;

    let best: number | null = null;
    let bestDist = Infinity;
    for (const country of Object.values(this.state.countries)) {
      if (country.id === player.id || country.controller === 'player') continue;
      const home = this.world.provinces.find((p) => this.state.provinceOwners[p.id] === country.id);
      if (!home) continue;
      const d = wrappedDistance(
        capital.center[0], capital.center[1], home.center[0], home.center[1], this.world.width,
      );
      if (d < bestDist) { bestDist = d; best = country.id; }
    }
    if (best !== null) this.state.countries[best].controller = 'ai';
    return best;
  }

  claimCountry(countryId: number): boolean {
    const country = this.state.countries[countryId];
    if (!country) return false;
    if (country.controller !== 'player') cancelCountryMarketOrders(this.state, countryId);
    country.controller = 'player';
    return true;
  }

  serialize(): string {
    return serializeGameState(this.state);
  }

  /** Deep structural clone of the current state (proves serializability). */
  snapshot(): GameState {
    return cloneGameState(this.state);
  }
}
