/**
 * Prisma compiles `mode: 'insensitive'` + `equals` into Postgres ILIKE, where `%` and `_`
 * act as wildcards. Escape them so the filter only matches the literal value.
 */
export function exactInsensitiveFilter(value: string): {
  equals: string;
  mode: 'insensitive';
} {
  return {
    equals: value.trim().replace(/[\\%_]/g, (char) => `\\${char}`),
    mode: 'insensitive',
  };
}

export function isExactInsensitiveMatch(
  stored: string | null | undefined,
  provided: string | null | undefined,
): boolean {
  const expected = (stored ?? '').trim().toLowerCase();
  const actual = (provided ?? '').trim().toLowerCase();
  return expected.length > 0 && expected === actual;
}
