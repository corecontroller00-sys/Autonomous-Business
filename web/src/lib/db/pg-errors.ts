/**
 * Extract the SQLSTATE code from a caught DB error. drizzle-orm ≥0.44 wraps
 * driver errors in DrizzleQueryError with the PostgresError on `cause`.
 */
export function pgErrorCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const direct = (err as { code?: unknown }).code;
  if (typeof direct === 'string') return direct;
  const cause = (err as { cause?: unknown }).cause;
  if (typeof cause === 'object' && cause !== null) {
    const nested = (cause as { code?: unknown }).code;
    if (typeof nested === 'string') return nested;
  }
  return undefined;
}

/** Postgres unique_violation (SQLSTATE 23505) check for caught errors. */
export function isUniqueViolation(err: unknown): boolean {
  return pgErrorCode(err) === '23505';
}

/** Postgres foreign_key_violation (SQLSTATE 23503) check for caught errors. */
export function isForeignKeyViolation(err: unknown): boolean {
  return pgErrorCode(err) === '23503';
}
