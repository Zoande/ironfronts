import type { PlayerProjection, ProjectionDelta } from '@ironfronts/protocol';

const COLLECTIONS = [
  'countries', 'provinceOwners', 'provinceBuildings', 'productionQueues',
  'constructionQueues', 'provinceEconomies', 'provinceActions', 'rallyPoints', 'armies', 'relations',
] as const;

function same(a: unknown, b: unknown): boolean {
  // 3,303+ province owners and many other projection fields are primitives.
  // Avoid two JSON serializations for each unchanged id on every server tick
  // and for every connected player. Fall back to deep equality for objects.
  if (a === b) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function diffProjection(previous: PlayerProjection, next: PlayerProjection): ProjectionDelta | null {
  const delta: ProjectionDelta = { changed: {}, upserts: {}, removals: {}, redactions: [] };
  if (previous.simulationTick !== next.simulationTick) delta.changed.simulationTick = next.simulationTick;
  if (previous.simulationTick !== next.simulationTick || previous.timeline?.speed !== next.timeline?.speed
    || !same(previous.timeline?.speeds, next.timeline?.speeds)
    || previous.timeline?.generation !== next.timeline?.generation) {
    delta.changed.timeline = next.timeline;
  }
  if (!same(previous.ownCountry, next.ownCountry)) delta.changed.ownCountry = next.ownCountry;
  if (!same(previous.weather, next.weather)) delta.changed.weather = next.weather;
  if (!same(previous.diplomacy, next.diplomacy)) delta.changed.diplomacy = next.diplomacy;
  for (const key of COLLECTIONS) {
    const before = (previous[key] ?? {}) as Record<string, unknown>;
    const after = (next[key] ?? {}) as Record<string, unknown>;
    const upserts: Record<string, unknown> = {};
    const removals: string[] = [];
    for (const [id, value] of Object.entries(after)) {
      if (!(id in before) || !same(before[id], value)) upserts[id] = value;
    }
    for (const id of Object.keys(before)) {
      if (!(id in after)) {
        removals.push(id);
        if (key === 'armies' || key === 'provinceEconomies') delta.redactions.push(`${key}.${id}`);
      }
    }
    if (Object.keys(upserts).length) delta.upserts[key] = upserts;
    if (removals.length) delta.removals[key] = removals;
  }
  return Object.keys(delta.changed).length || Object.keys(delta.upserts).length || Object.keys(delta.removals).length
    ? delta : null;
}
