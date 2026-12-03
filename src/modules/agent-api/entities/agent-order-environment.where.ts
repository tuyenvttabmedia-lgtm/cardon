import { Prisma } from '@prisma/client';

/**
 * Isolate sandbox vs live agent orders via `clientTrace.sandbox`.
 *
 * Live rows may be `{}` (legacy) or `{ sandbox: false }`.
 * Do NOT use bare `NOT { path equals true }` alone: on PostgreSQL a missing
 * key extracts as SQL NULL and `NOT (NULL = true)` drops the row
 * (prisma#7836 — same trap as EXCLUDE_ADMIN_TEST_ORDERS).
 */
export function agentOrderEnvironmentWhere(
  environment: 'SANDBOX' | 'PRODUCTION',
): Prisma.OrderWhereInput {
  if (environment === 'SANDBOX') {
    return { clientTrace: { path: ['sandbox'], equals: true } };
  }

  return {
    OR: [
      { clientTrace: { path: ['sandbox'], equals: Prisma.DbNull } },
      {
        NOT: {
          clientTrace: {
            path: ['sandbox'],
            equals: true,
          },
        },
      },
    ],
  };
}

/** Persist explicit false for new live orders so filters stay unambiguous. */
export function agentOrderClientTrace(isSandbox: boolean): {
  sandbox: boolean;
} {
  return { sandbox: isSandbox };
}
