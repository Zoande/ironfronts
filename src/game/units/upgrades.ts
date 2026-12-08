/** Paid, persistent refits within an army. */
import type { SimContext } from '../sim-context';
import type { ArmyStack } from './army';
import type { ResourceCost } from './unit-types';
import { unitLevelCap, unitType } from './unit-catalog';
import { technologyLevels } from '../technology';
import type { CommandResult } from '../commands/types';
import { airFacilityLevel } from '../air/bases';

export interface ArmyUpgradeQuote {
  key: string;
  entries: Array<ArmyUpgradeSelection & { targetTypeId: string }>;
  cost: ResourceCost;
  totalHours: number;
  canStart: boolean;
  reason?: string;
}
export interface ArmyUpgrade {
  entries: ArmyUpgradeQuote['entries'];
  totalHours: number;
  remainingHours: number;
}

export interface ArmyUpgradeSelection {
  typeId: string;
  count: number;
}

export function priceArmyUpgrade(entries: readonly ArmyUpgradeQuote['entries'][number][]): Pick<ArmyUpgradeQuote, 'cost' | 'totalHours'> {
  const cost: Record<string, number> = {};
  let totalHours = 0;
  for (const entry of entries) {
    const from = unitType(entry.typeId), to = unitType(entry.targetTypeId);
    // Existing personnel are retained. Materials are the incremental build cost.
    for (const resource of ['funds', 'food', 'metal', 'oil', 'stone'] as const) {
      const amount = Math.ceil(Math.max(0, (to.buildCost[resource] ?? 0) - (from.buildCost[resource] ?? 0)) * entry.count);
      if (amount) cost[resource] = (cost[resource] ?? 0) + amount;
    }
    totalHours = Math.max(totalHours, Math.max(0.5, (to.buildWork - from.buildWork) * 0.5));
  }
  return { cost, totalHours };
}

export function canAffordArmyUpgrade(cost: ResourceCost, stockpile: ResourceCost): boolean {
  return (Object.keys(cost) as Array<keyof ResourceCost>)
    .every(resource => (stockpile[resource] ?? 0) >= (cost[resource] ?? 0));
}

export function armyUpgradeQuote(ctx: Pick<SimContext, 'state'>, army: ArmyStack): ArmyUpgradeQuote {
  const country = ctx.state.countries[army.ownerCountryId];
  const tech = technologyLevels(country);
  const home = army.air?.homeProvinceId;
  const aircraftCanRefit = army.air?.mode === 'grounded' && home !== undefined
    && ctx.state.provinceOwners[home] === army.ownerCountryId && airFacilityLevel(ctx.state.provinceBuildings[home]) > 0;
  let aircraftNeedAirbase = false;
  const entries = army.units.flatMap((group) => {
    const type = unitType(group.typeId);
    const level = Math.min(tech[type.technology], unitLevelCap(type.baseId));
    if (level <= type.level) return [];
    if (type.domain === 'air' && !aircraftCanRefit) {
      aircraftNeedAirbase = true;
      return [];
    }
    return [{ typeId: type.id, targetTypeId: `${type.baseId}-l${level}`, count: group.count }];
  });
  const pricing = priceArmyUpgrade(entries);
  const reason = army.upgrade ? 'This army is already upgrading.'
    : !entries.length ? aircraftNeedAirbase ? 'Aircraft refits require an operational airbase.'
      : 'All troops are at their highest researched level.'
    : (army.order || army.air?.queued || army.air?.groundOrder || army.battleFrontIds?.length || !['idle', 'atSea'].includes(army.status) || army.transport)
      ? 'Stop the army and finish combat or transport before upgrading.'
      : !country || !entries.some(entry => canAffordArmyUpgrade(priceArmyUpgrade([{ ...entry, count: 1 }]).cost, country.stockpile))
        ? 'Insufficient resources to upgrade a unit.' : undefined;
  return { key: JSON.stringify(entries), entries, ...pricing, canStart: !reason, ...(reason ? { reason } : {}) };
}

export function startArmyUpgrade(
  ctx: SimContext, army: ArmyStack, quoteKey: string, selection?: readonly ArmyUpgradeSelection[],
): CommandResult {
  const quote = armyUpgradeQuote(ctx, army);
  if (!quote.canStart) return { ok: false, reason: quote.reason };
  if (quote.key !== quoteKey) return { ok: false, reason: 'Troops or research changed. Review the updated upgrade quote.' };
  const entries = selection ? [] : quote.entries;
  if (selection) {
    const available = new Map(quote.entries.map(entry => [entry.typeId, entry]));
    for (const { typeId, count } of selection) {
      const entry = available.get(typeId);
      if (!entry || !Number.isSafeInteger(count) || count < 1 || count > entry.count) {
        return { ok: false, reason: 'Invalid troop quantity for this refit.' };
      }
      entries.push({ ...entry, count });
      available.delete(typeId);
    }
  }
  if (!entries.length) return { ok: false, reason: 'Select troops to upgrade.' };
  const { cost, totalHours } = priceArmyUpgrade(entries);
  const country = ctx.state.countries[army.ownerCountryId];
  if (!canAffordArmyUpgrade(cost, country.stockpile)) return { ok: false, reason: 'Insufficient resources for this refit.' };
  for (const [resource, amount] of Object.entries(cost)) {
    (country.stockpile as unknown as Record<string, number>)[resource] -= amount ?? 0;
  }
  army.upgrade = { entries, totalHours, remainingHours: totalHours };
  army.queuedOrders = [];
  army.queuedOrderError = null;
  if (army.artillery) { army.artillery.targetArmyId = null; army.artillery.manualTarget = false; }
  return { ok: true };
}

export function stepArmyUpgrades(ctx: Pick<SimContext, 'state'>, dtHours: number): void {
  for (const army of Object.values(ctx.state.armies)) {
    if (!army.upgrade) continue;
    army.upgrade.remainingHours = Math.max(0, army.upgrade.remainingHours - Math.max(0, dtHours));
    if (army.upgrade.remainingHours > 1e-9) continue;
    const upgraded = army.units.flatMap((group) => {
      const entry = army.upgrade!.entries.find((item) => item.typeId === group.typeId);
      if (!entry) return [group];
      const count = Math.min(group.count, entry.count);
      const remaining = group.count - count;
      const hpPerUnit = group.hp / group.count;
      const hp = count * hpPerUnit * unitType(entry.targetTypeId).maxHp / unitType(group.typeId).maxHp;
      const refitted = { ...group, count, typeId: entry.targetTypeId, hp };
      return remaining ? [{ ...group, count: remaining, hp: remaining * hpPerUnit }, refitted] : [refitted];
    });
    // Multiple source levels can converge into the same destination type.
    const merged = new Map<string, typeof upgraded[number]>();
    for (const group of upgraded) {
      const previous = merged.get(group.typeId);
      if (!previous) merged.set(group.typeId, { ...group });
      else {
        previous.experience = (previous.experience * previous.count + group.experience * group.count) / (previous.count + group.count);
        previous.count += group.count; previous.hp += group.hp;
      }
    }
    army.units = [...merged.values()];
    army.upgrade = null;
  }
}
