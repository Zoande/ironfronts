import type { CountryState, GameState } from '../game-state';
import type { WorldData } from '../world-data';
import { fitsStockpile } from '../economy/stockpile-cap';
import { MAX_WARHEADS } from '../strike';
import { isTerritorialArticle, TREATY_RESOURCES, TREATY_RESOURCE_LABELS, TREATY_SIDES, type TreatyArticles, type TreatyResource } from '../treaty-rules';

function amountOf(articles: TreatyArticles['from'], resource: TreatyResource): number {
  return articles.reduce((amount, article) => amount + (article.kind === 'transfer' && article.resource === resource ? article.amount : 0), 0);
}

function balance(country: CountryState, resource: TreatyResource): number {
  return resource === 'warheads' ? Math.floor(country.warheads ?? 0) : country.stockpile[resource];
}

export function treatyPayerIssue(country: CountryState, articles: TreatyArticles['from']): string | undefined {
  for (const resource of TREATY_RESOURCES) {
    if (amountOf(articles, resource) > balance(country, resource) + 1e-9) {
      return `${country.name} cannot supply the promised ${TREATY_RESOURCE_LABELS[resource].toLowerCase()}.`;
    }
  }
  return undefined;
}

/** Validate both sides against their original balances before applying any transfer. */
export function settleTreatyTransfers(sender: CountryState, recipient: CountryState, articles: TreatyArticles): string | undefined {
  const reason = treatyPayerIssue(sender, articles.from) ?? treatyPayerIssue(recipient, articles.to);
  if (reason) return reason;
  const exchange = TREATY_RESOURCES.map(resource => ({ resource, net: amountOf(articles.to, resource) - amountOf(articles.from, resource) }));
  for (const { resource, net } of exchange) {
    if (!net) continue;
    const receiving = net > 0 ? sender : recipient;
    const room = resource === 'warheads' ? (receiving.warheads ?? 0) + Math.abs(net) <= MAX_WARHEADS
      : fitsStockpile(receiving, resource, Math.abs(net));
    if (!room) return `${receiving.name} lacks storage for the promised ${TREATY_RESOURCE_LABELS[resource].toLowerCase()}.`;
  }
  for (const { resource, net } of exchange) {
    if (!net) continue;
    if (resource === 'warheads') {
      sender.warheads = (sender.warheads ?? 0) + net;
      recipient.warheads = (recipient.warheads ?? 0) - net;
    } else {
      sender.stockpile[resource] = Math.max(0, sender.stockpile[resource] + net);
      recipient.stockpile[resource] = Math.max(0, recipient.stockpile[resource] - net);
    }
  }
  return undefined;
}

interface TerritorialSettlement {
  articles: TreatyArticles;
  destinations: Map<number, number>;
}

/** Resolve both sides against the same ownership snapshot before settling any term. */
export function planTerritorialTransfers(
  state: GameState, world: WorldData, from: number, to: number, articles: TreatyArticles, signing: boolean,
): TerritorialSettlement | { reason: string } {
  const resolved: TreatyArticles = { from: [], to: [] };
  const destinations = new Map<number, number>();
  for (const side of TREATY_SIDES) {
    const giver = side === 'from' ? from : to;
    const receiver = side === 'from' ? to : from;
    for (const article of articles[side]) {
      if (!isTerritorialArticle(article)) {
        resolved[side].push(article);
        continue;
      }
      let provinceIds: number[];
      if (article.kind === 'countryTransfer') {
        const core = world.countries.find(country => country.id === article.countryId);
        if (!core) return { reason: 'Choose a country with starting territory on this map.' };
        provinceIds = world.provinces.filter(province =>
          world.provinceOwner(province.id) === core.id && state.provinceOwners[province.id] === giver,
        ).map(province => province.id).sort((a, b) => a - b);
        if (signing && (article.provinceIds?.length !== provinceIds.length
          || provinceIds.some((id, i) => article.provinceIds?.[i] !== id))) {
          return { reason: `${core.name}’s territory in this proposal has changed. Update the treaty before signing.` };
        }
        if (!provinceIds.length) return { reason: `${state.countries[giver].name} holds no starting territory of ${core.name}.` };
        resolved[side].push({ kind: article.kind, countryId: core.id, provinceIds });
      } else {
        const province = world.provinces.find(province => province.id === article.provinceId);
        if (!province || state.provinceOwners[province.id] !== giver) {
          return { reason: `${state.countries[giver].name} must hold the province offered for transfer.` };
        }
        provinceIds = [province.id];
        resolved[side].push(article);
      }
      for (const provinceId of provinceIds) {
        if (destinations.has(provinceId)) return { reason: 'A province may be transferred only once in the same treaty.' };
        destinations.set(provinceId, receiver);
      }
    }
  }
  return { articles: resolved, destinations };
}
