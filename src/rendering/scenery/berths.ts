import { STRUCTURE_ID, STRUCTURES } from '../../../unit-art/scene/catalog';
import { wrappedDeltaX, wrappedDistance } from '../../game/geometry';
import type { NavalModelWater } from '../naval-model-placement';
import { findTransferSite, islandLanding, pierReach, type Surfaces, type TransferSite } from '../shore-transfer';
import { lotPoint, operatingTier, type FacilityLot } from './districts';
import { GRADE } from './grounds';
import { QUAY, WHARF } from './waterfront';
import { WHARF_EDGE, WHARF_LANE } from './yards';

interface Point { x: number; z: number }
interface Gate extends Point {
  id: number;
  yaw: number;
  y: number;
  apron: number;
  source: NonNullable<TransferSite['source']>;
}

/** Read the mesh bin from the immutable scenery file and the actual datum
 * from the grounded copy. Ignore the older unrelated set of mesh bins. */
export function civilianGates(records: Float32Array, grounded: Float32Array): Gate[] {
  const docks: Gate[] = [];
  for (let i = 0; i < records.length; i += 8) {
    const bin = records[i + 7];
    if (bin !== STRUCTURE_ID.quay && bin !== STRUCTURE_ID.wharf) continue;
    const source = bin === STRUCTURE_ID.quay ? 'quay' : 'wharf';
    const scale = records[i + 2] / STRUCTURES[source][0];
    // The tiny fishing huts on islets do not have a loading lane.
    if (scale < .72) continue;
    const { front, lane, grade } = source === 'quay' ? QUAY : WHARF;
    const yaw = records[i + 5], c = Math.cos(yaw), s = Math.sin(yaw);
    const x = records[i] + scale * (lane * c - front * s);
    const z = records[i + 1] + scale * (lane * s + front * c);
    docks.push({ id: i / 8, x, z, y: grounded[i + 7] + scale * grade,
      yaw, source, apron: 2 * front * scale });
  }
  return docks;
}

export interface Coast {
  width: number;
  land(x: number, z: number): number;
  fits(x: number, z: number): boolean;
  mooring?(x: number, z: number, heading: number): boolean;
}

/** Use the actual edge and orientation of the nearest accessible building.
 * No guess about missing buildings or about the identity of a visiting hull.
 * The launch must fit the largest refit and remain on this side of the bay. */
export function workingBerth(anchor: Point, coast: Coast, occupied: readonly Point[],
  gates: readonly Gate[], hidden?: Uint8Array, lots?: Iterable<FacilityLot>): TransferSite | null {
  const { width } = coast;
  const province = coast.land(anchor.x, anchor.z);
  let cost = Infinity;
  let best: TransferSite | null = null;
  function tryGate(gate: Gate) {
    const { yaw, apron, source } = gate;
    const x = anchor.x + wrappedDeltaX(anchor.x, gate.x, width), z = gate.z;
    const distance = Math.hypot(anchor.x - x, anchor.z - z);
    if (distance > 52) return;
    const dx = -Math.sin(yaw), dz = Math.cos(yaw);
    if (province >= 0 && coast.land(x - apron * dx, z - apron * dz) !== province) return;
    // Do not steal a transfer through a headland or across to the far bank.
    if (province < 0 && distance > 12) {
      for (let i = 3; i < distance - 4; i += 3) {
        const f = i / distance;
        if (coast.land(x + (anchor.x - x) * f, z + (anchor.z - z) * f) >= 0) return;
      }
    }
    const penalty = source === 'shipyard' ? 0 : source === 'quay' ? 7 : 12;
    const needed = pierReach(gate.y);
    for (let length = 8; length <= Math.min(126,Math.max(38,needed+4)); length += 2) {
      const berth = { x: x + length * dx, z: z + length * dz };
      if (coast.land(berth.x, berth.z) >= 0) break;
      if (length + distance + penalty >= cost && length >= needed) break;
      if (length - 3.13 < (needed - 3.13) * .81) continue;
      const price = length + distance + penalty + Math.max(0,needed-length)*5;
      if (price >= cost) continue;
      if (occupied.some(p => wrappedDistance(p.x, p.z, berth.x, berth.z, width) < 32)) return;
      const swing = coast.fits(berth.x, berth.z);
      if (!swing && (price+24>=cost || !coast.mooring?.(berth.x,berth.z,yaw+Math.PI))) continue;
      cost = price + (swing ? 0 : 24);
      best = { stage: { x, z }, berth, heading: yaw + Math.PI, height: gate.y,
        length, quay: true, source, apron, ...(swing?{}:{sheltered:true}) };
      if (swing && length >= needed) return;
    }
  }
  if (lots) for (const lot of lots) {
    if (lot.type !== 'shipyard' || !operatingTier(lot) || lot.scale < .72) continue;
    const point = lotPoint(lot, WHARF_LANE, WHARF_EDGE, GRADE);
    tryGate({ ...point, yaw: lot.yaw, id: -1, apron: 2 * WHARF_EDGE * lot.scale, source: 'shipyard' });
  }
  for (const gate of gates) if (!hidden?.[gate.id]) tryGate(gate);
  return best;
}

/** One entry point for the client and the campaign-wide clearance audit. */
export function locateBerth(anchor: Point, quay: boolean, occupied: readonly Point[],
  world: Pick<Coast,'width'|'land'> & Pick<Surfaces,'height'|'clear'|'space'>,
  water: NavalModelWater, gates: readonly Gate[], hidden?: Uint8Array, lots?: Iterable<FacilityLot>) {
  const { width, land, height, clear, space } = world;
  const fits = (x:number,z:number) => water.fitsHull(x,z,14.5);
  const mooring = (x:number,z:number,heading:number) => water.fitsMooring(x,z,heading);
  const surfaces:Surfaces={land:(x,z)=>land(x,z)>=0,clear,space,water:fits,mooring,height};
  return workingBerth(anchor,{width,land,fits,mooring},occupied,gates,hidden,lots)
    ?? water.channels?.landing(anchor,quay,surfaces,occupied)
    ?? findTransferSite(anchor,quay,surfaces,occupied,width)
    ?? (quay ? islandLanding(anchor,surfaces,occupied,width) : null);
}
