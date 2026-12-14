import { ScenePlayback, type ScenePreferences } from '../graphics/scene-preferences';
import { wingtip, effectOrigin } from './effect-anchors';
import { perspectivePointer } from './army-hits';
import { sceneryRange, terrainRange } from '../shaders/horizon';
import { TownLife, LIFE_STRIDE } from './scenery/town-life';
import { GULL_VERTICES } from '../shaders/town-life';
import { Meadow } from './scenery/meadow';
import { ArmyOverlays, COMBAT_EFFECT_MAX_DISTANCE } from './army-overlays';
import { createCounterTexture, createPlateTexture } from './army-textures';
import type { CanvasMapRenderer } from './canvas2d/renderer';
import { requestWebGpuDevice } from './gpu-device';
import { createInstanceLayer, releaseInstanceLayer } from './instance-layer';
import { civilianGates, locateBerth } from './scenery/berths';
import { CampaignDistricts } from './scenery/districts';
import { hullClearance } from '../../unit-art/collection/tonnage';
import type { Design } from '../../unit-art/collection/catalog';
import type { Facility } from '../../unit-art/scene/plots';
import { groundBuildings } from './scenery/foundation';
import { createSceneGeometry } from './scene-geometry';
import { generateRoadJunctions } from '../graphics/road-junctions';
import type { ArmyMotionSample, ArmyPickEntry } from './army-motion';
import { MapReferenceLayer } from './map-reference-layer';
import { vec3 } from 'gl-matrix';
import { StrategyCamera } from './camera';
import { TerrainTiles } from './terrain-tiles';
import { buildPropVisibility, buildTerrainVisibility, capVisibleInstances } from './chunk-visibility';
import {
  DEFAULT_QUALITY, QUALITY_LEVELS, QUALITY_PRESETS, resolveRenderPixelRatio,
  type FrameRateCap, type QualityLevel, type QualityPreset,
} from '../graphics/quality';
import { buildCountryColorBuffer, CountryLabelLayer } from './country-overlay';
import { loadCountryLabelFont } from '../country-labels/atlas';
import { isValidCountryLabelPoint } from '../country-labels/territory';
import { activeTreatyColors, buildDiplomacyColorData, findCountryByName } from './diplomacy';
import type { Treaty, TreatyKind } from '../game/treaty-rules';
import { EnvironmentController, type TimeOfDayState } from './environment-controller';
import { safeEdgeFogWidth } from './edge-fog';
import { CampaignFog, type VisionCircle } from './campaign-fog';
import { FRAME_UNIFORM_BYTES, packFrameUniforms } from './frame-uniforms';
import { uploadMipmappedTexture, uploadTexture } from './gpu-utils';
import { SceneResolve, resolveMode } from './scene-resolve';
import { SunShadows, type SunPipelines } from './sun-shadows';
import { createMaterialTexture } from './material-texture';
import {
  createEmptyRenderWorkload, PerformanceMonitor,
  type PerformancePhases, type PerformanceSnapshot, type RenderCategory,
} from './performance-monitor';
import { createHoverInfo, gameplayProvinceId, pickTerrainPoint, resolvePrimaryClick } from './picking';
import { PoliticalCache } from './political-cache';
import { createRendererLayouts, createRendererPipelines } from './renderer-pipelines';
import { FrameSubmission } from './renderer-frame';
import { FramePacer } from './frame-pacer';
import type { InstanceLayer, PerformanceLayerVisibility } from './renderer-types';
import { COUNTRY_LABEL_FADE_END_ALTITUDE } from '../shaders/country-labels';
import type { Mesh } from './scene-meshes';
import type {
  CountryRecord, DiplomacyState, DiplomaticRelation, FrameStats, HoverInfo, ProgressReporter, PropChunkRange,
  CanonicalRoadNetworkMetadata, ProvinceRecord, WorldManifest,
} from './types';
import {
  boxIntersectsFrustum, castsIntoView, extractFrustumPlanes, sphereIntersectsFrustum, sphereIntersectsHorizontalWorldWindow, WORLD_COPY_INDICES, worldCopies,
} from './visibility';
import { BridgeDecks, sampleElevation, sampleWrappedField } from './world-sampling';
import { collectMapNavigation } from '../graphics/map-navigation';
import type { TransferSite } from './shore-transfer';
import { runningGear } from './running-gear';
import { GroundClearance, contactSize } from './ground-clearance';
import { RiverChannels } from './river-channels';
import { NavalModelWater, type NavalModelLeg } from './naval-model-placement';
import { defaultWorldAssetReader, type CanvasWorldAssetBuffers, type WorldAssetBuffers, type WorldAssetReader } from './world-assets';
import { getVisibleInstanceView, updateVisibleInstanceView } from './visible-instance-cache';

/** Player-start camera: north-up, near top-down (~83°; a true 90° breaks picking). */
const PLAYER_START_YAW = 0;
const PLAYER_START_PITCH = 1.45;
// Strategic markers are a regional / close-zoom aid; above this orbit distance
// the overview map stays clean and the marker draw is skipped entirely.
const MAP_MARKER_MAX_DISTANCE = 5_000;
const MIN_RAIN_PARTICLES = 400;
const MAX_RAIN_PARTICLES = 2_304;

export type MapMode = 'political' | 'diplomacy' | 'clear' | 'balanced';

export type { TimeOfDayState } from './environment-controller';

export class WorldRenderer {
  readonly camera = new StrategyCamera();

  manifest!: WorldManifest;
  onHover?: (info: HoverInfo | null, x: number, y: number) => void;
  onStats?: (stats: FrameStats) => void;
  /** Presentation-only animation/effect updates, once per rendered frame. */
  onFrame?: (elapsed:number) => void;
  onDiplomacyChange?: (state: DiplomacyState) => void;
  onProvinceSelected?: (info: HoverInfo | null) => void;
  /** Gameplay-layer map tap handler. Return true to consume the click
   *  (army selection / move order) and suppress province selection. */
  onMapClick?: (clientX: number, clientY: number, shiftKey: boolean) => boolean;
  onTimeOfDayChange?: (state: TimeOfDayState) => void;

  private readonly canvas: HTMLCanvasElement;
  private readonly countryLabelCanvas?: HTMLCanvasElement;
  private canvas2d?: CanvasMapRenderer;
  private switchingRenderer = false;
  private deviceLost = false;
  private debugWaterwayData?: Float32Array;
  private device!: GPUDevice;
  private deviceReady = false;
  private context!: GPUCanvasContext;
  private contextConfigured = false;
  private format!: GPUTextureFormat;
  private depthTexture?: GPUTexture;
  private commonLayout!: GPUBindGroupLayout;
  private instanceLayout!: GPUBindGroupLayout;
  private lineLayout!: GPUBindGroupLayout;
  private countryLabelLayout!: GPUBindGroupLayout;
  private landModelLayout!: GPUBindGroupLayout;
  private combatMaterialLayout!: GPUBindGroupLayout;
  private shadows!: SunShadows;
  private resolve!: SceneResolve;
  private sunPipelines!: SunPipelines;
  private uniformBuffer!: GPUBuffer;
  private edgeFogWidth = 0;
  private meadow?: Meadow;
  private skyPipeline!: GPURenderPipeline;
  private meadowPipeline!: GPURenderPipeline;
  private terrainPipeline!: GPURenderPipeline;
  private polarCapPipeline!: GPURenderPipeline;
  private waterPipeline!: GPURenderPipeline;
  private waterwayPipeline!: GPURenderPipeline;
  private infrastructurePipeline!: GPURenderPipeline;
  private propPipeline!: GPURenderPipeline;
  private cityLightPipeline!: GPURenderPipeline;
  private rainPipeline!: GPURenderPipeline;
  private lifePipeline!: GPURenderPipeline;
  private lifeBuffer?: GPUBuffer;
  private townLife?: TownLife;
  private linePipeline!: GPURenderPipeline;
  private artilleryTargetPipeline!: GPURenderPipeline;
  private mapMarkerPipeline!: GPURenderPipeline;
  private mapReferencePipeline!: GPURenderPipeline;
  private armyMarkerPipeline!: GPURenderPipeline;
  private armyCompositionPipeline!: GPURenderPipeline;
  private armyModelPipeline!: GPURenderPipeline;
  private landModelPipeline!: GPURenderPipeline;
  private landShadowPipeline!: GPURenderPipeline;
  private combatEffectPipeline!: GPURenderPipeline;
  private countryLabelPipeline!: GPURenderPipeline;
  private countryLabelBuffer?: GPUBuffer;
  private countryLabelParamsBuffer?: GPUBuffer;
  private countryLabelBindGroup?: GPUBindGroup;
  private lastCountryLabelRevision = -1;
  private geometry!: ReturnType<typeof createSceneGeometry>;
  private trees!: InstanceLayer;
  private buildings!: InstanceLayer;
  private districts?: CampaignDistricts;
  private facilityLayer?: { layer: InstanceLayer; ranges: PropChunkRange[]; meshes: (() => Mesh)[][] };
  private buildingFoundations!: Float32Array<ArrayBuffer>;
  private lamps!: InstanceLayer;
  private barriers!: InstanceLayer;
  private signs!: InstanceLayer;
  private borders!: InstanceLayer;
  private connections?: InstanceLayer;
  private waterwayNetwork?: InstanceLayer;
  private heightTexture!: GPUTexture;
  private surfaceTexture!: GPUTexture;
  private terrainAlbedoTexture!: GPUTexture;
  private provinceTexture!: GPUTexture;
  private coastTexture!: GPUTexture;
  private navigationTexture!: GPUTexture;
  private terrainNormalTexture!: GPUTexture;
  private materialTexture!: GPUTexture;
  private provincePoliticalColorTexture!: GPUTexture;
  private frontierTexture!: GPUTexture;
  private diplomacyColorTexture!: GPUTexture;
  private armyPlateTexture!: GPUTexture;
  private armyUnitSilhouettesTexture!: GPUTexture;
  private politicalCache!: PoliticalCache;
  private countryColors!: Float32Array;
  private visibleTerrainBuffer!: GPUBuffer;
  private terrainTiles!: TerrainTiles;
  private casterTerrainRevision=-1;
  private terrainChunkCounts: number[]=[];
  private casterDraws: Array<{ firstInstance:number; instanceCount:number; lod:number }>=[];
  private terrainLodDraws: Array<{ firstInstance: number; instanceCount: number; lod: number }> = [];
  private lastTerrainVisibilityRevision = -1;
  private readonly frustumPlanes = new Float32Array(24);
  private frustumPlanesRevision = -1;
  private heightData!: Float32Array;
  private provinceData!: Uint16Array;
  /** Static road junction and small-town markers. */
  private mapMarkers?: InstanceLayer;
  private mapReferences?: MapReferenceLayer;
  private fallbackPorts:ReadonlyArray<{x:number;z:number}>=[];
  private gates: ReturnType<typeof civilianGates> = [];
  private readonly staticQuays=new Map<{x:number;z:number},TransferSite|null>();
  private armyOverlays?: ArmyOverlays;
  private static readonly ARMY_MODEL_RANGE_BASE = 1_900;
  /** Flat (ax, az, bx, bz) edges of the movement/road graph — junction input. */
  private connectionGraph?: Float32Array;
  private roadNetwork?: CanonicalRoadNetworkMetadata;
  private roadCenterlines?: Float32Array;
  /** World-space centres of the more populous provinces (junction spacing). */
  private settlementCenters: Array<readonly [number, number]> = [];
  /** World-space centre of every province, keyed by gameplay province id. */
  private provinceCenterById = new Map<number, readonly [number, number]>();
  private bridgeDecks?: BridgeDecks;
  private waterwayMask!: Uint8Array;
  private scenarioProvinceOwners!: Uint32Array;
  private provinceOwners!: Uint32Array;
  private campaignFog!: CampaignFog;
  private groundClearance!: GroundClearance;
  private navalModelWater!: NavalModelWater;
  private campaignFogTexture?: GPUTexture;
  private provinceById = new Map<number, ProvinceRecord>();
  private countryById = new Map<number, CountryRecord>();
  private playerCountryId = 0;
  private readonly diplomaticRelations = new Map<number, DiplomaticRelation>();
  private treatyColors = new Map<number, TreatyKind>();
  private countryLabels?: CountryLabelLayer;
  private running = false;
  private initialized = false;
  private disposed = false;
  private runtimeBindingsAttached = false;
  private interactionAbort?: AbortController;
  private frameHandle = 0;
  private previousTime = performance.now();
  private elapsed = 0;
  /** Hidden tabs schedule no render frames at all. The visibility listener
   *  restarts the loop on return; network and audio run independently. */
  private renderingSuspended = typeof document !== 'undefined' && document.hidden;
  private quality: QualityLevel = DEFAULT_QUALITY;
  readonly scene = new ScenePlayback();

  configureScene(value: ScenePreferences, systemReduced: boolean): void {
    this.scene.configure(value, systemReduced, this.elapsed);
    this.camera.follow.setReduced(this.scene.reduced);
  }
  /** Frame pacing is independent of graphics quality, and skipped frames
   * never advance previousTime (so movement still follows real elapsed time). */
  private readonly framePacer = new FramePacer();
  private readonly environment = new EnvironmentController();
  private reportedClock = '';
  private performanceMonitor = new PerformanceMonitor(false);
  private frameWorkload = createEmptyRenderWorkload();
  private statsFrameCountdown = 0;
  private frameSubmission?: FrameSubmission;
  private debugView = 0;
  private showWireframe = false;
  private showConnections = false;
  private showWaterwayNetwork = false;
  private showBorders = true;
  private showCountryOverlay = true;
  private mapMode: MapMode = 'balanced';
  private coreTerritoryView = false;
  private showProps = true;
  private showRoads = true;
  private showHiddenConnections = true;
  private showWaterways = true;
  private performanceLayers: PerformanceLayerVisibility = {
    terrain: true,
    ocean: true,
    trees: true,
    buildings: true,
    roadFurniture: true,
    countryTint: true,
    countryBorders: true,
    countryLabels: true,
  };
  private pointer = { x: 0, y: 0, inside: false };
  private hoveredId = 0;
  private selectedId = 0;
  private pickingDirty = false;
  private lastPickedCameraRevision = -1;
  private lastPickTime = -Infinity;
  private readonly pickPoint = vec3.create();
  private clickStart?: { pointerId: number; x: number; y: number };
  private resizeObserver?: ResizeObserver;
  private readonly onUncapturedError = (event: GPUUncapturedErrorEvent): void => {
    const message = event.error instanceof GPUValidationError ? event.error.message : String(event.error);
    console.error(`WebGPU validation error: ${message}`);
  };

  constructor(
    canvas: HTMLCanvasElement,
    countryLabelCanvas?: HTMLCanvasElement,
    quality: QualityLevel = DEFAULT_QUALITY,
    private readonly assets: WorldAssetReader = defaultWorldAssetReader(),
  ) {
    this.canvas = canvas;
    this.countryLabelCanvas = countryLabelCanvas;
    this.quality = QUALITY_PRESETS[quality] ? quality : DEFAULT_QUALITY;
  }

  get backend(): 'canvas2d' | 'webgpu' | 'initializing' {
    return this.canvas2d ? 'canvas2d' : this.deviceReady ? 'webgpu' : 'initializing';
  }

  private get qualityPreset(): QualityPreset {
    return QUALITY_PRESETS[this.quality];
  }

  /** Current graphics preset id. */
  get graphicsQuality(): QualityLevel {
    return this.quality;
  }

  /** Backing-store scale actually in use (× CSS pixels). */
  get effectiveRenderScale(): number {
    return resolveRenderPixelRatio(this.quality);
  }

  /**
   * Camera distance below which close 3D army models draw (above it, only the
   * strategic markers). Scaled by the preset prop-distance knob so LOW drops to
   * markers sooner and ULTRA holds the models further out. Floored so LOW still
   * shows models when the camera is genuinely low.
   */
  private get armyModelDrawDistance(): number {
    if (this.canvas2d) return 700;
    return Math.max(900, WorldRenderer.ARMY_MODEL_RANGE_BASE * this.qualityPreset.propDistanceScale);
  }

  /**
   * Resolved preset knobs + the live counts they gate, for the graphics dev
   * readout. Lets QA prove a preset switch actually changed the renderer.
   */
  get qualityReadout(): {
    propDistanceScale: number; terrainLodScale: number; detailFactor: number;
    treeBudget: number; buildingBudget: number; furniture: boolean;
    armyModelRange: number; armyModelCount: number;
  } {
    const p = this.qualityPreset;
    return {
      propDistanceScale: p.propDistanceScale,
      terrainLodScale: p.terrainLodScale,
      detailFactor: p.detailFactor,
      treeBudget: p.treeInstanceBudget,
      buildingBudget: p.buildingInstanceBudget,
      furniture: p.furniture,
      armyModelRange: Math.round(this.armyModelDrawDistance),
      armyModelCount: this.canvas2d?.units.modelCount ?? this.armyOverlays?.modelCount ?? 0,
    };
  }

  /**
   * Read-only world facts the authoritative game layer needs. The renderer is a
   * data source here, not the game authority — `main.ts` adapts these into a
   * `WorldData` for `GameSession`. `connectionGraph` is undefined only if its
   * fetch failed (junction markers off).
   */
  get worldWidth(): number { return this.manifest.world.width; }
  get worldHeight(): number { return this.manifest.world.height; }
  get provinceIdRaster(): Uint16Array { return this.provinceData; }
  get provinceIdField(): { width: number; height: number } {
    return {
      width: this.manifest.fields.provinceIds.width,
      height: this.manifest.fields.provinceIds.height,
    };
  }
  get surfaceFieldSize(): { width: number; height: number } {
    return {
      width: this.manifest.fields.surface.width,
      height: this.manifest.fields.surface.height,
    };
  }
  get worldConnectionGraph(): Float32Array | undefined { return this.connectionGraph; }

  /** Expand compact server route references from this client's verified copy
   * of the canonical centerline package. */
  expandRoadRoute(
    steps: ReadonlyArray<{ edgeId: number; from: number; to: number; startDistance: number; endDistance?: number }> | undefined,
    startX: number, startZ: number,
  ): Array<{ x: number; z: number }> | undefined {
    if (!steps?.length || !this.roadNetwork || !this.roadCenterlines) return undefined;
    const result = [{ x: startX, z: startZ }];
    const width = this.manifest.world.width;
    for (const step of steps) {
      const edge = this.roadNetwork.edges[step.edgeId];
      if (!edge || !((edge.from === step.from && edge.to === step.to)
        || (edge.to === step.from && edge.from === step.to))) return undefined;
      const points = Array.from({ length: edge.pointCount }, (_, index) => ({
        x: this.roadCenterlines![(edge.pointOffset + index) * 2],
        z: this.roadCenterlines![(edge.pointOffset + index) * 2 + 1],
      }));
      if (step.from === edge.to) points.reverse();
      const startDistance = Math.max(0, Math.min(edge.length, step.startDistance));
      const endDistance = Math.max(startDistance, Math.min(edge.length, step.endDistance ?? edge.length));
      let consumed = 0;
      const clipped: Array<{ x: number; z: number }> = [];
      for (let index = 1; index < points.length; index += 1) {
        const a = points[index - 1], b = points[index];
        let dx = b.x - a.x;
        if (dx > width / 2) dx -= width;
        else if (dx < -width / 2) dx += width;
        const length = Math.hypot(dx, b.z - a.z);
        const overlapStart = Math.max(startDistance, consumed);
        const overlapEnd = Math.min(endDistance, consumed + length);
        if (length > 0 && overlapEnd >= overlapStart - 1e-6) {
          const pointAt = (distance: number) => {
            const t = Math.max(0, Math.min(1, (distance - consumed) / length));
            return { x: ((a.x + dx * t) % width + width) % width,
              z: a.z + (b.z - a.z) * t };
          };
          if (!clipped.length) clipped.push(pointAt(overlapStart));
          clipped.push(pointAt(overlapEnd));
        }
        consumed += length;
        if (consumed >= endDistance - 1e-6) break;
      }
      for (const point of clipped) {
        const last = result[result.length - 1];
        let dx = point.x - last.x;
        if (dx > width / 2) dx -= width;
        else if (dx < -width / 2) dx += width;
        if (Math.hypot(dx, point.z - last.z) > 1e-5) result.push(point);
      }
    }
    return result;
  }

  /**
   * Switch graphics preset at runtime. Triggers one safe resize /
   * swap-chain + depth reconfigure and invalidates the visible-instance
   * caches so the new draw distances and budgets take effect next frame.
   * No GPU pipelines or world buffers are recreated.
   */
  /** 0 clears the cap (native refresh rate). Does not affect renderScale,
   *  LOD, or any other quality-preset knob — purely a battery-saving throttle. */
  setFrameRateCap(cap: FrameRateCap): void {
    this.framePacer.setCap(cap);
  }

  setQuality(level: QualityLevel): void {
    if (!QUALITY_PRESETS[level] || level === this.quality) return;
    this.quality = level;
    this.armyOverlays?.setQuality(level);
    if (this.deviceReady) this.shadows?.resize(level);
    if (level === 'low') this.resolve?.dispose();
    if (this.deviceReady || this.canvas2d) {
      this.resize();
      this.camera.revision += 1;
      this.lastTerrainVisibilityRevision = -1;
      this.performanceMonitor.reset();
    }
  }

  private ensureLive(): void {
    if (this.disposed) throw new Error('Renderer initialization was cancelled');
  }

  async initialize(report: ProgressReporter): Promise<void> {
    if (this.disposed) throw new Error('Cannot initialize a disposed renderer');
    if (this.initialized) return;
    report('Loading world manifest', 0.04);
    const campaign = await this.assets.fetchWorldJson<WorldManifest>('world.json');
    this.manifest = await this.assets.loadRenderManifest(campaign);
    this.ensureLive();
    this.provinceById = new Map(this.manifest.provinces.map((province) => [province.id, province]));
    this.countryById = new Map(this.manifest.politics.countries.map((country) => [country.id, country]));
    if (this.manifest.politics.countries.some((country) => country.id > 255)) {
      throw new Error('Diplomacy rendering supports country ids up to 255');
    }
    const defaultPlayer = findCountryByName(this.manifest.politics.countries, 'Spain')
      ?? this.manifest.politics.countries[0];
    if (!defaultPlayer) throw new Error('The world has no countries');
    this.playerCountryId = defaultPlayer.id;
    this.camera.configureWorld(this.manifest.world.width, this.manifest.world.height, this.manifest.world.wrapX);

    const forceCanvas2d = new URLSearchParams(location.search).get('renderer') === 'canvas2d';
    if (!forceCanvas2d && navigator.gpu) {
      report('Requesting WebGPU device', 0.1);
      try {
        await this.initializeDevice(navigator.gpu);
      } catch (error) {
        this.ensureLive();
        console.info('WebGPU is unavailable, starting Canvas 2D', error);
        this.releaseGpu();
      }
    }

    report('Loading terrain fields', 0.2);
    const gpuAssets = this.deviceReady
      ? this.assets.loadWorldAssetBuffers(this.manifest).then((buffers) => ({ buffers }), (error: unknown) => ({ error }))
      : undefined;
    const buffers = await this.assets.loadCanvasWorldAssetBuffers(this.manifest);
    this.ensureLive();
    await this.initializeWorldData(buffers);
    if (this.deviceReady) {
      try {
        const gpuWorld = await gpuAssets!;
        this.ensureLive();
        if ('error' in gpuWorld) throw gpuWorld.error;
        this.device.pushErrorScope('validation');
        try {
          await this.initializeWebGpu(gpuWorld.buffers, report);
          this.createCountryLabelResources();
          this.resize();
        } finally {
          if (this.deviceReady) {
            const error = await this.device.popErrorScope();
            if (error) throw new Error(error.message);
          }
        }
        this.ensureLive();
        if (this.deviceLost) throw new Error('The WebGPU device was lost during initialization');
        this.canvas.dataset.renderer = 'webgpu';
      } catch (error) {
        this.ensureLive();
        console.info('WebGPU initialization failed, starting Canvas 2D', error);
        this.releaseGpu();
      }
    }
    if (!this.deviceReady) await this.initializeCanvas2d(buffers, report);

    this.initialized = true;
    this.attachRuntimeBindings();
    this.resize();
    this.camera.update(0);
    report('World ready', 1);
    this.notifyDiplomacyChange();
  }

  private async initializeDevice(gpu: GPU): Promise<void> {
    // High uses the browser/OS default adapter rather than forcing a discrete
    // high-performance GPU; Low/Medium prefer efficiency, Ultra opts into power.
    // Adapter selection occurs at campaign launch, not on live quality changes.
    const preference: GPUPowerPreference | undefined = this.quality === 'ultra'
      ? 'high-performance'
      : this.quality === 'low' || this.quality === 'medium' ? 'low-power' : undefined;
    const device = await requestWebGpuDevice(gpu, preference);
    if (this.disposed) {
      device.destroy();
      this.ensureLive();
    }
    this.device = device;
    this.deviceReady = true;
    const gpuTimingSupported = device.features.has('timestamp-query');
    this.performanceMonitor = new PerformanceMonitor(gpuTimingSupported);
    this.frameSubmission = new FrameSubmission(device, gpuTimingSupported, this.performanceMonitor);
    void device.lost.then((info) => {
      if (this.disposed || !this.deviceReady || this.device !== device) return;
      this.deviceLost = true;
      if (this.initialized) void this.switchToCanvas2d(info.message);
    });
    device.addEventListener('uncapturederror', this.onUncapturedError);
    const context = this.canvas.getContext('webgpu');
    if (!context) throw new Error('WebGPU canvas context is unavailable');
    this.context = context;
    this.format = gpu.getPreferredCanvasFormat();
    this.createLayouts();
  }

  private async initializeWorldData(buffers: CanvasWorldAssetBuffers): Promise<void> {
    const { heightBuffer, roadCenterlineBuffer, provinceBuffer, navigationBuffer, provinceOwnerData,
      provinceAdjacencyData, provinceLabelData } = buffers;
    this.heightData = new Float32Array(heightBuffer);
    if (this.deviceReady) {
      this.camera.useTerrain((x, z) => Math.max(0.35, this.sampleHeight(x, z)), this.manifest.terrain.maxHeight);
    }
    this.roadCenterlines = new Float32Array(roadCenterlineBuffer);
    this.provinceData = new Uint16Array(provinceBuffer);
    this.buildingFoundations = groundBuildings(buffers.buildingBuffer, (x, z) => this.sampleHeight(x, z),
      !this.manifest.terrain.sceneryVersion);
    if (this.manifest.terrain.sceneryVersion) {
      this.gates = civilianGates(new Float32Array(buffers.buildingBuffer), this.buildingFoundations);
    }
    const siteFile = this.manifest.buffers.sites;
    const channelFile = this.manifest.buffers.channels;
    const [network, connections, details, sites, channels] = await Promise.all([
      this.assets.fetchWorldJson<CanonicalRoadNetworkMetadata>(this.manifest.sidecars.roadNetwork.url),
      this.assets.fetchWorldBinary(this.manifest.buffers.connections.url).catch(() => undefined),
      this.assets.fetchWorldJson<{
        provinces: Array<{ id: number; center: [number, number]; population: number }>;
      }>(this.manifest.sidecars.provinceDetails.url),
      siteFile ? this.assets.fetchWorldBinary(siteFile.url) : undefined,
      channelFile ? this.assets.fetchWorldBinary(channelFile.url) : undefined,
    ]);
    this.ensureLive();
    if (channelFile && (channelFile.stride !== 6 || channels?.byteLength !== channelFile.count * 24)) {
      throw new Error('Invalid river channel layout');
    }
    this.navalModelWater = new NavalModelWater(
      this.manifest.world, this.manifest.fields.coast, new Uint8Array(buffers.coastBuffer),
      channels && new RiverChannels(new Float32Array(channels), this.manifest.world.wrapX ? this.manifest.world.width : 0),
    );
    if (siteFile && sites) {
      if (siteFile.stride !== 5 || sites.byteLength !== siteFile.count * siteFile.stride * 4) {
        throw new Error('Invalid district layout');
      }
      this.districts = new CampaignDistricts(this.manifest, new Float32Array(sites), (x, z) => this.sampleHeight(x, z), buffers);
    }
    if (this.manifest.terrain.sceneryVersion) {
      this.townLife = new TownLife(this.manifest.world, new Float32Array(buffers.buildingBuffer),
        this.buildingFoundations, this.districts);
    }
    this.groundClearance = new GroundClearance(this.manifest.world, this.manifest.fields.coast,
      new Uint8Array(buffers.coastBuffer), new Float32Array(buffers.treeBuffer), this.buildingFoundations, this.districts?.hidden);
    this.camera.follow.sightline = (subject,dx,dz) => this.showProps
      ? this.groundClearance.sightline(subject,dx,dz,(x,z) => this.sampleHeight(x,z)) : 0;
    if (this.deviceReady) this.meadow = new Meadow(this.manifest.world,
      (x,z) => this.groundClearance.clear(x,z,0,0,-.21), (x,z) => this.sampleHeight(x,z));
    this.roadNetwork = network;
    this.connectionGraph = connections ? new Float32Array(connections) : undefined;
    // Keep junction markers clear of the major settlements.
    this.settlementCenters = details.provinces.slice().sort((a, b) => b.population - a.population)
      .slice(0, 250).map((province) => province.center);
    for (const { id, center } of details.provinces) this.provinceCenterById.set(id, center);
    this.bridgeDecks = new BridgeDecks(this.manifest.fields.navigation.width, this.manifest.fields.navigation.height);
    this.waterwayMask = buildWaterwayMask(
      new Uint8Array(navigationBuffer),
      this.manifest.fields.navigation.width * this.manifest.fields.navigation.height, this.bridgeDecks,
    );
    this.scenarioProvinceOwners = new Uint32Array(provinceOwnerData);
    this.provinceOwners = this.scenarioProvinceOwners.slice();
    this.campaignFog = new CampaignFog(
      this.manifest.world, this.manifest.fields.provinceIds, this.provinceData, this.provinceOwners,
    );
    this.countryColors = buildCountryColorBuffer(this.manifest.politics.countries);
    const { width, height, wrapX } = this.manifest.world;
    this.edgeFogWidth = wrapX ? 0 : safeEdgeFogWidth(width, height, this.provinceCenterById.values());
    if (this.countryLabelCanvas) {
      await loadCountryLabelFont();
      this.ensureLive();
      this.countryLabels = new CountryLabelLayer(
        this.countryLabelCanvas,
        this.manifest.politics.countries,
        this.provinceOwners,
        new Uint32Array(provinceAdjacencyData),
        new Float32Array(provinceLabelData),
        this.manifest.world.width,
        (countryId, x, z) => isValidCountryLabelPoint(
          countryId,
          this.sampleProvince(x, z),
          this.sampleWaterway(x, z),
          this.provinceOwners,
        ),
        Math.max(
          this.manifest.world.width / this.manifest.fields.provinceIds.width,
          this.manifest.world.height / this.manifest.fields.provinceIds.height,
        ),
        (x, z) => this.sampleHeight(x, z),
        Math.min(
          this.manifest.world.width / this.manifest.fields.height.width,
          this.manifest.world.height / this.manifest.fields.height.height,
        ) * 0.5,
      );
    }
  }

  private async initializeCanvas2d(buffers: CanvasWorldAssetBuffers, report: ProgressReporter): Promise<void> {
    this.fallbackPorts=this.connectionGraph?collectMapNavigation(this.connectionGraph,this.provinceCenterById.values(),this.manifest.world).ports:[];
    this.staticQuays.clear();
    report('Preparing Canvas 2D operational map', 0.78);
    const { CanvasMapRenderer } = await import('./canvas2d/renderer');
    this.ensureLive();
    this.canvas2d = new CanvasMapRenderer(
      this.canvas, this.camera, this.manifest, buffers, this.provinceData, this.provinceOwners,
      this.countryColors, this.roadNetwork!, {
        fadeWidth: this.edgeFogWidth,
        heightAt: (x,z) => this.sampleHeight(x,z),
        districts: this.districts,
        junctions: this.strategicJunctions(),
        capitals: this.manifest.politics.countries
          .map((country) => this.provinceCenterById.get(country.capitalProvinceId))
          .filter((point): point is readonly [number, number] => !!point),
      },
    );
    this.camera.pitch = this.initialized ? Math.max(0.85, this.camera.pitch) : PLAYER_START_PITCH;
    this.camera.useOrthographicMap();
    if (this.coreTerritoryView) this.canvas2d.setCoreBorderOwners(this.scenarioProvinceOwners);
    this.canvas.dataset.renderer = 'canvas2d';
    this.refreshDiplomacyTexture();
    if (this.showConnections && this.connectionGraph) this.canvas2d.setDebugLines(this.connectionGraph, false);
    if (this.showWaterwayNetwork && this.debugWaterwayData) this.canvas2d.setDebugLines(this.debugWaterwayData, true);
    this.canvas2d.resize();
  }

  private async switchToCanvas2d(reason: string): Promise<void> {
    if (this.switchingRenderer || this.canvas2d || this.disposed) return;
    this.switchingRenderer = true;
    console.info('WebGPU device lost, switching to Canvas 2D', reason);
    this.releaseGpu();
    try {
      const buffers = await this.assets.loadCanvasWorldAssetBuffers(this.manifest);
      this.ensureLive();
      await this.initializeCanvas2d(buffers, () => undefined);
      this.resize();
    } catch (error) {
      if (!this.disposed) {
        console.error('Canvas 2D recovery failed', error);
        window.location.reload();
      }
    } finally {
      this.switchingRenderer = false;
    }
  }

  private async initializeWebGpu(worldBuffers: WorldAssetBuffers, report: ProgressReporter): Promise<void> {
    const { heightBuffer, surfaceBuffer, terrainNormalBuffer, terrainAlbedoBuffer, navigationBuffer, coastBuffer,
      provinceBuffer, borderBuffer, treeBuffer, lampBuffer, barrierBuffer, signBuffer } = worldBuffers;
    const foundations = this.buildingFoundations;
    const fences = this.manifest.terrain.sceneryVersion ? barrierBuffer : barrierBuffer.slice(0);
    if (!this.manifest.terrain.sceneryVersion) {
      const records = new Float32Array(fences);
      for (let i = 0; i < records.length; i += 8) {
        records[i + 2] /= 2.51;
        records[i + 4] = 1;
      }
    }
    this.politicalCache = new PoliticalCache(
      this.manifest, this.provinceData, this.provinceOwners, this.countryColors, borderBuffer,
    );
    report('Uploading terrain fields', 0.37);
    this.heightTexture = uploadTexture(this.device,
      'terrain height', this.manifest.fields.height.width, this.manifest.fields.height.height,
      'r32float', new Uint8Array(heightBuffer), this.manifest.fields.height.width * 4,
    );
    this.surfaceTexture = uploadTexture(this.device,
      'terrain surface', this.manifest.fields.surface.width, this.manifest.fields.surface.height,
      'rgba8uint', new Uint8Array(surfaceBuffer), this.manifest.fields.surface.width * 4,
    );
    this.terrainNormalTexture = uploadTexture(this.device,
      'precomputed terrain normals', this.manifest.fields.terrainNormal.width, this.manifest.fields.terrainNormal.height,
      'rg8snorm', new Uint8Array(terrainNormalBuffer), this.manifest.fields.terrainNormal.width * 2,
    );
    this.terrainAlbedoTexture = uploadMipmappedTexture(this.device,
      'baked terrain albedo and occlusion', this.manifest.fields.terrainAlbedo, new Uint8Array(terrainAlbedoBuffer),
    );
    this.navigationTexture = uploadTexture(this.device,
      'packed roads and waterways', this.manifest.fields.navigation.width, this.manifest.fields.navigation.height,
      'rgba8unorm', new Uint8Array(navigationBuffer), this.manifest.fields.navigation.width * 4,
    );
    this.coastTexture = uploadTexture(this.device,
      'signed-distance bank field', this.manifest.fields.coast.width, this.manifest.fields.coast.height,
      'rg8unorm', new Uint8Array(coastBuffer), this.manifest.fields.coast.width * 2,
    );
    this.provinceTexture = uploadTexture(this.device,
      'province ids', this.manifest.fields.provinceIds.width, this.manifest.fields.provinceIds.height,
      'r16uint', new Uint8Array(provinceBuffer), this.manifest.fields.provinceIds.width * 2,
    );
    this.provincePoliticalColorTexture = uploadTexture(this.device,
      'province political colors', this.politicalCache.width, this.politicalCache.height,
      'rgba8unorm', this.politicalCache.colors, this.politicalCache.width * 4,
    );
    const field = this.politicalCache.frontier;
    this.frontierTexture = uploadTexture(this.device,
      'national border wash', field.width, field.height, 'r8unorm', field.pixels, field.width,
    );
    const diplomacyColors = buildDiplomacyColorData(
      this.manifest.politics.countries,
      this.diplomaticRelations,
      this.playerCountryId,
      this.treatyColors,
    );
    this.diplomacyColorTexture = uploadTexture(this.device,
      'diplomacy country colors', diplomacyColors.length / 4, 1,
      'rgba8unorm', diplomacyColors, diplomacyColors.length,
    );

    report('Preparing terrain and tree materials', 0.49);
    [this.armyUnitSilhouettesTexture, this.armyPlateTexture, this.materialTexture] = await Promise.all([
      createCounterTexture(this.device), createPlateTexture(this.device), createMaterialTexture(this.device),
    ]);
    this.ensureLive();
    this.uniformBuffer = this.device.createBuffer({
      label: 'frame uniforms',
      size: FRAME_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.terrainTiles = new TerrainTiles(this.manifest, this.heightData);
    this.visibleTerrainBuffer = this.device.createBuffer({
      label: 'visible terrain chunks',
      size: 2 * this.terrainTiles.capacity * Uint32Array.BYTES_PER_ELEMENT,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    if (!this.manifest.world.wrapX && this.provinceCenterById.size === 0) {
      throw new Error('Europe edge fog requires province centers.');
    }
    this.campaignFogTexture = this.device.createTexture({
      label: 'campaign vision shading',
      size: [this.campaignFog.width, this.campaignFog.height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.shadows = new SunShadows(this.device, this.commonLayout, [
      { binding: 0, resource: { buffer: this.uniformBuffer } },
      { binding: 1, resource: this.heightTexture.createView() },
      { binding: 2, resource: this.surfaceTexture.createView() },
      { binding: 3, resource: this.provinceTexture.createView() },
      { binding: 4, resource: this.materialTexture.createView({ dimension: '2d-array' }) },
      { binding: 5, resource: this.device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }) },
      { binding: 6, resource: this.coastTexture.createView() },
      { binding: 7, resource: this.navigationTexture.createView() },
      { binding: 8, resource: this.terrainNormalTexture.createView() },
      { binding: 10, resource: this.provincePoliticalColorTexture.createView() },
      { binding: 11, resource: this.diplomacyColorTexture.createView() },
      { binding: 12, resource: { buffer: this.visibleTerrainBuffer } },
      { binding: 13, resource: this.terrainAlbedoTexture.createView() },
      { binding: 14, resource: this.frontierTexture.createView() },
      { binding: 15, resource: this.device.createSampler({
        magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
      }) },
      { binding: 16, resource: this.armyUnitSilhouettesTexture.createView() },
      { binding: 17, resource: this.armyPlateTexture.createView() },
      { binding: 18, resource: this.campaignFogTexture.createView() },
    ], this.quality);

    report('Compiling WebGPU pipelines', 0.62);
    this.resolve = new SceneResolve(this.device, this.format, this.uniformBuffer);
    this.createPipelines();
    this.configureArmyPipelines();
    this.armyOverlays = new ArmyOverlays(this.device, this.lineLayout, this.camera, this.manifest.world, this.quality);
    await this.armyOverlays.warmModels(this.landModelLayout, this.combatMaterialLayout);
    this.ensureLive();
    this.geometry = createSceneGeometry(this.device, this.manifest, worldBuffers);

    report('Uploading world geometry', 0.78);
    this.trees = createInstanceLayer(this.device, 'trees', treeBuffer, this.manifest.buffers.trees.count, 0, this.instanceLayout, true);
    this.buildings = createInstanceLayer(this.device, 'buildings', foundations.buffer, this.manifest.buffers.buildings.count, 1, this.instanceLayout, true);
    this.lamps = createInstanceLayer(this.device, 'road lamps', lampBuffer, this.manifest.buffers.lamps.count, 2, this.instanceLayout, true);
    this.barriers = createInstanceLayer(this.device, 'road barriers', fences, this.manifest.buffers.barriers.count, 3, this.instanceLayout, true);
    this.signs = createInstanceLayer(this.device, 'road signs', signBuffer, this.manifest.buffers.signs.count, 4, this.instanceLayout, true);
    if (this.districts) {
      for (const name of ['trees', 'buildings', 'lamps', 'barriers', 'signs'] as const) {
        this[name].scenery!.hidden = this.districts.hidden[name];
      }
    }
    this.borders = createInstanceLayer(this.device, 'borders', borderBuffer, this.manifest.buffers.borders.count, 0, this.lineLayout);
    if (this.coreTerritoryView) this.politicalCache.setBorderOwners(this.scenarioProvinceOwners, this.device, this.borders.buffer);
    this.createStrategicMarkerLayer();
    this.mapReferences = new MapReferenceLayer(this.device, this.lineLayout, this.manifest,
      this.provinceCenterById, this.connectionGraph, (x, z) => this.sampleHeight(x, z));
    this.armyOverlays.initialize();
    this.updateBorderVisibility();
  }

  start(): void {
    if (this.disposed) throw new Error('Cannot start a disposed renderer');
    if (!this.initialized) throw new Error('Renderer must be initialized before it can start');
    if (this.running) return;
    this.attachRuntimeBindings();
    this.running = true;
    this.previousTime = performance.now();
    this.framePacer.reset();
    // Hidden tabs need zero rendering callbacks; visibilitychange resumes.
    if (!this.renderingSuspended) this.frameHandle = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.frameHandle);
    this.frameHandle = 0;
    this.detachRuntimeBindings();
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.onHover = undefined;
    this.onStats = undefined;
    this.onFrame = undefined;
    this.onDiplomacyChange = undefined;
    this.onProvinceSelected = undefined;
    this.onTimeOfDayChange = undefined;
    this.onMapClick = undefined;
    this.canvas2d?.dispose();
    this.canvas2d = undefined;
    delete this.canvas.dataset.renderer;
    this.releaseGpu();
  }

  private releaseGpu(): void {
    this.armyOverlays?.dispose();
    this.armyOverlays = undefined;
    this.facilityLayer = undefined;
    this.mapReferences = undefined;
    this.staticQuays.clear();
    if (!this.deviceReady) return;
    this.deviceReady = false;
    this.lifeBuffer?.destroy();
    this.lifeBuffer = undefined;
    this.device.removeEventListener('uncapturederror', this.onUncapturedError);
    if (this.contextConfigured) this.context.unconfigure();
    this.depthTexture?.destroy();
    this.campaignFogTexture?.destroy();
    this.campaignFogTexture = undefined;
    this.resolve?.dispose();
    this.shadows?.dispose();
    this.frameSubmission?.dispose();
    this.device.destroy();
    this.contextConfigured = false;
    this.depthTexture = undefined;
    this.frameSubmission = undefined;
    this.connections = undefined;
    this.waterwayNetwork = undefined;
    this.performanceMonitor = new PerformanceMonitor(false);
  }

  setDebugView(mode: number): void {
    this.debugView = mode;
  }

  setTimeOfDay(hour: number): void {
    this.environment.setTimeOfDay(hour);
    this.notifyTimeOfDayChange(true);
  }

  setTimeMultiplier(multiplier: number): number {
    const value = this.environment.setTimeMultiplier(multiplier);
    this.notifyTimeOfDayChange(true);
    return value;
  }

  setRainEnabled(enabled: boolean): void {
    this.environment.setRainEnabled(enabled);
  }

  isRainEnabled(): boolean {
    return this.environment.isRainEnabled();
  }

  getRainIntensity(): number {
    return this.environment.rainIntensity;
  }

  getTimeOfDay(): TimeOfDayState {
    return this.environment.getTimeOfDay();
  }

  setWireframe(enabled: boolean): void {
    this.showWireframe = enabled;
  }

  setBordersVisible(enabled: boolean): void {
    this.showBorders = enabled;
    this.updateBorderVisibility();
  }

  setCountryOverlayVisible(enabled: boolean): void {
    this.showCountryOverlay = enabled;
    this.countryLabels?.setVisible(enabled && this.performanceLayers.countryLabels && this.debugView === 0);
    this.updateBorderVisibility();
  }

  setMapMode(mode: MapMode): void {
    this.mapMode = mode;
  }

  startingProvinceOwner(provinceId: number): number {
    return this.scenarioProvinceOwners[provinceId + 1] ?? 0;
  }

  setCoreTerritoryView(enabled: boolean): void {
    if (this.coreTerritoryView === enabled) return;
    this.coreTerritoryView = enabled;
    if (this.canvas2d) this.canvas2d.setCoreBorderOwners(enabled ? this.scenarioProvinceOwners : undefined);
    else if (this.deviceReady && this.borders) {
      this.politicalCache.setBorderOwners(enabled ? this.scenarioProvinceOwners : this.provinceOwners,
        this.device, this.borders.buffer);
    }
    this.updateBorderVisibility();
  }

  private get showCountryBorders(): boolean {
    return this.coreTerritoryView || (this.showCountryOverlay && this.performanceLayers.countryBorders);
  }

  getCountries(): readonly CountryRecord[] {
    return this.manifest.politics.countries;
  }

  findCountry(name: string): CountryRecord | undefined {
    return findCountryByName(this.manifest.politics.countries, name);
  }

  getDiplomacyState(): DiplomacyState {
    const player = this.countryById.get(this.playerCountryId);
    if (!player) throw new Error('The player country is not initialized');
    const countriesFor = (relation: DiplomaticRelation) => [...this.diplomaticRelations]
      .filter(([, value]) => value === relation)
      .map(([countryId]) => this.countryById.get(countryId))
      .filter((country): country is CountryRecord => Boolean(country))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { player, allies: countriesFor('allied'), enemies: countriesFor('war') };
  }

  setPlayerCountryByName(name: string): CountryRecord | undefined {
    const country = this.findCountry(name);
    if (!country) return undefined;
    this.playerCountryId = country.id;
    this.diplomaticRelations.clear();
    this.treatyColors.clear();
    this.refreshDiplomacyTexture();
    this.notifyDiplomacyChange();
    return country;
  }

  /** Replace the presentation cache with the viewer's authoritative relations. */
  setDiplomaticRelations(relations: Readonly<Record<string, 'peace' | 'allied' | 'war'>>, treaties: readonly Treaty[] = []): void {
    const next = new Map<number, DiplomaticRelation>();
    for (const [key, relation] of Object.entries(relations)) {
      if (relation === 'peace') continue;
      const [a, b] = key.split(':').map(Number);
      const other = a === this.playerCountryId ? b : b === this.playerCountryId ? a : 0;
      if (other > 0 && this.countryById.has(other)) next.set(other, relation);
    }
    const colors = activeTreatyColors(treaties, this.playerCountryId);
    if (colors.size === this.treatyColors.size && [...colors].every(([id, kind]) => this.treatyColors.get(id) === kind)
      && next.size === this.diplomaticRelations.size
      && [...next].every(([id, relation]) => this.diplomaticRelations.get(id) === relation)) return;
    this.treatyColors = colors;
    this.diplomaticRelations.clear();
    for (const [id, relation] of next) this.diplomaticRelations.set(id, relation);
    this.refreshDiplomacyTexture();
    this.notifyDiplomacyChange();
  }

  setProvinceOwner(provinceId: number, countryId: number): void {
    this.setProvinceOwners([{ provinceId, countryId }]);
  }

  setProvinceOwners(changes: Array<{ provinceId: number; countryId: number | undefined }>): void {
    const ownershipChanges: Array<{ provinceId: number; previousCountryId: number; countryId: number }> = [];
    for (const change of changes) {
      const encodedId = change.provinceId + 1;
      if (encodedId <= 0 || encodedId >= this.provinceOwners.length) throw new Error(`Unknown province ${change.provinceId}`);
      const countryId = change.countryId ?? this.scenarioProvinceOwners[encodedId];
      if (!this.countryById.has(countryId)) throw new Error(`Unknown country ${countryId}`);
      const previousCountryId = this.provinceOwners[encodedId];
      if (previousCountryId === countryId) continue;
      this.provinceOwners[encodedId] = countryId;
      ownershipChanges.push({ provinceId: encodedId, previousCountryId, countryId });
    }
    if (!ownershipChanges.length) return;
    this.campaignFog.ownershipChanged(ownershipChanges);
    const encodedIds = ownershipChanges.map((change) => change.provinceId);
    if (this.canvas2d) this.canvas2d.updateOwnership(encodedIds, this.playerCountryId);
    else if (this.deviceReady) {
      this.politicalCache.update(encodedIds, this.device, this.provincePoliticalColorTexture, this.frontierTexture, this.borders.buffer);
    }
    this.countryLabels?.refreshOwnership(ownershipChanges);
    if (this.hoveredId) this.updateHover(this.hoveredId, true);
  }

  get hasDistrictSites(): boolean { return this.districts !== undefined; }

  facilityLot(provinceId: number, type: Facility) {
    return this.districts?.lot(provinceId, type);
  }

  setProvinceBuildings(...projection: Parameters<CampaignDistricts['update']>): void {
    const scene = this.districts;
    const revision = scene?.occupancyRevision;
    if (!scene?.update(...projection)) return;
    const { data, designs, ranges } = scene.pack();
    // A shipyard can reopen after construction without a footprint change.
    this.staticQuays.clear();
    if (revision !== scene.occupancyRevision) {
      this.groundClearance.setFacilities(data);
      this.meadow?.invalidate();
      if (this.deviceReady) {
        for (const layer of [this.trees, this.buildings, this.lamps, this.barriers, this.signs]) {
          for (const view of layer.views?.values() ?? []) view.revision = -1;
        }
      }
    }
    if (!this.deviceReady) return;
    const meshes = this.geometry.facilities(designs);
    if (this.facilityLayer) releaseInstanceLayer(this.facilityLayer.layer);
    this.facilityLayer = scene.size ? {
      layer: createInstanceLayer(this.device, 'districts', data.buffer, scene.size, 5, this.instanceLayout, true),
      ranges, meshes,
    } : undefined;
  }

  setCampaignVision(countryIds: readonly number[] | null | undefined, circles: readonly VisionCircle[]): void {
    this.campaignFog?.setCoverage(countryIds, circles);
  }

  setPropsVisible(enabled: boolean): void { this.showProps = enabled; }

  setRoadsVisible(enabled: boolean): void { this.showRoads = enabled; }

  setHiddenConnectionsVisible(enabled: boolean): void { this.showHiddenConnections = enabled; }

  setWaterwaysVisible(enabled: boolean): void { this.showWaterways = enabled; }

  focus(x: number, z: number, distance = 520, yaw = -0.48, pitch = 0.82): void {
    this.camera.follow.clear();
    this.camera.target[0] = this.manifest.world.wrapX ? wrap(x, this.manifest.world.width) : clamp(x, 0, this.manifest.world.width);
    this.camera.target[2] = clamp(z, 0, this.manifest.world.height);
    this.camera.distance = clamp(distance, this.camera.minDistance, this.camera.maxDistance);
    this.camera.yaw = yaw;
    this.camera.pitch = this.canvas2d ? clamp(pitch, 0.85, 1.45) : pitch;
    this.camera.update(0);
  }

  /**
   * Deterministic player-start view: centred on the player's homeland, north-up,
   * near top-down. No prior camera orientation leaks in. The player can orbit
   * away afterwards (the orbit clamp now reaches this pitch).
   */
  focusPlayerStart(x: number, z: number, distance: number): void {
    this.focus(x, z, distance, PLAYER_START_YAW, PLAYER_START_PITCH);
  }

  zoomMap(factor: number): void {
    this.camera.zoomAtViewportCenter(factor);
  }

  getPerformanceSnapshot(): PerformanceSnapshot {
    return this.performanceMonitor.snapshot();
  }

  resetPerformanceSamples(): void {
    this.frameSubmission?.resetSamples();
    this.performanceMonitor.reset();
  }

  setPerformanceLayerVisibility(layers: Partial<PerformanceLayerVisibility>): void {
    Object.assign(this.performanceLayers, layers);
    this.updateBorderVisibility();
  }

  async setConnectionsVisible(enabled: boolean): Promise<void> {
    this.showConnections = enabled;
    if (!enabled || this.connections) return;
    const data = this.connectionGraph ?? new Float32Array(await this.assets.fetchWorldBinary(this.manifest.buffers.connections.url));
    if (this.disposed) return;
    this.connectionGraph = data;
    if (this.canvas2d) this.canvas2d.setDebugLines(data, false);
    else if (this.deviceReady) {
      this.connections = createInstanceLayer(this.device, 'movement connections', data.buffer as ArrayBuffer,
        this.manifest.buffers.connections.count, 1, this.lineLayout);
    }
  }

  async setWaterwayNetworkVisible(enabled: boolean): Promise<void> {
    this.showWaterwayNetwork = enabled;
    if (!enabled || this.waterwayNetwork) return;
    const data = this.debugWaterwayData ?? new Float32Array(await this.assets.fetchWorldBinary(this.manifest.buffers.waterwayNetworkLines.url));
    if (this.disposed) return;
    this.debugWaterwayData = data;
    if (this.canvas2d) this.canvas2d.setDebugLines(data, true);
    else if (this.deviceReady) {
      this.waterwayNetwork = createInstanceLayer(this.device,
        'authoritative waterway network', data.buffer as ArrayBuffer, this.manifest.buffers.waterwayNetworkLines.count, 2, this.lineLayout,
      );
    }
  }

  private createLayouts(): void {
    const layouts = createRendererLayouts(this.device);
    this.commonLayout = layouts.common;
    this.instanceLayout = layouts.instances;
    this.lineLayout = layouts.lines;
    this.countryLabelLayout = layouts.countryLabels;
    this.landModelLayout = layouts.landModel;
    this.combatMaterialLayout = layouts.combatMaterial;
  }

  private createPipelines(): void {
    const pipelines = createRendererPipelines(this.device, this.format, {
      common: this.commonLayout,
      instances: this.instanceLayout,
      lines: this.lineLayout,
      countryLabels: this.countryLabelLayout,
      landModel: this.landModelLayout,
      combatMaterial: this.combatMaterialLayout,
    });
    this.sunPipelines = pipelines.sun;
    this.terrainPipeline = pipelines.terrain;
    this.skyPipeline = pipelines.sky;
    this.meadowPipeline = pipelines.meadow;
    this.polarCapPipeline = pipelines.polarCaps;
    this.waterPipeline = pipelines.water;
    this.waterwayPipeline = pipelines.waterways;
    this.infrastructurePipeline = pipelines.infrastructure;
    this.propPipeline = pipelines.props;
    this.cityLightPipeline = pipelines.cityLights;
    this.rainPipeline = pipelines.rain;
    this.lifePipeline = pipelines.townLife;
    this.linePipeline = pipelines.lines;
    this.artilleryTargetPipeline = pipelines.artilleryTargets;
    this.mapMarkerPipeline = pipelines.mapMarkers;
    this.mapReferencePipeline = pipelines.mapReferences;
    this.armyMarkerPipeline = pipelines.armyMarkers;
    this.armyCompositionPipeline = pipelines.armyComposition;
    this.armyModelPipeline = pipelines.armyModels;
    this.landModelPipeline = pipelines.landModels;
    this.landShadowPipeline = pipelines.landShadows;
    this.combatEffectPipeline = pipelines.combatEffects;
    this.countryLabelPipeline = pipelines.countryLabels;
  }

  private createCountryLabelResources(): void {
    if (!this.countryLabels) return;
    this.countryLabelBuffer = this.device.createBuffer({
      label: 'country label glyphs',
      size: Math.max(4, this.countryLabels.maximumGlyphCount * 12 * 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.countryLabelParamsBuffer = this.device.createBuffer({
      label: 'country label parameters',
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const atlas = this.countryLabels.atlasCanvas;
    const atlasTexture = this.device.createTexture({
      label: 'country name distance field',
      size: [atlas.width,atlas.height],
      format: 'r8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    this.device.queue.writeTexture({texture:atlasTexture},this.countryLabels.distanceField(),
      {bytesPerRow:atlas.width},[atlas.width,atlas.height]);
    this.countryLabelBindGroup = this.device.createBindGroup({
      label: 'country label bind group',
      layout: this.countryLabelLayout,
      entries: [
        { binding: 0, resource: { buffer: this.countryLabelBuffer } },
        { binding: 1, resource: atlasTexture.createView() },
        { binding: 2, resource: this.device.createSampler({
          magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8,
        }) },
        { binding: 3, resource: { buffer: this.countryLabelParamsBuffer } },
      ],
    });
  }

  private updateBorderVisibility(): void {
    if (!this.deviceReady || !this.borders) return;
    const flags = (this.showBorders ? 1 : 0)
      | (this.showCountryBorders ? 2 : 0) | (this.coreTerritoryView ? 4 : 0);
    this.device.queue.writeBuffer(this.borders.params, 8, new Uint32Array([flags]));
  }


  /**
   * Pack the static settlement layer — road junctions and unnamed towns only —
   * Uploaded once into an instance buffer.
   * Marker record = f32x4 (worldX, worldZ, kind, richness).
   *   kind: 3 road junction, 4 small town
   */
  private strategicJunctions() {
    return generateRoadJunctions(this.connectionGraph, this.settlementCenters, (x, z) => this.sampleHeight(x, z));
  }

  private createStrategicMarkerLayer(): void {
    const junctions = this.strategicJunctions();
    const data = new Float32Array(Math.max(1, junctions.length) * 4);
    let cursor = 0;
    for (const junction of junctions) {
      data[cursor] = junction.x;
      data[cursor + 1] = junction.z;
      data[cursor + 2] = junction.town ? 4 : 3;
      data[cursor + 3] = 0;
      cursor += 4;
    }
    this.mapMarkers = createInstanceLayer(this.device,
      'settlement markers', data.buffer as ArrayBuffer, junctions.length, 0, this.lineLayout,
    );
  }
  setFieldworks(records: Float32Array, count: number, piers?: Float32Array, pierCount = 0): void {
    this.armyOverlays?.setFieldworks(records, count, piers, pierCount);
    this.canvas2d?.units.setFieldworks(records,count,piers,pierCount);
  }

  setCombatEffects(records: Float32Array, count: number): void {
    this.canvas2d?.units.setEffects(records, count);
    this.armyOverlays?.setCombatEffects(records, count);
  }

  get combatEffectMaxDistance(): number { return COMBAT_EFFECT_MAX_DISTANCE; }

  /**
   * True when a world-space effect around this point can actually contribute
   * pixels to the current camera view. Horizontal world wrapping is handled by
   * checking the previous/current/next copies, matching the renderer draw path.
   * Hidden tabs return false so callers avoid even spawning cosmetic work.
   */
  isWorldPointVisible(worldX: number, worldZ: number, radius = 120): boolean {
    if (this.renderingSuspended || !this.initialized || this.switchingRenderer) return false;
    if (this.canvas2d) return this.canvas2d.isVisible(worldX, worldZ, radius);
    const width = this.manifest.world.width;
    for (const copy of worldCopies(this.manifest.world.wrapX)) {
      const copyX = worldX + (copy - 1) * width;
      if (this.chunkIntersectsView(copyX, worldZ, radius)) return true;
    }
    return false;
  }

  setOrderRoutes(records: Float32Array, count: number): void {
    this.canvas2d?.units.setRoutes(records, count);
    this.armyOverlays?.setOrderRoutes(records, count);
  }

  setArtilleryTargets(records: Float32Array, count: number): void {
    this.canvas2d?.units.setArtilleryTargets(records, count);
    this.armyOverlays?.setArtilleryTargets(records, count);
  }

  get sceneryRevision() { return this.districts?.revision ?? 0; }

  transferSite(x:number,z:number,occupied:readonly {x:number;z:number}[]){
    const width=this.manifest.world.wrapX ? this.manifest.world.width : 0;
    let nearest=18,port:{x:number;z:number}|undefined;
    for(const p of this.mapReferences?.ports??this.fallbackPorts){
      const dx=p.x-x,d=Math.hypot(width ? dx-width*Math.round(dx/width) : dx,p.z-z);
      if(d<nearest){nearest=d;port=p;}
    }
    if(port && !occupied.length && this.staticQuays.has(port))return this.staticQuays.get(port)??null;
    const anchor = port ?? { x, z };
    const site = locateBerth(anchor,!!port,occupied,{
      width, land:(x,z)=>this.provinceIdAtWorld(x,z),
      clear:(x,z,h,k)=>this.clearGroundPose(x,z,h,k),
      space:(x,z,h,w,l)=>this.groundClearance.clearDeck(x,z,h,w,l),
      height:(x,z)=>this.sampleHeight(x,z),
    },this.navalModelWater,this.gates,this.districts?.hidden.buildings,this.districts?.lots);
    if(port && !occupied.length)this.staticQuays.set(port,site);
    return site;
  }

  clearGroundPose(x:number, z:number, heading:number, kind:number, pad=0, design?:Design, parked=false):boolean {
    return this.groundClearance.clear(x,z,heading,kind,pad,design,parked);
  }

  flightFloor(x:number,z:number,radius:number,strip?:{ rect: { x:number; z:number } }) {
    return this.groundClearance.flightFloor(x,z,radius,(u,v)=>this.sampleHeight(u,v),strip?.rect);
  }

  sampleRoadHeight(x: number, z: number) {
    const { width, height } = this.manifest.world;
    return Math.max(.73,this.sampleHeight(x,z)) + (this.bridgeDecks?.lift(x/width,z/height) ?? 0);
  }

  vehicleGrade(x:number,z:number,heading:number,kind:number,design?:Design,parked=false):[number,number,number] {
    const gear=runningGear(design);
    const [width,length]=gear ? parked && gear.body!==gear.parked ? gear.parked : gear.wheels : contactSize(kind);
    const s=Math.sin(heading),c=Math.cos(heading);
    const height = (right: number, back: number) => this.sampleRoadHeight(x + right*c - back*s, z + right*s + back*c);
    const fl=height(-width,-length),fr=height(width,-length);
    const bl=height(-width,length),br=height(width,length);
    const slope=(a:number)=>clamp(Math.atan(a),-.38,.38);
    // Keep at least one axle in contact as the nose clears a hill crest.
    const rise=clamp((fl+fr+bl+br)*.25-height(0,0),-.075,.32);
    return [slope((fr+br-fl-bl)/(4*width)),slope((bl+br-fl-fr)/(4*length)),rise];
  }

  placeNavalModel(
    kind: number, preferred: NavalModelLeg, anchor: NavalModelLeg, forward: { x: number; z: number }, design?:Design,
  ): NavalModelLeg | null {
    // The radius belongs to this hull. Never let a nearby ship at a different
    // level, or completion of a detail download, move a vessel sideways.
    const clearance=design ? hullClearance(design) : undefined;
    return this.navalModelWater.place(preferred, anchor, forward, clearance ?? this.armyOverlays?.navalHullRadius(kind) ?? 12);
  }

  setSelectedArmyCenter(sample: ArmyMotionSample | undefined): void {
    this.mapReferences?.setArmyCenter(sample, this.elapsed);
  }

  setArmyMarkers(
    records: Float32Array, count: number, pickList?: ReadonlyArray<ArmyPickEntry>,
    modelRecords?: Float32Array, modelCount?: number, details?:Float32Array, designs?:Float32Array, poses?:Float32Array,
  ): void {
    this.canvas2d?.units.setMarkers(records, count, pickList, this.elapsed, modelRecords, modelCount,details,designs,poses);
    this.armyOverlays?.setArmyMarkers(records, count, pickList, this.elapsed, modelRecords, modelCount,details,designs,poses);
  }

  resetActors(): void {
    this.canvas2d?.units.resetActors();
    this.armyOverlays?.resetActors();
  }

  showArmyDestruction(records: Float32Array, designs?:Float32Array, poses?:Float32Array): void {
    this.canvas2d?.units.showLosses(records, this.elapsed);
    this.armyOverlays?.showArmyDestruction(records, this.elapsed,designs,poses);
  }

  get unitAnimationTime(): number { return this.elapsed; }

  aircraftTip(design:number) { return this.armyOverlays?.aircraftTip(design) ?? wingtip(design); }

  landWeaponSocket(kind:number,mount=0,design=0){
    return this.armyOverlays?.landWeaponSocket(kind,mount,design) ?? effectOrigin(kind,mount,design);
  }

  /** World-space ground point under a screen coordinate, or null over sky. */
  groundPointAt(clientX: number, clientY: number): [number, number] | null {
    if (this.canvas2d) {
      const point = this.camera.groundPoint(clientX, clientY);
      if (!point || point[2] < 0 || point[2] >= this.worldHeight
        || (!this.manifest.world.wrapX && (point[0] < 0 || point[0] >= this.worldWidth))) return null;
      return [point[0], point[2]];
    }
    const point = pickTerrainPoint(
      this.camera, clientX, clientY,
      this.manifest.terrain.maxHeight, this.manifest.world.height,
      (x, z) => Math.max(0.35, this.sampleHeight(x, z)), this.pickPoint,
    );
    return point ? [point[0], point[2]] : null;
  }

  /** Gameplay province id under a screen point, or -1 over water/void.
   *  The province texture stores 0 for no province and real ids as id + 1. */
  provinceIdAt(clientX: number, clientY: number): number {
    return gameplayProvinceId(this.provinceAtScreenPoint(clientX, clientY));
  }

  /** Gameplay province id under a world-space point, or -1 over water/void.
   *  Lets client code (e.g. siege VFX) resolve "which province is this fight
   *  in" from an army's world coordinates without a screen raycast — the
   *  player projection never ships a battle front's own province id. */
  provinceIdAtWorld(worldX: number, worldZ: number): number {
    return gameplayProvinceId(this.sampleProvince(worldX, worldZ));
  }

  /** World-space centre of a province by gameplay id, or null if unknown
   *  (the province-details sidecar failed to load). */
  provinceCenter(provinceId: number): readonly [number, number] | null {
    return this.provinceCenterById.get(provinceId) ?? null;
  }

  provinceName(provinceId: number): string | undefined {
    return this.toHoverInfo(provinceId + 1)?.name;
  }

  /** Province whose settlement/centre node is under the pointer. This is
   * deliberately resolved separately from army markers so a garrison cannot
   * make the province centre impossible to target. */
  pickProvinceCenterAt(clientX: number, clientY: number): number | null {
    const ground = this.groundPointAt(clientX, clientY);
    if (!ground) return null;
    const provinceId = this.provinceIdAt(clientX, clientY);
    const center = this.provinceCenterById.get(provinceId);
    if (!center) return null;
    let dx = center[0] - ground[0];
    if (this.manifest.world.wrapX) {
      dx -= Math.round(dx / this.worldWidth) * this.worldWidth;
    }
    const radius = Math.max(28, this.camera.distance * 0.045);
    return Math.hypot(dx, center[1] - ground[1]) <= radius ? provinceId : null;
  }

  private armyPickPoint(clientX: number, clientY: number): [number,number,number] {
    const ground = this.groundPointAt(clientX,clientY);
    const { width,height,wrapX } = this.manifest.world;
    if (!ground || (!wrapX && (ground[0]<0 || ground[0]>=width || ground[1]<0 || ground[1]>=height))) {
      // The sky can still contain a visible plane.
      return [NaN,NaN,wrapX ? width : 0];
    }
    return [ground[0],ground[1],wrapX ? width : 0];
  }

  /** A counter or projected model under the pointer. Older preview
   * records without a counter use a small ground or flight target. */
  pickArmyAt(clientX: number, clientY: number): string | null {
    if (this.canvas2d) return this.canvas2d.pickArmies(clientX, clientY, this.elapsed)[0] ?? null;
    if (this.camera.distance >= 5_000) return null;
    const [x,z,width] = this.armyPickPoint(clientX,clientY);
    const radius = Math.max(28, this.camera.distance * 0.045);
    const view=perspectivePointer(this.camera,this.canvas.getBoundingClientRect(),clientX,clientY,width,
      this.elapsed,(u,v)=>this.sampleHeight(u,v),(u,v)=>this.sampleRoadHeight(u,v));
    return this.armyOverlays?.armyPicker.pick(x,z,radius,width,this.elapsed,view.ray,view) ?? null;
  }

  /** Every stack under a screen coordinate, nearest first — e.g. both sides
   *  of a battle occupying the same node. */
  pickArmiesAt(clientX: number, clientY: number): string[] {
    if (this.canvas2d) return this.canvas2d.pickArmies(clientX, clientY, this.elapsed);
    if (this.camera.distance >= 5_000) return [];
    const [x,z,width] = this.armyPickPoint(clientX,clientY);
    const radius = Math.max(28, this.camera.distance * 0.045);
    const view=perspectivePointer(this.camera,this.canvas.getBoundingClientRect(),clientX,clientY,width,
      this.elapsed,(u,v)=>this.sampleHeight(u,v),(u,v)=>this.sampleRoadHeight(u,v));
    return this.armyOverlays?.armyPicker.pickAll(x,z,radius,width,this.elapsed,view.ray,view) ?? [];
  }

  /**
   * Classify vertices of the movement/road graph by degree. Degree >= 3 is a
   * crossroads; a deterministic subset of degree >= 4 vertices is promoted to
   * an unnamed town. Filtered to land, a minimum spacing between markers, and a
   * minimum distance from the nearest labelled settlement so junction dots
   * never crowd real cities. Returns [] when the graph is not loaded.
   */
  private attachRuntimeBindings(): void {
    if (this.runtimeBindingsAttached) return;
    this.runtimeBindingsAttached = true;
    this.camera.attach(this.canvas);
    this.interactionAbort = new AbortController();
    this.attachInteraction(this.interactionAbort.signal);
    this.resizeObserver ??= new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.canvas);
    this.renderingSuspended = document.hidden;
    document.addEventListener('visibilitychange', this.onVisibilityChange, {
      signal: this.interactionAbort.signal,
    });
  }

  private detachRuntimeBindings(): void {
    if (!this.runtimeBindingsAttached) return;
    this.runtimeBindingsAttached = false;
    this.camera.detach();
    this.interactionAbort?.abort();
    this.interactionAbort = undefined;
    this.resizeObserver?.disconnect();
    this.clickStart = undefined;
    this.pointer.inside = false;
    this.pickingDirty = false;
    this.updateHover(0);
  }

  private attachInteraction(signal: AbortSignal): void {
    // All map taps are handled on pointerup. Some touch browsers then
    // synthesize a click against the new layout, which could activate a
    // command that appeared under the finger when selection changed.
    this.canvas.addEventListener('touchend', (event) => {
      if (event.cancelable) event.preventDefault();
    }, { signal, passive: false });
    this.canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      if (event.pointerType === 'touch' && !event.isPrimary) {
        this.clickStart = undefined;
        return;
      }
      this.clickStart = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
      this.pointer.x = event.clientX;
      this.pointer.y = event.clientY;
      this.pointer.inside = true;
      this.pickingDirty = true;
    }, { signal });
    window.addEventListener('pointerup', (event) => {
      const start = this.clickStart;
      this.clickStart = undefined;
      if (!start || start.pointerId !== event.pointerId || event.button !== 0) return;
      const tapSlop = event.pointerType === 'touch' ? 12 : 5;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > tapSlop) return;
      // Gameplay layer gets first refusal on a map tap (army pick / move
      // order). If it handled the click, do not also select a province.
      if (this.onMapClick?.(event.clientX, event.clientY, event.shiftKey)) return;
      if (event.pointerType === 'touch') {
        this.pointer.x = event.clientX;
        this.pointer.y = event.clientY;
        this.pointer.inside = true;
        this.finishPicking(this.provinceAtScreenPoint(event.clientX, event.clientY), performance.now());
      }
      this.selectProvinceAt(event.clientX, event.clientY);
    }, { signal });
    window.addEventListener('pointercancel', () => {
      this.clickStart = undefined;
    }, { signal });
    this.canvas.addEventListener('pointermove', (event) => {
      this.pointer.x = event.clientX;
      this.pointer.y = event.clientY;
      this.pointer.inside = true;
      this.pickingDirty = true;
    }, { signal });
    this.canvas.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'touch') return;
      this.pointer.inside = false;
      this.pickingDirty = false;
      this.updateHover(0);
    }, { signal });
  }

  private resize(): void {
    // Backing-store scale is the graphics-quality preset (0.75 / 1.0 / 1.25 /
    // 1.5), applied absolutely and capped at 1.5 so a 2x/3x HiDPI panel never
    // forces an oversized buffer. devicePixelRatio is deliberately not a
    // multiplier here. This supersedes PR #36's flat min(dpr, 1.5) cap.
    const pixelRatio = resolveRenderPixelRatio(this.quality);
    const width = Math.max(1, Math.floor(this.canvas.clientWidth * pixelRatio));
    const height = Math.max(1, Math.floor(this.canvas.clientHeight * pixelRatio));
    const sameSize = this.canvas.width === width && this.canvas.height === height;
    // A replacement renderer can inherit the backing size, but its context
    // and depth attachment still belong to its own device.
    if (this.canvas2d) {
      if (!sameSize) {
        this.canvas.width = width;
        this.canvas.height = height;
        this.canvas2d.resize();
      }
      this.camera.resize(this.canvas.clientWidth, this.canvas.clientHeight);
      return;
    }
    if (this.switchingRenderer || sameSize && this.contextConfigured && this.depthTexture) return;
    if (!sameSize) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.context.configure({ device: this.device, format: this.format, alphaMode: 'opaque' });
    this.contextConfigured = true;
    this.depthTexture?.destroy();
    this.depthTexture = this.device.createTexture({
      label: 'main depth',
      size: [width, height],
      format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.camera.resize(width, height);
  }

  private onVisibilityChange = (): void => {
    const hidden = document.hidden;
    if (hidden === this.renderingSuspended) return;
    this.renderingSuspended = hidden;
    if (hidden) {
      // Cancelling the queued callback prevents idle wakeups and GPU work.
      cancelAnimationFrame(this.frameHandle);
      this.frameHandle = 0;
      return;
    }
    // Returning after minutes in the background must not advance animation by
    // the whole hidden interval. The next frame starts from the current time.
    this.previousTime = performance.now();
    this.framePacer.reset();
    if (this.running && !this.frameHandle) this.frameHandle = requestAnimationFrame(this.frame);
  };

  private frame = (time: number): void => {
    if (!this.running) return;
    this.frameHandle = 0;
    if (this.renderingSuspended) return;
    if (this.frameSubmission?.saturated || !this.framePacer.shouldRender(time)) {
      this.frameHandle = requestAnimationFrame(this.frame);
      return;
    }
    const frameStarted = performance.now();
    const frameMs = Math.max(0, time - this.previousTime);
    const deltaMs = Math.min(50, frameMs);
    this.previousTime = time;
    // Skeletal clips, network motion and scheduled shots must share real time.
    // Clamping this clock made recoil lag behind particles on slow frames.
    this.elapsed += frameMs / 1000;
    this.onFrame?.(this.elapsed);
    this.environment.update(Math.min(frameMs, 250) / 1000, deltaMs / 1000);
    this.notifyTimeOfDayChange();

    let phaseStarted = performance.now();
    this.camera.update(deltaMs / 1000);
    // ResizeObserver handles viewport/layout changes and setQuality() handles
    // resolution changes. Reading canvas.clientWidth/Height on every frame can
    // synchronously flush layout during animations; avoid that hot-path read.
    if (this.deviceReady) {
      this.updateVisibleTerrainChunks();
      this.armyOverlays?.updateVisibleUnitModels(this.armyVisibility,this.armyModelDrawDistance);
    }
    const cameraMs = performance.now() - phaseStarted;

    phaseStarted = performance.now();
    if (this.deviceReady) this.updateUniforms();
    const uniformsMs = performance.now() - phaseStarted;

    phaseStarted = performance.now();
    this.countryLabels?.setVisible(this.showCountryOverlay && this.performanceLayers.countryLabels && this.debugView === 0);
    const labelsAboveFadeEnd = this.camera.position[1] > COUNTRY_LABEL_FADE_END_ALTITUDE;
    if(labelsAboveFadeEnd)this.countryLabels?.orient(this.camera.viewProjection);
    const visibleLabels = labelsAboveFadeEnd ? this.countryLabels?.visibleLabelCount ?? 0 : 0;
    const visibleLabelGlyphs = labelsAboveFadeEnd ? this.countryLabels?.visibleGlyphCount ?? 0 : 0;
    if (this.deviceReady && this.countryLabels
      && this.countryLabelBuffer
      && this.countryLabelParamsBuffer
      && this.countryLabels.renderRevision !== this.lastCountryLabelRevision) {
      const data = this.countryLabels.renderData;
      if (data.byteLength) {
        this.device.queue.writeBuffer(
          this.countryLabelBuffer, 0, data.buffer as ArrayBuffer, data.byteOffset, data.byteLength,
        );
      }
      this.device.queue.writeBuffer(
        this.countryLabelParamsBuffer, 0, new Uint32Array([data.length / 12, WORLD_COPY_INDICES.length, 0, 0]),
      );
      this.lastCountryLabelRevision = this.countryLabels.renderRevision;
    }
    const labelsMs = performance.now() - phaseStarted;

    let pickRaycastMs = 0;
    let hoverUiMs = 0;
    if (this.pointer.inside && this.lastPickedCameraRevision !== this.camera.revision) this.pickingDirty = true;
    if (this.pointer.inside && this.pickingDirty && time - this.lastPickTime >= 32) {
      const picking = this.pickProvince(this.pointer.x, this.pointer.y);
      pickRaycastMs = picking.raycastMs;
      hoverUiMs = picking.hoverUiMs;
      this.pickingDirty = false;
      this.lastPickTime = time;
      this.lastPickedCameraRevision = this.camera.revision;
    }

    phaseStarted = performance.now();
    this.render(visibleLabels, visibleLabelGlyphs);
    const renderMs = performance.now() - phaseStarted;
    const phases: PerformancePhases = {
      camera: cameraMs,
      uniforms: uniformsMs,
      labels: labelsMs,
      pickRaycast: pickRaycastMs,
      hoverUi: hoverUiMs,
      render: renderMs,
    };
    this.performanceMonitor.record({ frameMs, mainThreadMs: performance.now() - frameStarted, phases }, this.frameWorkload);
    this.updateStats();
    this.frameHandle = requestAnimationFrame(this.frame);
  };

  private updateUniforms(): void {
    const tintMode = this.coreTerritoryView ? 2 : this.showCountryOverlay && this.performanceLayers.countryTint
      ? this.mapMode === 'diplomacy' ? 3 : this.mapMode === 'political' ? 2 : this.mapMode === 'balanced' ? 1 : 0
      : 0;
    // The core picker shows scenario frontiers, not the live ownership wash.
    const countryBordersEnabled = this.coreTerritoryView ? 2 : this.showCountryBorders ? 1 : 0;
    const lighting = this.environment.lighting;
    const skyColor = this.environment.skyColor;
    const values = packFrameUniforms({
      viewProjection: this.camera.viewProjection,
      inverseViewProjection: this.camera.inverseViewProjection,
      camera: [this.camera.position[0], this.camera.position[1], this.camera.position[2], this.camera.target[0]],
      sunTime: [...lighting.sunDirection, this.elapsed],
      scene: [this.scene.ambient(this.elapsed), Number(this.scene.reduced), Number(this.scene.particles), this.rainGridSize],
      // .z carries the backing-store scale (graphics-quality preset, 0.75..1.5)
      // so HUD-scale overlays — army markers, count badges, combat FX — can
      // keep a constant on-screen size instead of ballooning at low render
      // scale, where the pixel buffer (and viewport.xy) is smaller.
      viewport: [this.canvas.width, this.canvas.height, this.effectiveRenderScale, 1 / this.canvas.height],
      map: [this.manifest.world.width, this.manifest.world.height, this.manifest.terrain.maxHeight, this.debugView],
      interaction: [this.hoveredId, this.camera.distance, tintMode, countryBordersEnabled],
      terrainInfo: [this.manifest.terrain.chunksX, this.manifest.terrain.chunksY, this.manifest.terrain.sceneryVersion ?? 0, this.showWireframe ? 1 : 0],
      lighting: [lighting.daylight, lighting.twilight, lighting.night, this.environment.dayPhase],
      sky: [...skyColor, this.edgeFogWidth],
      // weather.y = quality index (0 low .. 3 ultra), weather.z = 0..1 detail
      // factor. Shaders can scale purely-decorative expensive work by these
      // without a struct change. weather.w = encoded (1-based) selected
      // province id, 0 when nothing is selected (border shader outline).
      weather: [
        this.environment.rainIntensity,
        QUALITY_LEVELS.indexOf(this.quality),
        this.qualityPreset.detailFactor,
        this.selectedId,
      ],
    });
    this.device.queue.writeBuffer(this.uniformBuffer, 0, values);
    this.shadows.update(this.camera, values, this.debugView);
  }

  private render(visibleLabels: number, visibleLabelGlyphs: number): void {
    const life = this.showProps && this.performanceLayers.buildings && !this.debugView && this.scene.particles
      ? this.townLife : undefined;
    if (life) life.sample(this.camera, this.qualityPreset.propDistanceScale,
      (x,z,r) => this.isWorldPointVisible(x,z,r), this.scene.ambient(this.elapsed),
      this.environment.rainIntensity, this.environment.lighting.daylight, !!this.canvas2d);
    const fogChanged = this.campaignFog.flush();
    const fogImage = this.campaignFog.image;
    if (fogChanged && fogImage && this.campaignFogTexture && this.deviceReady) {
      this.device.queue.copyExternalImageToTexture(
        { source: fogImage }, { texture: this.campaignFogTexture }, [fogImage.width, fogImage.height],
      );
    }
    if (this.canvas2d) {
      this.frameWorkload = this.canvas2d.render({
        life,
        quality: this.qualityPreset, layers: this.performanceLayers, mapMode: this.coreTerritoryView ? 'political' : this.mapMode,
        countryOverlay: this.showCountryOverlay, borders: this.showBorders, roads: this.showRoads,
        hiddenConnections: this.showHiddenConnections, waterways: this.showWaterways, props: this.showProps,
        connections: this.showConnections, waterwayNetwork: this.showWaterwayNetwork,
        wireframe: this.showWireframe, debugView: this.debugView, hovered: this.hoveredId,
        selected: this.selectedId, elapsed: this.elapsed, scene: this.scene,
      }, this.environment, this.countryLabels, this.campaignFog.active ? fogImage : undefined);
      return;
    }
    if (!this.depthTexture || !this.frameSubmission || this.deviceLost) return;
    this.frameWorkload = createEmptyRenderWorkload(visibleLabels);
    const mode = resolveMode(this.quality, this.camera.distance, this.debugView);
    const target = this.resolve.prepare(mode, this.depthTexture);
    const frame = this.frameSubmission.begin(this.context, this.depthTexture, this.environment.skyColor,
      encoder => this.shadows.draw(encoder, pass => this.drawSun(pass)), target);
    this.drawScene(frame.pass, life);
    const passes = this.resolve.finish(mode, frame, this.context);
    for(let i=0;i<passes;i++) this.recordTriangleDraw('resolve', 1, 1);
    this.drawAnnotations(frame.pass, visibleLabelGlyphs);
    this.frameSubmission.submit(frame);
  }

  private drawLandscapeProps(pass: GPURenderPassEncoder, pipeline: GPURenderPipeline): void {
    pass.setPipeline(pipeline);
    const caster = pipeline === this.sunPipelines.props;
    // Graphics-quality scales prop draw + LOD distances down; low/medium
    // drop decorative road furniture entirely.
    const s = this.qualityPreset.propDistanceScale;
    const d2 = (a: number, b: number): [number, number] => [a * s, b * s];
    if (this.performanceLayers.trees) {
      this.drawPropChunks(pass, this.trees, this.manifest.propChunks.trees, this.geometry.treeMeshes, 'trees', 2_950 * s, d2(123, 364), caster);
    }
    if (this.performanceLayers.buildings) {
      this.drawPropChunks(pass, this.buildings, this.manifest.propChunks.buildings, this.geometry.buildingMeshes, 'buildings', 3_050 * s, d2(178, 537), caster);
      const facilities = this.facilityLayer;
      if (facilities) this.drawPropChunks(pass, facilities.layer, facilities.ranges, facilities.meshes,
        'buildings', 3_050 * s, d2(129, 469), caster);
    }
    if (this.performanceLayers.roadFurniture && this.qualityPreset.furniture) {
      this.drawPropChunks(pass, this.lamps, this.manifest.propChunks.lamps, [this.geometry.lampMeshes], 'roadFurniture', 650 * s, d2(102, 274), caster);
      this.drawPropChunks(pass, this.barriers, this.manifest.propChunks.barriers, [this.geometry.barrierMeshes], 'roadFurniture', 650 * s, d2(102, 274), caster);
      this.drawPropChunks(pass, this.signs, this.manifest.propChunks.signs, [this.geometry.signMeshes], 'roadFurniture', 650 * s, d2(102, 274), caster);
    }
  }

  private drawSun(pass: GPURenderPassEncoder): void {
    const pipelines = this.sunPipelines;
    if (this.casterTerrainRevision !== this.shadows.visibilityRevision) {
      this.casterTerrainRevision = this.shadows.visibilityRevision;
      this.casterDraws = this.visibleTiles(this.shadows.planes, this.terrainTiles.capacity).draws;
    }
    if (this.performanceLayers.terrain) {
      pass.setPipeline(pipelines.terrain);
      for (const draw of this.casterDraws) {
        const mesh = this.geometry.terrainMeshes[draw.lod];
        pass.setVertexBuffer(0, mesh.vertex);
        pass.setIndexBuffer(mesh.index, 'uint16');
        pass.drawIndexed(mesh.indexCount, draw.instanceCount, 0, 0, draw.firstInstance);
        this.recordIndexedDraw('terrain', mesh.indexCount, draw.instanceCount);
      }
    }
    if (this.showRoads) {
      pass.setPipeline(pipelines.infrastructure);
      pass.setVertexBuffer(0, this.geometry.roadMesh.vertex);
      pass.setIndexBuffer(this.geometry.roadMesh.index, 'uint32');
      this.drawChunkedInfrastructure(pass, this.manifest.infrastructureChunks.roads, 'roads');
    }
    if (this.showProps) this.drawLandscapeProps(pass, pipelines.props);
    this.armyOverlays?.drawModels(pass, {
      armyModelPipeline: pipelines.armyModels, landModelPipeline: pipelines.landModels,
    }, this.armyModelDrawDistance, this.drawCopies, this.drawIndexedCopies);
  }

  private drawScene(pass: GPURenderPassEncoder, life?: TownLife): void {
    pass.setBindGroup(0, this.shadows.world);
    if (this.manifest.world.wrapX) {
      const { width, height }=this.manifest.world;
      const mesh=this.geometry.polarCapMesh;
      let bound=false;
      for(let i=0;i<6;i++) {
        const x=(i%3-.5)*width, z=i<3?-1196:height+1196;
        if(Math.abs(this.camera.position[2]-z)>terrainRange(this.camera.distance)+1206) continue;
        if(!boxIntersectsFrustum(this.frustumPlanes,x,11,z,width*.5,16,1206)) continue;
        if(!bound){
          pass.setPipeline(this.polarCapPipeline);
          pass.setVertexBuffer(0,mesh.vertex);
          pass.setIndexBuffer(mesh.index,'uint16');
          bound=true;
        }
        pass.drawIndexed(mesh.indexCount,1,0,0,i);
        this.recordIndexedDraw('polarCaps', mesh.indexCount, 1);
      }
    }
    this.frameWorkload.visibleChunks.terrain = this.terrainChunkCounts.reduce((sum, n) => sum+n, 0);
    this.terrainChunkCounts.forEach((n, i) => { this.frameWorkload.lodInstances.terrain[i] += n; });
    if (this.performanceLayers.terrain) {
      pass.setPipeline(this.terrainPipeline);
      for (const draw of this.terrainLodDraws) {
        const mesh = this.geometry.terrainMeshes[draw.lod];
        pass.setVertexBuffer(0, mesh.vertex);
        pass.setIndexBuffer(mesh.index, 'uint16');
        pass.drawIndexed(mesh.indexCount, draw.instanceCount, 0, 0, draw.firstInstance);
        this.recordIndexedDraw('terrain', mesh.indexCount, draw.instanceCount);
      }
    }

    if (this.performanceLayers.ocean) {
      pass.setPipeline(this.waterPipeline);
      for (const draw of this.terrainLodDraws) {
        const mesh = this.geometry.waterMeshes[draw.lod];
        pass.setVertexBuffer(0, mesh.vertex);
        pass.setIndexBuffer(mesh.index, 'uint16');
        pass.drawIndexed(mesh.indexCount, draw.instanceCount, 0, 0, draw.firstInstance);
        this.recordIndexedDraw('water', mesh.indexCount, draw.instanceCount);
      }
    }

    if (!this.debugView && this.camera.pitch < .561 && this.camera.distance < 1850) {
      pass.setPipeline(this.skyPipeline);
      pass.draw(3);
      this.recordTriangleDraw('weather',1,1);
    }

    if (this.showWaterways) {
      pass.setPipeline(this.waterwayPipeline);
      pass.setVertexBuffer(0, this.geometry.waterwayMesh.vertex);
      pass.setIndexBuffer(this.geometry.waterwayMesh.index, 'uint32');
      this.drawChunkedInfrastructure(pass, this.manifest.infrastructureChunks.waterways, 'waterways', 9_200);
    }

    if (this.showRoads || this.showHiddenConnections) pass.setPipeline(this.infrastructurePipeline);
    if (this.showRoads) {
      pass.setVertexBuffer(0, this.geometry.roadMesh.vertex);
      pass.setIndexBuffer(this.geometry.roadMesh.index, 'uint32');
      this.drawChunkedInfrastructure(pass, this.manifest.infrastructureChunks.roads, 'roads');
      const harborRoads = this.mapReferences?.harborRoads;
      if (harborRoads) {
        pass.setVertexBuffer(0, harborRoads.mesh.vertex);
        pass.setIndexBuffer(harborRoads.mesh.index, 'uint32');
        this.drawChunkedInfrastructure(pass, harborRoads.ranges, 'roads');
      }
    }
    if (this.showHiddenConnections) {
      pass.setVertexBuffer(0, this.geometry.hiddenConnectionMesh.vertex);
      pass.setIndexBuffer(this.geometry.hiddenConnectionMesh.index, 'uint32');
      this.drawChunkedInfrastructure(pass, this.manifest.infrastructureChunks.hiddenConnections, 'hiddenLinks', 8_000);
    }

    if (this.showProps) {
      this.drawLandscapeProps(pass, this.propPipeline);
      if (this.meadow && this.performanceLayers.trees && !this.debugView) {
        const {target,distance}=this.camera;
        const stems=this.meadow.draw(this.device,pass,this.meadowPipeline,target[0],target[2],distance,
          this.quality,this.frustumPlanes,this.camera.revision);
        if(stems) this.recordTriangleDraw('trees',4*stems,stems);
      }
      // The shader's own opacity is strategicFade * darkness — exactly zero
      // once both twilight and night are 0, i.e. full daylight. Skip the
      // visibility rebuild and draw entirely rather than pay for an
      // invisible pass every time the camera moves through the day.
      const lighting = this.environment.lighting;
      if (this.performanceLayers.buildings && this.camera.distance > 870 && (lighting.night > 0 || lighting.twilight > 0)) {
        this.drawCityLights(pass);
      }
    }

    this.armyOverlays?.drawActors(
      pass, this.armyPipelines, this.armyModelDrawDistance, this.debugView, this.drawCopies, this.drawIndexedCopies,
    );
    if (life && (life.puffs || life.birds)) {
      this.lifeBuffer ??= this.device.createBuffer({ size: life.records.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, label: 'town life instances' });
      this.device.queue.writeBuffer(this.lifeBuffer, 0, life.records, 0, (life.puffs + life.birds) * LIFE_STRIDE);
      pass.setPipeline(this.lifePipeline);
      pass.setVertexBuffer(0, this.lifeBuffer);
      if (life.puffs) {
        pass.draw(6, life.puffs);
        this.recordTriangleDraw('buildings', life.puffs * 2, life.puffs);
      }
      if (life.birds) {
        pass.draw(GULL_VERTICES, life.birds, 0, life.puffs);
        this.recordTriangleDraw('buildings', life.birds * GULL_VERTICES / 3, life.birds);
      }
    }
    this.drawRain(pass);
  }

  private drawAnnotations(pass: GPURenderPassEncoder, visibleLabelGlyphs: number): void {
    pass.setBindGroup(0, this.shadows.world);

    pass.setPipeline(this.linePipeline);
    if (this.showBorders || this.showCountryBorders) {
      this.drawChunkedInstances(pass, this.borders, this.manifest.borderChunks.ranges, 'borders', 6);
    }
    if (this.showConnections && this.connections) {
      pass.setBindGroup(1, this.connections.bindGroup);
      this.drawWorldCopies(pass, 6, this.connections.count, 'debugLines');
    }
    if (this.showWaterwayNetwork && this.waterwayNetwork) {
      pass.setBindGroup(1, this.waterwayNetwork.bindGroup);
      this.drawWorldCopies(pass, 6, this.waterwayNetwork.count, 'debugLines');
    }
    if(visibleLabelGlyphs) {
      this.drawCountryLabels(pass,visibleLabelGlyphs);
      pass.setPipeline(this.linePipeline);
    }
    this.armyOverlays?.drawRoutes(pass, this.drawCopies);


    // Strategic map markers. Two independent instanced draws, both projected on
    // the GPU — locked to the terrain while panning, no CPU/DOM cost, only below
    // strategic altitude (the shader fades the last stretch so nothing pops).
    //   - settlement markers (junctions/towns): always shown at map zoom;
    if (this.camera.distance > 140 && this.camera.distance < MAP_MARKER_MAX_DISTANCE) {
      pass.setPipeline(this.mapMarkerPipeline);
      if (this.mapMarkers && this.mapMarkers.count > 0) {
        pass.setBindGroup(1, this.mapMarkers.bindGroup);
        this.drawWorldCopies(pass, 6, this.mapMarkers.count, 'debugLines');
      }
    }
    this.mapReferences?.drawMap(pass, this.mapReferencePipeline, this.camera.position[1], this.drawChunks);
    this.armyOverlays?.drawCounters(pass, this.armyPipelines, this.debugView, this.drawCopies);
    this.mapReferences?.drawArmy(pass, this.mapReferencePipeline, this.drawCopies);

  }

  private notifyTimeOfDayChange(force = false): void {
    const clock = this.environment.getTimeOfDay().clock;
    if (!force && clock === this.reportedClock) return;
    this.reportedClock = clock;
    this.onTimeOfDayChange?.(this.getTimeOfDay());
  }

  private get rainGridSize(): number {
    if (!this.scene.rain || this.environment.rainIntensity < .005 || this.debugView !== 0) return 0;
    const density = this.canvas.width * this.canvas.height * this.qualityPreset.rainScale / 629;
    // Two interleaved square grids. The shader receives the actual side
    // length so Low still covers the full field at a lower density.
    return Math.floor(Math.sqrt(clamp(density,MIN_RAIN_PARTICLES,MAX_RAIN_PARTICLES)/2));
  }

  private drawRain(pass: GPURenderPassEncoder): void {
    const grid = this.rainGridSize;
    if (!grid) return;
    const particles = 2*grid*grid;
    pass.setPipeline(this.rainPipeline);
    pass.draw(6, particles);
    this.recordTriangleDraw('weather', particles * 2, particles);
  }

  private drawCityLights(pass: GPURenderPassEncoder): void {
    const viewKey = 'cityLights';
    const view = getVisibleInstanceView(this.device, this.instanceLayout, this.buildings, viewKey, 'city light');
    if (view.revision !== this.camera.revision) {
      const visibility = buildPropVisibility(
        this.manifest,
        this.manifest.propChunks.buildings,
        this.geometry.buildingMeshes.map((group) => [group[group.length - 1]]),
        this.buildings.count,
        this.camera.position,
        Math.max(24_000, this.manifest.world.width * 1.2),
        [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY],
        (centerX, centerZ, radius) => this.chunkIntersectsView(centerX, centerZ, radius),
        this.buildings.scenery,
      );
      updateVisibleInstanceView(this.device.queue, view, this.camera.revision, visibility);
    }
    this.frameWorkload.visibleChunks.buildings = Math.max(
      this.frameWorkload.visibleChunks.buildings,
      view.visibleChunks,
    );
    pass.setPipeline(this.cityLightPipeline);
    pass.setBindGroup(1, view.bindGroup);
    for (const draw of view.draws) {
      pass.draw(6, draw.instanceCount, 0, draw.firstInstance);
      this.recordTriangleDraw('buildings', draw.instanceCount * 2, draw.instanceCount);
    }
  }

  private drawPropChunks(
    pass: GPURenderPassEncoder,
    layer: InstanceLayer,
    ranges: PropChunkRange[],
    groupMeshes: (Mesh | (() => Mesh))[][],
    category: RenderCategory,
    maximumDistance: number,
    lodDistances: [number, number],
    caster: boolean,
  ): void {
    maximumDistance = Math.min(maximumDistance,sceneryRange(this.camera.distance));
    if (this.camera.position[1] > maximumDistance * 1.15) return;
    const planes = caster ? this.shadows.planes : this.frustumPlanes;
    const revision = caster ? this.shadows.visibilityRevision : this.camera.revision;
    const viewKey = caster ? 'sun '+category : String(category);
    const view = getVisibleInstanceView(this.device, this.instanceLayout, layer, viewKey, viewKey);
    if (view.revision !== revision) {
      const budget = category === 'trees'
        ? this.qualityPreset.treeInstanceBudget
        : category === 'buildings'
          ? this.qualityPreset.buildingInstanceBudget
          : Number.POSITIVE_INFINITY;
      const visibility = capVisibleInstances(buildPropVisibility(
        this.manifest,
        ranges,
        groupMeshes,
        layer.count,
        this.camera.position,
        maximumDistance,
        lodDistances,
        (x,z,r) => caster ? sphereIntersectsFrustum(planes,x,this.sampleHeight(x,z),z,r)
          : this.chunkIntersectsView(x,z,r),
        layer.scenery,
        (x,z,r,top) => {
          const y = Math.max(.7,this.sampleHeight(x,z));
          const center=y+top*.5-1, h=top*.5+2;
          return boxIntersectsFrustum(planes,x,center,z,r,h,r)
            && (!caster || castsIntoView(this.frustumPlanes, this.environment.lighting.sunDirection,x,center,z,r,h));
        },
      ), budget);
      updateVisibleInstanceView(this.device.queue, view, revision, visibility);
    }
    if (category === 'trees') this.frameWorkload.visibleChunks.trees += view.visibleChunks;
    else if (category === 'buildings') this.frameWorkload.visibleChunks.buildings += view.visibleChunks;
    else if (category === 'roadFurniture') this.frameWorkload.visibleChunks.roadFurniture += view.visibleChunks;
    pass.setBindGroup(1, view.bindGroup);
    for (const draw of view.draws) {
      pass.setVertexBuffer(0, draw.mesh.vertex);
      pass.setIndexBuffer(draw.mesh.index, 'uint16');
      pass.drawIndexed(draw.mesh.indexCount, draw.instanceCount, 0, 0, draw.firstInstance);
      this.recordIndexedDraw(category, draw.mesh.indexCount, draw.instanceCount);
      if (category === 'trees') this.frameWorkload.lodInstances.trees[draw.lod] += draw.instanceCount;
      else if (category === 'buildings') this.frameWorkload.lodInstances.buildings[draw.lod] += draw.instanceCount;
    }
  }

  private drawCountryLabels(pass: GPURenderPassEncoder, glyphCount: number): void {
    if (glyphCount <= 0 || !this.countryLabelBindGroup) return;
    const copies = worldCopies(this.manifest.world.wrapX);
    const instances = glyphCount * copies.length;
    pass.setPipeline(this.countryLabelPipeline);
    pass.setBindGroup(1, this.countryLabelBindGroup);
    pass.draw(6, instances, 0, copies[0] * glyphCount);
    this.recordTriangleDraw('labels', instances * 2, instances);
  }

  private readonly worldCopyCache: { revision: number; copies: readonly number[] } = { revision: -1, copies: WORLD_COPY_INDICES };

  /**
   * Which of the three horizontally-wrapped world copies (west/-1, center/0,
   * east/+1) can actually land on screen right now. Every unchunked instanced
   * layer (map markers, connections, waterways, routes, combat
   * effects, army markers/models) used to unconditionally submit all three to
   * the GPU every frame — center is the only one usually in frame; the other
   * two only matter when the camera is near the horizontal wrap seam or
   * zoomed out far enough that its reach exceeds half the world width.
   */
  private visibleWorldCopies(): readonly number[] {
    if (!this.manifest.world.wrapX) return worldCopies(false);
    if (this.worldCopyCache.revision === this.camera.revision) return this.worldCopyCache.copies;
    const width = this.manifest.world.width;
    // Generous margin over the farthest any of these layers draws (routes
    // reach ~6_400) plus camera distance itself, so this
    // never under-culls a copy that could genuinely still be in view.
    const reach = this.camera.distance * 2.2 + 6_500;
    let copies: readonly number[];
    if (reach * 2 >= width) {
      copies = WORLD_COPY_INDICES; // zoomed out far enough that all three can matter
    } else {
      const targetX = ((this.camera.target[0] % width) + width) % width;
      const list: number[] = [1];
      if (targetX - reach < 0) list.push(0);
      if (targetX + reach > width) list.push(2);
      copies = list;
    }
    this.worldCopyCache.revision = this.camera.revision;
    this.worldCopyCache.copies = copies;
    return copies;
  }

  /** Draws `perCopyCount` instances (vertexCount verts each) once per world
   *  copy actually in view, instead of one draw covering all three blindly. */
  private armyPipelines!: Parameters<ArmyOverlays['drawActors']>[1];

  private configureArmyPipelines(): void {
    this.armyPipelines = {
      artilleryTargetPipeline: this.artilleryTargetPipeline,
      landShadowPipeline: this.landShadowPipeline, armyModelPipeline: this.armyModelPipeline,
      landModelPipeline: this.landModelPipeline, combatEffectPipeline: this.combatEffectPipeline,
      armyCompositionPipeline: this.armyCompositionPipeline, armyMarkerPipeline: this.armyMarkerPipeline,
    };
  }

  private readonly armyVisibility = {
    frustumPlanes: this.frustumPlanes,
    chunkIntersectsView: (x: number, z: number, radius: number) => this.chunkIntersectsView(x, z, radius),
  };
  private readonly drawCopies = this.drawWorldCopies.bind(this);
  private readonly drawIndexedCopies = this.drawIndexedWorldCopies.bind(this);
  private readonly drawChunks = this.drawChunkedInstances.bind(this);

  private drawWorldCopies(
    pass: GPURenderPassEncoder, vertexCount: number, perCopyCount: number, category: RenderCategory,
  ): void {
    for (const copy of this.visibleWorldCopies()) {
      pass.draw(vertexCount, perCopyCount, 0, copy * perCopyCount);
      this.recordTriangleDraw(category, (vertexCount / 3) * perCopyCount, perCopyCount);
    }
  }

  /** Same as drawWorldCopies but for an indexed (skinned-mesh) draw — matters
   *  most here, since each pruned instance also skips a full GPU skin. */
  private drawIndexedWorldCopies(
    pass: GPURenderPassEncoder, indexCount: number, perCopyCount: number, category: RenderCategory, copyMask=7,
  ): void {
    for (const copy of worldCopies(this.manifest.world.wrapX)) {
      if(!(copyMask & (1<<copy)))continue;
      pass.drawIndexed(indexCount, perCopyCount, 0, 0, copy * perCopyCount);
      this.recordIndexedDraw(category, indexCount, perCopyCount);
    }
  }

  private chunkIntersectsView(centerX: number, centerZ: number, radius: number): boolean {
    if (!sphereIntersectsHorizontalWorldWindow(
      centerX, radius, this.camera.target[0], this.manifest.world.width,
    )) return false;
    if (this.frustumPlanesRevision !== this.camera.revision) {
      extractFrustumPlanes(this.camera.viewProjection, this.frustumPlanes);
      this.frustumPlanesRevision = this.camera.revision;
    }
    return sphereIntersectsFrustum(this.frustumPlanes, centerX, this.sampleHeight(centerX, centerZ), centerZ, radius);
  }

  private updateVisibleTerrainChunks(): void {
    if (this.lastTerrainVisibilityRevision === this.camera.revision) return;
    this.lastTerrainVisibilityRevision = this.camera.revision;
    extractFrustumPlanes(this.camera.viewProjection, this.frustumPlanes);
    this.frustumPlanesRevision = this.camera.revision;
    const visibility=this.visibleTiles(this.frustumPlanes,0);
    this.terrainLodDraws=visibility.draws;
    this.terrainChunkCounts=visibility.chunks;
  }

  private visibleTiles(planes:Float32Array,base:number) {
    const eye = this.camera.position;
    const reach = terrainRange(this.camera.distance);
    const coarse = buildTerrainVisibility(
      this.manifest, this.camera.position, (x,z) => this.sampleHeight(x,z),
      (x,z,r) => sphereIntersectsHorizontalWorldWindow(x,r,this.camera.target[0],this.manifest.world.width)
        && (x-eye[0])**2 + (z-eye[2])**2 < (reach+r)**2
        && sphereIntersectsFrustum(planes,x,this.sampleHeight(x,z),z,r),
      this.qualityPreset.terrainLodScale,
    );
    const visibility=this.terrainTiles.visible(coarse,planes,base);
    const ids=visibility.instances;
    if(ids.length)this.device.queue.writeBuffer(this.visibleTerrainBuffer,base*4,ids);
    return visibility;
  }

  private drawChunkedInfrastructure(
    pass: GPURenderPassEncoder,
    ranges: Array<{ firstIndex: number; indexCount: number }>,
    category: 'roads' | 'hiddenLinks' | 'waterways',
    maximumDistance = 4_000,
  ): void {
    if (this.camera.distance >= maximumDistance) return;
    const chunksX = this.manifest.infrastructureChunks.chunksX;
    const chunksY = this.manifest.infrastructureChunks.chunksY;
    const chunkWidth = this.manifest.world.width / chunksX;
    const chunkHeight = this.manifest.world.height / chunksY;
    const radius = clamp(this.camera.distance * 1.48 + 720, 940, maximumDistance + 300);
    const chunkRadius = Math.hypot(chunkWidth, chunkHeight) * 0.6;
    for (const copy of worldCopies(this.manifest.world.wrapX)) {
      const visibleRanges: Array<{ firstIndex: number; indexCount: number }> = [];
      for (let chunkY = 0; chunkY < chunksY; chunkY += 1) {
        for (let chunkX = 0; chunkX < chunksX; chunkX += 1) {
          const range = ranges[chunkY * chunksX + chunkX];
          if (!range?.indexCount) continue;
          const centerX = (chunkX + 0.5) * chunkWidth + (copy - 1) * this.manifest.world.width;
          const centerZ = (chunkY + 0.5) * chunkHeight;
          if (Math.hypot(centerX - this.camera.target[0], centerZ - this.camera.target[2]) > radius + chunkRadius) continue;
          if (!this.chunkIntersectsView(centerX, centerZ, chunkRadius)) continue;
          visibleRanges.push(range);
          this.frameWorkload.visibleChunks[category] += 1;
        }
      }
      visibleRanges.sort((a, b) => a.firstIndex - b.firstIndex);
      let merged: { firstIndex: number; indexCount: number } | undefined;
      for (const range of visibleRanges) {
        if (merged && merged.firstIndex + merged.indexCount === range.firstIndex) {
          merged.indexCount += range.indexCount;
          continue;
        }
        if (merged) {
          pass.drawIndexed(merged.indexCount, 1, merged.firstIndex, 0, copy);
          this.recordIndexedDraw(category, merged.indexCount, 1);
        }
        merged = { ...range };
      }
      if (merged) {
        pass.drawIndexed(merged.indexCount, 1, merged.firstIndex, 0, copy);
        this.recordIndexedDraw(category, merged.indexCount, 1);
      }
    }
  }

  /** Borders and static markers share a chunk grid and cache draws until the camera moves. */
  private readonly chunkedInstanceCache = new WeakMap<InstanceLayer, {
    revision: number;
    visibleChunks: number;
    perCopy: Array<{ firstInstance: number; instanceCount: number }[]>;
  }>();

  private drawChunkedInstances(
    pass: GPURenderPassEncoder,
    layer: InstanceLayer,
    ranges: Array<{ firstInstance: number; instanceCount: number }>,
    category: 'borders' | 'debugLines',
    vertexCount: number,
  ): void {
    const copies = this.visibleWorldCopies();
    let cached = this.chunkedInstanceCache.get(layer);
    if (cached?.revision !== this.camera.revision) {
      const chunksX = this.manifest.borderChunks.chunksX;
      const chunksY = this.manifest.borderChunks.chunksY;
      const chunkWidth = this.manifest.world.width / chunksX;
      const chunkHeight = this.manifest.world.height / chunksY;
      const chunkRadius = Math.hypot(chunkWidth, chunkHeight) * 0.62;
      const perCopy: Array<{ firstInstance: number; instanceCount: number }[]> = [];
      let visibleChunks = 0;
      for (const copy of copies) {
        const copyOffset = (copy - 1) * this.manifest.world.width;
        const visibleRanges: Array<{ firstInstance: number; instanceCount: number }> = [];
        for (let chunkIndex = 0; chunkIndex < ranges.length; chunkIndex += 1) {
          const range = ranges[chunkIndex];
          if (!range?.instanceCount) continue;
          const centerX = (chunkIndex % chunksX + 0.5) * chunkWidth + copyOffset;
          const centerZ = (Math.floor(chunkIndex / chunksX) + 0.5) * chunkHeight;
          if (!this.chunkIntersectsView(centerX, centerZ, chunkRadius)) continue;
          visibleRanges.push(range);
          visibleChunks += 1;
        }
        visibleRanges.sort((a, b) => a.firstInstance - b.firstInstance);
        const merged: Array<{ firstInstance: number; instanceCount: number }> = [];
        for (const range of visibleRanges) {
          const last = merged[merged.length - 1];
          if (last && last.firstInstance + last.instanceCount === range.firstInstance) {
            last.instanceCount += range.instanceCount;
            continue;
          }
          merged.push({ ...range });
        }
        perCopy[copy] = merged;
      }
      cached = { revision: this.camera.revision, visibleChunks, perCopy };
      this.chunkedInstanceCache.set(layer, cached);
    }
    if (category === 'borders') this.frameWorkload.visibleChunks.borders += cached.visibleChunks;
    pass.setBindGroup(1, layer.bindGroup);
    for (const copy of copies) {
      for (const merged of cached.perCopy[copy] ?? []) {
        pass.draw(vertexCount, merged.instanceCount, 0, copy * layer.count + merged.firstInstance);
        this.recordTriangleDraw(category, (vertexCount / 3) * merged.instanceCount, merged.instanceCount);
      }
    }
  }

  private recordIndexedDraw(category: RenderCategory, indexCount: number, instances: number): void {
    this.recordTriangleDraw(category, Math.floor(indexCount / 3) * instances, instances);
  }

  private recordTriangleDraw(category: RenderCategory, triangles: number, instances: number): void {
    this.frameWorkload.drawCalls += 1;
    this.frameWorkload.triangles += triangles;
    this.frameWorkload.instances += instances;
    this.frameWorkload.trianglesByCategory[category] += triangles;
  }

  private pickProvince(clientX: number, clientY: number): { raycastMs: number; hoverUiMs: number } {
    const started = performance.now();
    const id = this.provinceAtScreenPoint(clientX, clientY);
    return this.finishPicking(id, started);
  }

  private provinceAtScreenPoint(clientX: number, clientY: number): number {
    const point = this.groundPointAt(clientX, clientY);
    return point ? this.sampleProvince(point[0], point[1]) : 0;
  }

  private selectProvinceAt(clientX: number, clientY: number): void {
    const action = resolvePrimaryClick(this.provinceAtScreenPoint(clientX, clientY));
    const encodedId = action.kind === 'select' ? action.encodedProvinceId : 0;
    if (encodedId === this.selectedId) return;
    this.selectedId = encodedId;
    this.onProvinceSelected?.(encodedId ? this.toHoverInfo(encodedId) : null);
  }

  /** Encoded (1-based) id of the selected province, or 0 when nothing is selected. */
  get selectedProvinceId(): number {
    return this.selectedId;
  }

  clearProvinceSelection(): void {
    if (!this.selectedId) return;
    this.selectedId = 0;
    this.onProvinceSelected?.(null);
  }

  private finishPicking(encodedId: number, started: number): { raycastMs: number; hoverUiMs: number } {
    const raycastMs = performance.now() - started;
    const hoverStarted = performance.now();
    this.updateHover(encodedId);
    return { raycastMs, hoverUiMs: performance.now() - hoverStarted };
  }

  sampleHeight(worldX: number, worldZ: number): number {
    return sampleElevation(
      this.heightData,
      this.manifest.fields.height,
      this.manifest.world.width,
      this.manifest.world.height,
      worldX,
      worldZ,
    );
  }

  private sampleProvince(worldX: number, worldZ: number): number {
    if (!this.manifest.world.wrapX && (worldX < 0 || worldX >= this.manifest.world.width
      || worldZ < 0 || worldZ >= this.manifest.world.height)) return 0;
    return sampleWrappedField(
      this.provinceData,
      this.manifest.fields.provinceIds,
      this.manifest.world.width,
      this.manifest.world.height,
      worldX,
      worldZ,
    );
  }

  private updateHover(encodedId: number, force = false): void {
    if (encodedId === this.hoveredId && !force) {
      if (encodedId !== 0) this.onHover?.(this.toHoverInfo(encodedId), this.pointer.x, this.pointer.y);
      return;
    }
    this.hoveredId = encodedId;
    this.onHover?.(encodedId === 0 ? null : this.toHoverInfo(encodedId), this.pointer.x, this.pointer.y);
  }

  private toHoverInfo(encodedId: number): HoverInfo | null {
    return createHoverInfo(encodedId, this.provinceById, this.countryById, this.provinceOwners);
  }

  private sampleWaterway(worldX: number, worldZ: number): boolean {
    if (!this.manifest.world.wrapX && (worldX < 0 || worldX >= this.manifest.world.width
      || worldZ < 0 || worldZ >= this.manifest.world.height)) return false;
    const field = this.manifest.fields.navigation;
    const x = wrap(Math.floor(worldX / this.manifest.world.width * field.width), field.width);
    const y = clamp(Math.floor(worldZ / this.manifest.world.height * field.height), 0, field.height - 1);
    const index = y * field.width + x;
    return (this.waterwayMask[index >>> 3] & (1 << (index & 7))) !== 0;
  }

  private refreshDiplomacyTexture(): void {
    const data = buildDiplomacyColorData(
      this.manifest.politics.countries,
      this.diplomaticRelations,
      this.playerCountryId,
      this.treatyColors,
    );
    if (this.canvas2d) {
      this.canvas2d.updateDiplomacy(data, this.playerCountryId);
      return;
    }
    if (!this.deviceReady) return;
    this.device.queue.writeTexture(
      { texture: this.diplomacyColorTexture },
      data.buffer as ArrayBuffer,
      { bytesPerRow: data.length, rowsPerImage: 1 },
      [data.length / 4, 1],
    );
  }

  private notifyDiplomacyChange(): void {
    this.onDiplomacyChange?.(this.getDiplomacyState());
  }

  private updateStats(): void {
    if (!this.onStats) {
      this.statsFrameCountdown = 0;
      return;
    }
    if (++this.statsFrameCountdown < 20) return;
    this.statsFrameCountdown = 0;
    const performance = this.performanceMonitor.snapshot();
    this.onStats?.({
      fps: performance.frame.average > 0 ? 1000 / performance.frame.average : 0,
      frameMs: performance.frame.average,
      camera: [this.camera.target[0], this.camera.target[2], this.camera.position[1]],
      distance: this.camera.distance,
      hoveredProvince: this.hoveredId ? this.hoveredId - 1 : null,
      trees: this.manifest.buffers.trees.count,
      buildings: this.manifest.buffers.buildings.count,
      borderEdges: this.manifest.buffers.borders.count,
      emittedRoads: this.manifest.counts.emittedRoads,
      hiddenRoads: this.manifest.counts.hiddenRoads,
      riverSystems: this.manifest.counts.riverSystems,
      riverSegments: this.manifest.counts.riverSegments,
      canalSegments: this.manifest.counts.canalSegments,
      targetElevation: this.sampleHeight(this.camera.target[0], this.camera.target[2]),
      targetProvince: (() => {
        const encoded = this.sampleProvince(this.camera.target[0], this.camera.target[2]);
        return encoded ? encoded - 1 : null;
      })(),
      performance,
    });
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function wrap(value: number, size: number): number {
  return ((value % size) + size) % size;
}

function buildWaterwayMask(navigationData: Uint8Array, pixelCount: number, decks: BridgeDecks): Uint8Array {
  const mask = new Uint8Array(Math.ceil(pixelCount / 8));
  for (let index = 0; index < pixelCount; index += 1) {
    const offset = index * 4;
    if (navigationData[offset] > 128) decks.include(navigationData,index);
    if (navigationData[offset + 2] > 114 || navigationData[offset + 3] > 114) {
      mask[index >>> 3] |= 1 << (index & 7);
    }
  }
  return mask;
}
