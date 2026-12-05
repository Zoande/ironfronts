import { describe, expect, it, vi } from 'vitest';
import { ArmyOverlays } from '../../src/rendering/army-overlays';

describe('idle combat-effect GPU uploads', () => {
  it('does not upload buffers for repeated frames without visible effects', () => {
    const writeBuffer = vi.fn();
    const effects = { count: 0, buffer: {}, params: {} };
    const layer = {
      device: { queue: { writeBuffer } },
      combatEffects: effects,
    } as unknown as ArmyOverlays;
    const set = (count: number): void => {
      ArmyOverlays.prototype.setCombatEffects.call(layer, new Float32Array(24), count);
    };

    set(0);
    set(0);
    expect(writeBuffer).not.toHaveBeenCalled();

    set(1);
    expect(writeBuffer).toHaveBeenCalledTimes(2);
    expect(effects.count).toBe(1);

    set(0);
    expect(writeBuffer).toHaveBeenCalledTimes(3);
    expect(effects.count).toBe(0);
    set(0);
    set(0);
    expect(writeBuffer).toHaveBeenCalledTimes(3);
  });

  it('does not write when the GPU effect layer has not been initialized', () => {
    const writeBuffer = vi.fn();
    const layer = { device: { queue: { writeBuffer } } } as unknown as ArmyOverlays;
    ArmyOverlays.prototype.setCombatEffects.call(layer, new Float32Array(0), 0);
    expect(writeBuffer).not.toHaveBeenCalled();
  });
});
