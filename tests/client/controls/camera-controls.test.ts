import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { StrategyCamera } from '../../../src/rendering/camera';

const root = process.cwd();
const camera = readFileSync(path.join(root, 'src/rendering/camera.ts'), 'utf8');
const renderer = readFileSync(path.join(root, 'src/rendering/renderer.ts'), 'utf8');
const main = readFileSync(path.join(root, 'src/app/selection.ts'), 'utf8');

describe('camera + order controls', () => {
  it.each([false, true])('pans with the secondary button without rotating (orthographic %s)', (orthographic) => {
    const pointer = (type: string, x: number, y: number) => Object.assign(new Event(type, { cancelable: true }), {
      pointerType: 'mouse', pointerId: 1, button: 2, clientX: x, clientY: y,
    });
    const canvas = Object.assign(new EventTarget(), {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    });
    const windowEvents = new EventTarget();
    const view = new StrategyCamera();
    if (orthographic) view.useOrthographicMap();
    view.resize(800, 600);
    const target = Array.from(view.target);
    const { yaw, pitch } = view;

    vi.stubGlobal('window', windowEvents);
    try {
      view.attach(canvas as unknown as HTMLCanvasElement);
      canvas.dispatchEvent(pointer('pointerdown', 400, 300));
      windowEvents.dispatchEvent(pointer('pointermove', 455, 330));
      windowEvents.dispatchEvent(pointer('pointerup', 455, 330));
      expect(Array.from(view.target)).not.toEqual(target);
      expect(view.yaw).toBe(yaw);
      expect(view.pitch).toBe(pitch);
      expect(view.isDragging).toBe(false);
    } finally {
      view.detach();
      vi.unstubAllGlobals();
    }
  });

  it('lets the orbit reach both the cinematic horizon and near-top-down pitch', () => {
    expect(camera).toMatch(/clamp\(this\.pitch \+ dy \* [0-9.]+, this\.orthographic \? 0\.85 : 0\.18, 1\.45\)/);
  });

  it('has a deterministic north-up, near-top-down player-start view', () => {
    expect(renderer).toContain('const PLAYER_START_YAW = 0;');
    expect(renderer).toMatch(/const PLAYER_START_PITCH = 1\.4[0-9]?;/);
    expect(renderer).toContain('focusPlayerStart(x: number, z: number, distance: number)');
    // The launch path uses it instead of the angled generic default.
    const session = readFileSync(path.join(root, 'src/app/session-presentation.ts'), 'utf8');
    expect(session).toContain('renderer.focusPlayerStart(x, z, distance)');
    expect(session).not.toMatch(/renderer\.focus\(x, z, distance\)\s*;/);
  });

  it('routes primary clicks to gameplay and keeps the secondary button with the camera', () => {
    expect(renderer).toMatch(/addEventListener\('pointerup'[\s\S]*?event\.button !== 0[\s\S]*?this\.onMapClick\?\.\(/);
    expect(renderer).not.toContain("addEventListener('contextmenu'");
    expect(main).not.toContain('handleMapCommand');
  });
});
