import { counterAtlas } from './counter-ink';

/** One locally drawn alpha atlas for symbols, numbers and the contact mark.
 * No external files or texture requests are needed for map annotations. */
export function createCounterTexture(device: GPUDevice): GPUTexture {
  const atlas = counterAtlas();
  const texture = device.createTexture({
    label: 'map counter ink',
    size: [atlas.width, atlas.height],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  device.queue.copyExternalImageToTexture(
    { source: atlas }, { texture, premultipliedAlpha:true }, [atlas.width, atlas.height],
  );
  return texture;
}
