/** Convert a simulation combat-hour rate to damage per real minute. */
export function damagePerMinute(damagePerGameHour: number, combatSpeed: number): number {
  return damagePerGameHour * combatSpeed / 60;
}

/** Compact per-minute rates for combat panels and tooltips. */
export function formatDamageRate(value: number): string {
  if (!Number.isFinite(value)) return '--';
  if (value <= 0) return '0';
  if (value < 0.001) return '<0.001';
  if (value < 1) return String(Number(value.toFixed(value < 0.1 ? 3 : 2)));
  for (const [scale,suffix] of [[1e12,'T'],[1e9,'B'],[1e6,'M'],[1e3,'K']] as const) {
    if (value < scale * .9995) continue;
    const scaled = value / scale;
    return `${scaled < 10 ? scaled.toFixed(1).replace(/\.0$/, '') : Math.round(scaled)}${suffix}`;
  }
  return value < 10 ? value.toFixed(1) : String(Math.round(value));
}
