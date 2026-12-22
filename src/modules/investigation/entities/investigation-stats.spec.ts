import { computeInvestigationStats, StatsCaseRow } from './investigation-stats';

const now = new Date('2026-12-22T00:00:00Z');
const day = 86_400_000;

function row(p: Partial<StatsCaseRow> & { orders?: string[] }): StatsCaseRow {
  return {
    status: 'OPEN',
    outcome: null,
    channel: 'MEGAPAY',
    requestType: 'FRAUD_CHECK',
    dueAt: null,
    openedAt: null,
    completedAt: null,
    caseOrders: (p.orders ?? ['o1']).map((orderId) => ({ orderId, gateway: 'MEGAPAY', amount: 100000 })),
    ...p,
  };
}

describe('computeInvestigationStats', () => {
  it('computes complaint rate vs paid orders and ignores draft/cancelled', () => {
    const s = computeInvestigationStats({
      now,
      days: 30,
      from: new Date(now.getTime() - 30 * day),
      paidByGateway: [
        { gateway: 'MEGAPAY', count: 90, amount: 9_000_000 },
        { gateway: 'SEPAY', count: 10, amount: 1_000_000 },
      ],
      cases: [
        row({ orders: ['o1'] }),
        row({ orders: ['o2'], status: 'COMPLETED', outcome: 'ACCEPTED', openedAt: new Date(now.getTime() - 4 * day), completedAt: new Date(now.getTime() - 2 * day) }),
        row({ orders: ['o2'], status: 'SENT' }), // same order twice → counted once
        row({ orders: ['o3'], status: 'DRAFT' }),
        row({ orders: ['o4'], status: 'CANCELLED' }),
      ],
      activeCases: [],
    });
    expect(s.paid.orders).toBe(100);
    expect(s.complaints.cases).toBe(3);
    expect(s.complaints.orders).toBe(2);
    expect(s.complaints.draftCases).toBe(1);
    expect(s.complaints.cancelledCases).toBe(1);
    expect(s.complaints.orderRatePercent).toBe(2);
    expect(s.complaints.amountRatePercent).toBe(2);
    expect(s.complaints.byGateway.find((g) => g.key === 'MEGAPAY')).toEqual(
      expect.objectContaining({ paidOrders: 90, complaintOrders: 2, ratePercent: 2.22 }),
    );
    expect(s.resolution).toEqual({ completedCases: 1, avgResolutionDays: 2 });
    expect(s.complaints.byOutcome).toEqual([{ key: 'ACCEPTED', count: 1 }]);
  });

  it('returns null rates when there are no paid orders', () => {
    const s = computeInvestigationStats({ now, days: 0, from: null, paidByGateway: [], cases: [row({})], activeCases: [] });
    expect(s.complaints.orderRatePercent).toBeNull();
    expect(s.range.from).toBeNull();
  });

  it('counts overdue and due-soon active cases', () => {
    const s = computeInvestigationStats({
      now,
      days: 30,
      from: null,
      paidByGateway: [],
      cases: [],
      activeCases: [
        { status: 'OPEN', dueAt: new Date(now.getTime() - day) },
        { status: 'SENT', dueAt: new Date(now.getTime() + 2 * day) },
        { status: 'SENT', dueAt: new Date(now.getTime() + 10 * day) },
        { status: 'OPEN', dueAt: null },
      ],
    });
    expect(s.workload).toEqual(
      expect.objectContaining({ active: 4, overdue: 1, dueWithin3Days: 1 }),
    );
  });
});
