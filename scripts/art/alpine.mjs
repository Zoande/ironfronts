/** Periodic alpine relief. Sculpt tributaries and talus once at art build
 * time. The mesh compiler samples the height channel, while a fragment can
 * still recover smaller spurs from the full-resolution slopes. */
export function alpine(size, noise, fractal) {
  const edge = size - 1;
  if (size & edge) throw new RangeError('Alpine tile must be a power of two');
  const at = (x, y) => (y & edge) * size + (x & edge);
  const height = new Float32Array(size * size);
  const clamp = t => Math.max(0, Math.min(1, t));
  let seed = 0x5ca7a204;
  function roll() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  // Tilt a chain away from the tile axes, then fork it with two shorter
  // systems of ridges. Perturb each sample in a continuous periodic domain.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + .5) / size, v = (y + .5) / size;
      const p = u + .19 * (fractal(u, v, 5, 6, 43, 5, .52) - .5);
      const q = v + .17 * (fractal(u, v, 6, 4, 91, 4, .45) - .5);
      let h = 0, strength = 1;
      for (let k = 0; k < 6; k++) {
        const a = k % 2 ? p - q : p;
        const b = k % 2 ? q : p + q;
        const fold = 1 - Math.abs(2 * noise(a, b, 6 << k, 3 << k, 352 + k) - 1);
        h += fold * fold * strength;
        strength *= .47 * clamp(fold * 1.72);
      }
      const valley = fractal(u, v, 4, 5, 174, 4, .62);
      height[at(x, y)] = 32 * h + 57 * valley;
    }
  }

  // Downhill droplets carry material out of narrow channels and fan out
  // into sediment at the foot of the slope. All stencils wrap on both axes.
  function sample(x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    const a = x - i, b = y - j;
    return (height[at(i,j)] * (1-a) + height[at(i+1,j)] * a) * (1-b) +
      (height[at(i,j+1)] * (1-a) + height[at(i+1,j+1)] * a) * b;
  }
  for (let k = 0; k < height.length * 1.75; k++) {
    let x = roll() * size, y = roll() * size;
    let dx = 0, dy = 0, load = 0, speed = 1, water = 1;
    let level = sample(x, y);
    for (let step = 0; step < 54; step++) {
      const i = Math.floor(x), j = Math.floor(y);
      const a = x - i, b = y - j;
      const nw = at(i,j), ne = at(i+1,j), sw = at(i,j+1), se = at(i+1,j+1);
      const gx = (height[ne]-height[nw]) * (1-b) + (height[se]-height[sw]) * b;
      const gy = (height[sw]-height[nw]) * (1-a) + (height[se]-height[ne]) * a;
      dx = .37 * dx - .63 * gx;
      dy = .37 * dy - .63 * gy;
      const length = Math.sqrt(dx * dx + dy * dy);
      if (length < 1e-5) break;
      dx /= length;
      dy /= length;
      const next = sample(x + dx, y + dy), drop = level - next;
      const capacity = Math.max(.031, drop) * speed * water * 2.67;
      if (load > capacity || drop < 0) {
        const amount = drop < 0 ? Math.min(-drop, load) : (load - capacity) * .28;
        load -= amount;
        height[nw] += amount * (1-a) * (1-b);
        height[ne] += amount * a * (1-b);
        height[sw] += amount * (1-a) * b;
        height[se] += amount * a * b;
      } else {
        const cut = Math.min(drop, .237 * (capacity - load));
        const ix = Math.round(x), iy = Math.round(y);
        height[at(ix,iy)] -= cut * .31;
        for (const sign of [-1, 1]) {
          height[at(ix+sign,iy)] -= cut * .121;
          height[at(ix,iy+sign)] -= cut * .121;
          height[at(ix+sign,iy-1)] -= cut * .0515;
          height[at(ix+sign,iy+1)] -= cut * .0515;
        }
        load += cut;
      }
      speed = Math.min(4, Math.sqrt(Math.max(.02, speed * speed + drop * .67)));
      water *= .955;
      x += dx; y += dy;
      level = next;
    }
  }
  const sorted = height.slice().sort();
  const floor = sorted[Math.floor(height.length*.014)];
  const range = sorted[Math.floor(height.length*.998)] - floor;
  return (_u, _v, x, y) => {
    const dx = (height[at(x-1,y)] - height[at(x+1,y)]) * .49;
    const dy = (height[at(x,y-1)] - height[at(x,y+1)]) * .49;
    const strength = .492 / Math.sqrt(.48 + dx * dx + dy * dy);
    return [.5 + dx * strength, .5 + dy * strength, (height[at(x,y)] - floor) / range];
  };
}
