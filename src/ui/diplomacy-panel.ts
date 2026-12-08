import { createCountryFlag } from './flags';
import { bindTooltip } from './tooltip';
import { createIcon, type IconName } from './icons';
import { bindWindowDrag } from './window-drag';
import { TREATY_DETAILS, treatyCancelableAt, treatyKinds, treatyTitle, type Treaty, type TreatyQuotes } from '../game/treaty-rules';
import { formatTreatyDays, formatTreatyTime, openTreatyDialog, treatyActionButton, treatyButton, treatyLabel, treatyPartnerId,
  TREATY_STATUS_LABELS, updateCancelButton, type TreatyAction, type TreatySubmit, type TreatyTerritoryPicker } from './treaty-dialog';
import type {
  DiplomacyCountryView, DiplomacyRelation, DiplomacyView,
  ResourceLine, TradeLegView, TradeProposalView, TradeResourceKey,
} from './ui-state';

export interface DiplomacyPanelActions {
  close(): void;
  selectCountry(countryId: number): void;
  openPlayerProfile(countryId: number, trigger: HTMLElement): void;
  sendMessage(countryId: number, body: string): void;
  submitTreaty: TreatySubmit;
  treatyQuote(countryId: number): TreatyQuotes | undefined;
  treatyTerritory?: TreatyTerritoryPicker;
  declareWar(countryId: number, countryName: string): void;
  now(): number;
  resources(): readonly ResourceLine[];
  respondTrade(proposalId: string, accept: boolean): void;
}

const TRADE_RESOURCES: readonly { readonly key: TradeResourceKey; readonly icon: IconName }[] = [
  { key: 'funds', icon: 'funds' }, { key: 'manpower', icon: 'manpower' }, { key: 'food', icon: 'food' },
  { key: 'stone', icon: 'node-stone' }, { key: 'metal', icon: 'metal' }, { key: 'oil', icon: 'oil' },
];

function tradeResourceIcon(resource: TradeResourceKey): IconName {
  return TRADE_RESOURCES.find((entry) => entry.key === resource)?.icon ?? 'funds';
}

export interface DiplomacyPanelHandle {
  readonly element: HTMLElement;
  render(open: boolean, view: DiplomacyView): void;
  followCableAction(countryId: number, action: 'message' | 'treaties'): void;
  destroy(): void;
}

export function diplomacyRelationLabel(relation: DiplomacyRelation): string {
  if (relation === 'allied') return 'Allied';
  if (relation === 'war') return 'At war';
  return 'Neutral';
}

const RELATION_ORDER: Record<DiplomacyRelation, number> = { allied: 1, war: 2, neutral: 5 };
const TREATY_ORDER: Record<string, number> = { alliance: 0, intelligence: 3, rightOfWay: 4 };
type RosterTab = 'countries' | 'treaties';

export function compareDiplomacyCountries(a: DiplomacyCountryView, b: DiplomacyCountryView): number {
  const standing = (country: DiplomacyCountryView): number => Math.min(
    RELATION_ORDER[country.relation], ...(country.treatyKinds ?? []).map(kind => TREATY_ORDER[kind] ?? 5),
  );
  return Number(Boolean(b.unreadCount)) - Number(Boolean(a.unreadCount))
    || Number(Boolean(b.incomingProposalCount)) - Number(Boolean(a.incomingProposalCount))
    || standing(a) - standing(b) || a.name.localeCompare(b.name) || a.id - b.id;
}

export function diplomacyContactBlock(country: DiplomacyCountryView): string | null {
  if (country.controller !== 'player') {
    return 'Text cables require another player. Treaty proposals are handled by AI.';
  }
  return null;
}

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K, className?: string, text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function actionButton(
  label: string, icon: IconName, className = '', disabled = false,
): HTMLButtonElement {
  const button = node('button', `ifg-dip__action${className ? ` ${className}` : ''}`);
  button.type = 'button';
  button.disabled = disabled;
  button.append(createIcon(icon, 'ifg-dip__action-icon'), node('span', undefined, label));
  return button;
}

function tradeLegChip(leg: TradeLegView): HTMLElement {
  const chip = node('span', 'ifg-dip__trade-leg');
  chip.append(createIcon(tradeResourceIcon(leg.resource), 'ifg-dip__trade-leg-icon'), node('b', undefined, String(leg.amount)));
  return chip;
}

function tradeProposalCard(
  proposal: TradeProposalView, viewerCountryId: number | null, actions: DiplomacyPanelActions, busy: boolean,
): HTMLElement {
  const outgoing = proposal.fromCountryId === viewerCountryId;
  const card = node('section', 'ifg-dip__proposal ifg-dip__proposal--trade');
  const row = node('div', 'ifg-dip__trade-row');
  row.append(
    tradeLegChip(outgoing ? proposal.offer : proposal.request),
    createIcon('trade', 'ifg-dip__trade-arrow'),
    tradeLegChip(outgoing ? proposal.request : proposal.offer),
  );
  card.append(node('p', 'ifg-dip__proposal-kind', outgoing ? 'Your trade offer' : 'Trade offer'), row);
  if (proposal.status !== 'pending') {
    card.append(node('p', 'ifg-dip__pending', proposal.status[0].toUpperCase() + proposal.status.slice(1)));
  } else if (outgoing) {
    card.append(node('p', 'ifg-dip__pending', 'Awaiting reply.'));
  } else {
    const responses = node('div', 'ifg-dip__proposal-actions');
    const accept = actionButton('Accept', 'note-completed', 'is-primary', busy);
    const decline = actionButton('Decline', 'close', '', busy);
    accept.addEventListener('click', () => actions.respondTrade(proposal.id, true));
    decline.addEventListener('click', () => actions.respondTrade(proposal.id, false));
    responses.append(accept, decline);
    card.append(responses);
  }
  return card;
}

/** A non-modal field-communications drawer. The game map remains operable around it. */
export function createDiplomacyPanel(actions: DiplomacyPanelActions): DiplomacyPanelHandle {
  const panel = node('section', 'ifg-dip');
  panel.id = 'ifg-diplomacy-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-labelledby', 'ifg-diplomacy-heading');

  const header = node('div', 'ifg-dip__header');
  const titleBlock = node('div', 'ifg-dip__title');
  titleBlock.append(createIcon('diplomacy', 'ifg-dip__title-icon'));
  const titleCopy = node('div');
  const heading = node('h2', undefined, 'Diplomacy');
  heading.id = 'ifg-diplomacy-heading';
  titleCopy.append(heading);
  titleBlock.append(titleCopy);
  const close = node('button', 'ifg-dip__close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close diplomacy');
  close.append(createIcon('close'));
  close.addEventListener('click', actions.close);
  const homeIdentity = node('span', 'ifg-dip__home');
  const rosterToggle = node('button', 'ifg-dip__roster-toggle', 'Countries');
  rosterToggle.type = 'button';
  rosterToggle.setAttribute('aria-controls', 'ifg-diplomacy-roster');
  rosterToggle.setAttribute('aria-expanded', 'false');
  header.append(titleBlock, homeIdentity, rosterToggle, close);

  const body = node('div', 'ifg-dip__body');
  panel.append(header, body);
  bindWindowDrag(panel, header);

  const drafts = new Map<number, string>();
  let rosterFilter = '';
  let renderedView: DiplomacyView | null = null;
  let wasOpen = false;
  let modal: ReturnType<typeof openTreatyDialog> | undefined;
  let reader: { treatyId: string; document: ReturnType<typeof openTreatyDialog> } | undefined;
  let treatyFeedback: HTMLElement | undefined;
  const cancelling = new Map<HTMLButtonElement, Treaty>();
  const submitted = new Set<string>();
  let timer: number | undefined;
  let pendingCableAction: { countryId: number; action: 'message' | 'treaties' } | undefined;
  let displayedHome: DiplomacyView['viewerIdentity'];
  let rosterTab: RosterTab = 'countries';
  let rosterOpenedFrom: { tab: RosterTab; treatyId: string | null } | undefined;
  let selectedTreatyId: string | null = null;
  let renderedTab: string | null = null;
  let renderedTreaty: string | null = null;

  function setRosterOpen(open: boolean): void {
    rosterOpenedFrom = open ? rosterOpenedFrom ?? { tab: rosterTab, treatyId: selectedTreatyId } : undefined;
    panel.classList.toggle('is-roster-open', open);
    rosterToggle.setAttribute('aria-expanded', String(open));
    rosterToggle.textContent = open ? 'Back' : rosterTab === 'treaties' ? 'Treaties' : 'Countries';
  }

  rosterToggle.addEventListener('click', () => {
    if (rosterOpenedFrom) {
      rosterTab = rosterOpenedFrom.tab;
      selectedTreatyId = rosterOpenedFrom.treatyId;
      setRosterOpen(false);
      if (renderedView) render(true, renderedView);
      return;
    }
    setRosterOpen(true);
    body.querySelector<HTMLElement>('.ifg-dip__country-list')?.scrollTo(0, 0);
    body.querySelector<HTMLElement>('.ifg-dip__roster')?.focus({ preventScroll: true });
  });

  function closeRosterAfterSelection(): void {
    if (!rosterOpenedFrom) return;
    setRosterOpen(false);
    rosterToggle.focus({ preventScroll: true });
  }

  function profileLinks(
    country: NonNullable<DiplomacyView['viewerIdentity']>, variant: 'inline' | 'command', place: 'roster' | 'cable' | 'home',
  ) {
    const open = (event: MouseEvent): void => {
      event.stopPropagation();
      actions.openPlayerProfile(country.id, event.currentTarget as HTMLElement);
    };
    const flag = createCountryFlag(country.name, country.color, variant, country.username,
      { label: 'Open player profile for', onClick: open });
    flag.dataset.profileCountry = String(country.id);
    flag.dataset.profileLink = `${place}-flag`;
    flag.setAttribute('aria-controls', 'ifg-player-profile');
    const username = country.username ? node('button', 'ifg-dip__profile-name', country.username) : undefined;
    if (username) {
      username.type = 'button';
      username.dataset.profileCountry = String(country.id);
      username.dataset.profileLink = `${place}-username`;
      username.setAttribute('aria-controls', 'ifg-player-profile');
      username.setAttribute('aria-label', `Open player profile for ${country.username} of ${country.name}`);
      bindTooltip(username, { title: country.name, description: country.username }, { showOnClick: false });
      username.addEventListener('click', open);
    }
    return { flag, username };
  }

  const refreshCancel = (): void => {
    reader?.document.refresh();
    for (const [button, treaty] of cancelling) {
      updateCancelButton(button, treaty, actions.now());
      button.disabled ||= submitted.has(treaty.id);
    }
  };

  function showTreaty(country: DiplomacyCountryView, treaty: Treaty | null, amend = false): void {
    if (modal || !renderedView) return;
    modal = openTreatyDialog(country, treaty, () => renderedView!, () => actions.treatyQuote(country.id),
      actions.resources, actions.now, actions.submitTreaty, () => { modal = undefined; }, actions.treatyTerritory, { amend });
  }

  function runCableAction(): void {
    const request = pendingCableAction;
    if (!request || !wasOpen || renderedView?.selectedCountryId !== request.countryId) return;
    pendingCableAction = undefined;
    const country = renderedView.countries.find(entry => entry.id === request.countryId);
    if (!country) return;
    if (request.action === 'message') {
      if (!diplomacyContactBlock(country)) body.querySelector<HTMLTextAreaElement>('.ifg-dip__composer textarea')?.focus();
    } else {
      const { treaties, viewerCountryId } = renderedView;
      const current = [...(treaties ?? [])].reverse()
        .find(treaty => treatyPartnerId(treaty, viewerCountryId) === country.id
          && (treaty.status === 'active' || treaty.status === 'pending'));
      showTreaty(country, current ?? null);
    }
  }

  function renderTreaty(treaty: Treaty, country: DiplomacyCountryView, viewer: number | null): HTMLElement {
    const outgoing = treaty.fromCountryId === viewer;
    const card = node('article', `ifg-dip__message ifg-dip__treaty ${outgoing ? 'is-outgoing' : 'is-incoming'}`);
    const kinds = treatyKinds(treaty);
    card.style.setProperty('--treaty-color', kinds[0] ? TREATY_DETAILS[kinds[0]].color : '#b5a05d');
    const title = node('div', 'ifg-dip__treaty-title');
    const status = node('span', 'ifg-treaty__status', TREATY_STATUS_LABELS[treaty.status]);
    status.dataset.status = treaty.status;
    title.append(node('strong', 'ifg-dip__treaty-name', treatyTitle(treaty)), status);
    const clauses = node('span', 'ifg-dip__treaty-articles');
    if (treaty.name || kinds.length > 1) clauses.append(...kinds.map(treatyLabel));
    const when = node('small', undefined, `${outgoing ? 'Your office' : country.name} · ${formatTreatyDays(treaty.durationDays)} minimum`);
    if (treaty.amendedFromId) when.textContent += ' · Amendment';
    if (treaty.status === 'active' && actions.now() < treatyCancelableAt(treaty) && Number.isFinite(treatyCancelableAt(treaty))) {
      when.textContent += ` · Cancel from ${formatTreatyTime(treatyCancelableAt(treaty))}`;
    }
    const controls = node('div', 'ifg-dip__treaty-actions');
    const inspect = treatyButton('View Treaty');
    inspect.addEventListener('click', () => showTreaty(country, treaty));
    controls.append(inspect);
    const action: TreatyAction | undefined = treaty.status === 'active' ? 'cancel'
      : treaty.status === 'pending' ? outgoing ? 'withdraw' : 'accept' : undefined;
    if (action) {
      const option = treatyActionButton(action);
      if (action === 'cancel') cancelling.set(option, treaty);
      option.disabled = submitted.has(treaty.id);
      option.addEventListener('click', async () => {
        if (submitted.has(treaty.id)) return;
        submitted.add(treaty.id); option.disabled = true;
        const result = await actions.submitTreaty({ type: 'respondTreaty', treatyId: treaty.id, action });
        submitted.delete(treaty.id);
        option.disabled = result.ok;
        if (!result.ok && treatyFeedback) treatyFeedback.textContent = result.reason ?? 'Treaty action was rejected.';
      });
      controls.append(option);
    }
    card.append(title, when, clauses, controls);
    return card;
  }

  const render = (open: boolean, view: DiplomacyView): void => {
    if (open === wasOpen && view === renderedView && rosterTab === renderedTab && selectedTreatyId === renderedTreaty) return;
    const previousLog = body.querySelector<HTMLElement>('.ifg-dip__messages');
    const readerScroll = reader?.document.element.querySelector('.ifg-treaty__form')?.scrollTop ?? 0;
    const focusedReaderControl = document.activeElement instanceof HTMLElement
      && reader?.document.element.contains(document.activeElement) ? document.activeElement : null;
    const previousRoster = body.querySelector<HTMLElement>('.ifg-dip__country-list');
    const rosterTop = previousRoster?.scrollTop ?? 0;
    const rosterLeft = previousRoster?.scrollLeft ?? 0;
    const scroll = previousLog?.scrollTop ?? 0;
    const atBottom = !previousLog || previousLog.scrollHeight - previousLog.clientHeight - scroll < 35;
    const activeDraft = body.querySelector<HTMLTextAreaElement>('.ifg-dip__composer textarea');
    const focusedDraft = activeDraft && document.activeElement === activeDraft;
    const activeFilter = body.querySelector<HTMLInputElement>('.ifg-dip__filter');
    const focusedFilter = activeFilter && document.activeElement === activeFilter;
    const previousView = renderedView;
    const priorTab = renderedTab;
    const previousTreatyId = renderedTreaty;
    if (activeDraft && previousView?.selectedCountryId !== null && previousView?.selectedCountryId !== undefined) {
      drafts.set(previousView.selectedCountryId, activeDraft.value);
    }

    const opening = open && !wasOpen;
    wasOpen = open;
    renderedView = view;
    renderedTab = rosterTab;
    renderedTreaty = selectedTreatyId;
    panel.hidden = !open;
    panel.classList.toggle('is-open', open);
    if (!open) {
      if (timer !== undefined) window.clearInterval(timer);
      timer = undefined;
      modal?.close();
      reader?.document.close();
      reader = undefined;
      pendingCableAction = undefined;
      setRosterOpen(false);
      return;
    }
    setRosterOpen(Boolean(rosterOpenedFrom));
    if (view.viewerIdentity !== displayedHome) {
      displayedHome = view.viewerIdentity;
      const home = displayedHome && profileLinks(displayedHome, 'inline', 'home');
      homeIdentity.replaceChildren(...(home ? [home.flag, ...(home.username ? [home.username] : [])] : []));
    }
    timer ??= window.setInterval(refreshCancel, 1_000);
    cancelling.clear();
    modal?.refresh();

    const roster = node('nav', 'ifg-dip__roster');
    roster.id = 'ifg-diplomacy-roster';
    roster.tabIndex = -1;
    roster.setAttribute('aria-label', 'Foreign countries');
    const rosterTabs = node('div', 'ifg-dip__roster-tabs');
    for (const [tab, label] of [['countries', 'Countries'], ['treaties', 'Treaties']] as const) {
      const button = node('button', 'ifg-dip__roster-tab', label);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(rosterTab === tab));
      if (rosterTab === tab) button.classList.add('is-selected');
      button.addEventListener('click', () => { rosterTab = tab; selectedTreatyId = null; render(true, renderedView!); });
      rosterTabs.append(button);
    }
    roster.append(rosterTabs);

    const sorted = [...view.countries].sort(compareDiplomacyCountries);
    const tally = { allied: 0, war: 0, neutral: 0 };
    for (const entry of view.countries) tally[entry.relation] += 1;
    const summary = node('div', 'ifg-dip__summary');
    const stat = (relation: DiplomacyRelation, count: number): HTMLElement => {
      const chip = node('span', 'ifg-dip__summary-stat');
      chip.dataset.relation = relation;
      chip.append(node('b', undefined, String(count)), node('span', undefined, diplomacyRelationLabel(relation)));
      return chip;
    };
    summary.append(stat('allied', tally.allied), stat('war', tally.war), stat('neutral', tally.neutral));
    if (rosterTab === 'countries') roster.append(summary);

    // The world roster runs to hundreds of countries; a name filter keeps it
    // usable. Filtering is DOM-only so a keystroke never re-runs render().
    const list = node('div', 'ifg-dip__country-list');
    const applyFilter = (): void => {
      const needle = rosterFilter.trim().toLowerCase();
      for (const row of list.querySelectorAll<HTMLElement>('.ifg-dip__country')) {
        const name = row.querySelector('strong')?.textContent?.toLowerCase() ?? '';
        const username = row.querySelector('.ifg-dip__profile-name')?.textContent?.toLowerCase() ?? '';
        row.hidden = needle.length > 0 && !name.includes(needle) && !username.includes(needle);
      }
    };
    if (rosterTab === 'countries' && view.countries.length > 12) {
      const filterInput = node('input', 'ifg-dip__filter');
      filterInput.type = 'search';
      filterInput.placeholder = 'Search countries';
      filterInput.value = rosterFilter;
      filterInput.setAttribute('aria-label', 'Filter foreign countries by name');
      filterInput.addEventListener('input', () => {
        rosterFilter = filterInput.value;
        applyFilter();
      });
      roster.append(filterInput);
    }

    if (rosterTab === 'countries' && view.countries.length === 0) {
      list.append(node('p', 'ifg-dip__empty', 'No foreign countries are listed.'));
    }
    for (const country of rosterTab === 'countries' ? sorted : []) {
      const row = node('div', 'ifg-dip__country');
      const button = node('button', 'ifg-dip__country-select');
      button.type = 'button';
      row.dataset.relation = country.relation;
      row.classList.toggle('is-selected', country.id === view.selectedCountryId);
      button.setAttribute('aria-pressed', String(country.id === view.selectedCountryId));
      const unread = country.unreadCount ?? 0;
      const unreadLabel = unread ? `, ${unread} unread ${unread === 1 ? 'message' : 'messages'}` : '';
      button.setAttribute('aria-label', `${country.name}, ${diplomacyRelationLabel(country.relation)}${unreadLabel}`);
      button.addEventListener('click', () => {
        closeRosterAfterSelection();
        actions.selectCountry(country.id);
      });
      const signal = node('i', 'ifg-dip__signal');
      signal.setAttribute('aria-hidden', 'true');
      const identity = node('span', 'ifg-dip__country-identity');
      const copy = node('span', 'ifg-dip__country-copy');
      const profile = profileLinks(country, 'inline', 'roster');
      copy.append(node('strong', undefined, country.name));
      if (profile.username) copy.append(profile.username);
      identity.append(profile.flag, copy);
      const meta = node('span', 'ifg-dip__country-meta');
      const keyTreaty = country.treatyKinds?.includes('ceasefire') ? 'ceasefire' : country.treatyKinds?.[0];
      meta.append(keyTreaty ? treatyLabel(keyTreaty) : node('span', 'ifg-dip__relation', diplomacyRelationLabel(country.relation)));
      const attention = (country.incomingProposalCount ?? 0) + (country.unreadCount ?? 0);
      if (attention > 0) {
        meta.append(node('b', 'ifg-dip__attention', String(attention)));
      }
      row.append(button, signal, identity, meta);
      list.append(row);
    }
    if (rosterTab === 'countries') roster.append(list);
    else {
      const treatyList = node('div', 'ifg-dip__country-list ifg-dip__treaty-list');
      const treaties = [...(view.treaties ?? [])].sort((a, b) => b.createdAtTick - a.createdAtTick);
      for (const treaty of treaties) {
        const otherId = treatyPartnerId(treaty, view.viewerCountryId);
        const other = view.countries.find(country => country.id === otherId);
        if (!other) continue;
        const button = node('button', 'ifg-dip__treaty-row');
        button.type = 'button';
        button.classList.toggle('is-selected', selectedTreatyId === treaty.id);
        button.setAttribute('aria-pressed', String(selectedTreatyId === treaty.id));
        button.append(node('strong', undefined, treatyTitle(treaty)), node('span', undefined, other.name),
          node('small', undefined, TREATY_STATUS_LABELS[treaty.status]));
        button.addEventListener('click', () => {
          closeRosterAfterSelection();
          selectedTreatyId = treaty.id;
          render(true, renderedView!);
        });
        treatyList.append(button);
      }
      if (!treaties.length) treatyList.append(node('p', 'ifg-dip__empty', 'No treaties yet.'));
      roster.append(treatyList);
    }
    applyFilter();

    const cable = node('section', 'ifg-dip__cable');
    const selectedTreaty = rosterTab === 'treaties' && selectedTreatyId
      ? view.treaties?.find(treaty => treaty.id === selectedTreatyId) ?? null : null;
    const treatyCountry = selectedTreaty && view.countries.find(entry =>
      entry.id === treatyPartnerId(selectedTreaty, view.viewerCountryId));
    const country = treatyCountry ?? view.countries.find((entry) => entry.id === view.selectedCountryId) ?? null;
    if (!selectedTreaty || reader?.treatyId !== selectedTreaty.id) {
      reader?.document.close();
      reader = undefined;
    }
    if (selectedTreaty && treatyCountry) {
      reader ??= {
        treatyId: selectedTreaty.id,
        document: openTreatyDialog(treatyCountry, selectedTreaty, () => renderedView!, () => actions.treatyQuote(treatyCountry.id), actions.resources,
          actions.now, actions.submitTreaty, () => {}, actions.treatyTerritory, {
            inline: {
              chat: () => {
                rosterTab = 'countries';
                selectedTreatyId = null;
                actions.selectCountry(treatyCountry.id);
                render(true, renderedView!);
              },
              amend: treaty => showTreaty(treatyCountry, treaty, true),
            },
          }),
      };
      cable.classList.add('is-treaty');
      cable.append(reader.document.element);
    } else if (rosterTab === 'treaties' || !country) {
      const reading = rosterTab === 'treaties';
      const empty = node('div', 'ifg-dip__empty-cable');
      empty.append(createIcon(reading ? 'treaty-seal' : 'diplomacy'),
        node('h3', undefined, reading ? 'Select a treaty' : 'Select a country'),
        node('p', undefined, reading ? 'Choose an agreement to review its terms and signatures.'
          : 'Open a foreign cable to review relations and send a message.'));
      cable.append(empty);
    } else {
      const cableHead = node('header', 'ifg-dip__cable-head');
      const identity = node('div', 'ifg-dip__cable-identity');
      const profile = profileLinks(country, 'command', 'cable');
      identity.append(profile.flag);
      const identityCopy = node('div');
      identityCopy.append(node('h3', undefined, country.name));
      if (profile.username) identityCopy.append(profile.username);
      const controller = country.controller === 'player' ? 'Player command'
        : country.controller === 'ai' ? 'Military administration' : 'Unclaimed command';
      identityCopy.append(node('p', undefined, controller));
      identity.append(identityCopy);
      const status = node('strong', 'ifg-dip__status', diplomacyRelationLabel(country.relation));
      status.dataset.relation = country.relation;
      cableHead.append(identity, status);
      if (country.treatyKinds?.length) {
        const agreements = node('div', 'ifg-dip__agreements');
        agreements.append(...country.treatyKinds.map(treatyLabel));
        cableHead.append(agreements);
      }

      const messages = node('div', 'ifg-dip__messages');
      messages.setAttribute('role', 'log');
      messages.setAttribute('aria-label', `Messages with ${country.name}`);
      const entries: Array<{ tick: number; id: string; item: HTMLElement }> = [];
      for (const message of view.messages) {
        const outgoing = message.fromCountryId === view.viewerCountryId;
        const item = node('article', `ifg-dip__message ${outgoing ? 'is-outgoing' : 'is-incoming'}`);
        item.append(node('small', undefined, outgoing ? 'Your office' : country.name), node('p', undefined, message.body));
        entries.push({ tick: message.sentAtTick, id: message.id, item });
      }
      for (const treaty of view.treaties ?? []) {
        if (treatyPartnerId(treaty, view.viewerCountryId) !== country.id) continue;
        entries.push({ tick: treaty.createdAtTick, id: treaty.id, item: renderTreaty(treaty, country, view.viewerCountryId) });
      }
      const busy = view.busy !== null;
      for (const trade of view.tradeProposals) entries.push({
        tick: trade.createdAtTick, id: trade.id, item: tradeProposalCard(trade, view.viewerCountryId, actions, busy),
      });
      entries.sort((a, b) => a.tick - b.tick || a.id.localeCompare(b.id, undefined, { numeric: true }));
      if (entries.length) messages.append(...entries.map(entry => entry.item));
      else messages.append(node('p', 'ifg-dip__empty', 'No messages or treaties yet.'));

      const blocked = diplomacyContactBlock(country);
      const controls = node('div', 'ifg-dip__controls');
      const relationshipActions = node('div', 'ifg-dip__relationship-actions');
      const propose = treatyButton('Propose Treaty', true);
      propose.prepend(createIcon('nav-diplomacy'));
      propose.addEventListener('click', () => showTreaty(country, null));
      const declareWar = treatyButton('Declare War');
      declareWar.classList.add('is-danger');
      declareWar.prepend(createIcon('cmd-attack'));
      declareWar.disabled = busy || country.relation === 'war';
      declareWar.addEventListener('click', () => actions.declareWar(country.id, country.name));
      relationshipActions.append(propose, declareWar);
      controls.append(relationshipActions);
      treatyFeedback = node('p', 'ifg-dip__feedback ifg-dip__treaty-feedback');
      treatyFeedback.setAttribute('role', 'status');
      controls.append(treatyFeedback);
      if (blocked) controls.append(node('p', 'ifg-dip__blocked', blocked));
      if (view.feedback) {
        const feedback = node('p', 'ifg-dip__feedback', view.feedback);
        feedback.setAttribute('role', 'status');
        controls.append(feedback);
      }

      const form = node('form', 'ifg-dip__composer');
      const label = node('label', undefined, `Message ${country.name}`);
      label.htmlFor = `ifg-dip-message-${country.id}`;
      const text = node('textarea');
      text.id = label.htmlFor;
      text.name = 'message';
      text.rows = 2;
      text.maxLength = 500;
      text.placeholder = blocked ? 'Diplomatic channel unavailable' : 'Write a secure cable...';
      text.disabled = Boolean(blocked) || busy;
      text.value = drafts.get(country.id) ?? '';
      text.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
        event.preventDefault();
        form.requestSubmit();
      });
      const send = actionButton('Send cable', 'diplomacy', 'is-primary', Boolean(blocked) || busy);
      send.type = 'submit';
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const message = text.value.trim();
        if (!message || text.disabled) return;
        drafts.set(country.id, '');
        text.value = '';
        actions.sendMessage(country.id, message);
      });
      form.append(label, text, send);

      if (!blocked) controls.append(form);
      cable.append(cableHead, messages, controls);
    }

    body.replaceChildren(roster, cable);
    const renderedRoster = roster.querySelector<HTMLElement>('.ifg-dip__country-list');
    if (renderedRoster && !opening && renderedTab === priorTab) {
      renderedRoster.scrollTop = rosterTop;
      renderedRoster.scrollLeft = rosterLeft;
    }
    const readerForm = reader?.document.element.querySelector<HTMLElement>('.ifg-treaty__form');
    if (readerForm && previousTreatyId === selectedTreatyId) readerForm.scrollTop = readerScroll;
    if (focusedReaderControl?.isConnected) focusedReaderControl.focus({ preventScroll: true });
    const log = body.querySelector<HTMLElement>('.ifg-dip__messages');
    if (log) log.scrollTop = atBottom || previousView?.selectedCountryId !== view.selectedCountryId ? log.scrollHeight : scroll;
    if (focusedDraft && activeDraft && previousView?.selectedCountryId === view.selectedCountryId) {
      const input = body.querySelector<HTMLTextAreaElement>('.ifg-dip__composer textarea');
      input?.focus({ preventScroll: true });
      input?.setSelectionRange(activeDraft.selectionStart, activeDraft.selectionEnd);
    }
    if (focusedFilter && activeFilter) {
      const input = body.querySelector<HTMLInputElement>('.ifg-dip__filter');
      input?.focus({ preventScroll: true });
      input?.setSelectionRange(activeFilter.selectionStart, activeFilter.selectionEnd);
    }
    refreshCancel();
    if (opening) close.focus({ preventScroll: true });
    runCableAction();
  };

  return { element: panel, render, followCableAction(countryId, action) {
    pendingCableAction = { countryId, action };
    rosterTab = 'countries';
    selectedTreatyId = null;
    setRosterOpen(false);
    actions.selectCountry(countryId);
    if (wasOpen && renderedView) render(true, renderedView);
    runCableAction();
  }, destroy: () => {
    if (timer !== undefined) window.clearInterval(timer);
    modal?.close();
    reader?.document.close();
  } };
}
