import { loadScene } from '../graphics/scene-preferences';
import '../styles.css';
import '@fontsource/bitter/700.css';
import '@fontsource/bitter/latin-ext-800.css';
import '@fontsource/special-elite/latin-ext-400.css';
import '@fontsource/cinzel-decorative/latin-ext-700.css';
import { AudioManager } from '../audio/audio-manager';
import { MusicDirector } from '../audio/music-director';
import { TRACK_BY_ID, trackSources } from '../audio/music-catalog';
import { loadFrameRateCap, loadQuality } from '../graphics/quality';
import { mountMenu } from '../menu/menu';
import { createCampaignLobbyLoader } from '../menu/campaign-availability';
import { createInitialState, createUiStore } from '../ui/ui-state';
import { getGame, getSession, logout } from '../client/auth-api';
import { createCampaignLauncher } from './campaign-launcher';
import { required, safeLocalStorage } from './dom';

// The single typed channel between renderer/game systems and the player HUD.
const uiStore = createUiStore(createInitialState({ quality: loadQuality(), frameRateCap: loadFrameRateCap(), scene: loadScene() }));

const audio = new AudioManager(safeLocalStorage());
const music = new MusicDirector(audio, {
  onTrackChange: (track) => updateNowPlaying(track ? track.title : null),
});
const firstMenuTrack = TRACK_BY_ID.get('honor-bound');
audio.prime(firstMenuTrack ? trackSources(firstMenuTrack).slice(0, 1) : []);
audio.installLifecycle();

// Try to start the lobby soundtrack immediately when the page opens. This is
// fire-and-forget: the browser is allowed to block audible autoplay after a
// navigation/refresh, and nothing in the app may ever wait on it.
void music.setState('menu').catch(() => undefined);

// Refresh-safe audio activation (concept adapted from PR #46). The listeners
// stay attached rather than firing once: an early resume() can be rejected or
// left pending by the autoplay policy, so every genuine gesture gets a chance
// to activate audio — and to recover playback for whatever musical state is
// current now, not always "menu". The gesture still does its normal job; this
// runs alongside it and never blocks it.
let audioActivationInFlight = false;
let audioPlaybackRecovered = false;
const recoverAudioAfterGesture = (): void => {
  if (audioActivationInFlight || (audioPlaybackRecovered && audio.isMusicPlaying())) return;
  audioActivationInFlight = true;
  // Yield a macrotask first: the gesture's own button action (and any paint it
  // causes) must land before we touch the AudioContext, whose construction /
  // resume can briefly block on some platforms. The gesture still counts as the
  // activation gesture — the browser attributes it to this task chain.
  window.setTimeout(() => {
    void (async () => {
      try {
        if (!await audio.unlock()) return;
        if (!audio.isMusicPlaying()) await music.resyncPlayback();
        if (audio.isMusicPlaying()) audioPlaybackRecovered = true;
      } catch {
        // Audio failure degrades to silence, never to a broken UI.
      } finally {
        audioActivationInFlight = false;
      }
    })();
  }, 0);
};
document.addEventListener('pointerdown', recoverAudioAfterGesture, { capture: true });
document.addEventListener('keydown', recoverAudioAfterGesture, { capture: true });

window.addEventListener('pagehide', (event) => {
  if (!event.persisted) {
    music.stop(0.05);
    audio.dispose();
  }
});

/** "Now Playing" chip. Driven only by MusicDirector.onTrackChange, which fires
 *  after playback actually succeeds — so a blocked autoplay never shows a title. */
const nowPlayingEl = document.getElementById('now-playing');
const nowPlayingTitleEl = document.getElementById('now-playing-title');
let nowPlayingHideTimer: number | undefined;
function updateNowPlaying(title: string | null): void {
  if (!nowPlayingEl || !nowPlayingTitleEl) return;
  if (nowPlayingHideTimer !== undefined) { window.clearTimeout(nowPlayingHideTimer); nowPlayingHideTimer = undefined; }
  if (!title) { nowPlayingEl.hidden = true; return; }
  nowPlayingTitleEl.textContent = title;
  nowPlayingEl.hidden = false;
  nowPlayingEl.classList.add('is-changing');
  nowPlayingHideTimer = window.setTimeout(() => nowPlayingEl.classList.remove('is-changing'), 2_600);
}

async function mountLobby(): Promise<void> {
  const authenticated = await getSession().catch(() => null);
  if (!authenticated?.authenticated || !authenticated.account) {
    window.location.replace('/login.html');
    return;
  }
  const campaigns = createCampaignLobbyLoader(getGame, (availability) => menu.updateLobbies(availability));
  const launcher = createCampaignLauncher(uiStore, audio, music, () => menu.show());
  const menu = mountMenu({
    audio,
    availability: campaigns.snapshot(),
    onRetryLobbies: () => { void campaigns.retryUnavailable(); },
    accountId: authenticated.account.id,
    username: authenticated.account.username,
    profile: authenticated.profile,
    onLogout: () => { void logout().finally(() => window.location.replace('/login.html')); },
    onLaunch: (gameId, countryId) => {
      const lobby = campaigns.snapshot().lobbies.find((item) => item.gameId === gameId);
      if (!lobby) throw new Error('This campaign is temporarily unavailable. Please retry.');
      return launcher.launch(lobby, countryId);
    },
    onGraphicsQuality: launcher.setQuality,
  });
  required<HTMLElement>('menu-root').hidden = false;
  required<HTMLElement>('boot-loading').hidden = true;
  void campaigns.retryUnavailable();
}

await mountLobby();
