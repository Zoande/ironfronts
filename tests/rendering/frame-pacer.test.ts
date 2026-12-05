import { describe, expect, it } from 'vitest';
import { FramePacer } from '../../src/rendering/frame-pacer';
import type { FrameRateCap } from '../../src/graphics/quality';

function simulate(refreshHz: number, cap: FrameRateCap, seconds = 4): number {
  const pacer = new FramePacer();
  pacer.setCap(cap);
  let rendered = 0;
  for (let frame = 1; frame <= refreshHz * seconds; frame++) {
    // Deliberately include sub-millisecond browser timestamp jitter.
    const jitter = frame % 2 ? -0.02 : 0.02;
    if (pacer.shouldRender(frame * 1_000 / refreshHz + jitter)) rendered++;
  }
  return rendered / seconds;
}

describe('frame cap pacing on high refresh displays', () => {
  it.each([60, 75, 90, 120, 144, 165, 240])(
    'delivers approximately 60 FPS without systematic under-run on %d Hz',
    (refreshHz) => {
      expect(simulate(refreshHz, 60)).toBeGreaterThanOrEqual(59);
      expect(simulate(refreshHz, 60)).toBeLessThanOrEqual(60.25);
    },
  );

  it.each([60, 75, 90, 120, 144, 165, 240])(
    'delivers approximately 30 FPS in battery mode on %d Hz',
    (refreshHz) => {
      expect(simulate(refreshHz, 30)).toBeGreaterThanOrEqual(29);
      expect(simulate(refreshHz, 30)).toBeLessThanOrEqual(30.25);
    },
  );

  it('does not impose a cap when uncapped is selected', () => {
    expect(simulate(144, 0)).toBe(144);
  });

  it('resets deadlines after returning from a long background interval', () => {
    const pacer = new FramePacer();
    pacer.setCap(60);
    expect(pacer.shouldRender(0)).toBe(true);
    expect(pacer.shouldRender(4)).toBe(false);
    pacer.reset();
    expect(pacer.shouldRender(20_000)).toBe(true);
    expect(pacer.shouldRender(20_003)).toBe(false);
    expect(pacer.shouldRender(20_017)).toBe(true);
  });

  it('skips missed frames after a long main-thread pause instead of bursting', () => {
    const pacer = new FramePacer();
    pacer.setCap(60);
    expect(pacer.shouldRender(0)).toBe(true);
    expect(pacer.shouldRender(1_000)).toBe(true);
    expect(pacer.shouldRender(1_003)).toBe(false);
    expect(pacer.shouldRender(1_018)).toBe(true);
  });

  it('applies cap changes immediately without waiting for a stale deadline', () => {
    const pacer = new FramePacer();
    pacer.setCap(30);
    expect(pacer.shouldRender(0)).toBe(true);
    expect(pacer.shouldRender(18)).toBe(false);
    pacer.setCap(60);
    expect(pacer.shouldRender(19)).toBe(true);
    pacer.setCap(0);
    expect(pacer.shouldRender(20)).toBe(true);
  });
});
