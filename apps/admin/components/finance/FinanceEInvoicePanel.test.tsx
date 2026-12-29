/** @vitest-environment jsdom */
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { FinanceEInvoicePanel } from '@/components/finance/FinanceEInvoicePanel';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children?: ReactNode }) =>
    createElement('a', { href }, children),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { role: 'SUPER_ADMIN' }, can: () => true }),
}));

vi.mock('@/services/api-client', () => ({
  ApiClientError: class ApiClientError extends Error {},
  einvoiceAdminApi: { summary: vi.fn(), list: vi.fn(), gaps: vi.fn() },
}));

import { einvoiceAdminApi } from '@/services/api-client';

const START = '2026-12-29T00:00:00.000Z';
const GAP = {
  orderId: 'o1',
  orderCode: 'ORD-GAP-1',
  createdAt: START,
  sellAmount: '100000',
  customerPaid: '100000',
  invoiceStatus: null,
  lastErrorCode: null,
};

function mockApi(enabled: boolean) {
  vi.mocked(einvoiceAdminApi.summary).mockResolvedValue({
    enabled,
    dryRun: false,
    issueMode: 'DRAFT',
    startFrom: START,
    pause: { paused: false, until: null, reason: null },
    counts: {},
  });
  vi.mocked(einvoiceAdminApi.list).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
  vi.mocked(einvoiceAdminApi.gaps).mockResolvedValue({ since: START, total: 1, items: [GAP] });
}

afterEach(cleanup);

describe('FinanceEInvoicePanel reconciliation', () => {
  it('hides the reconciliation list while auto-issue is off', async () => {
    mockApi(false);
    render(createElement(FinanceEInvoicePanel));
    await screen.findByText('Đang tắt');
    expect(screen.queryByText('Đối soát đơn chưa có hóa đơn')).toBeNull();
    expect(screen.queryByText('ORD-GAP-1')).toBeNull();
    expect(screen.getByText('Xem trước / xuất thủ công theo mã đơn')).toBeTruthy();
  });

  it('shows the reconciliation list once auto-issue is on', async () => {
    mockApi(true);
    render(createElement(FinanceEInvoicePanel));
    expect(await screen.findByText('ORD-GAP-1')).toBeTruthy();
    expect(screen.getByText('Đối soát đơn chưa có hóa đơn')).toBeTruthy();
  });
});
