import { PROVINCE_QUEUE_LIMIT, provinceQueueLimitReason } from '../../game/province-queue-limit';
import type { BuildingId } from '../../game/building-ids';
import type { UnitCategory } from '../../game/units/unit-types';
import type { ProvinceQueueKind } from '@ironfronts/protocol';
import { createBuildingPortrait } from '../building-portraits';
import { buildingBonuses, type CatalogDossier } from '../catalog-dossier';
import { createCountryFlag } from '../flags';
import { createIcon, RESOURCE_ICON, type IconName } from '../icons';
import { catalogueLevel, createRankInsignia } from '../rank-insignia';
import { bindTooltip } from '../tooltip';
import type { ProvinceBuildingOption, ProvinceWorkOption, QueueItem, SelectedProvince, UiStore } from '../ui-state';
import { createUnitPortrait } from '../unit-portraits';
import { bindWindowDrag } from '../window-drag';
import type { GameUiActions } from './actions';
import { el, formatEta } from './dom';
import { createProvinceQueue } from './province-queue';
import '../styles/province-workshop.css';

type TrainingTab = Exclude<UnitCategory, 'recon'>;
type WorkshopTab = 'buildings' | TrainingTab;
type WorkshopActions = Pick<GameUiActions, 'produceUnit' | 'buildStructure' | 'cancelProvinceOrder'>;

const TABS: ReadonlyArray<{ id: WorkshopTab; label: string; icon: IconName }> = [
  { id: 'buildings', label: 'Buildings', icon: 'structure-plant' },
  { id: 'infantry', label: 'Infantry', icon: 'marker-infantry' },
  { id: 'armor', label: 'Armour', icon: 'marker-medium-tank' },
  { id: 'artillery', label: 'Artillery', icon: 'marker-artillery' },
  { id: 'naval', label: 'Navy', icon: 'unit-destroyer' },
  { id: 'air', label: 'Air Force', icon: 'unit-fighter' },
];

const FACILITY_GROUPS: ReadonlyArray<{ label: string; ids: readonly BuildingId[] }> = [
  { label: 'Province economy', ids: ['industry', 'recruitmentOffice'] },
  { label: 'Military facilities', ids: ['barracks', 'ordnance', 'tankPlant', 'shipyard', 'aircraftFactory', 'airbase'] },
  { label: 'Strategic infrastructure', ids: ['fort', 'missileSite'] },
];

const COST_NAMES = { funds: 'Funds', manpower: 'Manpower', food: 'Food', stone: 'Stone', metal: 'Metal', oil: 'Oil' };
const amountFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const PREVIEW_SIZE = 4;
const tabFor = (category: UnitCategory): TrainingTab => category === 'recon' ? 'armor' : category;
const ordersFor = (province: SelectedProvince, kind: ProvinceQueueKind): readonly QueueItem[] =>
  (kind === 'training' ? province.queue : province.construction) ?? [];

function artwork(id: string, label: string, kind: ProvinceQueueKind, tier = 1): HTMLElement {
  return kind === 'training' ? createUnitPortrait(id, label) : createBuildingPortrait(id, tier, label);
}

function createQueuePreview(kind: ProvinceQueueKind) {
  const line = el('div', 'ifg-workshop__queue-line');
  const label = kind === 'training' ? 'Training' : 'Construction';
  const name = el('strong', '', label);
  const count = el('span', 'ifg-workshop__capacity');
  const track = el('div', 'ifg-workshop__track');
  const overflow = el('span', 'ifg-workshop__overflow');
  const slots = Array.from({ length: PREVIEW_SIZE }, () => el('span', 'ifg-workshop__slot'));
  track.append(...slots, overflow);
  line.append(name, count, track);
  let previewIds: Array<string | undefined> = [];
  function render(items: readonly QueueItem[]): void {
    count.textContent = `${items.length}/${PROVINCE_QUEUE_LIMIT}`;
    count.classList.toggle('is-full', items.length >= PROVINCE_QUEUE_LIMIT);
    count.title = `${label} orders, including the active job`;
    count.setAttribute('aria-label', `${items.length} of ${PROVINCE_QUEUE_LIMIT} ${label.toLowerCase()} slots in use`);
    const shown = items.slice(1, 1 + PREVIEW_SIZE);
    const hidden = Math.max(0, items.length - 1 - PREVIEW_SIZE);
    overflow.hidden = hidden === 0;
    overflow.textContent = `+${hidden}`;
    overflow.title = hidden ? items.slice(1 + PREVIEW_SIZE).map(item => item.label).join(', ') : '';
    slots.forEach((slot, index) => {
      const item = shown[index];
      if (previewIds[index] === item?.orderId) return;
      slot.classList.toggle('is-filled', Boolean(item));
      slot.title = item?.label ?? '';
      slot.replaceChildren(...(item ? [artwork(item.id, item.label, kind, item.targetTier)] : []));
    });
    previewIds = shown.map(item => item.orderId);
  }
  return { line, render };
}

function orderBlock(province: SelectedProvince, kind: ProvinceQueueKind, option: ProvinceWorkOption): string | undefined {
  if (province.commandPending) return 'Waiting for the server to confirm your last order.';
  const limit = provinceQueueLimitReason(kind, ordersFor(province, kind).length);
  if (limit) return limit;
  if (!option.available || !option.affordable) return option.reason ?? 'This order is unavailable.';
  return undefined;
}

export function createProvinceWorkshop(
  store: Pick<UiStore, 'get'>, actions: WorkshopActions, dossier: CatalogDossier,
) {
  const overlay = el('div', 'ifg-province-workshop');
  overlay.hidden = true;
  const panel = el('section', 'ifg-workshop');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'ifg-province-workshop-title');
  overlay.append(panel);
  const header = el('header', 'ifg-workshop__head');
  const identity = el('div', 'ifg-workshop__identity');
  const flag = el('span', 'ifg-workshop__flag');
  const title = el('h2');
  title.id = 'ifg-province-workshop-title';
  identity.append(flag, title);
  const closeButton = el('button', 'ifg-workshop__close');
  closeButton.type = 'button';
  closeButton.setAttribute('aria-label', 'Close province workshop');
  closeButton.append(createIcon('close'));
  header.append(identity, closeButton);
  bindWindowDrag(panel, header);

  const dashboard = el('div', 'ifg-workshop__dashboard');
  const makeCurrent = (kind: ProvinceQueueKind, icon: IconName, label: string) => {
    const queue = createProvinceQueue(label, createIcon(icon), item => artwork(item.id, item.label, kind, item.targetTier), orderId => {
      const province = store.get().selectedProvince;
      if (!province?.isOwn || province.id !== selectedId || province.commandPending) return;
      if (ordersFor(province, kind)[0]?.orderId === orderId) actions.cancelProvinceOrder(province.id, kind, orderId);
    }, false);
    queue.heading.textContent = `Current ${label.toLowerCase()}`;
    return queue;
  };
  const construction = makeCurrent('construction', 'structure-plant', 'Construction');
  const training = makeCurrent('training', 'marker-infantry', 'Training');
  const upcoming = el('section', 'ifg-workshop__upcoming');
  const buildPreview = createQueuePreview('construction');
  const trainPreview = createQueuePreview('training');
  upcoming.append(el('h3', '', 'Up next'), buildPreview.line, trainPreview.line);
  dashboard.append(construction.element, training.element, upcoming);

  const tabs = el('nav', 'ifg-workshop__tabs');
  tabs.setAttribute('aria-label', 'Province catalogue');
  const tabButtons = new Map<WorkshopTab, HTMLButtonElement>();
  const list = el('div', 'ifg-workshop__catalogue');
  list.setAttribute('aria-label', 'Available projects');
  list.tabIndex = 0;
  for (const { id, label, icon } of TABS) {
    const button = el('button', 'ifg-workshop__tab');
    button.type = 'button';
    button.append(createIcon(icon), el('span', '', label));
    button.addEventListener('click', () => {
      tab = id;
      list.scrollTop = 0;
      render(store.get().selectedProvince);
    });
    tabButtons.set(id, button);
    tabs.append(button);
  }
  panel.append(header, dashboard, tabs, list);

  let selectedId: number | undefined;
  let tab: WorkshopTab = 'buildings';
  let catalogueKey = '';
  let focusReturn: HTMLElement | null = null;
  function close(): void {
    if (overlay.hidden) return;
    overlay.hidden = true;
    selectedId = undefined;
    if (focusReturn?.isConnected && !focusReturn.closest('[hidden]')) focusReturn.focus({ preventScroll: true });
    focusReturn = null;
  }
  closeButton.addEventListener('click', close);
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });

  function open(mode: 'train' | 'build'): void {
    const province = store.get().selectedProvince;
    if (!province?.isOwn || province.commandPending) return;
    selectedId = province.id;
    focusReturn = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const supported = province.producible?.find(option => option.available || option.etaSeconds !== undefined);
    tab = mode === 'build' ? 'buildings' : supported ? tabFor(supported.category) : 'infantry';
    title.textContent = province.name;
    flag.replaceChildren(createCountryFlag(province.owner, province.ownerColor, 'command', province.ownerUsername));
    catalogueKey = '';
    overlay.hidden = false;
    render(province);
    list.scrollTop = 0;
    closeButton.focus({ preventScroll: true });
  }

  function placeOrder(kind: ProvinceQueueKind, option: ProvinceWorkOption, tier: number): void {
    const province = store.get().selectedProvince;
    if (!province?.isOwn || province.id !== selectedId) return;
    const latest = (kind === 'training' ? province.producible : province.buildable)?.find(item => item.id === option.id);
    if (!latest || orderBlock(province, kind, latest) || ('targetTier' in latest && latest.targetTier !== tier)) return;
    if (kind === 'training') actions.produceUnit(province.id, option.id);
    else actions.buildStructure(province.id, option.id);
  }

  function row(province: SelectedProvince, option: ProvinceWorkOption, kind: ProvinceQueueKind): HTMLElement {
    const trainingOrder = kind === 'training';
    const buildingId = option.id as BuildingId;
    const tier = trainingOrder ? catalogueLevel(option.id) : (option as ProvinceBuildingOption).targetTier ?? 1;
    const currentTier = trainingOrder ? 0 : province.buildings?.[buildingId] ?? 0;
    const reason = orderBlock(province, kind, option);
    const element = el('article', 'ifg-workshop__row');
    element.classList.toggle('is-locked', !option.available);
    const project = el('div', 'ifg-workshop__project');
    const visual = el('div', 'ifg-workshop__art');
    visual.append(artwork(option.id, option.name, kind, tier), createRankInsignia(tier, 'ifg-workshop__rank'));
    const copy = el('div', 'ifg-workshop__project-copy');
    const level = currentTier && currentTier !== tier ? `Level ${currentTier} → ${tier}` : `Level ${tier}`;
    const bonuses = trainingOrder ? [] : buildingBonuses(buildingId, tier);
    const name = el('h4');
    name.textContent = option.name;
    copy.append(name, el('span', 'ifg-workshop__level', level));
    if (bonuses.length) copy.append(el('small', 'ifg-workshop__bonus', bonuses.join(' · ')));
    if (reason && !province.commandPending) {
      const restriction = el('small', 'ifg-workshop__restriction');
      restriction.textContent = reason;
      copy.append(restriction);
    }
    project.append(visual, copy);

    const costs = el('div', 'ifg-workshop__costs');
    costs.setAttribute('aria-label', option.costLabel || 'No resource cost');
    for (const item of option.costItems) {
      const chip = el('span', 'ifg-workshop__cost');
      chip.title = COST_NAMES[item.resource];
      chip.append(createIcon(RESOURCE_ICON[item.resource]), el('b', '', amountFormat.format(item.amount)));
      costs.append(chip);
    }

    const time = el('span', 'ifg-workshop__time');
    time.append(createIcon('cmd-delay'), el('b', '', option.etaSeconds === undefined ? '—' : formatEta(option.etaSeconds)));
    time.title = 'Estimated real time once work starts';
    const buttons = el('div', 'ifg-workshop__row-actions');
    const info = el('button', 'ifg-workshop__info');
    info.type = 'button';
    info.setAttribute('aria-label', `Inspect ${option.name}`);
    info.title = `Inspect ${option.name}`;
    info.dataset.focusKey = `info:${option.id}`;
    info.append(createIcon('note-information'));
    info.addEventListener('click', () => trainingOrder ? dossier.openUnit(option.id) : dossier.openBuilding(buildingId, tier));
    const action = ordersFor(province, kind).length ? 'Queue' : trainingOrder ? 'Train' : currentTier ? 'Upgrade' : 'Build';
    const order = el('button', 'ifg-workshop__order');
    order.type = 'button';
    order.setAttribute('aria-label', `${action} ${option.name}`);
    order.setAttribute('aria-disabled', String(Boolean(reason)));
    order.dataset.focusKey = `order:${option.id}`;
    order.append(createIcon(action === 'Queue' ? 'cmd-delay' : trainingOrder ? 'stat-troops' : 'cmd-upgrade'), el('b', '', action));
    bindTooltip(order, { title: `${action} ${option.name}`, disabledReason: reason,
      description: action === 'Queue' ? 'Add this order after the existing jobs.' : undefined });
    order.addEventListener('click', () => placeOrder(kind, option, tier));
    buttons.append(info, order);
    element.append(project, costs, time, buttons);
    return element;
  }

  function render(province: SelectedProvince | null): void {
    if (overlay.hidden) return;
    if (!province?.isOwn || province.id !== selectedId) { close(); return; }
    const builds = ordersFor(province, 'construction');
    const trains = ordersFor(province, 'training');
    construction.render(builds, true, province.commandPending === true);
    training.render(trains, true, province.commandPending === true);
    buildPreview.render(builds);
    trainPreview.render(trains);
    const options = tab === 'buildings' ? province.buildable ?? []
      : (province.producible ?? []).filter(option => tabFor(option.category) === tab);
    const nextKey = JSON.stringify([tab, options, province.buildings, province.commandPending, builds.length, trains.length]);
    if (catalogueKey === nextKey) return;
    catalogueKey = nextKey;
    for (const [id, button] of tabButtons) button.setAttribute('aria-pressed', String(id === tab));
    const focused = document.activeElement;
    const focusKey = focused instanceof HTMLElement && list.contains(focused) ? focused.dataset.focusKey : undefined;
    const scrollTop = list.scrollTop;
    const columns = el('div', 'ifg-workshop__columns');
    for (const label of ['Project', 'Resources', 'Work time', 'Order']) columns.append(el('span', '', label));
    list.replaceChildren(columns);
    if (tab === 'buildings') {
      for (const group of FACILITY_GROUPS) {
        const groupOptions = group.ids.flatMap(id => options.filter(option => option.id === id));
        if (!groupOptions.length) continue;
        const section = el('section', 'ifg-workshop__group');
        section.append(el('h3', '', group.label), ...groupOptions.map(option => row(province, option, 'construction')));
        list.append(section);
      }
    } else list.append(...options.map(option => row(province, option, 'training')));
    if (!options.length) list.append(el('p', 'ifg-workshop__empty', 'No projects available in this catalogue.'));
    list.scrollTop = scrollTop;
    if (focusKey) list.querySelector<HTMLButtonElement>(`[data-focus-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  }

  return { overlay, close, open, render };
}
