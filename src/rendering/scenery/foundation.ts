/** The same datum is used for the building, the runway and any parked
 * aircraft. The compiler has already rejected high grades. Lift the paved
 * surface toward its highest corner and let the retaining wall take up the
 * difference on the downhill side. Terrain height at a coast is clamped
 * just above the water plane by the terrain vertex shader. */
export function foundationHeight(x: number, z: number, width: number, depth: number, yaw: number,
  height: (x: number, z: number) => number): number {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const u = width * 0.465, v = depth * 0.465;
  const center = Math.max(0.73, height(x, z));
  let upper = center;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      if (!i && !j) continue;
      upper = Math.max(upper, height(x + u * i * c - v * j * s, z + u * i * s + v * j * c));
    }
  }
  return center + Math.min(0.93, (upper - center) * 0.93);
}

/** Disk records end in a mesh bin. On the GPU the draw already identifies
 * the mesh, so the last float carries a common elevation for the entire lot.
 * Keep the original buffers intact for the flat map, occlusion and rejoin. */
export function groundBuildings(data: ArrayBuffer, height: (x: number, z: number) => number, legacy: boolean) {
  const copy = new Float32Array(data.slice(0));
  for (let i = 0; i < copy.length; i += 8) {
    if (legacy) {
      const size = Math.min(1, Math.max(0.59, (copy[i + 2] + copy[i + 4]) * 0.06));
      copy[i + 2] = size * 6.62;
      copy[i + 3] = size * [3.2, 6.5, 5.1, 5.8, 10.2, 3.8, 4.9, 4.7][copy[i + 7]];
      copy[i + 4] = size * 5.72;
    }
    copy[i + 7] = foundationHeight(copy[i], copy[i + 1], copy[i + 2], copy[i + 4], copy[i + 5], height);
  }
  return copy;
}
