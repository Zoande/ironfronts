import {describe,expect,it} from 'vitest';
import { damagePerMinute, formatDamageRate } from '../../../src/ui/combat-format';
describe('combat profile rates',()=>{
 it.each([[0,'0'],[0.0001,'<0.001'],[0.008,'0.008'],[0.125,'0.13'],[3.25,'3.3'],[342,'342'],[1200,'1.2K'],[12500,'13K'],[9500000,'9.5M'],[999950,'1M'],[999.5,'1K'],[NaN,'--']])('formats %s readably', (value,display)=>expect(formatDamageRate(Number(value))).toBe(display));
});

it('converts combat-clock rates to real minutes at the current speed', () => {
  expect(damagePerMinute(120, 1)).toBe(2);
  expect(damagePerMinute(120, 6)).toBe(12);
  expect(damagePerMinute(0, 6)).toBe(0);
});
