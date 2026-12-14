import type { CountryRecord } from '../rendering/types';

export function buildCountryColorBuffer(countries: CountryRecord[]): Float32Array {
  const maximumId = Math.max(0, ...countries.map((country) => country.id));
  const colors = new Float32Array((maximumId + 1) * 4);
  for (const country of countries) {
    const [red, green, blue] = parseHexColor(country.color);
    const offset = country.id * 4;
    // The scenario palette was chosen for solid swatches. Increase its
    // chroma against green fields and ochre rock while keeping the assigned
    // hue, relative lightness and neutral greys. Diplomatic colours are
    // supplied separately and never pass through this transform.
    const light = red * .25 + green * .65 + blue * .10;
    const spread = Math.max(red, green, blue) - Math.min(red, green, blue);
    const saturation = 1 + Math.min(2.48, .191 / (.024 + spread));
    const ink = (v: number) => Math.min(1, Math.max(0, light + (v - light) * saturation));
    colors[offset] = ink(red);
    colors[offset + 1] = ink(green);
    colors[offset + 2] = ink(blue);
    colors[offset + 3] = 1;
  }
  return colors;
}

function parseHexColor(color: string): [number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  if (!match) return [0.45, 0.52, 0.48];
  const value = Number.parseInt(match[1], 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}
