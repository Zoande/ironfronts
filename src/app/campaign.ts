import { saveScene } from '../graphics/scene-preferences';
import { describeOrderFailure } from '../ui/order-feedback';
import { AudioManager } from '../audio/audio-manager';
import { MusicDirector } from '../audio/music-director';
import { loadFrameRateCap, loadQuality, saveFrameRateCap, saveQuality } from '../graphics/quality';
import { mountGameUi, type GameUiActions } from '../ui/game-ui';
import type { GameNotification, TechnologyBranch, UiStore } from '../ui/ui-state';
import { DEMO_ARMY } from '../ui/army';
import type { MapMode } from '../renderer';
import { GameConnection } from '../client/game-connection';
import { getCommanderProfile } from '../client/auth-api';
import { RemoteGameSession } from '../client/remote-session';
import { verifyWorldDescriptor } from '../rendering/world-assets';
import { isMapMode, required } from './dom';
import type { BuildingId } from './catalog-presentation';
import { createNotifications } from './notifications';
import { createTreatyMapPicker } from './treaty-map-picker';
import { createDiplomacyPresentation } from './diplomacy-presentation';
import { createPlayerProfilePresentation } from './player-profile-presentation';
import { createSelection } from './selection';
import { createArmyPresentation } from './army-presentation';
import { showGameConfirmation } from './game-confirmation';
import type { CampaignLaunch } from './launch-attempt';
import type { GameLobby } from '@ironfronts/protocol';
import { bindCampaignInspector } from './campaign-inspector';
import { bindSessionPresentation } from './session-presentation';
import type { LoadingScreen } from './loading-screen';
import { createWorldAssetReader } from '../rendering/world-assets';
import { createWorldTooltip } from './world-tooltip';

export async function startCampaign(
  attempt: CampaignLaunch, lobby: GameLobby, canvas: HTMLCanvasElement,
  uiStore: UiStore, audio: AudioManager, music: MusicDirector,
  setLoadingStage: LoadingScreen['setLoadingStage'],
  returnToMenu: () => void,
): Promise<void> {
  const countryLabels = required<HTMLCanvasElement>('country-labels');
  const mapModeInputs = [...document.querySelectorAll<HTMLInputElement>('input[name="map-mode"]')];
  const attemptListener = { signal: attempt.signal };
  const { pushNotification, removeNotification, clearAllNotificationTimers } = createNotifications(uiStore);
  attempt.onDispose(clearAllNotificationTimers);
  const connection = await attempt.waitFor(
    GameConnection.open((stage) => {
      if (!attempt.signal.aborted) setLoadingStage(stage, 0.08);
    }, lobby.gameId).then((opened) => {
      attempt.onDispose(() => opened.close());
      return opened;
    }),
    20_000,
    'Connecting to command server',
  );
  await attempt.waitFor(verifyWorldDescriptor(connection.world), 20_000, 'Verifying the world');
  const assets = createWorldAssetReader(connection.world.assetBaseUrl, connection.world.artifactHashes);
  const session = new RemoteGameSession(connection, (reason) => {
    // Server rejected an order. Show a concise, specific headline derived from
    // the reason (not a flat "Command failed") with the full reason beneath.
    const { title, body } = describeOrderFailure(reason);
    if (!attempt.signal.aborted) pushNotification('warning', title, body);
  });
  attempt.onDispose(() => session.dispose());

  // Keep the complete renderer/world module graph out of the lobby bundle.
  // This import is the first point at which world rendering code is loaded.
  setLoadingStage('Loading renderer', 0.12);
  const { WorldRenderer } = await attempt.waitFor(import('../renderer'), 30_000, 'Loading the renderer');
  const renderer = new WorldRenderer(canvas, countryLabels, loadQuality(), assets);
  renderer.setFrameRateCap(loadFrameRateCap());
  const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const applyScene = () => renderer.configureScene(uiStore.get().scene, motion?.matches ?? false);
  applyScene();
  motion?.addEventListener?.('change', applyScene, { signal: attempt.signal });
  attempt.renderer = renderer;
  attempt.onDispose(() => renderer.dispose());

  const diplomacy = createDiplomacyPresentation(uiStore, pushNotification);
  const { syncDiplomacyView, markDiplomacyRead, diplomacyCommand } = diplomacy;
  const selection = createSelection(
    session, renderer, uiStore, audio, pushNotification, () => presentation.syncArmyMarkers(),
    attempt.signal,
  );
  attempt.onDispose(selection.dispose);
  const presentation = createArmyPresentation(session, renderer, selection, audio, pushNotification);
  attempt.onDispose(presentation.resetBaseline);

  const inspector = bindCampaignInspector(
    session, renderer, canvas, uiStore, audio, pushNotification, attemptListener, presentation.combatEffects,
  );
  attempt.onDispose(inspector.dispose);
  connection.addEventListener('debug-access', inspector.syncDebugAccess, attemptListener);
  connection.addEventListener('dev-sim-speed', inspector.syncSimSpeedUi, attemptListener);

  // Surface both automatic recovery and failures that need a fresh sign-in.
  let connectionDropped = false;
  connection.addEventListener('connection-status', () => {
    if (connection.status === 'closed' || connection.status === 'incompatible') {
      pushNotification('warning', 'Connection ended', connection.failureReason
        ?? 'Return to command and rejoin the campaign.');
      return;
    }
    const disconnected = connection.status === 'disconnected';
    if (disconnected && !connectionDropped) {
      connectionDropped = true;
      pushNotification('warning', 'Connection lost', 'Reconnecting to the command server…');
    } else if (connection.status === 'ready' && connectionDropped) {
      connectionDropped = false;
      pushNotification('information', 'Reconnected', 'Live command stream restored.');
    }
  }, attemptListener);

  // Persist browser failures and enough input-routing context to distinguish a
  // blocked canvas from a stalled renderer or an unhealthy command stream.
  window.addEventListener('error', (event) => connection.reportDiagnostic('error', 'browser_uncaught_error', {
    message: event.message || 'Unknown browser error',
    filename: event.filename || null, line: event.lineno, column: event.colno,
  }), attemptListener);
  window.addEventListener('unhandledrejection', (event) => connection.reportDiagnostic(
    'error', 'browser_unhandled_rejection', {
      message: event.reason instanceof Error ? event.reason.message : String(event.reason),
      stack: event.reason instanceof Error ? event.reason.stack?.slice(0, 1_000) ?? null : null,
    },
  ), attemptListener);
  window.addEventListener('online', () => connection.reportDiagnostic('info', 'browser_online'), attemptListener);
  window.addEventListener('offline', () => connection.reportDiagnostic('warn', 'browser_offline'), attemptListener);
  document.addEventListener('visibilitychange', () => connection.reportDiagnostic('info', 'visibility_changed', {
    visibility: document.visibilityState,
  }), attemptListener);
  window.addEventListener('pointerdown', (event) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    connection.reportDiagnostic('debug', 'pointer_input', {
      x: event.clientX, y: event.clientY, pointerType: event.pointerType,
      targetTag: target?.tagName ?? null, targetId: target?.id || null,
      targetClass: target?.className ? String(target.className).slice(0, 300) : null,
      targetPointerEvents: target ? getComputedStyle(target).pointerEvents : null,
      canvasTarget: event.target === canvas,
    });
  }, { ...attemptListener, capture: true });
  let lastWheelDiagnostic = 0;
  window.addEventListener('wheel', (event) => {
    const now = performance.now();
    if (now - lastWheelDiagnostic < 1_000) return;
    lastWheelDiagnostic = now;
    const target = event.target instanceof HTMLElement ? event.target : null;
    connection.reportDiagnostic('debug', 'wheel_input', {
      x: event.clientX, y: event.clientY, deltaX: event.deltaX, deltaY: event.deltaY,
      targetTag: target?.tagName ?? null, targetId: target?.id || null,
      canvasTarget: event.target === canvas,
    });
  }, { ...attemptListener, capture: true, passive: true });

  const hover = createWorldTooltip(session, () => inspector.enabled);
  attempt.onDispose(hover.clear);

  // ---- Player HUD: typed state in, typed actions out -----------------
  const setMapModeUnified = (mode: MapMode): void => {
    const input = mapModeInputs.find((candidate) => candidate.value === mode);
    if (input && !input.checked) input.checked = true;
    renderer.setMapMode(mode);
    uiStore.patch({ mapMode: mode });
  };
  function applyMapMode(): void {
    const selected = mapModeInputs.find((input) => input.checked)?.value;
    if (selected && isMapMode(selected)) setMapModeUnified(selected);
  }

  const playerProfile = createPlayerProfilePresentation(session, uiStore);
  session.addEventListener('change', playerProfile.refresh, attemptListener);
  let loadingProfile = false;
  async function refreshCommanderProfile(): Promise<void> {
    if (loadingProfile || document.hidden || connection.status === 'closed' || connection.status === 'incompatible') return;
    loadingProfile = true;
    try {
      const progress = await getCommanderProfile(attempt.signal);
      if (attempt.signal.aborted || uiStore.get().commanderProfile?.xp === progress.xp) return;
      uiStore.patch({ commanderProfile: progress });
      if (uiStore.get().playerProfile?.own) playerProfile.refresh();
    } catch {
      // Keep the last known level and retry when the profile service returns.
    } finally {
      loadingProfile = false;
    }
  }
  void refreshCommanderProfile();
  const commanderProfileTimer = window.setInterval(() => void refreshCommanderProfile(), 5_000);
  document.addEventListener('visibilitychange', refreshCommanderProfile, attemptListener);
  attempt.onDispose(() => window.clearInterval(commanderProfileTimer));
  const treatyTerritory = createTreatyMapPicker(renderer, session, () => uiStore.get().mapMode,
    setMapModeUnified, attempt.signal);
  renderer.onHover = (info, x, y) => {
    if (treatyTerritory.hover(info?.id)) hover.clear();
    else hover.update(info, x, y);
  };
  const gameUiActions: GameUiActions = {
    treatyTerritory,
    setMapMode: (mode) => setMapModeUnified(mode as MapMode),
    clearSelection: () => renderer.clearProvinceSelection(),
    setQuality: (level) => {
      renderer.setQuality(level);
      saveQuality(level);
      uiStore.patch({ quality: level, effectiveRenderScale: renderer.effectiveRenderScale });
    },
    setScene: change => {
      const scene = { ...uiStore.get().scene, ...change };
      uiStore.patch({ scene });
      saveScene(scene);
      applyScene();
    },
    setFrameRateCap: (cap) => {
      renderer.setFrameRateCap(cap);
      saveFrameRateCap(cap);
      uiStore.patch({ frameRateCap: cap });
    },
    navSelect: (id) => {
      if (id !== 'diplomacy' && id !== 'research' && id !== 'trade') return;
      const open = uiStore.get().activeSidePanel === id;
      uiStore.patch({ activeSidePanel: open ? null : id, playerProfile: null });
      if (id === 'diplomacy' && !open) {
        const selected = uiStore.get().diplomacy.selectedCountryId
          ?? Object.values(session.state.countries)
            .filter((country) => country.id !== session.playerCountryId)
            .sort((a, b) => a.name.localeCompare(b.name))[0]?.id
          ?? null;
        if (selected !== null) markDiplomacyRead(session, selected);
        syncDiplomacyView(session, selected ?? undefined);
      }
    },
    selectDiplomacyCountry: (countryId) => {
      markDiplomacyRead(session, countryId);
      uiStore.patch({ activeSidePanel: 'diplomacy' });
      syncDiplomacyView(session, countryId);
    },
    openPlayerProfile: (countryId) => {
      if (playerProfile.open(countryId)) void audio.playUiCue('dossier-open');
    },
    closePlayerProfile: () => {
      if (!uiStore.get().playerProfile) return;
      playerProfile.close();
      void audio.playUiCue('dossier-close');
    },
    sendDiplomaticMessage: (countryId, body) => {
      diplomacyCommand(session, 'message', (done) => session.sendDiplomaticMessage(countryId, body, done));
    },
    submitTreaty: (command) => session.submitTreaty(command),
    treatyQuote: (countryId) => session.state.diplomacy?.treatyQuotes?.[countryId],
    declareWar: (countryId, countryName) => {
      void showGameConfirmation(
        `Declare war on ${countryName}?`,
        'Confirm to begin hostilities.',
        attempt.signal,
      ).then((confirmed) => {
        if (confirmed && !attempt.signal.aborted) {
          diplomacyCommand(session, 'declare-war', (done) => session.declareWar(countryId, done));
        }
      });
    },
    respondResourceTrade: (proposalId, accept) => {
      diplomacyCommand(session, 'trade-response', (done) => session.respondResourceTrade(proposalId, accept, done));
    },
    marketOrder: (command) => session.submitMarketOrder(command),
    researchTechnology: (branch) => {
      session.research(branch as TechnologyBranch, () => {
        pushNotification('information', 'Research started', `${branch[0].toUpperCase()}${branch.slice(1)} development is under way.`);
      });
    },
    dismissNotification: (id) => removeNotification(id),
    togglePause: (open) => uiStore.patch({ paused: open }),
    requestDebugAccess: inspector.requestDebugAccess,
    returnToMenu: () => {
      void showGameConfirmation(
        'Return to main menu?',
        'The operation autosaves continuously in the background, so nothing is lost. End this session and return to the menu?',
        attempt.signal,
      ).then((confirmed) => { if (confirmed && !attempt.signal.aborted) returnToMenu(); });
    },
    armStrike: selection.armStrike,
    focusWorld: (x, z) => renderer.focus(x, z, 900),
    zoomMap: (factor) => renderer.zoomMap(factor),
    armyCommand: selection.handleArmyCommand,
    renameArmy: (armyId, name) => {
      if (selection.selectedArmyIds.size === 1 && selection.selectedArmyIds.has(armyId) && session.ownsArmy(armyId)) {
        session.renameArmy(armyId, name);
      }
    },
    produceUnit: (provinceId, unitTypeId) => selection.handleProduce(provinceId, unitTypeId),
    buildStructure: (provinceId, buildingId) => selection.handleBuild(provinceId, buildingId),
    cancelProvinceOrder: (provinceId, queue, orderId) => selection.handleCancelProvinceOrder(provinceId, queue, orderId),
    unitInfo: (typeId) => session.unit(typeId),
    simulationSpeed: (track) => session.speedFor(track),
    buildingInfo: (buildingId) => session.building(buildingId as BuildingId),
  };
  const gameUi = mountGameUi(uiStore, gameUiActions);
  attempt.onDispose(() => gameUi.destroy());

  let oceanAudible = false;
  // The resource overlay is a GPU instanced layer inside the renderer now, so
  // this slow-cadence callback only drives audio + the debug readout. No
  // per-frame projection, no DOM marker writes.
  // Short muzzle flashes need frame-rate updates; diagnostics run only every 20 frames.
  renderer.onFrame = presentation.renderFrame;
  renderer.onStats = (stats) => {
    const shouldHearOcean = stats.targetProvince === null && stats.distance < 2_800;
    if (shouldHearOcean !== oceanAudible) {
      oceanAudible = shouldHearOcean;
      void audio.setOceanEnabled(oceanAudible);
    }
    inspector.renderStats(stats);
  };
  renderer.onDiplomacyChange = (state) => {
    if (state.enemies.length > 0) {
      void music.setState('war');
    } else if (state.enemies.length === 0 && music.getState() === 'war') {
      void music.setState('peace');
    }
  };
  renderer.onProvinceSelected = selection.selectProvince;
  renderer.onTimeOfDayChange = inspector.updateTimeControls;
  for (const input of mapModeInputs) input.addEventListener('change', applyMapMode, attemptListener);
  applyMapMode();

  // Any failure from here on propagates to runLaunch(), which tears the partial
  // attempt down and shows the loader's Retry / Return-to-Command error state.
  await attempt.waitFor(
    renderer.initialize((stage, progress) => {
      if (!attempt.signal.aborted) setLoadingStage(stage, 0.12 + progress * 0.8);
    }),
    300_000,
    'Preparing the renderer',
  );
  inspector.applyDebugView();
  void audio.setWindEnabled(true);
  setLoadingStage('Deploying forces', 0.95);
  renderer.start();

  bindSessionPresentation(
    renderer, session, uiStore, selection, presentation, pushNotification, syncDiplomacyView, inspector, attempt, treatyTerritory.mapClick,
  );

  // Hand the HUD its opening state from real renderer/game values.
  const clock = session.readClock();
  uiStore.patch({
    phase: 'in-game',
    clock,
    quality: renderer.graphicsQuality,
    effectiveRenderScale: renderer.effectiveRenderScale,
    weather: { raining: renderer.isRainEnabled(), label: renderer.isRainEnabled() ? 'Rain' : 'Clear' },
  });
  if (inspector.enabled) {
    // Dev-only fixtures so screenshots have content. Routed through the normal
    // lifecycle so they auto-expire like any real toast — they used to be
    // patched in raw and sat on screen forever.
    for (const demo of DEMO_NOTIFICATIONS) pushNotification(demo.kind, demo.title, demo.body);
    uiStore.patch({ selectedArmy: DEMO_ARMY });
  }
}
const DEMO_NOTIFICATIONS: readonly GameNotification[] = [
  { id: 'demo-info', kind: 'information', title: 'Operation underway', body: 'Command HUD preview build.', at: 0 },
  { id: 'demo-diplo', kind: 'diplomacy', title: 'Diplomatic channel open', body: 'Placeholder event fixture.', at: 0 },
  { id: 'demo-warn', kind: 'warning', title: 'Supply line exposed', at: 0 },
];
