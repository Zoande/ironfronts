import type { QualityPreset } from '../../graphics/quality';
import type { CountryLabelLayer } from '../country-overlay';
import { LABEL_GLYPH_STRIDE } from '../../country-labels/layout';
import type { PerformanceLayerVisibility } from '../renderer-types';
import type { CanonicalRoadNetworkMetadata, PropChunkRange, WorldManifest } from '../types';
import type { WorldAssetBuffers } from '../world-assets';
import { crossingPaths, drawCrossings, roadSurface } from './crossings';
import { Settlements } from './settlements';
import type { CampaignDistricts } from '../scenery/districts';
import { type MapView, unwrapMapX } from './map-view';

type GeographyBuffers = Pick<WorldAssetBuffers, 'borderBuffer' | 'roadCenterlineBuffer' | 'treeBuffer'
  | 'buildingBuffer' | 'lampBuffer' | 'barrierBuffer' | 'signBuffer'>;
type PropKind = 'trees' | 'lamps' | 'barriers' | 'signs';

interface Borders {
  province: Path2D;
  coast: Path2D;
  country: Path2D;
  player: Path2D;
}

function appendSegment(path: Path2D, data: Float32Array, index: number): void {
  path.moveTo(data[index], data[index + 1]);
  path.lineTo(data[index + 2], data[index + 3]);
}

function stroke(ctx: CanvasRenderingContext2D, path: Path2D, color: string, width: number): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke(path);
}

export class Geography {
  private readonly borders: Float32Array;
  private readonly settlements: Settlements;
  private readonly borderPaths: Array<Borders | undefined>;
  private readonly boundariesByProvince = new Map<number, Path2D>();
  private readonly spans: ReturnType<typeof crossingPaths>;
  private earth?: CanvasPattern | null;
  private readonly squares = new Map<number, Path2D>();
  private readonly roads: [Map<number, Path2D>, Map<number, Path2D>] = [new Map(), new Map()];
  private readonly props: Record<PropKind, Float32Array>;
  private connections?: Path2D;
  private waterways?: Path2D;
  private playerId = 0;
  private coreOwners?: Uint32Array;

  constructor(
    private readonly manifest: WorldManifest,
    buffers: GeographyBuffers,
    private readonly owners: Uint32Array,
    network: CanonicalRoadNetworkMetadata,
    districts?: CampaignDistricts,
  ) {
    this.settlements = new Settlements(manifest, buffers.buildingBuffer, districts);
    this.borders = new Float32Array(buffers.borderBuffer);
    this.borderPaths = new Array(manifest.borderChunks.ranges.length);
    const points = new Float32Array(buffers.roadCenterlineBuffer);
    this.buildRoadPaths(network, points);
    this.spans = crossingPaths(manifest, network, points);
    this.props = {
      trees: new Float32Array(buffers.treeBuffer),
      lamps: new Float32Array(buffers.lampBuffer), barriers: new Float32Array(buffers.barrierBuffer),
      signs: new Float32Array(buffers.signBuffer),
    };
  }

  updateBorders(playerId: number): void {
    this.playerId = playerId;
    this.borderPaths.fill(undefined);
  }

  setCoreBorderOwners(owners: Uint32Array | undefined): void {
    this.coreOwners = owners;
    this.borderPaths.fill(undefined);
  }

  setDebugLines(data: Float32Array, waterways: boolean): void {
    const path = new Path2D();
    for (let index = 0; index + 7 < data.length; index += 8) appendSegment(path, data, index);
    if (waterways) this.waterways = path;
    else this.connections = path;
  }

  drawDebugLines(ctx: CanvasRenderingContext2D, view: MapView, connections: boolean, waterways: boolean): void {
    for (const offset of view.copies) {
      ctx.save();
      view.apply(ctx, offset);
      if (connections && this.connections) stroke(ctx, this.connections, '#b8a05d', 1 / view.scale);
      if (waterways && this.waterways) stroke(ctx, this.waterways, '#6dd0dc', 1.65 / view.scale);
      ctx.restore();
    }
  }

  drawBorders(ctx: CanvasRenderingContext2D, view: MapView, provinces: boolean, countries: boolean): number {
    if (!provinces && !countries) return 0;
    const { chunksX, chunksY } = this.manifest.borderChunks;
    let visible = 0;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const offset of view.copies) {
      ctx.save();
      view.apply(ctx, offset);
      for (const chunk of this.visibleChunks(view, offset, chunksX, chunksY)) {
        if (!this.manifest.borderChunks.ranges[chunk].instanceCount) continue;
        const paths = this.borderPaths[chunk] ??= this.buildBorderPaths(chunk);
        visible++;
        if (provinces) {
          ctx.globalAlpha = Math.min(1, .17 + view.distance / 508) * Math.max(0, 1 - view.distance / 3520);
          stroke(ctx, paths.province, 'rgba(241,218,162,.64)', .94 / view.scale);
          stroke(ctx, paths.coast, 'rgba(231,222,174,.29)', .78 / view.scale);
          ctx.globalAlpha = 1;
        }
        if (countries) {
          ctx.globalAlpha = Math.min(1, .33 + view.distance / 480);
          stroke(ctx, paths.country, 'rgba(31,21,17,.86)', 2.8 / view.scale);
          stroke(ctx, paths.country, 'rgba(255,221,158,.95)', 1.36 / view.scale);
          stroke(ctx, paths.player, '#632005', 3.2 / view.scale);
          stroke(ctx, paths.player, '#ffdc50', 1.65 / view.scale);
          ctx.globalAlpha = 1;
        }
      }
      ctx.restore();
    }
    return visible;
  }

  drawHighlights(ctx: CanvasRenderingContext2D, view: MapView, hovered: number, selected: number): void {
    for (const id of [hovered === selected ? 0 : hovered, selected]) {
      if (!id) continue;
      let path = this.boundariesByProvince.get(id);
      if (!path) {
        path = new Path2D();
        for (let index = 0; index < this.borders.length; index += 8) {
          if (this.borders[index + 4] === id || this.borders[index + 5] === id) appendSegment(path, this.borders, index);
        }
        this.boundariesByProvince.set(id, path);
      }
      for (const offset of view.copies) {
        ctx.save();
        view.apply(ctx, offset);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        stroke(ctx, path, '#111615', (id === selected ? 4.5 : 3.2) / view.scale);
        stroke(ctx, path, id === selected ? '#f0d998' : '#cbb582', (id === selected ? 2.15 : 1.35) / view.scale);
        ctx.restore();
      }
    }
  }

  drawRoads(ctx: CanvasRenderingContext2D, view: MapView, roads: boolean, hidden: boolean): [number, number] {
    const { chunksX, chunksY } = this.manifest.infrastructureChunks;
    const counts: [number, number] = [0, 0];
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const offset of view.copies) {
      ctx.save();
      view.apply(ctx, offset);
      const chunks = this.visibleChunks(view, offset, chunksX, chunksY);
      if (roads) {
        const strength = Math.min(1, Math.max(0, (2440 - view.distance) / 1430));
        const detail = Math.min(1, Math.max(0, (view.scale - .36) / 2.45));
        if (detail >= .47 && this.earth === undefined) this.earth = roadSurface(ctx);
        const lanes: Path2D[] = [];
        for (const chunk of chunks) {
          const road = this.roads[0].get(chunk);
          if (road && strength > .002) lanes.push(road);
        }
        counts[0] += lanes.length;
        // Stroke all verges before any of the beds. Otherwise round end
        // caps stamp a dark half circle at each chunk boundary.
        ctx.globalAlpha = (.18 + .62 * detail) * strength;
        for (const road of lanes) stroke(ctx, road, 'rgba(63,47,29,.65)', Math.max(1.11 / view.scale, 4.65));
        if (detail < .47 || !this.earth) {
          for (const road of lanes) stroke(ctx, road, '#bc9d75', Math.max(.66 / view.scale, 3.14));
        } else {
          ctx.globalAlpha = .94 * detail;
          ctx.strokeStyle = ctx.fillStyle = this.earth;
          ctx.lineWidth = 3.88;
          for (const road of lanes) ctx.stroke(road);
          for (const road of lanes) stroke(ctx, road, 'rgba(111,83,56,.29)', 2.65);
          for (const road of lanes) stroke(ctx, road, 'rgba(224,202,152,.39)', 1.51);
          for (const road of lanes) stroke(ctx, road, 'rgba(108,105,60,.18)', .76);
          for (const chunk of chunks) {
            const square = this.squares.get(chunk);
            if (!square) continue;
            ctx.fill(square);
            stroke(ctx, square, 'rgba(218,192,147,.14)', .53);
          }
        }
      }
      ctx.globalAlpha = 1;
      if (hidden) {
        ctx.setLineDash([1.5 / view.scale, 3 / view.scale]);
        for (const chunk of chunks) {
          const road = this.roads[1].get(chunk);
          if (!road) continue;
          counts[1]++;
          stroke(ctx, road, '#a08c66', 1.12 / view.scale);
        }
      }
      ctx.restore();
    }
    if (roads) drawCrossings(ctx, view, this.manifest.world, this.spans);
    return counts;
  }

  drawProps(ctx: CanvasRenderingContext2D, view: MapView, layers: PerformanceLayerVisibility, quality: QualityPreset): {
    trees: number; buildings: number; roadFurniture: number;
  } {
    const counts = { trees: 0, buildings: 0, roadFurniture: 0 };
    if (view.scale < 0.20 / quality.propDistanceScale) return counts;
    const { chunksX, chunksY } = this.manifest.propChunks;
    const treeBudget = Math.min(quality.treeInstanceBudget, 8_000);
    for (const offset of view.copies) {
      const chunks = this.visibleChunks(view, offset, chunksX, chunksY);
      ctx.save();
      view.apply(ctx, offset);
      const cached = this.manifest.terrain.sceneryVersion && view.scale >= 1.32 && view.scale < 5.7;
      if (cached) {
        this.settlements.drawBlocks(ctx, view, offset, chunks, this.props.trees, layers.trees, layers.buildings, counts);
      } else if (layers.trees) {
        counts.trees += this.drawPropKind(ctx, view, offset, 'trees', chunks, treeBudget - counts.trees);
      }
      if (layers.buildings) counts.buildings += this.settlements.drawDistrict(ctx, view, offset, cached ? [] : chunks);
      if (layers.roadFurniture && quality.furniture && view.scale >= 0.9) {
        for (const kind of ['lamps', 'barriers', 'signs'] as const) {
          counts.roadFurniture += this.drawPropKind(ctx, view, offset, kind, chunks, 2_000);
        }
      }
      ctx.restore();
    }
    return counts;
  }

  drawSettlements(
    ctx: CanvasRenderingContext2D,
    view: MapView,
    junctions: ReadonlyArray<{ x: number; z: number; town: boolean }>,
    capitals: ReadonlyArray<readonly [number, number]>,
  ): void {
    ctx.save();
    ctx.strokeStyle = '#d4bd86';
    ctx.fillStyle = '#292b24';
    ctx.lineWidth = 1.1;
    for (const offset of view.copies) {
      if (view.scale > 0.165) for (const [x, z] of capitals) {
        if (!view.visible(x + offset, z, 10)) continue;
        const [px, py] = view.point(x + offset, z);
        ctx.beginPath();
        ctx.moveTo(px, py - 4.5);
        ctx.lineTo(px + 4.5, py);
        ctx.lineTo(px, py + 4.5);
        ctx.lineTo(px - 4.5, py);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#d4bd86';
        ctx.fillRect(px - 0.8, py - 0.8, 1.6, 1.6);
        ctx.fillStyle = '#292b24';
      }
      if (view.scale < 0.51 || view.scale > 2.66) continue;
      for (const point of junctions) {
        if (!view.visible(point.x + offset, point.z)) continue;
        const [px, py] = view.point(point.x + offset, point.z);
        ctx.beginPath();
        ctx.arc(px, py, point.town ? 2.6 : 1.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawPropKind(
    ctx: CanvasRenderingContext2D, view: MapView, offset: number, kind: PropKind, chunks: number[], budget: number,
  ): number {
    const chunksByKind = this.manifest.propChunks[kind];
    const records = this.props[kind];
    const points = new Path2D();
    const isTree = kind === 'trees';
    const hidden = this.settlements.districts?.hidden[kind];
    const step = Math.max(1, Math.ceil(0.7 / view.scale));
    let count = 0;
    for (const chunk of chunks) {
      const { firstInstance, instanceCount }: PropChunkRange = chunksByKind[chunk];
      for (let index = firstInstance; index < firstInstance + instanceCount && count < budget; index += step) {
        if (hidden?.[index]) continue;
        const i = index * 8;
        const x = records[i], z = records[i + 1];
        if (!view.visible(x + offset, z, 10)) continue;
        const size = Math.max(0.68 / view.scale, records[i + 2] * (isTree ? 1.65 : 0.62));
        if (isTree && this.manifest.terrain.sceneryVersion && view.scale >= 1.05) {
          this.settlements.plant(ctx, records, i);
        } else if (isTree) {
          points.moveTo(x + size, z);
          points.arc(x, z, size, 0, Math.PI * 2);
        } else {
          points.rect(x - size, z - size * 0.65, size * 2, size * 1.3);
        }
        count++;
      }
    }
    ctx.fillStyle = isTree ? '#263c30' : '#6a6c58';
    ctx.fill(points);
    return count;
  }

  private visibleChunks(view: MapView, offset: number, cols: number, rows: number): number[] {
    const { width, height } = this.manifest.world;
    const left = Math.max(0, Math.floor((view.bounds.left - offset) / width * cols) - 1);
    const right = Math.min(cols - 1, Math.floor((view.bounds.right - offset) / width * cols) + 1);
    const top = Math.max(0, Math.floor(view.bounds.top / height * rows) - 1);
    const bottom = Math.min(rows - 1, Math.floor(view.bounds.bottom / height * rows) + 1);
    const chunks: number[] = [];
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) chunks.push(row * cols + col);
    }
    return chunks;
  }

  private buildBorderPaths(chunk: number): Borders {
    const { firstInstance, instanceCount } = this.manifest.borderChunks.ranges[chunk];
    const owners = this.coreOwners ?? this.owners;
    const paths = { province: new Path2D(), coast: new Path2D(), country: new Path2D(), player: new Path2D() };
    for (let i = firstInstance * 8; i < (firstInstance + instanceCount) * 8; i += 8) {
      const a = this.borders[i + 4], b = this.borders[i + 5];
      appendSegment(b ? paths.province : paths.coast, this.borders, i);
      if ((!b && !this.coreOwners) || owners[a] === owners[b]) continue;
      appendSegment(paths.country, this.borders, i);
      if (owners[a] === this.playerId || owners[b] === this.playerId) appendSegment(paths.player, this.borders, i);
    }
    return paths;
  }

  private buildRoadPaths(network: CanonicalRoadNetworkMetadata, points: Float32Array): void {
    const { width, height, wrapX } = this.manifest.world;
    const { chunksX, chunksY } = this.manifest.infrastructureChunks;
    const chunkFor = (x: number, z: number) => {
      const col = Math.min(chunksX - 1, Math.max(0, Math.floor(x / width * chunksX)));
      const row = Math.min(chunksY - 1, Math.max(0, Math.floor(z / height * chunksY)));
      return row * chunksX + col;
    };
    const degree = new Uint16Array(network.nodes.length);
    for (const edge of network.edges) {
      if (!edge.dotted) { degree[edge.from]++; degree[edge.to]++; }
      const bins = this.roads[edge.dotted ? 1 : 0];
      const end = (edge.pointOffset + edge.pointCount - 1) * 2;
      let x = points[edge.pointOffset * 2], z = points[edge.pointOffset * 2 + 1];
      let priorPath: Path2D | undefined;
      let priorCopy = 0;
      for (let i = edge.pointOffset * 2 + 2; i <= end; i += 2) {
        const nextX = unwrapMapX(points[i], x, width, wrapX), nextZ = points[i + 1];
        if (i !== end && Math.hypot(nextX - x, nextZ - z) < 4.6) continue;
        const chunk = chunkFor((x + nextX) * 0.5, (z + nextZ) * 0.5);
        let path = bins.get(chunk);
        if (!path) bins.set(chunk, path = new Path2D());
        const shift = nextX - points[i];
        if (path !== priorPath || priorCopy !== 0) path.moveTo(x, z);
        path.lineTo(nextX, nextZ);
        priorPath = path;
        priorCopy = shift;
        x = points[i];
        z = nextZ;
      }
    }
    for (const {id, x, z} of network.nodes) {
      if (degree[id] < 3) continue;
      const key = chunkFor(x, z);
      let square = this.squares.get(key);
      if (!square) this.squares.set(key, square = new Path2D());
      square.moveTo(x + 3.46, z);
      square.arc(x, z, 3.46, 0, Math.PI * 2);
    }
  }
}

export function drawCountryLabels(ctx: CanvasRenderingContext2D, view: MapView, labels: CountryLabelLayer | undefined, night=false): number {
  if (!labels?.visibleLabelCount) return 0;
  const atlas = night ? labels.nightAtlas : labels.atlasCanvas;
  const data = labels.renderData;
  const countries = new Set<number>();
  for (const offset of view.copies) {
    ctx.save();
    view.apply(ctx, offset);
    ctx.imageSmoothingQuality='high';
    for (let i = 0; i < data.length; i += LABEL_GLYPH_STRIDE) {
      const x = data[i], z = data[i + 1], width = data[i + 4], height = data[i + 5];
      if (height * view.scale < 10 || !view.visible(x + offset, z, width)) continue;
      const sx = data[i + 6] * atlas.width, sy = data[i + 7] * atlas.height;
      const sw = (data[i + 8] - data[i + 6]) * atlas.width, sh = (data[i + 9] - data[i + 7]) * atlas.height;
      ctx.save();
      ctx.translate(x, z);
      ctx.rotate(Math.atan2(data[i + 3], data[i + 2]));
      ctx.globalAlpha = Math.min(.98, Math.max(0, (height * view.scale - 10) / 8));
      ctx.drawImage(atlas, sx, sy, sw, sh, -width / 2, -height / 2, width, height);
      ctx.restore();
      countries.add(data[i + 11]);
    }
    ctx.restore();
  }
  return countries.size;
}
