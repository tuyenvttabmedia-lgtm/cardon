/**
 * Read-only overview for the tra soát / khiếu nại admin page.
 * Pure compute: no DB, no money-path side effects.
 */

/** Cases that count as a real complaint (draft = not filed yet, cancelled = withdrawn internally). */
export const COMPLAINT_EXCLUDED_STATUSES = ['DRAFT', 'CANCELLED'] as const;
export const ACTIVE_CASE_STATUSES = [
  'OPEN',
  'WAITING_DOCUMENTS',
  'READY_FOR_SEND',
  'SENT',
  'WAITING_RESPONSE',
] as const;

export type StatsPaidGroup = { gateway: string; count: number; amount: number };

export type StatsCaseRow = {
  status: string;
  outcome: string | null;
  channel: string;
  requestType: string;
  dueAt: Date | null;
  openedAt: Date | null;
  completedAt: Date | null;
  caseOrders: Array<{ orderId: string; gateway: string; amount: number }>;
};

export type StatsActiveRow = { status: string; dueAt: Date | null };

export type RatioRow = { key: string; paidOrders: number; complaintOrders: number; ratePercent: number | null };

export type InvestigationStats = {
  range: { days: number; from: string | null; to: string };
  paid: { orders: number; amount: number };
  complaints: {
    cases: number;
    orders: number;
    amount: number;
    draftCases: number;
    cancelledCases: number;
    /** complaint orders / paid orders, percent. null when no paid orders. */
    orderRatePercent: number | null;
    /** complaint amount / paid amount, percent. */
    amountRatePercent: number | null;
    byGateway: RatioRow[];
    byChannel: Array<{ key: string; count: number }>;
    byRequestType: Array<{ key: string; count: number }>;
    byOutcome: Array<{ key: string; count: number }>;
  };
  workload: {
    active: number;
    overdue: number;
    dueWithin3Days: number;
    byStatus: Array<{ key: string; count: number }>;
  };
  resolution: {
    completedCases: number;
    avgResolutionDays: number | null;
  };
};

function pct(num: number, den: number): number | null {
  if (den <= 0) return null;
  return Math.round((num / den) * 10000) / 100;
}

function tally(values: string[]): Array<{ key: string; count: number }> {
  const map = new Map<string, number>();
  for (const v of values) map.set(v, (map.get(v) ?? 0) + 1);
  return [...map.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export function computeInvestigationStats(input: {
  now: Date;
  days: number;
  from: Date | null;
  paidByGateway: StatsPaidGroup[];
  cases: StatsCaseRow[];
  activeCases: StatsActiveRow[];
}): InvestigationStats {
  const { now, paidByGateway, cases, activeCases } = input;
  const excluded = new Set<string>(COMPLAINT_EXCLUDED_STATUSES);

  const paidOrders = paidByGateway.reduce((s, g) => s + g.count, 0);
  const paidAmount = paidByGateway.reduce((s, g) => s + g.amount, 0);

  const real = cases.filter((c) => !excluded.has(c.status));
  const complaintOrderIds = new Set<string>();
  const gatewayOrders = new Map<string, Set<string>>();
  let complaintAmount = 0;
  const seenAmountOrder = new Set<string>();
  for (const c of real) {
    for (const co of c.caseOrders) {
      complaintOrderIds.add(co.orderId);
      if (!gatewayOrders.has(co.gateway)) gatewayOrders.set(co.gateway, new Set());
      gatewayOrders.get(co.gateway)!.add(co.orderId);
      if (!seenAmountOrder.has(co.orderId)) {
        seenAmountOrder.add(co.orderId);
        complaintAmount += co.amount;
      }
    }
  }

  const gateways = new Set<string>([...paidByGateway.map((g) => g.gateway), ...gatewayOrders.keys()]);
  const byGateway: RatioRow[] = [...gateways]
    .map((gw) => {
      const paid = paidByGateway.find((g) => g.gateway === gw)?.count ?? 0;
      const complaint = gatewayOrders.get(gw)?.size ?? 0;
      return { key: gw, paidOrders: paid, complaintOrders: complaint, ratePercent: pct(complaint, paid) };
    })
    .sort((a, b) => b.paidOrders - a.paidOrders);

  const completed = real.filter((c) => c.status === 'COMPLETED');
  const durations = completed
    .filter((c) => c.openedAt && c.completedAt)
    .map((c) => (c.completedAt!.getTime() - c.openedAt!.getTime()) / 86_400_000)
    .filter((d) => d >= 0);
  const avgResolutionDays =
    durations.length > 0
      ? Math.round((durations.reduce((a, b) => a + b, 0) / durations.length) * 10) / 10
      : null;

  const soon = now.getTime() + 3 * 86_400_000;
  const overdue = activeCases.filter((c) => c.dueAt && c.dueAt.getTime() < now.getTime()).length;
  const dueWithin3Days = activeCases.filter(
    (c) => c.dueAt && c.dueAt.getTime() >= now.getTime() && c.dueAt.getTime() <= soon,
  ).length;

  return {
    range: { days: input.days, from: input.from ? input.from.toISOString() : null, to: now.toISOString() },
    paid: { orders: paidOrders, amount: paidAmount },
    complaints: {
      cases: real.length,
      orders: complaintOrderIds.size,
      amount: complaintAmount,
      draftCases: cases.filter((c) => c.status === 'DRAFT').length,
      cancelledCases: cases.filter((c) => c.status === 'CANCELLED').length,
      orderRatePercent: pct(complaintOrderIds.size, paidOrders),
      amountRatePercent: pct(complaintAmount, paidAmount),
      byGateway,
      byChannel: tally(real.map((c) => c.channel)),
      byRequestType: tally(real.map((c) => c.requestType)),
      byOutcome: tally(completed.map((c) => c.outcome ?? 'NONE')),
    },
    workload: {
      active: activeCases.length,
      overdue,
      dueWithin3Days,
      byStatus: tally(activeCases.map((c) => c.status)),
    },
    resolution: { completedCases: completed.length, avgResolutionDays },
  };
}
