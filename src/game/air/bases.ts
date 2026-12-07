import type { SimContext } from '../sim-context';
import type { WorldData, WorldProvince } from '../world-data';

export const AIRBASE_ROAD_ACCESS = 100;

const byWorld = new WeakMap<WorldData, ReadonlyMap<number, WorldProvince>>();

export function provinceById(world: WorldData, id: number): WorldProvince | undefined {
  let provinces = byWorld.get(world);
  if (!provinces) {
    provinces = new Map(world.provinces.map(province => [province.id, province]));
    byWorld.set(world, provinces);
  }
  return provinces.get(id);
}

export function operationalAirbase(
  { state, world }: Pick<SimContext, 'state' | 'world'>, countryId: number, provinceId: number | undefined,
): WorldProvince | undefined {
  if (provinceId === undefined || state.provinceOwners[provinceId] !== countryId
    || !state.provinceBuildings[provinceId]?.airbase) return undefined;
  return provinceById(world, provinceId);
}

/** At default Combat 6×, these take 20, 12, and 8 real minutes. */
export const AIRBASE_REFUEL_HOURS = [0, 2, 1.2, 0.8] as const;
