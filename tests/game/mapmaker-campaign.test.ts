import { describe, expect, it } from 'vitest';
import { loadWorld } from '../../apps/game-server/src/world-loader';
import { GameRuntime } from '../../apps/game-server/src/runtime';
import { buildOptions } from '../../src/game/construction';
import { computeUpkeep, UPKEEP_RESOURCES } from '../../src/game/economy/shortages';
import { nearestNode } from '../../src/game/movement/graph';
import { isSeaEdge } from '../../src/game/movement/naval';

const directory = process.env.MAPMAKER_TEST_PACKAGE;
const generated = directory ? describe : describe.skip;

generated('compiled Eld Strait campaign', () => {
  it('initializes all countries and keeps authored anchors, resource output and package identity', async () => {
    const { world, artifactHashes } = await loadWorld(directory!);
    const runtime = new GameRuntime(world);
    const { state, graph } = runtime.session;
    const upkeep = computeUpkeep(state);
    expect(world.wrapX).toBe(false);
    expect(world.provinces).toHaveLength(48);
    expect(world.provinceAt(950, 510)).toBe(-1);
    expect(world.provinceAt(-10, 510)).toBe(-1);
    expect(Object.keys(artifactHashes)).toEqual(expect.arrayContaining([
      'province-adjacency.u32', 'authored-routes.json', 'resource-potential.json',
    ]));
    expect(runtime.lobby().countries.filter(country => country.startingCities === 5)).toHaveLength(3);
    expect(runtime.session.diagnostics.eligibleCountryIds).toHaveLength(3);
    expect(graph.edges.length).toBeGreaterThanOrEqual(world.roadNetwork!.edges.length);
    for (const province of world.provinces) {
      expect(world.provinceAt(...province.center)).toBe(province.id);
      expect(nearestNode(graph, ...province.center, 0.5)).toBeGreaterThanOrEqual(0);
      expect(state.provinceEconomies![province.id].resource).toBeDefined();
      const owner = world.provinceOwner(province.id);
      const industry = buildOptions(runtime.session, province.id, owner).find(option => option.id === 'industry');
      expect(industry?.affordable).toBe(province.urban);
    }
    for (const country of runtime.lobby().countries) {
      for (const resource of UPKEEP_RESOURCES) {
        expect(state.countries[country.id].income[resource]).toBeGreaterThanOrEqual(upkeep.get(country.id)![resource]);
      }
    }
    for (const army of Object.values(state.armies)) {
      expect(world.provinceOwner(world.provinceAt(army.x, army.z))).toBe(army.ownerCountryId);
    }
  });

  it('embarks a Serrin army and lands it on a separate owned island using real command and tick APIs', async () => {
    const { world } = await loadWorld(directory!);
    const runtime = new GameRuntime(world);
    const { graph, state } = runtime.session;
    const country = world.countries.find(record => record.name === 'Serrin')!;
    const capital = world.provinces.find(record => record.id === country.capitalProvinceId)!;
    const capitalNode = nearestNode(graph, ...capital.center, 0.5);
    const target = world.provinces.find(province => world.provinceOwner(province.id) === country.id &&
      graph.component[nearestNode(graph, ...province.center, 0.5)] !== graph.component[capitalNode])!;
    expect(target).toBeDefined();
    expect(runtime.join('mapmaker-integration', country.id).ok).toBe(true);
    const army = Object.values(state.armies).filter(candidate => candidate.ownerCountryId === country.id)
      .sort((a, b) => Math.hypot(a.x - capital.center[0], a.z - capital.center[1])
        - Math.hypot(b.x - capital.center[0], b.z - capital.center[1]))[0];
    const command = runtime.command(country.id, { type: 'moveArmy', armyId: army.id, x: target.center[0], z: target.center[1] });
    expect(command.ok).toBe(true);
    expect(army.order?.path.some((node, i, path) => isSeaEdge(graph, i ? path[i - 1] : army.graphNodeId, node))).toBe(true);
    const observed = new Set<string>();
    for (let step = 0; step < 480 && army.order; step++) {
      runtime.tick(0.25);
      observed.add(army.status);
    }
    expect(observed.has('atSea')).toBe(true);
    expect(observed.has('disembarking')).toBe(true);
    expect(army.status).toBe('idle');
    expect(army.transport).toBeNull();
    expect(world.provinceAt(army.x, army.z)).toBe(target.id);
  });
});
