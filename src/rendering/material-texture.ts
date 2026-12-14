import { FOLIAGE_LAYER, FOLIAGE_SIZE, MEADOW_LAYER } from '../shaders/foliage';
import { foliageAtlas } from './scenery/foliage';

// Keep data maps neutral on a failed transfer. RG is signed slope, B is
// the intensity multiplier. Only the tree and farm palette contains colour.
const MATERIAL_NAMES = ['sward', 'scree', 'tree-leaves-light', 'tree-leaves-dark', 'tree-bark',
  'field-divisions', 'setts', 'strata', 'cropland', 'weathering', 'wind-waves', 'whitewater', 'alpine'];
const FALLBACK_COLORS = ['#808080', '#808080', '#4f7d2f', '#183f2b', '#704523',
  '#008040', '#808080', '#808080', '#979741', '#808080', '#808080', '#355b1a', '#808066'];
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

export async function createMaterialTexture(device: GPUDevice): Promise<GPUTexture> {
  return createTextureArray(device, 'campaign material array',
    MATERIAL_NAMES, FALLBACK_COLORS, FOLIAGE_SIZE);
}

async function createTextureArray(
  device: GPUDevice,
  label: string,
  names: string[],
  fallbackColors: string[],
  size: number,
): Promise<GPUTexture> {
  if (names.length !== FOLIAGE_LAYER || fallbackColors.length !== names.length) throw new Error('Canopy and material bindings disagree');
  const mipLevelCount = Math.floor(Math.log2(size)) + 1;
  // Detail maps store display colours and signed data encoded around 0.5.
  const format = 'rgba8unorm';
  const texture = device.createTexture({
    label,
    size: [size, size, MEADOW_LAYER + 1],
    format,
    mipLevelCount,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });

  await Promise.all(names.map(async (name, layer) => {
    let source: ImageBitmap;
    try {
      const response = await fetch(`/textures/${name}.png`);
      if (!response.ok) throw new Error(String(response.status));
      source = await createImageBitmap(await response.blob(), { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' });
    } catch {
      source = await createFallbackMaterial(size, fallbackColors[layer], layer);
    }
    device.queue.copyExternalImageToTexture({ source }, { texture, origin: [0, 0, layer] }, [size, size]);
    source.close();
  }));
  device.queue.writeTexture({ texture, origin:[0,0,FOLIAGE_LAYER] },foliageAtlas(),
    { bytesPerRow:size*4 }, [size,size]);
  device.queue.writeTexture({ texture, origin:[0,0,MEADOW_LAYER] },foliageAtlas(true),
    { bytesPerRow:size*4 }, [size,size]);
  generateMipmaps(device, texture, MEADOW_LAYER + 1, mipLevelCount);
  return texture;
}

function generateMipmaps(device: GPUDevice, texture: GPUTexture, layers: number, mipLevelCount: number): void {
  const module = device.createShaderModule({ label: 'material mipmap shader', code: /* wgsl */ `
    @group(0) @binding(0) var sourceTexture: texture_2d<f32>;
    @group(0) @binding(1) var sourceSampler: sampler;

    struct Output { @builtin(position) position: vec4f, @location(0) uv: vec2f };

    @vertex fn vertexMain(@builtin(vertex_index) index: u32) -> Output {
      let positions = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
      var output: Output;
      output.position = vec4f(positions[index], 0.0, 1.0);
      output.uv = output.position.xy * vec2f(0.5, -0.5) + 0.5;
      return output;
    }

    @fragment fn fragmentMain(input: Output) -> @location(0) vec4f {
      return textureSample(sourceTexture, sourceSampler, input.uv);
    }
  ` });
  const pipeline = device.createRenderPipeline({
    label: 'material mipmap pipeline',
    layout: 'auto',
    vertex: { module, entryPoint: 'vertexMain' },
    fragment: { module, entryPoint: 'fragmentMain', targets: [{ format: texture.format }] },
    primitive: { topology: 'triangle-list' },
  });
  const sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  const encoder = device.createCommandEncoder({ label: 'generate material mipmaps' });
  for (let layer = 0; layer < layers; layer += 1) {
    for (let mip = 1; mip < mipLevelCount; mip += 1) {
      const bindGroup = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: texture.createView({ dimension: '2d', baseMipLevel: mip - 1, mipLevelCount: 1, baseArrayLayer: layer, arrayLayerCount: 1 }) },
          { binding: 1, resource: sampler },
        ],
      });
      const pass = encoder.beginRenderPass({
        colorAttachments: [{
          view: texture.createView({ dimension: '2d', baseMipLevel: mip, mipLevelCount: 1, baseArrayLayer: layer, arrayLayerCount: 1 }),
          loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 },
        }],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.draw(3);
      pass.end();
    }
  }
  device.queue.submit([encoder.finish()]);
}

async function createFallbackMaterial(size: number, color: string, seed: number): Promise<ImageBitmap> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d') as CanvasRenderingContext2D;
  context.fillStyle = color;
  context.fillRect(0, 0, size, size);
  const image = context.getImageData(0, 0, size, size);
  let state = (seed + 1) * 0x9e3779b1;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
      const noise = ((state >>> 0) / 0xffffffff - 0.5) * 24;
      const index = (y * size + x) * 4;
      image.data[index] = clamp(image.data[index] + noise, 0, 255);
      image.data[index + 1] = clamp(image.data[index + 1] + noise, 0, 255);
      image.data[index + 2] = clamp(image.data[index + 2] + noise, 0, 255);
    }
  }
  context.putImageData(image, 0, 0);
  return createImageBitmap(canvas);
}
