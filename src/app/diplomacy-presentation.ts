import type { RemoteGameSession } from '../client/remote-session';
import { treatyKinds, treatyTitle } from '../game/treaty-rules';
import type { DiplomacyBusyAction, DiplomacyRelation, UiStore } from '../ui/ui-state';
import type { Notify } from './notifications';

export function diplomacyRelation(session: Pick<RemoteGameSession, 'state' | 'playerCountryId'>, countryId: number): DiplomacyRelation {
  const a = Math.min(session.playerCountryId, countryId), b = Math.max(session.playerCountryId, countryId);
  const relation = session.state.relations[`${a}:${b}`];
  return relation === 'allied' || relation === 'war' ? relation : 'neutral';
}

export function createDiplomacyPresentation(uiStore: UiStore, pushNotification: Notify) {
  const readMessages = new Set<string>();
  const known = new Map<string, string>();
  let bootstrapped = false;
  let lastSignature = '';

  function syncDiplomacyView(session: RemoteGameSession, selectedCountryId?: number): void {
    const projection = session.state;
    const diplomacy = projection.diplomacy;
    const viewer = projection.viewerCountryId;
    const publicCountries = Object.values(projection.countries).filter(country => country.id !== viewer);
    const current = uiStore.get().diplomacy;
    const target = selectedCountryId ?? current.selectedCountryId;
    const selected = target !== null && projection.countries[target] ? target
      : [...publicCountries].sort((a, b) => a.name.localeCompare(b.name))[0]?.id ?? null;
    const treaties = diplomacy?.treaties ?? [];
    const messages = diplomacy?.messages ?? [];
    const trades = diplomacy?.tradeProposals ?? [];
    const quotes = selected === null ? undefined : diplomacy?.treatyQuotes?.[selected];
    const observed = (key: string, value: string): string | undefined => {
      const previous = known.get(key);
      known.set(key, value);
      return previous;
    };
    for (const message of messages) {
      if (!observed(`message:${message.id}`, 'sent') && bootstrapped && message.toCountryId === viewer) {
        pushNotification('diplomacy', 'Incoming diplomatic cable', `${projection.countries[message.fromCountryId]?.name ?? 'Foreign office'} sent a message.`);
      }
    }
    for (const treaty of treaties) {
      const previous = observed(treaty.id, treaty.status);
      if (!bootstrapped || previous === treaty.status) continue;
      const other = treaty.fromCountryId === viewer ? treaty.toCountryId : treaty.fromCountryId;
      const name = projection.countries[other]?.name ?? 'Foreign office';
      const label = treatyTitle(treaty);
      if (!previous && treaty.status === 'pending' && treaty.toCountryId === viewer) {
        pushNotification('diplomacy', treaty.amendedFromId ? 'Treaty amendment received' : 'Treaty proposal received', `${name} sent ${label}.`);
      } else if (previous && ['active', 'rejected', 'cancelled', 'breached'].includes(treaty.status)) {
        pushNotification('diplomacy', `${label} ${treaty.status === 'active' ? 'signed' : treaty.status}`, `Treaty with ${name}.`);
      }
    }
    for (const trade of trades) {
      const previous = observed(`trade:${trade.id}`, trade.status);
      if (!bootstrapped || previous === trade.status) continue;
      const other = trade.fromCountryId === viewer ? trade.toCountryId : trade.fromCountryId;
      const name = projection.countries[other]?.name ?? 'Foreign office';
      if (!previous && trade.status === 'pending' && trade.toCountryId === viewer) pushNotification('diplomacy', 'Trade offer received', `${name} sent a trade offer.`);
      else if (previous === 'pending' && trade.status !== 'pending' && trade.fromCountryId === viewer) {
        pushNotification('diplomacy', 'Trade offer resolved', `${name} ${trade.status} your trade offer.`);
      }
    }
    bootstrapped = true;

    const countryKey = publicCountries.map(country => [country.id, country.name, country.color, country.alive, country.controller, country.username,
      diplomacyRelation(session, country.id)]);
    const home = projection.countries[viewer];
    const signature = JSON.stringify([viewer, selected, home?.name, home?.color, home?.username, countryKey, messages.map(m => [m.id, readMessages.has(m.id)]),
      treaties.map(t => [t.id, t.status]), trades.map(t => [t.id, t.status]), quotes]);
    if (signature === lastSignature) return;
    lastSignature = signature;
    const withSelected = (item: { fromCountryId: number; toCountryId: number }): boolean =>
      item.fromCountryId === selected || item.toCountryId === selected;
    const attention = new Map<number, number>();
    const unread = new Map<number, number>();
    for (const item of [...treaties, ...trades]) {
      if (item.status === 'pending' && item.toCountryId === viewer) attention.set(item.fromCountryId, (attention.get(item.fromCountryId) ?? 0) + 1);
    }
    for (const item of messages) {
      if (item.toCountryId === viewer && !readMessages.has(item.id)) unread.set(item.fromCountryId, (unread.get(item.fromCountryId) ?? 0) + 1);
    }
    const countries = publicCountries.map(({ id, name, color, controller, username, alive }) => ({
      id, name, color, controller, username, alive, relation: diplomacyRelation(session, id),
      unreadCount: unread.get(id) ?? 0, incomingProposalCount: attention.get(id) ?? 0,
      treatyKinds: [...new Set(treaties.filter(t => t.status === 'active' && (t.fromCountryId === id || t.toCountryId === id))
        .flatMap(treatyKinds).filter(kind => kind !== 'tradeAccord'))],
    })).sort((a, b) => a.name.localeCompare(b.name));
    uiStore.patch({ diplomacy: { ...current, viewerCountryId: viewer, viewerName: home?.name,
      viewerIdentity: home && { id: home.id, name: home.name, color: home.color, username: home.username },
      selectedCountryId: selected, countries, messages: messages.filter(withSelected), proposals: [],
      tradeProposals: trades.filter(withSelected), treaties, treatyQuotes: quotes } });
  }

  function markDiplomacyRead(session: RemoteGameSession, countryId: number): void {
    for (const message of session.state.diplomacy?.messages ?? []) {
      if (message.fromCountryId === countryId && message.toCountryId === session.playerCountryId) readMessages.add(message.id);
    }
  }

  function diplomacyCommand(
    session: RemoteGameSession, action: DiplomacyBusyAction, send: (done: (ok: boolean) => void) => { ok: true },
  ): void {
    uiStore.patch({ diplomacy: { ...uiStore.get().diplomacy, busy: action, feedback: null } });
    send(ok => {
      const feedback = !ok ? 'Command rejected.' : action === 'declare-war' ? 'War declared.'
        : action === 'message' ? 'Cable sent.' : action === 'trade-offer' ? 'Trade offer sent.' : 'Trade response sent.';
      uiStore.patch({ diplomacy: { ...uiStore.get().diplomacy, busy: null, feedback } });
      syncDiplomacyView(session);
    });
  }

  return { syncDiplomacyView, markDiplomacyRead, diplomacyCommand };
}
