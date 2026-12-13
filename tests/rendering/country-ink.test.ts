import { expect, it } from 'vitest';
import { inkField } from '../../src/country-labels/ink';

it('encodes signed ink distances without wrapping the ends of atlas rows',()=>{
  const data=new Uint8ClampedArray(128*16*4);
  for(let z=0;z<16;z++)for(let x=0;x<8;x++)data[(128*z+x)*4+3]=255;
  const values=inkField(data,128,16);
  expect(values[7]).toBeGreaterThan(127);
  expect(values[8]).toBeLessThan(128);
  expect(values[2]).toBeGreaterThan(values[4]);
  expect(values[11]).toBeLessThan(values[10]);
  expect(values[127]).toBe(0);
  expect(values[128]).toBe(values[0]);
});
