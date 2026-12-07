import type { ResourceLine, TechnologyBranch, UiStore } from '../ui/ui-state';
import type { WorldRenderer } from '../renderer';
import { RemoteGameSession } from '../client/remote-session';
import { realSecondsForHours } from '../game/session/simulation-speeds';
import { initialTechnologyLevels, legacyResearchCovers, researchProjectLabel, technologyLevelCap, TECHNOLOGY_BRANCHES, TECHNOLOGY_HOURS_BY_LEVEL, TECHNOLOGY_LABELS, technologyCost } from '../game/technology';
import { required } from './dom';
import { createProvinceOwnerPatchCollector } from './province-owner-patches';
import { createDiplomacyPresentation } from './diplomacy-presentation';
import type { Selection } from './selection';
import type { ArmyPresentation } from './army-presentation';
import { showGameConfirmation } from './game-confirmation';
import type { CampaignLaunch } from './launch-attempt';
import type { Notify } from './notifications';
import type { bindCampaignInspector } from './campaign-inspector';
import { ARMY_INTERPOLATION_DELAY_MS } from '../rendering/army-motion';
import { TECHNOLOGY_REQUIRED_PHASE } from '../game/technology-branches';

export function bindSessionPresentation(
  renderer: WorldRenderer, session: RemoteGameSession, uiStore: UiStore,
  selection: Selection, presentation: ArmyPresentation, pushNotification: Notify,
  syncDiplomacyView: ReturnType<typeof createDiplomacyPresentation>['syncDiplomacyView'],
  inspector: ReturnType<typeof bindCampaignInspector>, attempt: CampaignLaunch,
  pickTreatyTerritory: (x: number, y: number) => boolean,
): void {
  const attemptListener = { signal: attempt.signal };
  const timeLink = required<HTMLButtonElement>('debug-time-link');
  const dateTime = required<HTMLInputElement>('debug-datetime');
  // Player identity -> renderer flag/tint + HUD.
  const player = session.ownCountry;
  const playerIdentity = () => ({
    id: session.playerCountryId,
    name: session.ownCountry.name,
    color: session.ownCountry.color,
    username: session.state.countries[session.playerCountryId]?.username,
    power: session.ownCountry.power,
  });
  // The world package contains scenario-start ownership. A continued session
  // must apply its authoritative snapshot before the first rendered frame;
  // capture events only cover changes that happen after this connection.
  const provincePatches = createProvinceOwnerPatchCollector();
  const showProvinceOwners = (owners: RemoteGameSession['state']['provinceOwners']): void => {
    const changes = provincePatches(owners);
    if (changes.length) renderer.setProvinceOwners(changes);
  };
  let observedOwners = session.state.provinceOwners;
  showProvinceOwners(observedOwners);
  renderer.setPlayerCountryByName(player.name);
  renderer.setDiplomaticRelations(session.state.relations, session.state.diplomacy?.treaties);
  const { x, z, distance } = session.state.startCamera;
  // Deterministic near-top-down view centred on the player's homeland; no prior
  // orbit orientation carries over. The player can orbit away afterwards.
  renderer.focusPlayerStart(x, z, distance);

  // The selection handler places armed orders and picks armies before province selection.
  renderer.onMapClick = (x, y, shift) => pickTreatyTerritory(x, y) || selection.mapClick(x, y, shift);
  session.addEventListener('war-confirmation', (event) => {
    const detail = (event as CustomEvent<{
      countryIds: number[]; reason?: string; respond: (confirmed: boolean) => void; signal?: AbortSignal;
    }>).detail;
    const names = detail.countryIds.map((id) => session.state.countries[id]?.name ?? `Country ${id}`);
    const crossing = detail.reason?.includes('flight crosses ceasefire');
    void showGameConfirmation(
      crossing ? 'Cross ceasefire territory?' : 'Declare war?',
      crossing ? `Flight through ${names.join(', ')} will break the ceasefire and resume hostilities.`
        : `This order requires war with ${names.join(', ')}. Declaration and order will be committed together.`,
      detail.signal ? AbortSignal.any([attempt.signal, detail.signal]) : attempt.signal,
    ).then(detail.respond);
  }, attemptListener);
  let presentationGeneration = session.baselineGeneration;
  const pendingOwnerFrames = new Set<number>();
  const clearOwnerFrames = (): void => {
    for (const timer of pendingOwnerFrames) window.clearTimeout(timer);
    pendingOwnerFrames.clear();
  };
  const syncDiplomaticRelations = (immediate = false): void => {
    selection.pruneArmies();
    if (document.hidden) return;
    renderer.setDiplomaticRelations(session.state.relations, session.state.diplomacy?.treaties);
    const owners = session.state.provinceOwners;
    const newBaseline = presentationGeneration !== session.baselineGeneration;
    if (newBaseline || immediate) {
      presentation.resetBaseline();
      presentationGeneration = session.baselineGeneration;
      clearOwnerFrames();
      observedOwners = owners;
      showProvinceOwners(owners);
    } else if (owners !== observedOwners) {
      observedOwners = owners;
      // Ownership and troop motion use the same presentation delay.
      const timer = window.setTimeout(() => {
        pendingOwnerFrames.delete(timer);
        if (document.hidden) return;
        presentation.syncArmyMarkers();
        showProvinceOwners(owners);
      }, ARMY_INTERPOLATION_DELAY_MS);
      pendingOwnerFrames.add(timer);
    }
    presentation.syncArmyMarkers();
  };
  session.addEventListener('change', () => syncDiplomaticRelations(), attemptListener);
  const onDiplomacySessionChange = (): void => {
    if (!document.hidden) syncDiplomacyView(session);
  };
  session.addEventListener('change', onDiplomacySessionChange, attemptListener);
  syncDiplomacyView(session);

  const syncMarket = (): void => {
    if (document.hidden) return;
    const projection = session.state;
    uiStore.patch({ market: {
      viewerCountryId: projection.viewerCountryId,
      orders: projection.marketOrders ?? {},
      summary: projection.marketSummary ?? { prices: {}, history: [] },
    } });
  };
  session.addEventListener('change', syncMarket, attemptListener);
  syncMarket();

  uiStore.patch({
    playerCountry: playerIdentity(),
    resources: playerResourceLines(session),
    countryPhase: session.ownCountry.phase,
    technology: technologyView(session),
  });

  // Initial marker upload (before the first sim tick) so armies show at once.
  presentation.syncArmyMarkers();

  // Persistent visual world time is interpolated locally at real 1x. It only
  // drives sunlight and the analogue HUD; gameplay uses simulation elapsed time.
  renderer.setTimeMultiplier(0);
  const updateCivilClock = (): void => {
    if (document.hidden) return;
    const clock = session.readClock();
    uiStore.patch({ clock });
    renderer.setTimeOfDay(clock.hour + clock.minute / 60 + clock.second / 3_600);
    timeLink.setAttribute('aria-pressed', String(clock.timezoneLinked));
    timeLink.textContent = clock.timezoneLinked
      ? `Timezone linked: ${clock.timeZone ?? 'browser'}` : 'Use browser timezone';
    if (document.activeElement !== dateTime) {
      dateTime.value = new Date(session.readEpochMs() + clock.utcOffsetMinutes * 60_000).toISOString().slice(0, 19);
    }
  };
  updateCivilClock();
  const civilClockTimer = window.setInterval(updateCivilClock, 250);

  // Replica/HUD refresh, decoupled from the authoritative simulation.
  let knownTechnologyLevels = { ...technologyView(session).levels };
  const hudTimer = window.setInterval(() => {
    if (document.hidden) return; // no hidden-tab marker rebuilds or HUD patches
    // Fog visibility is O(foreignArmies × visionSources); compute it once per
    // HUD tick and share it between the marker upload and the selection card.
    const nextTechnology = technologyView(session);
    for (const branch of TECHNOLOGY_BRANCHES as readonly TechnologyBranch[]) {
      if (nextTechnology.levels[branch] > knownTechnologyLevels[branch]) {
        pushNotification('completed', 'Technology developed', `${TECHNOLOGY_LABELS[branch]} Level ${nextTechnology.levels[branch]} is now available.`);
      }
    }
    knownTechnologyLevels = { ...nextTechnology.levels };
    uiStore.patch({
      playerCountry: playerIdentity(),
      resources: playerResourceLines(session),
      countryPhase: session.ownCountry.phase,
      technology: nextTechnology,
    });
    presentation.syncArmyMarkers();
    presentation.syncCombatMarkers();
    presentation.spawnOngoingBattleFx();
    selection.refreshArmy();
    selection.refreshProvince(); // keep production / construction % live
    presentation.drainSessionEvents();
    inspector.syncWeatherUi(session, renderer);
    inspector.syncServerDiagnostics(session);
  }, 400);
  // Catch up immediately on return, rather than waiting for the next 250/400ms
  // timer or the next network delta. The replica never stops updating.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearOwnerFrames();
      return;
    }
    syncDiplomaticRelations(true);
    syncDiplomacyView(session);
    syncMarket();
    updateCivilClock();
    presentation.syncCombatMarkers();
    selection.refreshArmy();
    selection.refreshProvince();
  }, attemptListener);
  window.addEventListener('keydown', selection.onKey, attemptListener);

  attempt.onDispose(() => {
    clearOwnerFrames();
    window.clearInterval(hudTimer);
    window.clearInterval(civilClockTimer);
  });
}

const technologyView = (session: RemoteGameSession) => {
  const technology = session.ownCountry.technologies;
  const levels = {
    ...initialTechnologyLevels(),
    ...technology,
    battleship: technology?.battleship ?? technology?.navy ?? 1,
    destroyer: technology?.destroyer ?? technology?.navy ?? 1,
  };
  const stockpile = session.ownCountry.stockpile;
  const slots = session.ownCountry.researchSlots ?? [null, null];
  const speed = session.speedFor('research');
  const quoteFor = (branch: TechnologyBranch, targetLevel: number) => {
    const cost = technologyCost(branch, targetLevel);
    const affordable = Object.entries(cost).every(([resource, amount]) =>
      stockpile[resource as keyof typeof stockpile] >= (amount ?? 0));
    const covering = slots.find((project) => project && project.targetLevel >= targetLevel && legacyResearchCovers(project, branch));
    const phase = TECHNOLOGY_REQUIRED_PHASE[branch] ?? 1;
    return {
      level: targetLevel, etaSeconds: realSecondsForHours(TECHNOLOGY_HOURS_BY_LEVEL[targetLevel], speed),
      cost: cost as Partial<Record<'funds' | 'food' | 'metal' | 'oil', number>>, affordable,
      lockedReason: (session.ownCountry.phase ?? 1) < phase ? `Requires Phase ${phase}`
        : covering ? `Covered by current ${researchProjectLabel(covering)} research` : undefined,
    };
  };
  const levelQuotes = Object.fromEntries(TECHNOLOGY_BRANCHES.map((branch) => [branch,
    Array.from({ length: technologyLevelCap(branch) }, (_, index) => quoteFor(branch, index + 1)),
  ])) as unknown as import('../ui/ui-state').TechnologyView['levelQuotes'];
  const quotes = Object.fromEntries(TECHNOLOGY_BRANCHES.map((branch) => {
    const targetLevel = Math.min(technologyLevelCap(branch), levels[branch] + 1);
    const { level: _level, ...quote } = levelQuotes[branch][targetLevel - 1];
    return [branch, quote];
  })) as import('../ui/ui-state').TechnologyView['quotes'];
  return {
    levels,
    pending: session.pendingResearch(),
    quotes, levelQuotes,
    slots: slots.map((research) => research ? {
      branch: research.branch,
      label: research.legacyFacilityUnlock || research.legacyGroundUnlock ? researchProjectLabel(research) : undefined,
      targetLevel: research.targetLevel,
      progress: Math.min(1, research.progressHours / research.totalHours),
      etaSeconds: realSecondsForHours(Math.max(0, research.totalHours - research.progressHours), speed),
    } : null),
  };
};
/**
 * Map the player country's authoritative stockpile onto the HUD's physical
 * stockpile row: Funds · Manpower · Food · Stone · Metal · Oil. Industry
 * Capacity is a throughput stat, not a stockpile — it belongs in the economy
 * panel, not this row.
 */
function playerResourceLines(session: RemoteGameSession): ResourceLine[] {
  const country = session.ownCountry;
  const s = country.stockpile;
  const inc = country.income;
  const speed = session.speedFor('resources');
  // Net rates account for military upkeep.
  const line = (
    id: ResourceLine['id'], label: string, value: number, key?: keyof typeof s,
  ): ResourceLine => ({
    id, label, value: Math.round(value),
    stockpileCap: key ? country.stockpileCap?.[key] : undefined,
    marketReserved: key ? country.marketReserved?.[key] : undefined,
    delta: key ? Number(((inc[key] - (country.upkeep?.[key] ?? 0)) * speed).toFixed(1)) : undefined,
    production: key ? Number((inc[key] * speed).toFixed(1)) : undefined,
    upkeep: key ? Number(((country.upkeep?.[key] ?? 0) * speed).toFixed(1)) : undefined,
    coverage: key && key !== 'manpower' && key !== 'stone' ? country.coverage?.[key] : 1,
    reserveHours: key && key !== 'manpower' && key !== 'stone' && country.reserveHours?.[key] != null
      ? country.reserveHours[key] / speed : null,
    shortageSeverity: key && key !== 'manpower' && key !== 'stone' ? country.shortages?.[key]?.severity : 0,
  });
  const lines = [
    line('money', 'Funds', s.funds, 'funds'),
    line('manpower', 'Manpower', s.manpower, 'manpower'),
    line('food', 'Food', s.food, 'food'),
    line('stone', 'Stone', s.stone, 'stone'),
    line('metal', 'Metal', s.metal, 'metal'),
    line('oil', 'Oil', s.oil, 'oil'),
  ];
  // Only surfaced once a warhead is ready — a rare mechanic, not permanent
  // clutter. The chip is the discovery hook for the N-to-strike order.
  const warheads = Math.floor(country.warheads ?? 0);
  if (warheads >= 1) lines.push(line('warheads', 'Warheads', warheads));
  return lines;
}
