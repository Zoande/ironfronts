import { vec3 } from 'gl-matrix';
import { describe, expect, it } from 'vitest';
import { StrategyCamera } from '../../src/rendering/camera';
import { pickTerrainPoint } from '../../src/rendering/picking';
import { sunProjection } from '../../src/rendering/sun-shadows';
import { sampleElevation, sampleWrappedField } from '../../src/rendering/world-sampling';

describe('campaign relief', () => {
  it('uses the same bilinear sample centres as the GPU without blending province IDs', () => {
    const field = { url: '', width: 3, height: 2, format: 'r32float' };
    const heights = new Float32Array([0, 1, 2, 4, 5, 6]);
    const elevation = (x: number, z: number) => sampleElevation(heights, field, 6, 4, x, z);
    expect(elevation(1, 1)).toBe(0);
    expect(elevation(2, 2)).toBe(2.5);
    expect(elevation(0, 2)).toBe(3);
    expect(elevation(-1, 2)).toBe(elevation(5, 2));
    expect(elevation(1, -2)).toBe(0);
    expect(elevation(1, 9)).toBe(4);
    expect(sampleWrappedField(new Uint16Array(heights), field, 6, 4, 2, 2)).toBe(5);
  });

  it('keeps the eye above a ridge when orbiting on the valley floor', () => {
    const camera = new StrategyCamera();
    const ground = (_x: number, z: number) => 4 + Math.max(0, 35 - Math.abs(110 - z) * 2);
    camera.configureWorld(200, 200);
    camera.useTerrain(ground, 55);
    camera.target[2] = 100;
    camera.distance = 33;
    camera.pitch = 0.45;
    camera.update(0);
    expect(camera.distance).toBe(33);
    expect(camera.target[1]).toBeCloseTo(ground(100, 100) + 1.65);
    expect(camera.position[1]).toBeGreaterThan(ground(100, camera.position[2]) + 8.9);
    expect((camera.target[1] + camera.position[1]) * 0.5).toBeGreaterThan(ground(100, 110));
    camera.useOrthographicMap();
    expect(camera.target[1]).toBe(0);
  });

  it('picks the near ridge before the earth behind it at a grazing angle', () => {
    const camera = { screenRay: () => ({ origin: [0, 32, 1], direction: [1, -0.5, 0] }) } as unknown as StrategyCamera;
    const h = (x: number) => Math.max(0, 29 - Math.abs(20 - x));
    const hit = pickTerrainPoint(camera, 0, 0, 32, 100, h, vec3.create())!;
    expect(hit[0]).toBeCloseTo(46 / 3, 2);
    expect(hit[1]).toBeCloseTo(h(hit[0]), 2);
  });

  it('picks the near skyline but never open sky or invisible ground at the horizon',()=>{
    const camera=(dy:number)=>({distance:60,screenRay:()=>({
      origin:[0,14,1],direction:[1,dy,0],
    })}) as unknown as StrategyCamera;
    const flat=()=>2;
    const ridge=(x:number)=>Math.max(0,30-Math.abs(52-x)*.8);
    expect(pickTerrainPoint(camera(.1),0,0,30,100,flat,vec3.create())).toBeNull();
    expect(pickTerrainPoint(camera(-.002),0,0,30,100,flat,vec3.create())).toBeNull();
    const hit=pickTerrainPoint(camera(.1),0,0,30,100,ridge,vec3.create());
    expect(hit?.[0]).toBeCloseTo(25.6/.7,2);
  });

  it('stabilises the shadow origin to the light texel grid on a wrapped map', () => {
    const centre = [13383.5, 26, 2204];
    const transform = sunProjection(centre, [-0.62, 0.75, 0.32], 180, 2048);
    const projected = vec3.transformMat4(vec3.create(), centre as [number, number, number], transform);
    expect(Math.abs(projected[0])).toBeLessThan(0.001);
    expect(Math.abs(projected[1])).toBeLessThan(0.001);
    expect(projected[2]).toBeCloseTo(0.5, 3);
    expect(transform[12] * 1024).toBeCloseTo(Math.round(transform[12] * 1024), 1);
    expect(transform[13] * 1024).toBeCloseTo(Math.round(transform[13] * 1024), 1);
  });
});
