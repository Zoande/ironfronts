import { relationOf, setRelation, type GameState } from '../game-state';
import { activeTreaty, pairTreaties, saveTreaty, withdrawDirectTrades } from './treaty-effects';
import { treatyHasArticle, treatyKinds } from '../treaty-rules';

export function warDeclarationBlock(state: GameState, from: number, to: number): string | undefined {
  if (activeTreaty(state, from, to, 'alliance') || activeTreaty(state, from, to, 'peace')) {
    return 'Cancel the treaty before declaring war.';
  }
  return undefined;
}

function beginWar(state: GameState, aggressor: number, defender: number, now: number): void {
  setRelation(state, aggressor, defender, 'war', now);
  for (const treaty of pairTreaties(state, aggressor, defender)) {
    if (treaty.status !== 'active' && treaty.status !== 'pending') continue;
    if (!treatyKinds(treaty).length) continue;
    saveTreaty(state, { ...treaty, status: treaty.status === 'active' ? 'breached' : 'withdrawn',
      endedAtEpochMs: now, endedByCountryId: aggressor });
  }
  withdrawDirectTrades(state, aggressor, defender);
}

/** Only the primary declaration gets calls to defend. */
export function declareTreatyWar(state: GameState, aggressor: number, defender: number, now = Date.now()): void {
  if (aggressor === defender || relationOf(state, aggressor, defender) === 'war') return;
  const defenders = new Set<number>();
  for (const treaty of Object.values(state.treaties ?? {})) {
    if (treaty.status !== 'active') continue;
    if (treaty.fromCountryId === defender && treatyHasArticle(treaty, 'defensivePact', treaty.toCountryId)) defenders.add(treaty.toCountryId);
    if (treaty.toCountryId === defender && treatyHasArticle(treaty, 'defensivePact', treaty.fromCountryId)) defenders.add(treaty.fromCountryId);
  }
  beginWar(state, aggressor, defender, now);
  if (!defenders.size) return;
  for (const partner of defenders) {
    if (partner !== aggressor && state.countries[partner] && relationOf(state, aggressor, partner) !== 'war') {
      beginWar(state, aggressor, partner, now);
    }
  }
}

export function breakCeasefire(state: GameState, entrant: number, host: number, now: number): void {
  const treaty = activeTreaty(state, entrant, host, 'ceasefire');
  if (treaty) saveTreaty(state, { ...treaty, status: 'breached', endedAtEpochMs: now, endedByCountryId: entrant });
}
