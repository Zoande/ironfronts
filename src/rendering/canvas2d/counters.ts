import { FIGURE_START, INK_TILE } from '../counter-ink';
import { counterScale, selectedLift } from '../../shaders/army-marker-visibility';

function frame(ctx: CanvasRenderingContext2D, w: number, h: number, accent: string, selected: boolean, foreign: boolean) {
  ctx.beginPath();
  ctx.moveTo(-w+4,-h); ctx.lineTo(w-4,-h); ctx.lineTo(w,-h+4); ctx.lineTo(w,h-4);
  ctx.lineTo(w-4,h); ctx.lineTo(-w+4,h); ctx.lineTo(-w,h-4); ctx.lineTo(-w,-h+4);
  ctx.closePath();
  ctx.fillStyle = '#172423';
  ctx.strokeStyle = '#0b0c0b';
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.fill();
  const a = ctx.globalAlpha;
  ctx.globalAlpha *= foreign ? .33 : .091;
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.globalAlpha = a;
  ctx.strokeStyle = selected ? '#ffda82' : '#a79261';
  ctx.lineWidth = selected ? 2 : 1;
  ctx.stroke();
}

export function paintCounter(ctx: CanvasRenderingContext2D, atlas: HTMLCanvasElement,
  data: Float32Array, i: number, accent: string, zoom: number) {
  const contact = data[i+3] === 2;
  const flags = data[i+6];
  const selected = !!(flags & 1), foreign = !!(flags & 16), clustered = !!(flags & 4);
  const rows = Math.min(6, data[i+7]);
  const scale = counterScale(zoom);
  const width = contact ? 17 : 33;
  if (selected) ctx.translate(0,-selectedLift(zoom));
  ctx.scale(scale,scale);
  frame(ctx,width,21,accent,selected,foreign);
  ctx.fillStyle = accent;
  ctx.fillRect(5-width,-18.5,2*width-10,2.4);

  const stamp = (kind:number, x:number, y:number, radius:number) => {
    if (kind < 0 || !radius) return;
    ctx.drawImage(atlas,kind*INK_TILE,0,INK_TILE,INK_TILE,x-radius,y-radius,2*radius,2*radius);
  };
  const amount = (v:number, x:number, y:number, size:number) => {
    const number = String(Math.max(0,Math.min(999,Math.round(v))));
    for (let k=0;k<number.length;k++) {
      stamp(FIGURE_START+Number(number[k]), x+(k-(number.length-1)/2)*size*.714, y,size/1.78);
    }
  };
  if (contact) stamp(FIGURE_START+10,0,0,10);
  else {
    if (!clustered && rows > 1) {
      ctx.fillStyle = '#fff5cb38';
      ctx.fillRect(-.5,-12,1,24);
      for (let row=0; row<2; row++) {
        const x = row ? 15 : -15;
        stamp(data[i+16+row],x,-6.51,10.45);
        amount(data[i+8+row],x,8.25,10.5);
      }
    } else {
      const strength = data[i+(clustered ? 4 : 8)];
      stamp(data[i+16],-14.65,0,13);
      amount(strength,12.37,.3,strength>99 ? 11.86 : 13.5);
    }
    const health = Math.max(0, Math.min(1, data[i+5]));
    ctx.fillStyle = '#08110d';
    ctx.fillRect(-27.5,15.7,55,2.6);
    ctx.fillStyle = health < .34 ? '#ef5034' : health < .67 ? '#ffab3d' : '#89cf87';
    ctx.fillRect(-27.5,15.7,55*health,2.6);
  }

  if (clustered) {
    ctx.fillStyle = '#fcce79';
    ctx.fillRect(-width+6,-25,2*width-12,2.5);
  }
  if (flags & 10) {
    const waiting = !!(flags & 8);
    ctx.beginPath();
    ctx.arc(width-2,-20,5,0,2*Math.PI);
    ctx.fillStyle = waiting ? '#24231b' : '#fa3c16';
    ctx.strokeStyle = '#f6d482';
    ctx.lineWidth = 1.65;
    ctx.fill();
    ctx.stroke();
    if (waiting) {
      ctx.beginPath();
      ctx.moveTo(width-2,-23.5); ctx.lineTo(width-2,-20); ctx.lineTo(width+.6,-20);
      ctx.stroke();
    }
  }
  if (!selected || contact || zoom >= 1800 || rows <= 2) return;
  ctx.translate(62,-2);
  const t = Math.max(0,(zoom-1400)/400);
  ctx.globalAlpha *= 1-t*t*(3-2*t);
  frame(ctx,25,4+(rows-2)*9.5,accent,true,foreign);
  for (let row=2; row<rows; row++) {
    const y = (row-2)*19 - (rows-3)*9.5;
    stamp(data[i+16+row],-11,y,9.72);
    amount(data[i+8+row],10,y,10);
    if (row+1 < rows) {
      ctx.fillStyle = '#fff5cb38';
      ctx.fillRect(-20,y+9,40,1);
    }
  }
}
