/** Shared services must reject unusable deployment secrets before listening. */
export function serviceSecret(name: string, fallback: string): string {
  const value = process.env[name] ?? fallback;
  const trimmed = value.trim();
  if (process.env.NODE_ENV === 'production' && (
    trimmed === fallback || trimmed.length === 0 || trimmed.startsWith('replace-with-') || /^<.*>$/.test(trimmed)
    || Buffer.byteLength(trimmed, 'utf8') < 32
  )) {
    throw new Error(`${name} must be a non-placeholder secret of at least 32 bytes in production.`);
  }
  return value;
}
