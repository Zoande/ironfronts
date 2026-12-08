import { createCountryFlag } from '../flags';
import { createIcon, RESOURCE_ICON, type IconName } from '../icons';
import type { ProvinceQueueKind } from '@ironfronts/protocol';
import { bindTooltip } from '../tooltip';
import { createUnitPortrait } from '../unit-portraits';
import { BUILDING_ICON, type CatalogDossier } from '../catalog-dossier';
import type { QueueItem, StrategicUiState, UiStore } from '../ui-state';
import type { GameUiActions } from './actions';
import { el, formatEta, numberFormat } from './dom';
import { createProvinceQueue } from './province-queue';
import { createProvinceWorkshop } from './province-workshop';
import { bindWindowDrag } from '../window-drag';

const PROVINCE_FIELDS = ['Allegiance', 'Terrain'] as const;
type ProvinceFieldKey = (typeof PROVINCE_FIELDS)[number];

const FACILITY_CHIPS: ReadonlyArray<{
  key: keyof typeof BUILDING_ICON; label: string;
}> = [
  { key: 'barracks', label: 'Barracks' },
  { key: 'tankPlant', label: 'Tank plant' },
  { key: 'ordnance', label: 'Ordnance works' },
  { key: 'shipyard', label: 'Shipyard' },
  { key: 'missileSite', label: 'Missile site' },
  { key: 'industry', label: 'Industry' },
  { key: 'recruitmentOffice', label: 'Recruitment Office' },
  { key: 'fort', label: 'Fort' },
  { key: 'airbase', label: 'Airbase' },
  { key: 'aircraftFactory', label: 'Aircraft Factory' },
];

/** Use the same facility artwork in the picker, queue, and dossier. */
const FACILITY_ICON: Record<string, IconName> = BUILDING_ICON;

/** Compact painted marks for production types that lacked button icons. */
const UNIT_PRODUCTION_ICON: Readonly<Partial<Record<string, IconName>>> = {
  'armored-car': 'unit-armored-car',
  'light-tank': 'unit-light-tank',
  'medium-tank': 'unit-medium-tank',
  'heavy-tank': 'unit-heavy-tank',
};

export function createProvincePanel(
  store: Pick<UiStore, 'get'>,
  actions: Pick<GameUiActions, 'clearSelection' | 'focusSelected' | 'produceUnit' | 'buildStructure' | 'cancelProvinceOrder' | 'selectDiplomacyCountry'>,
  dossier: CatalogDossier,
) {
  const selection = el('div', 'ifg-province-selection');
  selection.hidden = true;
  const provinceCard = el('section', 'ifg-card ifg-card--province');
  provinceCard.setAttribute('aria-live', 'polite');

  const pvName = el('strong', 'ifg-card__title', '');
  const pvSub = el('span', 'ifg-card__sub', '');
  const pvClose = el('button', 'ifg-card__close');
  pvClose.type = 'button';
  pvClose.title = 'Clear selection';
  pvClose.setAttribute('aria-label', 'Clear selection');
  pvClose.append(createIcon('close'));
  pvClose.addEventListener('click', () => actions.clearSelection());

  const pvFlagHost = el('span', 'ifg-card__flag');
  const pvHead = el('header', 'ifg-province-panel__header');
  const pvHeadText = el('span', 'ifg-province-panel__identity');
  pvHeadText.append(pvName, pvSub);

  // Keep the rally status in the header so it stays visible above the queue.
  const pvRally = el('span', 'ifg-card__iconbtn ifg-card__rally-status');
  pvRally.hidden = true;
  pvRally.append(createIcon('rally'));
  bindTooltip(pvRally, () => ({
    title: 'Rally point set',
    description: 'Newly trained units move to this point.',
  }));

  const pvFocusBtn = el('button', 'ifg-card__iconbtn');
  pvFocusBtn.type = 'button';
  pvFocusBtn.title = 'Centre map on province';
  pvFocusBtn.setAttribute('aria-label', 'Centre map on province');
  pvFocusBtn.append(createIcon('focus'));
  if (actions.focusSelected) {
    pvFocusBtn.addEventListener('click', () => actions.focusSelected?.());
  } else {
    pvFocusBtn.disabled = true;
    pvFocusBtn.title = 'Centre map — not available yet';
  }
  const pvHeaderControls = el('span', 'ifg-province-panel__header-controls');
  pvHeaderControls.append(pvRally, pvFocusBtn);
  pvHeadText.prepend(pvFlagHost);
  pvHead.append(pvHeadText, pvHeaderControls, pvClose);

  const pvGrid = el('div', 'ifg-card__grid');
  const pvFieldValue = new Map<ProvinceFieldKey, HTMLElement>();
  for (const label of PROVINCE_FIELDS) {
    const cell = el('span', 'ifg-field');
    const value = el('b', undefined, '--');
    cell.append(el('small', undefined, label), value);
    pvFieldValue.set(label, value);
    pvGrid.append(cell);
  }

  // Show the public count when close reconnaissance has not identified the buildings.
  const pvFacilities = el('div', 'ifg-card__facilities');
  pvFacilities.append(el('small', 'ifg-card__restitle', 'Buildings'));
  const pvFacChips = el('div', 'ifg-card__facchips');
  const pvFacChipByKey = new Map<string, { card: HTMLElement; level: HTMLElement }>();
  for (const { key, label } of FACILITY_CHIPS) {
    const card = el('button', 'ifg-facility-card');
    card.type = 'button';
    card.title = label;
    const level = el('small', 'ifg-facility-card__level', 'L1');
    card.append(createIcon(BUILDING_ICON[key], 'ifg-facility-card__icon'), el('b', 'ifg-facility-card__name', label), level);
    card.addEventListener('click', () => dossier.openBuilding(key, Number(level.dataset.level ?? 1)));
    pvFacChipByKey.set(key, { card, level });
    pvFacChips.append(card);
  }
  const unknownBuildings = el('div', 'ifg-facility-card ifg-facility-card--unknown');
  const unknownBuildingCount = el('b', 'ifg-facility-card__name');
  const unknownGlyph = el('span', 'ifg-facility-card__unknown-glyph', '?');
  unknownGlyph.setAttribute('aria-hidden', 'true');
  unknownBuildings.append(unknownGlyph, unknownBuildingCount);
  const emptyFacilities = el('span', 'ifg-card__intel-summary', 'No buildings');
  pvFacChips.append(unknownBuildings, emptyFacilities);
  pvFacilities.append(pvFacChips);

  const production = el('div', 'ifg-card__resources');
  const productionHeading = el('div', 'ifg-card__production-heading');
  const occupationNote = el('small', 'ifg-card__occupation', 'Reduced Output');
  occupationNote.hidden = true;
  occupationNote.tabIndex = 0;
  bindTooltip(occupationNote, () => ({
    title: 'Reduced Output',
    description: 'Occupied territory produces 50% of funds and resources, and 25% of manpower.',
  }));
  productionHeading.append(el('small', 'ifg-card__restitle', 'Daily production'), occupationNote);
  const productionChips = el('div', 'ifg-card__reschips');
  production.append(productionHeading, productionChips);
  let productionKey = '';

  const cancelOrder = (queue: ProvinceQueueKind, orderId: string): void => {
    const selected = store.get().selectedProvince;
    if (!selected?.isOwn || selected.commandPending) return;
    const orders = queue === 'training' ? selected.queue : selected.construction;
    if (orders?.[0]?.orderId === orderId) actions.cancelProvinceOrder(selected.id, queue, orderId);
  };
  const trainingQueue = createProvinceQueue('Training', createIcon('unit-infantry'),
    (item) => createUnitPortrait(item.id, item.label),
    (orderId) => cancelOrder('training', orderId));
  const constructionQueue = createProvinceQueue('Construction', createIcon('structure-plant'),
    (item) => createIcon(FACILITY_ICON[item.id] ?? 'structure-plant'),
    (orderId) => cancelOrder('construction', orderId));

  const pvDetails = el('div', 'ifg-card__province-details');
  pvDetails.append(pvGrid, production);
  const pvOverview = el('div', 'ifg-card__overview');
  pvOverview.append(pvFacilities);
  const pvActivity = el('div', 'ifg-card__activity');
  pvActivity.append(trainingQueue.element, constructionQueue.element);
  const pvBody = el('div', 'ifg-card__body');
  pvBody.append(pvDetails, pvOverview, pvActivity);
  provinceCard.append(pvHead, pvBody);

  const pvCommandBar = el('div', 'ifg-province-commands');
  pvCommandBar.hidden = true;
  const makeProvinceCommand = (label: string, defaultIcon: IconName) => {
    const button = el('button', `ifg-province-command ifg-province-command--${label.toLowerCase()}`);
    button.type = 'button';
    const artwork = el('span', 'ifg-province-command__artwork');
    artwork.setAttribute('aria-hidden', 'true');
    artwork.append(createIcon(defaultIcon));
    let artworkKey: string = defaultIcon;
    const copy = el('span', 'ifg-province-command__copy');
    const detail = el('span', 'ifg-province-command__detail');
    detail.hidden = true;
    copy.append(el('span', 'ifg-province-command__label', label), detail);
    const progress = el('span', 'ifg-province-command__progress');
    progress.setAttribute('aria-hidden', 'true');
    progress.hidden = true;
    const fill = el('i');
    progress.append(fill);
    button.append(artwork, copy, progress);

    const render = (active?: QueueItem, itemIcon?: IconName): void => {
      const nextArtworkKey = itemIcon ?? (active ? `portrait:${active.id}` : defaultIcon);
      if (nextArtworkKey !== artworkKey) {
        artworkKey = nextArtworkKey;
        artwork.replaceChildren(itemIcon ? createIcon(itemIcon)
          : active ? createUnitPortrait(active.id, active.label)
          : createIcon(defaultIcon));
      }
      detail.hidden = !active;
      progress.hidden = !active;
      if (active) {
        const percent = Math.round(active.progress * 100);
        if (detail.textContent !== active.label) detail.textContent = active.label;
        detail.title = active.label;
        fill.style.width = `${percent}%`;
        const status = active.paused ? 'paused' : `${formatEta(active.etaSeconds)} remaining`;
        button.setAttribute('aria-label', `${label}: ${active.label}, ${percent} percent, ${status}`);
      } else {
        button.removeAttribute('aria-label');
      }
    };
    return { button, render };
  };
  const trainCommand = makeProvinceCommand('Train', 'unit-infantry');
  const buildCommand = makeProvinceCommand('Build', 'structure-plant');
  pvCommandBar.append(trainCommand.button, buildCommand.button);
  selection.append(pvCommandBar, provinceCard);
  bindWindowDrag(selection, pvHead);

  const workshop = createProvinceWorkshop(store, actions, dossier);
  trainCommand.button.addEventListener('click', () => workshop.open('train'));
  buildCommand.button.addEventListener('click', () => workshop.open('build'));

  let pvFlagKey = '';

  function render(state: Pick<StrategicUiState, 'selectedProvince'>): void {
    const province = state.selectedProvince;
    workshop.render(province);
    selection.hidden = !province;
    pvCommandBar.hidden = !province?.isOwn;
    if (!province) return;

    const ownTag = province.isOwn === true ? ' · Your territory'
      : province.isOwn === false ? ' · Foreign' : '';
    pvName.textContent = province.name;
    pvSub.textContent = `${province.owner} · ${province.terrain}${ownTag}`;
    provinceCard.classList.toggle('is-foreign', province.isOwn === false);
    const diplomacyCountryId = province.diplomacyCountryId;
    const nextPvFlagKey = `${province.owner}|${province.ownerColor}|${province.ownerUsername ?? ''}|${diplomacyCountryId ?? ''}`;
    if (nextPvFlagKey !== pvFlagKey) {
      pvFlagKey = nextPvFlagKey;
      pvFlagHost.replaceChildren(createCountryFlag(province.owner, province.ownerColor, 'inline', province.ownerUsername,
        diplomacyCountryId !== undefined
          ? { label: 'Open diplomacy with', onClick: () => actions.selectDiplomacyCountry(diplomacyCountryId) } : undefined));
    }
    pvFieldValue.get('Allegiance')!.textContent = province.isOwn
      ? (province.occupied ? 'Your command (occupied)' : 'Your command')
      : province.owner;
    pvFieldValue.get('Terrain')!.textContent = province.terrain;
    const daily = province.dailyProduction;
    const nextProductionKey = JSON.stringify(daily);
    production.hidden = !daily;
    occupationNote.hidden = !province.occupied;
    if (daily && nextProductionKey !== productionKey) {
      productionChips.replaceChildren(...([
        ['funds', daily.funds], ['manpower', daily.manpower], [daily.resource, daily.amount],
      ] as const).map(([resource, amount]) => {
        const label = resource[0].toUpperCase() + resource.slice(1);
        const chip = el('span', 'ifg-rchip');
        chip.title = `${label} per real day`;
        chip.append(createIcon(RESOURCE_ICON[resource], 'ifg-rchip__icon'),
          el('b', 'ifg-rchip__value', numberFormat.format(Math.round(amount))));
        return chip;
      }));
      productionKey = nextProductionKey;
    }

    const buildings = province.buildings;
    const knownFacilities = buildings != null;
    const buildingCount = knownFacilities ? Object.values(buildings).filter(level => level > 0).length : province.buildingCount;
    unknownBuildings.hidden = knownFacilities || buildingCount === 0;
    unknownBuildingCount.textContent = buildingCount === undefined ? 'Buildings unknown'
      : `${buildingCount} ${buildingCount === 1 ? 'building' : 'buildings'}`;
    emptyFacilities.hidden = buildingCount !== 0;
    for (const { key } of FACILITY_CHIPS) {
      const chip = pvFacChipByKey.get(key)!;
      const level = buildings?.[key] ?? 0;
      chip.card.hidden = level <= 0;
      chip.level.textContent = `Level ${level}`;
      chip.level.dataset.level = String(level);
    }

    const isOwn = province.isOwn === true;
    const pending = province.commandPending === true;
    const prod = province.producible ?? [];
    const training = province.queue ?? [];
    const construction = province.construction ?? [];
    pvRally.hidden = !(isOwn && prod.some(option => option.etaSeconds !== undefined) && province.rally);
    constructionQueue.heading.textContent = 'Construction';
    trainingQueue.render(training, isOwn, pending, knownFacilities || isOwn);
    constructionQueue.render(construction, isOwn, pending, knownFacilities || isOwn);

    const trainingHead = isOwn ? training[0] : undefined;
    const constructionHead = isOwn ? construction[0] : undefined;
    trainCommand.render(trainingHead, trainingHead ? UNIT_PRODUCTION_ICON[trainingHead.id.replace(/-l[2-8]$/, '')] : undefined);
    buildCommand.render(constructionHead, constructionHead ? FACILITY_ICON[constructionHead.id] : undefined);
    trainCommand.button.disabled = pending;
    buildCommand.button.disabled = pending;
  }

  return {
    selection,
    picker: workshop.overlay,
    closePicker: workshop.close,
    render,
  };
}
