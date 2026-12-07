/** Legacy country-development metadata retained for save compatibility.
 * Research, construction and production never depend on this value.
 */
import type { GameState } from './game-state';
import type { SimContext } from './sim-context';
import { GAME_PACE } from './pacing';

export const PHASE_MAX = 3;

export const PHASE_LABELS: Record<number, string> = {
  1: 'Phase I — Local Command',
  2: 'Phase II — Industrial Mobilization',
  3: 'Phase III — Total War',
};

/** Game-hours before legacy Phase II / III metadata advances. Current pacing: 72 h (~3 days) and 168 h (~7 days). */
const PHASE_2_TIME_HOURS = GAME_PACE.strategic.phase2FallbackHours;
const PHASE_3_TIME_HOURS = GAME_PACE.strategic.phase3FallbackHours;

/** The phase a country's own buildings already qualify it for, independent of
 *  elapsed time — used both to migrate existing saves and, every tick, to let
 *  a country advance early by actually building its way there. */
export function qualifyingPhaseFromBuildings(state: GameState, countryId: number): number {
  let hasIndustrial = false;
  let hasMissileSite = false;
  for (const [provinceId, buildings] of Object.entries(state.provinceBuildings)) {
    if (state.provinceOwners[Number(provinceId)] !== countryId) continue;
    if (buildings.tankPlant > 0 || buildings.ordnance > 0 || (buildings.shipyard ?? 0) > 0 || (buildings.airbase ?? 0) > 0) hasIndustrial = true;
    if (buildings.missileSite > 0) hasMissileSite = true;
  }
  if (hasMissileSite) return 3;
  if (hasIndustrial) return 2;
  return 1;
}

function qualifyingPhaseFromTime(gameTimeHours: number): number {
  if (gameTimeHours >= PHASE_3_TIME_HOURS) return 3;
  if (gameTimeHours >= PHASE_2_TIME_HOURS) return 2;
  return 1;
}

/** Advance (never regress) every country's phase to whatever it now
 *  qualifies for by buildings or by elapsed time, whichever is further. */
export function stepPhaseProgression(ctx: SimContext): void {
  const { clock } = ctx.state;
  const timePhase = qualifyingPhaseFromTime(clock.researchHours ?? clock.gameTimeHours);
  for (const country of Object.values(ctx.state.countries)) {
    const qualifies = Math.max(qualifyingPhaseFromBuildings(ctx.state, country.id), timePhase);
    if (qualifies > (country.phase ?? 1)) country.phase = qualifies;
  }
}
