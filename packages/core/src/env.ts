/**
 * Parse a boolean environment variable without JavaScript's truthiness trap.
 *
 * `Boolean("false")` and Zod's `z.coerce.boolean()` both treat any non-empty
 * string as true, so `DATABASE_CA_REQUIRED=false` would incorrectly enable
 * the flag. This helper accepts the usual spellings and falls back to
 * `defaultValue` when the variable is unset or blank.
 */
export function parseEnvBoolean(value: unknown, defaultValue: boolean): boolean {
  if (value === undefined || value === null) return defaultValue;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
    throw new Error(`Invalid boolean environment value: ${String(value)}`);
  }

  const normalized = String(value).trim().toLowerCase();
  if (normalized === '') return defaultValue;
  if (normalized === 'true' || normalized === '1' || normalized === 'yes' || normalized === 'on') return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === 'off') return false;
  throw new Error(`Invalid boolean environment value: ${String(value)}`);
}
