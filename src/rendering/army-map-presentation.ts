import { designFor, designNumber, type Design } from '../../unit-art/collection/catalog';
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
// Direct renderer previews may have no sideband. Never fill in a hidden
// convoy level. Live armies always supply a projected design number.
const defaults=CAMPAIGN_MODELS.map((name,kind)=>designFor(kind===4?'armored-car-l4':kind===2?'medium-tank':
  kind===5?'transport-unknown':name));

export function actorDesign(kind: number, variant: number): Design | undefined {
  return designNumber(variant) ?? defaults[kind];
}

export type ArmyModelKind = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 19;
export const isAircraftKind = (kind: number) => (kind >= 14 && kind <= 16) || kind === 19;
export const isShipKind = (kind: number) => kind === 5 || (kind >= 9 && kind <= 12);

export interface ProjectedTroopGroup {
  readonly typeId: string;
  readonly truck?: boolean;
  readonly count: number;
  readonly health: number;
}

export interface ArmyFormationGroup {
  readonly kind: ArmyModelKind;
  readonly design: Design;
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
  return counterIcons.units.indexOf(family);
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
    const kind = visualKindForUnit(group.truck ? 'airplane-truck' : group.typeId==='transport-unknown' ? 'transport' : group.typeId);
    const bucket = buckets.get(kind) ?? { count: 0, weightedHealth: 0 };
    bucket.count += group.count;
    bucket.weightedHealth += group.health * group.count;
    buckets.set(kind, bucket);
  }
  return [...buckets.entries()]
    .map(([kind, bucket]) => ({ kind, count: bucket.count, health: bucket.weightedHealth / bucket.count }))
    .sort((a, b) => b.count - a.count || a.kind - b.kind);
}

export function transportDesign(level?: number): Design {
  if (!level) return designFor('transport-unknown')!;
  return designFor(level===1?'transport':'transport-l'+level) ?? designFor('transport-unknown')!;
}

/** Behavior codes drive movement and effects. Each draw keeps a separate
 * design number, including the airframe inside a truck. Reserve one slot
 * per family before spending spare slots on other refits, then repeats. */
export function buildArmyFormation(groups: readonly ProjectedTroopGroup[]): ArmyFormationGroup[] {
  interface Bucket {
    kind: ArmyModelKind;
    design: Design;
    count: number;
    hp: number;
    slots: number;
  }
  const buckets = new Map<number,Bucket>();
  for (const group of groups) {
    if (!(group.count>0)) continue;
    const design = designFor(group.typeId,group.truck) ?? (group.truck ? designFor('airplane-truck') : undefined);
    if (!design) continue;
    const kind = design.packed ? 17 : design.family==='transport' ? 5 : modelKindForUnit(design.id);
    const bucket = buckets.get(design.index) ?? {kind,design,count:0,hp:0,slots:0};
    bucket.count += group.count;
    bucket.hp += group.health * group.count;
    buckets.set(design.index,bucket);
  }
  const categories=[...buckets.values()].sort((a,b)=>a.kind-b.kind || b.count-a.count ||
    b.design.level-a.design.level || a.design.index-b.design.index);
  const families = new Set<number|string>();
  let total=0;
  for (const c of categories) {
    // The two existing scout behavior codes have independent visible positions.
    const key=c.design.packed ? c.design.family : c.kind;
    if(!families.has(key)) c.slots=1;
    families.add(key);
    total+=c.count;
  }
  let remaining=Math.min(Math.max(4,families.size),total)-families.size;
  if(remaining>0) {
    const refits=categories.filter(c=>!c.slots).sort((a,b)=>b.count-a.count || b.design.level-a.design.level || a.kind-b.kind);
    for(const c of refits) {
      if(!remaining) break;
      c.slots=1;
      remaining--;
    }
    while(remaining>0) {
      let next:Bucket|undefined;
      for(const c of categories) {
        if(c.slots>=c.count) continue;
        if(!next || c.count/(c.slots+.5)>next.count/(next.slots+.5)) next=c;
      }
      if(!next) break;
      next.slots++;
      remaining--;
    }
  }
  return categories.flatMap(c=>Array.from({length:c.slots},()=>({
    kind:c.kind,design:c.design,count:c.count,health:c.hp/c.count,
  })));
}
