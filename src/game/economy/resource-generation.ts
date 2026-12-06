import type { PhysicalResource, ResourcePotential } from '../game-state';
import type { WorldData } from '../world-data';
import { RESOURCE_HUBS } from './resource-hubs';
import { PHYSICAL_RESOURCES } from './resources';

const SPREAD: Record<PhysicalResource, readonly [number, number]> = {
  food: [140, 900], stone: [120, 750], metal: [100, 600], oil: [80, 500],
};
export function deterministicResourceNoise(seed: number, provinceId: number, resource: PhysicalResource): number {
  let h = (seed ^ Math.imul(provinceId + 1, 0x9e3779b1)) >>> 0;
  for (let i = 0; i < resource.length; i += 1) h = Math.imul(h ^ resource.charCodeAt(i), 0x85ebca6b) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d) >>> 0; h ^= h >>> 15;
  return ((h >>> 0) / 0xffffffff) * 0.2 - 0.1;
}

export function wrappedWorldDistance(a: readonly [number, number], b: readonly [number, number], width: number): number {
  let dx = Math.abs(a[0] - b[0]);
  dx = Math.min(dx, width - dx);
  return Math.hypot(dx, a[1] - b[1]);
}

export function resourceHubSpread(resource: PhysicalResource, concentration: number): number {
  const [minSpread, maxSpread] = SPREAD[resource];
  return minSpread + Math.pow(1 - concentration, 1.5) * (maxSpread - minSpread);
}

export function gaussianHubContribution(amount: number, distance: number, spread: number): number {
  return amount * Math.exp(-Math.pow(distance / spread, 2));
}

export function generateResourcePotential(world: WorldData, seed: number): Record<number, ResourcePotential> {
  if (world.resourcePotential) return world.resourcePotential;
  const centers = new Map(world.provinces.map((province) => [province.id, province.center]));
  const out: Record<number, ResourcePotential> = {};
  for (const province of world.provinces) {
    const potential: ResourcePotential = { food: 0, stone: 0, metal: 0, oil: 0 };
    for (const resource of PHYSICAL_RESOURCES) {
      let raw = 0;
      for (const hub of RESOURCE_HUBS) {
        if (hub.resource !== resource) continue;
        const center = centers.get(hub.centerProvinceId);
        if (!center) continue;
        const spread = resourceHubSpread(resource, hub.concentration);
        const distance = wrappedWorldDistance(province.center, center, world.width);
        raw += gaussianHubContribution(hub.amount, distance, spread);
      }
      potential[resource] = Math.max(0, Math.min(1,
        raw * (1 + deterministicResourceNoise(seed, province.id, resource)) / 100));
    }
    out[province.id] = potential;
  }
  return out;
}
