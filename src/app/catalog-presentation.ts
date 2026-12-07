import type { RemoteGameSession } from '../client/remote-session';
import { realSecondsForHours } from '../game/session/simulation-speeds';

import type { BuildingId } from '../game/building-ids';
import { unitLevelCap } from '../game/units/unit-catalog';
import { TECHNOLOGY_LABELS } from '../game/technology';
import type { UnitTechnologyBranch } from '../game/technology-branches';
import type { UnitCategory } from '../game/units/unit-types';
import type { ProvinceBuildingOption, ProvinceTrainingOption } from '../ui/ui-state';
export type { BuildingId } from '../game/building-ids';

type CostItem = { resource: 'funds' | 'manpower' | 'food' | 'stone' | 'metal' | 'oil'; amount: number };
const costItemsFrom = (cost: Record<string, number>): CostItem[] => Object.entries(cost)
  .filter(([, amount]) => amount > 0)
  .map(([resource, amount]) => ({ resource: resource as CostItem['resource'], amount }));
const costLabelFrom = (items: readonly CostItem[]): string => items.map((item) => `${item.amount} ${item.resource}`).join(' · ');
export type WorkOrderView = { progressWork?: number; totalWork?: number; progressHours?: number; totalHours?: number; workRate?: number };

export function createCatalogPresentation(session: RemoteGameSession) {
  const gameUnit = (typeId: string): Record<string, unknown> => session.unit(typeId) ?? { id: typeId, name: typeId, cost: {} };
  const gameUnitLabel = (typeId: string): string => String(gameUnit(typeId).name ?? typeId);
  const unitCostItems = (typeId: string): CostItem[] =>
    costItemsFrom((gameUnit(typeId).buildCost ?? gameUnit(typeId).cost ?? {}) as Record<string, number>);
  const buildingLabel = (id: BuildingId): string => String(session.building(id)?.label ?? id);
  const buildingRecipe = (id: BuildingId, tier: number): { work?: number; cost?: Record<string, number> } | undefined => {
    const definition = session.building(id);
    const tiers = definition?.tiers as Array<{ work?: number; cost?: Record<string, number> }> | undefined;
    return tiers?.[tier - 1];
  };
  const buildingCostItems = (id: BuildingId, tier = 1): CostItem[] => {
    const cost = buildingRecipe(id, tier)?.cost ?? session.building(id)?.cost ?? {};
    return costItemsFrom(cost as Record<string, number>);
  };
  const orderPercent = (o: WorkOrderView): number => {
    const progress = o.progressWork ?? o.progressHours ?? 0;
    const total = o.totalWork ?? o.totalHours ?? 0;
    return total > 0 ? Math.min(99, Math.floor((progress / total) * 100)) : 0;
  };
  const orderEtaSeconds = (order: WorkOrderView, track: 'training' | 'construction'): number => {
    const remaining = (order.totalWork ?? order.totalHours ?? 0) - (order.progressWork ?? order.progressHours ?? 0);
    const hours = Math.max(0, remaining) / Math.max(0.01, order.workRate ?? 1);
    return realSecondsForHours(hours, session.speedFor(track));
  };

  function trainingCatalogue(provinceId: number): ProvinceTrainingOption[] {
    const options = new Map(session.productionOptions(provinceId).map(option =>
      [option.unitTypeId.replace(/-l[2-8]$/, ''), option]));
    // The wire carries eligible families and their actual tier/work rate. Use
    // the catalogue to show locked research and missing facilities as well.
    const families = session.catalogs.units.filter(unit => unit.level === 1 && unit.requiredBuilding);
    return families.map(base => {
      const baseId = String(base.id);
      const option = options.get(baseId);
      const branch = base.technology as UnitTechnologyBranch;
      const researchedLevel = session.ownCountry.technologies?.[branch] ?? 1;
      const level = Math.min(researchedLevel, unitLevelCap(baseId));
      const id = option?.unitTypeId ?? (level <= 1 ? baseId : `${baseId}-l${level}`);
      const costItems = unitCostItems(id);
      const facility = base.requiredBuilding as BuildingId;
      const lockedReason = level === 0 ? `Requires ${TECHNOLOGY_LABELS[branch]} Level 1 research.`
        : facility === 'shipyard' ? 'Requires a Shipyard in a city with navigable sea access.'
          : `Requires ${buildingLabel(facility)}.`;
      const unit = gameUnit(id);
      const totalWork = Number(unit.buildWork ?? unit.buildTimeHours);
      return {
        id, name: String(base.name), category: base.category as UnitCategory,
        costItems, costLabel: costLabelFrom(costItems),
        available: option?.available ?? false, affordable: option?.affordable ?? false,
        reason: option ? option.reason : lockedReason,
        etaSeconds: option && totalWork > 0 && option.workRate !== 0
          ? orderEtaSeconds({ totalWork, workRate: option.workRate }, 'training') : undefined,
      };
    });
  }

  function constructionCatalogue(provinceId: number): ProvinceBuildingOption[] {
    const workRate = session.state.provinceActions[provinceId]?.constructionWorkRate;
    return session.buildable(provinceId).map(({ id, available, affordable, reason, targetTier }) => {
      const tier = targetTier ?? 1;
      const costItems = buildingCostItems(id, tier);
      const totalWork = Number(buildingRecipe(id, tier)?.work ?? session.building(id)?.buildWork);
      return {
        id, name: buildingLabel(id), targetTier: tier,
        costItems, costLabel: costLabelFrom(costItems), affordable, available, reason,
        etaSeconds: totalWork > 0 && workRate !== 0 && reason !== 'Maximum level reached.'
          ? orderEtaSeconds({ totalWork, workRate }, 'construction') : undefined,
      };
    });
  }

  return { gameUnit, gameUnitLabel, buildingLabel, orderPercent, orderEtaSeconds, trainingCatalogue, constructionCatalogue };
}
