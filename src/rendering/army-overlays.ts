import { ROUTE_DETAIL_LIMIT, ROUTE_FACETS, ROUTE_FOLLOW_HIDE, ROUTE_NEAR } from '../shaders/order-style';
import { WAKE_VERTICES } from '../shaders/land-shadows';
import { hullSize } from '../../unit-art/collection/tonnage';
import { GANGWAY_PARTS } from '../shaders/gangway';
import { INSTANCE_SIZE, POSE_SIZE, SUPPORT } from '../shaders/actor-support';
import { CAMPAIGN_MODELS, isAircraftKind, isShipKind } from './army-map-presentation';
import type { QualityLevel } from '../graphics/quality';
import { ArmyPicker } from '../client/army-picker';
import type { ArmyPickEntry } from './army-motion';
import type { StrategyCamera } from './camera';
import { FALL_DISTANCE, FALL_SECONDS } from './air-effects';
import { EFFECT_STRIDE } from './combat-effects';
import { designNumber, designFor, type Design } from '../../unit-art/collection/catalog';
import { ModelStream } from './model-stream';
import { createInstanceLayer, releaseInstanceLayer } from './instance-layer';
import { growFloat32Buffer } from './buffer-capacity';
import { landStateForFlags } from './land-animation';
import { loadLandModel, loadLandEffects, type LandModel } from './land-model';
import type { RenderCategory } from './performance-monitor';
import type { InstanceLayer } from './renderer-types';
import type { WorldManifest } from './types';
import { sphereIntersectsFrustum, worldCopies } from './visibility';
import { EMBARKATION_PIER_DISTANCE } from './shore-transfer';
import { ARTILLERY_TARGET_VERTEX_COUNT } from '../shaders/artillery-targets';

export const COMBAT_EFFECT_MAX_DISTANCE = 5_000;
const emptyModels = new Float32Array();

type DrawCopies = (pass: GPURenderPassEncoder, count: number, instances: number, category: RenderCategory, copyMask?: number) => void;

interface ArmyVisibility {
  frustumPlanes: Float32Array;
  chunkIntersectsView(x: number, z: number, radius: number): boolean;
}

interface SceneryBatch {
  layer: InstanceLayer;
  bounds: Float32Array;
  cameraRevision: number;
  copyMask: number;
}

interface ArmyPipelines {
  landShadowPipeline: GPURenderPipeline;
  armyModelPipeline: GPURenderPipeline;
  landModelPipeline: GPURenderPipeline;
  combatEffectPipeline: GPURenderPipeline;
  armyCompositionPipeline: GPURenderPipeline;
  armyMarkerPipeline: GPURenderPipeline;
  artilleryTargetPipeline: GPURenderPipeline;
}

interface UnitBatch {
  kind: number;
  family: string;
  design?: Design;
  model?: LandModel;
  layer: InstanceLayer;
  scratch: Float32Array;
  copyMask: number;
  selected: boolean;
}

// Direct renderer previews may have no sideband. Never fill in a hidden
// convoy level. Live armies always supply a projected design number.
const defaults=CAMPAIGN_MODELS.map((name,kind)=>designFor(kind===4?'armored-car-l4':kind===2?'medium-tank':
  kind===5?'transport-unknown':name));

/** Owns dynamic overlay buffers and land model presentation for one renderer. */
export class ArmyOverlays {
  private combatMaterial?: GPUBindGroup;
  /** Dynamic army-stack markers. Buffers grow with the visible state; the used prefix is
   *  drawn. Rewritten from authoritative GameState when the army set changes. */
  private armyMarkers?: InstanceLayer;
  private visibleArmyModels?: InstanceLayer;
  private landUnits: UnitBatch[]=[];
  private batches=new Map<number,UnitBatch>();
  private stream?: ModelStream;
  private modelLayout?: GPUBindGroupLayout;
  private wanted=new Map<number,number>();
  private disposed=false;
  private variants:Float32Array=new Float32Array(4096);
  private static readonly ARMY_MARKER_CAPACITY = 1_024;
  private static readonly ARMY_MODEL_CAPACITY = 4_096;
  private armyModelSource: Float32Array = new Float32Array(ArmyOverlays.ARMY_MODEL_CAPACITY * 16);
  private poses: Float32Array = emptyModels;
  private modelDetails:Float32Array=new Float32Array(ArmyOverlays.ARMY_MODEL_CAPACITY*2);
  private armyModelSourceCount = 0;
  private readonly landTransitions = new Map<number,{state:number;previous:number;at:number}>();
  private armyUploadScratch: Float32Array = new Float32Array(4096*16);
  private landGhosts: Array<{records:Float32Array;designs?:Float32Array;poses?:Float32Array;until:number}> = [];
  private armyModelSourceRevision = 0;
  private readonly visibleArmyModelState = { sourceRevision: -1, cameraRevision: -1 };
  private visibleArmyModelScratch: Float32Array = new Float32Array(ArmyOverlays.ARMY_MODEL_CAPACITY * 16);
  /** Pooled world-space combat effects (see CombatEffectPool). 12 floats each. */
  private combatEffects?: InstanceLayer;
  private fieldworks?: SceneryBatch;
  private piers?: SceneryBatch;
  private static readonly COMBAT_EFFECT_CAPACITY = 384;
  /** Own-army movement/attack routes (line mode 3), one LineRecord per segment. */
  private routeLines?: InstanceLayer;
  private static readonly ROUTE_SEGMENT_CAPACITY = 4_096;
  private artilleryTargets?: InstanceLayer;
  static readonly ARTILLERY_TARGET_CAPACITY = 256;

  constructor(
    private readonly device: GPUDevice,
    private readonly lineLayout: GPUBindGroupLayout,
    private readonly camera: StrategyCamera,
    private readonly world: WorldManifest['world'],
    private quality: QualityLevel,
  ) {}

  private async loadFamily(unit: (typeof this.landUnits)[number], layout: GPUBindGroupLayout): Promise<void> {
    try {
      const next = await loadLandModel(this.device, layout, unit.family);
      if(this.disposed) { next.dispose(); return; }
      unit.model?.dispose();
      unit.model = next;
    } catch (error) {
      console.warn('Could not load ' + unit.family + ' campaign asset', error);
    }
  }

  setQuality(quality: QualityLevel): void {
    this.quality = quality;
    this.visibleArmyModelState.cameraRevision=-1;
  }

  async warmModels(landModelLayout: GPUBindGroupLayout, combatMaterialLayout: GPUBindGroupLayout): Promise<void> {
    this.modelLayout=landModelLayout;
    this.stream=new ModelStream(this.device,landModelLayout);
    const [material]=await Promise.all([loadLandEffects(this.device,combatMaterialLayout),this.stream.ready()]);
    this.combatMaterial=material;
  }

  get modelStatistics() { return this.stream?.statistics; }

  dispose() {
    this.disposed=true;
    this.stream?.dispose();
    for(const batch of this.landUnits) {
      if(!batch.design) batch.model?.dispose();
      releaseInstanceLayer(batch.layer);
    }
    this.landUnits=[];
    this.batches.clear();
  }

  /** Allocate initial record buffers; larger campaigns grow them on demand. */
  initialize(): void {
    const zero = new Float32Array(ArmyOverlays.ARMY_MARKER_CAPACITY * 28);
    this.armyMarkers = createInstanceLayer(this.device,
      'army stack markers', zero.buffer as ArrayBuffer, 0, 0, this.lineLayout,
    );
    const zeroModels = new Float32Array(ArmyOverlays.ARMY_MODEL_CAPACITY * INSTANCE_SIZE);
    this.visibleArmyModels = createInstanceLayer(this.device,
      'visible army formation models', zeroModels.buffer as ArrayBuffer, 0, 0, this.lineLayout,
    );
    const zeroRoutes = new Float32Array(ArmyOverlays.ROUTE_SEGMENT_CAPACITY * 8);
    this.routeLines = createInstanceLayer(this.device,
      'order routes', zeroRoutes.buffer as ArrayBuffer, 0, 3, this.lineLayout,
    );
    const targetRecords = new Float32Array(ArmyOverlays.ARTILLERY_TARGET_CAPACITY * 8);
    this.artilleryTargets = createInstanceLayer(this.device,
      'artillery targets', targetRecords.buffer as ArrayBuffer, 0, 0, this.lineLayout,
    );
    const scenery = (label: string): SceneryBatch => ({
      layer: createInstanceLayer(this.device, label, new Float32Array(256 * 16).buffer, 0, 65536, this.lineLayout),
      bounds: new Float32Array(256 * 3), cameraRevision: -1, copyMask: 0,
    });
    this.fieldworks = scenery('fieldworks and shore cargo');
    this.piers = scenery('embarkation piers');
    const zeroEffects = new Float32Array(ArmyOverlays.COMBAT_EFFECT_CAPACITY * EFFECT_STRIDE);
    this.combatEffects = createInstanceLayer(this.device,
      'combat effects', zeroEffects.buffer as ArrayBuffer, 0, 0, this.lineLayout,
    );
  }

  private ensureLayerCapacity(layer: InstanceLayer, requiredBytes: number): void {
    if (requiredBytes <= layer.buffer.size) return;
    let size = Math.max(4, layer.buffer.size);
    while (size < requiredBytes) size *= 2;
    const buffer = this.device.createBuffer({
      label: 'grown army overlay records', size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    const bindGroup = this.device.createBindGroup({ layout: this.lineLayout, entries: [
      { binding: 0, resource: { buffer } }, { binding: 1, resource: { buffer: layer.params } },
    ] });
    layer.buffer.destroy();
    layer.buffer = buffer;
    layer.bindGroup = bindGroup;
  }

  setFieldworks(records: Float32Array, count: number, piers?: Float32Array, pierCount = 0): void {
    this.setScenery(this.fieldworks, records, count);
    this.setScenery(this.piers, piers ?? emptyModels, pierCount);
  }

  private setScenery(batch: SceneryBatch | undefined, records: Float32Array, count: number): void {
    if (!batch || (!count && !batch.layer.count)) return;
    const { layer, bounds } = batch;
    layer.count = count;
    batch.cameraRevision = -1;
    for (let i = 0; i < count; i++) {
      const offset = i * 16, type = records[offset + 2];
      const half = (type === 1 || type === 2 || type === 4) ? records[offset + 3] * .5 : 0;
      const heading = records[offset + 7];
      bounds.set([records[offset] + Math.sin(heading) * half, records[offset + 1] - Math.cos(heading) * half,
        half + (type === 3 ? Math.hypot(records[offset + 8], records[offset + 9]) : 0) + 8], 3 * i);
    }
    if (count) {
      this.device.queue.writeBuffer(layer.buffer, 0, records.buffer as ArrayBuffer, records.byteOffset, count * 64);
      this.device.queue.writeBuffer(layer.params, 0, new Uint32Array([count, 65536, 0, 0]));
    }
  }

  setCombatEffects(records: Float32Array, count: number): void {
    if (!this.combatEffects) return;
    const capped = Math.min(count, ArmyOverlays.COMBAT_EFFECT_CAPACITY);
    // Most strategic-map frames have no active combat effects. Avoid a new
    // typed-array allocation and GPU queue.writeBuffer every empty frame.
    // Still upload one zero when the last visible effect expires.
    if (capped === 0 && this.combatEffects.count === 0) return;
    if (capped > 0) {
      this.device.queue.writeBuffer(
        this.combatEffects.buffer, 0,
        records.buffer as ArrayBuffer, records.byteOffset, capped * EFFECT_STRIDE * 4,
      );
    }
    this.device.queue.writeBuffer(
      this.combatEffects.params, 0, new Uint32Array([Math.max(1, capped), 0, 1, 0]),
    );
    this.combatEffects.count = capped;
  }
  /**
   * Replace the drawn order-route polylines. `records` is 8 floats per segment
   * a = x0,z0,x1,z1. b = color, remaining world distance, withdrawal, flags.
   * Flags mark wings (1) and dimmed orders (2). Negative distance is queued.
   */
  setOrderRoutes(records: Float32Array, count: number): void {
    if (!this.routeLines) return;
    const capped = Math.min(count, ArmyOverlays.ROUTE_SEGMENT_CAPACITY);
    if (capped > 0) {
      this.device.queue.writeBuffer(
        this.routeLines.buffer, 0,
        records.buffer as ArrayBuffer, records.byteOffset, capped * 8 * 4,
      );
    }
    this.device.queue.writeBuffer(
      this.routeLines.params, 0, new Uint32Array([Math.max(1, capped), 3, 1, 0]),
    );
    this.routeLines.count = capped;
  }

  setArtilleryTargets(records: Float32Array, count: number): void {
    const layer = this.artilleryTargets;
    if (!layer) return;
    layer.count = Math.min(count, ArmyOverlays.ARTILLERY_TARGET_CAPACITY);
    if (layer.count === 0) return;
    this.device.queue.writeBuffer(layer.buffer, 0,
      records.buffer as ArrayBuffer, records.byteOffset, layer.count * 8 * 4);
    this.device.queue.writeBuffer(layer.params, 0, new Uint32Array([layer.count, 0, 0, 0]));
  }

  /**
   * Replace the drawn army markers. `records` is 28 floats per stack; see
   * `armyMarkerShader`. `count` stacks are drawn; the rest of the capacity is
   * ignored. Cheap: one buffer write, no pipeline or bind-group churn.
   */
  setArmyMarkers(
    records: Float32Array, count: number,
    pickList: ReadonlyArray<ArmyPickEntry> | undefined,
    elapsed: number, modelRecords: Float32Array = emptyModels, modelCount = 0, details?:Float32Array, designs?:Float32Array, poses?:Float32Array,
  ): void {
    if (!this.armyMarkers) return;
    const capped = count;
    this.ensureLayerCapacity(this.armyMarkers, capped * 28 * 4);
    if (capped > 0) {
      for (let index = 0; index < capped; index += 1) records[index * 28 + 27] = elapsed;
      this.device.queue.writeBuffer(
        this.armyMarkers.buffer, 0,
        records.buffer as ArrayBuffer, records.byteOffset, capped * 28 * 4,
      );
    }
    this.device.queue.writeBuffer(
      this.armyMarkers.params, 0, new Uint32Array([Math.max(1, capped), 0, 1, 0]),
    );
    this.armyMarkers.count = capped;
    if (this.visibleArmyModels) {
      this.landGhosts=this.landGhosts.filter(ghost=>ghost.until>elapsed);
      const ghostCount = this.landGhosts.reduce((sum, ghost) => sum + ghost.records.length / 16, 0);
      this.armyUploadScratch = growFloat32Buffer(this.armyUploadScratch, (modelCount + ghostCount) * 16);
      let cappedModels = modelCount;
      this.variants=growFloat32Buffer(this.variants,modelCount+ghostCount);
      this.variants.fill(0,0,modelCount+ghostCount);
      if(designs) this.variants.set(designs.subarray(0,modelCount));
      this.poses=growFloat32Buffer(this.poses,(modelCount+ghostCount)*POSE_SIZE);
      this.poses.fill(0,0,(modelCount+ghostCount)*POSE_SIZE);
      if(poses) this.poses.set(poses.subarray(0,modelCount*POSE_SIZE));
      this.modelDetails=growFloat32Buffer(this.modelDetails,(modelCount+ghostCount)*2);
      // Two mesh-only channels: turn origin or reaction time, and opacity.
      // Counters still receive their original count and health.
      for(let i=0;i<cappedModels;i++){
        this.modelDetails[2*i]=details?.[2*i]??modelRecords[i*16+7];
        this.modelDetails[2*i+1]=details?.[2*i+1]??1;
      }
      this.armyUploadScratch.set(modelRecords.subarray(0,cappedModels*16));
      modelRecords=this.armyUploadScratch;
      for(const ghost of this.landGhosts){
        const count=ghost.records.length/16;
        if(ghost.poses)this.poses.set(ghost.poses,cappedModels*POSE_SIZE);
        if(ghost.designs) this.variants.set(ghost.designs.subarray(0,count),cappedModels);
        modelRecords.set(ghost.records.subarray(0,count*16),cappedModels*16);cappedModels+=count;
      }
      const activePhases=new Set<number>();
      if (cappedModels > 0) {
        for (let index = 0; index < cappedModels; index += 1) {
          const offset=index*16;
          const flags=modelRecords[offset+6];
          if(!(flags&16)) {
            const phase=modelRecords[offset+9];activePhases.add(phase);
            const state=isAircraftKind(modelRecords[offset+3])
              ? (flags & 64 ? 2 : flags & 128 ? 1 : 0) : landStateForFlags(flags);
            let transition=this.landTransitions.get(phase);
            if(!transition) transition={state,previous:state,at:elapsed-2};
            else if(transition.state!==state)transition={state,previous:transition.state,at:elapsed};
            this.landTransitions.set(phase,transition);
            modelRecords[offset+6]=flags | (transition.previous<<8);
            modelRecords[offset+10]=transition.at;
          }
          modelRecords[offset+15]=(flags&16) ? modelRecords[offset+10] : elapsed;
        }
      }
      for(const phase of this.landTransitions.keys())if(!activePhases.has(phase))this.landTransitions.delete(phase);
      this.armyModelSourceCount = cappedModels;
      this.armyModelSource = growFloat32Buffer(this.armyModelSource, cappedModels * 16);
      if (cappedModels > 0) this.armyModelSource.set(modelRecords.subarray(0, cappedModels * 16));
      this.armyModelSourceRevision += 1;
    }
    this.armyPicker.update(pickList ?? [], elapsed);
  }

  private batch(kind:number, variant:number):UnitBatch {
    const design=designNumber(variant) ?? defaults[kind];
    const key=design?.index ?? -kind-1;
    let unit=this.batches.get(key);
    if(!unit) {
      const family=design?.id ?? CAMPAIGN_MODELS[kind];
      const scratch=new Float32Array(INSTANCE_SIZE*4);
      const layer=createInstanceLayer(this.device,'visible '+family,scratch.buffer,0,kind,this.lineLayout);
      unit={kind,family,design,layer,scratch,copyMask:0,selected:false};
      this.batches.set(key,unit);
      this.landUnits.push(unit);
      if(!design && this.modelLayout) void this.loadFamily(unit,this.modelLayout);
    }
    return unit;
  }

  private sendVisible(layer:InstanceLayer,records:Float32Array,count:number) {
    layer.count=count;
    if(!count) return;
    this.ensureLayerCapacity(layer,count*INSTANCE_SIZE*4);
    this.device.queue.writeBuffer(layer.buffer,0,records.buffer as ArrayBuffer,0,count*INSTANCE_SIZE*4);
    this.device.queue.writeBuffer(layer.params,0,new Uint32Array([count,0,1,0]));
  }

  /** One frustum walk for both contacts and meshes, independent of how
   * many designs exist in the collection. Unseen groups never request art. */
  private groupVisible(view:ArmyVisibility,drawDistance:number) {
    const state=this.visibleArmyModelState;
    if(state.sourceRevision===this.armyModelSourceRevision && state.cameraRevision===this.camera.revision) return;
    state.sourceRevision=this.armyModelSourceRevision;
    state.cameraRevision=this.camera.revision;
    this.wanted.clear();
    for(const unit of this.landUnits) {
      unit.layer.count=0;
      unit.copyMask=0;
      unit.selected=false;
      if(unit.design) unit.model=undefined;
    }
    const source=this.armyModelSource;
    const copies=worldCopies(this.world.wrapX);
    let count=0;
    if(this.camera.distance<drawDistance) for(let i=0;i<this.armyModelSourceCount;i++){
      const k=i*16,kind=source[k+3],flags=source[k+6];
      if(this.modelDetails[i*2+1]===0 && !(flags&16)) continue;
      const x=source[k],z=source[k+1];
      let mask=0;
      for(const copy of copies) {
        const px=x+(copy-1)*this.world.width;
        const projected = this.poses[i*POSE_SIZE] === SUPPORT.flight;
        const visible=projected ? sphereIntersectsFrustum(view.frustumPlanes,px,this.poses[i*POSE_SIZE+4],z,18)
          || sphereIntersectsFrustum(view.frustumPlanes,px + (source[k+12]-x),this.poses[i*POSE_SIZE+8],source[k+13],18)
          || view.chunkIntersectsView(px,z,36) : isAircraftKind(kind) ? view.chunkIntersectsView(px,z,48) :
          isShipKind(kind) ? sphereIntersectsFrustum(view.frustumPlanes,px,.35,z,22) :
            view.chunkIntersectsView(px,z,12);
        if(visible) mask |= 1<<copy;
      }
      if(!mask) continue;
      const unit=this.batch(kind,this.variants[i]);
      const offset=unit.layer.count++*INSTANCE_SIZE;
      unit.scratch=growFloat32Buffer(unit.scratch,offset+INSTANCE_SIZE);
      unit.scratch.set(source.subarray(k,k+16),offset);
      unit.scratch.set(this.poses.subarray(i*POSE_SIZE,(i+1)*POSE_SIZE),offset+16);
      unit.scratch[offset+4]=this.modelDetails[i*2];
      unit.scratch[offset+5]=(flags&16)?1:this.modelDetails[i*2+1];
      unit.copyMask|=mask;
      if(flags&1) unit.selected=true;
      if(isShipKind(kind)){
        // Scripted replays and previews have no motion history. Use the
        // actual hull dimensions for the straight wake on those records.
        if(unit.scratch[offset+16]!==SUPPORT.vessel && unit.design && (flags&2)){
          const size=hullSize(unit.design);
          if(size)unit.scratch.set([SUPPORT.vessel,size.beam*.5,size.length*.5,.92,
            0,3.16,0,4.26,0,3.16,0,4.26],offset+16);
        }
        continue;
      }
      this.visibleArmyModelScratch=growFloat32Buffer(this.visibleArmyModelScratch,(count+1)*INSTANCE_SIZE);
      // The contact pass needs the same absolute deck / runway heights.
      this.visibleArmyModelScratch.set(unit.scratch.subarray(offset,offset+INSTANCE_SIZE),count++*INSTANCE_SIZE);
    }
    if(this.visibleArmyModels) this.sendVisible(this.visibleArmyModels,this.visibleArmyModelScratch,count);
    for(const unit of this.landUnits) if(unit.layer.count) {
      this.sendVisible(unit.layer,unit.scratch,unit.layer.count);
      if(unit.design && (this.camera.distance<(this.quality==='low'?258:650) || unit.selected))
        this.wanted.set(unit.design.index,(unit.selected?10000:0)+unit.layer.count);
    }
  }

  private updateSceneryVisibility(batch: SceneryBatch | undefined, view: ArmyVisibility): void {
    if (!batch || batch.cameraRevision === this.camera.revision) return;
    batch.cameraRevision = this.camera.revision;
    batch.copyMask = 0;
    for (const copy of worldCopies(this.world.wrapX)) {
      const shift = (copy - 1) * this.world.width;
      for (let i = 0; i < batch.layer.count; i++) {
        const offset = i * 3;
        const { bounds } = batch;
        if (view.chunkIntersectsView(bounds[offset] + shift, bounds[offset + 1], bounds[offset + 2])) {
          batch.copyMask |= 1 << copy;
          break;
        }
      }
    }
  }

  updateVisibleUnitModels(view: ArmyVisibility,drawDistance=1900): void {
    this.updateSceneryVisibility(this.fieldworks, view);
    this.updateSceneryVisibility(this.piers, view);
    this.groupVisible(view,drawDistance);
    const mib=this.quality==='low'?24:this.quality==='medium'?44:this.quality==='ultra'?96:64;
    this.stream?.update(this.wanted,mib*1048576);
    for(const unit of this.landUnits) if(unit.design && unit.layer.count) {
      unit.model=this.stream?.visible(unit.design);
    }
  }

  get modelCount(): number { return this.armyModelSourceCount; }

  readonly armyPicker = new ArmyPicker();

  resetActors() {
    this.landGhosts.length=0;
    this.landTransitions.clear();
    this.armyPicker.clear();
  }

  /** Called only for an authoritative destroyed event, using the last visible models. */
  showArmyDestruction(records: Float32Array, elapsed: number,designs?:Float32Array,poses?:Float32Array): void {
    const copy=records.slice(0,64);
    for(let offset=0;offset<copy.length;offset+=16){
      const flying=isAircraftKind(copy[offset+3]) && Boolean(copy[offset+6]&128);
      copy[offset+6]=16 | (flying ? 128 : 0);
      copy[offset+9]=elapsed;
      copy[offset+10]=elapsed;
      copy[offset+12]=copy[offset]+(flying ? Math.sin(copy[offset+7])*FALL_DISTANCE : 0);
      copy[offset+13]=copy[offset+1]-(flying ? Math.cos(copy[offset+7])*FALL_DISTANCE : 0);
      copy[offset+14]=flying ? FALL_SECONDS : 0;
    }
    if(this.landGhosts.length>=32)this.landGhosts.shift();
    this.landGhosts.push({records:copy,designs:designs?.slice(0,4),poses:poses?.slice(0,4*POSE_SIZE),until:elapsed+5});
  }
  aircraftTip(design:number): [number,number,number] | undefined {
    const metadata=this.stream?.loaded(design)?.metadata;
    const point=metadata?.sockets?.['Tip.R'];
    if(!metadata || !point)return;
    const k=metadata.scale;
    return [point[0]*k,point[1]*k,point[2]*k];
  }

  landWeaponSocket(kind:number,mount=0,design=0){
    const model=(design?this.stream?.loaded(design):undefined) ??
      this.landUnits.find(unit=>unit.kind===kind && (!unit.design || !design))?.model;
    if(!model)return;
    const extra=mount>0?model.extraMounts[mount-1]:undefined;
    if(mount>0 && !extra)return;
    return {point:extra?.point??model.fireMuzzle,pivot:extra?.pivot??model.turretPivot,scale:model.metadata.scale,
      restYaw:extra?.restYaw??0,mountCount:1+model.extraMounts.length};

  }

  navalHullRadius(kind: number): number | undefined {
    if(kind===5) return 14.4;
    return this.landUnits.find(unit => unit.kind === kind)?.model?.hullRadius;
  }

  drawRoutes(pass: GPURenderPassEncoder, drawCopies: DrawCopies): void {
    const distance = this.camera.distance;
    if (distance <= ROUTE_NEAR || (this.camera.follow.id && distance < ROUTE_FOLLOW_HIDE)) return;
    if (this.routeLines && this.routeLines.count > 0) {
      pass.setBindGroup(1, this.routeLines.bindGroup);
      const facets = distance < ROUTE_DETAIL_LIMIT ? ROUTE_FACETS : 1;
      drawCopies(pass, 6 * facets, this.routeLines.count, 'debugLines');
    }
  }

  private drawScenery(
    batch: SceneryBatch | undefined, distance: number, pass: GPURenderPassEncoder,
    pipeline: GPURenderPipeline, drawCopies: DrawCopies,
  ): void {
    if (!batch?.layer.count || !batch.copyMask || this.camera.distance >= distance) return;
    pass.setPipeline(pipeline);
    pass.setBindGroup(1, batch.layer.bindGroup);
    drawCopies(pass, batch === this.piers ? 36 * GANGWAY_PARTS : 6 * 4 * 8 * 6, batch.layer.count, 'roadFurniture', batch.copyMask);
  }

  drawModels(
    pass: GPURenderPassEncoder, pipelines: Pick<ArmyPipelines, 'armyModelPipeline' | 'landModelPipeline'>,
    drawDistance: number, drawCopies: DrawCopies, drawIndexedCopies: DrawCopies,
  ): void {
    this.drawScenery(this.fieldworks, drawDistance, pass, pipelines.armyModelPipeline, drawCopies);
    this.drawScenery(this.piers, EMBARKATION_PIER_DISTANCE, pass, pipelines.armyModelPipeline, drawCopies);
    for (const unit of this.landUnits) {
      if (!unit.model || !unit.layer?.count || this.camera.distance >= drawDistance) continue;
      const distance = this.quality === 'medium'
        ? this.camera.distance / 0.8 : this.camera.distance;
      let lod = this.quality === 'low' ? (distance < 250 ? 1 : 2) : distance < 180 ? 0 : distance < 600 ? 1 : 2;
      lod=Math.min(lod,unit.model.lods.length-1);
      while(lod+1<unit.model.lods.length && unit.layer.count*unit.model.lods[lod].indexCount/3>300000)lod++;
      const mesh = unit.model.lods[lod];
      pass.setPipeline(pipelines.landModelPipeline);
      pass.setBindGroup(1,unit.layer.bindGroup);
      pass.setBindGroup(2,unit.model.resources);
      pass.setVertexBuffer(0,mesh.positions);
      pass.setVertexBuffer(1,mesh.normals);
      pass.setVertexBuffer(2,mesh.texcoords);
      pass.setVertexBuffer(3,mesh.joints);
      pass.setVertexBuffer(4,mesh.weights);
      pass.setVertexBuffer(5,mesh.shade);
      pass.setIndexBuffer(mesh.indices,mesh.indexFormat);
      drawIndexedCopies(pass,mesh.indexCount,unit.layer.count,'roadFurniture',unit.copyMask);
    }
  }

  drawActors(
    pass: GPURenderPassEncoder, pipelines: ArmyPipelines, drawDistance: number, debugView: number,
    drawCopies: DrawCopies, drawIndexedCopies: DrawCopies,
  ): void {
    if (this.camera.distance < drawDistance) {
      pass.setPipeline(pipelines.landShadowPipeline);
      if(this.visibleArmyModels?.count){
        pass.setBindGroup(1,this.visibleArmyModels.bindGroup);
        drawCopies(pass,6,this.visibleArmyModels.count,'roadFurniture');
      }
      // Curve and drape only the ship trails. Keep boots, wheels and
      // aircraft on the single-quad contact pass.
      if(this.camera.distance<655)for(const unit of this.landUnits){
        if(!isShipKind(unit.kind) || !unit.layer.count)continue;
        pass.setBindGroup(1,unit.layer.bindGroup);
        drawCopies(pass,WAKE_VERTICES,unit.layer.count,'roadFurniture',unit.copyMask);
      }
    }
    this.drawModels(pass, pipelines, drawDistance, drawCopies, drawIndexedCopies);
    // World-space combat effects (muzzle / tracer / impact / smoke / explosion /
    // battle markers). Drawn under the army markers so smoke never hides a
    // stack; the CPU pool already distance-culled the transients.
    if (this.combatMaterial && this.combatEffects && this.combatEffects.count > 0
      && this.camera.distance < COMBAT_EFFECT_MAX_DISTANCE && debugView === 0) {
      pass.setPipeline(pipelines.combatEffectPipeline);
      pass.setBindGroup(1, this.combatEffects.bindGroup);
      pass.setBindGroup(2, this.combatMaterial);
      drawCopies(pass, 6, this.combatEffects.count, 'debugLines');
    }
  }

  drawCounters(pass: GPURenderPassEncoder, pipelines: ArmyPipelines, debugView: number, drawCopies: DrawCopies): void {
    // Army-stack markers: always on (they are gameplay, not an overlay), and
    // visible further out than the resource overlay. The shader fades the last
    // stretch before strategic altitude.
    if (this.artilleryTargets?.count && this.camera.distance < 7_200 && debugView === 0) {
      pass.setPipeline(pipelines.artilleryTargetPipeline);
      pass.setBindGroup(1, this.artilleryTargets.bindGroup);
      drawCopies(pass, ARTILLERY_TARGET_VERTEX_COUNT, this.artilleryTargets.count, 'debugLines');
    }
    if (this.armyMarkers?.count) {
      pass.setBindGroup(1, this.armyMarkers.bindGroup);
      if (this.camera.distance < 1_900) {
        pass.setPipeline(pipelines.armyCompositionPipeline);
        drawCopies(pass, 6, this.armyMarkers.count, 'debugLines');
      }
      pass.setPipeline(pipelines.armyMarkerPipeline);
      drawCopies(pass, 6, this.armyMarkers.count, 'debugLines');
    }
  }
}
