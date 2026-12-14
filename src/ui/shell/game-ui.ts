/**
 * In-game strategic command UI.
 *
 * Builds the player HUD once, then updates cached nodes from a single
 * coalesced `render(state)` driven by `UiStore` subscription. No animation
 * loop, no `getBoundingClientRect` in rAF, no MutationObserver, no
 * Unicode/emoji icons. Map/renderer effects go through typed `GameUiActions`.
 *
 * On-map junction markers are a GPU instanced layer inside the renderer; this
 * module never projects or positions them.
 */

import '../game-ui.css';
import { renderSelectedArmyPanel } from '../army';
import { damagePerMinute, formatDamageRate } from '../combat-format';
import { createFlag } from '../flags';
import { createCommanderProgress } from '../commander-progress';
import { createIcon, type IconName } from '../icons';
import { createDiplomacyPanel } from '../diplomacy-panel';
import { createPlayerProfileWindow } from '../player-profile';
import { createTradePanel } from '../trade-panel';
import { buildNotification } from '../notifications';
import { bindTooltip } from '../tooltip';
import { createCatalogDossier } from '../catalog-dossier';
import type {
  MapMode, StrategicUiState, UiStore
} from '../ui-state';

// Backdrop art for the technology panel, one per branch (see technologyArtworkKey
import type { GameUiActions, GameUiHandle } from './actions';
import { el, formatEta, numberFormat } from './dom';
import { realSecondsForHours } from '../../game/session/simulation-speeds';
import { createProvincePanel } from './province-panel';
import { createSettingsOverlay } from './settings-overlay';
import { createTechnologyPanel } from './technology-panel';
import { createCommandDock } from './command-dock';
import { bindWindowDrag } from '../window-drag';

export type { GameUiActions, GameUiHandle } from './actions';

const MAP_MODES: ReadonlyArray<{ mode: MapMode; label: string; icon: IconName }> = [
  { mode: 'balanced', label: 'Strategic', icon: 'mode-strategic' },
  { mode: 'political', label: 'Political', icon: 'mode-political' },
  { mode: 'diplomacy', label: 'Diplomacy', icon: 'mode-diplomacy' },
  { mode: 'clear', label: 'Terrain', icon: 'mode-terrain' },
];

const powerNumberFormat = new Intl.NumberFormat();

export function mountGameUi(store: UiStore, actions: GameUiActions): GameUiHandle {
  const root = el('div', 'ifg');
  root.hidden = true;
  const dossier = createCatalogDossier((id) => actions.unitInfo?.(id), (id) => actions.buildingInfo?.(id), actions.simulationSpeed);

  const mapControls = el('nav', 'ifg-map-controls');
  mapControls.setAttribute('aria-label', 'Map controls');
  const zoomOut = el('button', 'ifg-map-controls__button', '-');
  zoomOut.type = 'button';
  zoomOut.title = 'Zoom out';
  zoomOut.setAttribute('aria-label', 'Zoom out');
  zoomOut.addEventListener('click', () => actions.zoomMap?.(Math.exp(0.22)));
  const zoomIn = el('button', 'ifg-map-controls__button', '+');
  zoomIn.type = 'button';
  zoomIn.title = 'Zoom in';
  zoomIn.setAttribute('aria-label', 'Zoom in');
  zoomIn.addEventListener('click', () => actions.zoomMap?.(Math.exp(-0.22)));
  mapControls.append(zoomIn, zoomOut);
  root.append(mapControls);

  // ---------------- top strategic bar ----------------
  const topbar = el('header', 'ifg-topbar');
  topbar.setAttribute('aria-label', 'Strategic command bar');

  const countryBlock = el('button', 'ifg-topbar__country');
  countryBlock.type = 'button';
  const flagHost = el('span', 'ifg-topbar__flag');
  const identity = el('span', 'ifg-topbar__identity');
  const username = el('strong', 'ifg-topbar__username');
  const countryName = el('small', 'ifg-topbar__country-name');
  identity.append(username, countryName);
  countryBlock.append(flagHost, identity);
  bindTooltip(countryBlock, () => {
    const player = store.get().playerCountry;
    return player ? { title: player.username ?? player.name, description: 'Open your player profile' } : null;
  }, { showOnClick: false });

  const powerPlate = el('span', 'ifg-topbar__power');
  powerPlate.tabIndex = 0;
  powerPlate.setAttribute('role', 'group');
  const powerDetails = el('span', 'ifg-topbar__power-details');
  const powerValue = el('b', 'ifg-topbar__power-value', '—');
  powerDetails.append(el('small', 'ifg-topbar__power-label', 'Power'), powerValue);
  powerPlate.append(createIcon('stat-attack'), powerDetails);
  bindTooltip(powerPlate, () => {
    const score = store.get().playerCountry?.power;
    if (!score) return null;
    return {
      title: 'National power',
      description: [
        `${powerNumberFormat.format(score.military)} military`,
        `${powerNumberFormat.format(score.territory)} territory`,
        `${powerNumberFormat.format(score.economy)} economy`,
      ].join(' · '),
    };
  });

  const resourceStrip = el('div', 'ifg-topbar__resources');
  resourceStrip.setAttribute('role', 'group');
  resourceStrip.setAttribute('aria-label', 'National resources');
  const resourceIcon: Partial<Record<string, IconName>> = {
    money: 'funds', manpower: 'manpower', food: 'food',
    stone: 'node-stone', metal: 'metal', oil: 'oil',
    warheads: 'structure-ordnance',
  };
  const RESOURCE_DESCRIPTION: Partial<Record<string, string>> = {
    money: 'Funds war spending; passive income from owned territory.',
    manpower: 'Fuels recruitment; passive income from population.',
    food: 'Feeds troops. Produced by farming provinces.',
    stone: 'Builds structures. Produced by stone-producing provinces.',
    metal: 'Supplies arms production. Produced by metal-producing provinces.',
    oil: 'Fuels vehicles. Produced by oil-producing provinces.',
    warheads: 'Strike ordnance; accrues from Ordnance Workshops/Missile Sites.',
  };

  const clockBlock = el('div', 'ifg-topbar__clock');
  const clockText = el('span', 'ifg-clock__text');
  const clockDay = el('b', 'ifg-clock__day', 'Day --');
  const clockZone = el('small', 'ifg-clock__zone', 'GMT+2');
  clockText.append(clockDay, clockZone);
  const clockFace = el('span', 'ifg-clock__face');
  clockFace.setAttribute('role', 'img');
  for (let index = 0; index < 12; index += 1) {
    const marker = el('i', 'ifg-clock__marker');
    marker.style.setProperty('--clock-marker', `${index * 30}deg`);
    clockFace.append(marker);
  }
  const hourHand = el('i', 'ifg-clock__hand ifg-clock__hand--hour');
  const minuteHand = el('i', 'ifg-clock__hand ifg-clock__hand--minute');
  const secondHand = el('i', 'ifg-clock__hand ifg-clock__hand--second');
  clockFace.append(hourHand, minuteHand, secondHand, el('i', 'ifg-clock__pin'));
  clockBlock.append(clockText, clockFace);

  const weatherChip = el('span', 'ifg-topbar__weather');
  weatherChip.title = 'Weather';
  weatherChip.append(createIcon('weather-clear'));

  const systemButton = el('button', 'ifg-topbar__system');
  systemButton.type = 'button';
  systemButton.title = 'System menu';
  systemButton.setAttribute('aria-label', 'Open system menu');
  systemButton.append(createIcon('system'));
  systemButton.addEventListener('click', () => actions.togglePause(!store.get().paused));

  const command = el('div', 'ifg-topbar__command');
  const commanderProgress = createCommanderProgress();
  command.append(countryBlock, powerPlate, commanderProgress.element);
  topbar.append(command, resourceStrip, weatherChip, clockBlock, systemButton);

  const dock = createCommandDock(actions.navSelect);

  let profileTrigger: HTMLElement | null = null;
  const openProfile = (countryId: number, trigger: HTMLElement): void => {
    actions.openPlayerProfile(countryId);
    if (store.get().playerProfile?.country.id === countryId) profileTrigger = trigger;
  };
  countryBlock.addEventListener('click', () => {
    const player = store.get().playerCountry;
    if (player) openProfile(player.id, countryBlock);
  });
  const closeProfile = (restoreFocus = true): void => {
    actions.closePlayerProfile();
    const trigger = profileTrigger;
    profileTrigger = null;
    if (!restoreFocus || !trigger) return;
    const selector = `[data-profile-country="${trigger.dataset.profileCountry}"][data-profile-link="${trigger.dataset.profileLink}"]`;
    const target = trigger.isConnected ? trigger : diplomacyPanel.element.querySelector<HTMLElement>(selector);
    (target ?? diplomacyPanel.element.querySelector<HTMLButtonElement>('.ifg-dip__close'))?.focus({ preventScroll: true });
  };
  const diplomacyPanel = createDiplomacyPanel({
    close: () => actions.navSelect('diplomacy'),
    selectCountry: actions.selectDiplomacyCountry,
    openPlayerProfile: openProfile,
    sendMessage: actions.sendDiplomaticMessage,
    submitTreaty: actions.submitTreaty,
    treatyQuote: actions.treatyQuote,
    treatyTerritory: actions.treatyTerritory,
    declareWar: actions.declareWar,
    resources: () => store.get().resources,
    respondTrade: actions.respondResourceTrade,
  });
  const playerProfile = createPlayerProfileWindow(() => closeProfile(), (action, profile) => {
    closeProfile(false);
    const id = profile.country.id;
    switch (action) {
      case 'diplomacy': actions.selectDiplomacyCountry(id); break;
      case 'message': case 'treaties': diplomacyPanel.followCableAction(id, action); break;
      case 'locate': {
        const point = profile.country.territory?.locate;
        if (point) actions.focusWorld?.(point.x, point.z);
        break;
      }
      case 'research': actions.navSelect('research'); break;
      case 'market': actions.navSelect('trade'); break;
    }
  });

  const tradePanel = createTradePanel({
    close: () => actions.navSelect('trade'),
    submit: actions.marketOrder,
  });

  // ---------------- technology tree + two authoritative research slots ----------------
  const technologyPanel = createTechnologyPanel(store, actions, dossier);

  // ---------------- map-mode cluster (top-right) ----------------
  const modeCluster = el('div', 'ifg-modes');
  modeCluster.setAttribute('role', 'group');
  modeCluster.setAttribute('aria-label', 'Map mode');
  const modeButtons = new Map<MapMode, HTMLButtonElement>();
  for (const { mode, label, icon } of MAP_MODES) {
    const button = el('button', 'ifg-modes__item');
    button.type = 'button';
    button.dataset.mode = mode;
    button.title = label;
    button.append(createIcon(icon), el('span', 'ifg-modes__label', label));
    button.addEventListener('click', () => actions.setMapMode(mode));
    modeButtons.set(mode, button);
    modeCluster.append(button);
  }
  // ---------------- notifications ----------------
  const notifyStack = el('div', 'ifg-notify');
  notifyStack.setAttribute('aria-live', 'polite');
  notifyStack.setAttribute('aria-label', 'Events');

  // ---------------- selected province card (compact, bottom-left) ----------------
  const provincePanel = createProvincePanel(store, actions, dossier);

  const armyCard = el('section', 'ifg-army-panel');
  armyCard.hidden = true;
  armyCard.setAttribute('aria-live', 'polite');
  bindWindowDrag(armyCard);

  const settings = createSettingsOverlay(actions);

  root.append(topbar, dock.element, diplomacyPanel.element, tradePanel.element, technologyPanel.element,
    modeCluster, notifyStack, provincePanel.selection, armyCard, playerProfile.element,
    provincePanel.picker, dossier.element, settings.element);
  document.body.append(root);

  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && store.get().phase === 'in-game') {
      if (store.get().playerProfile) {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeProfile();
        return;
      }
      if (dossier.isOpen()) { event.preventDefault(); dossier.close(); return; }
      if (!provincePanel.picker.hidden) {
        event.preventDefault();
        provincePanel.closePicker();
        return;
      }
      if (store.get().activeSidePanel) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const panel = store.get().activeSidePanel;
        if (panel) actions.navSelect(panel);
        return;
      }
      actions.togglePause(!store.get().paused);
    }
  };
  window.addEventListener('keydown', onKey);

  // ---------------- render (store-coalesced) ----------------
  // Cache keys so a patch that did not change a given slice does no DOM work
  // (the clock patches on every in-game minute; nothing below it should churn).
  let resourceSlots = '';
  let notifyKey = '';
  let armyKey = '';
  let flagKey = '';
  let displayedPower: number | null | undefined;
  let displayedCommander: StrategicUiState['commanderProfile'] | undefined;
  let weatherKey = '';

  const render = (state: StrategicUiState): void => {
    dossier.refreshSpeed();
    root.hidden = state.phase !== 'in-game';
    root.dataset.phase = state.phase;
    diplomacyPanel.render(state.activeSidePanel === 'diplomacy', state.diplomacy);
    playerProfile.render(state.playerProfile);
    tradePanel.render(state.activeSidePanel === 'trade', state);
    technologyPanel.render(state);
    dock.render(state.activeSidePanel);

    // `.brand { display:flex }` beats [hidden]; override inline, re-asserted so
    // it outlasts the menu launch transition.
    const brand = document.querySelector<HTMLElement>('.brand');
    if (brand) brand.style.display = state.phase === 'in-game' ? 'none' : '';

    // Country identity — real flag, colour standard only as fallback.
    const pc = state.playerCountry;
    const nextFlagKey = JSON.stringify([pc?.id, pc?.name, pc?.color, pc?.username]);
    if (nextFlagKey !== flagKey) {
      flagKey = nextFlagKey;
      flagHost.replaceChildren(createFlag(pc?.name ?? null, pc?.color ?? '#8a8f88', 'command'));
      const playerName = pc?.username ?? pc?.name ?? 'Unassigned Command';
      username.textContent = playerName;
      countryName.hidden = !pc?.username;
      countryName.textContent = pc?.username ? pc.name : '';
      countryBlock.disabled = !pc;
      countryBlock.setAttribute('aria-label', pc ? `Open player profile for ${playerName}` : playerName);
    }
    const power = pc?.power?.total ?? null;
    if (power !== displayedPower) {
      displayedPower = power;
      const formatted = power === null ? '—' : powerNumberFormat.format(power);
      powerValue.textContent = formatted;
      powerPlate.setAttribute('aria-label', power === null ? 'Power unavailable' : `Power ${formatted}`);
    }
    if (displayedCommander !== state.commanderProfile) {
      displayedCommander = state.commanderProfile;
      commanderProgress.render(displayedCommander);
    }

    // Resources — icon + value chips.
    const slots = state.resources.map((r) => r.id).join(',');
    if (slots !== resourceSlots) {
      resourceStrip.replaceChildren(...state.resources.map((line) => {
        // The Warheads chip doubles as the strike trigger — activating it arms
        // map-click targeting, the same order the N key gives. Kept as a <span>
        // (not <button>) so it inherits the chip styling unchanged.
        const chip = el('span', 'ifg-res');
        chip.dataset.res = line.id;
        if (line.id === 'warheads' && actions.armStrike) {
          const arm = actions.armStrike;
          chip.classList.add('is-actionable');
          chip.setAttribute('role', 'button');
          chip.tabIndex = 0;
          chip.style.cursor = 'pointer';
          chip.title = 'Launch strategic strike (or press N)';
          chip.addEventListener('click', () => arm());
          chip.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); arm(); }
          });
        }
        const ic = resourceIcon[line.id];
        if (ic) chip.append(createIcon(ic, 'ifg-res__icon'));
        const stack = el('span', 'ifg-res__stack');
        stack.append(el('b', 'ifg-res__value', ''), el('i', 'ifg-res__rate', ''));
        chip.append(stack);
        bindTooltip(chip, () => {
          const current = store.get().resources.find((resource) => resource.id === line.id);
          if (!current || current.value === null) return null;
          const percent = Math.round((current.coverage ?? 1) * 100);
          const pressure = Number((current.shortageSeverity ?? 0).toFixed(1));
          return {
            title: current.label,
            description: RESOURCE_DESCRIPTION[current.id],
            children: [
              ...(current.stockpileCap === undefined ? [] : [{
                label: 'Storage', value: `${numberFormat.format(current.value)} / ${numberFormat.format(current.stockpileCap)}`,
              }]),
              { label: 'Production', value: `${current.production ?? 0} /h` },
              ...(current.upkeep === undefined ? [] : [{ label: 'Upkeep demand', value: `${current.upkeep} /h`, content: {
                title: `${current.label} demand`,
                description: 'Completed units consume upkeep continuously. Reserves cover deficits before shortage pressure rises.',
              } }]),
              { label: 'Net', value: `${(current.delta ?? 0) >= 0 ? '+' : ''}${current.delta ?? 0} /h` },
              ...(current.upkeep === undefined ? [] : [
                { label: 'Coverage', value: `${percent}%` },
                { label: 'Reserve horizon', value: current.reserveHours == null ? 'Stable' : formatEta(current.reserveHours * 3_600) },
                { label: 'Pressure', value: `${pressure}%`, content: {
                  title: `${current.label} shortage pressure`,
                  description: 'Unpaid upkeep reduces the reserve each army can support. Existing reserves decline gradually; low reserves reduce combat, movement and vision.',
                  children: [
                    { label: 'Trend', value: percent < 100 ? 'Rising' : pressure > 0 ? 'Recovering' : 'Stable' },
                    { label: 'Full reserve exhaustion at zero payment', value: formatEta(realSecondsForHours(24, actions.simulationSpeed?.('resources') ?? 1)) },
                    { label: 'Pressure recovery at full payment', value: formatEta(realSecondsForHours(12, actions.simulationSpeed?.('resources') ?? 1)) },
                  ],
                } },
              ]),
            ],
          };
        });
        return chip;
      }));
      resourceSlots = slots;
    }
    for (const line of state.resources) {
      const chip = resourceStrip.querySelector<HTMLElement>(`[data-res="${line.id}"]`);
      if (!chip) continue;
      const pending = line.value === null;
      chip.classList.toggle('is-pending', pending);
      chip.classList.toggle('is-demo', Boolean(line.demo));
      chip.querySelector('.ifg-res__value')!.textContent =
        pending ? '--' : numberFormat.format(line.value as number);
      // Income rate per real hour. `null`/undefined = no rate model for this
      // resource yet (blank); a number (incl. 0) is authoritative.
      const rateEl = chip.querySelector<HTMLElement>('.ifg-res__rate')!;
      const rate = line.delta;
      if (pending || rate === null || rate === undefined) {
        rateEl.textContent = '';
        rateEl.classList.remove('is-positive', 'is-negative');
      } else {
        const rounded = Number(rate.toFixed(1));
        rateEl.textContent = `${rounded >= 0 ? '+' : ''}${rounded} /h`;
        rateEl.classList.toggle('is-positive', rounded > 0);
        rateEl.classList.toggle('is-negative', rounded < 0);
      }
      const description = RESOURCE_DESCRIPTION[line.id];
      chip.dataset.summary = pending
        ? `${line.label} — economy not implemented yet`
        : `${line.label}${line.demo ? ' (demo)' : ''}${
          rate === null || rate === undefined ? '' : ` · ${Number(rate.toFixed(1))} per real hour`}${
          description ? ` — ${description}` : ''}`;
    }

    // Clock + weather.
    const clock = state.clock;
    clockDay.textContent = clock ? `Day ${clock.day}` : 'Day --';
    if (clock) {
      const hourAngle = ((clock.hour % 12) + clock.minute / 60 + clock.second / 3_600) * 30;
      const minuteAngle = (clock.minute + clock.second / 60) * 6;
      const secondAngle = clock.second * 6;
      hourHand.style.transform = `translateX(-50%) rotate(${hourAngle}deg)`;
      minuteHand.style.transform = `translateX(-50%) rotate(${minuteAngle}deg)`;
      secondHand.style.transform = `translateX(-50%) rotate(${secondAngle}deg)`;
      const wholeSecond = Math.floor(clock.second);
      const accessibleTime = `${String(clock.hour).padStart(2, '0')}:${String(clock.minute).padStart(2, '0')}:${String(wholeSecond).padStart(2, '0')}`;
      const offsetHours = Math.abs(clock.utcOffsetMinutes / 60);
      const zone = `GMT${clock.utcOffsetMinutes >= 0 ? '+' : '-'}${offsetHours}`;
      clockFace.setAttribute('aria-label', `Day ${clock.day}, ${accessibleTime}, ${zone}`);
      clockZone.textContent = zone;
    } else {
      clockFace.setAttribute('aria-label', 'Game clock unavailable');
    }
    const nextWeatherKey = `${state.weather.raining}|${state.weather.label}`;
    if (nextWeatherKey !== weatherKey) {
      weatherKey = nextWeatherKey;
      weatherChip.replaceChildren(createIcon(state.weather.raining ? 'weather-rain' : 'weather-clear'));
      weatherChip.title = `Weather — ${state.weather.label}`;
      weatherChip.classList.toggle('is-rain', state.weather.raining);
    }

    // Map modes.
    for (const [mode, button] of modeButtons) {
      const active = mode === state.mapMode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }

    provincePanel.render(state);
    const province = state.selectedProvince;
    const army = state.selectedArmy;
    const armyId = army && 'id' in army ? army.id : undefined;
    const group = army && 'armyIds' in army ? army : undefined;

    // Army card — shown whenever a stack is selected (province takes priority).
    const showArmy = Boolean(army) && !province;
    armyCard.hidden = !showArmy;
    // Narrow re-render key: only the fields the panel actually paints. The clock
    // patches the store every in-game minute; a full JSON.stringify(army) here
    // rebuilt the whole panel (portraits included) on every one of those.
    const nextArmyKey = showArmy && army ? [
      armyId, group && JSON.stringify(group.armyIds), army.name, army.identified, army.combat, army.targetingMode ?? '', army.activity,
      army.stance, army.canUpgrade, army.airMode, army.airHome, army.airRange, army.airRepeat,
      group?.mixedStance, group?.canSetStance, group?.shipCount, group?.troopCount,
      group && JSON.stringify([group.attack, group.defense]),
      army.country, army.countryColor, army.ownerUsername, army.diplomacyCountryId, army.following,
      army.activityKind ?? '', Math.floor((army.activityProgress ?? 0) * 20),
      Math.round(army.activityDurationSeconds ?? 0),
      army.canDelay, army.delayActive, army.delayDisabledReason,
      Math.round((army.delayedArrivalEpochMs ?? 0) / 10_000),
      army.speed, army.combatSpeed, army.resourceSpeed, Math.round(army.supply?.current ?? 0), army.supply?.connected,
      Math.round((army.health ?? 0) * 100), Math.round((army.strength ?? 0) * 100),
      Math.round(army.hp ?? 0), Math.round(army.maxHp ?? 0),
      army.unitCount, army.transportLevel, army.transportShipCount, army.transportHealth, army.canMove, army.moveDisabledReason ?? '', army.canAttack, army.canRetreat,
      army.canSplit, army.canStop, JSON.stringify(army.upgradeQuote), army.upgrading,
      army.legalRetreatExits?.length ?? 0,
      army.artillery?.targetArmyId ?? '',
      army.artillery?.outgoingDamagePerGameHour === undefined ? ''
        : formatDamageRate(damagePerMinute(army.artillery.outgoingDamagePerGameHour, army.combatSpeed ?? 1)),
      Math.round(army.artillery?.targetHealth?.hp ?? -1), Math.round(army.artillery?.targetHealth?.maxHp ?? -1),
      (army.groups ?? []).map((g) => `${g.typeId}:${g.visualTypeId ?? ''}:${g.cargo ? 1 : 0}:${g.count}:${Math.round(g.health * 100)}`).join(','),
      (army.battleFronts ?? []).map((front) =>
        `${front.id}:${Math.round(front.friendlyHp)}:${Math.round(front.enemyHp)}:${Math.round(front.estimatedRealSeconds ?? 0)}`).join(','),
    ].join('|') : '';
    if (nextArmyKey !== armyKey && !(armyId && armyCard.querySelector('.ifg-army-panel__name-input') && armyCard.dataset.armyId === armyId)) {
      armyKey = nextArmyKey;
      if (showArmy && army) {
        renderSelectedArmyPanel(armyCard, army, (command) => actions.armyCommand(command),
          (typeId) => dossier.openUnit(typeId), armyId ? (name) => actions.renameArmy(armyId, name) : undefined,
          actions.selectDiplomacyCountry);
      }
    }

    // Notifications.
    const nextNotifyKey = state.notifications.map((n) => n.id).join(',');
    if (nextNotifyKey !== notifyKey) {
      notifyStack.replaceChildren(...state.notifications.map(
        (n) => buildNotification(n, actions.dismissNotification, actions.focusWorld)));
      notifyKey = nextNotifyKey;
    }

    settings.render(state);
  };

  render(store.get());
  const unsubscribe = store.subscribe(render);

  return {
    destroy() {
      unsubscribe();
      window.removeEventListener('keydown', onKey);
      dossier.close();
      tradePanel.destroy();
      diplomacyPanel.destroy();
      root.remove();
    },
  };
}
