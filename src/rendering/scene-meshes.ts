export interface Mesh {
  vertex: GPUBuffer;
  index: GPUBuffer;
  indexCount: number;
}

const align4 = (value: number): number => (value + 3) & ~3;

export function createTerrainMesh(device: GPUDevice, resolution: number, skirts = false): Mesh {
  const vertexValues: number[] = [];
  for (let y = 0; y < resolution; y += 1) {
    for (let x = 0; x < resolution; x += 1) {
      vertexValues.push(x / (resolution - 1), y / (resolution - 1), 0);
    }
  }
  const indexValues: number[] = [];
  for (let y = 0; y < resolution - 1; y += 1) {
    for (let x = 0; x < resolution - 1; x += 1) {
      const a = y * resolution + x;
      const b = a + 1;
      const c = a + resolution;
      const d = c + 1;
      indexValues.push(a, c, b, b, c, d);
    }
  }
  if (skirts) {
    const addSkirtSegment = (u1: number, v1: number, u2: number, v2: number): void => {
      const first = vertexValues.length / 3;
      vertexValues.push(u1, v1, 0, u2, v2, 0, u1, v1, 1, u2, v2, 1);
      indexValues.push(first, first + 2, first + 1, first + 1, first + 2, first + 3);
    };
    for (let index = 0; index < resolution - 1; index += 1) {
      const a = index / (resolution - 1);
      const b = (index + 1) / (resolution - 1);
      addSkirtSegment(a, 0, b, 0);
      addSkirtSegment(b, 1, a, 1);
      addSkirtSegment(0, b, 0, a);
      addSkirtSegment(1, a, 1, b);
    }
  }
  return uploadMesh(device, 'terrain grid', new Float32Array(vertexValues), new Uint16Array(indexValues));
}

export function uploadMesh(device: GPUDevice, label: string, vertices: Float32Array, indices: Uint16Array): Mesh {
  const vertex = device.createBuffer({ label: `${label} vertices`, size: align4(vertices.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  const index = device.createBuffer({ label: `${label} indices`, size: align4(indices.byteLength), usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(vertex, 0, vertices.buffer as ArrayBuffer, vertices.byteOffset, vertices.byteLength);
  device.queue.writeBuffer(index, 0, indices.buffer as ArrayBuffer, indices.byteOffset, indices.byteLength);
  return { vertex, index, indexCount: indices.length };
}

export function uploadIndexedMesh(device: GPUDevice, label: string, vertexData: ArrayBuffer, indexData: ArrayBuffer, indexCount: number): Mesh {
  const vertex = device.createBuffer({ label: `${label} vertices`, size: align4(vertexData.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  const index = device.createBuffer({ label: `${label} indices`, size: align4(indexData.byteLength), usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(vertex, 0, vertexData);
  device.queue.writeBuffer(index, 0, indexData);
  return { vertex, index, indexCount };
}
