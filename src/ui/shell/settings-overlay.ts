import { FRAME_RATE_CAPS, QUALITY_LEVELS, QUALITY_PRESETS, type FrameRateCap, type QualityLevel } from '../../graphics/quality';
import type { ScenePreferences } from '../../graphics/scene-preferences';
import type { StrategicUiState } from '../ui-state';
import type { GameUiActions } from './actions';
import { el } from './dom';
import { bindWindowDrag } from '../window-drag';


export function createSettingsOverlay(
  actions: Pick<GameUiActions, 'setQuality' | 'setScene' | 'setFrameRateCap' | 'togglePause' | 'returnToMenu' | 'requestDebugAccess'>,
) {
  const overlay = el('div', 'ifg-overlay');
  overlay.hidden = true;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'System menu');
  const overlayCard = el('div', 'ifg-overlay__card');
  const header = el('header', 'ifg-overlay__head');
  header.append(el('small', undefined, 'Local Controls'), el('h2', undefined, 'System & Settings'));
  overlayCard.append(header);
  bindWindowDrag(overlayCard, header);

  const resumeButton = el('button', 'ifg-overlay__primary', 'Return to Map');
  resumeButton.type = 'button';
  resumeButton.addEventListener('click', () => actions.togglePause(false));

  const qualityGroup = el('div', 'ifg-overlay__group');
  qualityGroup.setAttribute('role', 'group');
  qualityGroup.setAttribute('aria-label', 'Graphics quality');
  qualityGroup.append(el('small', undefined, 'Graphics quality'));
  const qualitySeg = el('div', 'ifg-seg');
  const qualityButtons = new Map<QualityLevel, HTMLButtonElement>();
  for (const level of QUALITY_LEVELS) {
    const button = el('button', 'ifg-seg__item');
    button.type = 'button';
    button.dataset.quality = level;
    button.textContent = QUALITY_PRESETS[level].label;
    button.addEventListener('click', () => actions.setQuality(level));
    qualityButtons.set(level, button);
    qualitySeg.append(button);
  }
  const qualityBlurb = el('p', 'ifg-overlay__blurb', '');
  qualityGroup.append(qualitySeg, qualityBlurb);

  function choice<K extends keyof ScenePreferences>(key: K, title: string, help: string,
    options: ReadonlyArray<[ScenePreferences[K],string]>) {
    const group = el('div','ifg-overlay__group');
    group.setAttribute('role','group');
    group.setAttribute('aria-label',title);
    const segment = el('div','ifg-seg');
    const buttons = options.map(([value,label]) => {
      const button = el('button','ifg-seg__item',label);
      button.type = 'button';
      button.dataset[key] = value;
      button.addEventListener('click', () => actions.setScene({[key]:value}));
      segment.append(button);
      return { button, value };
    });
    group.append(el('small',undefined,title),segment,el('p','ifg-overlay__blurb',help));
    return { group, render(scene: ScenePreferences) {
      for (const {button,value} of buttons) {
        const active = scene[key] === value;
        button.classList.toggle('is-selected', active);
        button.setAttribute('aria-pressed',String(active));
      }
    }};
  }

  const motion = choice('motion','Motion',
    'Reduced keeps scenery still and skips camera sweeps. System follows your device setting.',
    [['system','System'],['reduced','Reduced'],['full','Full']]);
  const effects = choice('effects','Effects',
    'Essential keeps battle and hit indicators while hiding smoke, sparks and rain streaks.',
    [['essential','Essential'],['full','Full']]);

  const frameRateGroup = el('div', 'ifg-overlay__group');
  frameRateGroup.setAttribute('role', 'group');
  frameRateGroup.setAttribute('aria-label', 'Frame rate limit');
  frameRateGroup.append(el('small', undefined, 'Frame rate limit'));
  const frameRateSeg = el('div', 'ifg-seg');
  const frameRateButtons = new Map<FrameRateCap, HTMLButtonElement>();
  for (const cap of FRAME_RATE_CAPS) {
    const button = el('button', 'ifg-seg__item');
    button.type = 'button';
    button.dataset.frameRateCap = String(cap);
    button.textContent = cap === 0 ? 'Uncapped' : `${cap} FPS`;
    button.addEventListener('click', () => actions.setFrameRateCap(cap));
    frameRateButtons.set(cap, button);
    frameRateSeg.append(button);
  }
  frameRateGroup.append(frameRateSeg, el('p','ifg-overlay__blurb','A lower limit saves battery.'));
  const options = el('div','ifg-overlay__options');
  options.append(qualityGroup, frameRateGroup, motion.group, effects.group);
  const secondary = el('div', 'ifg-overlay__secondary');
  const row = el('div', 'ifg-overlay__link-row');
  const leave = el('button','ifg-overlay__link','Return to Main Menu');
  leave.type = 'button';
  leave.addEventListener('click', () => actions.returnToMenu());
  row.append(leave, el('small','ifg-overlay__link-reason','The campaign continues and saves automatically.'));
  secondary.append(row);
  const debugRow = el('div', 'ifg-overlay__link-row');
  const debugButton = el('button', 'ifg-overlay__link', 'Unlock World Inspector');
  debugButton.type = 'button';
  debugButton.addEventListener('click', () => actions.requestDebugAccess?.());
  debugRow.append(debugButton);
  secondary.append(debugRow);
  const diagLine = el('p', 'ifg-overlay__diag', '');
  overlayCard.append(resumeButton, options, secondary, diagLine);
  overlay.append(overlayCard);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) actions.togglePause(false);
  });

  let priorFocus: HTMLElement | null = null;
  overlay.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const buttons = [...overlayCard.querySelectorAll<HTMLButtonElement>('button:enabled')].filter(b => !b.closest('[hidden]'));
    const first = buttons[0];
    const last = buttons.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  function render(state: Pick<StrategicUiState, 'paused' | 'debugUnlockAvailable' | 'debugEnabled' | 'quality' | 'scene' | 'frameRateCap' | 'effectiveRenderScale'>): void {
    // This overlay only blocks local input; the authoritative simulation continues.
    if (state.paused && overlay.hidden) {
      priorFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      overlay.hidden = false;
      overlayCard.scrollTop = 0;
      resumeButton.focus({preventScroll:true});
    } else if (!state.paused && !overlay.hidden) {
      overlay.hidden = true;
      if (priorFocus?.isConnected) priorFocus.focus({preventScroll:true});
      priorFocus = null;
    }
    debugRow.hidden = state.debugEnabled || !state.debugUnlockAvailable;
    for (const [level, button] of qualityButtons) {
      const active = level === state.quality;
      button.classList.toggle('is-selected', active);
      button.setAttribute('aria-pressed', String(active));
    }
    motion.render(state.scene);
    effects.render(state.scene);
    qualityBlurb.textContent = QUALITY_PRESETS[state.quality].blurb;
    for (const [cap, button] of frameRateButtons) {
      const active = cap === state.frameRateCap;
      button.classList.toggle('is-selected', active);
      button.setAttribute('aria-pressed', String(active));
    }
    diagLine.textContent =
      `Effective render scale ${state.effectiveRenderScale.toFixed(2)}x · ${state.quality.toUpperCase()}`;
  }

  return { element: overlay, render };
}
