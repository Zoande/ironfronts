/** Province-center capture and capture-side cleanup. */

import { activeTreaty, areHostile } from '../diplomacy/treaty-effects';
import { relationOf } from '../game-state';
import { transferProvinceOwnership } from '../province-ownership';
import { awardCommanderXp } from '../commander-xp';
import type { SimContext } from '../sim-context';
import { wrappedDeltaX, wrappedDistance } from '../geometry';
import { LAND_CONTACT_RADIUS, PROVINCE_CAPTURE_RADIUS } from './constants';
import { canEnterCloseCombat } from './contact';
import { armyCamouflageLevel, type ArmyStack } from '../units/army';
import { orderedProvinceAttack } from './targeting';
import { canAiEnterProvince } from '../ai/invasion-policy';
import { edgePolyline } from '../movement/graph';
import { SpatialIndex } from '../spatial-index';
import type { WorldData } from '../world-data';

export interface CaptureEvent {
  readonly provinceId: number;
  readonly fromCountryId: number;
  readonly toCountryId: number;
  readonly liberatedByCountryId?: number;
}

interface CaptureCenter { id: number; x: number; z: number }
const centersByWorld = new WeakMap<WorldData, SpatialIndex<CaptureCenter>>();

function captureCenters(world: WorldData): SpatialIndex<CaptureCenter> {
  let centers = centersByWorld.get(world);
  if (!centers) {
    centers = new SpatialIndex(world.provinces.map(({ id, center: [x, z] }) => ({ id, x, z })), world.width);
    centersByWorld.set(world, centers);
  }
  return centers;
}

function canCapture(army: ArmyStack): boolean {
  return !army.air && canEnterCloseCombat(army) && army.status !== 'engaged' && army.status !== 'retreating';
}

function captureCenter(session: SimContext, army: ArmyStack, center: CaptureCenter): CaptureEvent | null {
  const { id: provinceId } = center;
  if (armyCamouflageLevel(army) > 0 && orderedProvinceAttack(army) !== provinceId) return null;
  const owner = session.state.provinceOwners[provinceId] ?? 0;
  if (owner === army.ownerCountryId || (owner > 0 && !areHostile(session.state, army.ownerCountryId, owner))) return null;
  if (!canAiEnterProvince(session, army.ownerCountryId, provinceId)) return null;

  // A city changes hands only when nobody is physically defending it. Strike
  // devastation weakens a garrison in stepCombat, but never bypasses it.
  const defended = Object.values(session.state.armies).some((other) => (
    other.id !== army.id && other.ownerCountryId === owner && canEnterCloseCombat(other)
    && wrappedDistance(other.x, other.z, center.x, center.z, session.world.width) <= LAND_CONTACT_RADIUS + PROVINCE_CAPTURE_RADIUS
  ));
  if (defended) return null;
  const { state, world } = session;
  const attacker = army.ownerCountryId;
  const core = owner > 0 ? world.provinceOwner(provinceId) : 0;
  const liberated = core > 0 && core !== owner && core !== attacker && state.countries[core]
    && (relationOf(state, attacker, core) === 'allied' || activeTreaty(state, attacker, core, 'defensivePact'));
  const recipient = liberated ? core : attacker;
  transferProvinceOwnership(state, provinceId, recipient);
  if (owner > 0) awardCommanderXp(state, attacker, 'capture');
  return { provinceId, fromCountryId: owner, toCountryId: recipient,
    ...(liberated ? { liberatedByCountryId: attacker } : {}) };
}

export function captureProvinceAtArmyPosition(session: SimContext, army: ArmyStack): CaptureEvent | null {
  if (!canCapture(army)) return null;
  for (const center of captureCenters(session.world).query(army.x, army.z, PROVINCE_CAPTURE_RADIUS)) {
    const event = captureCenter(session, army, center);
    if (event) return event;
  }
  return null;
}

/** Use the traveled centerline so a fast tick can still capture a center it crosses. */
export function captureAlongRoad(
  session: SimContext, army: ArmyStack, edgeId: number, from: number, start: number, distance: number,
  events: CaptureEvent[],
): void {
  if (!canCapture(army)) return;
  const width = session.world.width;
  const nearby = captureCenters(session.world).query(army.x, army.z, distance + PROVINCE_CAPTURE_RADIUS)
    .filter(({ id }) => session.state.provinceOwners[id] !== army.ownerCountryId);
  if (!nearby.length) return;
  const path = edgePolyline(session.graph, edgeId, from, start, start + distance);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const dx = wrappedDeltaX(a.x, b.x, width), dz = b.z - a.z;
    const lengthSq = dx * dx + dz * dz;
    if (!lengthSq) continue;
    for (const center of nearby) {
      const x = wrappedDeltaX(a.x, center.x, width), z = center.z - a.z;
      const t = Math.max(0, Math.min(1, (x * dx + z * dz) / lengthSq));
      if ((x - t * dx) ** 2 + (z - t * dz) ** 2 > PROVINCE_CAPTURE_RADIUS ** 2) continue;
      const event = captureCenter(session, army, center);
      if (event) events.push(event);
    }
  }
}

export function stepCapture(session: SimContext): CaptureEvent[] {
  const events: CaptureEvent[] = [];
  for (const army of Object.values(session.state.armies)) {
    const event = captureProvinceAtArmyPosition(session, army);
    if (event) events.push(event);
  }
  return events;
}
