import { expect, test } from 'vitest';
// The map compiler runs these modules directly as JavaScript.
import { buildVisualRiverField } from '../../scripts/world/visual-rivers.mjs';

test('authored rivers stay visual and respect bounded edges and open water', () => {
  const width = 32, height = 16;
  const provinceIds = new Uint16Array(width * height).fill(1);
  const x = 1, row = 10, inlet = row * width + x;
  provinceIds[inlet] = 0;
  const result = buildVisualRiverField({
    width, height, worldWidth: width, worldHeight: height, provinceIds,
    movementMask: new Uint8Array(provinceIds.length), networkData: { nodes: [] },
    connectionData: { segments: [] }, inferChannels: false, wrapX: false,
    authoredRivers: [{ id: 'shore-river', kind: 'river', points: [[x, 0], [x, 15]] }],
  });
  expect(result.report.authoredRiverPixels).toBeGreaterThan(0);
  expect(result.mask[4 * width + x]).toBe(255);
  expect(result.mask[inlet]).toBe(0);
  expect(result.mask[4 * width + width - 1]).toBe(0);
  expect(provinceIds[4 * width + x]).toBe(1);
});
