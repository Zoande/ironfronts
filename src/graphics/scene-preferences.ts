export type MotionPreference = 'system' | 'reduced' | 'full';
export type SceneEffects = 'full' | 'essential';
export interface ScenePreferences {
  readonly motion: MotionPreference;
  readonly effects: SceneEffects;
}

export const DEFAULT_SCENE: ScenePreferences = { motion: 'system', effects: 'full' };
const key = 'ironfronts.scene.v1';

export function loadScene(storage?: Pick<Storage,'getItem'>): ScenePreferences {
  try {
    const raw = (storage ?? window.localStorage).getItem(key);
    const data = raw && JSON.parse(raw);
    return {
      motion: data?.motion === 'reduced' || data?.motion === 'full' ? data.motion : 'system',
      effects: data?.effects === 'essential' ? 'essential' : 'full',
    };
  } catch {
    return DEFAULT_SCENE;
  }
}

export function saveScene(value: ScenePreferences, storage?: Pick<Storage,'setItem'>): void {
  try { (storage ?? window.localStorage).setItem(key,JSON.stringify(value)); }
  catch { /* Keep using the session choice in private browsing. */ }
}

/** Freeze the scenery clock in place. Command time, boarding, losses and
 * the server's movement samples always run on the original timeline. */
export class ScenePlayback {
  private pausedAt = 0;
  private offset = 0;
  private still = false;
  private rich = true;
  get reduced() { return this.still; }
  get particles() { return this.rich; }
  get rain() { return this.rich && !this.still; }

  configure(value: ScenePreferences, systemReduced: boolean, elapsed: number) {
    const pause = value.motion === 'system' ? systemReduced : value.motion === 'reduced';
    if (pause && !this.still) this.pausedAt = elapsed;
    if (!pause && this.still) this.offset += elapsed - this.pausedAt;
    this.still = pause;
    this.rich = value.effects === 'full';
  }

  ambient(elapsed: number) { return (this.still ? this.pausedAt : elapsed) - this.offset; }
}
