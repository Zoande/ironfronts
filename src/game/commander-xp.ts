import type { GameState } from './game-state';

const XP = { capture: 25, kill: 5, construction: 2, training: 1 } as const;

export function awardCommanderXp(state: GameState, countryId: number, event: keyof typeof XP, count = 1): void {
  const country = state.countries[countryId];
  if (state.mode !== 'campaign' || country?.controller !== 'player') return;
  country.commanderXp = (country.commanderXp ?? 0) + XP[event] * count;
}
