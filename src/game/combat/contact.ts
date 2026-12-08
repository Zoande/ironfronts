import { combatDomain } from '../naval/transport';
import type { SimContext } from '../sim-context';
import { armyCamouflageLevel, type ArmyStack } from '../units/army';
import { wrappedDeltaX, wrappedDistance, wrapX } from '../geometry';
import { areHostile } from '../diplomacy/treaty-effects';
import { mayFightOnContact } from './targeting';
import type { SpatialIndex } from '../spatial-index';
import { LAND_CONTACT_RADIUS, NAVAL_CONTACT_RADIUS } from './constants';

/** Numerical allowance for swept contact on curved roads. */
export const CONTACT_EPSILON = 1e-6;
export function canEnterCloseCombat(army: ArmyStack): boolean {
  return combatDomain(army) === 'land' && !army.retreat?.protected && army.status !== 'embarking'
    && army.status !== 'atSea' && army.status !== 'disembarking';
}
export function armiesInContact(a: ArmyStack, b: ArmyStack, width: number): boolean {
  return wrappedDistance(a.x, a.z, b.x, b.z, width) <= LAND_CONTACT_RADIUS + CONTACT_EPSILON;
}
export function contactPairKey(a: string, b: string): string {
  return JSON.stringify(a < b ? [a,b] : [b,a]);
}

export function canEnterNavalCombat(army: ArmyStack): boolean {
  return combatDomain(army) !== 'air' && !army.retreat?.protected && army.status !== 'embarking'
    && !army.battleFrontIds?.length;
}

/** Stop a flight or sailing leg at contact so combat can resolve swept encounters. */
export function firstCamouflagedContact(
  ctx: Pick<SimContext, 'state' | 'world'>, army: ArmyStack, destination: { x: number; z: number },
  radius: number, candidates: Iterable<ArmyStack>,
): { point: { x: number; z: number }; opponent: ArmyStack } | undefined {
  const width = ctx.world.width;
  const dx = wrappedDeltaX(army.x, destination.x, width), dz = destination.z - army.z;
  const length = Math.hypot(dx, dz);
  if (length <= CONTACT_EPSILON) return;
  const ux = dx / length, uz = dz / length;
  const radiusSq = radius * radius;
  const concealed = armyCamouflageLevel(army) > 0;
  let nearest = length;
  let contact: { point: { x: number; z: number }; opponent: ArmyStack } | undefined;
  for (const other of candidates) {
    if (!areHostile(ctx.state, army.ownerCountryId, other.ownerCountryId)
      || (!concealed && !armyCamouflageLevel(other))) continue;
    const ox = wrappedDeltaX(army.x, other.x, width), oz = other.z - army.z;
    const startDistanceSq = ox * ox + oz * oz;
    // A formation already stopped at the contact boundary can continue on the next step.
    if (Math.abs(startDistanceSq - radiusSq) <= 2 * radius * CONTACT_EPSILON) continue;
    const startsInside = startDistanceSq < radiusSq;
    const projected = ox * ux + oz * uz;
    if (!startsInside && projected <= 0) continue;
    const perpendicularSq = Math.max(0, startDistanceSq - projected * projected);
    if (perpendicularSq > radiusSq) continue;
    const reach = Math.sqrt(radiusSq - perpendicularSq);
    const distance = startsInside ? projected + reach : projected - reach;
    if (distance > nearest) continue;
    const moved = { id: army.id, x: wrapX(army.x + ux * distance, width), z: army.z + uz * distance };
    if (!mayFightOnContact(ctx, army, other, moved)) continue;
    contact = { point: moved, opponent: other };
    nearest = distance;
  }
  return contact;
}

export function navalCamouflagedContact(
  ctx: Pick<SimContext, 'state' | 'world'>, army: ArmyStack, destination: { x: number; z: number },
  positions: SpatialIndex<ArmyStack>,
): ReturnType<typeof firstCamouflagedContact> {
  if (!canEnterNavalCombat(army)) return;
  const distance = wrappedDistance(army.x, army.z, destination.x, destination.z, ctx.world.width);
  return firstCamouflagedContact(ctx, army, destination, NAVAL_CONTACT_RADIUS,
    positions.query(army.x, army.z, distance + NAVAL_CONTACT_RADIUS).filter(canEnterNavalCombat));
}
