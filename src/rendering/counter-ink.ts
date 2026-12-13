import catalogue from '../../material/metadata/army-counter-icons.json';

/** Optical silhouettes for a 22 px slot. Small cut-outs and profile cues
 * distinguish related families even when the map is viewed in greyscale.
 * The same masks are used by both renderers, including the numerals. */
const fighter = 'M12 1 Q14 2 14 8 L23 12 V15 L14 13 L13.5 18 L17 20 V22 L12 21 L7 22 V20 L10.5 18 L10 13 L1 15 V12 L10 8 Q10 2 12 1Z';
const twin = 'M12 1 L14 4 V8 L17 9 V6 H19 V10 L23 11 V14 L14 13 L13.5 19 L18 20 V22 H6 V20 L10.5 19 L10 13 L1 14 V11 L5 10 V6 H7 V9 L10 8 V4Z';
const helmet = 'M3 11 Q4 3 12 3 Q20 3 21 11 L23 12 V14 H1 V12Z';
const axle = 'M4 15H20L18 19H6Z M7 16V17.7H17V16Z';
export const silhouettes: Record<string, string> = {
  infantry: helmet + 'M6 15 H18 V17 L15 20 H9 L6 17Z',
  militia: 'M2 9Q1 3 10 4L20 7Q25 9 21 11H4Z M5 12H20L22 15H6Z M7 16H17L14 20H10Z',
  commandos: 'M12 1L15 9L23 10L17 15L19 23L12 18L5 23L7 15L1 10L9 9Z',
  'armored-car': 'M1 12L4 10H8L10 6H16L19 10H22V15H1Z M11 8L10 10H13V8Z M6 16m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0 M18 16m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
  'light-tank': 'M1 9L10 8L12 6H16L18 10H20L22 14H4L6 11H10V10H1Z' + axle,
  'medium-tank': 'M1 7H10L12 5H17L19 10H21L23 14H2L5 10H10V9H1Z M3 15H22L19 20H6Z M6 16.4L7 18H18L19 16.4Z',
  'heavy-tank': 'M.5 6H9V4H18L21 7V10H23V14H1V11L5 10H9V8H.5Z M1 15H23L21 21H3Z M4 17L5 19H8V17Z M10 17V19H14V17Z M16 17V19H19L20 17Z',
  artillery: 'M1 7L4 3L13 12H16L22 18L21 20L14 16H10Z M7 13m0 -3C1 10 0 21 7 21C14 21 14 10 7 10Z M7 14a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0 -3',
  'anti-air': 'M4 2L6 1L12 11H15L9 2L11 1L18 12L16 16H9L7 13L9 11Z M6 17H18L22 21H2Z',
  transport: 'M1 14H23L20 20H5Z M4 8H8V13H4Z M9 8H13V13H9Z M15 13V6H17V3H19V6H21V13Z',
  destroyer: 'M1 14L23 15L19 18H6Z M6 12H10V9H12V5H13V9H15V12H17V9H19V13H6Z',
  cruiser: 'M1 14H23L20 19H5Z M3 11H8V8H10V4H11V8H13V11H14V6H16V11H17V7H19V11H21V13H3Z',
  battleship: 'M.5 13H23.5L21 20H3Z M1 10H4V8H7V10H9V6H11V2H13V6H15V10H17V8H20V10H23V12H1Z',
  submarine: 'M1 14Q2 11 8 11V8H11V5H15V7H13V8H15V11H20L22 8H23V17H20V15Q17 18 7 18Q2 18 1 14Z',
  fighter, bomber: twin, 'light-fighter': fighter, 'medium-bomber': twin,
  'heavy-bomber': 'M12 1Q14 2 14 8H15V4H17V8H19V5H21V9L23 10V14H14L13.5 18L19 19V22H5V19L10.5 18L10 14H1V10L3 9V5H5V8H7V4H9V8H10Q10 2 12 1Z',
  'naval-bomber': 'M12 1L14 4V7L23 9V12H20V15H18V12H14L13 16L17 17V19H7V17L11 16L10 12H6V15H4V12H1V9L10 7V4Z M2 22L6 20L10 22L14 20L18 22L22 20V22L18 24L14 22L10 24L6 22L2 24Z',
  'airplane-truck': 'M1 14L4 9H8V16H1Z M10 6H23V16H10Z M3 17H8V20H3Z M15 17H21V20H15Z',
};

// Monoline figures on a 12 by 18 grid. The extra top flag and base make a
// single troop distinguishable from a divider at low render scales.
const figures = [
  'M6 1Q1 1 1 9T6 17T11 9T6 1Z', 'M2 5L6 1V17M2 17H10',
  'M1 5Q2 1 6 1Q11 1 11 6C11 10 2 13 1 17H11',
  'M1 2Q3 1 6 1C13 1 12 9 6 9H5M6 9C13 9 13 17 6 17Q2 17 1 15',
  'M9 17V1H8L1 11V12H11', 'M11 1H2L1 8Q3 7 6 7C13 7 13 17 6 17Q3 17 1 15',
  'M10 1C3 0 1 6 1 11C1 19 11 19 11 12C11 6 4 6 1 10',
  'M1 1H11L4 17', 'M6 1C0 1 0 9 6 9C12 9 12 1 6 1ZM6 9C-1 9 -1 17 6 17C13 17 13 9 6 9Z',
  'M2 17C9 18 11 12 11 7C11 -1 1 -1 1 6C1 12 8 12 11 8',
  'M1 5Q1 1 6 1C13 1 12 7 8 9Q6 10 6 12M6 16V17',
];

export const INK_TILE = 32;
export const FIGURE_START = catalogue.units.length;
export function counterAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = (FIGURE_START + figures.length) * INK_TILE;
  canvas.height = INK_TILE;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff5db';
  ctx.strokeStyle = '#fff8e4';
  ctx.lineWidth = 3.2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.scale(INK_TILE/24, INK_TILE/24);
  for (const id of catalogue.units) {
    ctx.fill(new Path2D(silhouettes[id]), 'evenodd');
    ctx.translate(24,0);
  }
  ctx.translate(6,3);
  for (const path of figures) {
    ctx.stroke(new Path2D(path));
    ctx.translate(24,0);
  }
  return canvas;
}
