import type { QualityLevel } from '../graphics/quality';
import { resolveShader } from '../shaders/resolve';
import type { WorldFrame } from './renderer-frame';

export type ResolveMode = 'direct' | 'edges' | 'light';
export function resolveMode(level: QualityLevel, distance: number, debug: number): ResolveMode {
  if (level === 'low' || debug !== 0 || distance > 3100) return 'direct';
  return level === 'medium' || distance >= 1350 ? 'edges' : 'light';
}

/** The terrain and moving world share a depth buffer and one present.
 * Lighting is half resolution, edge coverage is full resolution. The map
 * overlay loads the original depth and goes directly to the swap chain. */
export class SceneResolve {
  private scene?: GPUTexture;
  private light?: GPUTexture;
  private depth?: GPUTexture;
  private image?: GPUTextureView;
  private glow?: GPUTextureView;
  private readonly viewLayout: GPUBindGroupLayout;
  private readonly glowLayout: GPUBindGroupLayout;
  private readonly sampler: GPUSampler;
  private readonly edges: GPURenderPipeline;
  private readonly compose: GPURenderPipeline;
  private readonly illumination: GPURenderPipeline;
  private viewGroup!: GPUBindGroup;
  private glowGroup!: GPUBindGroup;

  constructor(private device: GPUDevice, private format: GPUTextureFormat, private uniforms: GPUBuffer) {
    const visibility = GPUShaderStage.FRAGMENT;
    this.viewLayout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility, buffer: { type: 'uniform' } },
      { binding: 1, visibility, texture: {} },
      { binding: 2, visibility, texture: { sampleType: 'depth' } },
      { binding: 3, visibility, sampler: { type: 'filtering' } },
    ] });
    this.glowLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility, texture: {} }] });
    this.sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
    const module = device.createShaderModule({ label: 'campaign lighting and edge resolve', code: resolveShader });
    const pipeline = (entryPoint: string, composite = false) => device.createRenderPipeline({
      label: 'campaign ' + entryPoint,
      layout: device.createPipelineLayout({ bindGroupLayouts: composite ? [this.viewLayout, this.glowLayout] : [this.viewLayout] }),
      vertex: { module, entryPoint: 'screenVertex' },
      fragment: { module, entryPoint, targets: [{ format }] },
    });
    this.edges = pipeline('edges');
    this.illumination = pipeline('localLight');
    this.compose = pipeline('compose', true);
  }

  prepare(mode: ResolveMode, depth: GPUTexture): GPUTextureView | undefined {
    if (depth !== this.depth) this.dispose();
    if (mode === 'direct') return;
    const { device, format } = this;
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    if (!this.scene) {
      this.depth = depth;
      this.scene = device.createTexture({ label: 'campaign color', format, usage, size: [depth.width, depth.height] });
      this.image = this.scene.createView();
      this.viewGroup = device.createBindGroup({ layout: this.viewLayout, entries: [
        { binding: 0, resource: { buffer: this.uniforms } }, { binding: 1, resource: this.image },
        { binding: 2, resource: depth.createView() }, { binding: 3, resource: this.sampler },
      ] });
    }
    if (mode === 'light' && !this.light) {
      this.light = device.createTexture({ label: 'local illumination', format, usage,
        size: [Math.ceil(depth.width / 2), Math.ceil(depth.height / 2)] });
      this.glow = this.light.createView();
      this.glowGroup = device.createBindGroup({ layout: this.glowLayout, entries: [{ binding: 0, resource: this.glow }] });
    }
    return this.image;
  }

  finish(mode: ResolveMode, frame: WorldFrame, context: GPUCanvasContext): number {
    if (mode === 'direct') return 0;
    frame.pass.end();
    const screen = context.getCurrentTexture().createView();
    if (mode === 'light') this.draw(frame.encoder, this.glow!, this.illumination);
    this.draw(frame.encoder, screen, mode === 'light' ? this.compose : this.edges);
    frame.pass = frame.encoder.beginRenderPass({
      label: 'map annotations',
      colorAttachments: [{ view: screen, loadOp: 'load', storeOp: 'store' }],
      depthStencilAttachment: { view: this.depth!.createView(), depthLoadOp: 'load', depthStoreOp: 'discard' },
      timestampWrites: frame.timestampQuerySet ? { querySet: frame.timestampQuerySet, endOfPassWriteIndex: 1 } : undefined,
    });
    return mode === 'light' ? 2 : 1;
  }

  private draw(encoder: GPUCommandEncoder, view: GPUTextureView, pipeline: GPURenderPipeline): void {
    const pass = encoder.beginRenderPass({ label: pipeline.label, colorAttachments: [
      { view, loadOp: 'clear', clearValue: [0,0,0,1], storeOp: 'store' },
    ] });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, this.viewGroup);
    if (pipeline === this.compose) pass.setBindGroup(1, this.glowGroup);
    pass.draw(3);
    pass.end();
  }

  dispose(): void {
    this.scene?.destroy();
    this.light?.destroy();
    this.image = this.glow = this.depth = this.scene = this.light = undefined;
  }
}
