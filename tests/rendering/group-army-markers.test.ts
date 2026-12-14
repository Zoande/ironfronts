import { describe, expect, it, vi } from 'vitest';
import type { ProjectedArmy } from '@ironfronts/protocol';
import { createArmyPresentation } from '../../src/app/army-presentation';
import type { Selection } from '../../src/app/selection';
import type { AudioManager } from '../../src/audio/audio-manager';
import type { RemoteGameSession } from '../../src/client/remote-session';
import type { WorldRenderer } from '../../src/renderer';
import { singleTreatyTerms, type Treaty } from '../../src/game/treaty-rules';

function stack(id: string, x: number, attack: boolean): ProjectedArmy {
  const composition = {
    unitCount: 1, health: 1, hp: 100, maxHp: 100, stance: 'attack-defend' as const, speed: 90, inSupply: true,
    domain: 'land' as const, groups: [{ typeId: 'artillery', count: 1, health: 1 }],
  };
  return {
    id, x, z: 100, own: true, ownerCountryId: 1, ownerColor: '#aa4400', ownerName: 'Alpha',
    name: id, contact: 'visible', status: 'moving', legalRetreatExits: [], composition,
    moveIntent: attack ? 'attack' : 'move', moveOrder: { x, z: 230 }, moveRoute: [{ x, z: 100 }, { x, z: 230 }],
    queuedOrders: [{ kind: 'move', x, z: 330 }],
    artillery: { range: 140, targetArmyId: null, manualTarget: false },
  };
}

describe('multi-army map presentation', () => {
  it('keeps clustered selections distinct, highlights markers and models, and draws both sets of routes and ranges', () => {
    const armies = { a: stack('a', 100, false), b: stack('b', 150, true), c: stack('c', 170, false) };
    const selector = { selectedArmyIds: new Set(['a', 'b']), selectedProvinceId: null, targetingMode: null } as unknown as Selection;
    const session = { state: { armies, relations: {}, provinceBuildings: {} }, serverNow: () => 0 } as unknown as RemoteGameSession;
    const setArmyMarkers = vi.fn<(markers: Float32Array, count: number, picks: { id: string }[], models: Float32Array, modelCount: number) => void>();
    const setOrderRoutes = vi.fn<(records: Float32Array, count: number) => void>();
    const setSelectedArmyCenter = vi.fn();
    const renderer = { unitAnimationTime:0, clearGroundPose:()=>true,vehicleGrade:()=>[0,0],provinceIdAtWorld:()=>1, setFieldworks:vi.fn(), manifest: { world: { width: 2000, wrapX: false } }, camera: { distance: 4000 },
      setArmyMarkers, setOrderRoutes, setSelectedArmyCenter, setCampaignVision: vi.fn(), setArtilleryTargets: vi.fn(),
    } as unknown as WorldRenderer;
    const presentation = createArmyPresentation(session, renderer, selector, {} as AudioManager, vi.fn());
    presentation.syncArmyMarkers();
    const [markers, count, picks, models, modelCount] = setArmyMarkers.mock.calls[0];
    expect(picks.slice(0, 2).map(pick => pick.id)).toEqual(['a', 'b']);
    const records = Array.from({ length: count }, (_, i) => [...markers.subarray(i * 28, i * 28 + 28)]);
    expect(records.filter(record => record[3] === 1 && (record[6] & 1)).map(record => record[0])).toEqual([100, 150]);
    const ranges = records.filter(record => record[3] === 3);
    expect(ranges.map(record => [record[0], record[5]])).toEqual([[100, 0], [100, 1], [150, 0], [150, 1]]);
    expect(Array.from({ length: modelCount }, (_, i) => models[i * 16 + 6] & 1)).toEqual([1, 1, 0]);
    const [routes, routeCount] = setOrderRoutes.mock.calls[0];
    const segments = Array.from({ length: routeCount }, (_, i) => [...routes.subarray(i * 8, i * 8 + 8)]);
    expect(segments.filter(record => record[7] === 0).slice(0, 2).map(r => [r[0], r[4]])).toEqual([[100, 0], [150, 1]]);
    expect(segments.filter(record => record[7] === 3 && record[1] === 230).map(record => record[0])).toEqual([100, 150]);
    expect(setSelectedArmyCenter).toHaveBeenCalledWith(undefined);
  });

  it('reports the whole visible cluster across the world seam without joining bounded edges', () => {
    const a=stack('a',20,false);
    const b=stack('b',1980,false);
    const armies = {a,b:{...b,composition:{...b.composition!,unitCount:3,health:.5}}};
    const selector = {selectedArmyIds:new Set(),selectedProvinceId:null,targetingMode:null} as unknown as Selection;
    const session = {state:{armies,relations:{},provinceBuildings:{}},serverNow:()=>0} as unknown as RemoteGameSession;
    function project(wrapX: boolean) {
      const setArmyMarkers = vi.fn<(markers:Float32Array,count:number)=>void>();
      const renderer = { unitAnimationTime:0,clearGroundPose:()=>true,vehicleGrade:()=>[0,0],provinceIdAtWorld:()=>1,
        setFieldworks:vi.fn(),manifest:{world:{width:2000,wrapX}},camera:{distance:4000},
        setArmyMarkers,setOrderRoutes:vi.fn(),setSelectedArmyCenter:vi.fn(),setCampaignVision:vi.fn(),setArtilleryTargets:vi.fn(),
      } as unknown as WorldRenderer;
      createArmyPresentation(session,renderer,selector,{} as AudioManager,vi.fn()).syncArmyMarkers();
      return setArmyMarkers.mock.calls[0];
    }
    const [badge, count] = project(true);
    expect(count).toBe(1);
    expect(badge[6]&4).toBe(4);
    expect(badge[4]).toBe(4);
    expect(badge[5]).toBeCloseTo(.625);
    expect(project(false)[1]).toBe(2);
  });

  it('uploads diplomatic tints for visible and unidentified army markers as treaties change', () => {
    const hostile = { ...stack('hostile', 310, false), own: false, ownerCountryId: 2, contact: 'contact' as const, composition: null };
    const passage = { ...stack('passage', 520, false), own: false, ownerCountryId: 3, contact: 'contact' as const, composition: null };
    const ally = { ...stack('ally', 730, false), own: false, ownerCountryId: 4 };
    const neutral = { ...stack('neutral', 940, false), own: false, ownerCountryId: 5 };
    const own = stack('own', 100, false);
    const treaties: Treaty[] = [{ id: 'right', fromCountryId: 3, toCountryId: 1, status: 'active', createdAtTick: 0,
      createdAtEpochMs: 0, ...singleTreatyTerms('rightOfWay', 3) }];
    const state = { armies: { hostile, passage, ally, neutral, own }, relations: { '1:2': 'war', '1:4': 'allied' },
      diplomacy: { treaties }, provinceBuildings: {} };
    const session = { state, playerCountryId: 1, serverNow: () => 0 } as unknown as RemoteGameSession;
    const setArmyMarkers = vi.fn<(markers: Float32Array, count: number) => void>();
    const renderer = { unitAnimationTime: 0, clearGroundPose:()=>true,vehicleGrade:()=>[0,0],provinceIdAtWorld: () => 1, setFieldworks: vi.fn(),
      manifest: { world: { width: 2000, wrapX: false } }, camera: { distance: 4000 },
      setArmyMarkers, setOrderRoutes: vi.fn(), setSelectedArmyCenter: vi.fn(), setCampaignVision: vi.fn(), setArtilleryTargets: vi.fn(),
    } as unknown as WorldRenderer;
    const selector = { selectedArmyIds: new Set<string>(), selectedProvinceId: null, targetingMode: null } as unknown as Selection;
    const presentation = createArmyPresentation(session, renderer, selector, {} as AudioManager, vi.fn());

    function colours() {
      presentation.syncArmyMarkers();
      const [data, count] = setArmyMarkers.mock.lastCall!;
      return Object.fromEntries(Array.from({ length: count }, (_, i) => {
        const [x, , packed, markerType, , , flags] = data.subarray(i * 28, i * 28 + 7);
        return [x, { colour: packed, markerType, foreign: Boolean(flags & 16) }];
      }));
    }

    expect(colours()).toMatchObject({
      100: { colour: 0xaa4400, foreign: false },
      310: { colour: 0xb85752, markerType: 2, foreign: true },
      520: { colour: 0x406948, markerType: 2, foreign: true },
      730: { colour: 0x618cb3, markerType: 1, foreign: true },
    });
    const grey = colours()[940].colour;
    expect(Math.abs((grey >> 16) - ((grey >> 8) & 255))).toBeLessThan(4);
    treaties.push({ id: 'ceasefire', fromCountryId: 1, toCountryId: 2, status: 'active', createdAtTick: 1,
      createdAtEpochMs: 0, ...singleTreatyTerms('ceasefire', 3) });
    expect(colours()[310].colour).toBe(0xca823d);
  });

  it('halts ongoing interpolation and marching immediately at the authoritative delay position', () => {
    const a = stack('a', 100, false);
    a.motion = { targetX: 100, targetZ: 230, durationMs: 3_000, sampledAtEpochMs: 1_000 };
    const selector = { selectedArmyIds: new Set(['a']), selectedProvinceId: null, targetingMode: null } as unknown as Selection;
    let now = 1_400;
    const session = { state: { armies: { a }, relations: {}, provinceBuildings: {}, timeline: { sampledAtEpochMs: 1_000 } },
      serverNow: () => now } as unknown as RemoteGameSession;
    const setArmyMarkers = vi.fn<(markers: Float32Array, count: number, picks: { id: string; z: number; remainingMs: number }[],
      models: Float32Array) => void>();
    const setOrderRoutes = vi.fn<(records: Float32Array, count: number) => void>();
    const renderer = { unitAnimationTime:0, clearGroundPose:()=>true,vehicleGrade:()=>[0,0],provinceIdAtWorld:()=>1, setFieldworks:vi.fn(), manifest: { world: { width: 2000, wrapX: false } }, camera: { distance: 4000 },
      setArmyMarkers, setOrderRoutes, setSelectedArmyCenter: vi.fn(), setCampaignVision: vi.fn(), setArtilleryTargets: vi.fn(),
    } as unknown as WorldRenderer;
    const presentation = createArmyPresentation(session, renderer, selector, {} as AudioManager, vi.fn());
    presentation.syncArmyMarkers();
    expect(setArmyMarkers.mock.lastCall![2][0].z).toBeGreaterThan(100);
    a.z = 105;
    a.motion = undefined;
    a.movementDelay = { wait: { scheduledAtEpochMs: 1_400, resumeAtEpochMs: 61_400 } };
    for (now of [1_450, 4_000]) {
      presentation.syncArmyMarkers();
      const [markers, , picks, models] = setArmyMarkers.mock.lastCall!;
      expect(picks[0]).toMatchObject({ z: 105, remainingMs: 0 });
      expect(markers[6] & 9).toBe(9);
      expect(models[6] & 2).toBe(0);
      expect(setOrderRoutes.mock.lastCall![1]).toBeGreaterThan(1);
    }
  });
});
