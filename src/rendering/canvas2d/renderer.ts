import type { ScenePlayback } from '../../graphics/scene-preferences';
import type { CampaignDistricts } from '../scenery/districts';
import type { QualityPreset } from '../../graphics/quality';
import type { StrategyCamera } from '../camera';
import type { CountryLabelLayer } from '../country-overlay';
import type { EnvironmentController } from '../environment-controller';
import { createEmptyRenderWorkload, type RenderWorkload } from '../performance-monitor';
import type { MapMode } from '../renderer';
import type { PerformanceLayerVisibility } from '../renderer-types';
import type { CanonicalRoadNetworkMetadata, WorldManifest } from '../types';
import type { CanvasWorldAssetBuffers } from '../world-assets';
import { drawCountryLabels, Geography } from './geography';
import { createRaster, MapView } from './map-view';
import { TerrainMap } from './terrain';
import { ARMY_COUNTER_DISTANCE, UnitMap } from './units';

interface MapFeatures {
  heightAt?: (x: number,z: number) => number;
  districts?: CampaignDistricts;
  fadeWidth: number;
  junctions: ReadonlyArray<{ x: number; z: number; town: boolean }>;
  capitals: ReadonlyArray<readonly [number, number]>;
}

interface CanvasFrame {
  quality: QualityPreset;
  layers: PerformanceLayerVisibility;
  mapMode: MapMode;
  countryOverlay: boolean;
  borders: boolean;
  roads: boolean;
  hiddenConnections: boolean;
  waterways: boolean;
  props: boolean;
  connections: boolean;
  waterwayNetwork: boolean;
  wireframe: boolean;
  debugView: number;
  hovered: number;
  selected: number;
  elapsed: number;
  scene: ScenePlayback;
}

export class CanvasMapRenderer {
  readonly units: UnitMap;
  private readonly terrain: TerrainMap;
  private readonly geography: Geography;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly base = createRaster(1, 1);
  private baseKey = '';
  private coreTerritoryView = false;
  private staticWorkload = createEmptyRenderWorkload();
  private view?: MapView;
  private viewRevision = -1;

  constructor(
    private readonly host: HTMLCanvasElement,
    private readonly camera: StrategyCamera,
    private readonly manifest: WorldManifest,
    buffers: CanvasWorldAssetBuffers,
    provinceData: Uint16Array,
    provinceOwners: Uint32Array,
    countryColors: Float32Array,
    network: CanonicalRoadNetworkMetadata,
    private readonly features: MapFeatures,
  ) {
    // The host keeps input, sizing, and DOM identity across a WebGPU device
    // loss. A canvas that has hosted a GPU context cannot acquire a 2D context.
    this.ctx = createRaster(host.width, host.height);
    this.canvas = this.ctx.canvas;
    this.base.canvas.className = 'canvas2d-map';
    this.canvas.className = 'canvas2d-overlays';
    this.base.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.setAttribute('aria-hidden', 'true');
    this.terrain = new TerrainMap(manifest, buffers, provinceData, provinceOwners, countryColors);
    this.geography = new Geography(manifest, buffers, provinceOwners, network, features.districts);
    this.units = new UnitMap(manifest.world, features.heightAt);
    host.after(this.base.canvas, this.canvas);
  }

  resize(): void {
    this.canvas.width = this.base.canvas.width = this.host.width;
    this.canvas.height = this.base.canvas.height = this.host.height;
    this.baseKey = '';
  }

  dispose(): void {
    this.base.canvas.remove();
    this.canvas.remove();
    this.canvas.width = this.canvas.height = 1;
    this.base.canvas.width = this.base.canvas.height = 1;
  }

  updateOwnership(encodedIds: readonly number[], playerId: number): void {
    if (!encodedIds.length) return;
    this.terrain.updateOwnership(encodedIds);
    this.geography.updateBorders(playerId);
    this.baseKey = '';
  }

  setCoreBorderOwners(owners: Uint32Array | undefined): void {
    this.coreTerritoryView = owners !== undefined;
    this.geography.setCoreBorderOwners(owners);
    this.baseKey = '';
  }

  updateDiplomacy(colors: Uint8Array, playerId: number): void {
    this.terrain.updateDiplomacy(colors);
    this.geography.updateBorders(playerId);
    this.baseKey = '';
  }

  setDebugLines(data: Float32Array, waterways: boolean): void {
    this.geography.setDebugLines(data, waterways);
    this.baseKey = '';
  }

  isVisible(x: number, z: number, radius: number): boolean {
    const view = this.mapView();
    if (this.manifest.world.wrapX) {
      const width = this.manifest.world.width;
      x = ((x % width) + width) % width;
    }
    return view.copies.some((offset) => view.visible(x + offset, z, radius));
  }

  pickArmies(clientX: number, clientY: number, elapsed: number): string[] {
    if (this.camera.distance >= ARMY_COUNTER_DISTANCE) return [];
    const rect = this.host.getBoundingClientRect();
    return this.units.pick(this.mapView(), clientX - rect.left, clientY - rect.top, elapsed);
  }

  render(frame: CanvasFrame, environment: EnvironmentController, labels?: CountryLabelLayer, fog?: HTMLCanvasElement): RenderWorkload {
    const view = this.mapView();
    const scaleX = this.canvas.width / view.width, scaleY = this.canvas.height / view.height;
    const night=environment.lighting.night>.52;
    const baseKey = [night,
      this.camera.revision, this.features.districts?.revision, frame.quality.renderScale, frame.mapMode, frame.countryOverlay, frame.borders,
      frame.roads, frame.hiddenConnections, frame.waterways, frame.props, frame.connections, frame.waterwayNetwork,
      frame.wireframe, frame.debugView, labels?.renderRevision, ...Object.values(frame.layers),
    ].join('|');
    if (baseKey !== this.baseKey) {
      this.base.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      this.staticWorkload = this.paintBase(this.base, view, frame, labels,night);
      this.baseKey = baseKey;
    }

    const ctx = this.ctx;
    // Keep the static map composited underneath, so an animated marker
    // doesn't force a full terrain copy into a Canvas 2D context every frame.
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    ctx.clearRect(0, 0, view.width, view.height);
    if (!frame.debugView && fog) {
      const { width, height } = this.manifest.world;
      for (const offset of view.copies) {
        ctx.save();
        view.apply(ctx, offset);
        ctx.drawImage(fog, 0, 0, width, height);
        ctx.restore();
      }
    }
    if (!frame.debugView) this.drawWeather(ctx, view, environment, frame);
    if (frame.borders || frame.countryOverlay && frame.layers.countryBorders) {
      this.geography.drawHighlights(ctx, view, frame.hovered, frame.selected);
    }
    const units = this.units.draw(ctx, view, this.camera.distance, frame.elapsed, frame.debugView === 0, !!this.camera.follow.id, frame.scene);
    return { ...this.staticWorkload, instances: this.staticWorkload.instances + units };
  }

  private mapView(): MapView {
    if (!this.view || this.viewRevision !== this.camera.revision) {
      this.view = new MapView(this.camera, this.camera.viewportWidth, this.camera.viewportHeight, this.manifest.world);
      this.viewRevision = this.camera.revision;
    }
    return this.view;
  }

  private paintBase(
    ctx: CanvasRenderingContext2D, view: MapView, frame: CanvasFrame, labels: CountryLabelLayer | undefined, night:boolean,
  ): RenderWorkload {
    const work = createEmptyRenderWorkload();
    ctx.fillStyle = '#0c1416';
    ctx.fillRect(0, 0, view.width, view.height);
    if (!frame.debugView && this.manifest.world.wrapX && frame.layers.ocean) this.drawPolarWater(ctx, view);
    const tint = this.coreTerritoryView ? 'political'
      : !frame.countryOverlay || !frame.layers.countryTint || frame.mapMode === 'clear' ? 'none'
        : frame.mapMode === 'diplomacy' ? 'diplomacy' : 'political';
    const distance = this.camera.distance;
    const balanced = frame.mapMode === 'balanced' && !this.coreTerritoryView;
    const frontier = frame.layers.countryBorders && !this.coreTerritoryView && tint === 'political';
    work.visibleChunks.terrain = this.terrain.draw(ctx, view, {
      terrain: frame.layers.terrain, ocean: frame.layers.ocean, waterways: frame.waterways,
      tint, tintAlpha: balanced ? Math.min(.82, .033 + Math.max(0, distance - 160) / 4150) : .81,
      wash: frontier ? Math.min(balanced ? .8 : .36, Math.max(0, distance - 140) / 870) : 0,
      debug: frame.debugView,
    });
    if (frame.wireframe) this.drawGrid(ctx, view, frame.wireframe);
    if (this.camera.distance < 5_800) {
      [work.visibleChunks.roads, work.visibleChunks.hiddenLinks] = this.geography.drawRoads(
        ctx, view, frame.roads, frame.hiddenConnections,
      );
    }
    if (!frame.debugView && frame.props) {
      const props = this.geography.drawProps(ctx, view, frame.layers, frame.quality);
      work.instances += props.trees + props.roadFurniture + props.buildings;
    }
    work.visibleChunks.borders = this.geography.drawBorders(
      ctx, view, frame.borders, this.coreTerritoryView || (frame.countryOverlay && frame.layers.countryBorders),
    );
    this.geography.drawDebugLines(ctx, view, frame.connections, frame.waterwayNetwork);
    if (!frame.debugView && frame.props) {
      this.geography.drawSettlements(ctx, view, this.features.junctions, this.features.capitals);
    }
    if (frame.countryOverlay && frame.layers.countryLabels && !frame.debugView && this.camera.distance > 850) {
      work.labels = drawCountryLabels(ctx, view, labels,night);
    }
    if (!frame.debugView && this.features.fadeWidth > 0) this.drawEdgeFog(ctx, view, this.features.fadeWidth);
    work.drawCalls = work.visibleChunks.terrain + work.visibleChunks.roads + work.visibleChunks.hiddenLinks
      + work.visibleChunks.borders;
    return work;
  }

  private drawPolarWater(ctx: CanvasRenderingContext2D, view: MapView): void {
    const { height } = this.manifest.world;
    const shelf = height * 0.09;
    ctx.save();
    view.apply(ctx);
    for (const side of [-1, 1]) {
      const edge = side < 0 ? 0 : height;
      const limit = edge + side * shelf;
      const fade = ctx.createLinearGradient(0, edge, 0, limit);
      fade.addColorStop(0, '#072136');
      fade.addColorStop(0.35, '#0f2633');
      fade.addColorStop(1, '#0c1416');
      ctx.fillStyle = fade;
      ctx.fillRect(view.bounds.left, Math.min(edge, limit), view.bounds.right - view.bounds.left, shelf);
    }
    ctx.restore();
  }

  private drawEdgeFog(ctx: CanvasRenderingContext2D, view: MapView, fadeWidth: number): void {
    const { width, height } = this.manifest.world;
    ctx.save();
    view.apply(ctx);
    const boundaries = [
      { x: 0, z: 0, dx: fadeWidth, dz: 0, w: fadeWidth, h: height },
      { x: width, z: 0, dx: -fadeWidth, dz: 0, w: fadeWidth, h: height },
      { x: 0, z: 0, dx: 0, dz: fadeWidth, w: width, h: fadeWidth },
      { x: 0, z: height, dx: 0, dz: -fadeWidth, w: width, h: fadeWidth },
    ];
    for (const edge of boundaries) {
      const fog = ctx.createLinearGradient(edge.x, edge.z, edge.x + edge.dx, edge.z + edge.dz);
      fog.addColorStop(0, '#0c1416');
      fog.addColorStop(1, 'rgba(12,20,22,0)');
      ctx.fillStyle = fog;
      ctx.fillRect(edge.x + Math.min(0, edge.dx), edge.z + Math.min(0, edge.dz), edge.w, edge.h);
    }
    ctx.restore();
  }

  private drawGrid(ctx: CanvasRenderingContext2D, view: MapView, wireframe: boolean): void {
    const { width, height } = this.manifest.world;
    const cols = wireframe ? this.manifest.terrain.chunksX : 24;
    const rows = wireframe ? this.manifest.terrain.chunksY : 12;
    const grid = new Path2D();
    for (let col = 0; col <= cols; col++) {
      const x = col * width / cols;
      grid.moveTo(x, 0);
      grid.lineTo(x, height);
    }
    for (let row = 0; row <= rows; row++) {
      const z = row * height / rows;
      grid.moveTo(0, z);
      grid.lineTo(width, z);
    }
    for (const offset of view.copies) {
      ctx.save();
      view.apply(ctx, offset);
      ctx.strokeStyle = wireframe ? 'rgba(217,222,177,.48)' : 'rgba(157,171,153,.13)';
      ctx.lineWidth = 0.8 / view.scale;
      if (!wireframe) ctx.setLineDash([2 / view.scale, 8 / view.scale]);
      ctx.stroke(grid);
      ctx.restore();
    }
  }

  private drawWeather(ctx: CanvasRenderingContext2D, view: MapView, env: EnvironmentController, frame: CanvasFrame): void {
    const night = env.lighting.night;
    const rain = env.rainIntensity;
    const shade = Math.min(0.5, night * 0.34 + rain * 0.18);
    if (shade > 0.01) {
      ctx.fillStyle = `rgba(5,14,24,${shade})`;
      ctx.fillRect(0, 0, view.width, view.height);
    }
    if (rain < 0.01 || !frame.scene.rain) return;
    const drops = Math.min(240, Math.ceil(view.width * view.height / 5_000)) * frame.quality.rainScale;
    ctx.strokeStyle = `rgba(173,204,205,${rain * 0.32})`;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i < drops; i++) {
      const x = (i * 193.71 - frame.elapsed * 121 % view.width + view.width) % view.width;
      const y = (i * 71.53 + frame.elapsed * (360 + i % 23)) % view.height;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 4, y + 11);
    }
    ctx.stroke();
  }
}
