import { emptyStockpile, RESOURCE_KEYS, type CountryState, type GameState, type ResourceKey } from '../game-state';

const STORAGE_HOURS = 78;
export const MINIMUM_STOCKPILE_CAP = 50_000;

export function stockpileCapDay(state: GameState): number {
  return Math.floor((state.clock.gameTimeHours + 1e-9) / 24);
}

/** Domestic output expands storage above a guaranteed national allowance. */
export function refreshStockpileCaps(state: GameState, speed: number, clamp = true): void {
  if (!state.economyEnabled) return;
  // Retain the old save-compatible daily refresh marker, never its world average.
  state.stockpileCapBaseline = { day: stockpileCapDay(state), average: emptyStockpile() };
  for (const country of Object.values(state.countries)) {
    const cap = country.stockpileCap ??= emptyStockpile();
    for (const resource of RESOURCE_KEYS) {
      cap[resource] = Math.max(MINIMUM_STOCKPILE_CAP, country.income[resource] * STORAGE_HOURS * speed);
    }
    if (clamp) clampStockpile(country);
  }
}

export function clampStockpile(country: CountryState): void {
  if (!country.stockpileCap) return;
  for (const resource of RESOURCE_KEYS) {
    country.stockpile[resource] = Math.min(country.stockpile[resource], spendableStorage(country, resource));
  }
}

function spendableStorage(country: CountryState, resource: ResourceKey): number {
  return Math.max(0, (country.stockpileCap?.[resource] ?? Infinity) - (country.marketReserved?.[resource] ?? 0));
}

export function stockpileRoom(country: CountryState, resource: ResourceKey): number {
  return Math.max(0, spendableStorage(country, resource) - country.stockpile[resource]);
}

export function fitsStockpile(country: CountryState, resource: ResourceKey, increase: number): boolean {
  return country.stockpile[resource] + increase <= spendableStorage(country, resource) + 1e-9;
}
