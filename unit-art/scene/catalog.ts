/** Shared by the map compiler, GPU and atlas renderer. All distances use
 * campaign units. A record always stores the *finished* footprint, including
 * balconies, eaves, stoops and other projections. */
export const REGIONS = ['industrial', 'mediterranean', 'northern', 'arid', 'tropical', 'eastAsian'] as const;
export type Region = typeof REGIONS[number];

export const FLORA = [
  'oak', 'birch', 'fir', 'umbrellaPine', 'cypress', 'palm', 'willow', 'orchard',
  'juniper', 'hedge', 'spruce', 'outcrop', 'reeds', 'poplar', 'rainTree', 'grass',
] as const;
export type Flora = typeof FLORA[number];

/** Width, representative eave height, depth. The modeller authors in these
 * coordinates. Instance scales vary by lot and distance never alters a plot. */
export const STRUCTURES = {
  cottage: [6.8, 3.2, 5.2],
  townhouse: [6.1, 6.5, 6.3],
  shop: [6.6, 5.1, 5.8],
  warehouse: [10.5, 4.7, 7.3],
  clockTower: [7.6, 10.2, 6.6],
  chapel: [7.7, 6.2, 9.3],
  mill: [10.3, 5.8, 8.4],
  farm: [9.4, 3.8, 7.6],
  villa: [7.4, 4.9, 6.5],
  logHouse: [6.9, 4.0, 5.3],
  courtyard: [8.6, 4.2, 7.8],
  veranda: [7.5, 4.4, 6.6],
  shophouse: [6.6, 5.6, 7.3],
  depot: [9.3, 5.2, 6.9],
  arcade: [9.8, 6.9, 7.1],
  bathhouse: [8.3, 6.7, 7.7],
  pagoda: [7.8, 10.5, 7.8],
  granary: [8.4, 8.1, 6.7],
  bazaar: [6.9, 2.4, 5.6],
  tenement: [8.6, 8.7, 6.6],
  cabin: [5.1, 2.9, 4.2],
  waterTower: [4.1, 7.2, 4.1],
  lighthouse: [5.8, 8.1, 5.8],
  quay: [15.2, 5.3, 10.8],
  wharf: [7.8, 2.1, 7.5],
  square: [7.4, 2.4, 7.4],
  cart: [2.4, 1.7, 3.3],
  stores: [3.3, 1.5, 2.4],
  windmill: [6.7, 6.1, 6.4],
  garden: [5.4, 1.3, 4.8],
} as const;
export type Structure = keyof typeof STRUCTURES;
export const TOWN_MESHES = Object.keys(STRUCTURES) as Structure[];
export const STRUCTURE_ID = Object.fromEntries(TOWN_MESHES.map((name, i) => [name, i])) as Record<Structure, number>;

export const DISTRICT_KITS: Record<Region, readonly Structure[]> = {
  industrial: ['townhouse', 'cottage', 'shop', 'tenement', 'townhouse', 'cottage', 'mill', 'depot'],
  mediterranean: ['villa', 'villa', 'shop', 'courtyard', 'arcade', 'villa', 'warehouse', 'townhouse'],
  northern: ['logHouse', 'logHouse', 'cottage', 'shop', 'logHouse', 'granary', 'warehouse', 'townhouse'],
  arid: ['courtyard', 'courtyard', 'bazaar', 'arcade', 'courtyard', 'bathhouse', 'villa', 'depot'],
  tropical: ['veranda', 'veranda', 'cabin', 'bazaar', 'veranda', 'shophouse', 'villa', 'warehouse'],
  eastAsian: ['shophouse', 'shophouse', 'courtyard', 'shophouse', 'depot', 'veranda', 'warehouse', 'shop'],
};

export const SMALL_DRESSING = new Set<Structure>(['cart', 'stores', 'garden', 'bazaar', 'square']);
export const WATERFRONT = new Set<Structure>(['quay', 'wharf']);
