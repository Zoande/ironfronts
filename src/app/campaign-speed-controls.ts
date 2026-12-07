import type { RemoteGameSession } from '../client/remote-session';
import { MIN_DEBUG_GAME_SPEED, MAX_DEBUG_GAME_SPEED } from '../game/pacing';
import { SIMULATION_SPEED_TRACKS, type SimulationSpeedTrack } from '../game/session/simulation-speeds';
import { required } from './dom';

const labels: Record<SimulationSpeedTrack, string> = {
  movement: 'Unit movement',
  training: 'Unit training',
  construction: 'Construction',
  combat: 'Combat',
  research: 'Research',
  resources: 'Resources',
};

function clampSpeed(value: number): number {
  return Math.max(MIN_DEBUG_GAME_SPEED, Math.min(MAX_DEBUG_GAME_SPEED, Math.round(value * 10) / 10));
}

export function bindCampaignSpeedControls(session: RemoteGameSession, listener: AddEventListenerOptions): () => void {
  const group = required('debug-sim-speed-controls');
  const host = required('debug-speed-tracks');
  const presets = [...group.querySelectorAll<HTMLButtonElement>('[data-sim-speed]')];
  const controls = SIMULATION_SPEED_TRACKS.map((track) => {
    const row = document.createElement('div');
    const label = document.createElement('label');
    const slider = document.createElement('input');
    const exact = document.createElement('input');
    const exactLabel = document.createElement('span');
    const suffix = document.createElement('b');

    row.className = 'sim-speed-controls__track';
    slider.id = `debug-speed-${track}`;
    slider.type = 'range';
    slider.min = String(Math.log10(MIN_DEBUG_GAME_SPEED));
    slider.max = String(Math.log10(MAX_DEBUG_GAME_SPEED));
    slider.step = '0.001';
    label.htmlFor = slider.id;
    label.textContent = labels[track];
    if (track === 'combat') label.title = 'Also controls troop healing in owned territory.';
    exact.type = 'number';
    exact.min = String(MIN_DEBUG_GAME_SPEED);
    exact.max = String(MAX_DEBUG_GAME_SPEED);
    exact.step = '0.1';
    exact.setAttribute('aria-label', `${labels[track]} exact multiplier`);
    exactLabel.className = 'diagnostics__number-suffix';
    suffix.textContent = '×';
    exactLabel.append(exact, suffix);
    row.append(label, slider, exactLabel);

    const sliderSpeed = (): number => clampSpeed(10 ** slider.valueAsNumber);
    slider.addEventListener('input', () => { exact.value = sliderSpeed().toFixed(1); }, listener);
    slider.addEventListener('change', () => session.setDevSimSpeed(sliderSpeed(), track), listener);
    exact.addEventListener('change', () => {
      const entered = exact.valueAsNumber;
      const speed = Number.isFinite(entered) ? clampSpeed(entered) : session.speedFor(track);
      exact.value = speed.toFixed(1);
      slider.value = String(Math.log10(speed));
      if (Number.isFinite(entered)) session.setDevSimSpeed(speed, track);
    }, listener);
    return { track, row, slider, exact };
  });
  host.replaceChildren(...controls.map(({ row }) => row));
  for (const button of presets) {
    button.addEventListener('click', () => session.setDevSimSpeed(Number(button.dataset.simSpeed)), listener);
  }

  const sync = (): void => {
    group.hidden = !session.devSimSpeedEnabled;
    for (const { track, slider, exact } of controls) {
      const speed = session.speedFor(track);
      if (document.activeElement !== slider) slider.value = String(Math.log10(speed));
      if (document.activeElement !== exact && document.activeElement !== slider) exact.value = speed.toFixed(1);
      slider.setAttribute('aria-valuetext', `${speed}×`);
    }
    for (const button of presets) {
      const speed = Number(button.dataset.simSpeed);
      button.setAttribute('aria-pressed', String(SIMULATION_SPEED_TRACKS.every((track) => session.speedFor(track) === speed)));
    }
  };
  sync();
  return sync;
}
