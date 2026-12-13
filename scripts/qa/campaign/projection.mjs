/** Exercise the real filtered-army presenter in a deterministic campaign view.
 * Inputs below have the same disclosure boundary as a remote snapshot. */
import { createArmyPresentation } from '/src/app/army-presentation.ts';
import { isAirframe } from '/unit-art/collection/catalog.ts';

export function sampleCrossing(renderer, scene, anchor, site) {
  const { status = 'embarking', progress = .5, duration = 18000, level = 4,
    types = ['armored-car-l3'], selected = false } = scene.operation;
  const now = 1748782800000 + progress * duration;
  const groups = types.map(typeId => ({ typeId, count: 1, health: 1,
    ...(status === 'embarking' && isAirframe(typeId.replace(/-l[2-8]$/, '')) ? { truck: true } : {}) }));
  const transport = status === 'embarking' ? null : { kind: 'transport', level, shipCount: groups.length, health: 1,
    cargo: groups.map(group => ({ typeId: group.typeId, shipCount: 1, health: group.health })) };
  const underway = status === 'atSea';
  const position = underway ? site.berth : { x: anchor[0], z: anchor[1] };
  const navalPhase = underway ? undefined : { kind: status, durationMs: duration, remainingMs: duration * (1 - progress),
    sampledAtEpochMs: now };
  const army = { id: 'column', ownerCountryId: 1, ownerColor: '#397c99', own: true, contact: 'visible',
    ...position, status, navalPhase, moveOrder: null, moveRoute: [], battleFronts: [],
    composition: { domain: transport ? 'naval' : 'land', unitCount: groups.length, health: 1, transport, groups } };
  const session = { state: { armies: { column: army }, relations: {}, provinceOwners: {}, visionCountryIds: null,
    provinceBuildings: {}, diplomacy: { treaties: [] } }, serverNow: () => now, playerCountryId: 1 };
  const presentation = createArmyPresentation(session, renderer, {
    selectedArmyIds: new Set(selected ? ['column'] : []), selectedProvinceId: null }, {}, () => {});
  presentation.syncArmyMarkers();
}

/** A deterministic sortie. Sample several actual marker syncs before the
 * requested frame so transitions are exercised as they would be over a wire. */
export function sampleFlight(renderer, scene, lot) {
  const { flight, step = 0, selected = false, types = ['light-fighter-l7'] } = scene.operation;
  const groups = types.map(typeId => ({ typeId, count: 1, health: 1 }));
  const air = { homeProvinceId: lot.provinceId, home: { x:lot.rect.x,z:lot.rect.z }, radius: 185 };
  const army = { id: 'flotilla', ownerCountryId: 1, ownerColor: '#4382ac', own: true, contact: 'visible',
    status:'idle', air, moveOrder: null, moveRoute: [], battleFronts: [],
    composition: { domain: 'land', unitCount: groups.length, health: 1, groups } };
  const origin = renderer.elapsed;
  let now;
  const session = { state: { armies: { flotilla: army }, relations: {}, provinceOwners: {}, visionCountryIds: null,
    provinceBuildings: {}, diplomacy: { treaties: [] } }, serverNow: () => now, playerCountryId: 1 };
  const presentation = createArmyPresentation(session, renderer, {
    selectedArmyIds: new Set(selected ? ['flotilla'] : []), selectedProvinceId: null }, {}, () => {});
  const returning = flight === 'arrival', holding = flight === 'patrol';
  const point = x => ({ x:lot.rect.x+x*lot.rect.c, z:lot.rect.z+x*lot.rect.s });
  const start = returning ? -6 : -.4;
  for (let k=0;k<=Math.ceil((step-start)*5-1e-6);k++) {
    const t = Math.min(step, start + k / 5);
    renderer.elapsed = origin - step + t;
    now = 1748782800000 + 1000*t;
    const airborne = holding || (returning ? t<0 : t>=0);
    army.status = airborne && !holding ? 'moving' : 'idle';
    army.composition.airMode = airborne ? 'airborne' : 'grounded';
    army.composition.domain = airborne ? 'air' : 'land';
    Object.assign(army, point(airborne && !holding ? 7*t : 0));
    air.mission = airborne ? returning ? 'return' : 'patrol' : undefined;
    army.moveOrder = airborne && !holding ? point(returning ? 0 : 140) : null;
    const remainingMs = ((returning ? 0 : 20) - t) * 1000;
    army.motion = army.moveOrder ? { targetX:army.moveOrder.x,targetZ:army.moveOrder.z,
      durationMs: remainingMs, sampledAtEpochMs:now } : undefined;
    army.arrival = army.moveOrder ? { remainingMs, sampledAtEpochMs:now } : undefined;
    presentation.syncArmyMarkers();
  }
  renderer.elapsed = origin;
}
