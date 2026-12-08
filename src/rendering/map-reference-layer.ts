import { buildHarborRoadMesh, collectMapNavigation } from '../graphics/map-navigation';
import { COUNTRY_LABEL_FADE_END_ALTITUDE } from '../shaders/country-labels';
import { MAP_REFERENCE_VERTEX_COUNT } from '../shaders/map-reference-markers';
import type { ArmyMotionSample } from './army-motion';
import { createInstanceLayer } from './instance-layer';
import { uploadIndexedMesh, type Mesh } from './scene-meshes';
import type { InstanceLayer } from './renderer-types';
import type { WorldManifest } from './types';

type DrawCopies = (pass: GPURenderPassEncoder, vertexCount: number, count: number, category: 'debugLines') => void;
type InstanceRange = { firstInstance: number; instanceCount: number };
type ChunkedMarkers = { layer: InstanceLayer; ranges: InstanceRange[] };
type DrawChunks = (pass: GPURenderPassEncoder, layer: InstanceLayer, ranges: InstanceRange[],
  category: 'debugLines', vertexCount: number) => void;

/** Use the same row-major chunk grid as the border and map-line layers. */
function createChunkedMarkers(
  device: GPUDevice, layout: GPUBindGroupLayout, manifest: WorldManifest, label: string,
  points: Iterable<readonly [number, number]>, kind: number, heightAt: (x: number, z: number) => number,
): ChunkedMarkers {
  const { chunksX, chunksY } = manifest.borderChunks;
  const { width, height } = manifest.world;
  const buckets: Array<Array<readonly [number, number]>> = Array.from({ length: chunksX * chunksY }, () => []);
  let count = 0;
  for (const [x, z] of points) {
    const column = Math.max(0, Math.min(chunksX - 1, Math.floor(x / width * chunksX)));
    const row = Math.max(0, Math.min(chunksY - 1, Math.floor(z / height * chunksY)));
    buckets[row * chunksX + column].push([x, z]);
    count++;
  }
  const records = new Float32Array(Math.max(1, count) * 8);
  let index = 0;
  const ranges = buckets.map((bucket) => {
    const range = { firstInstance: index, instanceCount: bucket.length };
    for (const [x, z] of bucket) {
      const offset = index++ * 8;
      records[offset] = x;
      records[offset + 1] = z;
      records[offset + 2] = kind;
      records[offset + 3] = Math.max(0.35, heightAt(x, z));
    }
    return range;
  });
  return { layer: createInstanceLayer(device, label, records.buffer, count, 0, layout), ranges };
}

export class MapReferenceLayer {
  private readonly provinces: ChunkedMarkers;
  private readonly sea: ChunkedMarkers;
  private readonly armyMarker: InstanceLayer;
  private readonly armyRecord = new Float32Array(8);
  readonly ports:ReadonlyArray<{x:number;z:number}>;
  readonly harborRoads?: { mesh: Mesh; ranges: Array<{ firstIndex: number; indexCount: number }> };

  constructor(
    private readonly device: GPUDevice, layout: GPUBindGroupLayout, manifest: WorldManifest,
    centers: ReadonlyMap<number, readonly [number, number]>, connections: Float32Array | undefined,
    heightAt: (x: number, z: number) => number,
  ) {
    const navigation = connections ? collectMapNavigation(connections, centers.values(), manifest.world) : null;
    this.ports=navigation?.ports??[];
    this.provinces = createChunkedMarkers(device, layout, manifest, 'province centers', centers.values(), 0, heightAt);
    const seaPoints = navigation?.seaPoints.map(({ x, z }) => [x, z] as const) ?? [];
    this.sea = createChunkedMarkers(device, layout, manifest, 'sea waypoints', seaPoints, 1, heightAt);
    this.armyMarker = createInstanceLayer(device, 'selected army center', this.armyRecord.buffer, 1, 0, layout);
    this.armyMarker.count = 0;

    if (navigation?.harborRoads.length) {
      const { chunksX, chunksY } = manifest.infrastructureChunks;
      const { vertices, indices, ranges } = buildHarborRoadMesh(navigation.harborRoads, manifest.world, chunksX, chunksY, heightAt);
      if (indices.length) {
        const mesh = uploadIndexedMesh(device, 'harbor approach roads', vertices.buffer, indices.buffer, indices.length);
        this.harborRoads = { mesh, ranges };
      }
    }
  }

  setArmyCenter(sample: ArmyMotionSample | undefined, elapsed: number): void {
    this.armyMarker.count = sample ? 1 : 0;
    if (!sample) return;
    this.armyRecord.set([sample.x, sample.z, 2, 0, sample.targetX, sample.targetZ, sample.remainingMs / 1_000, elapsed]);
    this.device.queue.writeBuffer(this.armyMarker.buffer, 0, this.armyRecord);
  }

  drawMap(pass: GPURenderPassEncoder, pipeline: GPURenderPipeline, altitude: number, drawChunks: DrawChunks): void {
    if (altitude >= COUNTRY_LABEL_FADE_END_ALTITUDE) return;
    pass.setPipeline(pipeline);
    const { provinces, sea } = this;
    if (provinces.layer.count) {
      drawChunks(pass, provinces.layer, provinces.ranges, 'debugLines', MAP_REFERENCE_VERTEX_COUNT);
    }
    if (sea.layer.count) drawChunks(pass, sea.layer, sea.ranges, 'debugLines', MAP_REFERENCE_VERTEX_COUNT);
  }

  drawArmy(pass: GPURenderPassEncoder, pipeline: GPURenderPipeline, drawCopies: DrawCopies): void {
    if (!this.armyMarker.count) return;
    pass.setPipeline(pipeline);
    pass.setBindGroup(1, this.armyMarker.bindGroup);
    drawCopies(pass, MAP_REFERENCE_VERTEX_COUNT, this.armyMarker.count, 'debugLines');
  }
}
