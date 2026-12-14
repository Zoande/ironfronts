import { afterEach, describe, expect, it, vi } from 'vitest';
import { StrategyCamera } from '../../src/rendering/camera';

class TestCanvas extends EventTarget {
  getBoundingClientRect(): DOMRect {
    return { left: 0, top: 0, width: 400, height: 300 } as DOMRect;
  }

  setPointerCapture(): void {}
}

function pointerEvent(
  type: string,
  pointerId: number,
  clientX: number,
  clientY: number,
  pointerType = 'touch',
): PointerEvent {
  const event = new Event(type, { cancelable: true });
  Object.defineProperties(event, {
    button: { value: 0 },
    clientX: { value: clientX },
    clientY: { value: clientY },
    pointerId: { value: pointerId },
    pointerType: { value: pointerType },
  });
  return event as PointerEvent;
}

function createHarness(): { camera: StrategyCamera; canvas: TestCanvas; viewport: EventTarget } {
  const viewport = new EventTarget();
  vi.stubGlobal('window', viewport);
  const canvas = new TestCanvas();
  const camera = new StrategyCamera();
  camera.configureWorld(2_000, 1_000);
  camera.resize(400, 300);
  camera.attach(canvas as unknown as HTMLCanvasElement);
  return { camera, canvas, viewport };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('touch camera controls', () => {
  it('allows the close army LOD while maintaining terrain clearance', () => {
    const {camera}=createHarness();
    camera.pitch=.78;
    camera.zoomAtViewportCenter(.001);
    expect(camera.distance).toBeLessThan(180);
    expect(camera.position[1]).toBeGreaterThanOrEqual(79.99);
    camera.detach();
  });
  it('pans the map with one finger', () => {
    const { camera, canvas, viewport } = createHarness();
    const startX = camera.target[0];

    canvas.dispatchEvent(pointerEvent('pointerdown', 1, 120, 140));
    viewport.dispatchEvent(pointerEvent('pointermove', 1, 170, 140));
    viewport.dispatchEvent(pointerEvent('pointerup', 1, 170, 140));

    expect(camera.target[0]).toBeLessThan(startX);
    camera.detach();
  });

  it('zooms around a two-finger pinch while allowing the pinch center to move', () => {
    const { camera, canvas, viewport } = createHarness();
    const startDistance = camera.distance;
    const startX = camera.target[0];

    canvas.dispatchEvent(pointerEvent('pointerdown', 1, 100, 140));
    canvas.dispatchEvent(pointerEvent('pointerdown', 2, 200, 140));
    viewport.dispatchEvent(pointerEvent('pointermove', 2, 250, 140));

    expect(camera.distance).toBeLessThan(startDistance);
    expect(camera.target[0]).not.toBe(startX);
    camera.detach();
  });
});

describe('mouse camera controls', () => {
  it('pans the orthographic map and leaves yaw unchanged on a left drag', () => {
    const { camera, canvas, viewport } = createHarness();
    camera.pitch = 1.45;
    camera.useOrthographicMap();
    const [x, , z] = camera.target;
    const yaw = camera.yaw;

    canvas.dispatchEvent(pointerEvent('pointerdown', 7, 120, 140, 'mouse'));
    viewport.dispatchEvent(pointerEvent('pointermove', 7, 170, 140, 'mouse'));
    viewport.dispatchEvent(pointerEvent('pointerup', 7, 170, 140, 'mouse'));

    expect(camera.target[0]).toBeLessThan(x);
    expect(camera.target[2]).toBeCloseTo(z);
    expect(camera.yaw).toBe(yaw);
    camera.detach();
  });

  it('updates camera matrices during a perspective orbit before pointer-up', () => {
    const { camera, canvas, viewport } = createHarness();
    const revision = camera.revision;

    canvas.dispatchEvent(pointerEvent('pointerdown', 7, 120, 140, 'mouse'));
    viewport.dispatchEvent(pointerEvent('pointermove', 7, 170, 140, 'mouse'));

    expect(camera.revision).toBeGreaterThan(revision);
    viewport.dispatchEvent(pointerEvent('pointerup', 7, 170, 140, 'mouse'));
    camera.detach();
  });
});

it('consumes a map touch once even if the order opens a control under the finger',async()=>{
  const { WorldRenderer }=await import('../../src/rendering/renderer');
  const viewport=new EventTarget();
  vi.stubGlobal('window',viewport);
  const canvas=new TestCanvas();
  const r=new WorldRenderer(canvas as unknown as HTMLCanvasElement,undefined,'medium');
  const controller=new AbortController();
  const order=vi.fn(()=>true);
  Reflect.set(r,'onMapClick',order);
  Reflect.get(r,'attachInteraction').call(r,controller.signal);
  const down=pointerEvent('pointerdown',1,64,284);
  Object.defineProperty(down,'isPrimary',{value:true});
  canvas.dispatchEvent(down);
  viewport.dispatchEvent(pointerEvent('pointerup',1,64,284));
  expect(order).toHaveBeenCalledTimes(1);
  const touch=new Event('touchend',{cancelable:true});
  canvas.dispatchEvent(touch);
  expect(touch.defaultPrevented).toBe(true);
  controller.abort();
  expect(canvas.dispatchEvent(new Event('touchend',{cancelable:true}))).toBe(true);
});
