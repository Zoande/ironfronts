import type { FrameRateCap } from '../graphics/quality';

/** Preserve a stable wall-clock cadence across 60/90/120/144/165/240 Hz
 * requestAnimationFrame streams. Comparing only to the last rendered frame
 * systematically undershoots the cap on non-divisible display refresh rates
 * (e.g. 48 FPS on 144 Hz when asked for 60) and may half-rate on 60 Hz
 * because timestamps jitter just below the exact 16.666…ms boundary.
 */
export class FramePacer {
  private nextDeadline: number | undefined;
  private cap: FrameRateCap = 0;
  /** A sub-millisecond tolerance avoids missing a v-sync due to timestamp
   * rounding without ever requesting an additional rAF callback. */
  private static readonly EARLY_TOLERANCE_MS = 0.25;

  setCap(cap: FrameRateCap): void {
    if (this.cap === cap) return;
    this.cap = cap;
    this.reset();
  }

  reset(): void {
    this.nextDeadline = undefined;
  }

  shouldRender(time: number): boolean {
    if (this.cap === 0) return true;
    const interval = 1_000 / this.cap;
    if (this.nextDeadline === undefined) {
      this.nextDeadline = time + interval;
      return true;
    }
    if (time + FramePacer.EARLY_TOLERANCE_MS < this.nextDeadline) return false;
    // Advance from the *scheduled* deadline, not the last painted timestamp.
    // If the tab stalled, skip missed deadlines instead of trying to catch up.
    this.nextDeadline += (Math.max(0, Math.floor((time - this.nextDeadline) / interval)) + 1) * interval;
    return true;
  }
}
