import { afloat, isAirframe, type Design } from './catalog';

export const overheadType = ({ family, packed, level }: Design) =>
  packed ? 'vehicle' : afloat(family) ? 'hull' : isAirframe(family) ? 'air'
    : family === 'infantry' || family === 'militia' ? 'foot'
      : family === 'artillery' || family === 'anti-air' ? (level===6 ? 'tow' : 'crew') : 'vehicle';

type Type = ReturnType<typeof overheadType>;

/** One filmstrip per design, selected by the same clip and distance clocks
 * as the vertex shader. Poses are addresses within the GLB animation palette. */
export function overheadLayout(type: Type) {
  const sequence = (state: number, count: number) => Array.from({length: count}, (_, i) => [state,i/count]);
  switch(type) {
    case 'foot': return { tile: 72, columns: 4, pitch: 1.28,
      frames: [...sequence(0,4),...sequence(1,8),...sequence(2,8)] };
    case 'crew': return { tile: 192, columns: 4, pitch: 1.43,
      frames: [[0,0],...sequence(1,7)] };
    case 'tow': return { tile: 224, columns: 4, pitch: 1.46,
      frames: [[0,0],...sequence(5,7).slice(1),[1,0]] };
    case 'air': return { tile: 288, columns: 2, pitch: 1.49,
      frames: [[4,0],[0,0],[0,.033],[0,.067]] };
    case 'hull': return { tile: 512, columns: 1, pitch: 1.545, frames: [[0,0]] };
    case 'vehicle': return { tile: 192, columns: 1, pitch: 1.43, frames: [[0,0]] };
  }
}

function cycle(t: number, count: number) { return Math.floor((t - Math.floor(t)) * count); }

export function overheadFrame(type: Type, flags: number, now: number, phase: number, strides: number,
  stateAge: number, aboard: boolean, flight: number) {
  const moving = !!(flags & 2);
  if (type === 'foot') return moving
    ? (flags & 4 ? 12 : 4) + cycle(strides + phase,8) : cycle(now*.5+phase,4);
  if (type === 'air') return moving || flight > .01 ? 1 + cycle(now*4+phase,3) : 0;
  if (type === 'crew') return moving ? 1 + cycle(strides+phase,7) : 0;
  if (type === 'tow') {
    if (aboard) return 7;
    const previous = (flags>>8)&7;
    if ((previous===1 || previous===2)!==moving) {
      const t = Math.max(0,Math.min(1,stateAge/(flags&8 ? .55 : 1.27)));
      return Math.round(7*(moving ? t : 1-t));
    }
    return moving ? 7 : 0;
  }
  return 0;
}
