/** A tile id still occupies a single u32. Split near grids into smaller
 * meshes without changing the UV, spacing, relief or shoreline resolution
 * of any original vertex. Low 16 bits include the horizontal world copy. */
const STEPS = [4, 1, 1, 1, 8] as const;
export const TILE_MASK = 0xffff;
export const subdivisions = (lod: number, waterGrid: number) => {
  const count = STEPS[lod] ?? 1;
  return (waterGrid - 1) % count === 0 ? count : 1;
};
export function tileCode(chunk: number, side: number, cell: number): number {
  return side === 1 ? chunk : (chunk | (cell << 16) | (side << 22));
}
export const tileGridWgsl = /* wgsl */ `
fn tileUv(code:u32, grid:vec2f) -> vec2f {
  let n=max(1u,code>>22u);
  let index=(code>>16u)&63u;
  return (grid+vec2f(f32(index%n),f32(index/n)))/f32(n);
}
`;
