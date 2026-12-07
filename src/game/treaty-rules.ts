import { MARKET_REFERENCE_CENTS } from './economy/market-rules';

export const TREATY_KINDS = ['alliance', 'defensivePact', 'rightOfWay', 'ceasefire', 'intelligence', 'peace'] as const;
export type TreatyKind = typeof TREATY_KINDS[number];
export type LegacyTreatyKind = TreatyKind | 'tradeAccord';
export const TREATY_RESOURCES = ['funds', 'food', 'stone', 'metal', 'oil', 'warheads'] as const;
export type TreatyResource = typeof TREATY_RESOURCES[number];
export const TREATY_SIDES = ['from', 'to'] as const;
export type TreatySide = typeof TREATY_SIDES[number];
export type TerritorialTreatyArticle =
  | { kind: 'provinceTransfer'; provinceId: number }
  | { kind: 'countryTransfer'; countryId: number; provinceIds?: number[] };
export type TerritorialTreatyKind = TerritorialTreatyArticle['kind'];
export type TreatyArticle = { kind: TreatyKind } | { kind: 'transfer'; resource: TreatyResource; amount: number }
  | TerritorialTreatyArticle;
export type TreatyArticles = Record<TreatySide, TreatyArticle[]>;
export const MAX_TREATY_ARTICLES_PER_SIDE = 32;
export const MAX_TREATY_TRANSFER = 1_000_000;
export const MAX_TREATY_NAME = 72;
export const TREATY_STATUSES = ['pending', 'active', 'completed', 'expired', 'rejected', 'withdrawn', 'amended', 'cancelled', 'breached'] as const;
export type TreatyStatus = typeof TREATY_STATUSES[number];
export const REAL_DAY_MS = 86_400_000;
export const MAX_TREATY_DAYS = 30;
export const AI_TREATY_ACCEPTANCE = 65;

export interface TreatyTerms { durationDays: number; name?: string; articles?: TreatyArticles; kind?: LegacyTreatyKind }
export interface Treaty extends TreatyTerms {
  id: string;
  fromCountryId: number;
  toCountryId: number;
  status: TreatyStatus;
  createdAtEpochMs: number;
  createdAtTick: number;
  acceptedAtEpochMs?: number;
  endedAtEpochMs?: number;
  amendedFromId?: string;
  endedByCountryId?: number;
}

export interface TreatyAssessment {
  base: number;
  penaltyPerDay: number;
  unavailable?: string;
}

export interface TreatyQuotes {
  articles: Record<TreatyKind, TreatyAssessment>;
  transferScale: number;
  /** Public bargaining values in coarse bands, shared by composer and AI decision. */
  provinceValues?: Record<number, number>;
  protectedProvinceIds?: number[];
  recipientProvinceCount?: number;
}

export const TREATY_DETAILS: Record<LegacyTreatyKind, { label: string; description: string; color: string }> = {
  alliance: { label: 'Alliance', description: 'Share map intelligence and allow each other’s armies to cross your territory.', color: '#365785' },
  defensivePact: { label: 'Defensive Pact', description: 'The pledging country joins the other country’s defensive wars. Calls to defend stop with the direct signatory.', color: '#8bbdd5' },
  rightOfWay: { label: 'Right of Way', description: 'The granting country opens its territory to the other country’s armies.', color: '#406948' },
  ceasefire: { label: 'Ceasefire', description: 'Suspend hostilities while remaining at war. Crossing into the other party’s territory breaks the ceasefire.', color: '#ca823d' },
  intelligence: { label: 'Intelligence Sharing', description: 'The granting country shares its map visibility and spotted forces with the other country.', color: '#8f80b2' },
  tradeAccord: { label: 'Trade Accord', description: 'Exchange direct resource offers outside the public Market Exchange.', color: '#b5a05d' },
  peace: { label: 'Peace Treaty', description: 'End the war and bar new declarations between both parties while the treaty remains active.', color: '#b8bbae' },
};

export const TREATY_RESOURCE_LABELS: Record<TreatyResource, string> = {
  funds: 'Funds', food: 'Food', stone: 'Stone', metal: 'Metal', oil: 'Oil', warheads: 'Warheads',
};

export const TERRITORIAL_TREATY_LABELS: Record<TerritorialTreatyKind, string> = {
  provinceTransfer: 'Province Transfer',
  countryTransfer: 'Country Transfer',
};

export function isTerritorialArticle(article: TreatyArticle): article is TerritorialTreatyArticle {
  return article.kind === 'provinceTransfer' || article.kind === 'countryTransfer';
}

export function treatyArticleKey(article: TreatyArticle): string {
  switch (article.kind) {
    case 'transfer': return article.resource;
    case 'provinceTransfer': return `province-${article.provinceId}`;
    case 'countryTransfer': return `country-${article.countryId}`;
    default: return article.kind;
  }
}

export function isMutualArticle(kind: TreatyArticle['kind']): boolean {
  return kind === 'alliance' || kind === 'ceasefire' || kind === 'peace';
}

export function treatyArticles(terms: TreatyTerms): TreatyArticles {
  if (terms.articles) return terms.articles;
  const kind = terms.kind;
  return kind && kind !== 'tradeAccord' ? { from: [{ kind }], to: [{ kind }] } : { from: [], to: [] };
}

export function singleTreatyTerms(kind: TreatyKind, durationDays: number): TreatyTerms {
  return { articles: { from: [{ kind }], to: [{ kind }] }, durationDays };
}

export function treatyKinds(terms: TreatyTerms): LegacyTreatyKind[] {
  if (!terms.articles && terms.kind) return [terms.kind];
  const articles = treatyArticles(terms);
  return [...new Set([...articles.from, ...articles.to].flatMap(article => article.kind === 'transfer' || isTerritorialArticle(article) ? [] : [article.kind]))];
}

export function treatyHasArticle(treaty: Treaty, kind: LegacyTreatyKind, committingCountry?: number): boolean {
  if (!treaty.articles) return treaty.kind === kind;
  if (committingCountry === undefined) return treatyKinds(treaty).includes(kind);
  const side = committingCountry === treaty.fromCountryId ? 'from' : 'to';
  return treaty.articles[side].some(article => article.kind === kind);
}

export function treatyTitle(terms: TreatyTerms): string {
  const kinds = treatyKinds(terms);
  const articles = treatyArticles(terms);
  const transfersTerritory = [...articles.from, ...articles.to].some(isTerritorialArticle);
  return terms.name || (kinds.length === 1 ? TREATY_DETAILS[kinds[0]].label : kinds.length ? 'Diplomatic Treaty'
    : transfersTerritory ? 'Territorial Transfer' : 'Resource Exchange');
}

function treatyTransferValue(articles: readonly TreatyArticle[], valuePerProvince: number, values?: Record<number, number>): number {
  return articles.reduce((total, article) => {
    if (article.kind === 'provinceTransfer') return total + (values?.[article.provinceId] ?? valuePerProvince);
    if (article.kind === 'countryTransfer') return total + (article.provinceIds ?? []).reduce(
      (sum, id) => sum + (values?.[id] ?? valuePerProvince), 0);
    if (article.kind !== 'transfer') return total;
    const price = article.resource === 'funds' ? 1 : article.resource === 'warheads' ? 10_000 : MARKET_REFERENCE_CENTS[article.resource] / 100;
    return total + article.amount * price;
  }, 0);
}

export function packageAcceptance(quotes: TreatyQuotes, terms: TreatyTerms): number {
  const articles = treatyArticles(terms);
  const provinces = (side: readonly TreatyArticle[]): number[] => side.flatMap(article => article.kind === 'provinceTransfer'
    ? [article.provinceId] : article.kind === 'countryTransfer' ? article.provinceIds ?? [] : []);
  const outgoing = provinces(articles.to);
  if (outgoing.some(id => quotes.protectedProvinceIds?.includes(id))) return 0;
  if (outgoing.length && quotes.recipientProvinceCount !== undefined
    && quotes.recipientProvinceCount - outgoing.length + provinces(articles.from).length <= 0) return 0;
  const kinds = treatyKinds(terms).filter(kind => kind !== 'tradeAccord');
  const settlements = kinds.includes('peace');
  let base = 62;
  let penaltyPerDay = 0;
  if (kinds.length) {
    base = 0;
    for (const kind of kinds) {
      const quote = quotes.articles[kind];
      if (quote.unavailable && !(settlements && quote.unavailable === 'End the war before proposing this article.')) return 0;
      const ours = articles.to.some(article => article.kind === kind);
      const theirs = articles.from.some(article => article.kind === kind);
      base += quote.base + (ours === theirs ? 0 : ours ? -15 : 12);
      penaltyPerDay = Math.max(penaltyPerDay, quote.penaltyPerDay);
    }
    base /= kinds.length;
    base -= Math.max(0, kinds.length - 1) * 2;
  }
  const valuePerProvince = Math.max(25_000, quotes.transferScale * 2);
  const gain = treatyTransferValue(articles.from, valuePerProvince, quotes.provinceValues);
  const cost = treatyTransferValue(articles.to, valuePerProvince, quotes.provinceValues);
  const territorial = [...articles.from, ...articles.to].some(isTerritorialArticle);
  // National wealth must not make an unequal province swap look negligible.
  const scale = territorial ? Math.max(2_500, Math.min(gain, cost) * .3)
    : Math.max(quotes.transferScale, Math.min(gain, cost) * .3);
  base += Math.max(-40, Math.min(37, (gain - cost) / scale * 24));
  if (!kinds.length && gain && cost) base += 7;
  return treatyAcceptance({ base, penaltyPerDay }, terms.durationDays);
}

export function treatyCancelableAt(treaty: Treaty): number {
  return (treaty.acceptedAtEpochMs ?? Infinity) + treaty.durationDays * REAL_DAY_MS;
}

export function treatyAcceptance(assessment: TreatyAssessment, durationDays: number): number {
  return assessment.unavailable ? 0 : Math.round(Math.max(0, Math.min(100,
    assessment.base - Math.max(0, durationDays - 1) * assessment.penaltyPerDay)));
}
