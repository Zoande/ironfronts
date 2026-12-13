import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

function read(name: string) {
  const img = PNG.sync.read(readFileSync('public/textures/' + name + '.png'));
  expect([img.width,img.height]).toEqual([512,512]);
  return img.data;
}

describe('campaign material maps', () => {
  it.each(['sward','scree','setts','strata'])('%s has decodable, unbiased surface normals', name => {
    const data = read(name);
    let dx = 0, dy = 0, maximum = 0, slope = 0;
    for (let i=0; i<data.length; i+=4) {
      const x = data[i]/127.5-1, y = data[i+1]/127.5-1;
      dx += x;
      dy += y;
      maximum = Math.max(maximum, x*x+y*y);
      slope += Math.abs(x) + Math.abs(y);
    }
    const n = data.length/4;
    expect(Math.abs(dx/n)).toBeLessThan(0.03);
    expect(Math.abs(dy/n)).toBeLessThan(0.03);
    expect(maximum).toBeLessThan(1);
    expect(slope/n).toBeGreaterThan(0.2);
  });

  it('surveys every crop group and keeps hedges on the darker field edges', () => {
    const fields = read('cropland');
    const plots = read('field-divisions');
    const crops = new Set<number>(), directions = new Set<number>();
    let edge = 0, edgeCount = 0, inland = 0, insideCount = 0;
    for (let i=0; i<plots.length; i+=4) {
      directions.add(plots[i+1]);
      crops.add(plots[i+2]);
      if (plots[i]>180) { edge += fields[i+1]; edgeCount++; }
      if (plots[i]<20) { inland += fields[i+1]; insideCount++; }
    }
    expect(directions).toEqual(new Set([0,255]));
    expect(crops.size).toBe(3);
    expect(edgeCount).toBeGreaterThan(2000);
    expect(edge/edgeCount).toBeLessThan(inland/insideCount * 0.73);
  });
});
