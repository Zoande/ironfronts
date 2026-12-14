import { M } from '../../shaders/scenery-materials';
import { GRADE } from './grounds';
import { Kit, type Point, seeded } from './kit';

/** The runway needs a level top. Take the earthwork down to the actual
 * grade around the perimeter, with a shallower slope at the two ends.
 * Only the toe is displaced by the campaign vertex shader. In the studio
 * these same vertices form the bevel of the cutaway. */
export function airfieldBed(b: Kit, depth: number) {
  const x = 25.69, z = depth * .5 - .36;
  const corners = [[x-.86,z], [-x+.86,z], [-x,z-.81], [-x,-z+.81],
    [-x+.86,-z], [x-.86,-z], [x,-z+.81], [x,z-.81]];
  b.face(corners.map(([u, v]) => [u, GRADE, v]), M.verge, [0,1,0]);
  for (let j = 0; j < corners.length; j++) {
    const [u,v] = corners[j], [w,d] = corners[(j+1) % corners.length];
    const n = Math.ceil(Math.hypot(w-u,d-v) / (b.fine ? 2 : b.medium ? 4 : 9));
    const section = (i: number): [Point, Point] => {
      const px = u + (w-u)*i/n, pz = v + (d-v)*i/n;
      return [[px, GRADE, pz],[px*(1+1.91/x), -.38, pz*(1+1.32/z)]];
    };
    for(let i=0;i<n;i++) {
      const [a,c] = section(i), [b1,d1] = section(i+1);
      b.face([a,b1,d1,c], M.verge, [0,1,0]);
    }
  }
  if (!b.medium) return;
  // A stone edge with a line of inspection grates. Everything stays below
  // the wing line, away from the parking marks and the taxi corridor.
  b.box(0, GRADE, z-.265, 49.11, .047, .28, M.chalk, M.block);
  for(let i=-4; i<=4; i++) {
    const u = i * 5.61;
    b.box(u, GRADE+.047, z-.265, .89, .023, .26, M.tar);
    if(b.fine) for(let j=-2;j<=2;j++) {
      b.box(u+.163*j, GRADE+.07, z-.265, .063,.023,.24,M.zinc);
    }
  }
  if(!b.fine) return;
  // Small clumps on the bank, with straw tips on the sunward edge.
  const rand = seeded(depth);
  for(let i=0;i<53;i++) {
    const u = (rand()-.5)*48.6, v = z-.06;
    for(let j=0;j<4;j++) {
      const x0 = u + rand()*.52, t = (rand()-.5)*.81;
      b.face([[x0-.14, GRADE, v], [x0+.12, GRADE, v],
        [x0+t, GRADE+.09+rand()*.28, v+rand()*.26]], j===1?M.straw:j===2?M.moss:M.turf, [0,0,1]);
    }
  }
}

/** Enamel service pumps and coiled hose on the outside of the fuel court. */
export function serviceIsland(b: Kit): void {
  if (!b.medium) return;
  b.box(23.62, 0, -3.48, 3.28, .18, 1.03, M.block, M.chalk);
  for (const x of [22.9,24.27]) {
    b.box(x, .18, -3.48, .64, .13, .61, M.iron);
    b.box(x, .31, -3.48, .51, .97, .44, M.red);
    b.box(x, 1.28, -3.48, .63, .52, .47, M.ivory);
    b.box(x, 1.8, -3.48, .72, .12, .57, M.red);
    if(!b.fine) continue;
    b.box(x, 1.39, -3.234, .43, .23, .046, M.glass);
    b.box(x, 1.44, -3.207, .29, .084, .026, M.line);
    const at = (i:number): Point => [x+.43+.104*Math.cos(i*.63), .94-.536*Math.sin(i*.63), -3.39];
    for(let i=0;i<5;i++) b.rod(at(i),at(i+1),.044,M.rubber,4);
    b.rod(at(0),[x+.24,1.27,-3.39],.057,M.iron,5);
  }
}

/** Painted service circles sit flush with the apron. The small gap in
 * each circle points to the aircraft parking bays. */
export function turningCourts(b: Kit): void {
  for (const sign of [-1, 1]) {
    const x = 20.84 * sign, z = -.46;
    b.post(x, 0, z, 2.38, .073, M.granite, b.fine ? 24 : 12);
    if(!b.medium) continue;
    const mark = (angle: number, radius: number): Point =>
      [x - sign * Math.cos(angle)*radius, .085, z + Math.sin(angle)*radius];
    const n = b.fine ? 28 : 14;
    const angle = (i: number) => .32 + i*(Math.PI*2-.64)/n;
    for(let i=0;i<n;i++) {
      const a = angle(i), d = angle(i+1);
      b.face([mark(a,1.97),mark(d,1.97),mark(d,2.088),mark(a,2.088)],M.line,[0,1,0]);
    }
    b.box(x, .073, z, .102, .013, 1.74, M.line);
    b.box(x - sign*1.72,.073,z,3.54,.014,.112,M.line);
    if(b.fine) {
      // The unmarked compact gravel arc connects the apron to the strip.
      const bend = (i: number): Point => [x + sign*(2.85*Math.cos(.17*i)-1.31), .044, z + 3.34*Math.sin(.17*i)];
      for(let i=0;i<9;i++) b.face([bend(i),bend(i+1),[x-sign*1.31,.044,z]],M.concrete,[0,1,0]);
    }
  }
}
