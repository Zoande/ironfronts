/** Grow reusable CPU records geometrically, preserving the populated prefix. */
export function growFloat32Buffer(buffer: Float32Array, requiredFloats: number): Float32Array {
  if (requiredFloats <= buffer.length) return buffer;
  let capacity = Math.max(1, buffer.length);
  while (capacity < requiredFloats) capacity *= 2;
  const grown = new Float32Array(capacity);
  grown.set(buffer);
  return grown;
}
