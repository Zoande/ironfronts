import { beforeAll, describe, expect, it } from 'vitest';
import { GameRuntime } from '../../apps/game-server/src/runtime';
import { loadWorld } from '../../apps/game-server/src/world-loader';
import { wrappedDistance } from '../../src/game/geometry';
import { nearestNode } from '../../src/game/movement/graph';
import { clearWaterSegment, waterRoute } from '../../src/game/naval/navigation';
import { initialTechnologyLevels } from '../../src/game/technology';
import { stepMovement } from '../../src/game/units/movement';
import { buildWorldData } from '../../src/game/world-data-loader';
import { army } from '../helpers/simulation';

type Point = { x: number; z: number };

function sailBothWays(runtime: GameRuntime, start: Point, destination: Point, maxDistance: number): void {
  const { state, world } = runtime.session;
  const country = world.countries.find(({ name }) => name === 'Greece')!;
  const fleet = army('fleet', country.id, start.x, start.z, 0, 'destroyer', 1);
  fleet.status = 'atSea';
  state.armies = { fleet };

  for (const goal of [destination, start]) {
    expect(runtime.command(country.id, { type: 'moveArmy', armyId: fleet.id, ...goal })).toMatchObject({ ok: true });
    let distance = 0;
    let previous: Point = fleet;
    for (const point of fleet.navalRoute!) {
      expect(clearWaterSegment(world, previous, point)).toBe(true);
      distance += wrappedDistance(previous.x, previous.z, point.x, point.z, world.width);
      previous = point;
    }
    expect(distance).toBeLessThan(maxDistance);
    for (let i = 0; i < 500 && fleet.order; i++) {
      stepMovement(runtime.session, 0.05);
      expect(world.provinceAt(fleet.x, fleet.z)).toBe(-1);
    }
    expect(fleet).toMatchObject({ ...goal, status: 'atSea', order: null });
    expect(fleet.transport).toBeFalsy();
  }
}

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

// Test representative clicks on each side and bound the distance so a route
// around another strait or island cannot make a blocked crossing pass.
const passages = {
  europe: [
    ['Gibraltar', [2468, 2909], [2668, 3031], 300],
    ['Great Belt', [3804, 1392], [3815, 1587], 235],
    ['Little Belt', [3738, 1489], [3777, 1553], 90],
    ['Øresund', [3882, 1431], [3949, 1524], 150],
    ['Dover near the English coast', [3219, 1861], [3227.59, 1751.13], 165],
    ['Kerch from the open Black Sea to the Taman coast', [5044, 2479], [5340.2, 2155.4], 500],
    ['a Bosporus cove', [4895, 2670], [5012.73, 2639.37], 165],
    ['Bonifacio', [3465, 2662], [3722, 2719], 300],
    ['Messina', [3925, 2938], [4054, 3031], 205],
  ],
  world: [
    ['Gibraltar', [5579, 2832], [5697, 2838], 160],
    ['Great Belt', [6682, 1522], [6694, 1614], 128],
    ['Little Belt', [6618, 1556], [6651, 1625], 98],
    ['Øresund', [6735, 1521], [6768, 1611], 132],
    ['Dover near the Dutch coast', [6139, 1845], [6309.18, 1783.11], 235],
    ['Kerch', [7728, 2053], [7738, 2128], 92],
    ['Bonifacio', [6391, 2524], [6517, 2543], 148],
    ['Messina', [6877, 2778], [6893, 2855], 95],
    ['Sunda near the Sumatran coast', [10848, 4391], [10789.01, 4382.45], 100],
    ['Tartary near the mainland coast', [11885, 1472], [11855.16, 1468.54], 60],
    ['Torres', [12360, 4859], [12452, 4854], 235],
    ['Cook', [13221, 5876], [13314, 5939], 135],
  ],
} as const;

describe.each([
  { map: 'europe', aegean: { x: 4693, z: 2890 }, blackSea: { x: 5062, z: 2438 }, istanbul: 305, bursa: 316 },
  { map: 'world', aegean: { x: 7351, z: 2603 }, blackSea: { x: 7616, z: 2318 }, istanbul: 412, bursa: 424 },
] as const)('Straits on the $map map', ({ map, aegean, blackSea, istanbul, bursa }) => {
  let runtime: GameRuntime;
  beforeAll(async () => {
    const { world } = await loadWorld(`public/${map}`);
    runtime = new GameRuntime(world);
  }, 30_000);

  it('sails an ordered fleet both ways between the Aegean and Black Seas', () => {
    sailBothWays(runtime, aegean, blackSea, 690);
  });

  for (const [name, [x, z], [goalX, goalZ], maxDistance] of passages[map]) {
    it(`sails both ways through ${name}`, () => {
      sailBothWays(runtime, { x, z }, { x: goalX, z: goalZ }, maxDistance);
    });
  }

  it('uses the ordinary embark and disembark phases on the crossing from Istanbul to Bursa', () => {
    const { graph, state, world } = runtime.session;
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
