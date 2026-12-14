/** Display-referred swatches. The material travels on each triangle so the
 * same meshes can be used in the map, the preview window and the sun pass. */
export const scenerySwatches = {
  render: 0xe9ce9d, roof: 0xad4824, trim: 0xf6e2b9, stone: 0x9b896f,
  brick: 0xad6040, slate: 0x48515a, glass: 0x20343b, shutter: 0x34615b,
  oak: 0x845431, wood: 0x5b3924, iron: 0x3f4440, copper: 0x4d8075,
  brass: 0xe7a834, red: 0xad3524, coal: 0x282926, ivory: 0xf0e3c9,
  window: 0x25363b, tile: 0xbf552e, fence: 0xb19a71, straw: 0xd5a657,
  zinc: 0x818e8d, concrete: 0xa39e8d, canvas: 0x807d4b, paving: 0xbba888,
  leaves: 0x4c6731, needle: 0x375844, lightLeaf: 0x77873b, bluePine: 0x406951,
  olive: 0x78844b, yellowLeaf: 0xb49536, moss: 0x6a783a, bark: 0x674832,
  chalk: 0xc3b89e, granite: 0x716b64, undergrowth: 0x506134, flower: 0xe36e65,
  sand: 0xdbc187, dirt: 0xa58355, turf: 0x92944c, road: 0x545450,
  lamp: 0xffc267, clock: 0xf3e7c2, deepGlass: 0x304550, water: 0x378384,
  ochre: 0xd68d1d, line: 0xf2dda0, sunbleached: 0xc9bb94, tar: 0x30353b,
  pennant: 0xc33c28, cable: 0x343a3a, seat: 0x543b32, khaki: 0x8a8550,
  frond: 0x42633c, clay: 0xb98c66, eave: 0x6e3522, plaster: 0xf2dbae,
  shadow: 0x605944, rubber: 0x242522, block: 0x857a66, rope: 0xcca466, verge: 0x9ca85e,
} as const;
export const M = Object.fromEntries(Object.keys(scenerySwatches).map((name, id) => [name, id])) as Record<keyof typeof scenerySwatches, number>;
const triples = Object.values(scenerySwatches).map(hex => [16, 8, 0].map(k => (((hex >> k) & 255) / 255).toFixed(4)));
export const sceneryPalette = /* wgsl */ `
const paint = array<vec3f, ${triples.length}>(
  ${triples.map(rgb => 'vec3f(' + rgb.join(', ') + ')').join(',\n  ')}
);
`;
