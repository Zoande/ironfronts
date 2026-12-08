/** Data-driven provincial building construction. */
import type { SimContext } from './sim-context';
import { awardCommanderXp } from './commander-xp';
import type { ConstructionOrder, ProvinceBuildings, Stockpile } from './game-state';
import type { BuildingId } from './building-ids';
import { compressedBuildingTiers, type TierRecipe } from './building-recipes';
import { shipyardLaunchPoint } from './naval/navigation';
import { provinceQueueLimitReason } from './province-queue-limit';

interface BuildingDef {
  readonly label: string;
  readonly kind: 'military' | 'industry' | 'recruitment' | 'fortification';
  readonly tiers: readonly TierRecipe[];
  /** Tier-I aliases retained for existing presentation consumers. */
  readonly cost: Partial<Stockpile>;
  readonly buildWork: number;
  readonly buildTimeHours: number;
}
function definition(label: string, kind: BuildingDef['kind'], tiers: readonly TierRecipe[]): BuildingDef {
  return { label, kind, tiers, cost: tiers[0].cost, buildWork: tiers[0].work, buildTimeHours: tiers[0].work };
}

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  barracks: definition('Barracks', 'military', compressedBuildingTiers('barracks')),
  tankPlant: definition('Tank Plant', 'military', compressedBuildingTiers('tankPlant')),
  ordnance: definition('Ordnance Workshop', 'military', compressedBuildingTiers('ordnance')),
  shipyard: definition('Shipyard', 'military', compressedBuildingTiers('shipyard')),
  airbase: definition('Airbase', 'military', [
    { work: 7, cost: { funds: 600, stone: 220, metal: 60 } },
    { work: 21, cost: { funds: 1200, stone: 400, metal: 150 } },
    { work: 56, cost: { funds: 2500, stone: 850, metal: 350 } },
  ]),
  aircraftFactory: definition('Aircraft Factory', 'military', [
    { work: 7, cost: { funds: 2000, stone: 350, metal: 300 } },
    { work: 28, cost: { funds: 6500, stone: 1100, metal: 950 } },
    { work: 64, cost: { funds: 12000, stone: 2200, metal: 1700 } },
    { work: 112, cost: { funds: 22000, stone: 4200, metal: 3200 } },
    { work: 175, cost: { funds: 32000, stone: 5600, metal: 4400 } },
  ]),
  missileSite: definition('Missile Site', 'military', compressedBuildingTiers('missileSite')),
  industry: definition('Industry', 'industry', [
    { work: 8, cost: { funds: 600, stone: 150, metal: 65 } },
    { work: 18, cost: { funds: 1700, stone: 400, metal: 180 } },
    { work: 36, cost: { funds: 4300, stone: 1000, metal: 500 } },
    { work: 72, cost: { funds: 10500, stone: 2400, metal: 1250, oil: 250 } },
    { work: 144, cost: { funds: 24000, stone: 5500, metal: 3200, oil: 650 } },
  ]),
  recruitmentOffice: definition('Recruitment Office', 'recruitment', [
    { work: 7, cost: { funds: 500, stone: 100 } },
    { work: 14, cost: { funds: 1200, stone: 250 } },
    { work: 28, cost: { funds: 2800, stone: 500, metal: 100 } },
    { work: 56, cost: { funds: 6500, stone: 1000, metal: 250 } },
    { work: 112, cost: { funds: 15000, stone: 2200, metal: 600 } },
  ]),
  fort: definition('Fort', 'fortification', [
    { work: 3.5, cost: { funds: 500, stone: 260 } },
    { work: 14, cost: { funds: 1500, stone: 700, metal: 100 } },
    { work: 42, cost: { funds: 4500, stone: 1800, metal: 650 } },
    { work: 112, cost: { funds: 12500, stone: 4200, metal: 2400 } },
    { work: 224, cost: { funds: 30000, stone: 8500, metal: 6500 } },
  ]),
};

const EMPTY_BUILDINGS: ProvinceBuildings = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0 };
export interface BuildResult { readonly ok: boolean; readonly reason?: string; readonly orderId?: string }
export interface BuildOption { readonly id: BuildingId; readonly affordable: boolean; readonly targetTier: number; readonly reason?: string }

function isUrban(ctx: SimContext, provinceId: number): boolean {
  return ctx.world.provinces.find((province) => province.id === provinceId)?.urban ?? false;
}

export function aircraftFacilitySiteBlock(buildingId: BuildingId, urban: boolean): string | undefined {
  if (buildingId === 'airbase' && urban) return 'Airbases can only be built outside cities.';
  if (buildingId === 'aircraftFactory' && !urban) return 'Aircraft Factories can only be built in a city.';
}
function affordable(stockpile: Stockpile, cost: Partial<Stockpile>): boolean {
  return Object.entries(cost).every(([key, value]) => stockpile[key as keyof Stockpile] >= (value ?? 0));
}
function currentTier(ctx: SimContext, provinceId: number, buildingId: BuildingId): number {
  return ctx.state.provinceBuildings[provinceId]?.[buildingId] ?? 0;
}
function nextTier(ctx: SimContext, provinceId: number, buildingId: BuildingId): number {
  const queued = (ctx.state.constructionQueues[provinceId] ?? [])
    .filter((order) => order.buildingId === buildingId)
    .reduce((max, order) => Math.max(max, order.targetTier ?? 1), 0);
  return Math.max(currentTier(ctx, provinceId, buildingId), queued) + 1;
}
function eligibility(ctx: SimContext, provinceId: number, buildingId: BuildingId, countryId: number, urban: boolean): BuildOption {
  const def = BUILDINGS[buildingId];
  const targetTier = nextTier(ctx, provinceId, buildingId);
  if (ctx.state.provinceOwners[provinceId] !== countryId) return { id: buildingId, targetTier, affordable: false, reason: 'Not your province.' };
  const maxTier = def.tiers.length;
  if (targetTier > maxTier) {
    return { id: buildingId, targetTier: maxTier, affordable: false, reason: 'Maximum level reached.' };
  }
  if (buildingId === 'shipyard' && (!urban || !shipyardLaunchPoint(ctx.world, provinceId))) {
    return { id: buildingId, targetTier, affordable: false, reason: 'Shipyards require a city with navigable sea access.' };
  }
  const aircraftSiteBlock = aircraftFacilitySiteBlock(buildingId, urban);
  if (aircraftSiteBlock) return { id: buildingId, targetTier, affordable: false, reason: aircraftSiteBlock };
  if (!urban && (buildingId === 'tankPlant' || buildingId === 'missileSite' || buildingId === 'industry')) {
    return { id: buildingId, targetTier, affordable: false, reason: `${def.label} can only be built in a city.` };
  }
  const recipe = def.tiers[targetTier - 1];
  const country = ctx.state.countries[countryId];
  const canPay = Boolean(recipe && country && affordable(country.stockpile, recipe.cost));
  const reason = provinceQueueLimitReason('construction', ctx.state.constructionQueues[provinceId]?.length ?? 0)
    ?? (!canPay ? 'Insufficient resources.' : undefined);
  return { id: buildingId, targetTier, affordable: canPay, reason };
}

export function buildOptions(ctx: SimContext, provinceId: number, countryId: number): BuildOption[] {
  if (ctx.state.provinceOwners[provinceId] !== countryId) return [];
  const urban = isUrban(ctx, provinceId);
  return (Object.keys(BUILDINGS) as BuildingId[]).map((id) => eligibility(ctx, provinceId, id, countryId, urban));
}
export function buildableBuildings(ctx: SimContext, provinceId: number, countryId: number): BuildingId[] {
  return buildOptions(ctx, provinceId, countryId).filter((option) => option.affordable && !option.reason).map((option) => option.id);
}
export function costLabel(building: BuildingId, tier = 1): string {
  return Object.entries(BUILDINGS[building].tiers[tier - 1]?.cost ?? {}).map(([key, value]) => `${value} ${key}`).join(' · ');
}

export function queueBuilding(ctx: SimContext, provinceId: number, buildingId: BuildingId, countryId: number): BuildResult {
  if (!Object.hasOwn(BUILDINGS, buildingId)) return { ok: false, reason: 'Unknown building.' };
  const option = eligibility(ctx, provinceId, buildingId, countryId, isUrban(ctx, provinceId));
  if (option.reason) return { ok: false, reason: option.reason };
  const recipe = BUILDINGS[buildingId].tiers[option.targetTier - 1];
  const country = ctx.state.countries[countryId]!;
  for (const [key, amount] of Object.entries(recipe.cost)) country.stockpile[key as keyof Stockpile] -= amount ?? 0;
  const order: ConstructionOrder = {
    id: `bld-${ctx.state.nextOrderId++}`, buildingId, ownerCountryId: countryId,
    targetTier: option.targetTier, paidCost: recipe.cost, progressWork: 0, totalWork: recipe.work,
    progressHours: 0, totalHours: recipe.work,
  };
  (ctx.state.constructionQueues[provinceId] ??= []).push(order);
  return { ok: true, orderId: order.id };
}

export interface BuildingCompletion { readonly ownerCountryId: number; readonly provinceId: number; readonly buildingId: BuildingId; readonly targetTier?: number }
export function stepConstruction(ctx: SimContext, dtHours: number): BuildingCompletion[] {
  const done: BuildingCompletion[] = [];
  for (const [rawId, queue] of Object.entries(ctx.state.constructionQueues)) {
    const provinceId = Number(rawId);
    while (queue.length && ctx.state.provinceOwners[provinceId] !== queue[0].ownerCountryId) queue.shift();
    let capacity = dtHours * (ctx.state.provinceEconomies?.[provinceId]?.constructionCapacity ?? 1);
    while (queue.length && capacity > 1e-12) {
      const active = queue[0];
      const total = active.totalWork ?? active.totalHours ?? 1;
      const progress = active.progressWork ?? active.progressHours ?? 0;
      const used = Math.min(capacity, Math.max(0, total - progress));
      active.progressWork = progress + used; active.progressHours = active.progressWork; capacity -= used;
      if (active.progressWork + 1e-12 < total) break;
      queue.shift();
      const buildingId = active.buildingId as BuildingId;
      if (!Object.hasOwn(BUILDINGS, buildingId)) continue;
      const buildings = (ctx.state.provinceBuildings[provinceId] ??= { ...EMPTY_BUILDINGS });
      buildings[buildingId] = active.targetTier ?? 1;
      awardCommanderXp(ctx.state, active.ownerCountryId, 'construction');
      done.push({ provinceId, buildingId, ownerCountryId: active.ownerCountryId,
        ...(BUILDINGS[buildingId].kind !== 'military' ? { targetTier: active.targetTier } : {}) });
    }
    if (!queue.length) delete ctx.state.constructionQueues[provinceId];
  }
  return done;
}
