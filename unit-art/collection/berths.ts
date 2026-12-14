/** Waterline is local y=0. The quay lies on the +X side. Leave the
 * central opening and turning space free at every refit. Index zero is a
 * generic coastal lighter for transfers without a disclosed level. */
const carriers = [
  { length: 19.2, beam: 5.38, deck: 1.26 },
  { length: 19.9, beam: 5.28, deck: 1.51 },
  { length: 20.86, beam: 5.45, deck: 1.64 },
  { length: 22.75, beam: 5.73, deck: 1.79 },
  { length: 24.36, beam: 5.97, deck: 1.91 },
  { length: 26.44, beam: 6.26, deck: 2.04 },
] as const;
export const transportSize = (level: number) => carriers[level] ?? carriers[0];
export const LANDING_HALF = 3.98;
export const STOW_X = .637;
