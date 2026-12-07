/**
 * Data-driven unit-type definitions.
 *
 * The first roster is deliberately small (6 types) but real. Every number here
 * is tuning data, not a hard rule — values are chosen against the world scale
 * (13562 x 7000 world units; provinces are ~150-400 units apart) and will be
 * balanced further in later phases.
 *
 * No behaviour lives here: movement, combat and production all read
 * these fields. Research sets the unit level and facility level sets training speed.
 */

import type { FacilityId } from '../building-ids';
import type { UnitTechnologyBranch } from '../technology-branches';

export type UnitCategory = 'infantry' | 'recon' | 'armor' | 'artillery' | 'naval' | 'air';

/** Coarse armour bucket used by the combat table. */
export type ArmorClass = 'soft' | 'light' | 'heavy' | 'ship' | 'submarine' | 'aircraft';

/** HP damage dealt per game-hour to each armour pool by one full-health unit. */
export interface DamageProfile {
  readonly soft: number;
  readonly light: number;
  readonly heavy: number;
  readonly ship?: number;
  readonly submarine?: number;
  readonly aircraft?: number;
}

export type { BuildingId, MilitaryBuildingId } from '../building-ids';

export interface ResourceCost {
  readonly funds?: number;
  readonly manpower?: number;
  readonly metal?: number;
  readonly oil?: number;
  readonly food?: number;
  readonly stone?: number;
}

export interface UnitUpkeep {
  readonly fundsPerHour?: number;
  readonly foodPerHour?: number;
  readonly metalPerHour?: number;
  readonly oilPerHour?: number;
}

export interface UnitType {
  readonly id: string;
  /** Visual/gameplay family shared by all levels of this unit. */
  readonly baseId: string;
  readonly level: number;
  readonly technology: UnitTechnologyBranch;
  readonly domain?: 'land' | 'naval' | 'air';
  readonly operationalRadius?: number;
  readonly camouflageLevel?: number;
  readonly revealLevel?: number;
  readonly name: string;
  readonly category: UnitCategory;
  readonly armorClass: ArmorClass;
  /** Icon atlas key resolved in the UI layer. */
  readonly icon: string;
  readonly maxHp: number;
  /** World units per game-hour on open plains with no road bonus. */
  readonly speed: number;
  /** Offensive firepower used while advancing or bombarding. */
  readonly attack: DamageProfile;
  /** Return-fire profile used while holding ground. It is not mitigation. */
  readonly defense: DamageProfile;
  /** Outer vision radius (contact) in world units. */
  readonly visionOuter: number;
  /** Inner vision radius (composition reveal) in world units. */
  readonly visionInner: number;
  /** Engagement radius for ranged support units; melee units use 0 (artillery). */
  readonly engagementRange: number;
  /** Per incoming aerial attack. Dedicated ranged fire uses airRange and airDamage. */
  readonly airDefense?: number;
  readonly airRange?: number;
  readonly airDamage?: number;
  readonly buildCost: ResourceCost;
  readonly buildWork: number;
  readonly upkeep: UnitUpkeep;
  /** Compatibility aliases for presentation code during the v4 transition. */
  readonly cost: ResourceCost;
  readonly buildTimeHours: number;
  readonly requiredBuilding: FacilityId;
  /** Relative signature weight for "strongest unit on the stack" selection. */
  readonly stackPriority: number;
}
