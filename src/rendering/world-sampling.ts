import type { BinaryField } from './types';

export function sampleWrappedField(
  data: Float32Array | Uint16Array,
  field: BinaryField,
  worldWidth: number,
  worldHeight: number,
  worldX: number,
  worldZ: number,
): number {
  const x = wrap(Math.floor(worldX / worldWidth * field.width), field.width);
  const y = clamp(Math.floor(worldZ / worldHeight * field.height), 0, field.height - 1);
  return data[y * field.width + x] ?? 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function wrap(value: number, size: number): number {
  return ((value % size) + size) % size;
}

/** Same half-texel convention and linear filtering as heightAt in common.ts. */
export function sampleElevation(
  data: Float32Array, field: BinaryField, worldWidth: number, worldHeight: number,
  worldX: number, worldZ: number,
): number {
  const x = worldX / worldWidth * field.width - 0.5;
  const z = clamp(worldZ / worldHeight * field.height - 0.5, 0, field.height - 1);
  const x0 = wrap(Math.floor(x), field.width);
  const x1 = (x0 + 1) % field.width;
  const row = Math.floor(z) * field.width;
  const next = Math.min(row + field.width, (field.height - 1) * field.width);
  const u = x - Math.floor(x), v = z - Math.floor(z);
  const a = data[row + x0] * (1 - u) + data[row + x1] * u;
  const b = data[next + x0] * (1 - u) + data[next + x1] * u;
  return a * (1 - v) + b * v;
}
