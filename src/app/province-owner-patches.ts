/**
 * Track authoritative province owner changes without allocating and scanning
 * the complete 3,303-province table on every unrelated WebSocket delta.
 * This relies on replica-store's immutable structural sharing: the owner map
 * keeps its identity until a capture/removal changes at least one entry.
 */
export function createProvinceOwnerPatchCollector() {
  let lastReference: Readonly<Record<number, number>> | undefined;
  const lastValues = new Map<number, number>();

  return function changedOwners(current: Readonly<Record<string, number>>): Array<{ provinceId: number; countryId: number }> {
    if (current === lastReference) return [];
    lastReference = current;
    const changes: Array<{ provinceId: number; countryId: number }> = [];
    for (const [key, countryId] of Object.entries(current)) {
      const provinceId = Number(key);
      if (lastValues.get(provinceId) === countryId) continue;
      lastValues.set(provinceId, countryId);
      changes.push({ provinceId, countryId });
    }
    return changes;
  };
}
