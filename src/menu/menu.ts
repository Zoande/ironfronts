import './menu.css';
import type { AudioManager, UiAudioCue } from '../audio/audio-manager';
import {
  isQualityLevel, loadQuality, QUALITY_PRESETS, saveQuality, type QualityLevel,
} from '../graphics/quality';
import type { CommanderProfile, GameLobby } from '@ironfronts/protocol';
import { assignedCountry as resolveAssignedCountry, selectableCountries } from './lobby-state';
import { resolveFlagUrl } from '../ui/flags';
import { mountCommander } from './commander';
import { mountCampaignMap, type CampaignMapController } from './campaign-map';
import { safeLocalStorage } from '../app/dom';
import { bindWindowDrag } from '../ui/window-drag';
import { CAMPAIGN_CHOICES, type CampaignAvailability } from './campaign-availability';

export interface MenuHandlers {
  /**
   * Called once the player commits to entering the world, with the typed
   * scenario + country selection. Nothing downstream re-reads the DOM.
   */
  availability: CampaignAvailability;
  onRetryLobbies: () => void;
  accountId: string;
  username: string;
  /** Persisted commander progression from the auth server's session response. */
  profile?: CommanderProfile;
  onLaunch: (gameId: string, countryId: number) => void | Promise<void>;
  onLogout: () => void;
  audio?: AudioManager;
  /**
   * Fired when the player changes the graphics-quality preset in Settings.
   * In the lobby this only persists the choice; once a WorldRenderer exists
   * (after launch) main.ts forwards it to renderer.setQuality.
   */
  onGraphicsQuality?: (level: QualityLevel) => void;
}

/**
 * Hard ceiling on how long a dossier open/close may hold `busy`. The visual
 * transition is a pure CSS `transition` on the compositor (see menu.css), so it
 * keeps running even if the main thread or rAF is momentarily starved; this
 * timeout only bounds the JS-side `busy` flag if `transitionend` never fires.
 */
const TRANSITION_TIMEOUT_MS = 600;

export function mountMenu(handlers: MenuHandlers): { show(): void; updateLobbies(availability: CampaignAvailability): void } {
  const root = requiredId<HTMLElement>('menu-root');
  const registry = root.querySelector<HTMLElement>('.ifm__registry');
  const registryHeader = registry?.querySelector<HTMLElement>('.ifm__registry-head');
  if (registry && registryHeader) bindWindowDrag(registry, registryHeader);
  const brand = document.querySelector<HTMLElement>('.brand');
  const masterVolume = document.getElementById('ifm-master-volume') as HTMLInputElement | null;
  const musicVolume = document.getElementById('ifm-music-volume') as HTMLInputElement | null;
  const newCampaign = requiredId<HTMLButtonElement>('ifm-new-campaign');
  const continueButton = requiredId<HTMLButtonElement>('ifm-continue');
  const otherButton = requiredId<HTMLButtonElement>('ifm-continue-other');
  let lobbies = handlers.availability.lobbies;
  let currentLobby: GameLobby | undefined = lobbies[0];
  const lastGameKey = `ironfronts:last-entered-game:${handlers.accountId}`;
  let lastGameId: string | null = null;
  try { lastGameId = safeLocalStorage()?.getItem(lastGameKey) ?? null; } catch { /* Storage can be unavailable. */ }
  let assignedLobby: GameLobby | null = null;
  let assignedCountry: GameLobby['countries'][number] | null = null;
  let otherLobby: GameLobby | undefined;
  let otherCountry: GameLobby['countries'][number] | null = null;
  mountCommander({
    username: handlers.username,
    profile: handlers.profile,
    onLogout: handlers.onLogout,
  });
  continueButton.addEventListener('click', () => {
    if (assignedLobby && assignedCountry) { currentLobby = assignedLobby; void deploy(assignedCountry.id); }
  });
  otherButton.addEventListener('click', () => {
    if (otherLobby && otherCountry) { currentLobby = otherLobby; void deploy(otherCountry.id); }
  });
  root.querySelectorAll<HTMLButtonElement>('[data-retry-lobbies]').forEach((button) => {
    button.addEventListener('click', handlers.onRetryLobbies);
  });

  function updateLobbies(availability: CampaignAvailability): void {
    lobbies = availability.lobbies;
    currentLobby = lobbies.find((lobby) => lobby.gameId === currentLobby?.gameId) ?? lobbies[0];
    const assignedLobbies = lobbies.filter((lobby) => resolveAssignedCountry(lobby));
    assignedLobby = assignedLobbies.find((lobby) => lobby.gameId === lastGameId) ?? assignedLobbies[0] ?? null;
    assignedCountry = assignedLobby ? resolveAssignedCountry(assignedLobby) : null;
    otherLobby = assignedLobbies.find((lobby) => lobby !== assignedLobby);
    otherCountry = otherLobby ? resolveAssignedCountry(otherLobby) : null;
    // Keep theater selection reachable while a campaign is loading or needs a retry.
    newCampaign.disabled = availability.loading.length === 0 && availability.unavailable.length === 0
      && lobbies.length > 0 && assignedLobbies.length === lobbies.length;
    newCampaign.classList.toggle('is-disabled', newCampaign.disabled);
    newCampaign.title = newCampaign.disabled ? 'All available campaigns have been joined' : '';
    continueButton.disabled = assignedCountry === null;
    continueButton.title = assignedCountry ? `Continue ${assignedLobby?.name} as ${assignedCountry.name}` : 'No country assignment available';
    continueButton.setAttribute('aria-label', continueButton.title);
    continueButton.classList.toggle('is-disabled', assignedCountry === null);
    requiredId<HTMLElement>('ifm-continue-detail').textContent = assignedCountry
      ? `${assignedLobby?.name}: ${assignedCountry.name}. Resume where you left off.` : 'No field assignment available.';
    otherButton.hidden = !otherLobby || !otherCountry;
    if (otherLobby && otherCountry) {
      requiredId<HTMLElement>('ifm-continue-other-detail').textContent = `${otherLobby.name}: ${otherCountry.name}`;
      otherButton.setAttribute('aria-label', `Continue ${otherLobby.name} as ${otherCountry.name}`);
    }
    for (const [button, country] of [[continueButton, assignedCountry], [otherButton, otherCountry]] as const) {
      const flagUrl = country ? resolveFlagUrl(country.name) : null;
      const icon = button.querySelector<HTMLElement>('.ifm__icon');
      button.classList.toggle('is-assigned', Boolean(flagUrl && icon));
      // Quote data URLs because their commas and parentheses are CSS-significant.
      if (flagUrl) icon?.style.setProperty('--flag', `url("${flagUrl}")`);
      else icon?.style.removeProperty('--flag');
    }
    const messages: string[] = [];
    for (const campaign of CAMPAIGN_CHOICES) {
      const button = requiredId<HTMLButtonElement>(campaign.buttonId);
      const ready = lobbies.some((lobby) => lobby.gameId === campaign.gameId);
      const failed = availability.unavailable.includes(campaign.gameId);
      const status = ready ? '' : failed ? 'Temporarily unavailable' : 'Loading…';
      button.disabled = !ready;
      button.title = status;
      const label = button.querySelector<HTMLElement>('[data-campaign-status]');
      if (label) { label.textContent = status; label.hidden = ready; }
      if (!ready) messages.push(`${campaign.name}: ${failed ? 'temporarily unavailable' : 'loading'}.`);
    }
    if (messages.length && lobbies.length) messages.push('Available campaigns can still be played.');
    root.querySelectorAll<HTMLElement>('[data-lobby-notice]').forEach((notice) => { notice.hidden = messages.length === 0; });
    root.querySelectorAll<HTMLElement>('[data-lobby-status]').forEach((status) => { status.textContent = messages.join(' '); });
    root.querySelectorAll<HTMLButtonElement>('[data-retry-lobbies]').forEach((button) => {
      button.hidden = availability.unavailable.length === 0;
    });
  }

  let busy = false;
  let openScreen: string | null = null;

  const playCue = (cue: UiAudioCue): void => {
    if (!handlers.audio) return;
    void handlers.audio.playUiCue(cue).catch((error) => {
      console.warn(`Ignoring non-critical UI audio failure for "${cue}".`, error);
    });
  };

  if (handlers.audio) {
    if (masterVolume) {
      masterVolume.value = String(Math.round(handlers.audio.getVolume('master') * 100));
      masterVolume.addEventListener('input', () => {
        handlers.audio?.setVolume('master', Number(masterVolume.value) / 100);
      });
    }
    if (musicVolume) {
      musicVolume.value = String(Math.round(handlers.audio.getVolume('music') * 100));
      musicVolume.addEventListener('input', () => {
        handlers.audio?.setVolume('music', Number(musicVolume.value) / 100);
      });
    }

    root.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
      button.addEventListener('pointerenter', () => playCue('hover'));
    });
  }

  /**
   * Play the dossier open (`direction === 1`) or close (`-1`) transition.
   *
   * All three moving layers — the desk backdrop, the main menu screen, and the
   * dossier — animate via plain CSS `transition`s keyed off the `.is-dossier-open`
   * / `.is-open` classes (see menu.css). Those run on the compositor and cannot
   * be stalled by main-thread or rAF starvation, which is exactly the failure the
   * earlier rAF-driven version hit. JS only flips a class and waits for
   * `transitionend`, with a timeout so `busy` is released even if the event is
   * missed.
   */
  function playTransition(page: HTMLElement, direction: 1 | -1): Promise<void> {
    root.classList.add('is-transitioning');

    if (direction === 1) {
      // CSS @starting-style supplies the entrance state without forcing a
      // synchronous layout on the first click (which caused a visible hitch).
      page.hidden = false;
      page.classList.add('is-open');
    } else {
      page.classList.remove('is-open');
    }

    // With reduced motion, do not wait for a transitionend that cannot fire.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.classList.remove('is-transitioning');
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        page.removeEventListener('transitionend', onEnd);
        window.clearTimeout(timer);
        root.classList.remove('is-transitioning');
        resolve();
      };
      const onEnd = (event: TransitionEvent): void => {
        if (event.target === page && event.propertyName === 'opacity') finish();
      };
      page.addEventListener('transitionend', onEnd);
      const timer = window.setTimeout(finish, TRANSITION_TIMEOUT_MS);
    });
  }

  async function openDossier(name: string): Promise<void> {
    if (busy) return;
    const page = document.getElementById(`ifm-${name}`);
    if (!page?.querySelector<HTMLElement>('.ifm__file')) return;

    busy = true;
    openScreen = name;
    // Menu-card interactivity is now driven purely by this class (see menu.css),
    // so it cannot be left stranded by an interrupted transition.
    root.classList.add('is-dossier-open');
    playCue('dossier-open');

    try {
      await playTransition(page, 1);
    } finally {
      busy = false;
    }
  }

  async function closeDossier(): Promise<void> {
    if (busy || !openScreen) return;
    const name = openScreen;
    const page = document.getElementById(`ifm-${name}`);
    if (!page?.querySelector<HTMLElement>('.ifm__file')) {
      // Nothing to animate — still clear the state so the menu stays usable.
      openScreen = null;
      root.classList.remove('is-dossier-open');
      return;
    }

    busy = true;
    playCue('dossier-close');
    try {
      await playTransition(page, -1);
    } finally {
      page.hidden = true;
      page.classList.remove('is-open');
      openScreen = null;
      root.classList.remove('is-dossier-open');
      busy = false;
    }
  }

  /**
   * Hard reset to the primary menu screen. Used when a launch attempt started
   * from an open dossier is abandoned (Return to Command), so the menu never
   * comes back panned, half-open, or with dead cards.
   */
  function resetToMainScreen(): void {
    busy = false;
    closeNationPicker();
    if (openScreen) {
      const page = document.getElementById(`ifm-${openScreen}`);
      if (page) {
        page.hidden = true;
        page.classList.remove('is-open');
      }
      openScreen = null;
    }
    root.classList.remove('is-dossier-open', 'is-transitioning');
    // The pan is entirely class-driven: dropping `is-dossier-open` lets the desk
    // backdrop and #ifm-main ease back on their own transitions — no inline
    // styles to unwind.
  }

  root.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((card) => {
    card.addEventListener('click', () => { if (card.dataset.open) void openDossier(card.dataset.open); });
  });
  const chooseTheater = async (gameId: string): Promise<void> => {
    const lobby = lobbies.find((item) => item.gameId === gameId);
    if (!lobby) return;
    currentLobby = lobby;
    selectedCountryId = null;
    mapController?.dispose();
    mapController = null;
    nationListBuilt = false;
    countryListEl?.replaceChildren();
    const europe = gameId === 'europe-at-war-1';
    requiredId<HTMLElement>('ifm-campaign-title').textContent = lobby.name;
    requiredId<HTMLElement>('ifm-campaign-file').textContent = europe ? 'IF-02' : 'IF-01';
    requiredId<HTMLElement>('ifm-campaign-code').textContent = europe ? 'OP-EUROPE-01' : 'OP-1939-01';
    requiredId<HTMLElement>('ifm-campaign-stamp').textContent = lobby.name;
    requiredId<HTMLElement>('ifm-map-theater').textContent = europe ? 'Europe' : 'Global';
    requiredId<HTMLElement>('ifm-briefing-theater').textContent = europe ? 'Europe' : 'Global';
    requiredId<HTMLElement>('ifm-briefing-objective').textContent = europe
      ? 'Take command of a nation in the European theater.'
      : 'Coordinate a global mobilization and hold every theater at once.';
    requiredId<HTMLElement>('ifm-campaign-description').textContent = europe
      ? 'The European front opens in September 1939. Choose a nation and direct its armies, economy and diplomacy across the continent.'
      : 'Every theater opens at once. Poland is overrun within weeks; the Low Countries, the Mediterranean and the Pacific follow as the belligerents commit. You take a single nation through the whole war — there is no separate front to sit out.';
    if (beginOperation) beginOperation.textContent = lobby.assignedCountryId === null ? 'Begin Operation →' : 'Resume Operation →';
    await closeDossier();
    await openDossier('campaign');
  };
  requiredId<HTMLButtonElement>('ifm-choose-world').addEventListener('click', () => void chooseTheater('world-at-war-2'));
  requiredId<HTMLButtonElement>('ifm-choose-europe').addEventListener('click', () => void chooseTheater('europe-at-war-1'));
  root.querySelectorAll<HTMLButtonElement>('[data-back]').forEach((button) => {
    button.addEventListener('click', () => void closeDossier());
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    // The nation overlay is layered above the dossier: Escape backs out of it
    // first, only closing the dossier once nothing is stacked on top.
    if (pickerOpen) { closeNationPicker(); return; }
    void closeDossier();
  });

  // ---- Nation selection overlay (Mobilization Registry) --------------
  // The operation dossier opens a lightweight pregenerated world map. Every
  // country is visible, while only eligible beige countries can be selected.
  const nationPicker = document.getElementById('ifm-nation-picker');
  const beginOperation = document.getElementById('ifm-begin-operation') as HTMLButtonElement | null;
  const confirmNation = document.getElementById('ifm-confirm-nation') as HTMLButtonElement | null;
  const nationCancel = document.getElementById('ifm-nation-cancel');
  const nationSelected = document.getElementById('ifm-nation-selected');
  const countryMap = document.getElementById('ifm-country-map') as HTMLCanvasElement | null;
  const countryHint = document.getElementById('ifm-country-hint');
  let selectedCountryId: number | null = null;
  let pickerOpen = false;
  let mapController: CampaignMapController | null = null;

  function updateConfirmEnabled(): void {
    const country = selectedCountryId === null || !currentLobby
      ? null
      : selectableCountries(currentLobby).find((c) => c.id === selectedCountryId) ?? null;
    if (confirmNation) {
      confirmNation.disabled = country === null;
      confirmNation.textContent = country ? `Join as ${country.name}` : 'Join Campaign';
    }
    if (nationSelected) {
      nationSelected.textContent = country ? `Assigned: ${country.name}` : 'No nation selected';
      nationSelected.classList.toggle('is-ready', country !== null);
    }
    if (countryHint) {
      countryHint.textContent = country === null
        ? 'Select a beige country. Grey countries cannot be claimed.'
        : `${country.name} is selected. Join to take command for the whole campaign.`;
    }
  }

  function selectCountry(country: GameLobby['countries'][number]): void {
    selectedCountryId = country.id;
    mapController?.setSelection(country.id);
    syncNationList();
    playCue('select');
    updateConfirmEnabled();
  }

  // Searchable country list beside the map (the raster alone made finding a
  // claimable country trial-and-error).
  const countryListEl = document.getElementById('ifm-country-list');
  const countrySearchEl = document.getElementById('ifm-country-search') as HTMLInputElement | null;
  let nationListBuilt = false;

  function buildNationList(): void {
    if (!currentLobby || !countryListEl || nationListBuilt) return;
    const selectableIds = new Set(selectableCountries(currentLobby).map((c) => c.id));
    // A one-city speck clutters the list without ever being a viable command —
    // it still exists on the map, just not as a list entry.
    const rows = [...currentLobby.countries]
      .filter((country) => country.startingCities > 1)
      .sort((a, b) => {
        const sa = selectableIds.has(a.id) ? 0 : 1;
        const sb = selectableIds.has(b.id) ? 0 : 1;
        return sa - sb || a.name.localeCompare(b.name);
      });
    countryListEl.replaceChildren(...rows.map((country) => {
      const claimable = selectableIds.has(country.id);
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ifm__country-row';
      button.dataset.countryId = String(country.id);
      button.dataset.name = country.name.toLowerCase();
      button.setAttribute('role', 'option');
      // In preview mode a claimable row still selects (to preview on the map);
      // deployment is blocked by the footer, not the list.
      button.disabled = !claimable;
      const swatch = document.createElement('i');
      swatch.className = 'ifm__country-swatch';
      swatch.setAttribute('aria-hidden', 'true');
      const flagUrl = resolveFlagUrl(country.name);
      if (flagUrl) {
        const flag = document.createElement('img');
        flag.src = flagUrl;
        flag.alt = '';
        flag.draggable = false;
        swatch.append(flag);
      } else {
        // Some intentionally fictional/sub-national scenario entities do not
        // have a historical flag. Keep the country colour as their fallback.
        swatch.style.background = country.color;
      }
      const name = document.createElement('span');
      name.className = 'ifm__country-name';
      name.textContent = country.name;
      const meta = document.createElement('span');
      meta.className = 'ifm__country-meta';
      meta.textContent = claimable
        ? `${country.startingCities} cities`
        : !country.alive ? 'no territory'
          : country.claimed ? 'claimed'
            : `${country.startingCities} cities`;
      button.append(swatch, name, meta);
      button.addEventListener('click', () => {
        const picked = currentLobby?.countries.find((c) => c.id === country.id);
        if (picked) selectCountry(picked);
      });
      li.append(button);
      return li;
    }));
    nationListBuilt = true;
    syncNationList();
  }

  function syncNationList(): void {
    if (!countryListEl) return;
    for (const button of countryListEl.querySelectorAll<HTMLButtonElement>('.ifm__country-row')) {
      const active = button.dataset.countryId === String(selectedCountryId);
      button.classList.toggle('is-selected', active);
      button.setAttribute('aria-selected', String(active));
      if (active) button.scrollIntoView({ block: 'nearest' });
    }
  }

  function filterNationList(query: string): void {
    if (!countryListEl) return;
    const needle = query.trim().toLowerCase();
    for (const button of countryListEl.querySelectorAll<HTMLButtonElement>('.ifm__country-row')) {
      const li = button.parentElement;
      if (li) li.hidden = needle.length > 0 && !(button.dataset.name ?? '').includes(needle);
    }
  }

  countrySearchEl?.addEventListener('input', () => filterNationList(countrySearchEl.value));

  function openNationPicker(): void {
    if (!currentLobby || pickerOpen || !nationPicker) return;
    pickerOpen = true;
    nationPicker.hidden = false;
    document.getElementById('ifm-campaign')?.setAttribute('inert', '');
    playCue('dossier-open');
    buildNationList();
    if (countryMap && !mapController) {
      if (countryHint) countryHint.textContent = 'Loading campaign map…';
      mapController = mountCampaignMap(countryMap, currentLobby, selectCountry, (status) => {
        if (countryHint) countryHint.textContent = status.message;
      });
      void mapController.ready
        .then(() => { updateConfirmEnabled(); mapController?.focus(); })
        .catch((error) => {
          if (countryHint) countryHint.textContent = error instanceof Error ? error.message : 'Campaign map failed to load.';
        });
    } else {
      updateConfirmEnabled();
      mapController?.focus();
    }
  }

  function closeNationPicker(): void {
    if (!pickerOpen || !nationPicker) return;
    pickerOpen = false;
    nationPicker.hidden = true;
    document.getElementById('ifm-campaign')?.removeAttribute('inert');
    playCue('dossier-close');
    beginOperation?.focus();
  }

  beginOperation?.addEventListener('click', () => {
    if (!currentLobby) return;
    if (currentLobby.assignedCountryId !== null) void deploy(currentLobby.assignedCountryId);
    else openNationPicker();
  });
  nationCancel?.addEventListener('click', () => closeNationPicker());
  confirmNation?.addEventListener('click', () => {
    if (selectedCountryId === null) return;
    void deployFromPicker(selectedCountryId);
  });
  countryMap?.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && selectedCountryId !== null && !confirmNation?.disabled) {
      event.preventDefault();
      void deployFromPicker(selectedCountryId);
    }
  });

  // Graphics quality selector. Reads/persists the choice locally and only
  // notifies handlers - it never initializes the world renderer from the lobby.
  const graphicsGroup = document.getElementById('ifm-graphics-quality');
  const graphicsBlurb = document.getElementById('ifm-graphics-blurb');
  if (graphicsGroup) {
    const buttons = [...graphicsGroup.querySelectorAll<HTMLButtonElement>('[data-graphics-quality]')];
    const paint = (level: QualityLevel): void => {
      for (const button of buttons) {
        const active = button.dataset.graphicsQuality === level;
        button.setAttribute('aria-pressed', String(active));
        button.classList.toggle('is-selected', active);
      }
      if (graphicsBlurb) graphicsBlurb.textContent = QUALITY_PRESETS[level].blurb;
    };
    paint(loadQuality());
    for (const button of buttons) {
      button.addEventListener('click', () => {
        const level = button.dataset.graphicsQuality;
        if (!isQualityLevel(level)) return;
        saveQuality(level);
        paint(level);
        handlers.onGraphicsQuality?.(level);
      });
    }
  }

  function show(): void {
    resetToMainScreen();
    root.hidden = false;
    root.style.opacity = '1';
    if (brand) brand.hidden = true;
  }

  async function launch(countryId: number): Promise<void> {
    const lobby = currentLobby;
    if (!lobby) return;
    playCue('confirm');
    root.style.transition = 'opacity .5s ease';
    root.style.opacity = '0';
    await new Promise<void>((resolve) => window.setTimeout(resolve, 500));
    try {
      root.hidden = true;
      if (brand) brand.hidden = false;
      await handlers.onLaunch(lobby.gameId, countryId);
      lastGameId = lobby.gameId;
      try { safeLocalStorage()?.setItem(lastGameKey, lobby.gameId); } catch { /* Storage can be unavailable. */ }
    } catch (error) {
      // The launch was abandoned (e.g. "Return to Command"). Bring the menu
      // back on its primary screen with interaction fully restored.
      show();
      throw error;
    }
  }

  async function deploy(countryId: number): Promise<void> {
    if (busy) return; // don't launch while a menu transition is still animating
    try {
      await launch(countryId);
    } catch (error) {
      if (countryHint) countryHint.textContent = error instanceof Error ? error.message : 'Unable to deploy.';
    }
  }

  async function deployFromPicker(countryId: number): Promise<void> {
    await deploy(countryId);
  }

  // The working settings save as they change. The bottom action must return
  // the player to the menu instead of playing a sound and appearing inert.
  document.getElementById('ifm-apply-settings')?.addEventListener('click', () => {
    void closeDossier();
  });
  updateLobbies(handlers.availability);
  return { show, updateLobbies };
}

function requiredId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing menu element: #${id}`);
  return el as unknown as T;
}
