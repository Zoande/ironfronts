export { GameSession } from '../../../src/game/game-session';
export { initGameState } from '../../../src/game/scenario-init';
export { scenarioById } from '../../../src/game/scenario-catalog';
export { buildWorldData } from '../../../src/game/world-data-loader';
export { projectArmyView } from '../../../src/game/player-view';
export { computeArmyIntelligence, computeArmyVisibility, friendlyVisionSources } from '../../../src/game/visibility';
export { sharesVision } from '../../../src/game/diplomacy/treaty-effects';
export { legalRetreatPaths } from '../../../src/game/combat';
export type { CombatEvent } from '../../../src/game/combat';
export { nearestNode, edgeIdBetween, edgePolyline } from '../../../src/game/movement/graph';
export { findPath } from '../../../src/game/movement/pathfind';
export { UNIT_TYPES, BASE_UNIT_IDS, baseUnitId, unitType } from '../../../src/game/units/unit-catalog';
export {
  TRANSPORT_TYPES, transportType, countryTransportLevel, createTransportManifestation,
  beginTransportManifestation, endTransportManifestation, activeTransportStats,
  transportShipCount, transportHp, transportMaxHp, transportHealthFraction,
  damageTransportCargo, damageTransport, syncCargoFromTransport, combatDomain,
} from '../../../src/game/naval/transport';
export type {
  CombatDomain, NavalUnitKind, NavalTargetClass, NavalUnitStats,
  TransportCargoGroup, TransportManifestation,
} from '../../../src/game/naval/transport';
export { currentMovementLeg, remainingOrderTravelHours } from '../../../src/game/units/movement';
export { activeMovementWait, delayUnavailable } from '../../../src/game/movement/delay';
export { BUILDINGS } from '../../../src/game/construction';
export { aircraftFacilitySiteBlock, buildOptions } from '../../../src/game/construction';
export { operationalAirbase } from '../../../src/game/air/bases';
export { provinceQueueLimitReason } from '../../../src/game/province-queue-limit';
export { producibleUnits, unitProductionWorkRate, UNIT_PRODUCTION_RATE_BY_LEVEL } from '../../../src/game/production';
export {
  declareWar, endAlliance, proposeDiplomacy, respondDiplomacy, sendDiplomaticMessage,
} from '../../../src/game/diplomacy';
export type {
  GameState, CountryState, DiplomacyMessage, DiplomacyProposal, Relation,
  ProvinceEconomy, PhysicalResource, ResourcePotential, UpkeepResource,
  TechnologyBranch, TechnologyLevels, ResearchState,
  WorldWeather,
} from '../../../src/game/game-state';
export { automaticWeatherForDay, updateRealWeather, setWeatherMode } from '../../../src/game/weather';
export {
  generateResourcePotential, deterministicResourceNoise,
  gaussianHubContribution, resourceHubSpread, wrappedWorldDistance,
} from '../../../src/game/economy/resource-generation';
export { provinceHourlyOutput } from '../../../src/game/economy/province-output';
export { fitsStockpile } from '../../../src/game/economy/stockpile-cap';
export { marketFillableAmount } from '../../../src/game/economy/market';
export { treatyQuotesFor } from '../../../src/game/diplomacy/assessment';
export { RESOURCE_HUBS } from '../../../src/game/economy/resource-hubs';
export { runEconomySimulation } from '../../../src/game/economy/simulator';
export type { GameCommand, CommandResult } from '../../../src/game/commands';
export type { WorldData } from '../../../src/game/world-data';
export type { LandGraph } from '../../../src/game/movement/graph';
export type { PlayerArmyView } from '../../../src/game/player-view';

export {
  FIXED_STEP_SECONDS, FIXED_STEP_HOURS, MAX_SIMULATION_STEP_SECONDS,
  MAX_SIMULATION_STEP_HOURS, gameEpochMs, INITIAL_GAME_EPOCH_MS,
} from '../../../src/game/time';
export {
  GAME_PACE, NORMAL_GAME_SPEED, MIN_DEBUG_GAME_SPEED, MAX_DEBUG_GAME_SPEED,
} from '../../../src/game/pacing';
export { DEFAULT_SIMULATION_SPEEDS, SIMULATION_SPEED_TRACKS, uniformSimulationSpeeds, type SimulationSpeeds, type SimulationSpeedTrack } from '../../../src/game/session/simulation-speeds';
export { movementEdgeAllowed } from '../../../src/game/units/movement';
export { parseGameState } from '../../../src/game/state-schema';
export {
  TECHNOLOGY_BRANCHES, TECHNOLOGY_HOURS_BY_LEVEL, TECHNOLOGY_LABELS, technologyResearchHours,
  TECHNOLOGY_MAX_LEVEL, initialTechnologyLevels, startResearch, stepTechnology,
} from '../../../src/game/technology';

export { armyUpgradeQuote } from '../../../src/game/units/upgrades';

export { navalLaunchPoint, shipyardLaunchPoint } from '../../../src/game/naval/navigation';

export { mergeFormationAt } from '../../../src/game/units/formation-merging';
