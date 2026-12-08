import type { TreatyCommandPayload } from '@ironfronts/protocol';
import {
  AI_TREATY_ACCEPTANCE, isMutualArticle, isTerritorialArticle, MAX_TREATY_ARTICLES_PER_SIDE, MAX_TREATY_DAYS, MAX_TREATY_NAME, MAX_TREATY_TRANSFER, packageAcceptance,
  TERRITORIAL_TREATY_LABELS, TREATY_DETAILS, TREATY_KINDS, TREATY_RESOURCE_LABELS, TREATY_RESOURCES, TREATY_SIDES, treatyArticles, treatyCancelableAt,
  treatyArticleKey, treatyHasArticle, treatyTitle, type TerritorialTreatyArticle, type TerritorialTreatyKind, type LegacyTreatyKind, type Treaty, type TreatyArticle, type TreatyArticles, type TreatyKind,
  type TreatyQuotes, type TreatyResource, type TreatySide, type TreatyStatus,
} from '../game/treaty-rules';
import { createFlag } from './flags';
import { createIcon, RESOURCE_ICON, type IconName } from './icons';
import type { DiplomacyCountryView, DiplomacyView, ResourceLine } from './ui-state';
import { bindWindowDrag } from './window-drag';
import './styles/treaties.css';
import './styles/treaty-composer.css';

export type TreatySubmit = (command: TreatyCommandPayload) => Promise<{ ok: boolean; reason?: string }>;
export type TreatyAction = Extract<TreatyCommandPayload, { type: 'respondTreaty' }>['action'];
export interface TreatyTerritoryPicker {
  pick(kind: TerritorialTreatyKind, giver: number, signal: AbortSignal): Promise<TerritorialTreatyArticle | null>;
  name(article: TerritorialTreatyArticle): string;
}

export const TREATY_STATUS_LABELS: Record<TreatyStatus, string> = {
  pending: 'Awaiting approval', active: 'Active', rejected: 'Rejected', withdrawn: 'Withdrawn',
  amended: 'Counterproposal sent', cancelled: 'Cancelled', breached: 'Breached',
  completed: 'Completed', expired: 'Offer expired',
};

const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const formatTreatyTime = (time: number): string => timeFormat.format(time);
export const formatTreatyDays = (days: number): string => `${days} real ${days === 1 ? 'day' : 'days'}`;

export function treatyPartnerId(treaty: Treaty, viewerCountryId: number | null): number | undefined {
  if (treaty.fromCountryId === viewerCountryId) return treaty.toCountryId;
  if (treaty.toCountryId === viewerCountryId) return treaty.fromCountryId;
  return undefined;
}

const TREATY_ICONS: Record<LegacyTreatyKind, IconName> = {
  alliance: 'treaty-alliance',
  defensivePact: 'treaty-defence',
  rightOfWay: 'treaty-passage',
  ceasefire: 'treaty-ceasefire',
  intelligence: 'treaty-intelligence',
  peace: 'treaty-peace',
  tradeAccord: 'nav-trade',
};

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

export function treatyButton(label: string, primary = false): HTMLButtonElement {
  const button = node('button', `ifg-treaty-button${primary ? ' is-primary' : ''}`, label);
  button.type = 'button';
  return button;
}

export function treatyLabel(kind: LegacyTreatyKind): HTMLElement {
  const label = node('span', 'ifg-treaty-type', TREATY_DETAILS[kind].label);
  label.prepend(createIcon(TREATY_ICONS[kind]));
  label.style.setProperty('--treaty-color', TREATY_DETAILS[kind].color);
  return label;
}

export function treatyActionButton(action: TreatyAction): HTMLButtonElement {
  const labels: Record<TreatyAction, string> = { accept: 'Accept Treaty', reject: 'Reject', withdraw: 'Withdraw', cancel: 'Cancel Treaty' };
  return treatyButton(labels[action], action === 'accept');
}

export function updateCancelButton(button: HTMLButtonElement, treaty: Treaty, now: number): void {
  const availableAt = treatyCancelableAt(treaty);
  button.disabled = now < availableAt;
  button.title = button.disabled && Number.isFinite(availableAt) ? `Can cancel from ${formatTreatyTime(availableAt)}` : '';
}

function resourceIcon(resource: TreatyResource): HTMLElement {
  return createIcon(resource === 'warheads' ? 'treaty-warheads' : RESOURCE_ICON[resource]);
}

function articleName(article: TreatyArticle): string {
  if (article.kind === 'transfer') return TREATY_RESOURCE_LABELS[article.resource];
  return isTerritorialArticle(article) ? TERRITORIAL_TREATY_LABELS[article.kind] : TREATY_DETAILS[article.kind].label;
}

function articleBadge(article: TreatyArticle): HTMLElement {
  const badge = node('span', 'ifg-treaty__badge');
  if (article.kind === 'transfer') badge.append(resourceIcon(article.resource));
  else if (isTerritorialArticle(article)) badge.append(createIcon('mode-political'));
  else {
    badge.style.setProperty('--article-accent', TREATY_DETAILS[article.kind].color);
    badge.append(createIcon(TREATY_ICONS[article.kind]));
  }
  return badge;
}

export function openTreatyDialog(
  country: DiplomacyCountryView, initial: Treaty | null, readView: () => DiplomacyView, readQuote: () => TreatyQuotes | undefined,
  resources: () => readonly ResourceLine[], now: () => number, submit: TreatySubmit, onClose: () => void,
  territory?: TreatyTerritoryPicker,
  options?: { inline?: { chat(): void; amend(treaty: Treaty): void }; amend?: boolean },
) {
  const inline = options?.inline;
  let drafting = initial === null;
  let amending = false;
  let busy = false;
  const lifetime = new AbortController();
  let picking = false;
  const articles: TreatyArticles = { from: [], to: [] };
  const viewAtOpen = readView();
  const viewerName = viewAtOpen.viewerName ?? 'Your command';
  const countries = { from: viewerName, to: country.name };
  const countryColors = {
    from: viewAtOpen.viewerIdentity?.color ?? '#9e8957',
    to: country.color,
  };
  const flagFor = (side: TreatySide) => createFlag(countries[side], countryColors[side], 'command');
  const dialog = inline ? undefined : node('dialog', 'ifg-treaty');
  const element = dialog ?? node('section', 'ifg-treaty ifg-treaty--inline');
  const header = node('header', 'ifg-treaty__header');
  const title = node('h2', 'ifg-treaty__mode', drafting ? 'Propose Treaty' : 'View Treaty');
  const heading = node('div', 'ifg-treaty__heading');
  const parties = node('div', 'ifg-treaty__parties');
  for (const side of TREATY_SIDES) {
    if (side === 'to') parties.append(node('span', 'ifg-treaty__heading-rule'));
    const party = node('span', 'ifg-treaty__party');
    party.append(flagFor(side), node('strong', '', countries[side]));
    parties.append(party);
  }
  const crest = node('span', 'ifg-treaty__crest');
  crest.append(createIcon('treaty-seal'));
  heading.append(title, parties);
  header.append(crest, heading);
  if (dialog) {
    const closeButton = treatyButton('');
    closeButton.classList.add('ifg-treaty__close');
    closeButton.setAttribute('aria-label', 'Close treaty');
    closeButton.append(createIcon('close'));
    closeButton.addEventListener('click', () => dialog.close());
    header.append(closeButton);
    bindWindowDrag(dialog, header);
  }

  const form = node('form', 'ifg-treaty__form');
  const layout = node('div', 'ifg-treaty__layout');
  layout.dataset.catalog = 'from';
  const sheet = node('section', 'ifg-treaty__sheet');
  const paper = node('div', 'ifg-treaty__paper');

  const metadata = node('div', 'ifg-treaty__metadata');
  const nameLabel = node('label', 'ifg-treaty__name', 'Treaty name');
  const name = node('input');
  name.type = 'text'; name.maxLength = MAX_TREATY_NAME; name.value = initial?.name ?? '';
  name.placeholder = 'Name this agreement';
  nameLabel.append(name);
  const termline = node('div', 'ifg-treaty__termline');
  const durationField = node('details', 'ifg-treaty__duration');
  const picker = node('summary', 'ifg-treaty__term-button');
  const termText = node('span');
  const termValue = node('strong');
  termText.append(node('small', '', 'Minimum term'), termValue);
  picker.append(createIcon('cmd-delay'), termText, node('i', 'ifg-treaty__term-caret'));
  const durationMenu = node('div', 'ifg-treaty__term-menu');
  const durationLabel = node('label', '', 'Custom term (real days)');
  const duration = node('input');
  duration.type = 'number'; duration.min = '1'; duration.max = String(MAX_TREATY_DAYS); duration.step = '1';
  duration.required = true; duration.value = String(initial?.durationDays ?? 3);
  durationLabel.append(duration);
  const presets = node('div', 'ifg-treaty__presets');
  const presetButtons = new Map<number, HTMLButtonElement>();
  const closeDuration = () => { durationField.open = false; picker.focus(); };
  for (const days of [1, 3, 7, 14]) {
    const button = treatyButton(`${days}d`);
    button.setAttribute('aria-label', formatTreatyDays(days));
    button.addEventListener('click', () => { duration.value = String(days); refresh(); closeDuration(); });
    presetButtons.set(days, button);
    presets.append(button);
  }
  const done = treatyButton('Done', true);
  done.addEventListener('click', closeDuration);
  durationMenu.append(presets, durationLabel, done);
  durationField.append(picker, durationMenu);
  termline.append(durationField);
  metadata.append(nameLabel, termline);

  const details = node('div', 'ifg-treaty__details');
  const detailsName = node('h3');
  const activity = node('span', 'ifg-treaty__status');
  const activeUntil = node('p', 'ifg-treaty__time');
  const detailsHeading = node('div', 'ifg-treaty__details-heading');
  detailsHeading.append(detailsName, activity);
  details.append(detailsHeading, activeUntil);

  const terms = node('div', 'ifg-treaty__terms');
  const lists = new Map<TreatySide, HTMLElement>();
  for (const side of TREATY_SIDES) {
    const commitment = node('section', 'ifg-treaty__commitment');
    const caption = node('h3', '', side === 'from' ? 'Your commitments' : `${country.name}’s commitments`);
    const list = node('div', 'ifg-treaty__articles');
    lists.set(side, list);
    commitment.append(caption, list);
    terms.append(commitment);
  }

  const rail = node('div', 'ifg-treaty__conditions');
  const note = node('p', '', 'The minimum term starts on signing. Resources and territory transfer once on signing.');
  const score = node('section', 'ifg-treaty__score');
  const scoreValue = node('strong');
  const scoreBar = node('progress'); scoreBar.max = 100; scoreBar.setAttribute('aria-label', 'AI acceptance');
  const scoreNote = node('small');
  const scoreHeading = node('div', 'ifg-treaty__score-heading');
  scoreHeading.append(node('h3', '', 'AI acceptance'), scoreValue);
  score.append(scoreHeading, scoreBar, scoreNote);
  rail.append(note, score);

  const signatures = node('section', 'ifg-treaty__signatures');
  signatures.setAttribute('aria-label', 'Signatories');
  const signatureStatus = node('span', 'ifg-treaty__signature-status');
  const signatureText = node('small');
  signatureStatus.append(createIcon('treaty-signatory'), signatureText);
  for (const side of TREATY_SIDES) {
    if (side === 'to') signatures.append(signatureStatus);
    const signature = node('span', `ifg-treaty__signatory is-${side}`);
    signature.append(flagFor(side), node('strong', '', countries[side]));
    signatures.append(signature);
  }
  paper.append(metadata, details, terms, rail, signatures);
  sheet.append(paper);

  function ownStock(resource: TreatyResource): number {
    const id = resource === 'funds' ? 'money' : resource;
    return Math.max(0, Math.floor(resources().find(line => line.id === id)?.value ?? 0));
  }

  type CatalogArticle = Exclude<TreatyArticle, TerritorialTreatyArticle>;
  const choices: Array<{ side: TreatySide; article: CatalogArticle; button: HTMLButtonElement; marker: HTMLElement }> = [];
  const territoryButtons: Array<{ side: TreatySide; button: HTMLButtonElement }> = [];
  async function pickTerritory(kind: TerritorialTreatyKind, side: TreatySide, trigger: HTMLButtonElement): Promise<void> {
    const giver = side === 'from' ? readView().viewerCountryId : country.id;
    if (!dialog || !territory || !giver || picking || busy) return;
    picking = true;
    dialog.close();
    const article = await territory.pick(kind, giver, lifetime.signal);
    if (lifetime.signal.aborted) return;
    picking = false;
    dialog.showModal();
    feedback.textContent = '';
    if (article && !articles[side].some(other => treatyArticleKey(article) === treatyArticleKey(other))) {
      articles[side].push(article);
      renderArticles();
    } else if (article) {
      feedback.textContent = 'This territory is already in the treaty.';
    }
    refresh();
    trigger.focus({ preventScroll: true });
  }
  function catalog(side: TreatySide): HTMLElement {
    const section = node('aside', `ifg-treaty__catalog is-${side}`);
    const catalogTitle = node('h3', '', side === 'from' ? 'Your articles' : `${country.name}’s articles`);
    const catalogHeading = node('div', 'ifg-treaty__catalog-heading');
    catalogHeading.append(flagFor(side), catalogTitle);
    const ledger = node('div', 'ifg-treaty__catalog-body');
    ledger.setAttribute('role', 'group');
    ledger.setAttribute('aria-label', catalogTitle.textContent!);
    section.append(catalogHeading, ledger);
    function option(article: CatalogArticle): void {
      const label = articleName(article);
      const button = treatyButton('');
      button.classList.add('ifg-treaty__catalog-item');
      button.setAttribute('aria-label', `Add ${label} to ${countries[side]}’s commitments`);
      const marker = node('span', 'ifg-treaty__plus', '+');
      marker.setAttribute('aria-hidden', 'true');
      button.append(articleBadge(article), node('span', 'ifg-treaty__catalog-label', label), marker);
      button.addEventListener('click', () => {
        const added = { ...article };
        if (added.kind === 'transfer' && side === 'from') added.amount = Math.max(1, Math.min(added.amount, ownStock(added.resource)));
        articles[side].push(added);
        if (added.kind !== 'transfer' && isMutualArticle(added.kind)) articles[side === 'from' ? 'to' : 'from'].push({ ...added });
        renderArticles(); refresh();
        if (added.kind === 'transfer') lists.get(side)?.querySelector<HTMLInputElement>(`[data-resource="${added.resource}"]`)?.focus();
      });
      choices.push({ side, article, button, marker });
      ledger.append(button);
    }
    ledger.append(node('h4', '', 'Agreements'));
    for (const kind of TREATY_KINDS) option({ kind });
    ledger.append(node('h4', '', 'One-time transfers'));
    for (const resource of TREATY_RESOURCES) option({ kind: 'transfer', resource, amount: resource === 'funds' ? 1000 : resource === 'warheads' ? 1 : 100 });
    if (territory) for (const kind of ['provinceTransfer', 'countryTransfer'] as const) {
      const label = TERRITORIAL_TREATY_LABELS[kind];
      const button = treatyButton('');
      button.classList.add('ifg-treaty__catalog-item');
      button.setAttribute('aria-label', `Add ${label} to ${countries[side]}’s commitments`);
      const badge = node('span', 'ifg-treaty__badge');
      badge.append(createIcon('mode-political'));
      button.append(badge, node('span', 'ifg-treaty__catalog-label', label), node('span', 'ifg-treaty__plus', '+'));
      button.addEventListener('click', () => void pickTerritory(kind, side, button));
      territoryButtons.push({ side, button });
      ledger.append(button);
    }
    return section;
  }
  const yours = catalog('from'), theirs = catalog('to');
  const switcher = node('div', 'ifg-treaty__catalog-switch');
  const switchButtons = new Map<TreatySide, HTMLButtonElement>();
  for (const side of TREATY_SIDES) {
    const button = treatyButton('');
    button.append(flagFor(side), node('span', '', side === 'from' ? 'Your articles' : `${country.name}’s articles`));
    button.setAttribute('aria-pressed', String(side === 'from'));
    button.addEventListener('click', () => {
      layout.dataset.catalog = side;
      for (const [entry, control] of switchButtons) control.setAttribute('aria-pressed', String(entry === side));
    });
    switchButtons.set(side, button);
    switcher.append(button);
  }
  layout.append(yours, sheet, switcher, theirs);

  const footer = node('footer', 'ifg-treaty__footer');
  const feedback = node('p', 'ifg-treaty__feedback'); feedback.setAttribute('role', 'status');
  const constraint = node('p', 'ifg-treaty__feedback');
  const notes = node('div'); notes.append(feedback, constraint);
  const controls = node('div', 'ifg-treaty__controls');
  const submitButton = treatyButton('', true); submitButton.type = 'submit';
  const submitText = node('span', '', 'Send Proposal');
  submitButton.append(createIcon('treaty-seal'), submitText);
  footer.append(notes);
  if (inline) {
    const chat = treatyButton('Open chat');
    chat.classList.add('ifg-treaty__chat');
    chat.prepend(createIcon('diplomacy'));
    chat.addEventListener('click', inline.chat);
    footer.append(chat);
  }
  footer.append(controls);
  sheet.append(footer);
  form.append(layout);
  element.append(header, form);
  let actionKey = '';

  const currentTreaty = () => readView().treaties?.find(item => item.id === initial?.id) ?? initial;
  function oriented(treaty: Treaty): TreatyArticles {
    const terms = treatyArticles(treaty);
    return treaty.fromCountryId === readView().viewerCountryId ? terms : { from: terms.to, to: terms.from };
  }

  function renderArticles(): void {
    const current = currentTreaty();
    const displayed = drafting || !current ? articles : oriented(current);
    for (const side of TREATY_SIDES) {
      const list = lists.get(side)!;
      list.replaceChildren();
      for (const article of displayed[side]) {
        const card = node('article', 'ifg-treaty__article');
        card.dataset.kind = article.kind;
        if (article.kind !== 'transfer' && !isTerritorialArticle(article)) {
          card.style.setProperty('--article-accent', TREATY_DETAILS[article.kind].color);
        }
        const heading = node('div', 'ifg-treaty__article-head');
        const label = articleName(article);
        heading.append(articleBadge(article), node('strong', '', label));
        card.append(heading);
        if (article.kind === 'transfer') {
          const amount = node('div', 'ifg-treaty__transfer');
          amount.append(node('span', '', 'On signing'));
          if (drafting) {
            const field = node('input'); field.type = 'number'; field.min = '1'; field.step = '1';
            field.value = String(article.amount); field.max = String(MAX_TREATY_TRANSFER); field.required = true;
            field.dataset.resource = article.resource;
            field.setAttribute('aria-label', `${TREATY_RESOURCE_LABELS[article.resource]} amount from ${countries[side]}`);
            field.addEventListener('input', () => { article.amount = field.valueAsNumber; refresh(); });
            amount.append(field);
          } else amount.append(node('strong', 'ifg-treaty__amount', article.amount.toLocaleString()));
          card.append(amount);
        } else if (isTerritorialArticle(article)) {
          const selectedName = territory?.name(article) ?? (article.kind === 'provinceTransfer'
            ? `Province ${article.provinceId}` : `Country ${article.countryId}`);
          const count = article.kind === 'countryTransfer' ? article.provinceIds?.length : undefined;
          card.append(node('small', 'ifg-treaty__article-description',
            count === undefined ? selectedName : `${selectedName} · ${count} starting ${count === 1 ? 'province' : 'provinces'}`));
        } else {
          card.append(node('small', 'ifg-treaty__article-description', TREATY_DETAILS[article.kind].description));
        }
        if (drafting) {
          const remove = treatyButton('');
          remove.setAttribute('aria-label', `Remove ${label} from ${countries[side]}`);
          remove.append(createIcon('close'));
          remove.addEventListener('click', () => {
            const key = treatyArticleKey(article);
            articles[side] = articles[side].filter(other => treatyArticleKey(other) !== key);
            if (article.kind !== 'transfer' && isMutualArticle(article.kind)) {
              const otherSide = side === 'from' ? 'to' : 'from';
              articles[otherSide] = articles[otherSide].filter(other => treatyArticleKey(other) !== key);
            }
            renderArticles(); refresh();
          });
          heading.append(remove);
        }
        list.append(card);
      }
      if (!list.childElementCount) list.append(node('p', 'ifg-treaty__empty', drafting ? 'Choose an article from the ledger.' : 'No commitments.'));
    }
  }

  async function send(command: TreatyCommandPayload): Promise<void> {
    if (busy) return;
    busy = true;
    feedback.textContent = '';
    refresh();
    const result = await submit(command);
    busy = false;
    if (lifetime.signal.aborted || (dialog && !dialog.open)) return;
    if (result.ok && dialog) dialog.close();
    else {
      if (!result.ok) feedback.textContent = result.reason ?? 'Treaty action was rejected.';
      refresh();
    }
  }

  function beginAmendment(treaty: Treaty): void {
    const terms = oriented(treaty);
    articles.from = terms.from.map(article => ({ ...article }));
    articles.to = terms.to.map(article => ({ ...article }));
    name.value = treaty.name ?? '';
    duration.value = String(treaty.durationDays);
    amending = true;
    drafting = true;
    actionKey = '';
    renderArticles();
    refresh();
  }

  function detailActions(treaty: Treaty): void {
    const incoming = readView().viewerCountryId === treaty.toCountryId;
    const locked = busy || Boolean(inline && readView().busy !== null);
    const key = `${treaty.status}:${now() >= treatyCancelableAt(treaty)}:${locked}`;
    if (actionKey === key) return;
    actionKey = key;
    controls.replaceChildren();
    const add = (action: TreatyAction): void => {
      const button = treatyActionButton(action);
      if (action === 'accept') button.prepend(createIcon('treaty-seal'));
      if (action === 'reject') button.classList.add('is-reject');
      if (action === 'cancel') updateCancelButton(button, treaty, now());
      button.disabled ||= locked;
      button.addEventListener('click', () => void send({ type: 'respondTreaty', treatyId: treaty.id, action }));
      controls.append(button);
    };
    if (treaty.status === 'active') add('cancel');
    if (treaty.status !== 'pending') return;
    if (!incoming) { add('withdraw'); return; }
    add('reject');
    const amend = treatyButton('Propose Amendments');
    amend.disabled = locked;
    amend.addEventListener('click', () => {
      if (inline) inline.amend(treaty);
      else beginAmendment(treaty);
    });
    controls.append(amend);
    add('accept');
  }

  function refresh(): void {
    const current = currentTreaty();
    title.textContent = drafting ? (amending ? 'Amend Treaty' : 'Propose Treaty') : inline ? 'Treaty overview' : 'View Treaty';
    element.setAttribute('aria-label', title.textContent);
    element.classList.toggle('is-reading', !drafting);
    layout.classList.toggle('is-detail', !drafting);
    yours.hidden = !drafting; theirs.hidden = !drafting; switcher.hidden = !drafting;
    metadata.hidden = !drafting; rail.hidden = !drafting; details.hidden = drafting;
    name.disabled = busy; duration.disabled = busy;
    done.disabled = !duration.validity.valid || busy;
    termValue.textContent = duration.valueAsNumber > 0 ? formatTreatyDays(duration.valueAsNumber) : 'Choose length';
    for (const [days, button] of presetButtons) {
      button.disabled = busy;
      button.setAttribute('aria-pressed', String(days === duration.valueAsNumber));
    }
    terms.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button').forEach(control => { control.disabled = busy; });
    score.hidden = country.controller === 'player';
    const signed = !drafting && current?.acceptedAtEpochMs !== undefined;
    signatures.dataset.signed = String(signed);
    signatureText.textContent = signed ? 'Signed' : 'Unsigned';
    if (!drafting && current) {
      detailsName.textContent = treatyTitle(current);
      activity.dataset.status = current.status;
      activity.textContent = TREATY_STATUS_LABELS[current.status];
      const start = current.acceptedAtEpochMs, canCancelAt = treatyCancelableAt(current);
      activeUntil.textContent = `${formatTreatyDays(current.durationDays)} minimum${start !== undefined ? ` · Signed ${formatTreatyTime(start)}` : ''}`;
      if (current.status === 'active' && Number.isFinite(canCancelAt)) activeUntil.textContent += now() >= canCancelAt
        ? ' · Either party may cancel' : ` · Cancellation opens ${formatTreatyTime(canCancelAt)}`;
      if (current.endedAtEpochMs !== undefined) activeUntil.textContent += ` · Resolved ${formatTreatyTime(current.endedAtEpochMs)}`;
      detailActions(current);
      return;
    }
    const { treaties, viewerCountryId } = readView();
    const pair = treaties?.filter(treaty => treatyPartnerId(treaty, viewerCountryId) === country.id
      && (treaty.status === 'active' || treaty.status === 'pending') && (!amending || treaty.id !== initial?.id)) ?? [];
    const assessment = readQuote();
    const endsWar = articles.from.some(article => article.kind === 'peace');
    const hasCeasefire = articles.from.some(article => article.kind === 'ceasefire');
    function unavailable(side: TreatySide, kind: TreatyKind): string | undefined {
      const committing = isMutualArticle(kind) ? undefined : side === 'from' ? viewerCountryId ?? undefined : country.id;
      if (pair.some(treaty => treatyHasArticle(treaty, kind, committing))) return 'This commitment is already pending or active.';
      if ((kind === 'peace' && hasCeasefire) || (kind === 'ceasefire' && endsWar)) return 'Choose a Peace Treaty or Ceasefire.';
      const reason = assessment?.articles[kind]?.unavailable;
      return endsWar && reason === 'End the war before proposing this article.' ? undefined : reason;
    }

    for (const { side, article, button, marker } of choices) {
      const added = articles[side].some(other => treatyArticleKey(other) === treatyArticleKey(article));
      const reason = added ? 'Already in the treaty.'
        : article.kind === 'transfer' ? undefined : unavailable(side, article.kind);
      button.disabled = busy || Boolean(reason);
      button.dataset.availability = added ? 'added' : reason ? 'blocked' : 'available';
      marker.textContent = added ? '✓' : reason ? '–' : '+';
      button.title = reason ?? (article.kind === 'transfer' ? 'Paid once when the treaty is signed.' : TREATY_DETAILS[article.kind].description);
    }
    for (const { side, button } of territoryButtons) {
      button.disabled = busy || picking || articles[side].length >= MAX_TREATY_ARTICLES_PER_SIDE;
    }
    let issue = duration.validity.valid ? '' : `Choose a term between 1 and ${MAX_TREATY_DAYS} real days.`;
    for (const side of TREATY_SIDES) for (const article of articles[side]) {
      if (article.kind === 'transfer') {
        if (!Number.isInteger(article.amount) || article.amount < 1 || article.amount > MAX_TREATY_TRANSFER) issue ||= 'Enter whole quantities for the transfers.';
        else if (side === 'from' && article.amount > ownStock(article.resource)) issue ||= `You have ${ownStock(article.resource).toLocaleString()} ${TREATY_RESOURCE_LABELS[article.resource].toLowerCase()} available.`;
      } else if (!isTerritorialArticle(article)) issue ||= unavailable(side, article.kind) ?? '';
    }
    if (TREATY_SIDES.some(side => articles[side].length > MAX_TREATY_ARTICLES_PER_SIDE)) issue ||= 'A side has too many treaty articles.';
    if (amending && current?.status !== 'pending') issue ||= 'The original proposal is no longer pending.';
    if (amending && current && (current.name ?? '') === name.value.trim() && current.durationDays === duration.valueAsNumber
      && JSON.stringify(oriented(current)) === JSON.stringify(articles)) issue ||= 'Change a term before sending the counterproposal.';
    constraint.textContent = issue;
    const count = articles.from.length + articles.to.length;
    const rating = assessment && count && !issue ? packageAcceptance(assessment, { durationDays: duration.valueAsNumber || 1, articles }) : undefined;
    scoreBar.value = rating ?? 0;
    scoreValue.textContent = rating === undefined ? '—' : `${rating}%`;
    scoreNote.textContent = rating === undefined ? '' : rating >= AI_TREATY_ACCEPTANCE ? 'Likely to accept' : rating >= 35 ? 'May counter or reject' : 'Likely to reject';
    if (rating !== undefined && [...articles.from, ...articles.to].some(isTerritorialArticle)) {
      scoreNote.textContent += ' · Includes the public land-value quote';
    }
    if (!controls.contains(submitButton)) controls.replaceChildren(submitButton);
    submitText.textContent = amending ? 'Send Counterproposal' : 'Send Proposal';
    submitButton.disabled = busy || !count || !duration.validity.valid || Boolean(issue);
  }

  duration.addEventListener('input', refresh);
  duration.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (duration.validity.valid) closeDuration();
  });
  name.addEventListener('input', refresh);
  dialog?.addEventListener('click', event => {
    if (durationField.open && event.target instanceof Node && !durationField.contains(event.target)) durationField.open = false;
  });
  dialog?.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Escape' && durationField.open) {
      event.preventDefault();
      closeDuration();
    }
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!drafting || submitButton.disabled) return;
    void send({ type: 'proposeTreaty', targetCountryId: country.id, name: name.value.trim(), articles,
      durationDays: duration.valueAsNumber, amendId: amending ? initial?.id : undefined });
  });
  const timer = dialog ? window.setInterval(refresh, 1_000) : undefined;
  const dispose = (): void => {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    if (timer !== undefined) window.clearInterval(timer);
    element.remove();
    onClose();
  };
  if (dialog) {
    dialog.addEventListener('close', () => {
      if (!picking && !dialog.open) dispose();
    });
    document.body.append(dialog);
  }
  if (options?.amend && initial) beginAmendment(initial);
  else {
    renderArticles();
    refresh();
  }
  dialog?.showModal();
  return { element, refresh, close: dispose };
}
