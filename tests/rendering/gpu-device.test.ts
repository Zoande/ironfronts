import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestWebGpuDevice } from '../../src/rendering/gpu-device';

afterEach(() => vi.useRealTimers());

describe('WebGPU device negotiation', () => {
  it('uses the OS/browser default adapter without waking a dedicated GPU unnecessarily', async () => {
    const device = {};
    const requestDevice = vi.fn().mockResolvedValue(device);
    const requestAdapter = vi.fn().mockResolvedValue({ features: new Set(), requestDevice });
    await expect(requestWebGpuDevice({ requestAdapter } as unknown as GPU)).resolves.toBe(device);
    expect(requestAdapter).toHaveBeenCalledExactlyOnceWith();
  });

  it.each(['low-power', 'high-performance'] as const)(
    'passes an explicit %s hint only when selected', async (preference) => {
      const device = {};
      const requestAdapter = vi.fn().mockResolvedValue({
        features: new Set(), requestDevice: vi.fn().mockResolvedValue(device),
      });
      await expect(requestWebGpuDevice({ requestAdapter } as unknown as GPU, preference))
        .resolves.toBe(device);
      expect(requestAdapter).toHaveBeenCalledExactlyOnceWith({ powerPreference: preference });
    },
  );

  it('falls back to the default adapter if the preferred adapter is unavailable', async () => {
    const device = {};
    const requestDevice = vi.fn().mockResolvedValue(device);
    const requestAdapter = vi.fn().mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ features: new Set(), requestDevice });
    await expect(requestWebGpuDevice({ requestAdapter } as unknown as GPU, 'low-power')).resolves.toBe(device);
    expect(requestAdapter).toHaveBeenNthCalledWith(1, { powerPreference: 'low-power' });
    expect(requestAdapter).toHaveBeenNthCalledWith(2);
  });

  it('uses a fallback adapter when there is no default adapter', async () => {
    const device = {};
    const requestDevice = vi.fn().mockResolvedValue(device);
    const requestAdapter = vi.fn().mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ features: new Set(), requestDevice });
    await expect(requestWebGpuDevice({ requestAdapter } as unknown as GPU)).resolves.toBe(device);
    expect(requestAdapter).toHaveBeenNthCalledWith(1);
    expect(requestAdapter).toHaveBeenNthCalledWith(2, { forceFallbackAdapter: true });
  });

  it('reserves the high-performance adapter hint for Ultra quality', () => {
    const renderer = readFileSync(new URL('../../src/rendering/renderer.ts', import.meta.url), 'utf8');
    expect(renderer).toContain("this.quality === 'ultra'");
    expect(renderer).toContain("'high-performance'");
    expect(renderer).toContain("this.quality === 'low' || this.quality === 'medium' ? 'low-power' : undefined");
    expect(renderer).toContain('requestWebGpuDevice(gpu, preference)');
  });

  it('retries without optional timing support when the timing device request fails', async () => {
    const device = {};
    const requestDevice = vi.fn().mockRejectedValueOnce(new Error('unsupported feature')).mockResolvedValueOnce(device);
    const gpu = {
      requestAdapter: async () => ({ features: new Set(['timestamp-query']), requestDevice }),
    } as unknown as GPU;
    await expect(requestWebGpuDevice(gpu)).resolves.toBe(device);
    expect(requestDevice).toHaveBeenNthCalledWith(1, { requiredFeatures: ['timestamp-query'] });
    expect(requestDevice).toHaveBeenNthCalledWith(2);
  });

  it('bounds startup time and destroys a device that arrives after the timeout', async () => {
    vi.useFakeTimers();
    const device = { destroy: vi.fn() };
    let finish!: (value: typeof device) => void;
    const gpu = {
      requestAdapter: async () => ({
        features: new Set(),
        requestDevice: () => new Promise<typeof device>((resolve) => { finish = resolve; }),
      }),
    } as unknown as GPU;
    const failed = expect(requestWebGpuDevice(gpu)).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(4_000);
    await failed;
    finish(device);
    await Promise.resolve();
    expect(device.destroy).toHaveBeenCalledOnce();
  });
});
