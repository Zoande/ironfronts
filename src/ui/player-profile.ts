import { createFlag } from './flags';
import { createCommanderProgress } from './commander-progress';
import { createIcon, type IconName } from './icons';
import { el } from './shell/dom';
import type { PlayerProfileView } from './state/player-profile';
import { bindTooltip } from './tooltip';
import { bindWindowDrag } from './window-drag';
import './styles/player-profile.css';

export type PlayerProfileAction = 'diplomacy' | 'message' | 'locate' | 'treaties' | 'research' | 'market';

const integers = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });
const controllerNames = { player: 'Player', ai: 'AI', neutral: 'Neutral' };
const relationNames = { allied: 'Allied', war: 'At War', neutral: 'Neutral' };

function text<K extends keyof HTMLElementTagNameMap>(tag: K, value: string, className?: string): HTMLElementTagNameMap[K] {
  const element = el(tag, className);
  element.textContent = value;
  return element;
}

function n(value: number | undefined): string { return value === undefined ? '—' : integers.format(value); }
function pct(value: number | null): string { return value === null ? '—' : percent.format(value); }

export function combatWheel(kills: number, deaths: number): { ratio: string; share: number | null } {
  const total = kills + deaths;
  return {
    ratio: deaths > 0 ? (kills / deaths).toFixed(2) : kills > 0 ? '∞' : '—',
    share: total > 0 ? kills / total : null,
  };
}

function section(title: string, icon: IconName, extraClass?: string): HTMLElement {
  const panel = el('section', extraClass ? `ifg-profile__section ${extraClass}` : 'ifg-profile__section');
  const heading = el('h3');
  heading.append(createIcon(icon), text('span', title));
  panel.append(heading);
  return panel;
}

interface Detail { label: string; value: string; tone?: 'positive' | 'negative' }
function details(...rows: Detail[]): HTMLElement {
  const list = el('dl', 'ifg-profile__details');
  for (const { label, value, tone } of rows) {
    const row = el('div');
    const datum = text('dd', value);
    if (tone) datum.dataset.tone = tone;
    row.append(text('dt', label), datum);
    list.append(row);
  }
  return list;
}

function wheel(value: string, label: string, share: number | null, kind: 'combat' | 'land' | 'condition'): HTMLElement {
  const ring = el('div', 'ifg-profile__wheel');
  ring.dataset.kind = kind;
  ring.setAttribute('role', 'img');
  ring.setAttribute('aria-label', `${label}: ${value}`);
  if (share !== null) ring.style.setProperty('--profile-wheel-share', `${Math.max(0, Math.min(1, share)) * 100}%`);
  const center = el('span', 'ifg-profile__wheel-center');
  center.setAttribute('aria-hidden', 'true');
  center.append(text('strong', value), text('small', label));
  ring.append(center);
  return ring;
}

function nationalStanding(view: PlayerProfileView): HTMLElement {
  const { territory } = view.country;
  const standing = section('National Standing', 'objectives', 'ifg-profile__standing');
  const insignia = el('div', 'ifg-profile__insignia');
  insignia.append(createIcon('treaty-seal'));
  const position = el('div', 'ifg-profile__rank');
  position.append(text('strong', territory?.rank != null ? `#${n(territory.rank)}` : '—'),
    text('span', 'Territorial ranking'),
    text('small', view.campaign && territory?.rank != null ? `of ${n(view.campaign.rankedCountries)} ranked countries` : 'Unranked'));
  standing.append(insignia, position, details(
    { label: 'Provinces held', value: n(territory?.controlled) },
    { label: 'Total power', value: n(view.country.power?.total) },
  ));
  return standing;
}

function countryIdentity(view: PlayerProfileView): HTMLElement {
  const { country, campaign } = view;
  const identity = el('section', 'ifg-profile__identity');
  const header = el('div', 'ifg-profile__identity-head');
  const flagCase = el('div', 'ifg-profile__flag-case');
  flagCase.append(createFlag(country.name, country.color, 'command'));
  const copy = el('div', 'ifg-profile__identity-copy');
  copy.append(text('h3', country.name));
  if (country.username) copy.append(text('p', country.username, 'ifg-profile__commander'));
  const badges = el('div', 'ifg-profile__badges');
  badges.append(text('span', controllerNames[country.controller]));
  const relation = text('span', view.own ? 'Your command' : relationNames[view.relation]);
  relation.dataset.tone = view.own || view.relation === 'allied' ? 'positive' : view.relation === 'war' ? 'negative' : 'neutral';
  badges.append(relation);
  copy.append(badges);
  header.append(flagCase, copy);
  const control = el('div', 'ifg-profile__control');
  const controlled = country.territory?.controlled;
  const share = controlled !== undefined && campaign && campaign.landProvinces > 0 ? controlled / campaign.landProvinces : null;
  const label = el('div', 'ifg-profile__control-label');
  label.append(text('strong', 'Territorial Control'), text('b', pct(share)));
  const track = el('div', 'ifg-profile__control-track');
  track.setAttribute('role', 'meter');
  track.setAttribute('aria-label', 'Territorial control');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', String((share ?? 0) * 100));
  track.setAttribute('aria-valuetext', share === null ? 'Unavailable' : pct(share));
  const fill = el('i');
  fill.style.width = `${(share ?? 0) * 100}%`;
  track.append(fill);
  control.append(label, track, text('small', `${n(controlled)} of ${n(campaign?.landProvinces)} land provinces`));
  identity.append(header);
  if (view.own) {
    const progress = createCommanderProgress();
    progress.render(view.commander ?? null);
    identity.append(progress.element);
  }
  identity.append(control);
  return identity;
}

function territorySection(view: PlayerProfileView): HTMLElement {
  const block = section('National Territory', 'provinces');
  const territory = view.country.territory;
  if (!territory) {
    block.append(text('p', 'Territorial report unavailable.', 'ifg-profile__empty'));
    return block;
  }
  const share = territory.homeland > 0 ? territory.retained / territory.homeland : null;
  block.append(wheel(pct(share), 'Homeland retained', share, 'land'),
    details(
      { label: 'Controlled provinces', value: n(territory.controlled) },
      { label: 'Homeland held', value: n(territory.retained), tone: 'positive' },
      { label: 'Foreign provinces occupied', value: n(territory.controlled - territory.retained) },
      { label: 'Homeland lost', value: n(territory.homeland - territory.retained), tone: 'negative' },
      { label: 'Original capital', value: territory.capital?.name ?? 'Unknown' },
      { label: 'Capital status', value: territory.capital ? territory.capital.controlled ? 'Held' : 'Lost' : 'Unknown',
        tone: territory.capital ? territory.capital.controlled ? 'positive' : 'negative' : undefined },
    ));
  return block;
}

function combatSection(view: PlayerProfileView): HTMLElement {
  const block = section('Combat Record', 'note-combat', 'ifg-profile__combat');
  block.append(text('p', 'Current campaign', 'ifg-profile__caption'));
  const record = view.country.combatRecord;
  const { ratio, share } = combatWheel(record?.kills ?? 0, record?.deaths ?? 0);
  const chart = wheel(ratio, 'K/D', share, 'combat');
  chart.tabIndex = 0;
  chart.setAttribute('aria-label', `Kill to death ratio ${ratio}, ${n(record?.kills)} enemy units destroyed, ${n(record?.deaths)} own units lost`);
  block.append(chart, details({ label: 'Kills', value: n(record?.kills), tone: 'positive' },
    { label: 'Deaths', value: n(record?.deaths), tone: 'negative' }));
  if (view.campaign?.combatStartedAtTick !== undefined) {
    block.append(text('small', 'Tracking began after this campaign started.', 'ifg-profile__note'));
  } else if (!record) {
    block.append(text('small', 'Combat report unavailable.', 'ifg-profile__note'));
  }
  return block;
}

function militarySection(view: PlayerProfileView): HTMLElement {
  const block = section('Military Intelligence', 'stat-troops');
  const military = view.military;
  if (!military) {
    const empty = el('div', 'ifg-profile__classified');
    empty.append(createIcon('treaty-intelligence'), text('strong', view.own ? 'Awaiting Report' : 'Limited Intelligence'),
      text('p', view.own ? 'Your national military summary is unavailable.' : 'Current military strength and readiness are classified.'));
    block.append(empty);
    return block;
  }
  const condition = wheel(pct(military.condition), 'Force condition', military.condition, 'condition');
  condition.tabIndex = 0;
  block.append(condition, details(
    { label: 'Military units', value: n(military.landUnits + military.navalUnits) },
    { label: 'Land units', value: n(military.landUnits) },
    { label: 'Naval units', value: n(military.navalUnits) },
    { label: 'Formations', value: n(military.formations) },
    { label: 'Supply reserves', value: pct(military.supply) },
  ));
  return block;
}

const actions: ReadonlyArray<{ id: PlayerProfileAction; label: string; icon: IconName; own: boolean }> = [
  { id: 'diplomacy', label: 'Diplomacy', icon: 'nav-diplomacy', own: false },
  { id: 'message', label: 'Send Message', icon: 'note-diplomacy', own: false },
  { id: 'locate', label: 'Locate Country', icon: 'focus', own: false },
  { id: 'treaties', label: 'Treaties', icon: 'treaty-seal', own: false },
  { id: 'research', label: 'Technology', icon: 'nav-technology', own: true },
  { id: 'market', label: 'Market', icon: 'nav-trade', own: true },
];

export function createPlayerProfileWindow(
  close: () => void, act: (action: PlayerProfileAction, profile: PlayerProfileView) => void,
) {
  const element = el('section', 'ifg-profile');
  element.id = 'ifg-player-profile';
  element.hidden = true;
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-modal', 'false');
  element.setAttribute('aria-labelledby', 'ifg-profile-title');
  const header = el('header', 'ifg-profile__header');
  const heading = text('h2', 'Player Profile');
  heading.id = 'ifg-profile-title';
  const exit = el('button', 'ifg-profile__close');
  exit.type = 'button';
  exit.setAttribute('aria-label', 'Close player profile');
  exit.append(createIcon('close'));
  exit.addEventListener('click', close);
  header.append(createIcon('treaty-signatory'), heading, exit);
  bindWindowDrag(element, header);

  const body = el('div', 'ifg-profile__body');
  const status = text('p', 'Awaiting live update · showing the last report', 'ifg-profile__offline');
  status.setAttribute('role', 'status');
  const footer = el('footer', 'ifg-profile__actions');
  let current: PlayerProfileView | null = null;
  const wheelTooltips: Array<() => void> = [];
  const controls = actions.map(action => {
    const button = el('button', 'ifg-profile__action');
    button.type = 'button';
    button.append(createIcon(action.icon), text('span', action.label));
    button.addEventListener('click', () => { if (current) act(action.id, current); });
    footer.append(button);
    return { ...action, button };
  });
  element.append(header, status, body, footer);

  function render(view: PlayerProfileView | null): void {
    if (current === view) return;
    const switching = current?.country.id !== view?.country.id;
    current = view;
    element.hidden = view === null;
    for (const dispose of wheelTooltips.splice(0)) dispose();
    if (!view) return;
    status.hidden = view.fresh;
    const focusedWheel = body.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.kind
      : undefined;
    const overview = el('div', 'ifg-profile__overview');
    overview.append(nationalStanding(view), countryIdentity(view));
    const reports = el('div', 'ifg-profile__reports');
    reports.append(territorySection(view), combatSection(view), militarySection(view));
    body.replaceChildren(overview, reports);
    const combatChart = reports.querySelector<HTMLElement>('[data-kind="combat"]')!;
    wheelTooltips.push(bindTooltip(combatChart, { title: 'Campaign kill/death ratio',
      description: 'Enemy units destroyed divided by own units lost to hostilities. The ring compares each total to all recorded casualties.' }));
    const condition = reports.querySelector<HTMLElement>('[data-kind="condition"]');
    if (condition) wheelTooltips.push(bindTooltip(condition, { title: 'Force condition',
      description: 'Total current formation HP as a share of maximum formation HP.' }));
    for (const action of controls) {
      action.button.hidden = action.own !== view.own;
      action.button.disabled = action.id === 'locate' ? !view.country.territory?.locate
        : action.id === 'message' ? !view.fresh || view.country.controller !== 'player'
        : action.id === 'treaties' ? !view.fresh
        : false;
    }
    if (switching) {
      body.scrollTop = 0;
      exit.focus({ preventScroll: true });
    } else if (focusedWheel) body.querySelector<HTMLElement>(`[data-kind="${focusedWheel}"]`)?.focus({ preventScroll: true });
  }
  return { element, render };
}
