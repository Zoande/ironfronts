/**
 * Authoritative pacing table in simulation units.
 *
 * Every duration is expressed in simulation hours and every rate is per
 * simulation hour. One simulation second equals one real second at 1x. The
 * server advances each system at its own multiplier of elapsed real time.
 */
export const GAME_PACE = {
  clock: {
    realSecondsPerSimulationSecond: 1,
    simulationHoursPerRealSecond: 1 / 3_600,
    livePumpMilliseconds: 100,
    /** Largest deterministic substep used for catch-up and extreme debug speed. */
    maximumIntegrationStepSeconds: 15 * 60,
    incomeRefreshHours: 1 / 60,
    supplyRefreshHours: 0.25,
    aiPlanningHours: 0.25,
  },
  movement: {
    /** World units per hour before road, terrain, supply and shortage effects. */
    aircraftSpeedByLevel: [0, 1, 1.04, 1.08, 1.12, 1.17, 1.22, 1.27, 1.32],
    unitWorldUnitsPerHour: {
      infantry: 70,
      'armored-car': 150,
      'light-tank': 125,
      'medium-tank': 95,
      'heavy-tank': 68,
      artillery: 55,
      militia: 59.5,
      battleship: 95,
      destroyer: 135,
      submarine: 100,
      'anti-air': 65,
      cruiser: 115,
      'light-fighter': 800,
      'medium-bomber': 650,
      'heavy-bomber': 500,
      'naval-bomber': 600,
    },
    scale: 1,
    roadMultiplier: 1.35,
    retreatMultiplier: 3,
    /** Thirty real minutes at 1x: troops must assemble transport before sailing. */
    navalDwellHours: 0.5,
  },
  training: {
    /** Level I infantry in a Level I Barracks takes 15 wall-clock minutes at 2×. */
    infantryBaseWorkHours: 0.5,
    aircraftWorkMultiplierByLevel: [0, 1, 1.5, 2, 3, 4, 5, 6.5, 8],
    landUnitWorkMultiplierByLevel: [0, 1, 3, 6, 12, 24, 48, 96, 160],
    facilityWorkRateByLevel: [0, 1, 1.5, 2, 3, 4, 6, 10, 16],
  },
  combat: {
    /** A 1v1 infantry fight lasts roughly 1.5 hours at full readiness. */
    damageScale: 12.5,
    /** Restore 15% of maximum HP over one real day at the default 6× combat speed. */
    troopHealingPerHour: 0.025 / 24,
  },
  strategic: {
    phase2FallbackHours: 72,
    phase3FallbackHours: 168,
    warheadHours: 168,
    devastationHours: 6 * 24,
  },
} as const;

export const NORMAL_GAME_SPEED = 50;
export const MIN_DEBUG_GAME_SPEED = 1;
export const MAX_DEBUG_GAME_SPEED = 10_000;

export type PacedUnitId = keyof typeof GAME_PACE.movement.unitWorldUnitsPerHour;
