import { nextRecordId, validateCountries } from '../diplomacy';
import { relationOf, setRelation, type GameState } from '../game-state';
import { recomputeIncome } from '../economy';
import { refreshStockpileCaps } from '../economy/stockpile-cap';
import { transferProvinceOwnership } from '../province-ownership';
import type { CommandResult } from '../commands/types';
import type { SimContext } from '../sim-context';
import { isMutualArticle, isTerritorialArticle, MAX_TREATY_ARTICLES_PER_SIDE, MAX_TREATY_DAYS, MAX_TREATY_NAME, MAX_TREATY_TRANSFER, REAL_DAY_MS, TREATY_KINDS,
  TREATY_RESOURCES, TREATY_SIDES, treatyArticleKey, treatyArticles, treatyHasArticle, treatyKinds,
  type TreatyKind, type TreatyTerms } from '../treaty-rules';
import { activeTreaty, pairTreaties, saveTreaty, withdrawDirectTrades, maintainTreaties,
  MAX_PENDING_TREATIES, MAX_PENDING_TREATIES_PER_PAIR, MAX_PENDING_TREATIES_PER_SENDER } from './treaty-effects';
import { returnTransportToAnchor } from '../movement/naval';
import { planTerritorialTransfers, settleTreatyTransfers, treatyPayerIssue } from './treaty-transfers';
import { changeTreatyReputation, earlyCancellationPenalty } from './treaty-reputation';

const REPUTATION_PER_RETURNED_CORE = 3;

type TreatyContext = Pick<SimContext, 'state' | 'wallTimeMs' | 'world' | 'simulationSpeeds'>;

export function treatyArticleIssue(state: GameState, from: number, to: number, kind: TreatyKind,
  replacingId?: string, committingCountry?: number, settlesWar = false): string | undefined {
  const relation = relationOf(state, from, to);
  if (kind === 'peace' || kind === 'ceasefire') {
    if (relation !== 'war') return 'This treaty requires an ongoing war.';
  } else if (relation === 'war' && !settlesWar) return 'End the war before proposing this article.';
  if (kind === 'alliance' && relation === 'allied') return 'These countries are already allied.';
  if (pairTreaties(state, from, to).some(treaty => treaty.id !== replacingId && treatyHasArticle(treaty, kind, committingCountry)
    && (treaty.status === 'pending' || treaty.status === 'active'))) return 'A treaty of this type is already pending or active.';
  return undefined;
}

export function treatyProposalIssue(state: GameState, from: number, to: number, terms: TreatyTerms, replacingId?: string): string | undefined {
  if (!Number.isInteger(terms.durationDays) || terms.durationDays < 1 || terms.durationDays > MAX_TREATY_DAYS) {
    return `Set a duration of 1–${MAX_TREATY_DAYS} real days.`;
  }
  if (terms.name !== undefined && (typeof terms.name !== 'string' || terms.name.trim().length > MAX_TREATY_NAME)) return 'The treaty name is too long.';
  const articles = treatyArticles(terms);
  if (!articles.from.length && !articles.to.length) return 'Add at least one article.';
  const kinds = treatyKinds(terms);
  if (kinds.includes('peace') && kinds.includes('ceasefire')) return 'Choose a Peace Treaty or a Ceasefire.';
  for (const side of TREATY_SIDES) {
    if (articles[side].length > MAX_TREATY_ARTICLES_PER_SIDE) return 'This side has too many treaty articles.';
    const seen = new Set<string>();
    for (const article of articles[side]) {
      const key = treatyArticleKey(article);
      if (seen.has(key)) return 'An article can appear only once per side.';
      seen.add(key);
      if (article.kind === 'transfer') {
        if (!TREATY_RESOURCES.includes(article.resource) || !Number.isInteger(article.amount) || article.amount < 1 || article.amount > MAX_TREATY_TRANSFER) {
          return 'Enter a valid whole quantity for each resource transfer.';
        }
        continue;
      }
      if (isTerritorialArticle(article)) continue;
      if (!TREATY_KINDS.includes(article.kind)) return 'Unknown treaty article.';
      const mutual = isMutualArticle(article.kind);
      if (mutual && !articles[side === 'from' ? 'to' : 'from'].some(other => other.kind === article.kind)) return 'This article requires both countries to commit.';
      const reason = treatyArticleIssue(state, from, to, article.kind, replacingId, mutual ? undefined : side === 'from' ? from : to, kinds.includes('peace'));
      if (reason) return reason;
    }
  }
  return undefined;
}

export function proposeTreaty(ctx: TreatyContext, from: number, to: number, terms: TreatyTerms, amendingId?: string): CommandResult {
  const { state } = ctx;
  const invalid = validateCountries(state, from, to);
  if (invalid) return invalid;
  const now = ctx.wallTimeMs ?? Date.now();
  maintainTreaties(state, now);
  const original = amendingId ? state.treaties?.[amendingId] : undefined;
  if (amendingId && (!original || original.status !== 'pending' || original.toCountryId !== from || original.fromCountryId !== to)) {
    return { ok: false, reason: 'Only the recipient can amend a pending treaty.' };
  }
  const reason = treatyProposalIssue(state, from, to, terms, original?.id);
  if (reason) return { ok: false, reason };
  const territory = planTerritorialTransfers(state, ctx.world, from, to, treatyArticles(terms), false);
  if ('reason' in territory) return { ok: false, reason: territory.reason };
  const { articles } = territory;
  const name = terms.name?.trim() || undefined;
  const identicalSide = (a: typeof articles.from, b: typeof articles.from): boolean =>
    a.map(article => JSON.stringify(article)).sort().join('|') === b.map(article => JSON.stringify(article)).sort().join('|');
  if (original && original.durationDays === terms.durationDays && (original.name || undefined) === name
    && identicalSide(treatyArticles(original).from, articles.to) && identicalSide(treatyArticles(original).to, articles.from)) {
    return { ok: false, reason: 'Change the name, duration, or an article to send a counterproposal.' };
  }
  const pending = Object.values(state.treaties ?? {}).filter(treaty => treaty.status === 'pending' && treaty.id !== original?.id);
  const pair = pending.filter(treaty => treaty.fromCountryId === from && treaty.toCountryId === to
    || treaty.fromCountryId === to && treaty.toCountryId === from);
  if (pair.some(treaty => treaty.durationDays === terms.durationDays
    && identicalSide(treatyArticles(treaty)[treaty.fromCountryId === from ? 'from' : 'to'], articles.from)
    && identicalSide(treatyArticles(treaty)[treaty.fromCountryId === from ? 'to' : 'from'], articles.to))) {
    return { ok: false, reason: 'An identical treaty offer is already pending.' };
  }
  if (pair.length >= MAX_PENDING_TREATIES_PER_PAIR
    || pending.filter(treaty => treaty.fromCountryId === from).length >= MAX_PENDING_TREATIES_PER_SENDER
    || pending.length >= MAX_PENDING_TREATIES) {
    return { ok: false, reason: 'Too many pending treaty offers. Resolve existing offers first.' };
  }
  const payment = treatyPayerIssue(state.countries[from], articles.from);
  if (payment) return { ok: false, reason: payment };
  const id = nextRecordId(state, 'treaty');
  if (original) saveTreaty(state, { ...original, status: 'amended', endedAtEpochMs: now, endedByCountryId: from });
  saveTreaty(state, { id, name, articles, durationDays: terms.durationDays, fromCountryId: from, toCountryId: to, status: 'pending',
    createdAtTick: state.simulationTick, createdAtEpochMs: now, amendedFromId: original?.id });
  return { ok: true, orderId: id };
}

function haltOrdersBetween(ctx: TreatyContext, a: number, b: number): void {
  const { state, world } = ctx;
  for (const army of Object.values(state.armies)) {
    if (army.ownerCountryId !== a && army.ownerCountryId !== b) continue;
    const opponent = army.ownerCountryId === a ? b : a;
    const targetsOpponent = (order: typeof army.order): boolean => Boolean(order && (
      (order.target?.kind === 'army' && state.armies[order.target.armyId]?.ownerCountryId === opponent)
      || state.provinceOwners[world.provinceAt(order.destX, order.destZ)] === opponent));
    if (army.order && targetsOpponent(army.order) && army.status !== 'retreating') {
      if (army.navalCrossing && army.status !== 'disembarking') returnTransportToAnchor(army, army.order);
      else if (army.navalCrossing) army.order.path.length = 0;
      else {
        army.order = null;
        army.navalRoute = [];
        if (army.status === 'moving') army.status = 'idle';
      }
    }
    if (army.suspendedOrder && targetsOpponent(army.suspendedOrder)) army.suspendedOrder = null;
    if (army.artillery?.targetArmyId && state.armies[army.artillery.targetArmyId]?.ownerCountryId === opponent) {
      army.artillery.targetArmyId = null;
      army.artillery.manualTarget = false;
    }
    if (army.navalTargetArmyId && state.armies[army.navalTargetArmyId]?.ownerCountryId === opponent) army.navalTargetArmyId = null;
  }
}

export function respondTreaty(ctx: TreatyContext, countryId: number, id: string, action: 'accept' | 'reject' | 'withdraw' | 'cancel'): CommandResult {
  const { state } = ctx;
  const now = ctx.wallTimeMs ?? Date.now();
  maintainTreaties(state, now);
  const treaty = state.treaties?.[id];
  if (!treaty || (countryId !== treaty.fromCountryId && countryId !== treaty.toCountryId)) {
    return { ok: false, reason: 'Treaty unavailable.' };
  }
  const { fromCountryId: from, toCountryId: to } = treaty;
  const kinds = treatyKinds(treaty);
  if (action === 'cancel') {
    if (treaty.status !== 'active') return { ok: false, reason: 'The treaty is no longer active.' };
    saveTreaty(state, { ...treaty, status: 'cancelled', endedAtEpochMs: now, endedByCountryId: countryId });
    changeTreatyReputation(state, countryId, -earlyCancellationPenalty(treaty, now));
    if (kinds.includes('alliance') && relationOf(state, from, to) === 'allied') setRelation(state, from, to, 'peace', now);
    withdrawDirectTrades(state, from, to);
    return { ok: true };
  }
  if (treaty.status !== 'pending' || countryId !== (action === 'withdraw' ? from : to)) {
    return { ok: false, reason: 'This treaty action is unavailable.' };
  }
  if (action !== 'accept') {
    saveTreaty(state, { ...treaty, status: action === 'withdraw' ? 'withdrawn' : 'rejected', endedAtEpochMs: now, endedByCountryId: countryId });
    return { ok: true };
  }
  const invalid = validateCountries(state, from, to);
  if (invalid) return invalid;
  const reason = treatyProposalIssue(state, from, to, treaty, treaty.id);
  if (reason) return { ok: false, reason };
  const articles = treatyArticles(treaty);
  const territory = planTerritorialTransfers(state, ctx.world, from, to, articles, true);
  if ('reason' in territory) return { ok: false, reason: territory.reason };
  // Validate against final ownership/capacity without changing live balances or queues.
  const staged: GameState = { ...state, provinceOwners: { ...state.provinceOwners }, countries: Object.fromEntries(
    Object.entries(state.countries).map(([id, country]) => [id, { ...country, stockpile: { ...country.stockpile },
      ...(country.stockpileCap ? { stockpileCap: { ...country.stockpileCap } } : {}) }])) };
  for (const [provinceId, receiver] of territory.destinations) staged.provinceOwners[provinceId] = receiver;
  if (territory.destinations.size && state.economyEnabled) {
    recomputeIncome(staged, ctx.world);
    refreshStockpileCaps(staged, ctx.simulationSpeeds?.resources ?? 1, false);
  }
  const settlement = settleTreatyTransfers(staged.countries[from], staged.countries[to], articles);
  if (settlement) return { ok: false, reason: settlement };
  for (const id of [from, to]) {
    state.countries[id].stockpile = staged.countries[id].stockpile;
    state.countries[id].warheads = staged.countries[id].warheads;
  }
  saveTreaty(state, { ...treaty, status: kinds.length ? 'active' : 'completed', acceptedAtEpochMs: now,
    ...(!kinds.length ? { endedAtEpochMs: now } : {}) });
  if (kinds.includes('peace')) {
    setRelation(state, from, to, 'peace', now);
    const ceasefire = activeTreaty(state, from, to, 'ceasefire');
    if (ceasefire) saveTreaty(state, { ...ceasefire, status: 'cancelled', endedAtEpochMs: now });
    for (const other of pairTreaties(state, from, to)) {
      if (other.status === 'pending' && treatyHasArticle(other, 'ceasefire')) saveTreaty(state, { ...other, status: 'withdrawn', endedAtEpochMs: now });
    }
  }
  if (kinds.includes('alliance')) setRelation(state, from, to, 'allied', now);
  if (kinds.includes('ceasefire') || kinds.includes('peace')) haltOrdersBetween(ctx, from, to);
  for (const [provinceId, receiver] of territory.destinations) {
    transferProvinceOwnership(state, provinceId, receiver);
    const receivingSide = receiver === to ? 'to' : 'from';
    if (!articles[receivingSide].length && ctx.world.provinceOwner(provinceId) === receiver) {
      changeTreatyReputation(state, receiver === to ? from : to, REPUTATION_PER_RETURNED_CORE);
    }
  }
  if (territory.destinations.size && state.economyEnabled) {
    recomputeIncome(state, ctx.world);
    refreshStockpileCaps(state, ctx.simulationSpeeds?.resources ?? 1);
  }
  return { ok: true };
}

export function migrateLegacyTreaties(state: GameState, now = Date.now()): void {
  if (state.treaties) {
    // Historical parsing must not expire offers against the host's current time.
    // The next live command/tick applies expiry; migration still bounds old saves.
    const savedTime = Object.values(state.treaties).reduce((latest, treaty) => Math.max(latest,
      treaty.endedAtEpochMs ?? treaty.acceptedAtEpochMs ?? treaty.createdAtEpochMs), 0);
    maintainTreaties(state, savedTime);
    for (const treaty of Object.values(state.treaties)) {
      if (treaty.kind !== 'tradeAccord' || (treaty.status !== 'pending' && treaty.status !== 'active')) continue;
      saveTreaty(state, { ...treaty, status: treaty.status === 'active' ? 'cancelled' : 'withdrawn', endedAtEpochMs: now });
      withdrawDirectTrades(state, treaty.fromCountryId, treaty.toCountryId);
    }
    return;
  }
  state.treaties = {};
  for (const [key, relation] of Object.entries(state.relations)) {
    if (relation !== 'allied') continue;
    const [fromCountryId, toCountryId] = key.split(':').map(Number);
    const id = nextRecordId(state, 'treaty');
    saveTreaty(state, { id, fromCountryId, toCountryId, kind: 'alliance', status: 'active', durationDays: 1,
      createdAtTick: 0, createdAtEpochMs: now - REAL_DAY_MS, acceptedAtEpochMs: now - REAL_DAY_MS });
  }
  for (const proposal of Object.values(state.diplomacyProposals ?? {})) {
    if (proposal.status !== 'pending') continue;
    const kind = proposal.kind;
    if (treatyProposalIssue(state, proposal.fromCountryId, proposal.toCountryId, { kind, durationDays: 1 })) continue;
    const id = nextRecordId(state, 'treaty');
    saveTreaty(state, { id, kind, fromCountryId: proposal.fromCountryId, toCountryId: proposal.toCountryId,
      durationDays: 1, status: 'pending', createdAtTick: proposal.createdAtTick, createdAtEpochMs: now });
    proposal.status = 'withdrawn';
    proposal.resolvedAtTick = state.simulationTick;
  }
}
