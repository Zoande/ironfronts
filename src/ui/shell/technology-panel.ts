import { createIcon, type IconName } from '../icons';
import { bindTooltip } from '../tooltip';
import { createUnitPortrait } from '../unit-portraits';
import { createCatalogDossier, BUILDING_ICON } from '../catalog-dossier';
import { createRankInsignia } from '../rank-insignia';
import type {
  StrategicUiState, TechnologyBranch,
  TechnologyCategory, UiStore
} from '../ui-state';
import type { GameUiActions } from './actions';
import { el, formatEta } from './dom';
import { FACILITY_IDS, type FacilityId } from '../../game/building-ids';
import { MILITIA_MAX_LEVEL } from '../../game/units/unit-catalog';
import { technologyLevelCap, TECHNOLOGY_LABELS, TECHNOLOGY_MAX_LEVEL } from '../../game/technology';
import { bindWindowDrag } from '../window-drag';

// below for the id -> filename mapping). Not every branch has art yet, so lookups
// are optional — the panel falls back to its plain background when art is missing.
const technologyBackdropAssets = import.meta.glob('../assets/technology/backdrop-*.jpg', {
  eager: true, query: '?url', import: 'default',
}) as Record<string, string>;
const technologyBackdropUrl = (category: TechnologyCategory): string | undefined => {
  return technologyBackdropAssets[`../assets/technology/backdrop-${category}.jpg`];
};

const FACILITY_DESCRIPTIONS: Record<FacilityId, string> = {
  barracks: 'Unlocks faster Barracks for infantry and militia.',
  tankPlant: 'Unlocks faster Tank Plants for armored cars and tanks.',
  ordnance: 'Unlocks faster Ordnance Workshops and higher-tier Missile Sites.',
  shipyard: 'Unlocks faster Shipyards in coastal cities.',
  airbase: 'Improves aircraft training and refuelling from Phase II.',
};

interface TechnologyLineDefinition {
  readonly id: string;
  readonly technology?: TechnologyBranch;
  readonly label: string;
  readonly shortLabel: string;
  readonly icon: IconName;
  readonly description: string;
  readonly comingSoon?: boolean;
  readonly maxLevel?: number;
}

const TECHNOLOGY_CATEGORIES: ReadonlyArray<{
  id: TechnologyCategory; label: string; icon: IconName; lines: readonly TechnologyLineDefinition[];
}> = [
  { id: 'infantry', label: 'Infantry', icon: 'unit-infantry', lines: [
    { id: 'infantry', technology: 'infantry', label: 'Line Infantry', shortLabel: 'Infantry', icon: 'unit-infantry', description: 'Modernises the line battalions that hold and contest territory.' },
    { id: 'militia', technology: 'infantry', label: 'Territorial Militia', shortLabel: 'Militia', icon: 'unit-militia', maxLevel: MILITIA_MAX_LEVEL, description: 'Low-cost territorial infantry. Camouflage improves with Infantry Doctrine up to Level 4. Armored cars can reveal it.' },
    { id: 'commandos', label: 'Commandos', shortLabel: 'Commandos', icon: 'unit-commandos', description: 'A future elite infiltration and raiding troop family.', comingSoon: true },
  ] },
  { id: 'training', label: 'Training', icon: 'structure-barracks', lines: FACILITY_IDS.map((id) => ({
    id, technology: id, label: TECHNOLOGY_LABELS[id], shortLabel: id === 'ordnance' ? 'Ordnance' : TECHNOLOGY_LABELS[id],
    icon: BUILDING_ICON[id], description: FACILITY_DESCRIPTIONS[id],
  })) },
  { id: 'hybrid', label: 'Support', icon: 'unit-armored-car', lines: [
    { id: 'armored-car', technology: 'armoredCar', label: 'Armored Cars', shortLabel: 'Armored Cars', icon: 'unit-armored-car', description: 'Improves fast reconnaissance vehicles and their detection of concealed units.' },
    { id: 'anti-air', technology: 'antiAir', label: 'Anti-Air', shortLabel: 'Anti-Air', icon: 'unit-anti-air', description: 'Stationary guns protect formations against aircraft.' },
    { id: 'artillery', technology: 'artillery', label: 'Artillery', shortLabel: 'Artillery', icon: 'unit-artillery', description: 'Improves ranged bombardment and unlocks Missile Sites at Level 8.' },
  ] },
  { id: 'armored', label: 'Armored', icon: 'unit-medium-tank', lines: [
    { id: 'light-tank', technology: 'lightTank', label: 'Light Tanks', shortLabel: 'Light Tanks', icon: 'unit-light-tank', description: 'Develops fast tanks for mobile operations.' },
    { id: 'medium-tank', technology: 'mediumTank', label: 'Medium Tanks', shortLabel: 'Medium Tanks', icon: 'unit-medium-tank', description: 'Develops frontline tanks with balanced mobility and firepower.' },
    { id: 'heavy-tank', technology: 'heavyTank', label: 'Heavy Tanks', shortLabel: 'Heavy Tanks', icon: 'unit-medium-tank', description: 'Develops slow tanks with thick armor and stronger anti-armor fire.' },
  ] },
  { id: 'navy', label: 'Navy', icon: 'unit-battleship', lines: [
    { id: 'transport-service', technology: 'navy', label: 'Naval Logistics', shortLabel: 'Transports', icon: 'unit-transport', description: 'Improves the temporary transport fleet used by embarked land armies.' },
    { id: 'battleship', technology: 'battleship', label: 'Battleships', shortLabel: 'Battleships', icon: 'unit-battleship', description: 'Develops heavy surface ships with long-range guns.' },
    { id: 'cruiser', technology: 'cruiser', label: 'Cruisers', shortLabel: 'Cruisers', icon: 'unit-cruiser', description: 'Fleet air defense and surface bombardment from Phase II.' },
    { id: 'destroyer', technology: 'destroyer', label: 'Destroyers', shortLabel: 'Destroyers', icon: 'unit-destroyer', description: 'Develops fast escorts that detect and counter submarines.' },
    { id: 'submarines', technology: 'navy', label: 'Submarine Service', shortLabel: 'Submarines', icon: 'unit-submarine', description: 'Concealed torpedo boats. Destroyers reveal submarines of equal or lower camouflage level.' },
  ] },
  { id: 'airforce', label: 'Air Force', icon: 'unit-fighter', lines: [
    { id: 'light-fighter', technology: 'lightFighter', label: 'Light Fighters', shortLabel: 'Fighters', icon: 'unit-fighter', description: 'Fast aircraft for air superiority and interception.' },
    { id: 'medium-bomber', technology: 'mediumBomber', label: 'Medium Bombers', shortLabel: 'Medium Bombers', icon: 'unit-bomber', description: 'Tactical aircraft effective against infantry and light armor.' },
    { id: 'heavy-bomber', technology: 'heavyBomber', label: 'Heavy Bombers', shortLabel: 'Heavy Bombers', icon: 'unit-bomber', description: 'Long-range aircraft for heavy armor.' },
    { id: 'naval-bomber', technology: 'navalBomber', label: 'Naval Bombers', shortLabel: 'Naval Bombers', icon: 'unit-naval-bomber', description: 'Maritime strike aircraft for ships and detected submarines.' },
  ] },
];

/** Unit research sets trainable levels. Facility research unlocks faster buildings. */
function technologyLevelUnlockText(branch: TechnologyBranch, level: number): string {
  const shipyard = 'Warship production requires a Shipyard in a coastal city.';
  if (branch === 'battleship') return `Battleship Level ${level}. ${shipyard}`;
  if (branch === 'destroyer') return `Destroyer Level ${level} with reveal level ${level}. ${shipyard}`;
  if (branch === 'cruiser') return `Cruiser Level ${level}. Requires Phase II. ${shipyard}`;
  if (branch === 'antiAir') return `Anti-Air Level ${level}. Requires an Ordnance Workshop.`;
  if (branch === 'navy') return `Transport and Submarine Level ${level}, with submarine camouflage ${level}. ${shipyard}`;
  if (branch === 'airbase') return `Airbase Level ${level}. Requires Phase II.`;
  if (branch === 'lightFighter' || branch === 'mediumBomber' || branch === 'heavyBomber' || branch === 'navalBomber') {
    return `${TECHNOLOGY_LABELS[branch]} Level ${level}. Requires an Airbase and Phase ${branch === 'heavyBomber' ? 'III' : 'II'}.`;
  }
  if (level === 1) return 'Baseline — always available.';
  switch (branch) {
    case 'infantry':
      return level <= MILITIA_MAX_LEVEL
        ? `Infantry & Militia Level ${level} (militia camouflage ${level}). Requires a Barracks.`
        : `Infantry Level ${level}. Requires a Barracks.`;
    case 'barracks': case 'tankPlant': case 'ordnance': case 'shipyard':
      return `Unlocks Level ${level} ${TECHNOLOGY_LABELS[branch]} construction.`;
    case 'armoredCar':
      return `Armored Car Level ${level} with reveal level ${level}. Requires a Tank Plant.`;
    case 'artillery':
      return level === 8
        ? 'Artillery Level 8 and the Missile Site. Artillery requires an Ordnance Workshop.'
        : `Artillery Level ${level}. Requires an Ordnance Workshop.`;
    case 'lightTank': case 'mediumTank': case 'heavyTank':
      return `${TECHNOLOGY_LABELS[branch]} Level ${level}. Requires a Tank Plant.`;
  }
}

type TechnologyUnlock = { readonly kind: 'unit' | 'building'; readonly id: string; readonly level: number; readonly label: string };
const leveledUnitId = (family: string, level: number): string => level === 1 ? family : `${family}-l${level}`;
function technologyUnlocks(branch: TechnologyBranch, level: number): readonly TechnologyUnlock[] {
  const unit = (id: string, label: string): TechnologyUnlock => ({ kind: 'unit', id: leveledUnitId(id, level), level, label });
  const building = (id: string, label: string, buildingLevel = level): TechnologyUnlock => ({ kind: 'building', id, level: buildingLevel, label });
  switch (branch) {
    case 'infantry': return level <= MILITIA_MAX_LEVEL
      ? [unit('infantry', 'Infantry'), unit('militia', 'Militia')]
      : [unit('infantry', 'Infantry')];
    case 'barracks': case 'tankPlant': case 'ordnance': case 'shipyard': return [building(branch, TECHNOLOGY_LABELS[branch])];
    case 'armoredCar': return [unit('armored-car', 'Armored Car')];
    case 'artillery': return [unit('artillery', 'Artillery'), ...(level === 8 ? [building('missileSite', 'Missile Site', 1)] : [])];
    case 'lightTank': return [unit('light-tank', 'Light Tank')];
    case 'mediumTank': return [unit('medium-tank', 'Medium Tank')];
    case 'heavyTank': return [unit('heavy-tank', 'Heavy Tank')];
    case 'navy': return [unit('transport', 'Transport'), unit('submarine', 'Submarine')];
    case 'battleship': return [unit('battleship', 'Battleship')];
    case 'destroyer': return [unit('destroyer', 'Destroyer')];
    case 'airbase': return [building('airbase', 'Airbase')];
    case 'lightFighter': return [unit('light-fighter', 'Light Fighter')];
    case 'mediumBomber': return [unit('medium-bomber', 'Medium Bomber')];
    case 'heavyBomber': return [unit('heavy-bomber', 'Heavy Bomber')];
    case 'navalBomber': return [unit('naval-bomber', 'Naval Bomber')];
    case 'antiAir': return [unit('anti-air', 'Anti-Air')];
    case 'cruiser': return [unit('cruiser', 'Cruiser')];
  }
}

/** Real, always-available province fields (populated per selection). */

export function createTechnologyPanel(
  store: Pick<UiStore, 'get'>,
  actions: Pick<GameUiActions, 'navSelect' | 'researchTechnology'>,
  dossier: ReturnType<typeof createCatalogDossier>,
) {
  const technologyPanel = el('section', 'ifg-tech');
  technologyPanel.id = 'ifg-technology-panel';
  technologyPanel.hidden = true;
  technologyPanel.setAttribute('role', 'dialog');
  technologyPanel.setAttribute('aria-modal', 'false');
  technologyPanel.setAttribute('aria-label', 'Technology');
  const techHead = el('header', 'ifg-tech__head');
  techHead.append(el('span', 'ifg-tech__eyebrow', 'National development'), el('h2', undefined, 'Technology'));
  const techClose = el('button', 'ifg-tech__close');
  techClose.type = 'button';
  techClose.setAttribute('aria-label', 'Close technology');
  techClose.append(createIcon('close'));
  techClose.addEventListener('click', () => actions.navSelect('research'));
  techHead.append(techClose);
  const techTabs = el('div', 'ifg-tech__tabs');
  techTabs.setAttribute('role', 'tablist');
  const techBody = el('div', 'ifg-tech__body');
  technologyPanel.append(techHead, techTabs, techBody);
  bindWindowDrag(technologyPanel, techHead);
  let selectedTechTab: TechnologyCategory = 'infantry';
  let selectedTechnology: TechnologyBranch = 'infantry';
  let selectedLine = 'infantry';
  let selectedTechnologyLevel = 0;
  let techRenderKey = '';
  let renderedTab: TechnologyCategory | undefined;
  const renderTechnology = (state: StrategicUiState): void => {
    const activeKey = state.technology.slots.map((active) => active
      ? `${active.branch}:${active.targetLevel}:${Math.round(active.progress * 1000)}:${Math.round(active.etaSeconds)}` : '-').join('|');
    const quoteKey = Object.values(state.technology.levelQuotes).flat().map((quote) =>
      `${quote.etaSeconds}:${quote.affordable}:${quote.lockedReason ?? ''}:${Object.values(quote.cost).join(',')}`).join('|');
    const nextKey = `${selectedTechTab}|${selectedLine}:${selectedTechnologyLevel}|${Object.values(state.technology.levels).join(',')}|${activeKey}|${quoteKey}|${state.technology.pending}`;
    if (nextKey === techRenderKey) return;
    techRenderKey = nextKey;
    const current = TECHNOLOGY_CATEGORIES.find((category) => category.id === selectedTechTab)!;
    const allLines = TECHNOLOGY_CATEGORIES.flatMap((category) => [...category.lines]);
    const definitionFor = (branch: TechnologyBranch): TechnologyLineDefinition =>
      allLines.find((line) => line.technology === branch)!;
    if (selectedTechnologyLevel === 0) {
      selectedTechnologyLevel = Math.min(technologyLevelCap(selectedTechnology), state.technology.levels[selectedTechnology] + 1);
    }
    const backdrop = technologyBackdropUrl(selectedTechTab);
    techBody.style.setProperty('--ifg-tech-backdrop', backdrop ? `url("${backdrop}")` : 'none');
    const tabScroll = techTabs.scrollLeft;
    techTabs.replaceChildren(...TECHNOLOGY_CATEGORIES.map((category) => {
      const tab = el('button', 'ifg-tech__tab');
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(category.id === selectedTechTab));
      tab.classList.toggle('is-active', category.id === selectedTechTab);
      const liveLines = category.lines.filter((line) => line.technology);
      const categoryLevel = liveLines.length ? Math.min(...liveLines.map((line) => state.technology.levels[line.technology!])) : null;
      tab.append(createIcon(category.icon), el('span', undefined, category.label), el('b', undefined, categoryLevel === null ? 'Soon' : `L${categoryLevel}`));
      tab.onclick = () => {
        selectedTechTab = category.id;
        const first = category.lines.find((line) => line.technology);
        if (first?.technology) {
          selectedLine = first.id;
          selectedTechnology = first.technology;
          selectedTechnologyLevel = Math.min(technologyLevelCap(selectedTechnology), state.technology.levels[selectedTechnology] + 1);
        }
        techRenderKey = '';
        renderTechnology(store.get());
      };
      return tab;
    }));
    techTabs.scrollLeft = tabScroll;
    const workspace = el('div', 'ifg-tech__workspace');
    const tree = el('div', 'ifg-tech__tree');
    const showWorkspace = (): void => {
      const previousWorkspace = renderedTab === selectedTechTab ? techBody.firstElementChild : null;
      const previousTree = previousWorkspace?.querySelector('.ifg-tech__tree');
      const detailsScroll = previousWorkspace?.querySelector('.ifg-tech__details')?.scrollTop ?? 0;
      const workspaceScroll = previousWorkspace?.scrollTop ?? 0;
      const treeScroll = { top: previousTree?.scrollTop ?? 0, left: previousTree?.scrollLeft ?? 0 };
      techBody.replaceChildren(workspace);
      tree.scrollTo(treeScroll);
      workspace.scrollTop = workspaceScroll;
      const details = workspace.querySelector('.ifg-tech__details');
      if (details) details.scrollTop = detailsScroll;
      renderedTab = selectedTechTab;
    };
    const futureCategory = current.lines.every((line) => line.comingSoon);
    tree.classList.toggle('is-future-category', futureCategory);
    const timeline = el('div', 'ifg-tech__timeline');
    timeline.append(el('span', undefined, 'Available technology'));
    for (let level = 1; level <= TECHNOLOGY_MAX_LEVEL; level += 1) timeline.append(el('b', undefined, `Level ${level}`));
    tree.append(timeline);

    for (const line of current.lines) {
      const row = el('section', `ifg-tech__line${line.comingSoon ? ' is-coming-soon' : ''}`);
      const label = el('header', 'ifg-tech__line-label');
      label.append(createIcon(line.icon), el('strong', undefined, line.shortLabel));
      if (line.comingSoon) label.append(el('small', undefined, 'Future troop line'));
      row.append(label);
      const track = el('div', 'ifg-tech__track');
      const branch = line.technology;
      const currentLevel = branch ? state.technology.levels[branch] : 0;
      const maxLevel = line.maxLevel ?? (branch ? technologyLevelCap(branch) : TECHNOLOGY_MAX_LEVEL);
      for (let candidate = 1; candidate <= maxLevel; candidate += 1) {
        const cell = el('div', 'ifg-tech__cell');
        const node = el('button', 'ifg-tech__node');
        node.type = 'button';
        node.setAttribute('aria-label', `${line.label}, Level ${candidate}`);
        node.disabled = !branch;
        node.classList.toggle('is-complete', Boolean(branch && candidate <= currentLevel));
        node.classList.toggle('is-next', Boolean(branch && candidate === currentLevel + 1));
        node.classList.toggle('is-selected', line.id === selectedLine && candidate === selectedTechnologyLevel);
        node.classList.toggle('is-researching', state.technology.slots.some((slot) =>
          slot !== null && slot.branch === branch && slot.targetLevel === candidate));
        const nodeIcon = el('span', 'ifg-tech__node-visual');
        nodeIcon.append(createIcon(line.icon));
        if (candidate > 1 && branch) nodeIcon.append(createRankInsignia(candidate, 'ifg-tech__node-rank'));
        node.append(nodeIcon, el('small', undefined, `Lvl. ${candidate}`));
        bindTooltip(node, () => ({
          title: `${line.label} · Level ${candidate}`,
          description: branch
            ? technologyLevelUnlockText(branch, candidate)
            : `${line.description} This technology line is coming soon.`,
          status: branch
            ? candidate <= currentLevel ? 'Unlocked' : candidate === currentLevel + 1 ? 'Next' : 'Locked'
            : 'Coming soon',
        }));
        if (branch) node.onclick = () => {
          selectedLine = line.id;
          selectedTechnology = branch;
          selectedTechnologyLevel = candidate;
          techRenderKey = '';
          renderTechnology(store.get());
        };
        cell.append(node);
        track.append(cell);
      }
      row.append(track);
      if (line.comingSoon) row.append(el('div', 'ifg-tech__coming-soon', 'Coming soon'));
      tree.append(row);
    }
    if (futureCategory) tree.append(el('div', 'ifg-tech__future-veil', `${current.label} technology coming soon`));

    const rail = el('aside', 'ifg-tech__rail');
    const researchPanel = el('section', 'ifg-tech__rail-section ifg-tech__research');
    researchPanel.append(el('h3', undefined, 'Current research'));
    for (let slotIndex = 0; slotIndex < 2; slotIndex += 1) {
      const active = state.technology.slots[slotIndex] ?? null;
      const slot = el('article', `ifg-tech__slot${active ? ' is-active' : ''}`);
      if (active) {
        const activeDef = definitionFor(active.branch);
        slot.append(createIcon(activeDef.icon, 'ifg-tech__slot-icon'));
        const copy = el('span');
        copy.append(el('b', undefined, `${active.label ?? activeDef.label} · Level ${active.targetLevel}`),
          el('small', undefined, `${Math.round(active.progress * 100)}% · ${formatEta(active.etaSeconds)} remaining`));
        const bar = el('span', 'ifg-tech__bar');
        const fill = el('i'); fill.style.width = `${Math.round(active.progress * 100)}%`; bar.append(fill);
        copy.append(bar); slot.append(copy);
      } else {
        slot.append(createIcon('objectives', 'ifg-tech__slot-icon'),
          el('span', undefined, `<b>Free research slot #${slotIndex + 1}</b><small>Select an available technology</small>`));
      }
      researchPanel.append(slot);
    }

    if (futureCategory) {
      const futureDetails = el('section', 'ifg-tech__rail-section ifg-tech__details ifg-tech__future-details');
      futureDetails.append(el('h3', undefined, `${current.label} development`), createIcon(current.icon),
        el('strong', undefined, 'Coming soon'), el('p', undefined, 'This service branch is reserved for a future expansion. Its technology, units and costs are not yet active.'));
      rail.append(researchPanel, futureDetails);
      workspace.append(tree, rail);
      showWorkspace();
      return;
    }

    const selectedDef = current.lines.find((line) => line.id === selectedLine) ?? definitionFor(selectedTechnology);
    const selectedLevel = state.technology.levels[selectedTechnology];
    const quote = state.technology.levelQuotes[selectedTechnology][selectedTechnologyLevel - 1]
      ?? state.technology.quotes[selectedTechnology];
    const selectedActive = state.technology.slots.find((slot) =>
      slot !== null && slot.branch === selectedTechnology && slot.targetLevel === selectedTechnologyLevel);
    const isComplete = selectedTechnologyLevel <= selectedLevel;
    const isNext = selectedTechnologyLevel === selectedLevel + 1;
    const slotsFull = state.technology.slots.every(Boolean);
    const details = el('section', 'ifg-tech__rail-section ifg-tech__details');
    details.append(el('h3', undefined, 'Research details'));
    const detailHero = el('div', 'ifg-tech__detail-hero');
    const selectedVisual = el('span', 'ifg-tech__detail-visual');
    selectedVisual.append(createIcon(selectedDef.icon));
    if (selectedTechnologyLevel > 1) selectedVisual.append(createRankInsignia(selectedTechnologyLevel, 'ifg-tech__detail-rank'));
    detailHero.append(selectedVisual);
    const detailCopy = el('span');
    detailCopy.append(el('b', undefined, `${selectedDef.label} · Level ${selectedTechnologyLevel}`),
      el('small', undefined, selectedDef.description));
    detailHero.append(detailCopy); details.append(detailHero);
    const unlocks = el('div', 'ifg-tech__unlocks');
    unlocks.append(el('small', undefined, 'Unlocks'));
    const unlockGrid = el('div', 'ifg-tech__unlock-grid');
    for (const unlock of technologyUnlocks(selectedTechnology, selectedTechnologyLevel)) {
      const tile = el('button', 'ifg-tech__unlock'); tile.type = 'button';
      const visual = el('span', 'ifg-tech__unlock-visual');
      visual.append(unlock.kind === 'building' ? createIcon((BUILDING_ICON as Partial<Record<string, IconName>>)[unlock.id] ?? 'industry') : createUnitPortrait(unlock.id, unlock.label));
      if (unlock.level > 1) visual.append(createRankInsignia(unlock.level, 'ifg-tech__unlock-rank'));
      tile.append(visual, el('b', undefined, unlock.label), el('small', undefined, `Level ${unlock.level}`));
      tile.addEventListener('click', () => unlock.kind === 'unit' ? dossier.openUnit(unlock.id) : dossier.openBuilding(unlock.id, unlock.level));
      unlockGrid.append(tile);
    }
    unlocks.append(unlockGrid, el('p', undefined, technologyLevelUnlockText(selectedTechnology, selectedTechnologyLevel)));
    details.append(unlocks);
    const costRow = el('div', 'ifg-tech__costs');
    for (const resource of ['funds', 'food', 'metal', 'oil'] as const) {
      const amount = quote.cost[resource];
      if (!amount) continue;
      const item = el('span');
      item.append(createIcon(resource), el('b', undefined, amount.toLocaleString()));
      costRow.append(item);
    }
    const duration = el('span');
    duration.append(createIcon('objectives'), el('b', undefined, formatEta(quote.etaSeconds)));
    costRow.append(duration); details.append(costRow);
    const action = el('button', 'ifg-tech__start');
    action.type = 'button';
    let disabledReason = '';
    if (isComplete) disabledReason = 'Technology already unlocked';
    else if (!isNext) disabledReason = `Develop Level ${selectedLevel + 1} first`;
    else if (selectedActive) disabledReason = 'Research already in progress';
    else if (quote.lockedReason) disabledReason = quote.lockedReason;
    else if (slotsFull) disabledReason = 'Both research slots are occupied';
    else if (!quote.affordable) disabledReason = 'Insufficient resources';
    else if (state.technology.pending) disabledReason = 'Awaiting server confirmation';
    action.disabled = Boolean(disabledReason);
    action.textContent = disabledReason || `Research Level ${selectedTechnologyLevel}`;
    action.onclick = () => actions.researchTechnology(selectedTechnology);
    details.append(action);
    rail.append(researchPanel, details);
    workspace.append(tree, rail);
    showWorkspace();
  };

  return {
    element: technologyPanel,
    render(state: StrategicUiState) {
      const open = state.activeSidePanel === 'research';
      technologyPanel.hidden = !open;
      if (open) renderTechnology(state);
    },
  };
}
