import { afterEach, expect, it, vi } from 'vitest';
import { beginWorldFrame, submitWorldFrame } from '../../src/rendering/renderer-frame';
import { SceneResolve, resolveMode } from '../../src/rendering/scene-resolve';

afterEach(() => vi.unstubAllGlobals());

it('keeps low and inspection modes direct and scales down before the strategic map', () => {
  expect(resolveMode('low', 25, 0)).toEqual('direct');
  expect(resolveMode('ultra', 3110, 0)).toEqual('direct');
  expect(resolveMode('high', 500, 7)).toEqual('direct');
  expect(resolveMode('medium', 25, 0)).toEqual('edges');
  expect(resolveMode('high', 1380, 0)).toEqual('edges');
  expect(resolveMode('high', 90, 0)).toEqual('light');
});

function harness() {
  vi.stubGlobal('GPUShaderStage', { FRAGMENT: 2 });
  vi.stubGlobal('GPUTextureUsage', { RENDER_ATTACHMENT: 16, TEXTURE_BINDING: 4 });
  const image = (name: string) => ({ name, createView: () => ({ name }), destroy: vi.fn(), width: 901, height: 539 });
  const depth=image('depth') as unknown as GPUTexture;
  const screen=image('screen');
  const textures: ReturnType<typeof image>[] = [];
  const begin = vi.fn((_options: GPURenderPassDescriptor) => ({
    setPipeline: vi.fn(), setBindGroup: vi.fn(), draw: vi.fn(), end: vi.fn(),
  }));
  const device = {
    createBindGroupLayout: vi.fn(), createPipelineLayout: vi.fn(), createSampler: vi.fn(),
    createShaderModule: vi.fn(), createRenderPipeline: (p: GPURenderPipelineDescriptor) => p,
    createCommandEncoder: () => ({ beginRenderPass: begin, finish: vi.fn() }), queue: { submit: vi.fn() },
    createTexture: vi.fn(({ label }) => { const t=image(label); textures.push(t); return t; }), createBindGroup: vi.fn(),
  } as unknown as GPUDevice;
  const context = { getCurrentTexture: vi.fn(() => screen) } as unknown as GPUCanvasContext;
  const resolve = new SceneResolve(device,'bgra8unorm',{} as GPUBuffer);
  return { image, depth, device, resolve, context, textures, begin };
}

it('allocates only on demand, rounds up the light buffer and rebinds replaced depth textures', () => {
  const { depth, resolve, image, device, textures }=harness();
  expect(resolve.prepare('direct',depth)).toBeUndefined();
  expect(textures).toHaveLength(0);
  const scene=resolve.prepare('edges',depth);
  expect(textures).toHaveLength(1);
  expect(resolve.prepare('light',depth)).toBe(scene);
  expect(device.createTexture).toHaveBeenLastCalledWith(expect.objectContaining({ size:[451,270] }));
  expect(resolve.prepare('light',depth)).toBe(scene);
  expect(textures).toHaveLength(2);
  const other=image('other') as unknown as GPUTexture;
  expect(resolve.prepare('edges',other)).not.toBe(scene);
  expect(textures).toHaveLength(3);
  resolve.dispose();
  for (const texture of textures) expect(texture.destroy).toHaveBeenCalledOnce();
  expect(other.destroy).not.toHaveBeenCalled();
});

it('keeps annotations outside the filter, preserves depth and brackets all passes with one timestamp pair', () => {
  const { depth, device, resolve, context, begin }=harness();
  const query={} as GPUQuerySet;
  const frame=beginWorldFrame(device,context,depth,[0,0,0],query,undefined,resolve.prepare('light',depth));
  expect(resolve.finish('light',frame,context)).toBe(2);
  submitWorldFrame(device,frame);
  expect(context.getCurrentTexture).toHaveBeenCalledOnce();
  const passes=begin.mock.calls.map(([p])=>p);
  expect(passes.map(p=>p.label)).toEqual(['world render pass','campaign localLight','campaign compose','map annotations']);
  expect(passes[0].timestampWrites?.beginningOfPassWriteIndex).toBe(0);
  expect(passes[0].timestampWrites?.endOfPassWriteIndex).toBeUndefined();
  expect(passes[3].timestampWrites?.endOfPassWriteIndex).toBe(1);
  expect(passes[3].depthStencilAttachment?.depthLoadOp).toBe('load');
  for(const { value } of begin.mock.results) expect(value.end).toHaveBeenCalledOnce();
});
