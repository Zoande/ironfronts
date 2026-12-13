/** Shared zoom fade for GPU and Canvas2D army markers. */
export const ARMY_MARKER_HIDDEN_ALTITUDE = 100;
export const ARMY_MARKER_FADE_ALTITUDE = 200;

export function armyMarkerOpacity(altitude: number): number {
  const progress = Math.max(0, Math.min(1,
    (altitude - ARMY_MARKER_HIDDEN_ALTITUDE) / (ARMY_MARKER_FADE_ALTITUDE - ARMY_MARKER_HIDDEN_ALTITUDE),
  ));
  return progress * progress * (3 - 2 * progress);
}

export function counterScale(distance: number): number {
  const t = Math.min(1, Math.max(0, (distance-1190)/(4650-1190)));
  return 1.04-.167*t*t*(3-2*t);
}
export function selectedLift(distance: number): number {
  return 24.75*counterScale(distance)+12;
}
