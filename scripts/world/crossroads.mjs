/** Connect a raised bridge to all the visible lanes that actually share
 * its node. Keep routes, the water field and their sampling immutable. */
import { unwrapNear } from '../infrastructure/common.mjs';

export const HALF_LANE = 2.38;
export const BRIDGE_WIDTH = 5.3;
const LANDING = 3.46;
const DESCENT = .19;

function neighboursAt(edge, lines) {
  return lines.filter(other => other !== edge && (edge.from === other.from || edge.from === other.to
    || edge.to === other.from || edge.to === other.to));
}

/** The rails on a fork must stop where they would cross the other deck.
 * Encode a two-bit gap mask per interval, shared by both render paths. */
function openings(span, path, neighbours, width) {
  const hidden = [];
  for (let i = span.from; i < span.to; i++) {
    const a = path[i], b = path[i+1];
    let mask = 0;
    for (const sign of [-1, 1]) {
      const rail = sign * (BRIDGE_WIDTH * .5 - .13);
      const x = .5 * (a.x + b.x + (a.nx + b.nx) * rail);
      const z = .5 * (a.z + b.z + (a.nz + b.nz) * rail);
      if (neighbours.some(points => {
        for (const p of points) {
          if (Math.abs(p.z-z) > 3.1 || Math.abs(p.deck-a.deck) > 1.16) continue;
          const threshold = p.span ? BRIDGE_WIDTH * .5 + .32 : HALF_LANE + .12;
          if ((unwrapNear(p.x,x,width)-x) ** 2 + (p.z-z) ** 2 < threshold ** 2) return true;
        }
        return false;
      })) mask |= sign < 0 ? 1 : 2;
    }
    a.gaps = mask;
    hidden.push(mask);
  }
  if (hidden.some(Boolean)) span.gaps = hidden;
}

export function tangent(nodes, j) {
  const p = nodes[j];
  let before = j, after = j;
  while (before && p.d - nodes[before].d < 4.1) before--;
  while (after + 1 < nodes.length && nodes[after].d - p.d < 4.1) after++;
  const dx = nodes[after].x - nodes[before].x;
  const dz = nodes[after].z - nodes[before].z;
  const length = Math.max(.001, Math.hypot(dx, dz));
  p.nx = -dz / length;
  p.nz = dx / length;
}

export function landings(edges, spans, plans, sample, width) {
  const levels = new Map(), adjacent = new Map(), near = new Set();
  const byId = new Map(edges.map(e => [e.id, e]));
  for (const span of spans) {
    const edge = byId.get(span.edge);
    const path = plans.get(edge.id);
    for (const [node, end, i] of [[edge.from, path[0], span.from], [edge.to, path.at(-1), span.to]]) {
      if (node == null) continue;
      const gap = Math.abs(path[i].d - end.d);
      const level = span.crest - Math.max(0, gap - LANDING) * DESCENT;
      if (gap > 25 || (level <= end.y && end.deck <= end.y)) continue;
      levels.set(node, Math.max(levels.get(node) ?? 0, end.y, level));
      const list = adjacent.get(node) ?? [];
      if (gap < LANDING * 2) list.push(span);
      adjacent.set(node, list);
    }
  }
  // Two viaducts dividing at a common landing use one continuous crown.
  for (const [node, touching] of adjacent) {
    if (!touching.length) continue;
    const crest = Math.max(levels.get(node), ...touching.map(s => s.crest));
    levels.set(node, crest);
    for (const span of touching) {
      const path = plans.get(span.edge);
      for (let i = span.from; i <= span.to; i++) path[i].deck = crest;
      span.crest = crest;
      near.add(span);
      for (const [end, direction] of [[span.from,-1], [span.to,1]]) {
        const d = path[end].d;
        for (let k=end+direction; path[k] && !path[k].span; k+=direction) {
          const p = path[k];
          const rise = crest - Math.abs(p.d-d)*DESCENT;
          if (rise < p.y) break;
          p.deck = Math.max(p.deck, rise);
        }
      }
    }
  }
  const visible = edges.filter(e => !e.dotted && (levels.has(e.from) || levels.has(e.to)));
  for (const edge of visible) {
    const path = plans.get(edge.id) ?? sample(edge);
    plans.set(edge.id, path);
    for (const [id, start, dir] of [[edge.from,0,1],[edge.to,path.length-1,-1]]) {
      if (!levels.has(id)) continue;
      const level = levels.get(id);
      for (let i = start; path[i]; i += dir) {
        const p = path[i];
        if (p.span) break;
        const d = Math.abs(p.d - path[start].d);
        const rise = level - Math.max(0,d-LANDING) * DESCENT;
        if (rise < p.y && d > LANDING) break;
        p.deck = Math.max(p.deck, rise);
      }
    }
  }
  for (const span of near) {
    const edge = byId.get(span.edge);
    const points = plans.get(span.edge);
    for (let i=span.from; i<=span.to; i++) tangent(points,i);
    const neighbours = neighboursAt(edge, visible).map(n => plans.get(n.id));
    if (neighbours.length) openings(span, points, neighbours, width);
  }
  return levels;
}

// A retaining skirt closes the raised platform on its exposed sides.
// Ground-level junctions use the same material across the whole meeting.
export function landingMesh(mesh, node, ground, level, top, stone) {
  const {x,z} = node;
  const slices = 20;
  const center = mesh.vertex(x, level + .149, z, 0, 1, 0, 0, 0, top);
  let prev;
  for (let i = 0; i <= slices; i++) {
    const phase = i / slices * Math.PI * 2;
    const dx = Math.cos(phase), dz = Math.sin(phase);
    const u = x + dx * LANDING, v = z + dz * LANDING;
    const h = Math.max(level, ground(u,v)) + .142;
    const surface = mesh.vertex(u,h,v,0,1,0,dx,dz,top);
    const rim = mesh.vertex(u,h-.037,v,dx,0,dz,LANDING*phase,0,stone);
    const foot = mesh.vertex(u,h-10.5,v,dx,0,dz,LANDING*phase,1,stone);
    if (prev) {
      mesh.quad(center, prev.surface, surface, center);
      mesh.quad(prev.rim, rim, foot, prev.foot);
    }
    prev={surface, rim, foot};
  }
}
