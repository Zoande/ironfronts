/** AI opponents receive the same contact/composition boundary as a player. */
import type { GameState } from '../game-state';
import type { WorldData } from '../world-data';
import type { ArmyStatus, ArmyStance, UnitGroup } from '../units/army';
import type { AircraftMode } from '../air/state';
import { computeArmyIntelligence, type ArmyVisibilityContext } from '../visibility';
import { combatDomain, type CombatDomain } from '../naval/transport';

export interface ObservedArmy {
  readonly id: string;
  readonly ownerCountryId: number;
  readonly x: number;
  readonly z: number;
  readonly contact: 'contact' | 'visible';
  /** Unknown contacts deliberately have no domain, count, HP, orders or readiness. */
  readonly domain?: CombatDomain;
  readonly units?: readonly Pick<UnitGroup, 'typeId' | 'count' | 'hp'>[];
  readonly status?: ArmyStatus;
  readonly stance?: ArmyStance;
  readonly inSupply?: boolean;
  readonly airMode?: AircraftMode;
}

export function observeArmies(
  state: GameState, world: WorldData, viewer: number, context?: ArmyVisibilityContext,
): ObservedArmy[] {
  const { contacts, partialGroups } = computeArmyIntelligence(state, world, viewer, undefined, context);
  return Object.values(state.armies).flatMap(army => {
    const contact = contacts.get(army.id) ?? 'hidden';
    if (contact === 'hidden') return [];
    const observation: ObservedArmy = { id: army.id, ownerCountryId: army.ownerCountryId, x: army.x, z: army.z, contact,
      ...(contact === 'visible' ? { domain: combatDomain(army),
        units: (partialGroups.get(army.id) ?? army.units).map(({ typeId, count, hp }) => ({ typeId, count, hp })),
        status: army.status, stance: army.stance, inSupply: army.inSupply, airMode: army.air?.mode } : {}) };
    return [observation];
  });
}
