import { counterAtlas, paintSilhouettes } from './counter-ink';

export async function createCounterTexture(device: GPUDevice): Promise<GPUTexture> {
  const atlas = counterAtlas();
  await paintSilhouettes(atlas);
  return upload(device, atlas, 'army unit silhouettes');
}

// Stack both 256px-wide plates in a single binding to stay within WebGPU's
// sampled texture limit alongside the frontier and material textures.
export async function createPlateTexture(device: GPUDevice): Promise<GPUTexture> {
  const atlas = document.createElement('canvas');
  atlas.width = 256;
  atlas.height = 512;
  const ctx = atlas.getContext('2d')!;
  async function draw(src: string, top: number, height: number) {
    const image = new Image();
    image.src = src;
    try {
      await image.decode();
      ctx.drawImage(image, 0, top, atlas.width, height);
    } catch {
      ctx.fillStyle = '#303a30';
      ctx.fillRect(0, top, atlas.width, height);
    }
  }
  await Promise.all([
    draw(new URL('../ui/assets/skins/army-counter-cartouche.png', import.meta.url).href, 0, 192),
    draw(new URL('../ui/assets/skins/army-roster-plaque.png', import.meta.url).href, 192, 320),
  ]);
  return upload(device, atlas, 'painted army cards');
}

function upload(device: GPUDevice, atlas: HTMLCanvasElement, label: string) {
  const texture = device.createTexture({
    label,
    size: [atlas.width, atlas.height],
    format: 'rgba8unorm-srgb',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  device.queue.copyExternalImageToTexture({ source: atlas }, { texture }, [atlas.width, atlas.height]);
  return texture;
}
