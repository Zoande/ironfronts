import { orderVisibility, ROUTE_FOLLOW_HIDE } from '../../shaders/order-style';
import { isAircraftKind } from '../army-map-presentation';
import { armyMarkerOpacity } from '../../shaders/army-marker-visibility';
import { presentedArmyPosition, type ArmyPickEntry } from '../army-motion';
import { EFFECT_KIND, EFFECT_STRIDE } from '../combat-effects';
import { ARMY_UNIT_SILHOUETTES_URL } from '../army-textures';
import counterIcons from '../../../material/metadata/army-counter-icons.json';
import type { WorldManifest } from '../types';
import { type MapView, unwrapMapX } from './map-view';

const MARKER_STRIDE = 28;
const MODEL_STRIDE = 16;
export const ARMY_COUNTER_DISTANCE = 5_000;

function color(packed: number): string {
  return `rgb(${(packed >>> 16) & 255}, ${(packed >>> 8) & 255}, ${packed & 255})`;
}

function formationSymbol(ctx: CanvasRenderingContext2D, kind: number): void {
  ctx.beginPath();
  if (kind === 6) {
    ctx.rect(-7, -3.5, 14, 7);
  } else if (kind === 2 || kind === 8) {
    ctx.ellipse(0, 0, 6, 3.2, 0, 0, Math.PI * 2);
  } else if (kind === 1 || kind === 4) {
    ctx.ellipse(0, -1, 5, 2.7, 0, 0, Math.PI * 2);
    ctx.moveTo(-3, 5);
    ctx.lineTo(-2, 5);
    ctx.moveTo(2, 5);
    ctx.lineTo(3, 5);
  } else if (kind === 3) {
    ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();
    return;
  } else if (isAircraftKind(kind)) {
    ctx.moveTo(0, -6);
    ctx.lineTo(0, 5);
    ctx.moveTo(-6, 2);
    ctx.lineTo(0, -1);
    ctx.lineTo(6, 2);
    ctx.moveTo(-3, 5);
    ctx.lineTo(3, 5);
    for (let engine = 1; engine <= kind - 14; engine += 1) {
      ctx.moveTo(-2 * engine, -1);
      ctx.lineTo(-2 * engine, 3);
      ctx.moveTo(2 * engine, -1);
      ctx.lineTo(2 * engine, 3);
    }
  } else if (kind === 13) {
    ctx.moveTo(-5, 3);
    ctx.lineTo(5, 3);
    ctx.moveTo(-1, 3);
    ctx.lineTo(4, -4);
  } else if (kind === 17) {
    ctx.rect(-6, -3, 8, 5);
    ctx.rect(2, -2, 4, 4);
  } else if (kind === 18) {
    ctx.rect(-2, -7, 4, 14);
    ctx.rect(3, -1, 5, 6);
  } else if (kind === 5 || (kind >= 9 && kind <= 12)) {
    ctx.moveTo(-6, -2);
    ctx.lineTo(-3, 3);
    ctx.lineTo(3, 3);
    ctx.lineTo(6, -2);
    ctx.closePath();
    ctx.moveTo(0, -2);
    ctx.lineTo(0, -5);
    if (kind === 11) {
      ctx.moveTo(-8, 5);
      ctx.lineTo(8, 5);
    }
  } else {
    ctx.moveTo(-6, -4);
    ctx.lineTo(6, 4);
    ctx.moveTo(-6, 4);
    ctx.lineTo(6, -4);
    if (kind === 7) {
      ctx.moveTo(-5, 6);
      ctx.lineTo(5, 6);
    }
  }
  ctx.stroke();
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
  private readonly counterAtlas = typeof Image === 'undefined' ? undefined : new Image();
  private picks: ArmyPickEntry[] = [];
  private losses: Array<{ x: number; z: number; time: number }> = [];

  constructor(private readonly world: WorldManifest['world']) {
    if (this.counterAtlas) this.counterAtlas.src = ARMY_UNIT_SILHOUETTES_URL;
  }

  private drawCounterIcon(ctx: CanvasRenderingContext2D, kind: number, x: number, y: number): void {
    if (kind < 0 || kind >= counterIcons.units.length || !this.counterAtlas?.naturalWidth) return;
    const tile = counterIcons.tileSize;
    ctx.drawImage(this.counterAtlas, kind * tile, 0, tile, tile, x - 8, y - 8, 16, 16);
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
    if (models) this.models = models.subarray(0, modelCount * MODEL_STRIDE);
    else this.models = new Float32Array(0);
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

  clearLosses() { this.losses.length=0; }

  showLosses(records: Float32Array, elapsed: number): void {
    for (let i = 0; i + MODEL_STRIDE <= records.length; i += MODEL_STRIDE) {
      this.losses.push({ x: records[i], z: records[i + 1], time: elapsed });
    }
  }

  pick(view: MapView, x: number, y: number, elapsed: number): string[] {
    const ms = (elapsed - this.markerTime) * 1000;
    const hits: Array<{ id: string; distance: number }> = [];
    for (const entry of this.picks) {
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
    return [...new Set(hits.sort((a, b) => a.distance - b.distance).map((hit) => hit.id))];
  }

  draw(ctx: CanvasRenderingContext2D, view: MapView, distance: number, elapsed: number, beauty: boolean, following = false): number {
    let count = 0;
    const routes = following && distance < ROUTE_FOLLOW_HIDE ? 0 : orderVisibility(distance);
    if (routes > 0 && distance < 6_400) this.drawRoutes(ctx, view, elapsed, routes);
    if (beauty && distance < 7_200) this.drawArtilleryTargets(ctx, view, distance);
    if (distance >= ARMY_COUNTER_DISTANCE) return count;
    if (beauty) {
      this.drawCombat(ctx, view, elapsed);
      if (distance < 700) this.drawFormations(ctx, view, elapsed);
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

  private drawFormations(ctx: CanvasRenderingContext2D, view: MapView, elapsed: number): void {
    for (const offset of view.copies) {
      for (let i = 0; i < this.models.length; i += MODEL_STRIDE) {
        const duration = this.models[i + 14];
        const fraction = duration > 0 ? Math.min(1, Math.max(0, (elapsed - this.markerTime) / duration)) : 0;
        const orbit = elapsed * 0.44 + this.models[i + 9] * Math.PI * 2;
        const radius = (this.models[i+6]&192)===192 ? 18 : 0;
        const x = normalizeX(this.models[i] + (this.models[i + 12] - this.models[i]) * fraction
          + Math.cos(orbit) * radius, this.world) + offset;
        const z = this.models[i + 1] + (this.models[i + 13] - this.models[i + 1]) * fraction + Math.sin(orbit) * radius;
        if (!view.visible(x, z, 10)) continue;
        const [px, py] = view.point(x, z);
        const code=this.modelDetails?.[2*i/MODEL_STRIDE+1]??1;
        const pair=-1-code,t=Math.min(1,Math.max(0,(elapsed-this.markerTime)/.46));
        const alpha=code>=0?code:((pair&255)*(1-t)+(pair>>>8)*t)/255;
        if(alpha<.01)continue;
        ctx.save();
        ctx.globalAlpha*=alpha;
        ctx.translate(px, py);
        ctx.fillStyle = '#141b18';
        ctx.strokeStyle = color(this.models[i + 2]);
        ctx.lineWidth = 1.3;
        ctx.fillRect(-8, -5, 16, 10);
        ctx.strokeRect(-8, -5, 16, 10);
        formationSymbol(ctx, this.models[i + 3]);
        ctx.restore();
      }
    }
  }

  private drawCombat(ctx: CanvasRenderingContext2D, view: MapView, elapsed: number): void {
    this.losses = this.losses.filter((loss) => elapsed - loss.time < 1.8);
    ctx.save();
    for (const offset of view.copies) {
      for (const loss of this.losses) {
        const [x, y] = view.point(loss.x + offset, loss.z);
        burst(ctx, x, y, 7 + (elapsed - loss.time) * 8, 1 - (elapsed - loss.time) / 1.8, '#d59163');
      }
      for (let i = 0; i < this.effects.length; i += EFFECT_STRIDE) {
        const kind = this.effects[i + 2], age = this.effects[i + 3], intensity = this.effects[i + 6];
        const direction = this.effects[i + 7];
        const shot = kind === EFFECT_KIND.tracer || kind === EFFECT_KIND.projectile || kind === EFFECT_KIND.falling;
        const travel = shot ? this.effects[i + 9] : kind === EFFECT_KIND.debris ? this.effects[i + 9] || 58 : 0;
        const distance = direction > -900 ? travel * age : 0;
        const worldX = normalizeX(this.effects[i] + Math.cos(direction) * distance, this.world) + offset;
        const z = this.effects[i + 1] + Math.sin(direction) * distance;
        if (!view.visible(worldX, z, 48 / view.scale)) continue;
        const [x, y] = view.point(worldX, z);
        const size = Math.min(36, Math.max(3, this.effects[i + 11] * view.scale || 5 * this.effects[i + 5]));
        ctx.globalAlpha = Math.min(1, (1 - age) * intensity);
        if (kind === EFFECT_KIND.battleMarker) {
          ctx.globalAlpha = 0.85;
          ctx.strokeStyle = '#f3a17b';
          ctx.lineWidth = 1.55;
          const r = 9 + Math.sin(elapsed * 7) * 1.5;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.moveTo(x - 4, y - 4);
          ctx.lineTo(x + 4, y + 4);
          ctx.moveTo(x - 4, y + 4);
          ctx.lineTo(x + 4, y - 4);
          ctx.stroke();
        } else if (shot && direction > -900) {
          const length = Math.max(4 / view.scale, this.effects[i + 9] * 0.08);
          const [tipX, tipY] = view.point(worldX - Math.cos(direction) * length, z - Math.sin(direction) * length);
          ctx.strokeStyle = '#ffc681';
          ctx.lineWidth = kind === EFFECT_KIND.projectile ? 1.9 : 1;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(tipX, tipY);
          ctx.stroke();
        } else {
          const smoke = kind === EFFECT_KIND.smoke || kind === EFFECT_KIND.dust;
          burst(ctx, x, y, size * (0.25 + 0.75 * age), (1 - age) * intensity * (smoke ? 0.35 : 0.9),
            smoke ? '#808579' : '#f8ae69');
        }
      }
    }
    ctx.restore();
  }
}

function normalizeX(x: number, world: WorldManifest['world']): number {
  return world.wrapX ? ((x % world.width) + world.width) % world.width : x;
}

function burst(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, alpha: number, fill: string): void {
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}
