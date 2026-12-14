import { TYRE, BELT, PRINT } from '../ground-traces';
import type { ScenePlayback } from '../../graphics/scene-preferences';
import { displayedHit, includeStackMates, type HitView } from '../army-hits';
import { ActorTransitions } from '../land-animation';
import { growFloat32Buffer } from '../buffer-capacity';
import { orderVisibility, ROUTE_FOLLOW_HIDE } from '../../shaders/order-style';
import { actorDesign, isShipKind } from '../army-map-presentation';
import { type ActorFrame, sampleActor } from '../visible-actor';
import { POSE_SIZE, SUPPORT } from '../../shaders/actor-support';
import { paintWash, paintWork } from './waterfront';
import { OverheadLibrary, paintModel } from './overhead';
import { armyMarkerOpacity } from '../../shaders/army-marker-visibility';
import { presentedArmyPosition, type ArmyPickEntry } from '../army-motion';
import { breakUp, paintExchange } from './plumes';
import { EFFECT_STRIDE } from '../combat-effects';
import { counterAtlas, INK_TILE, paintSilhouettes } from '../counter-ink';
import type { WorldManifest } from '../types';
import { type MapView, unwrapMapX } from './map-view';

const MARKER_STRIDE = 28;
const MODEL_STRIDE = 16;
export const ARMY_COUNTER_DISTANCE = 5_000;

function color(packed: number): string {
  return `rgb(${(packed >>> 16) & 255}, ${(packed >>> 8) & 255}, ${packed & 255})`;
}

export class UnitMap {
  private markers: Float32Array = new Float32Array(0);
  private modelDetails?:Float32Array;
  designs?: Float32Array;
  poses?: Float32Array;
  private models: Float32Array = new Float32Array(0);
  private routes: Float32Array = new Float32Array(0);
  private artilleryTargets: Float32Array = new Float32Array(0);
  private effects: Float32Array = new Float32Array(0);
  private markerTime = 0;
  private readonly counterAtlas = typeof document === 'undefined' ? undefined : counterAtlas();
  private picks: ArmyPickEntry[] = [];
  private losses: Array<{ x: number; z: number; time: number }> = [];

  private library = new OverheadLibrary();
  private transitions = new ActorTransitions();
  private scratch:Float32Array = new Float32Array();
  private fieldworks:Float32Array = new Float32Array();
  private piers:Float32Array = new Float32Array();
  constructor(private readonly world: WorldManifest['world'],
    private readonly terrain:(x:number,z:number)=>number = () => .35) {
    if (this.counterAtlas) void paintSilhouettes(this.counterAtlas);
  }

  setFieldworks(records:Float32Array,count:number,piers?:Float32Array,pierCount=0) {
    this.fieldworks=records.subarray(0,count*16);
    this.piers=piers?.subarray(0,pierCount*16) ?? new Float32Array();
  }

  get modelCount(): number { return this.models.length / MODEL_STRIDE; }

  setMarkers(
    records: Float32Array, count: number, picks: ReadonlyArray<ArmyPickEntry> | undefined, elapsed: number,
    models?: Float32Array, modelCount = 0, details?:Float32Array, designs?:Float32Array, poses?:Float32Array,
  ): void {
    this.modelDetails=details;
    this.designs=designs;
    this.poses=poses;
    this.markers = records.subarray(0, count * MARKER_STRIDE);
    const length=models ? Math.min(models.length,modelCount*MODEL_STRIDE) : 0;
    this.scratch=growFloat32Buffer(this.scratch,length);
    this.models=this.scratch.subarray(0,length);
    if(models)this.models.set(models.subarray(0,length));
    this.transitions.apply(this.models,this.modelCount,elapsed);
    this.picks = picks?.map((entry) => ({ ...entry })) ?? [];
    this.markerTime = elapsed;
  }

  setRoutes(records: Float32Array, count: number): void {
    this.routes = records.subarray(0, count * 8);
  }

  setArtilleryTargets(records: Float32Array, count: number): void {
    this.artilleryTargets = records.subarray(0, count * 8);
  }

  setEffects(records: Float32Array, count: number): void {
    this.effects = records.subarray(0, count * EFFECT_STRIDE);
  }

  resetActors() {
    this.losses.length=0;
    this.transitions.clear();
    this.picks.length=0;
  }

  showLosses(records: Float32Array, elapsed: number): void {
    for (let i = 0; i + MODEL_STRIDE <= records.length; i += MODEL_STRIDE) {
      this.losses.push({ x: records[i], z: records[i + 1], time: elapsed });
    }
  }

  pick(view: MapView, x: number, y: number, elapsed: number): string[] {
    if(view.distance>=ARMY_COUNTER_DISTANCE || !this.picks.length)return [];
    const ms = (elapsed - this.markerTime) * 1000;
    const [u,v]=view.ground(x,y);
    const frame={ records:this.models, designs:this.designs, poses:this.poses, details:this.modelDetails, at:0,synced:this.markerTime };
    const screen:HitView={
      zoom:view.distance,now:elapsed,terrain:this.terrain,copies:view.extendedCopies(this.world,95/view.scale+30),
      width:this.world.wrapX ? this.world.width : 0,flat:true,
      ray:{origin:[u,10000,v],direction:[0,-1,0]},
      relative:(a,_h,b)=>{
        const [px,py]=view.point(a,b);
        return [x-px,y-py,view.scale];
      },
    };
    const hits: Array<{ id: string; distance: number }> = [];
    for (const entry of this.picks) {
      if(entry.counter) {
        const distance=displayedHit(entry,ms,screen,frame);
        if(distance<1)hits.push({id:entry.id,distance});
        continue;
      }
      const point = presentedArmyPosition(entry, ms);
      for (const offset of view.copies) {
        const [px, py] = view.point(normalizeX(point.x, this.world) + offset, point.z);
        const dx = x - px, dy = y - py;
        if (Math.abs(dx) <= 34 && Math.abs(dy) <= 18) {
          hits.push({ id: entry.id, distance: dx * dx + dy * dy });
          break;
        }
      }
    }
    const ids=[...new Set(hits.sort((a,b)=>a.distance-b.distance).map(hit=>hit.id))];
    return includeStackMates(ids,this.picks,ms,screen);
  }

  draw(ctx: CanvasRenderingContext2D, view: MapView, distance: number, elapsed: number, beauty: boolean, following = false, scene?: ScenePlayback): number {
    let count = 0;
    const routes = following && distance < ROUTE_FOLLOW_HIDE ? 0 : orderVisibility(distance);
    if (routes > 0 && distance < 6_400) this.drawRoutes(ctx, view, scene?.ambient(elapsed) ?? elapsed, routes);
    if (beauty && distance < 7_200) this.drawArtilleryTargets(ctx, view, distance);
    if (distance >= ARMY_COUNTER_DISTANCE) return count;
    if (beauty) {
      if (distance<205 && this.effects.length) this.drawTracks(ctx,view);
      if (distance < 700) count+=this.drawFormations(ctx,view,elapsed,distance,scene);
      this.drawCombat(ctx, view, elapsed, scene);
    }
    const counterOpacity = armyMarkerOpacity(distance);
    for (const offset of view.copies) {
      // Range rings first, then contacts and identified units, then selection.
      for (const pass of [0, 1, 2]) {
        for (let i = 0; i < this.markers.length; i += MARKER_STRIDE) {
          const state = this.markers[i + 3], flags = this.markers[i + 6];
          const ring = state === 3;
          if ((ring ? 0 : flags & 1 ? 2 : 1) !== pass) continue;
          const time = this.markers[i + 26];
          const travel = time > 0 ? Math.min(1, Math.max(0, (elapsed - this.markerTime) / time)) : 0;
          const x = normalizeX(this.markers[i] + (this.markers[i + 24] - this.markers[i]) * travel, this.world) + offset;
          const z = this.markers[i + 1] + (this.markers[i + 25] - this.markers[i + 1]) * travel;
          if (!view.visible(x, z, ring ? this.markers[i + 4] : 42 / view.scale)) continue;
          if (ring) {
            this.drawRange(ctx, view, x, z, this.markers[i + 4], color(this.markers[i + 2]), this.markers[i + 5] > 0.5);
          } else {
            const opacity = state === 4 ? 1 : counterOpacity;
            if (opacity === 0) continue;
            const [px, py] = view.point(x, z);
            this.drawCounter(ctx, px, py, i, state, flags, distance, elapsed, opacity);
          }
          count++;
        }
      }
    }
    return count;
  }

  private drawCounterIcon(ctx: CanvasRenderingContext2D, kind: number, x: number, y: number): void {
    if (!this.counterAtlas || kind < 0 || kind * INK_TILE >= this.counterAtlas.width) return;
    ctx.drawImage(this.counterAtlas, kind * INK_TILE, 0, INK_TILE, INK_TILE, x - 8, y - 8, 16, 16);
  }

  private drawCounter(
    ctx: CanvasRenderingContext2D, x: number, y: number, i: number, state: number, flags: number, distance: number, elapsed: number, opacity: number,
  ): void {
    ctx.save();
    ctx.globalAlpha *= opacity;
    ctx.translate(Math.round(x), Math.round(y));
    const accent = color(this.markers[i + 2]);
    const selected = (flags & 1) !== 0, engaged = (flags & 2) !== 0, clustered = (flags & 4) !== 0;
    if (state === 4) {
      ctx.strokeStyle = '#e0c58f';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.lineTo(7, 0);
      ctx.lineTo(0, 9);
      ctx.lineTo(-7, 0);
      ctx.closePath();
      ctx.fillStyle = '#2c2a20';
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }
    const contact = state === 2;
    const width = contact ? 40 : 57, height = 26;
    const left = -width / 2, top = -height / 2;
    ctx.fillStyle = 'rgba(5,9,10,.65)';
    ctx.fillRect(left - 2, top + 2, width + 4, height + 3);
    if (clustered) {
      ctx.fillStyle = '#353c37';
      ctx.fillRect(left + 3, top - 4, width - 6, 3);
    }
    ctx.fillStyle = contact ? '#20272a' : '#18201f';
    ctx.fillRect(left, top, width, height);
    const foreign = (flags & 16) !== 0;
    if (foreign) {
      const currentAlpha = ctx.globalAlpha;
      ctx.globalAlpha *= 0.45;
      ctx.fillStyle = accent;
      ctx.fillRect(left, top, width, height);
      ctx.globalAlpha = currentAlpha;
    }
    ctx.strokeStyle = selected ? '#f5d894' : contact && !foreign ? '#8b9895' : accent;
    ctx.lineWidth = selected ? 2 : 1.4;
    if (contact) ctx.setLineDash([3, 2]);
    ctx.strokeRect(left, top, width, height);
    ctx.setLineDash([]);
    ctx.fillStyle = selected ? '#e5c27e' : accent;
    ctx.fillRect(left + 2, top + 2, 3, height - 4);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#eee5ce';
    ctx.font = 'bold 12px monospace';
    if (contact) {
      ctx.fillText('?', 1, 0);
    } else {
      ctx.strokeStyle = '#c9c7ae';
      ctx.lineWidth = 1.25;
      ctx.strokeRect(left + 8, -8, 19, 13);
      this.drawCounterIcon(ctx, this.markers[i + 16], left + 17.5, -1.5);
      ctx.fillText(String(Math.round(this.markers[i + 4])), 14, -1, 23);
      ctx.fillStyle = '#343b30';
      ctx.fillRect(left + 8, 8, width - 13, 2);
      ctx.fillStyle = this.markers[i + 5] < 0.35 ? '#be7462' : '#a9bd84';
      ctx.fillRect(left + 8, 8, (width - 13) * Math.max(0, Math.min(1, this.markers[i + 5])), 2);
      if (engaged) {
        const counterAlpha = ctx.globalAlpha;
        ctx.globalAlpha *= 0.68 + Math.sin(elapsed * 9) * 0.3;
        ctx.fillStyle = '#eb8b68';
        ctx.fillRect(width / 2 - 4, top - 4, 6, 6);
        ctx.globalAlpha = counterAlpha;
      }
      if ((flags & 8) !== 0) {
        const cx = width / 2 - 9;
        const cy = top + 1;
        ctx.fillStyle = '#24231b';
        ctx.strokeStyle = '#dab67a';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(cx, cy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx, cy - 3);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx + 2.5, cy);
        ctx.stroke();
      }
    }
    const rows = selected && !contact && distance < 1_900 ? this.markers[i + 7] : 0;
    for (let row = 0; row < rows; row++) {
      const y = top + height + 3 + row * 17;
      const lane = row % 4;
      const kind = this.markers[i + (row < 4 ? 16 : 20) + lane];
      const count = this.markers[i + (row < 4 ? 8 : 12) + lane];
      ctx.fillStyle = '#1f2724';
      ctx.fillRect(left + 2, y, width - 4, 16);
      ctx.strokeStyle = '#80785a';
      ctx.strokeRect(left + 2, y, width - 4, 16);
      this.drawCounterIcon(ctx, kind, left + 16, y + 8);
      ctx.fillStyle = '#eee5ce';
      ctx.fillText(String(count), 12, y + 8, 24);
    }
    ctx.restore();
  }

  private drawRange(
    ctx: CanvasRenderingContext2D, view: MapView, x: number, z: number, radius: number, accent: string, dotted: boolean,
  ): void {
    ctx.save();
    view.apply(ctx);
    ctx.beginPath();
    ctx.arc(x, z, radius, 0, Math.PI * 2);
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.globalAlpha = 0.78;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5 / view.scale;
    if (dotted) ctx.setLineDash([6 / view.scale, 5 / view.scale]);
    ctx.stroke();
    ctx.restore();
  }

  private screenSegment(
    records: Float32Array, index: number, view: MapView, offset: number,
  ): [number, number, number, number] | null {
    const x = records[index] + offset;
    const endX = unwrapMapX(records[index + 2] + offset, x, this.world.width, this.world.wrapX);
    const [ax, ay] = view.point(x, records[index + 1]);
    const [bx, by] = view.point(endX, records[index + 3]);
    if (Math.max(ax, bx) < -15 || Math.min(ax, bx) > view.width + 15
      || Math.max(ay, by) < -15 || Math.min(ay, by) > view.height + 15) return null;
    return [ax, ay, bx, by];
  }

  private drawRoutes(ctx: CanvasRenderingContext2D, view: MapView, elapsed: number, opacity: number): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const offset of view.copies) {
      for (let i = 0; i < this.routes.length; i += 8) {
        const segment = this.screenSegment(this.routes, i, view, offset);
        if (!segment) continue;
        const [ax, ay, bx, by] = segment;
        const flags = this.routes[i+7], distance = this.routes[i+5];
        const queued = distance < 0;
        const wing = (flags & 1) !== 0 && !queued;
        const dimmed = (flags & 2) !== 0;
        const px = Math.max(.001, Math.hypot(bx-ax, by-ay));
        const dx = (bx-ax)/px, dy = (by-ay)/px;
        const phase = distance * view.scale + elapsed * 22;
        const width = (dimmed ? 1.65 : 2.4) * (wing ? 1.15 : 1);
        ctx.globalAlpha = opacity * (dimmed ? .57 : .94);
        ctx.beginPath();
        if (wing) ctx.moveTo(bx-dx*12, by-dy*12);
        else ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        if (dimmed && !wing) {
          ctx.setLineDash(queued ? [3,9] : [10,10]);
          ctx.lineDashOffset = -phase;
        } else if (!wing) {
          // The shaft shares its phase with the previous leg at every bend.
          for (let t = ((phase-20)%40+40)%40; t < px; t += 40) {
            const x = ax+dx*t, y = ay+dy*t;
            ctx.moveTo(x-5*dx+3.45*dy,y-5*dy-3.45*dx);
            ctx.lineTo(x,y);
            ctx.lineTo(x-5*dx-3.45*dy,y-5*dy+3.45*dx);
          }
        }
        ctx.strokeStyle = '#211b12';
        ctx.lineWidth = width + 2.16;
        ctx.stroke();
        ctx.strokeStyle = this.routes[i+6] > .5 ? '#f49a54'
          : ['#ffe19a','#ff5e43','#85cdfa'][Math.round(this.routes[i+4])] ?? '#ffe19a';
        ctx.lineWidth = width;
        ctx.stroke();
        if (dimmed && !wing) ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }

  private drawArtilleryTargets(ctx: CanvasRenderingContext2D, view: MapView, distance: number): void {
    const fade = Math.min(1, (7_200 - distance) / 2_700);
    ctx.save();
    ctx.lineCap = 'round';
    for (const offset of view.copies) {
      for (let i = 0; i < this.artilleryTargets.length; i += 8) {
        const segment = this.screenSegment(this.artilleryTargets, i, view, offset);
        if (!segment) continue;
        const [ax, ay, bx, by] = segment;
        const length = Math.hypot(bx - ax, by - ay);
        if (length < 2) continue;
        const tip = Math.min(12, length * 0.35);
        const dx = (bx - ax) / length * tip;
        const dy = (by - ay) / length * tip;
        const selected = this.artilleryTargets[i + 4] > 0.5;
        const color = selected ? '#f2845d' : '#cc5643';
        ctx.globalAlpha = fade * (selected ? 0.98 : 0.72);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx - dx * 0.65, by - dy * 0.65);
        ctx.strokeStyle = '#431c16';
        ctx.lineWidth = selected ? 5 : 4;
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = selected ? 2.75 : 1.8;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx - dx - dy * 0.48, by - dy + dx * 0.48);
        ctx.lineTo(bx - dx + dy * 0.48, by - dy - dx * 0.48);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawTracks(ctx:CanvasRenderingContext2D,view:MapView) {
    const data=this.effects;
    for (const offset of view.extendedCopies(this.world,12)) {
      ctx.save();
      view.apply(ctx, offset);
      for (let i=0;i<data.length;i+=EFFECT_STRIDE) {
        const kind=data[i+2];
        if (kind<TYRE || kind>PRINT) continue;
        const x=normalizeX(data[i],this.world), z=data[i+1];
        if (!view.visible(x+offset,z,6)) continue;
        const dx=data[i+8], dz=data[i+9];
        const radius=data[i+5];
        const fade=Math.min(1,(1-data[i+3])/.79);
        ctx.globalAlpha=data[i+6]*fade*fade*(3-2*fade);
        ctx.strokeStyle=data[i+7]>.45?'#191613':'#4e331c';
        ctx.lineWidth=radius*1.86;
        const pads=kind===BELT && view.scale>5.8;
        if (pads) {
          ctx.setLineDash([.278,.069]);
          ctx.lineDashOffset=data[i+4];
        }
        ctx.lineCap=kind===PRINT?'round':'butt';
        ctx.beginPath();
        ctx.moveTo(x,z);ctx.lineTo(x+dx,z+dz);
        ctx.stroke();
        if (pads)ctx.setLineDash([]);
      }
      ctx.restore();
    }
  }

  private drawFormations(ctx: CanvasRenderingContext2D, view: MapView, elapsed: number, distance:number, scene?: ScenePlayback) {
    if (!this.models.length && !this.fieldworks.length && !this.piers.length) return 0;
    const frame:ActorFrame={records:this.models,designs:this.designs,poses:this.poses,at:0,synced:this.markerTime};
    const age=Math.max(0,elapsed-this.markerTime);
    const fade=Math.min(1,(700-distance)/240);
    const transfers=Math.min(1,age/.46);
    this.library.begin();
    let count=0;
    ctx.save();
    ctx.globalAlpha*=fade;
    const copies=view.extendedCopies(this.world,100);
    // Keep the hold and ramp behind the passengers and the flight above the column.
    for(let pass=0;pass<3;pass++) {
      if(pass===1 || pass===2) for(const offset of copies) {
        for(const work of [this.fieldworks,this.piers]) for(let i=0;i<work.length;i+=16) {
          const small=work[i+2]===3 || work[i+2]===4;
          if ((pass===2)!==small) continue;
          paintWork(ctx,view,normalizeX(work[i],this.world)+offset,work,i,elapsed);
        }
      }
      for(let i=0;i<this.models.length;i+=MODEL_STRIDE) {
        const index=i/MODEL_STRIDE, o=index*POSE_SIZE;
        const support=this.poses?.[o];
        const ship=isShipKind(this.models[i+3]);
        if ((ship ? 0 : support===SUPPORT.flight || this.models[i+6]&128 ? 2 : 1)!==pass) continue;
        const code=this.modelDetails?.[2*index+1]??1;
        const pair=-1-code;
        const alpha=code>=0?code:((pair&255)*(1-transfers)+(pair>>>8)*transfers)/255;
        if(alpha<.01)continue;
        // Avoid terrain sampling and model allocation for distant armies.
        const margin=ship ? 95 : 32;
        const origin=normalizeX(this.models[i],this.world);
        const reach=margin+Math.hypot(this.models[i+12]-this.models[i],this.models[i+13]-this.models[i+1]);
        if (!copies.some(offset=>view.visible(origin+offset,this.models[i+1],reach)))continue;
        const actor=sampleActor(frame,index,elapsed,this.terrain,0,true);
        if(!actor)continue;
        const design=actorDesign(actor.kind,actor.design);
        if(!design)continue;
        const duration=this.models[i+14];
        const t=duration>0 ? Math.min(1,age/duration) : 0;
        const attached=support===SUPPORT.ramp || support===SUPPORT.cargo;
        const drop=support===SUPPORT.ramp ? this.poses![o+6]*(1-t)+this.poses![o+10]*t : 0;
        if(drop>=.999) continue;
        const travelled=this.models[i+8]+Math.hypot(this.models[i+12]-this.models[i],
          this.models[i+13]-this.models[i+1])*t;
        const {heading,bank,flying,flags,z}=actor;
        const x=normalizeX(actor.x,this.world);
        for(const offset of copies) {
          if(!view.visible(x+offset,z,margin))continue;
          const sheet=this.library.get(design);
          const size=sheet.span*actor.size;
          const minimum=sheet.type==='foot' ? 13 : 18;
          const span=attached || ship ? size : Math.max(size,minimum*(1-armyMarkerOpacity(distance))/view.scale);
          const depth=ship ? .22 : attached ? .25 : sheet.type==='foot' ? .64 :
            .53+Math.min(19,actor.height)*flying*.51;
          const s=Math.sin(heading), c=Math.cos(heading);
          ctx.save();
          view.apply(ctx,offset);
          ctx.translate(x,z);
          ctx.rotate(heading);
          ctx.globalAlpha*=alpha;
          if(support===SUPPORT.vessel || support===SUPPORT.river)paintWash(ctx,this.poses!,o,t,scene?.ambient(elapsed) ?? elapsed);
          paintModel(ctx,sheet,{flags,elapsed:(flags & 10) ? elapsed : scene?.ambient(elapsed) ?? elapsed,phase:this.models[i+9],travelled,age:elapsed-this.models[i+10],
            attached,flight:flying},span,depth*(c+.58*s),depth*(.58*c-s),drop,bank);
          if(!attached && drop===0 && distance<196) {
            const unit=1/view.scale;
            const r=Math.min(5*unit,span*.18);
            const selected=!!(flags&1);
            ctx.translate(0,span*.46);
            ctx.beginPath();
            ctx.moveTo(-r*.93,0);ctx.lineTo(0,r*.63);ctx.lineTo(r*.93,0);
            ctx.lineWidth=selected?4.7*unit:3.4*unit;
            ctx.lineJoin='round';
            ctx.strokeStyle=selected?'#ffde87':'#152022';
            ctx.stroke();
            ctx.strokeStyle=color(this.models[i+2]);
            ctx.lineWidth=selected?2.45*unit:1.75*unit;
            ctx.stroke();
          }
          ctx.restore();
          count++;
        }
      }
    }
    ctx.restore();
    this.library.end();
    return count;
  }

  private drawCombat(ctx: CanvasRenderingContext2D, view: MapView, elapsed: number, scene?: ScenePlayback): void {
    if (!this.losses.length && !this.effects.length) return;
    this.losses = this.losses.filter((loss) => elapsed - loss.time < 1.8);
    for (const offset of view.extendedCopies(this.world,100)) {
      for (const loss of this.losses) {
        const [x,y]=view.point(normalizeX(loss.x,this.world)+offset,loss.z);
        breakUp(ctx,x,y,Math.min(76,6+view.scale*2.2),(elapsed-loss.time)/1.8,loss.x+loss.z,!!scene?.reduced || scene?.particles===false);
      }
      for (let i=0;i<this.effects.length;i+=EFFECT_STRIDE) {
        if (this.effects[i+2]>=TYRE && this.effects[i+2]<=PRINT) continue;
        paintExchange(ctx,view,this.effects,i,normalizeX(this.effects[i],this.world)+offset,this.effects[i+1],scene?.ambient(elapsed) ?? elapsed);
      }
    }
  }
}

function normalizeX(x: number, world: WorldManifest['world']): number {
  return world.wrapX ? ((x % world.width) + world.width) % world.width : x;
}
