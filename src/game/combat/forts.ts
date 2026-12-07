import { FORT_CAMOUFLAGE_LEVELS, FORT_DEFENSE_MULTIPLIERS } from '../building-effects';
import { wrappedDistanceSq } from '../geometry';
import { combatDomain } from '../naval/transport';
import type { SimContext } from '../sim-context';
import type { ArmyStack } from '../units/army';
import { PROVINCE_CAPTURE_RADIUS } from './constants';

type FortContext = Pick<SimContext, 'state' | 'world'>;

function ownedLandProvince({ state, world }: FortContext, army: ArmyStack): number {
  if (combatDomain(army) !== 'land' || army.status === 'embarking') return -1;
  const provinceId = world.provinceAt(army.x, army.z);
  return state.provinceOwners[provinceId] === army.ownerCountryId ? provinceId : -1;
}

export function fortDefenseMultiplier(ctx: FortContext, army: ArmyStack): number {
  const provinceId = ownedLandProvince(ctx, army);
  const level = ctx.state.provinceBuildings[provinceId]?.fort ?? 0;
  if (!level) return 1;
  const center = ctx.world.provinces.find((province) => province.id === provinceId)?.center;
  if (!center || wrappedDistanceSq(army.x, army.z, center[0], center[1], ctx.world.width) > PROVINCE_CAPTURE_RADIUS ** 2) {
    return 1;
  }
  return FORT_DEFENSE_MULTIPLIERS[level] ?? 1;
}

export function fortCamouflageLevel(ctx: FortContext, army: ArmyStack): number {
  if (army.order || (army.status !== 'idle' && army.status !== 'engaged')) return 0;
  const provinceId = ownedLandProvince(ctx, army);
  return FORT_CAMOUFLAGE_LEVELS[ctx.state.provinceBuildings[provinceId]?.fort ?? 0] ?? 0;
}
