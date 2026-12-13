import { expect, it, vi } from 'vitest';
import { designNumber } from '../../unit-art/collection/catalog';
import { createArmyPresentation } from '../../src/app/army-presentation';
import { POSE_SIZE, SUPPORT } from '../../src/shaders/actor-support';
import type { TransferSite } from '../../src/rendering/shore-transfer';

const site: TransferSite = { stage: { x: 65, z: 62 }, berth: { x: 65, z: 44 },
  height: 1.52, length: 18, heading: 0, quay: true, apron: 9 };
function project(types: string[], durationMs = 18000) {
  let now = 0;
  const armies: Record<string, unknown> = {};
  const session = { state: { armies, relations: {}, provinceOwners: {}, provinceBuildings: {} },
    playerCountryId: 1, serverNow: () => now };
  const setArmyMarkers = vi.fn(), setFieldworks = vi.fn();
  const renderer = { unitAnimationTime: 0, manifest: { world: { width: 180, wrapX: true } }, camera: { distance: 45 },
    setArmyMarkers, setFieldworks, setSelectedArmyCenter: vi.fn(), setCampaignVision: vi.fn(), setOrderRoutes: vi.fn(),
    setArtilleryTargets: vi.fn(), isWorldPointVisible: () => true, sampleHeight: () => 1, vehicleGrade: () => [0,0],
    expandRoadRoute: () => [], provinceIdAtWorld: () => 1, clearGroundPose: () => true, transferSite: () => site,
    placeNavalModel: (_: number, leg: unknown) => leg };
  const presentation = createArmyPresentation(session as never, renderer as never,
    { selectedArmyIds: new Set(), selectedProvinceId: null } as never, {} as never, vi.fn());
  return (status: string, progress: number, visible = true) => {
    now = { embarking: 0, atSea: 1, disembarking: 2, idle: 3 }[status]! * durationMs + progress * durationMs;
    renderer.unitAnimationTime = now / 1000;
    const groups = types.map(typeId => ({ typeId, count: 1, health: 1 }));
    const water = status === 'atSea' || status === 'disembarking';
    const transport = water && { level: 4, shipCount: groups.length, health: 1, cargo: groups };
    armies.ferry = { id: 'ferry', own: true, ownerCountryId: 1, ownerColor: '#789abc', status,
      ...(status === 'atSea' ? site.berth : site.stage), contact: visible ? 'visible' : 'contact',
      navalPhase: !status.endsWith('ing') ? undefined : { kind: status, durationMs, sampledAtEpochMs: now,
        remainingMs: durationMs * (1 - progress) },
      composition: visible ? { domain: water ? 'naval' : 'land', groups, unitCount: groups.length, health: 1,
        transport: transport || null } : undefined };
    presentation.syncArmyMarkers();
    const [markers,, picks, models, count, details, designs, poses] = setArmyMarkers.mock.lastCall!;
    const [,, piers, n] = setFieldworks.mock.lastCall!;
    const actors = Array.from({ length: count }, (_, i) => ({
      id: designNumber(designs[i])!.id, pose: Array.from<number>(poses.slice(i * POSE_SIZE, (i+1) * POSE_SIZE)),
      leg: Array.from<number>(models.slice(i * 16, i * 16 + 16)), alpha: details[i * 2 + 1],
    }));
    return { actors, picks, strength: markers[4], pier: Array.from<number>(piers.slice(0, n * 16)) };
  };
}

it('carries the same lead design from quay to sea to landing, without extra strategic strength', () => {
  const snapshot = project(['infantry', 'medium-tank-l5', 'militia']);
  const loaded = snapshot('embarking', 1);
  expect(loaded.actors.map(a=>a.id)).toEqual(['medium-tank-l5', 'transport-unknown']);
  const sailing = snapshot('atSea', .4);
  expect(sailing.strength).toBe(3);
  expect(sailing.pier).toHaveLength(0);
  expect(sailing.actors.map(a=>a.id)).toEqual(['transport-l4', 'medium-tank-l5']);
  const [ship, crew] = sailing.actors;
  expect(crew.pose[0]).toBe(SUPPORT.cargo);
  for(const field of [0,1,7,11,12,13,14]) expect(crew.leg[field]).toEqual(ship.leg[field]);
  const arrival = snapshot('disembarking', 0);
  expect(arrival.actors[0].id).toBe('medium-tank-l5');
  expect(arrival.actors[0].alpha).toBe(1);
  expect(arrival.actors[0].pose[0]).toBe(SUPPORT.ramp);
  expect(arrival.actors[0].pose[4]).toBeCloseTo(.35+crew.pose[2]);
  expect(snapshot('disembarking', .5).pier).toHaveLength(16);
  const landed = snapshot('idle', 0);
  expect(landed.actors).toHaveLength(3);
  for(const a of landed.actors) expect(a.pose[0]).toBe(a.id==='medium-tank-l5'?SUPPORT.chassis:SUPPORT.ground);
  expect(landed.pier).toHaveLength(0);
});

it('packs a disclosed airframe and immediately removes the ferry and ramp on loss of contact', () => {
  const snapshot=project(['heavy-bomber-l7']);
  expect(snapshot('atSea', .4).actors[1].id).toBe('packed-heavy-bomber-l7');
  const shore=snapshot('disembarking', .32);
  expect(shore.actors[0].id).toBe('packed-heavy-bomber-l7');
  expect(shore.picks.every((p:{id:string})=>p.id==='ferry')).toBe(true);
  const fog=snapshot('disembarking', .33, false);
  expect(fog.actors).toHaveLength(0);
  expect(fog.strength).toBe(0);
  expect(fog.pier).toHaveLength(0);
});

it('reconstructs the lift, hull and ramp from a landing snapshot after reconnection', () => {
  const types = ['infantry-l4', 'armored-car-l3'];
  const snapshot = project(types);
  snapshot('disembarking', .46);
  const during = snapshot('disembarking', .48);
  const rejoin = project(types)('disembarking', .48);
  expect(rejoin.actors.map(a=>a.pose)).toEqual(during.actors.map(a=>a.pose));
  expect(rejoin.pier).toEqual(during.pier);
  expect(rejoin.actors.every(a=>a.alpha===1)).toBe(true);
});
