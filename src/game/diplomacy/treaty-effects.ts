import { relationKey, relationOf, type GameState } from '../game-state';
import { REAL_DAY_MS, treatyHasArticle, treatyKinds, type Treaty, type LegacyTreatyKind } from '../treaty-rules';
import { normalizeDiplomacySequence } from '../diplomacy';

export const MAX_PENDING_TREATIES_PER_PAIR = 4;
export const MAX_PENDING_TREATIES_PER_SENDER = 24;
export const MAX_PENDING_TREATIES = 512;
export const MAX_RECENT_TREATY_HISTORY = 256;
export const TREATY_OFFER_LIFETIME_MS = 2 * REAL_DAY_MS;

/** Bounded hot history; retain one betrayal per directed pair so spam cannot erase trust. */
export function maintainTreaties(state: GameState, now: number): void {
  if (!state.treaties) return;
  const all = Object.values(state.treaties).sort((a, b) => a.createdAtEpochMs - b.createdAtEpochMs || a.id.localeCompare(b.id));
  const pairs = new Map<string, number>(), senders = new Map<number, number>();
  let pending = 0;
  let changed = false;
  const live: Treaty[] = [], history: Treaty[] = [];
  for (let treaty of all) {
    if (treaty.status === 'active' && !treatyKinds(treaty).length) {
      treaty = { ...treaty, status: 'completed', endedAtEpochMs: treaty.acceptedAtEpochMs ?? treaty.createdAtEpochMs };
      changed = true;
    }
    if (treaty.status === 'pending') {
      const pair = relationKey(treaty.fromCountryId, treaty.toCountryId);
      if (now - treaty.createdAtEpochMs >= TREATY_OFFER_LIFETIME_MS || pending >= MAX_PENDING_TREATIES
        || (pairs.get(pair) ?? 0) >= MAX_PENDING_TREATIES_PER_PAIR
        || (senders.get(treaty.fromCountryId) ?? 0) >= MAX_PENDING_TREATIES_PER_SENDER) {
        treaty = { ...treaty, status: 'expired', endedAtEpochMs: now };
        changed = true;
      } else {
        pending += 1;
        pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
        senders.set(treaty.fromCountryId, (senders.get(treaty.fromCountryId) ?? 0) + 1);
      }
    }
    (treaty.status === 'pending' || treaty.status === 'active' ? live : history).push(treaty);
  }
  history.sort((a, b) => (b.endedAtEpochMs ?? b.createdAtEpochMs) - (a.endedAtEpochMs ?? a.createdAtEpochMs)
    || b.id.localeCompare(a.id));
  const breaches = new Set<string>();
  const retained = history.filter((treaty, index) => {
    const key = `${relationKey(treaty.fromCountryId, treaty.toCountryId)}:${treaty.endedByCountryId}`;
    const latestBreach = treaty.status === 'breached' && !breaches.has(key);
    if (latestBreach) breaches.add(key);
    return index < MAX_RECENT_TREATY_HISTORY || latestBreach;
  });
  if (changed || retained.length !== history.length) {
    // Compaction must never make a legacy allocator reuse a removed record ID.
    normalizeDiplomacySequence(state);
    state.treaties = Object.fromEntries([...live, ...retained].map(treaty => [treaty.id, treaty]));
  }
}

interface TreatyIndex { pairs: Map<string, Treaty[]>; ceasefireCountries: Set<number> }
const indexes = new WeakMap<Record<string, Treaty>, TreatyIndex>();

function indexFor(treaties: Record<string, Treaty>): TreatyIndex {
  const cached = indexes.get(treaties);
  if (cached) return cached;
  const pairs = new Map<string, Treaty[]>();
  const ceasefireCountries = new Set<number>();
  for (const treaty of Object.values(treaties)) {
    const key = relationKey(treaty.fromCountryId, treaty.toCountryId);
    const pair = pairs.get(key) ?? [];
    pair.push(treaty);
    pairs.set(key, pair);
    if (treaty.status === 'active' && treatyHasArticle(treaty, 'ceasefire')) {
      ceasefireCountries.add(treaty.fromCountryId);
      ceasefireCountries.add(treaty.toCountryId);
    }
  }
  const index = { pairs, ceasefireCountries };
  indexes.set(treaties, index);
  return index;
}

export function pairTreaties(state: GameState, a: number, b: number): readonly Treaty[] {
  return state.treaties ? indexFor(state.treaties).pairs.get(relationKey(a, b)) ?? [] : [];
}

export function saveTreaty(state: GameState, treaty: Treaty): void {
  state.treaties = { ...state.treaties, [treaty.id]: treaty };
  maintainTreaties(state, treaty.endedAtEpochMs ?? treaty.acceptedAtEpochMs ?? treaty.createdAtEpochMs);
}

export function activeTreaty(state: GameState, a: number, b: number, kind: LegacyTreatyKind, committingCountry?: number): Treaty | undefined {
  return pairTreaties(state, a, b).find(treaty => treaty.status === 'active' && treatyHasArticle(treaty, kind, committingCountry));
}

export function hasCeasefire(state: GameState, countryId: number): boolean {
  return state.treaties ? indexFor(state.treaties).ceasefireCountries.has(countryId) : false;
}

export function areHostile(state: GameState, a: number, b: number): boolean {
  return relationOf(state, a, b) === 'war' && !activeTreaty(state, a, b, 'ceasefire');
}

export function hasPassage(state: GameState, a: number, b: number): boolean {
  return a === b || relationOf(state, a, b) === 'allied' || Boolean(activeTreaty(state, a, b, 'rightOfWay', b));
}

export function sharesVision(state: GameState, a: number, b: number): boolean {
  return a === b || relationOf(state, a, b) === 'allied' || Boolean(activeTreaty(state, a, b, 'intelligence', b));
}

export function permitsDirectTrade(state: GameState, a: number, b: number): boolean {
  return relationOf(state, a, b) === 'allied';
}

export function withdrawDirectTrades(state: GameState, a: number, b: number): void {
  if (permitsDirectTrade(state, a, b)) return;
  for (const proposal of Object.values(state.resourceTradeProposals ?? {})) {
    if (proposal.status !== 'pending' || relationKey(proposal.fromCountryId, proposal.toCountryId) !== relationKey(a, b)) continue;
    proposal.status = 'withdrawn';
    proposal.resolvedAtTick = state.simulationTick;
  }
}
