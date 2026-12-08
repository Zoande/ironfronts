import type { GameLobby } from '@ironfronts/protocol';
import type { AudioManager } from '../audio/audio-manager';
import type { MusicDirector } from '../audio/music-director';
import { joinGame } from '../client/auth-api';
import type { QualityLevel } from '../graphics/quality';
import type { UiStore } from '../ui/ui-state';
import { startCampaign } from './campaign';
import { required } from './dom';
import { CampaignLaunch } from './launch-attempt';
import { createLoadingScreen } from './loading-screen';

interface PendingLaunch {
  lobby: GameLobby;
  countryId: number;
  resolve(): void;
  reject(error: Error): void;
}

export function createCampaignLauncher(uiStore: UiStore, audio: AudioManager, music: MusicDirector, showMenu: () => void) {
  const loading = createLoadingScreen();
  const canvas = required<HTMLCanvasElement>('world');
  let pending: PendingLaunch | undefined;
  let active: CampaignLaunch | undefined;

  function disposeActive(): void {
    const attempt = active;
    active = undefined;
    attempt?.dispose();
    uiStore.patch({
      debugEnabled: false, debugUnlockAvailable: false, paused: false,
      selectedArmy: null, selectedProvince: null, notifications: [], activeSidePanel: null,
      commanderProfile: null, playerProfile: null,
    });
    void audio.setWindEnabled(false);
    void audio.setOceanEnabled(false);
    void audio.setRainEnabled(false);
  }

  function returnToMenu(): void {
    const abandoned = pending;
    pending = undefined;
    disposeActive();
    canvas.hidden = true;
    loading.hideLoader();
    uiStore.patch({ phase: 'lobby' });
    void music.setState('menu').catch(() => undefined);
    if (abandoned) abandoned.reject(new Error('Returned to command.'));
    else showMenu();
  }

  async function run(launch: PendingLaunch): Promise<void> {
    const attempt = new CampaignLaunch();
    active?.dispose();
    active = attempt;
    const stopQuotes = loading.startLoadingQuotes();
    attempt.onDispose(stopQuotes);
    loading.setLoadingStage('Connecting to command server', 0);
    loading.showLoader();
    uiStore.patch({ phase: 'loading' });

    try {
      const { lobby, countryId } = launch;
      if (lobby.assignedCountryId === null) {
        loading.setLoadingStage('Registering for the operation', 0.02);
        // A completed claim remains authoritative even if this browser abandons the launch.
        await attempt.waitFor(joinGame(lobby.gameId, countryId).then(() => {
          lobby.assignedCountryId = countryId;
        }), 15_000, 'Joining the campaign');
      }

      if (active !== attempt) return;
      canvas.hidden = false;
      await startCampaign(attempt, lobby, canvas, uiStore, audio, music, loading.setLoadingStage, returnToMenu);
      if (active !== attempt) return;
      loading.setLoadingStage('Entering operation', 1);
      loading.hideLoader();
      stopQuotes();
      pending = undefined;
      launch.resolve();
    } catch (error) {
      if (active !== attempt) return;
      console.error('[launch] failed', error);
      disposeActive();
      loading.showLaunchError(error instanceof Error ? error.message : String(error));
    }
  }

  loading.retry.addEventListener('click', () => { if (pending) void run(pending); });
  loading.back.addEventListener('click', returnToMenu);
  window.addEventListener('pagehide', (event) => {
    if (!event.persisted) disposeActive();
  });

  return {
    launch(lobby: GameLobby, countryId: number): Promise<void> {
      if (active || pending) return Promise.resolve();
      return new Promise((resolve, reject) => {
        pending = { lobby, countryId, resolve, reject };
        void music.setState('opening').catch(() => undefined);
        void run(pending);
      });
    },
    setQuality(level: QualityLevel): void { active?.renderer?.setQuality(level); },
  };
}
