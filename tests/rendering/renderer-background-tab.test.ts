import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorldRenderer } from '../../src/rendering/renderer';

const rendererSource = readFileSync(path.join(process.cwd(), 'src/rendering/renderer.ts'), 'utf8');

afterEach(() => vi.unstubAllGlobals());

describe('background-tab render suspension', () => {
  it('does not reschedule rendering while the tab is hidden', () => {
    const frameStart = rendererSource.indexOf('private frame = (time: number)');
    const body = rendererSource.slice(frameStart, frameStart + 440);
    expect(body).toContain('if (this.renderingSuspended) return;');
    expect(body.indexOf('if (this.renderingSuspended)')).toBeLessThan(body.indexOf('const frameStarted'));
    // No browser wakeups while hidden; visibilitychange explicitly schedules the restart.
    const handler = rendererSource.slice(rendererSource.indexOf('private onVisibilityChange'), frameStart);
    expect(handler).toContain('cancelAnimationFrame(this.frameHandle)');
    expect(handler).toContain('this.frameHandle = requestAnimationFrame(this.frame)');
    expect(handler).toContain('this.previousTime = performance.now()');
  });

  it('registers the listener with the interaction AbortController for cleanup', () => {
    const attach = rendererSource.slice(rendererSource.indexOf('private attachRuntimeBindings'),
      rendererSource.indexOf('private detachRuntimeBindings'));
    expect(attach).toMatch(/visibilitychange[\s\S]{0,120}signal: this\.interactionAbort\.signal/);
  });

  it('skips expensive HUD and clock polling while hidden, then catches up on return', () => {
    const presentation = readFileSync(path.join(process.cwd(), 'src/app/session-presentation.ts'), 'utf8');
    const hudStart = presentation.indexOf('const hudTimer = window.setInterval(');
    const hud = presentation.slice(hudStart, presentation.indexOf('}, 400);', hudStart));
    expect(hud).toMatch(/if \(document\.hidden\) return;/);
    expect(hud).toContain('presentation.syncArmyMarkers()');
    const clockStart = presentation.indexOf('const updateCivilClock =');
    const clock = presentation.slice(clockStart, presentation.indexOf('const civilClockTimer =', clockStart));
    expect(clock).toContain('if (document.hidden) return;');
    const resume = presentation.slice(presentation.indexOf("document.addEventListener('visibilitychange'"));
    expect(resume).toContain('syncDiplomaticRelations()');
    expect(resume).toContain('syncDiplomacyView(session)');
    expect(resume).toContain('updateCivilClock()');
  });

  it('uses a ResizeObserver instead of forcing a canvas layout read on every frame', () => {
    const frame = rendererSource.slice(rendererSource.indexOf('private frame = (time: number)'),
      rendererSource.indexOf('private updateUniforms():'));
    const attach = rendererSource.slice(rendererSource.indexOf('private attachRuntimeBindings'),
      rendererSource.indexOf('private detachRuntimeBindings'));
    const quality = rendererSource.slice(rendererSource.indexOf('setQuality(level: QualityLevel)'),
      rendererSource.indexOf('private ensureLive()'));
    expect(frame).not.toContain('this.resize()');
    expect(attach).toContain('this.resizeObserver.observe(this.canvas)');
    expect(quality).toContain('this.resize()');
  });

  it('cancels the queued callback on hide and starts exactly one callback on resume', () => {
    const page = { hidden: false };
    const pending = new Map<number, FrameRequestCallback>();
    const cancel = vi.fn((id: number) => { pending.delete(id); });
    let nextId = 0;
    vi.stubGlobal('document', page);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pending.set(++nextId, callback);
      return nextId;
    });
    vi.stubGlobal('cancelAnimationFrame', cancel);
    const renderer = new WorldRenderer({} as HTMLCanvasElement);
    Reflect.set(renderer, 'initialized', true);
    vi.spyOn(renderer as unknown as { attachRuntimeBindings(): void }, 'attachRuntimeBindings')
      .mockImplementation(() => { Reflect.set(renderer, 'renderingSuspended', page.hidden); });
    vi.spyOn(renderer as unknown as { detachRuntimeBindings(): void }, 'detachRuntimeBindings')
      .mockImplementation(() => undefined);
    const visibilityChanged = Reflect.get(renderer, 'onVisibilityChange') as () => void;

    renderer.start();
    expect(pending.size).toBe(1);
    page.hidden = true;
    visibilityChanged();
    expect(pending.size).toBe(0);
    expect(cancel).toHaveBeenCalledTimes(1);

    // Repeated visibility events cannot create two rendering loops.
    page.hidden = false;
    visibilityChanged();
    visibilityChanged();
    expect(pending.size).toBe(1);
    renderer.stop();
    expect(pending.size).toBe(0);
  });

  it('does not start a hidden renderer until the page becomes visible', () => {
    const page = { hidden: true };
    const request = vi.fn(() => 1);
    vi.stubGlobal('document', page);
    vi.stubGlobal('requestAnimationFrame', request);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const renderer = new WorldRenderer({} as HTMLCanvasElement);
    Reflect.set(renderer, 'initialized', true);
    vi.spyOn(renderer as unknown as { attachRuntimeBindings(): void }, 'attachRuntimeBindings')
      .mockImplementation(() => { Reflect.set(renderer, 'renderingSuspended', page.hidden); });
    vi.spyOn(renderer as unknown as { detachRuntimeBindings(): void }, 'detachRuntimeBindings')
      .mockImplementation(() => undefined);
    renderer.start();
    expect(request).not.toHaveBeenCalled();
    page.hidden = false;
    (Reflect.get(renderer, 'onVisibilityChange') as () => void)();
    expect(request).toHaveBeenCalledTimes(1);
    renderer.stop();
  });
});
