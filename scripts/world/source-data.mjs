import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ID_HEIGHT, ID_WIDTH, WORLD_HEIGHT, WORLD_WIDTH } from './config.mjs';
import { clamp, wrap } from './raster.mjs';

export async function readMaterialJson(materialRoot, relativePath) {
  return JSON.parse(await readFile(path.join(materialRoot, relativePath), 'utf8'));
}

export function fillProvincePolygon(ids, points, encodedId) {
  const scaled = points.map(([x, y]) => [x * ID_WIDTH / WORLD_WIDTH, y * ID_HEIGHT / WORLD_HEIGHT]);
  let minY = ID_HEIGHT - 1;
  let maxY = 0;
  for (const [, y] of scaled) {
    minY = Math.min(minY, Math.floor(y));
    maxY = Math.max(maxY, Math.ceil(y));
  }
  minY = clamp(minY, 0, ID_HEIGHT - 1);
  maxY = clamp(maxY, 0, ID_HEIGHT - 1);

  for (let py = minY; py <= maxY; py += 1) {
    const scanY = py + 0.5;
    const intersections = [];
    for (let i = 0, j = scaled.length - 1; i < scaled.length; j = i, i += 1) {
      const [xi, yi] = scaled[i];
      const [xj, yj] = scaled[j];
      if ((yi > scanY) !== (yj > scanY)) {
        intersections.push(xi + (scanY - yi) * (xj - xi) / (yj - yi));
      }
    }
    intersections.sort((a, b) => a - b);
    for (let i = 0; i + 1 < intersections.length; i += 2) {
      const xStart = Math.ceil(intersections[i] - 0.5);
      const xEnd = Math.floor(intersections[i + 1] - 0.5);
      for (let px = xStart; px <= xEnd; px += 1) {
        ids[py * ID_WIDTH + wrap(px, ID_WIDTH)] = encodedId;
      }
    }
  }
}

// Mapmaker exports explicit outer and inner rings. Paint only the interior
// spans so a lake never erases a separately owned island inside it.
export function fillGeneratedPolygon(ids, { outer, holes }, encodedId) {
  const crossings = Array.from({ length: ID_HEIGHT }, () => []);
  const dx = WORLD_WIDTH / ID_WIDTH;
  const dy = WORLD_HEIGHT / ID_HEIGHT;
  for (const ring of [outer, ...holes]) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[(i + 1) % ring.length];
      if (ay === by) continue;
      const start = Math.max(0, Math.ceil(Math.min(ay, by) / dy - 0.5));
      const end = Math.min(ID_HEIGHT, Math.ceil(Math.max(ay, by) / dy - 0.5));
      for (let row = start; row < end; row++) {
        const y = (row + 0.5) * dy;
        crossings[row].push(ax + (y - ay) * (bx - ax) / (by - ay));
      }
    }
  }
  for (let row = 0; row < ID_HEIGHT; row++) {
    const x = crossings[row].sort((a, b) => a - b);
    if (x.length % 2 !== 0) throw new Error('Malformed generated rings for province ' + (encodedId - 1));
    for (let i = 0; i < x.length; i += 2) {
      const start = Math.max(0, Math.ceil(x[i] / dx - 0.5));
      const end = Math.min(ID_WIDTH, Math.ceil(x[i + 1] / dx - 0.5));
      for (let px = start; px < end; px++) {
        const cell = row * ID_WIDTH + px;
        if (ids[cell]) throw new Error('Generated province polygons overlap at raster cell ' + cell);
        ids[cell] = encodedId;
      }
    }
  }
}
