import { beforeAll, describe, expect, it } from 'vitest';
import { GameRuntime } from '../../apps/game-server/src/runtime';
import { loadWorld } from '../../apps/game-server/src/world-loader';
import { nearestNode } from '../../src/game/movement/graph';
import { clearWaterSegment, waterRoute } from '../../src/game/naval/navigation';
import { initialTechnologyLevels } from '../../src/game/technology';
import { stepMovement } from '../../src/game/units/movement';
import { buildWorldData } from '../../src/game/world-data-loader';
import type { WorldData } from '../../src/game/world-data';
import { army } from '../helpers/simulation';

it('rejects a sea link across a one-tile land barrier', () => {
  const field = { width: 32, height: 8 };
  const provinceIdRaster = new Uint16Array(field.width * field.height);
  for (let z = 0; z < field.height; z++) {
    provinceIdRaster[z * field.width + 3] = 1;
    provinceIdRaster[z * field.width + 20] = 1;
  }
  const world = buildWorldData({
    worldWidth: field.width, worldHeight: field.height, provinceDetails: [], countries: [],
    provinceOwners: new Uint32Array(2), provinceIdRaster, provinceIdField: field,
    surface: new Uint8Array(0), surfaceField: field,
    connections: Float32Array.of(0.5, 2.5, 8.5, 2.5, 0, 0, 0, 0),
  });
  const start = { x: 0.5, z: 2.5 }, goal = { x: 8.5, z: 2.5 };
  expect(clearWaterSegment(world, start, goal)).toBe(false);
  expect(waterRoute(world, start, goal)).toBeNull();
});

describe.each([
  { map: 'europe', aegean: { x: 4693, z: 2890 }, blackSea: { x: 5062, z: 2438 }, istanbul: 305, bursa: 316 },
  { map: 'world', aegean: { x: 7351, z: 2603 }, blackSea: { x: 7616, z: 2318 }, istanbul: 412, bursa: 424 },
])('Turkish straits on the $map map', ({ map, aegean, blackSea, istanbul, bursa }) => {
  let world: WorldData;
  beforeAll(async () => { ({ world } = await loadWorld(`public/${map}`)); }, 30_000);

  it('sails an ordered fleet both ways between the Aegean and Black Seas', () => {
    const runtime = new GameRuntime(world);
    const { state } = runtime.session;
    const country = world.countries.find(({ name }) => name === 'Greece')!;
    const fleet = army('fleet', country.id, aegean.x, aegean.z, 0, 'destroyer', 1);
    fleet.status = 'atSea';
    state.armies = { fleet };

    for (const goal of [blackSea, aegean]) {
      expect(runtime.command(country.id, { type: 'moveArmy', armyId: fleet.id, ...goal })).toMatchObject({ ok: true });
      const points = [fleet, ...fleet.navalRoute!];
      expect(points.length).toBeGreaterThan(2);
      for (let i = 1; i < points.length; i++) expect(clearWaterSegment(world, points[i - 1], points[i])).toBe(true);
      for (let i = 0; i < 500 && fleet.order; i++) {
        stepMovement(runtime.session, 0.05);
        expect(world.provinceAt(fleet.x, fleet.z)).toBe(-1);
      }
      expect(fleet).toMatchObject({ ...goal, status: 'atSea', order: null });
      expect(fleet.transport).toBeFalsy();
    }
  });

  it('uses the ordinary embark and disembark phases on the crossing from Istanbul to Bursa', () => {
    const runtime = new GameRuntime(world);
    const { graph, state } = runtime.session;
    const start = world.provinces.find(({ id }) => id === istanbul)!;
    const goal = world.provinces.find(({ id }) => id === bursa)!;
    const owner = state.countries[world.provinceOwner(istanbul)];
    const node = nearestNode(graph, ...start.center);
    const infantry = army('infantry', owner.id, graph.nodeX[node], graph.nodeZ[node], node, 'infantry', 1);
    state.armies = { infantry };
    owner.controller = 'player';
    owner.technologies = initialTechnologyLevels();
    const move = () => runtime.command(owner.id, { type: 'moveArmy', armyId: infantry.id,
      x: goal.center[0], z: goal.center[1] });

    expect(move().ok).toBe(false);
    owner.technologies = initialTechnologyLevels('unlocked');
    expect(move().ok).toBe(true);
    const phases = [infantry.status];
    for (let i = 0; i < 100 && infantry.order; i++) {
      stepMovement(runtime.session, 0.1);
      if (phases.at(-1) !== infantry.status) phases.push(infantry.status);
      if (['embarking', 'atSea', 'disembarking'].includes(infantry.status)) expect(infantry.transport).toBeTruthy();
    }
    expect(phases).toEqual(['moving', 'embarking', 'atSea', 'disembarking', 'moving', 'idle']);
    expect(infantry).toMatchObject({ x: goal.center[0], z: goal.center[1], order: null, transport: null });
  });
});
