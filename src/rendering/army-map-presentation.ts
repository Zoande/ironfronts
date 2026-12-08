import { wrappedDistance } from '../game/geometry';
import counterIcons from '../../material/metadata/army-counter-icons.json';

/** Do not keep drawing cached bombardment shots after the target leaves range. */
export function canPresentArtilleryFire(
  shooter: { x:number; z:number; status:string; movementDelay?: { wait?: unknown }; artillery?: { range:number } | null },
  target: { x:number; z:number; status:string; composition?: { domain?:string } | null }, width:number,
): boolean {
  return (shooter.status === 'idle' || shooter.status === 'atSea'
    || (shooter.status === 'moving' && shooter.movementDelay?.wait !== undefined)) && !!shooter.artillery
    && wrappedDistance(shooter.x,shooter.z,target.x,target.z,width) <= shooter.artillery.range;
}

/** Model record IDs are shared with the presenter, GPU and 2D strategic symbols. */
export const CAMPAIGN_MODELS = [
  'infantry', 'armored-car', 'tank', 'artillery', 'scout-car', 'transport', 'heavy-tank',
  'militia', 'light-tank', 'battleship', 'destroyer', 'submarine', 'cruiser', 'anti-air',
  'light-fighter', 'medium-bomber', 'heavy-bomber', 'airplane-truck', 'airbase', 'naval-bomber',
] as const;
export type ArmyModelKind = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 19;
export const isAircraftKind = (kind: number) => (kind >= 14 && kind <= 16) || kind === 19;
export const isShipKind = (kind: number) => kind === 5 || (kind >= 9 && kind <= 12);

export interface ProjectedTroopGroup {
  readonly typeId: string;
  readonly count: number;
  readonly health: number;
}

export interface ArmyFormationGroup {
  readonly kind: ArmyModelKind;
  readonly count: number;
  readonly health: number;
}

export interface ArmyCompositionRow {
  readonly kind: number;
  readonly count: number;
  readonly health: number;
}

/** Index into the strategic counter atlas. Unknown families have no silhouette. */
export function visualKindForUnit(typeId: string): number {
  const family = typeId.replace(/-l[2-8]$/, '');
  return counterIcons.units.indexOf(family === 'heavy-tank' ? 'medium-tank' : family);
}

function modelKindForUnit(typeId: string): ArmyModelKind {
  if (/^armored-car-l[4-8]$/.test(typeId)) return 4;
  typeId = typeId.replace(/-l[2-8]$/, '');
  if (typeId === 'transport') return 5;
  if (typeId === 'armored-car') return 1;
  if (typeId === 'militia') return 7;
  if (typeId === 'light-tank') return 8;
  if (typeId === 'battleship') return 9;
  if (typeId === 'destroyer') return 10;
  if (typeId === 'submarine') return 11;
  if (typeId === 'cruiser') return 12;
  if (typeId === 'anti-air') return 13;
  if (typeId === 'light-fighter') return 14;
  if (typeId === 'medium-bomber') return 15;
  if (typeId === 'naval-bomber') return 19;
  if (typeId === 'heavy-bomber') return 16;
  if (typeId === 'airplane-truck') return 17;
  if (typeId === 'medium-tank') return 2;
  if (typeId === 'heavy-tank') return 6;
  if (typeId === 'artillery') return 3;
  return 0;
}

/** Combine levels of the same family, with the largest groups first. */
export function buildArmyCompositionRows(groups: readonly ProjectedTroopGroup[]): ArmyCompositionRow[] {
  const buckets = new Map<number, { count: number; weightedHealth: number }>();
  for (const group of groups) {
    if (group.count <= 0) continue;
    const kind = visualKindForUnit(group.typeId);
    const bucket = buckets.get(kind) ?? { count: 0, weightedHealth: 0 };
    bucket.count += group.count;
    bucket.weightedHealth += group.health * group.count;
    buckets.set(kind, bucket);
  }
  return [...buckets.entries()]
    .map(([kind, bucket]) => ({ kind, count: bucket.count, health: bucket.weightedHealth / bucket.count }))
    .sort((a, b) => b.count - a.count || a.kind - b.kind);
}

/** Represent every present family; homogeneous armies use up to four models. */
export function buildArmyFormation(groups: readonly ProjectedTroopGroup[]): ArmyFormationGroup[] {
  const buckets = new Map<ArmyModelKind, { count: number; weightedHealth: number }>();
  for (const group of groups) {
    if (group.count <= 0) continue;
    const kind = modelKindForUnit(group.typeId);
    const bucket = buckets.get(kind) ?? { count: 0, weightedHealth: 0 };
    bucket.count += group.count;
    bucket.weightedHealth += group.health * group.count;
    buckets.set(kind, bucket);
  }
  const categories = [...buckets.entries()]
    .map(([kind, bucket]) => ({
      kind, count: bucket.count, health: bucket.weightedHealth / bucket.count, slots: 1, remainder: 0,
    }))
    .sort((a, b) => a.kind - b.kind);
  const totalUnits = categories.reduce((sum, category) => sum + category.count, 0);
  const slotLimit = Math.min(Math.max(4, categories.length), totalUnits);
  const remaining = Math.max(0, slotLimit - categories.length);
  if (remaining > 0) {
    let assigned = 0;
    for (const category of categories) {
      const exact = remaining * category.count / totalUnits;
      const whole = Math.floor(exact);
      category.slots += whole;
      category.remainder = exact - whole;
      assigned += whole;
    }
    for (const category of [...categories].sort((a, b) =>
      b.remainder - a.remainder || b.count - a.count || a.kind - b.kind)) {
      if (assigned >= remaining) break;
      category.slots += 1;
      assigned += 1;
    }
  }
  return categories.flatMap((category) => Array.from({ length: category.slots }, () => ({
    kind: category.kind, count: category.count, health: category.health,
  })));
}
