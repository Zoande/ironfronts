/** Design numbers are local rendering keys. Never serialize them in a save,
 * or infer a hidden research level from the viewer's own country. */
export const levelCounts = {
  infantry: 7, militia: 4, 'armored-car': 5, 'light-tank': 6, 'medium-tank': 7, 'heavy-tank': 7,
  artillery: 6, 'anti-air': 6,
  transport: 5, destroyer: 8, cruiser: 6, battleship: 6, submarine: 8,
  'light-fighter': 8, 'medium-bomber': 4, 'heavy-bomber': 8, 'naval-bomber': 8,
} as const;
export type Family = keyof typeof levelCounts;
// Ship whole families together while the collection is being rolled out.
export const published: Family[] = ['naval-bomber','medium-bomber','heavy-bomber','light-fighter','destroyer','cruiser','battleship','submarine','artillery','anti-air','infantry','militia','armored-car','transport','light-tank','medium-tank','heavy-tank'];
export function available(d: Design) { return d.family !== 'airplane-truck' && !d.packed && published.includes(d.family); }
export const airframes = ['light-fighter', 'medium-bomber', 'heavy-bomber', 'naval-bomber'] as const;
export type Airframe = typeof airframes[number];
export function isAirframe(id: string): id is Airframe {
  return (airframes as readonly string[]).includes(id);
}
export function afloat(family: string): boolean {
  return ['transport','destroyer','cruiser','battleship','submarine'].includes(family);
}

export interface Design {
  index: number;
  id: string;
  family: Family | 'airplane-truck';
  level: number;
  packed: boolean;
}

export const collection: Design[] = [];
const numbered = new Map<string, Design>();
function add(id: string, family: Design['family'], level: number, packed: boolean) {
  const design = { id, family, level, packed, index: collection.length+1 };
  collection.push(design);
  numbered.set(id,design);
}
for (const family of Object.keys(levelCounts) as Family[]) {
  for (let level=1; level<=levelCounts[family]; level++) {
    const id = level === 1 ? family : family+'-l'+level;
    add(id,family,level,false);
    if (isAirframe(family)) add('packed-'+id,family,level,true);
  }
}
add('transport-unknown','transport',0,false);
add('airplane-truck','airplane-truck',0,true);

export function designFor(id: string, packed = false): Design | undefined {
  return numbered.get(packed ? 'packed-'+id : id);
}
export const designNumber = (index: number) => collection[index-1] as Design | undefined;
