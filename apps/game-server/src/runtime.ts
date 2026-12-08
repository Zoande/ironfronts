import {
  aircraftFacilitySiteBlock, operationalAirbase, navalLaunchPoint, shipyardLaunchPoint, GameSession, UNIT_TYPES, BUILDINGS, nearestNode, unitType,
  setWeatherMode, updateRealWeather, fitsStockpile, mergeFormationAt,
  type GameCommand, type GameState, type WorldData,
} from '@ironfronts/game-core';
import {
  PROTOCOL_VERSION,
  type CommandPayload, type GameLobby, type PlayerProjection, type PresentationCatalogs,
} from '@ironfronts/protocol';
import { projectFor } from './projection';
import { createProjectionContext, type ProjectionBatch } from './projection-context';
import { SIMULATION_INTERVAL_MS, SIMULATION_TICK_HOURS } from './timing';
import { config } from './config';

export class GameRuntime {
  readonly session: GameSession;
  readonly seatsByAccount = new Map<string, number>();
  readonly accountsByCountry = new Map<number, string>();
  private readonly usernamesByCountry = new Map<number, string>();
  readonly catalogs: PresentationCatalogs = {
    units: UNIT_TYPES.map((unit) => ({ ...unit })),
    buildings: Object.entries(BUILDINGS).map(([id, building]) => ({ id, ...building })),
  };

  constructor(readonly world: WorldData, snapshot?: GameRuntimeSnapshot) {
    this.session = snapshot
      ? GameSession.restore(snapshot.state, world, config.simulationSpeed, config.simulationSpeeds)
      : GameSession.create({
        scenarioId: config.scenarioId, theater: 'global', startDate: '1 Sep 1939',
        playerCountryId: 0, sandbox: false,
      }, world, config.simulationSpeed, config.simulationSpeeds);
    if (snapshot) {
      for (const [accountId, countryId, username] of snapshot.seats) {
        if (!accountId || this.seatsByAccount.has(accountId) || !this.session.state.countries[countryId] || this.accountsByCountry.has(countryId)) {
          throw new Error('Persisted country assignments are invalid.');
        }
        this.seatsByAccount.set(accountId, countryId);
        this.accountsByCountry.set(countryId, accountId);
        if (typeof username === 'string' && username) this.usernamesByCountry.set(countryId, username);
      }
    }
  }

  catchUp(hours: number, restartAt: number): void {
    this.session.tick(hours, { planAi: false, replayRealTime: true, wallTimeMs: restartAt,
      movementWallInterval: { startEpochMs: restartAt - hours * 3_600_000, endEpochMs: restartAt } });
  }

  tick(hours: number, movementWallInterval?: import('../../../src/game/movement/delay').MovementWallInterval): void {
    this.session.tick(hours, { movementWallInterval });
  }

  lobby(accountId?: string): GameLobby {
    const cityCounts = new Map<number, number>();
    for (const province of this.world.provinces) {
      if (!province.urban) continue;
      const owner = this.session.state.provinceOwners[province.id];
      cityCounts.set(owner, (cityCounts.get(owner) ?? 0) + 1);
    }
    const territorialCountryIds = new Set(Object.values(this.session.state.provinceOwners));
    const assignedCountryId = accountId ? this.seatsByAccount.get(accountId) ?? null : null;
    return {
      gameId: config.gameId,
      name: config.gameName,
      gameVersion: config.gameVersion,
      protocolVersion: PROTOCOL_VERSION,
      assignedCountryId,
      // The lobby map shows every territorial country. `join` still enforces
      // the scenario's five-city eligibility list authoritatively.
      countries: Object.values(this.session.state.countries)
        .filter((country) => country.id === assignedCountryId || territorialCountryIds.has(country.id))
        .sort((a, b) => a.id - b.id)
        .map((country) => ({
          id: country.id,
          name: country.name,
          color: country.color,
          startingCities: cityCounts.get(country.id) ?? 0,
          claimed: this.accountsByCountry.has(country.id),
        })),
    };
  }

  join(accountId: string, countryId: number, username?: string): { ok: true; countryId: number } | { ok: false; reason: string } {
    const existing = this.seatsByAccount.get(accountId);
    if (existing !== undefined) {
      if (existing !== countryId) return { ok: false, reason: 'This account is already permanently assigned.' };
      if (username) this.usernamesByCountry.set(countryId, username);
      return { ok: true, countryId };
    }
    if (!this.session.diagnostics.eligibleCountryIds.includes(countryId)) {
      return { ok: false, reason: 'Country is not eligible for play.' };
    }
    if (!Object.values(this.session.state.provinceOwners).some((owner) => owner === countryId)) {
      return { ok: false, reason: 'Country no longer owns territory.' };
    }
    if (this.accountsByCountry.has(countryId)) return { ok: false, reason: 'Country is already claimed.' };
    this.seatsByAccount.set(accountId, countryId);
    this.accountsByCountry.set(countryId, accountId);
    if (username) this.usernamesByCountry.set(countryId, username);
    this.session.claimCountry(countryId);
    return { ok: true, countryId };
  }

  seat(accountId: string): number | null { return this.seatsByAccount.get(accountId) ?? null; }
  seatsWithoutUsernames(): string[] {
    return [...this.seatsByAccount].filter(([, countryId]) => !this.usernamesByCountry.has(countryId))
      .map(([accountId]) => accountId);
  }

  backfillSeatUsernames(usernames: readonly { accountId: string; username: string }[]): boolean {
    let updated = false;
    for (const { accountId, username } of usernames) {
      const countryId = this.seatsByAccount.get(accountId);
      if (countryId === undefined || this.usernamesByCountry.has(countryId)) continue;
      this.usernamesByCountry.set(countryId, username);
      updated = true;
    }
    return updated;
  }

  snapshot(): GameRuntimeSnapshot {
    const seats: GameRuntimeSnapshot['seats'] = [...this.seatsByAccount].map(([accountId, countryId]) => {
      const username = this.usernamesByCountry.get(countryId);
      return username ? [accountId, countryId, username] : [accountId, countryId];
    });
    return { version: 2, state: this.session.snapshot(), seats };
  }
  projection(
    countryId: number, simulationSpeedMultiplier = this.session.campaignMultiplier, batch?: ProjectionBatch,
  ): PlayerProjection {
    const gameHoursPerRealSecond = SIMULATION_TICK_HOURS * 1_000 / SIMULATION_INTERVAL_MS
      * simulationSpeedMultiplier;
    const shared = batch ? (batch.shared ??= createProjectionContext(this.session.state, this.world)) : undefined;
    const projection = projectFor(this.session.state, this.world, this.session.graph, countryId,
      gameHoursPerRealSecond, batch?.sampledAtEpochMs ?? Date.now(),
      simulationSpeedMultiplier === this.session.campaignMultiplier ? this.session.simulationSpeeds : undefined, shared);
    // Public data is shared within a batch. Annotate a copy so a standalone
    // projection or another viewer cannot mutate the shared snapshot.
    projection.countries = { ...projection.countries };
    for (const [id, username] of this.usernamesByCountry) {
      const country = projection.countries[id];
      if (country?.controller === 'player') projection.countries[id] = { ...country, username };
    }
    return projection;
  }

  command(countryId: number, payload: CommandPayload) {
    if ((payload.type === 'moveArmy' || payload.type === 'retreatArmy'
      || (payload.type === 'splitArmy' && !payload.attackTarget))
      && (payload.x === undefined || payload.z === undefined
        || payload.x < 0 || payload.x > this.world.width || payload.z < 0 || payload.z > this.world.height)) {
      return { ok: false, reason: 'Target is outside the world.' };
    }
    const attackTarget = payload.type === 'attackArmy' ? payload.target
      : payload.type === 'splitArmy' ? payload.attackTarget : undefined;
    if (attackTarget?.kind === 'province' && attackTarget.x !== undefined && attackTarget.z !== undefined
      && (attackTarget.x < 0 || attackTarget.x > this.world.width
        || attackTarget.z < 0 || attackTarget.z > this.world.height)) {
      return { ok: false, reason: 'Target is outside the world.' };
    }
    if (payload.type === 'strike'
      && (payload.x < 0 || payload.x > this.world.width
        || payload.z < 0 || payload.z > this.world.height)) {
      return { ok: false, reason: 'Target is outside the world.' };
    }
    const command = { ...payload, countryId } as GameCommand;
    return this.session.applyCommand(command);
  }

  updateWeather(nowEpochMs = Date.now()): boolean {
    return updateRealWeather(this.session.state, nowEpochMs);
  }

  setWeatherMode(mode: 'automatic' | 'forced-clear' | 'forced-rain', nowEpochMs = Date.now()): void {
    setWeatherMode(this.session.state, mode, nowEpochMs);
  }

  cheatBuild(provinceId: number, buildingId: keyof typeof BUILDINGS, level: number): { ok: boolean; message: string } {
    const province = this.world.provinces.find((entry) => entry.id === provinceId);
    if (!province) return { ok: false, message: `Province ${provinceId} does not exist.` };
    const definition = BUILDINGS[buildingId];
    if (!definition || !Number.isInteger(level) || level < 1 || level > definition.tiers.length) {
      return { ok: false, message: 'Invalid building or level.' };
    }
    if (buildingId === 'shipyard' && !shipyardLaunchPoint(this.world, provinceId)) {
      return { ok: false, message: 'Shipyards require a city with navigable sea access.' };
    }
    const siteBlock = aircraftFacilitySiteBlock(buildingId, province.urban);
    if (siteBlock) return { ok: false, message: siteBlock };
    const buildings = this.session.state.provinceBuildings[provinceId] ??= {
      barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0,
    };
    buildings[buildingId] = Math.max(buildings[buildingId] ?? 0, level);
    const queue = this.session.state.constructionQueues[provinceId]?.filter(
      order => order.buildingId !== buildingId || (order.targetTier ?? 1) > level,
    );
    if (queue?.length) this.session.state.constructionQueues[provinceId] = queue;
    else delete this.session.state.constructionQueues[provinceId];
    this.session.refreshDerivedState();
    return { ok: true, message: `${definition.label} Level ${level} completed in province ${provinceId}.` };
  }

  cheatSpawnUnit(provinceId: number, countryId: number, unitTypeId: string): { ok: boolean; message: string } {
    const province = this.world.provinces.find((entry) => entry.id === provinceId);
    const country = this.session.state.countries[countryId];
    const definition = UNIT_TYPES.find((entry) => entry.id === unitTypeId);
    if (!province) return { ok: false, message: `Province ${provinceId} does not exist.` };
    if (!country) return { ok: false, message: `Country ${countryId} does not exist.` };
    if (!definition) return { ok: false, message: `Unit ${unitTypeId} does not exist.` };
    const launch = definition.domain === 'naval' ? navalLaunchPoint(this.world, provinceId) : null;
    if (definition.domain === 'naval' && !launch) return {ok:false,message:'Warships need a navigable coastal province.'};
    const aircraft = definition.domain === 'air';
    if (aircraft && !operationalAirbase(this.session, countryId, provinceId)) {
      return { ok: false, message: 'Aircraft need an owned operational airbase.' };
    }
    const nodeId = nearestNode(this.session.graph, province.center[0], province.center[1]);
    if (nodeId < 0 && !aircraft) return { ok: false, message: `Province ${provinceId} has no reachable road node.` };
    const id = `army-${this.session.state.nextArmyId++}`;
    this.session.state.armies[id] = {
      id, ownerCountryId: countryId, name: `${definition.name} ${id}`,
      nameOrigin: { kind: 'generated' },
      x: aircraft ? province.center[0] : launch?.x ?? this.session.graph.nodeX[nodeId],
      z: aircraft ? province.center[1] : launch?.z ?? this.session.graph.nodeZ[nodeId], graphNodeId: Math.max(0, nodeId),
      ...(aircraft ? { air: { mode: 'grounded' as const, homeProvinceId: provinceId } } : {}),
      edge: null, units: [{ typeId: unitTypeId, count: 1, hp: unitType(unitTypeId).maxHp, experience: 0 }],
      status: definition.domain === 'naval' ? 'atSea' : 'idle', order: null,
      lastGraphNodeId: null,
      suspendedOrder: null, battleFrontIds: [], retreat: null,
      artillery: { targetArmyId: null, manualTarget: false }, navalCrossing: null, transport: null,
      stance: 'attack-defend', inSupply: true,
    };
    mergeFormationAt(this.session, this.session.state.armies[id]);
    this.session.refreshDerivedState();
    return { ok: true, message: `${definition.name} spawned for country ${countryId} in province ${provinceId}.` };
  }

  cheatGiveResource(countryId: number, resource: keyof GameState['countries'][number]['stockpile'], amount: number): { ok: boolean; message: string } {
    const country = this.session.state.countries[countryId];
    if (!country) return { ok: false, message: `Country ${countryId} does not exist.` };
    if (!Number.isFinite(amount) || amount <= 0) return { ok: false, message: 'Amount must be positive.' };
    if (!fitsStockpile(country, resource, amount)) return { ok: false, message: `Not enough ${resource} storage.` };
    country.stockpile[resource] += amount;
    return { ok: true, message: `Added ${amount.toLocaleString()} ${resource} to ${country.name} (${countryId}).` };
  }
}

export interface GameRuntimeSnapshot {
  version: 2;
  state: GameState;
  seats: Array<[accountId: string, countryId: number, username?: string]>;
}
