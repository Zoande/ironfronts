import type { ProjectedArmy } from '@ironfronts/protocol';
import { wrappedDeltaX, wrappedDistance } from '../game/geometry';
import type { WorldRenderer } from '../renderer';
import { buildArmyFormation, isAircraftKind } from '../rendering/army-map-presentation';
import type { ArmyMotionSample } from '../rendering/army-motion';
import { FlightMotion, type FlightPlan } from '../rendering/flight-motion';
import { operatingTier, type FacilityLot } from '../rendering/scenery/districts';

interface Squadron {
  row: ReturnType<typeof buildArmyFormation>;
  lot?: FacilityLot;
  firstStand: number;
  apron: { stands: number };
}

/** Resolve only disclosed sites. Another player's home base, destination,
 * patrol center and orders may all be absent from the projection. */
export function arrangeFlights(armies: readonly ProjectedArmy[], renderer: WorldRenderer) {
  const flights = new Map<string, Squadron>();
  const aprons = new Map<FacilityLot, Squadron['apron']>();
  const visible = armies.filter(a => a.contact === 'visible' &&
    (a.composition?.airMode === 'grounded' || a.composition?.airMode === 'airborne'));
  for (const army of visible.sort((a,b) => a.id.localeCompare(b.id))) {
    const row = buildArmyFormation(army.composition!.groups);
    if (!row.length || row.some(g => !isAircraftKind(g.kind))) continue;
    const mission = army.air?.mission;
    const ground = army.composition!.airMode === 'grounded';
    const inbound = mission === 'return' || mission === 'divert' || mission === 'transfer';
    const goal = ground ? army : inbound ? army.moveOrder : undefined;
    const home = ground || mission === 'return' ? army.air?.homeProvinceId : undefined;
    const province = home ?? (goal ? renderer.provinceIdAtWorld(goal.x,goal.z) : undefined);
    const airfield = province === undefined ? undefined : renderer.facilityLot?.(province, 'airbase');
    const factory = province === undefined || operatingTier(airfield) ? undefined
      : renderer.facilityLot?.(province, 'aircraftFactory');
    const lot = operatingTier(airfield) ? airfield : operatingTier(factory) ? factory : undefined;
    const apron = (lot && aprons.get(lot)) ?? { stands: 0 };
    if (lot) aprons.set(lot, apron);
    flights.set(army.id, { row, lot, firstStand: apron.stands, apron });
    apron.stands += row.length;
  }
  return flights;
}

export function projectFlight(motion: FlightMotion, army: ProjectedArmy, squadron: Squadron,
  renderer: WorldRenderer, center: ArmyMotionSample, clockMs: number, phase: number,
  width: number, previousHeading?: number) {
  const leg = army.motion;
  const destination = army.moveOrder ?? (leg && { x: leg.targetX, z: leg.targetZ });
  const eta = army.arrival;
  const heading = destination && wrappedDistance(center.x, center.z, destination.x, destination.z, width) > .001
    ? Math.atan2(wrappedDeltaX(center.x, destination.x, width), center.z - destination.z)
    : previousHeading ?? 0;
  const plan: FlightPlan = {
    squadron: army.id, now: renderer.unitAnimationTime, clock: clockMs / 1000, width, phase, center,
    airborne: army.composition?.airMode === 'airborne', holding: army.status === 'idle',
    bearing: heading, mission: army.air?.mission, lot: squadron.lot,
    eta: eta ? Math.max(0, (eta.remainingMs + eta.sampledAtEpochMs - clockMs) / 1000) : undefined,
    speed: leg && leg.durationMs > 0
      ? 1000 * wrappedDistance(army.x, army.z, leg.targetX, leg.targetZ, width) / leg.durationMs : undefined,
    terrain: (x,z) => renderer.sampleHeight?.(x,z) ?? .5,
    obstruction: renderer.flightFloor && ((x,z,r,lot) => renderer.flightFloor(x,z,r,lot)),
    firstStand: squadron.firstStand, stands: squadron.apron.stands,
  };
  const repeats = new Map<string, number>();
  const legs = squadron.row.map(({ design, kind }, index) => {
    const n = repeats.get(design.family) ?? 0;
    repeats.set(design.family, n+1);
    return motion.follow(JSON.stringify([army.id, design.family, n]), index, kind, plan);
  });
  const { start, end, duration } = legs[0];
  const marker: ArmyMotionSample = { x: start.x, z: start.z, targetX: end.x, targetZ: end.z, remainingMs: duration * 1000 };
  return { legs, marker };
}
