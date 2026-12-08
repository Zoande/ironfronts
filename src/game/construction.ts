/** Data-driven provincial building construction. */
import type { SimContext } from './sim-context';
import { awardCommanderXp } from './commander-xp';
import type { ConstructionOrder, ProvinceBuildings, Stockpile } from './game-state';
import type { BuildingId } from './building-ids';
import { TECHNOLOGY_LABELS, technologyLevels } from './technology';
import { shipyardLaunchPoint } from './naval/navigation';
import { provinceQueueLimitReason } from './province-queue-limit';

interface TierRecipe { readonly cost: Partial<Stockpile>; readonly work: number }
interface BuildingDef {
  readonly label: string;
  readonly kind: 'military' | 'industry' | 'recruitment' | 'fortification';
  readonly tiers: readonly TierRecipe[];
  /** Tier-I aliases retained for existing presentation consumers. */
  readonly cost: Partial<Stockpile>;
  readonly buildWork: number;
  readonly buildTimeHours: number;
}
const definition = (
  label: string, kind: BuildingDef['kind'], recipes: readonly TierRecipe[],
  extendMilitaryTiers = kind === 'military' && recipes.length === 5,
): BuildingDef => {
  const tiers = [...recipes];
  const growth = [1.45, 1.7, 2] as const;
  for (const factor of extendMilitaryTiers ? growth : []) {
    const previous = tiers.at(-1)!;
    tiers.push({
      work: Math.round(previous.work * factor),
      cost: Object.fromEntries(Object.entries(previous.cost).map(([key, value]) => [key, Math.round((value ?? 0) * factor)])),
    });
  }
  return { label, kind, tiers, cost: tiers[0].cost, buildWork: tiers[0].work, buildTimeHours: tiers[0].work };
};

const AIRBASE_TIERS: readonly TierRecipe[] = [
  { work: 7, cost: { funds: 2500, stone: 500, metal: 200 } },
  { work: 21, cost: { funds: 5000, stone: 1000, metal: 450 } },
  { work: 56, cost: { funds: 10000, stone: 2500, metal: 1000 } },
];

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  barracks: definition('Barracks', 'military', [
    { work: 4, cost: { funds: 700, stone: 180 } }, { work: 8, cost: { funds: 1100, stone: 280 } },
    { work: 14, cost: { funds: 1700, stone: 420 } }, { work: 26, cost: { funds: 2600, stone: 650 } },
    { work: 42, cost: { funds: 4000, stone: 1000 } },
  ]),
  tankPlant: definition('Tank Plant', 'military', [
    { work: 12, cost: { funds: 2200, stone: 400, metal: 300 } }, { work: 16, cost: { funds: 3200, stone: 600, metal: 450 } },
    { work: 22, cost: { funds: 4500, stone: 850, metal: 650 } }, { work: 30, cost: { funds: 6500, stone: 1200, metal: 900 } },
    { work: 42, cost: { funds: 9000, stone: 1700, metal: 1300 } },
  ]),
  ordnance: definition('Ordnance Workshop', 'military', [
    { work: 12, cost: { funds: 2500, stone: 450, metal: 350 } }, { work: 17, cost: { funds: 3600, stone: 675, metal: 525 } },
    { work: 23, cost: { funds: 5200, stone: 950, metal: 750 } }, { work: 31, cost: { funds: 7500, stone: 1400, metal: 1100 } },
    { work: 43, cost: { funds: 10500, stone: 2000, metal: 1600 } },
  ]),
  shipyard: definition('Shipyard', 'military', [
    { work: 12, cost: { funds: 2500, stone: 450, metal: 350 } }, { work: 17, cost: { funds: 3600, stone: 675, metal: 525 } },
    { work: 23, cost: { funds: 5200, stone: 950, metal: 750 } }, { work: 31, cost: { funds: 7500, stone: 1400, metal: 1100 } },
    { work: 43, cost: { funds: 10500, stone: 2000, metal: 1600 } },
  ]),
  airbase: definition('Airbase', 'military', AIRBASE_TIERS),
  aircraftFactory: definition('Aircraft Factory', 'military', [
    ...AIRBASE_TIERS,
    { work: 84, cost: { funds: 15000, stone: 3500, metal: 1800 } },
    { work: 112, cost: { funds: 24000, stone: 5000, metal: 3000 } },
  ], false),
  missileSite: definition('Missile Site', 'military', [
    { work: 27, cost: { funds: 5000, stone: 900, metal: 900 } }, { work: 30, cost: { funds: 7200, stone: 1300, metal: 1300 } },
    { work: 34, cost: { funds: 10000, stone: 1800, metal: 1800 } }, { work: 38, cost: { funds: 14000, stone: 2500, metal: 2500 } },
    { work: 44, cost: { funds: 20000, stone: 3500, metal: 3500 } },
  ]),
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
  if (buildingId !== 'industry' && buildingId !== 'recruitmentOffice' && buildingId !== 'fort' && buildingId !== 'airbase') {
    const technology = technologyLevels(ctx.state.countries[countryId]);
    if (buildingId === 'missileSite' && targetTier === 1 && technology.artillery < 8) {
      return { id: buildingId, targetTier, affordable: false, reason: 'Requires Artillery Level 8.' };
    }
    const branch = buildingId === 'missileSite' ? 'ordnance' : buildingId;
    if (targetTier > technology[branch]) {
      return { id: buildingId, targetTier, affordable: false, reason: `Requires ${TECHNOLOGY_LABELS[branch]} research Level ${targetTier}.` };
    }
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
    targetTier: option.targetTier, progressWork: 0, totalWork: recipe.work,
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
