import { afterEach, describe, expect, it, vi } from 'vitest';
import { createArmyPresentation } from '../../src/app/army-presentation';
import { ArmyOverlays } from '../../src/rendering/army-overlays';

afterEach(() => vi.unstubAllGlobals());

function present(count: number, withRangeRings: boolean) {
  const armies = Object.fromEntries(Array.from({ length: count }, (_, index) => {
    const id = `army-${index}`, x = 20 * index;
    return [id, {
      id, x, z: 100, own: true, ownerCountryId: 1, ownerColor: '#aa4400', ownerName: 'Alpha', name: id,
      contact: 'visible', status: 'moving', legalRetreatExits: [],
      composition: { unitCount: 1, health: 1, hp: 100, maxHp: 100, stance: 'attack-defend', speed: 90,
        inSupply: true, domain: 'land', groups: [{ typeId: 'infantry', count: 1, health: 1 }] },
      moveIntent: 'move', moveOrder: { x, z: 200 }, moveRoute: [{ x, z: 100 }, { x, z: 200 }],
      ...(withRangeRings && index === 0 ? { artillery: { range: 50 } } : {}),
    }];
  }));
  const session = { state: { armies, relations: {}, provinceBuildings: {} }, serverNow: () => 0 };
  const selector = { selectedArmyIds: new Set(withRangeRings ? ['army-0'] : []), selectedProvinceId: null, targetingMode: null };
  const setArmyMarkers = vi.fn();
  const renderer = {
    clearGroundPose: () => true, vehicleGrade: () => [0, 0], sampleHeight: () => 0,
    manifest: { world: { width: 120_000, wrapX: false } }, camera: { distance: 1000 }, setArmyMarkers,
    setOrderRoutes: vi.fn(), setSelectedArmyCenter: vi.fn(), setCampaignVision: vi.fn(), setArtilleryTargets: vi.fn(),
    provinceIdAtWorld: () => 0, unitAnimationTime: 0, isWorldPointVisible: () => true, setFieldworks: vi.fn(), expandRoadRoute: () => [],
  };
  const presentation = createArmyPresentation(session as never, renderer as never, selector as never, {} as never, vi.fn());
  presentation.syncArmyMarkers();
  return setArmyMarkers.mock.lastCall!;
}

describe('growing army presentation capacity', () => {
  it('keeps more than 1,024 armies selectable and more than 4,096 models visible', () => {
    const [markers, count, picks, models, modelCount, , designs] = present(5_000, false);
    expect(designs[4999]).toBe(1);
    expect(count).toBe(5_000);
    expect(modelCount).toBe(5_000);
    expect(picks).toHaveLength(5_000);
    expect(picks.at(-1).id).toBe('army-4999');
    expect(markers.length).toBeGreaterThanOrEqual(count * 28);
    expect(models.length).toBeGreaterThanOrEqual(modelCount * 16);
  });

  it('keeps range rings without allowing them to displace ordinary army markers', () => {
    const [, count, picks, , modelCount] = present(1_300, true);
    expect(count).toBe(1_302);
    expect(modelCount).toBe(1_300);
    expect(picks).toHaveLength(1_300);
    expect(picks.at(-1).id).toBe('army-1299');
  });

  it('grows GPU buffers and culled model buffers, keeps picking, and reuses allocations on smaller updates', () => {
    vi.stubGlobal('GPUBufferUsage', { STORAGE: 1, COPY_DST: 2, UNIFORM: 4 });
    const buffers: Array<{ size: number; label: string; destroy: ReturnType<typeof vi.fn> }> = [];
    const device = {
      createBuffer: vi.fn((descriptor: { size: number; label: string }) => {
        const buffer = { ...descriptor, destroy: vi.fn() };
        buffers.push(buffer);
        return buffer;
      }),
      createBindGroup: vi.fn((descriptor: unknown) => descriptor),
      queue: { writeBuffer: vi.fn((buffer: { size: number }, offset: number, data: ArrayBuffer | ArrayBufferView, dataOffset = 0, size?: number) => {
        expect(offset + (size ?? data.byteLength - dataOffset)).toBeLessThanOrEqual(buffer.size);
      }) },
    };
    const camera = { revision: 1, distance: 100 };
    const overlays = new ArmyOverlays(device as never, {} as never, camera as never, { width: 120_000, wrapX: false } as never, 'low');
    overlays.initialize();
    const [markers, count, picks, models, modelCount] = present(5_000, false);
    overlays.setArmyMarkers(markers, count, picks, 0, models, modelCount);
    overlays.updateVisibleUnitModels({ frustumPlanes: new Float32Array(24), chunkIntersectsView: () => true });
    expect(overlays.modelCount).toBe(5_000);
    expect(overlays.armyPicker.pick(20 * 4_999, 100, 4, 120_000, 0)).toBe('army-4999');
    expect(buffers.filter(buffer => buffer.label === 'grown army overlay records')).toHaveLength(3);
    expect(buffers.filter(buffer => buffer.destroy.mock.calls.length)).toHaveLength(3);
    const allocations = device.createBuffer.mock.calls.length;
    overlays.setArmyMarkers(markers, 10, picks.slice(0, 10), 0, models, 10);
    overlays.updateVisibleUnitModels({ frustumPlanes: new Float32Array(24), chunkIntersectsView: () => true });
    expect(device.createBuffer).toHaveBeenCalledTimes(allocations);
    expect(overlays.modelCount).toBe(10);
  });
});
