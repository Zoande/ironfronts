import { align4 } from './gpu-utils';
import type { InstanceLayer } from './renderer-types';

// The line and prop shaders bind arrays of two-vec4 records. Even an empty
// layer needs room for one record to satisfy WebGPU binding validation.
const MIN_RECORD_BYTES = 8 * Float32Array.BYTES_PER_ELEMENT;

export function createInstanceLayer(
  device: GPUDevice,
  label: string, data: ArrayBuffer, count: number, kind: number, layout: GPUBindGroupLayout, mappedInstances = false,
): InstanceLayer {
  const buffer = device.createBuffer({
    label: `${label} records`,
    size: Math.max(MIN_RECORD_BYTES, align4(data.byteLength)),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  if (data.byteLength) device.queue.writeBuffer(buffer, 0, data);
  const params = device.createBuffer({ label: `${label} params`, size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(params, 0, new Uint32Array([count, kind, 1, 0]));
  const entries: GPUBindGroupEntry[] = [{ binding: 0, resource: { buffer } }, { binding: 1, resource: { buffer: params } }];
  let views: InstanceLayer['views'];
  if (mappedInstances) {
    const identityBuffer = device.createBuffer({
      label: `${label} identity instances`, size: Math.max(4, count * 3 * 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    const identity = new Uint32Array(count * 3);
    for (let index = 0; index < identity.length; index += 1) identity[index] = index;
    device.queue.writeBuffer(identityBuffer, 0, identity);
    entries.push({ binding: 2, resource: { buffer: identityBuffer } });
    views = new Map();
  }
  const bindGroup = device.createBindGroup({
    label: `${label} bind group`,
    layout,
    entries,
  });
  return { buffer, params, bindGroup, count, views };
}
