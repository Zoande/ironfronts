import { clamp, wrap } from './raster.mjs';

// Visual-only rivers are implicit narrow gaps in the province topology rather
// than authored movement-graph entities. Keep them readable without granting
// movement semantics or widening broad ocean/lake coastlines.
export const MINIMUM_VISUAL_RIVER_WIDTH = 7.6;
export const VISUAL_RIVER_THRESHOLD = 0.45;
const MINIMUM_COMPONENT_PIXELS = 5;
const UPLAND_SHORE_ELEVATION = 8;
const MAXIMUM_UPLAND_GAP_AREA = 1_000;
const GRAPH_EXCLUSION_RADIUS_PIXELS = 2;
const CANAL_EXCLUSION_HALF_WIDTH = 12;
const CANAL_NAMES = new Set(['Kiel Canal', 'Suez Channel']);
const BANK_DIRECTIONS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];
const NEIGHBORS = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0],           [1, 0],
  [-1, 1],  [0, 1],  [1, 1],
];
const CARDINALS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

function nearestLand(provinceIds, width, height, x, y, dx, dy, maxSteps) {
  for (let step = 1; step <= maxSteps; step += 1) {
    const py = y + dy * step;
    if (py < 0 || py >= height) return 0;
    const px = wrap(x + dx * step, width);
    if (provinceIds[py * width + px] !== 0) return step;
  }
  return 0;
}

function markPixelCircle(field, width, height, cx, cy, radiusPixels) {
  const radiusSquared = radiusPixels * radiusPixels;
  const radius = Math.ceil(radiusPixels);
  for (let oy = -radius; oy <= radius; oy += 1) {
    const y = cy + oy;
    if (y < 0 || y >= height) continue;
    for (let ox = -radius; ox <= radius; ox += 1) {
      if (ox * ox + oy * oy > radiusSquared) continue;
      field[y * width + wrap(cx + ox, width)] = 255;
    }
  }
}

function addGraphExclusions({ exclusion, movementMask, networkData, connectionData, width, height, worldWidth, worldHeight }) {
  const movementSeeds = [];
  for (let index = 0; index < movementMask.length; index += 1) {
    if (movementMask[index] === 0) continue;
    exclusion[index] = 255;
    movementSeeds.push(index);
  }
  for (const index of movementSeeds) {
    const x = index % width;
    const y = Math.floor(index / width);
    markPixelCircle(exclusion, width, height, x, y, GRAPH_EXCLUSION_RADIUS_PIXELS);
  }

  const nodes = networkData.nodes;
  const canalNodeIds = new Set(nodes.filter((node) => node.kind === 'sea_point' && CANAL_NAMES.has(node.location_name ?? '')).map((node) => node.node_id));
  const pixelWidth = worldWidth / width;
  const pixelHeight = worldHeight / height;
  const canalRadiusPixels = CANAL_EXCLUSION_HALF_WIDTH / ((pixelWidth + pixelHeight) * 0.5);
  const sampleSpacing = Math.max(1.5, Math.min(pixelWidth, pixelHeight) * 0.55);

  for (const edge of connectionData.segments) {
    if (edge.medium !== 'sea' || (!canalNodeIds.has(edge.node_a) && !canalNodeIds.has(edge.node_b))) continue;
    const a = nodes[edge.node_a];
    const b = nodes[edge.node_b];
    if (!a || !b || a.kind !== 'sea_point' || b.kind !== 'sea_point') continue;
    let bx = b.x;
    const halfWorld = worldWidth * 0.5;
    if (bx - a.x > halfWorld) bx -= worldWidth;
    if (bx - a.x < -halfWorld) bx += worldWidth;
    const dx = bx - a.x;
    const dz = b.y - a.y;
    const length = Math.hypot(dx, dz);
    const segments = Math.max(1, Math.ceil(length / sampleSpacing));
    for (let step = 0; step <= segments; step += 1) {
      const t = step / segments;
      const worldX = a.x + dx * t;
      const worldY = a.y + dz * t;
      const px = wrap(Math.floor(worldX / worldWidth * width), width);
      const py = clamp(Math.floor(worldY / worldHeight * height), 0, height - 1);
      markPixelCircle(exclusion, width, height, px, py, canalRadiusPixels);
    }
  }
}

function findBoundaryWater(provinceIds, candidate, movementMask, width, height, wrapX) {
  const connected = new Uint8Array(provinceIds.length);
  const queue = new Uint32Array(provinceIds.length);
  let length = 0;
  const visit = (index) => {
    if (connected[index] || provinceIds[index] !== 0 || candidate[index] || movementMask[index]) return;
    connected[index] = 1;
    queue[length++] = index;
  };
  for (let x = 0; x < width; x += 1) {
    visit(x);
    visit((height - 1) * width + x);
  }
  if (!wrapX) {
    for (let y = 1; y < height - 1; y += 1) {
      visit(y * width);
      visit(y * width + width - 1);
    }
  }
  for (let cursor = 0; cursor < length; cursor += 1) {
    const index = queue[cursor];
    const x = index % width;
    if (x > 0) visit(index - 1);
    else if (wrapX) visit(index + width - 1);
    if (x < width - 1) visit(index + 1);
    else if (wrapX) visit(index - width + 1);
    if (index >= width) visit(index - width);
    if (index + width < connected.length) visit(index + width);
  }
  return connected;
}

function hasUplandShore(x, y, width, height, wrapX, terrain) {
  const centerX = Math.floor((x + 0.5) * terrain.width / width);
  const centerY = Math.floor((y + 0.5) * terrain.height / height);
  for (let dy = -2; dy <= 2; dy += 1) {
    const sy = centerY + dy;
    if (sy < 0 || sy >= terrain.height) continue;
    for (let dx = -2; dx <= 2; dx += 1) {
      const sx = centerX + dx;
      if (!wrapX && (sx < 0 || sx >= terrain.width)) continue;
      if (terrain.heights[sy * terrain.width + wrap(sx, terrain.width)] >= UPLAND_SHORE_ELEVATION) return true;
    }
  }
  return false;
}

function joinUplandWaterGaps({
  provinceIds, movementMask, candidate, boundaryWater, width, height, wrapX, terrain, texelArea,
}) {
  const visited = new Uint8Array(provinceIds.length);
  const maximumPixels = Math.floor(MAXIMUM_UPLAND_GAP_AREA / texelArea);
  const queue = [];
  let joinedGaps = 0;
  let joinedPixels = 0;
  const at = (x, y) => y >= 0 && y < height && (wrapX || x >= 0 && x < width) ? y * width + wrap(x, width) : -1;
  const stillWater = (index) => provinceIds[index] === 0 && !candidate[index] && !movementMask[index];

  function joinGap(start) {
    queue.length = 0;
    queue.push(start);
    visited[start] = 1;
    let coastal = false;
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const index = queue[cursor];
      const x = index % width;
      const y = Math.floor(index / width);
      for (const [dx, dy] of CARDINALS) {
        const next = at(x + dx, y + dy);
        if (!stillWater(next)) continue;
        if (boundaryWater[next]) {
          coastal = true;
        } else if (!visited[next]) {
          visited[next] = 1;
          queue.push(next);
        }
      }
    }
    if (coastal || queue.length > maximumPixels) return;
    for (const index of queue) candidate[index] = 1;
    joinedGaps += 1;
    joinedPixels += queue.length;
  }

  for (let index = 0; index < candidate.length; index += 1) {
    if (!candidate[index] || visited[index]) continue;
    const x = index % width;
    const y = Math.floor(index / width);
    if (!hasUplandShore(x, y, width, height, wrapX, terrain)) continue;
    for (const [dx, dy] of CARDINALS) {
      const next = at(x + dx, y + dy);
      if (stillWater(next) && !boundaryWater[next] && !visited[next]) joinGap(next);
    }
  }
  return { joinedGaps, joinedPixels };
}

function classifyComponents(candidate, expansion, provinceIds, width, height, wrapX, boundaryWater, terrain) {
  const visited = new Uint8Array(candidate.length);
  const queue = [];
  let keptComponents = 0;
  let removedComponents = 0;
  let removedPixels = 0;
  let openWaterComponents = 0;
  let openWaterPixels = 0;
  let retainedUplandComponents = 0;
  const at = (x, y) => y >= 0 && y < height && (wrapX || x >= 0 && x < width) ? y * width + wrap(x, width) : -1;
  const open = (index) => provinceIds[index] === 0 && !candidate[index];

  for (let start = 0; start < candidate.length; start += 1) {
    if (!candidate[start] || visited[start]) continue;
    queue.length = 0;
    queue.push(start);
    visited[start] = 1;
    let openFlanks = 0;
    let coastalFlanks = 0;
    let uplandFlanks = 0;
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const index = queue[cursor];
      const x = index % width;
      const y = Math.floor(index / width);
      // If open water runs along most of a component, this is a narrow part
      // of a bay or lake. A river that merely touches one at its end survives.
      if (boundaryWater) {
        let openFlank = false;
        let coastalFlank = false;
        for (const [dx, dy] of NEIGHBORS) {
          const adjacent = at(x + dx, y + dy);
          const farther = at(x + 2 * dx, y + 2 * dy);
          if (!open(adjacent) || !open(farther)) continue;
          openFlank = true;
          coastalFlank ||= Boolean(boundaryWater[adjacent]);
        }
        openFlanks += Number(openFlank);
        coastalFlanks += Number(coastalFlank);
        if (openFlank && !coastalFlank && hasUplandShore(x, y, width, height, wrapX, terrain)) uplandFlanks += 1;
      }
      for (const [dx, dy] of NEIGHBORS) {
        const ny = y + dy;
        if (ny < 0 || ny >= height || (!wrapX && (x + dx < 0 || x + dx >= width))) continue;
        const nx = wrap(x + dx, width);
        const next = ny * width + nx;
        if (!candidate[next] || visited[next]) continue;
        visited[next] = 1;
        queue.push(next);
      }
    }

    const broadFlanks = openFlanks >= 4 && openFlanks / queue.length >= 0.6;
    const uplandWater = broadFlanks && uplandFlanks > 0 && coastalFlanks === 0;
    const openWater = broadFlanks && !uplandWater;
    if (queue.length >= MINIMUM_COMPONENT_PIXELS && !openWater) {
      keptComponents += 1;
      retainedUplandComponents += Number(uplandWater);
      continue;
    }
    if (openWater) {
      openWaterComponents += 1;
      openWaterPixels += queue.length;
    } else {
      removedComponents += 1;
      removedPixels += queue.length;
    }
    for (const index of queue) {
      candidate[index] = 0;
      expansion[index] = 0;
    }
  }
  return { keptComponents, removedComponents, removedPixels, openWaterComponents, openWaterPixels, retainedUplandComponents };
}

function neighborMaskValue(expansionWorld, stepWorld) {
  if (expansionWorld <= 0) return 0;
  // The source land/water contour lies halfway between pixel centers. Solve
  // for the neighboring land sample value that moves a 0.45 filtered-mask
  // contour outward by exactly expansionWorld, without a second dilation row.
  const desired = 0.5 + expansionWorld / stepWorld;
  if (desired <= 1) return clamp(1 + (VISUAL_RIVER_THRESHOLD - 1) / Math.max(0.5001, desired), 0, 1);
  return clamp(VISUAL_RIVER_THRESHOLD / Math.max(0.0001, 2 - desired), 0, 1);
}

function paintAuthoredRivers(rivers, field, provinceIds, exclusion, width, height, worldWidth, worldHeight, wrapX, radius) {
  const dx = worldWidth / width, dy = worldHeight / height;
  const cols = Math.ceil(radius / dx), rows = Math.ceil(radius / dy);
  let painted = 0;
  for (const river of rivers) {
    if (river.kind !== 'river') continue;
    if (!Array.isArray(river.points) || river.points.length < 2 || river.points.some(point =>
      !Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)
        || point[0] < 0 || point[1] < 0 || point[0] > worldWidth || point[1] > worldHeight)) {
      throw new Error('Invalid authored visual river ' + river.id);
    }
    for (let leg = 1; leg < river.points.length; leg++) {
      const [ax, ay] = river.points[leg - 1], [bx, by] = river.points[leg];
      let horizontal = bx - ax;
      if (wrapX && Math.abs(horizontal) > worldWidth / 2) horizontal -= Math.sign(horizontal) * worldWidth;
      const vertical = by - ay;
      const steps = Math.max(1, Math.ceil(Math.hypot(horizontal, vertical) / (Math.min(dx, dy) * 0.4)));
      for (let step = 0; step <= steps; step++) {
        const x = ax + horizontal * step / steps, y = ay + vertical * step / steps;
        const centerX = Math.floor(x / dx), centerY = Math.floor(y / dy);
        for (let row = Math.max(0, centerY - rows); row <= Math.min(height - 1, centerY + rows); row++) {
          for (let col = centerX - cols; col <= centerX + cols; col++) {
            if (!wrapX && (col < 0 || col >= width)) continue;
            const cell = row * width + wrap(col, width);
            if (!provinceIds[cell] || exclusion[cell] || field[cell] === 255) continue;
            if (Math.hypot((col + 0.5) * dx - x, (row + 0.5) * dy - y) > radius) continue;
            field[cell] = 255;
            painted++;
          }
        }
      }
    }
  }
  return painted;
}

export function buildVisualRiverField({
  provinceIds, movementMask, networkData, connectionData, width, height, worldWidth, worldHeight,
  wrapX = true, shorelineTerrain, inferChannels = true, authoredRivers = [],
}) {
  const started = performance.now();
  const pixelWidth = worldWidth / width;
  const pixelHeight = worldHeight / height;
  const averageTexelSize = (pixelWidth + pixelHeight) * 0.5;
  const candidate = new Uint8Array(provinceIds.length);
  const expansion = new Float32Array(provinceIds.length);
  const exclusion = new Uint8Array(provinceIds.length);
  addGraphExclusions({ exclusion, movementMask, networkData, connectionData, width, height, worldWidth, worldHeight });

  let rawCandidatePixels = 0;
  let minimumDetectedWidth = Infinity;
  let maximumDetectedWidth = 0;
  for (let y = 0; inferChannels && y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (provinceIds[index] !== 0 || exclusion[index]) continue;
      let sourceWidth = Infinity;
      for (const [dx, dy] of BANK_DIRECTIONS) {
        const stepWorld = Math.hypot(dx * pixelWidth, dy * pixelHeight);
        const maxSteps = Math.ceil(MINIMUM_VISUAL_RIVER_WIDTH / stepWorld) + 1;
        const positive = nearestLand(provinceIds, width, height, x, y, dx, dy, maxSteps);
        if (!positive) continue;
        const negative = nearestLand(provinceIds, width, height, x, y, -dx, -dy, maxSteps);
        if (!negative) continue;
        const widthWorld = (positive + negative - 1) * stepWorld;
        sourceWidth = Math.min(sourceWidth, widthWorld);
      }
      if (!Number.isFinite(sourceWidth) || sourceWidth >= MINIMUM_VISUAL_RIVER_WIDTH - 0.01) continue;
      candidate[index] = 1;
      expansion[index] = (MINIMUM_VISUAL_RIVER_WIDTH - sourceWidth) * 0.5;
      rawCandidatePixels += 1;
      minimumDetectedWidth = Math.min(minimumDetectedWidth, sourceWidth);
      maximumDetectedWidth = Math.max(maximumDetectedWidth, sourceWidth);
    }
  }

  const boundaryWater = shorelineTerrain && findBoundaryWater(provinceIds, candidate, movementMask, width, height, wrapX);
  const components = classifyComponents(candidate, expansion, provinceIds, width, height, wrapX, boundaryWater, shorelineTerrain);
  const uplandGaps = boundaryWater && joinUplandWaterGaps({
    provinceIds, movementMask, candidate, boundaryWater, width, height, wrapX,
    terrain: shorelineTerrain, texelArea: pixelWidth * pixelHeight,
  });
  const mask = new Uint8Array(provinceIds.length);
  const clearance = new Uint8Array(provinceIds.length);
  const authoredWidth = Math.max(3.2, Math.min(pixelWidth, pixelHeight) * 1.5);
  const authoredRiverPixels = paintAuthoredRivers(authoredRivers, mask, provinceIds, exclusion,
    width, height, worldWidth, worldHeight, wrapX, authoredWidth / 2);
  if (authoredRiverPixels) clearance.set(mask);
  let centerPixels = 0;
  let widenedLandPixels = 0;
  let maximumExpansion = 0;

  for (let index = 0; index < candidate.length; index += 1) {
    if (!candidate[index]) continue;
    centerPixels += 1;
    mask[index] = 255;
    clearance[index] = 255;
    maximumExpansion = Math.max(maximumExpansion, expansion[index]);
    const x = index % width;
    const y = Math.floor(index / width);
    for (const [dx, dy] of NEIGHBORS) {
      const ny = y + dy;
      if (ny < 0 || ny >= height || (!wrapX && (x + dx < 0 || x + dx >= width))) continue;
      const nx = wrap(x + dx, width);
      const neighbor = ny * width + nx;
      if (provinceIds[neighbor] === 0 || exclusion[neighbor]) continue;
      const stepWorld = Math.hypot(dx * pixelWidth, dy * pixelHeight);
      const value = Math.round(neighborMaskValue(expansion[index], stepWorld) * 255);
      if (value <= mask[neighbor]) continue;
      if (mask[neighbor] === 0 && value > 0) widenedLandPixels += 1;
      mask[neighbor] = value;
      // Any land cell whose filtered mask contributes to the widened channel
      // must stay clear of generated trees/buildings, even if its center falls
      // just outside the final shader cutoff.
      if (value > 0) clearance[neighbor] = 255;
    }
  }

  const effectivePixels = mask.reduce((count, value) => count + (value / 255 > VISUAL_RIVER_THRESHOLD ? 1 : 0), 0);
  return {
    mask,
    clearance,
    report: {
      source: inferChannels ? 'province-zero narrow-channel topology (no movement semantics)' : 'authored map water topology',
      method: !inferChannels ? 'authored river corridors' : shorelineTerrain
        ? 'opposing-bank channels with open-water flank classification' : 'opposing-bank minimum-width expansion',
      authoredRiverPixels,
      minimumRenderedWidth: inferChannels ? MINIMUM_VISUAL_RIVER_WIDTH : authoredWidth,
      shaderThreshold: VISUAL_RIVER_THRESHOLD,
      texelSize: averageTexelSize,
      minimumComponentPixels: MINIMUM_COMPONENT_PIXELS,
      rawCandidatePixels,
      centerPixels,
      effectivePixels,
      widenedLandPixels,
      graphExclusionPixels: exclusion.reduce((count, value) => count + (value > 0 ? 1 : 0), 0),
      keptComponents: components.keptComponents,
      removedSmallComponents: components.removedComponents,
      removedSmallPixels: components.removedPixels,
      openWaterComponents: components.openWaterComponents,
      openWaterPixels: components.openWaterPixels,
      retainedUplandComponents: components.retainedUplandComponents,
      joinedUplandGaps: uplandGaps?.joinedGaps ?? 0,
      joinedUplandPixels: uplandGaps?.joinedPixels ?? 0,
      detectedSourceWidthRange: rawCandidatePixels ? [minimumDetectedWidth, maximumDetectedWidth] : [0, 0],
      maximumBankExpansion: maximumExpansion,
      buildMilliseconds: performance.now() - started,
    },
    stats: {
      visualRiverComponents: components.keptComponents,
      visualRiverCenterPixels: centerPixels,
      visualRiverExpandedPixels: effectivePixels,
    },
  };
}
