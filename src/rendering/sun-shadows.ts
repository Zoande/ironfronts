import { mat4, vec3 } from 'gl-matrix';
import type { QualityLevel } from '../graphics/quality';
import type { StrategyCamera } from './camera';
import { extractFrustumPlanes } from './visibility';
import { FRAME_UNIFORM_BYTES } from './frame-uniforms';

/**
 * One local, texel-stabilised sun map. Reuse the main pass's deformed
 * vertices, instance IDs, skin palettes and visibility. Shadow resources
 * never retain the identity or location of an actor across frame boundaries.
 */
const SIZE = { low: 1, medium: 1024, high: 2048, ultra: 3072 };
const DEPTH_FORMAT: GPUTextureFormat = 'depth24plus';

export interface SunPipelines {
  terrain: GPURenderPipeline;
  infrastructure: GPURenderPipeline;
  props: GPURenderPipeline;
  armyModels: GPURenderPipeline;
  landModels: GPURenderPipeline;
}

export function sunProjection(target: ArrayLike<number>, direction: ArrayLike<number>, span: number, resolution: number): mat4 {
  const view = mat4.create(), projection = mat4.create();
  const centre = vec3.fromValues(target[0], target[1], target[2]);
  const sun = vec3.fromValues(direction[0], Math.max(0.14, direction[1]), direction[2]);
  vec3.normalize(sun, sun);
  const reach = 200 + span;
  const eye = vec3.scaleAndAdd(vec3.create(), centre, sun, reach);
  mat4.lookAt(view, eye, centre, [0, 0, 1]);
  // Stabilise the light-space translation, not the eye in world coordinates.
  const texel = span / resolution;
  view[12] = Math.round(view[12] / texel) * texel;
  view[13] = Math.round(view[13] / texel) * texel;
  const h = span / 2;
  mat4.orthoZO(projection, -h, h, -h, h, 0.1, reach * 2);
  return mat4.multiply(projection, projection, view);
}

export class SunShadows {
  private depth!: GPUTexture;
  private readonly neutral: GPUTexture;
  private readonly comparison: GPUSampler;
  private readonly transform: GPUBuffer;
  private readonly frame: GPUBuffer;
  private readonly settings = new Float32Array(20);
  private readonly frameValues = new Float32Array(FRAME_UNIFORM_BYTES / 4);
  private size = 0;
  active = false;
  readonly planes = new Float32Array(24);
  visibilityRevision = 0;
  private cameraRevision = -1;
  private direction = new Float32Array(3);
  world!: GPUBindGroup;
  readonly casters: GPUBindGroup;

  constructor(
    private readonly device: GPUDevice, private readonly layout: GPUBindGroupLayout,
    private readonly resources: GPUBindGroupEntry[], quality: QualityLevel,
  ) {
    this.neutral = this.createDepth(1);
    this.comparison = device.createSampler({ compare: 'less-equal', minFilter: 'linear', magFilter: 'linear' });
    this.transform = device.createBuffer({
      label: 'sun projection and sampling', size: this.settings.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.frame = device.createBuffer({
      label: 'sun view frame', size: FRAME_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    // WebGPU disallows binding the same texture as both attachment and
    // sampled resource, even when the fragment entry point never reads it.
    this.casters = this.bind(this.neutral, true);
    this.resize(quality);
  }

  resize(quality: QualityLevel): void {
    const size = Math.min(SIZE[quality], this.device.limits.maxTextureDimension2D);
    if (this.size === size) return;
    this.size = size;
    this.depth?.destroy();
    this.depth = this.createDepth(size);
    this.world = this.bind(this.depth, false);
  }

  update(camera: StrategyCamera, uniforms: Float32Array, debugView: number): void {
    const distance = camera.distance;
    const elevation = uniforms[37];
    const fade = Math.max(0, Math.min(1, (1100 - distance) / 370)) * Math.min(1, Math.max(0, (elevation - 0.03) / 0.21));
    this.active = this.size > 1 && fade > 0 && debugView === 0;
    this.settings[16] = this.active ? fade : 0;
    if (this.active) {
      const aspect = camera.viewportWidth / camera.viewportHeight;
      const span = 22 + distance * Math.max(1.68, Math.min(2.44, aspect * 1.03));
      const projection = sunProjection(camera.target, uniforms.subarray(36, 39), span, this.size);
      // Project each frame. Retain the caster lists for small solar motion,
      // with a margin on the clip planes outside the soft shadow-map edge.
      if (this.cameraRevision !== camera.revision || this.direction.some((d,i)=>Math.abs(uniforms[36+i]-d)>.008)) {
        this.cameraRevision = camera.revision;
        this.direction.set(uniforms.subarray(36,39));
        extractFrustumPlanes(projection, this.planes);
        for (let i=3;i<24;i+=4) this.planes[i] += 3+span*.021;
        this.visibilityRevision++;
      }
      this.settings.set(projection);
      this.settings[17] = 1 / this.size;
      this.settings[18] = span / this.size;
      this.settings[19] = 1 / ((span + 200) * 2);
      this.frameValues.set(uniforms);
      this.frameValues.set(projection);
      this.device.queue.writeBuffer(this.frame, 0, this.frameValues);
    }
    this.device.queue.writeBuffer(this.transform, 0, this.settings);
  }

  draw(encoder: GPUCommandEncoder, paint: (pass: GPURenderPassEncoder) => void): void {
    if (!this.active) return;
    const pass = encoder.beginRenderPass({
      label: 'local campaign sun',
      colorAttachments: [],
      depthStencilAttachment: {
        view: this.depth.createView(), depthClearValue: 1,
        depthLoadOp: 'clear', depthStoreOp: 'store',
      },
    });
    pass.setBindGroup(0, this.casters);
    paint(pass);
    pass.end();
  }

  dispose(): void {
    this.depth.destroy();
    this.neutral.destroy();
    this.transform.destroy();
    this.frame.destroy();
  }

  private createDepth(size: number): GPUTexture {
    return this.device.createTexture({
      label: 'sun depth', size: [size, size], format: DEPTH_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
  }

  private bind(depth: GPUTexture, caster: boolean): GPUBindGroup {
    return this.device.createBindGroup({
      layout: this.layout, label: caster ? 'casters' : 'sunlit world',
      entries: [
        ...this.resources.map(entry => (caster && entry.binding === 0) ? { binding: 0, resource: { buffer: this.frame } } : entry),
        { binding: 9, resource: depth.createView() },
        { binding: 19, resource: this.comparison },
        { binding: 20, resource: { buffer: this.transform } },
      ],
    });
  }
}
