import { presentedArmyPosition, type ArmyPickEntry } from '../rendering/army-motion';

type PickRay = { origin: ArrayLike<number>; direction: ArrayLike<number> };

/** A tilted camera may be looking through an aircraft at terrain dozens
 * of units behind it. Use distance to the viewing ray for elevated actors,
 * while keeping the much larger ground marker as a separate hit target. */
function pickDistance(entry: ArmyPickEntry, elapsedMs: number, x: number, z: number,
  width: number, radius: number, ray?: PickRay): number {
  const point = presentedArmyPosition(entry, elapsedMs);
  if (entry.y !== undefined && ray) {
    const { origin, direction } = ray;
    const t = entry.remainingMs > 0 ? Math.min(1, elapsedMs / entry.remainingMs) : 0;
    const height = entry.y + ((entry.targetY ?? entry.y) - entry.y) * t;
    let dx = point.x - origin[0];
    if (width > 0) dx -= Math.round(dx/width) * width;
    const dy = height - origin[1], dz = point.z - origin[2];
    const along = dx*direction[0] + dy*direction[1] + dz*direction[2];
    if (along <= 0) return Infinity;
    const sq = dx*dx + dy*dy + dz*dz - along*along;
    return sq <= Math.max(5.5, radius*.32)**2 ? Math.max(0, sq) : Infinity;
  }
  let dx = point.x - x;
  if (width > 0) dx -= Math.round(dx/width) * width;
  const dz = point.z - z;
  return dx*dx + dz*dz;
}

/** CPU picking owns the same bounded trajectory uploaded to the marker shader. */
export class ArmyPicker {
  private entries: ReadonlyArray<ArmyPickEntry> = [];
  private sampledAtSeconds = 0;

  update(entries: ReadonlyArray<ArmyPickEntry>, sampledAtSeconds: number): void {
    this.entries = entries.map((entry) => ({ ...entry }));
    this.sampledAtSeconds = sampledAtSeconds;
  }

  pick(x: number, z: number, radius: number, worldWidth: number, nowSeconds: number, ray?: PickRay): string | null {
    let best: string | null = null;
    let bestSq = radius * radius;
    const elapsedMs = Math.max(0, nowSeconds - this.sampledAtSeconds) * 1_000;
    for (const entry of this.entries) {
      const distanceSq = pickDistance(entry, elapsedMs, x, z, worldWidth, radius, ray);
      if (distanceSq < bestSq) { bestSq = distanceSq; best = entry.id; }
    }
    return best;
  }

  /** Every stack within `radius`, nearest first — lets the caller cycle
   *  through co-located stacks (e.g. the two sides of a battle) instead of
   *  only ever reaching whichever one `pick` ranks first. */
  pickAll(x: number, z: number, radius: number, worldWidth: number, nowSeconds: number, ray?: PickRay): string[] {
    const radiusSq = radius * radius;
    const elapsedMs = Math.max(0, nowSeconds - this.sampledAtSeconds) * 1_000;
    const hits: Array<{ id: string; distanceSq: number }> = [];
    for (const entry of this.entries) {
      const distanceSq = pickDistance(entry, elapsedMs, x, z, worldWidth, radius, ray);
      if (distanceSq < radiusSq) hits.push({ id: entry.id, distanceSq });
    }
    return [...new Set(hits.sort((a, b) => a.distanceSq - b.distanceSq).map((hit) => hit.id))];
  }

  clear(): void { this.entries = []; }
}
