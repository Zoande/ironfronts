import { STARTING_COUNTRY_REPUTATION, type GameState } from '../game-state';
import { isMutualArticle, REAL_DAY_MS, treatyArticles, treatyResourceTransferValue, type Treaty, type TreatyKind } from '../treaty-rules';

const MAX_CANCELLATION_PENALTY = 30;
const commitmentWeight: Record<TreatyKind, number> = {
  intelligence: 4, rightOfWay: 5, defensivePact: 8, ceasefire: 8, peace: 10, alliance: 12,
};

export function changeTreatyReputation(state: GameState, countryId: number, change: number): void {
  if (!change) return;
  const reputation = state.countryReputation ??= {};
  reputation[countryId] = (reputation[countryId] ?? STARTING_COUNTRY_REPUTATION) + change;
}

export function earlyCancellationPenalty(treaty: Treaty, now: number): number {
  const duration = treaty.durationDays * REAL_DAY_MS;
  const signedAt = treaty.acceptedAtEpochMs ?? treaty.createdAtEpochMs;
  const remaining = Math.min(1, Math.max(0, 1 - (now - signedAt) / duration));
  if (!remaining) return 0;

  const articles = treatyArticles(treaty);
  const commitments = new Set<TreatyKind>();
  let weight = 0;
  let provinces = 0;
  let transferValue = 0;
  for (const article of [...articles.from, ...articles.to]) {
    switch (article.kind) {
      case 'provinceTransfer':
        provinces += 1;
        break;
      case 'countryTransfer':
        provinces += article.provinceIds?.length ?? 1;
        break;
      case 'transfer':
        transferValue += treatyResourceTransferValue(article.resource, article.amount);
        break;
      default:
        if (!isMutualArticle(article.kind) || !commitments.has(article.kind)) weight += commitmentWeight[article.kind];
        commitments.add(article.kind);
    }
  }
  // Square-root and logarithmic scaling keep large one-off concessions from
  // overwhelming the diplomatic commitments in the package.
  weight += 3 * Math.sqrt(provinces) + 2 * Math.log1p(transferValue / 10_000);
  return Math.min(MAX_CANCELLATION_PENALTY, weight) * remaining;
}
