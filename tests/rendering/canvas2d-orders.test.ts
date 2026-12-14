import { describe, expect, it, vi } from 'vitest';
import type { MapView } from '../../src/rendering/canvas2d/map-view';
import { UnitMap } from '../../src/rendering/canvas2d/units';

const world = { width: 300, height: 150, wrapX: true, overlapX: 0 };
const view = {
  width: 100, height: 100, scale: 1, copies: [-300, 0],
  point: (x: number, z: number) => [x, z],
} as unknown as MapView;

function context() {
  const calls = {
    beginPath: vi.fn(), setLineDash: vi.fn(), closePath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
    fill: vi.fn(), save: vi.fn(), restore: vi.fn(),
  };
  return { calls, ctx: calls as unknown as CanvasRenderingContext2D };
}

describe('Canvas 2D order overlays', () => {
  it('draws the provided route chevron wings once, including at the map seam', () => {
    const units = new UnitMap(world);
    units.setRoutes(new Float32Array([
      298, 20, 302, 20, 0, 0, 0, 0,
      296, 18, 302, 20, 0, 1, 0, 1,
      296, 22, 302, 20, 0, 1, 0, 1,
      20, 20, 25, 30, 1, 0.45, 0, 3,
    ]), 4);
    const { calls, ctx } = context();
    units.draw(ctx, view, 5_500, 0, true);
    expect(calls.lineTo.mock.calls).toEqual([[2, 20], [2, 20], [2, 20], [25, 30]]);
    expect(calls.stroke).toHaveBeenCalledTimes(8);
  });

  it('clears the route while following up close and keeps queued orders distinct', () => {
    const units = new UnitMap(world);
    units.setRoutes(new Float32Array([8,20,90,20,0,-1,0,3]), 1);
    const { calls, ctx } = context();
    units.draw(ctx, view, 90, 0, true, true);
    expect(calls.stroke).not.toHaveBeenCalled();
    units.draw(ctx, view, 400, 0, true, true);
    expect(calls.setLineDash.mock.calls).toEqual([[[3,9]], [[]]]);
  });

  it('displays and clears the artillery arrow at strategic zoom', () => {
    const units = new UnitMap(world);
    const targets = new Float32Array([298, 10, 328, 10, 1, 0, 0, 0]);
    units.setArtilleryTargets(targets, 1);
    const { calls, ctx } = context();
    units.draw(ctx, view, 6_000, 0, true);
    expect(calls.moveTo).toHaveBeenCalledWith(28, 10);
    expect(calls.fill).toHaveBeenCalledOnce();
    units.draw(ctx, view, 6_000, 0, false);
    units.setArtilleryTargets(targets, 0);
    units.draw(ctx, view, 6_000, 0, true);
    expect(calls.fill).toHaveBeenCalledOnce();
  });
});
