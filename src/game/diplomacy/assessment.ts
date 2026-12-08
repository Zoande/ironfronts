import { relationKey, relationOf, type GameState } from '../game-state';
import type { WorldData } from '../world-data';
import { isMutualArticle, TREATY_KINDS, treatyHasArticle, treatyKinds, type TreatyAssessment, type TreatyKind, type TreatyQuotes } from '../treaty-rules';
import { areHostile, pairTreaties } from './treaty-effects';
import { treatyArticleIssue } from './treaties';
import { observeArmies } from '../ai/observations';
import { provinceHourlyOutput } from '../economy/province-output';
import { MARKET_REFERENCE_CENTS } from '../economy/market-rules';
import { createArmyVisibilityContext } from '../visibility';

export function assessDiplomacy(state: GameState, world: WorldData) {
  const visibility = state.fogOfWar ? createArmyVisibilityContext(state, world) : undefined;
  const knownStrength = new Map<number, Map<number, number>>();
  const strengthFor = (viewer: number): ReadonlyMap<number, number> => {
    let strength = knownStrength.get(viewer);
    if (!strength) {
      strength = new Map();
      for (const army of observeArmies(state, world, viewer, visibility)) {
        const estimate = army.units?.reduce((sum, group) => sum + group.count, 0) ?? 3;
        strength.set(army.ownerCountryId, (strength.get(army.ownerCountryId) ?? 0) + estimate);
      }
      knownStrength.set(viewer, strength);
    }
    return strength;
  };
  const neighbors = new Map<number, Set<number>>();
  const enemies = new Map<number, Set<number>>();
  const link = (index: Map<number, Set<number>>, a: number, b: number): void => {
    if (!index.has(a)) index.set(a, new Set());
    index.get(a)!.add(b);
  };
  for (const [provinceId, borders] of world.landNeighbors ?? []) {
    const owner = state.provinceOwners[provinceId];
    if (!owner) continue;
    for (const border of borders) {
      const neighbor = state.provinceOwners[border];
      if (neighbor && owner !== neighbor) link(neighbors, owner, neighbor);
    }
  }
  for (const [key, relation] of Object.entries(state.relations)) {
    if (relation !== 'war') continue;
    const [a, b] = key.split(':').map(Number);
    if (state.countries[a] && state.countries[b] && areHostile(state, a, b)) { link(enemies, a, b); link(enemies, b, a); }
  }
  return { strengthFor, neighbors, enemies, world, visibility };
}

export type DiplomacyAssessment = ReturnType<typeof assessDiplomacy>;

export function assessTreaty(
  state: GameState, intel: DiplomacyAssessment, from: number, to: number, kind: TreatyKind, replacingId?: string,
): TreatyAssessment {
  if (!state.countries[from] || !state.countries[to]) return { base: 0, penaltyPerDay: 0, unavailable: 'Unknown country.' };
  let unavailable = treatyArticleIssue(state, from, to, kind, replacingId);
  if (!isMutualArticle(kind) && unavailable === 'A treaty of this type is already pending or active.') unavailable = undefined;
  const known = intel.strengthFor(to);
  const ours = known.get(to) ?? 0, theirs = known.get(from) ?? 0;
  const strength = Math.max(-1, Math.min(1, Math.log2((theirs + 8) / (ours + 8)) / 2));
  const ourWars = intel.enemies.get(to) ?? new Set<number>();
  const theirWars = intel.enemies.get(from) ?? new Set<number>();
  const neighbor = intel.neighbors.get(to)?.has(from) ? 1 : 0;
  const commonEnemies = Math.min(2, [...theirWars].filter(id => ourWars.has(id)).length);
  const hostileNeighbors = Math.min(3, [...ourWars].filter(id => intel.neighbors.get(to)?.has(id)).length);
  const previous = pairTreaties(state, from, to);
  const betrayed = previous.some(t => t.status === 'breached' && t.endedByCountryId === from);
  const ongoingTrust = previous.some(t => t.status === 'active' && treatyKinds(t).length)
    || relationOf(state, from, to) === 'allied';
  const trust = betrayed ? -16 : ongoingTrust ? 12 : 0;
  const strain = Math.min(3, ourWars.size);
  const overseasWar = state.warStartedAtEpochMs?.[relationKey(from, to)] !== undefined && !neighbor ? 3 : 0;
  const values: Record<TreatyKind, readonly [number, number]> = {
    alliance: [48 + commonEnemies * 15 + strength * 11 + neighbor * 6 + trust - strain * 2, 1.15],
    defensivePact: [51 + commonEnemies * 12 + hostileNeighbors * 4 + strength * 10 + neighbor * 7 + trust - Math.min(3, theirWars.size) * 3, 1.25],
    rightOfWay: [58 + commonEnemies * 9 + neighbor * 6 + trust - Math.max(0, strength) * (neighbor ? 9 : 3), .9],
    ceasefire: [61 + strength * 19 + strain * 5 + overseasWar + trust, .65],
    intelligence: [66 + commonEnemies * 9 + trust + neighbor * 3 + strength * 3, .65],
    peace: [51 + strength * 23 + strain * 7 + overseasWar + trust, .8],
  };
  const [base, penaltyPerDay] = values[kind];
  return { base, penaltyPerDay, unavailable };
}

export function assessTreatyPackage(state: GameState, intel: DiplomacyAssessment, from: number, to: number, replacingId?: string): TreatyQuotes {
  const articles = Object.fromEntries(TREATY_KINDS.map(kind => {
    const incoming = pairTreaties(state, from, to).find(t => treatyHasArticle(t, kind) && t.status === 'pending' && t.toCountryId === from);
    return [kind, assessTreaty(state, intel, from, to, kind, replacingId ?? incoming?.id)];
  })) as TreatyQuotes['articles'];
  const nationalOutput = state.countries[to]?.income.funds ?? 0;
  const transferScale = 2 ** Math.round(Math.log2(Math.max(2_500, nationalOutput * 40)));
  // Only automated governments publish an asking quote. Human-controlled
  // countries do not expose a new estimate of their private assets under fog.
  if (state.fogOfWar && state.countries[to]?.controller === 'player') return { articles, transferScale };
  const provinceValues: Record<number, number> = {};
  const protectedProvinceIds: number[] = [];
  const capital = intel.world.countries.find(country => country.id === to)?.capitalProvinceId;
  let recipientProvinceCount = 0;
  for (const province of intel.world.provinces) {
    const owner = state.provinceOwners[province.id];
    if (owner !== from && owner !== to) continue;
    if (owner === to) {
      recipientProvinceCount += 1;
      if (province.id === capital) protectedProvinceIds.push(province.id);
    }
    // Geography/population are public. Foreign facilities/output remain unknown under fog.
    const knownDetails = owner === to || !state.fogOfWar;
    const output = knownDetails ? provinceHourlyOutput(state, intel.world, province.id) : undefined;
    const incomeValue = output ? output.funds + output.manpower * 4 + (['food', 'stone', 'metal', 'oil'] as const)
      .reduce((sum, resource) => sum + output[resource] * MARKET_REFERENCE_CENTS[resource] / 100, 0) : 0;
    const facilities = knownDetails ? Object.values(state.provinceBuildings[province.id] ?? {}).reduce((sum, tier) => sum + (tier ?? 0), 0) : 0;
    const friendlyBorders = (intel.world.landNeighbors?.get(province.id) ?? []).filter(id => state.provinceOwners[id] === to).length;
    const value = 5_000 + Math.sqrt(Math.max(0, province.population)) * 30
      + (province.urban ? 12_000 : 0) + (province.coastal ? 3_000 : 0)
      + incomeValue * 168 + facilities * 3_000 + Math.min(3, friendlyBorders) * 2_000
      + (intel.world.provinceOwner(province.id) === to ? 5_000 : 0);
    // This is a deliberately public asking quote, not private economic intel.
    // Coarse bands avoid transmitting exact output or facility-derived values.
    provinceValues[province.id] = Math.max(5_000, Math.round(value / 5_000) * 5_000);
  }
  return { articles, transferScale, provinceValues, protectedProvinceIds, recipientProvinceCount };
}

/** A caller publishing multiple views of the same state can share the
 * assessment, including each recipient's fog-filtered strength estimate. */
export function treatyQuotesFor(
  state: GameState, world: WorldData, viewer: number, intel = assessDiplomacy(state, world),
) {
  return Object.fromEntries(Object.values(state.countries).map(country => country.id).filter(id => id !== viewer)
    .map(countryId => [countryId, assessTreatyPackage(state, intel, viewer, countryId)]));
}
