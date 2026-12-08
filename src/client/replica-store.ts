import type { PlayerProjection, ProjectionDelta } from '@ironfronts/protocol';

const COLLECTIONS = [
  'countries', 'provinceOwners', 'provinceBuildings', 'provinceBuildingCounts', 'provinceActions', 'productionQueues',
  'constructionQueues', 'provinceEconomies', 'rallyPoints', 'armies', 'relations', 'marketOrders',
] as const;

/**
 * Apply one authoritative incremental update without cloning the entire world.
 *
 * The old structuredClone(state) copied all 3,303+ province records, countries,
 * armies, economy queues, etc. on every WebSocket delta even when only a clock
 * or one army changed. This does an immutable shallow root copy, then clones
 * ONLY collection dictionaries with upserts or removals. Unchanged projections
 * are intentionally shared and must be treated as read-only by consumers.
 */
export function applyDelta(state: PlayerProjection, delta: ProjectionDelta): PlayerProjection {
  const next = { ...state, ...delta.changed } as PlayerProjection;
  const collections = next as unknown as Record<string, unknown>;
  for (const key of COLLECTIONS) {
    const upserts = delta.upserts[key];
    const removals = delta.removals[key];
    if ((!upserts || Object.keys(upserts).length === 0) && !removals?.length) continue;
    const current = collections[key] as Record<string, unknown> | undefined;
    const target = { ...(current ?? {}) };
    if (upserts) Object.assign(target, upserts);
    for (const id of removals ?? []) delete target[id];
    collections[key] = target;
  }
  return next;
}
