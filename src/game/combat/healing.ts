import { GAME_PACE } from '../session/pacing';
import type { SimContext } from '../sim-context';
import { groupMaxHp, isNativeNavy, type ArmyStack } from '../units/army';
import { isAirborne } from '../air/state';
import { operationalAirbase } from '../air/bases';

type HealingContext = Pick<SimContext, 'state' | 'world'>;

function canHeal({ state, world }: HealingContext, army: ArmyStack): boolean {
  if ((army.status !== 'idle' && army.status !== 'moving') || army.transport
    || army.battleFrontIds?.length || isAirborne(army) || isNativeNavy(army)) return false;
  const provinceId = world.provinceAt(army.x, army.z);
  if (army.air?.mode === 'grounded' && !operationalAirbase({ state, world }, army.ownerCountryId, army.air.homeProvinceId)) return false;
  return provinceId >= 0 && state.provinceOwners[provinceId] === army.ownerCountryId;
}

export function troopsEligibleToHeal(ctx: HealingContext): Set<string> {
  const eligible = new Set<string>();
  for (const army of Object.values(ctx.state.armies)) {
    if (army.units.some(group => group.hp > 0 && group.hp < groupMaxHp(group)) && canHeal(ctx, army)) eligible.add(army.id);
  }
  return eligible;
}

export function stepTroopHealing(
  ctx: HealingContext, combatHours: number, healingCandidates: ReadonlySet<string>, combatants: ReadonlySet<string>,
): void {
  const fraction = combatHours * GAME_PACE.combat.troopHealingPerHour;
  for (const id of healingCandidates) {
    const army = ctx.state.armies[id];
    if (!army || combatants.has(id) || !canHeal(ctx, army)) continue;
    for (const group of army.units) {
      const max = groupMaxHp(group);
      if (group.hp > 0 && group.hp < max) group.hp = Math.min(max, group.hp + max * fraction);
    }
  }
}
