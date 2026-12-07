import type { GameState } from './game-state';

/** Buildings remain with the province. The former owner's orders do not. */
export function transferProvinceOwnership(state: GameState, provinceId: number, countryId: number): void {
  state.provinceOwners[provinceId] = countryId;
  delete state.productionQueues[provinceId];
  delete state.constructionQueues[provinceId];
  delete state.rallyPoints[provinceId];
}
