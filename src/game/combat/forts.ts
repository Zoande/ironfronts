import { FORT_CAMOUFLAGE_LEVELS, FORT_DEFENSE_MULTIPLIERS } from '../building-effects';
import { combatDomain } from '../naval/transport';
import type { SimContext } from '../sim-context';
import type { ArmyStack } from '../units/army';

type FortContext = Pick<SimContext, 'state' | 'world'>;

function ownedFortLevel({ state, world }: FortContext, army: ArmyStack): number {
  if (combatDomain(army) !== 'land' || army.status === 'embarking') return 0;
  const provinceId = world.provinceAt(army.x, army.z);
  return state.provinceOwners[provinceId] === army.ownerCountryId
    ? state.provinceBuildings[provinceId]?.fort ?? 0 : 0;
}

export function fortDefenseMultiplier(ctx: FortContext, army: ArmyStack): number {
  return FORT_DEFENSE_MULTIPLIERS[ownedFortLevel(ctx, army)] ?? 1;
}

export function fortCamouflageLevel(ctx: FortContext, army: ArmyStack): number {
  if (army.order || (army.status !== 'idle' && army.status !== 'engaged')) return 0;
  return FORT_CAMOUFLAGE_LEVELS[ownedFortLevel(ctx, army)] ?? 0;
}
