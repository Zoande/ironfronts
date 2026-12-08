import type { GameState } from '../game-state';
import { areHostile } from '../diplomacy/treaty-effects';
import { awardCommanderXp } from '../commander-xp';

export interface CombatRecord {
  kills: number;
  deaths: number;
}

export interface CampaignCombatRecords {
  countries: Record<number, CombatRecord>;
  /** Present when a campaign was restored without historical combat records. */
  startedAtTick?: number;
}

/** Allocate discrete casualties in proportion to hostile damage in this pass.
 * The largest fractional shares receive the remainder, with country ID breaking ties. */
export function recordCombatCasualties(
  state: GameState, defenderId: number, casualties: number, damageByCountry: ReadonlyMap<number, number>,
): void {
  if (casualties <= 0 || !state.countries[defenderId]) return;
  const contributions = [...damageByCountry].filter(([id, amount]) =>
    id !== defenderId && amount > 0 && state.countries[id] && areHostile(state, id, defenderId));
  if (!contributions.length) return;

  const records = (state.combatRecords ??= { countries: {}, startedAtTick: state.simulationTick }).countries;
  (records[defenderId] ??= { kills: 0, deaths: 0 }).deaths += casualties;
  const total = contributions.reduce((sum, [, amount]) => sum + amount, 0);
  const shares = contributions.map(([id, amount]) => {
    const proportional = casualties * (amount / total);
    const whole = Math.floor(proportional);
    return { id, whole, remainder: proportional - whole };
  }).sort((a, b) => b.remainder - a.remainder || a.id - b.id);
  const remaining = casualties - shares.reduce((sum, share) => sum + share.whole, 0);
  for (const [index, share] of shares.entries()) {
    const kills = share.whole + Number(index < remaining);
    if (kills <= 0) continue;
    (records[share.id] ??= { kills: 0, deaths: 0 }).kills += kills;
    awardCommanderXp(state, share.id, 'kill', kills);
  }
}
