/** @vitest-environment jsdom */
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FinanceDateProvider } from '@/components/finance/FinanceDateContext';
import { FinanceEInvoicePanel } from '@/components/finance/FinanceEInvoicePanel';
import { financePresetRange } from '@/lib/finance-date-presets';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children?: ReactNode }) =>
    createElement('a', { href }, children),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { role: 'SUPER_ADMIN' }, can: () => true }),
}));

vi.mock('@/services/api-client', () => ({
  ApiClientError: class ApiClientError extends Error {},
  einvoiceAdminApi: {
    summary: vi.fn(),
    list: vi.fn(),
    gaps: vi.fn(),
    correctionForm: vi.fn(),
    correct: vi.fn(),
    requeue: vi.fn(),
    resolve: vi.fn(),
    remove: vi.fn(),
  },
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

function renderPanel() {
  return render(
    createElement(FinanceDateProvider, { initialPreset: 'today' }, createElement(FinanceEInvoicePanel)),
  );
}

function mockApi(enabled: boolean) {
  vi.mocked(einvoiceAdminApi.summary).mockResolvedValue({
    enabled,
    dryRun: false,
    issueMode: 'DRAFT',
    startFrom: START,
    pause: { paused: false, until: null, reason: null },
    counts: {},
    totals: {
      issuedCount: enabled ? 2 : 0,
      taxAcceptedCount: enabled ? 2 : 0,
      amountWithoutVat: enabled ? '181818' : '0.00',
      vatAmount: enabled ? '18182' : '0.00',
      amount: enabled ? '200000' : '0.00',
    },
  });
  vi.mocked(einvoiceAdminApi.list).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
  vi.mocked(einvoiceAdminApi.gaps).mockResolvedValue({ since: START, total: 1, items: [GAP] });
}

afterEach(cleanup);

describe('FinanceEInvoicePanel reconciliation', () => {
  it('hides the reconciliation list while auto-issue is off', async () => {
    mockApi(false);
    renderPanel();
    await screen.findByText('Đang tắt');
    expect(screen.queryByText('Đối soát đơn chưa có hóa đơn')).toBeNull();
    expect(screen.queryByText('ORD-GAP-1')).toBeNull();
    expect(screen.getByText('Xem trước / xuất thủ công theo mã đơn')).toBeTruthy();
    const today = financePresetRange('today');
    expect(einvoiceAdminApi.list).toHaveBeenCalledWith(
      expect.objectContaining({ dateFrom: today.from, dateTo: today.to }),
    );
  });

  it('shows the reconciliation list once auto-issue is on', async () => {
    mockApi(true);
    renderPanel();
    expect(await screen.findByText('ORD-GAP-1')).toBeTruthy();
    expect(screen.getByText('Đối soát đơn chưa có hóa đơn')).toBeTruthy();
  });

  it('shows issued invoice totals for the selected date range', async () => {
    mockApi(true);
    renderPanel();
    expect(await screen.findByText('Hóa đơn đã phát hành')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('Tổng trước VAT')).toBeTruthy();
    expect(screen.getByText('Thuế VAT')).toBeTruthy();
    expect(screen.getByText('Tổng tiền hóa đơn')).toBeTruthy();
    expect(screen.getByText('CQT chấp nhận: 2')).toBeTruthy();
    expect(screen.getByText(/Tổng tiền chỉ gồm hóa đơn đã phát hành/)).toBeTruthy();
  });
});

function doc(overrides: Record<string, unknown> = {}) {
  return {
    id: 'd1',
    orderId: 'o1',
    refId: 'o1',
    status: 'NEEDS_REVIEW',
    invSeries: '1C27MKY',
    invNo: null,
    invDate: null,
    transactionId: null,
    totalAmountWithoutVat: '90909',
    totalVatAmount: '9091',
    totalAmount: '100000',
    payload: { InvDate: '2027-01-01' },
    lastResponse: null,
    attempts: 1,
    lastErrorCode: 'InvalidInvoiceDate',
    lastErrorMessage: 'sai ngày',
    nextAttemptAt: null,
    issuedAt: null,
    createdAt: START,
    order: { orderCode: 'ORD-1', createdAt: START },
    ...overrides,
  } as never;
}

describe('FinanceEInvoicePanel actions', () => {
  it('redates a failed invoice and requeues it', async () => {
    mockApi(true);
    vi.mocked(einvoiceAdminApi.list).mockResolvedValue({ items: [doc()], total: 1, page: 1, pageSize: 20 });
    vi.mocked(einvoiceAdminApi.correctionForm).mockResolvedValue({
      buyerKind: 'consumer',
      companyName: '',
      taxCode: '',
      address: '',
      invoiceEmail: '',
      invDate: '',
      effectiveInvDate: '2027-01-01',
      minInvDate: '2027-01-01',
      maxInvDate: '2027-01-02',
    });
    renderPanel();
    fireEvent.click(await screen.findByText('Sửa'));
    fireEvent.click(await screen.findByText('Hôm nay'));
    fireEvent.click(screen.getByText('Lưu và đưa vào chờ'));
    await waitFor(() => expect(einvoiceAdminApi.requeue).toHaveBeenCalledWith('d1'));
    expect(einvoiceAdminApi.correct).toHaveBeenCalledWith('d1', { buyerKind: 'consumer', invDate: '2027-01-02' });
  });

  it('lets an admin reallocate a mismatched amount', async () => {
    mockApi(true);
    vi.mocked(einvoiceAdminApi.list).mockResolvedValue({
      items: [doc({ lastErrorCode: 'AMOUNT_MISMATCH' })],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    vi.mocked(einvoiceAdminApi.correctionForm).mockResolvedValue({
      buyerKind: 'consumer',
      companyName: '',
      taxCode: '',
      address: '',
      invoiceEmail: '',
      invDate: '',
      reallocate: false,
      canReallocate: true,
      effectiveInvDate: '2027-01-01',
      minInvDate: '2027-01-01',
      maxInvDate: '2027-01-02',
    });
    renderPanel();
    fireEvent.click(await screen.findByText('Sửa'));
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByText('Chỉ lưu'));
    await waitFor(() =>
      expect(einvoiceAdminApi.correct).toHaveBeenCalledWith('d1', { buyerKind: 'consumer', invDate: '', reallocate: true }),
    );
  });

  it('closes an invoice as cancelled', async () => {
    mockApi(true);
    vi.mocked(einvoiceAdminApi.list).mockResolvedValue({ items: [doc()], total: 1, page: 1, pageSize: 20 });
    renderPanel();
    fireEvent.click(await screen.findByText('Đóng HĐ'));
    fireEvent.change(screen.getByLabelText('Cách xử lý'), { target: { value: 'CANCELLED' } });
    fireEvent.click(screen.getByText('Xác nhận đóng'));
    await waitFor(() => expect(einvoiceAdminApi.resolve).toHaveBeenCalledWith('d1', { resolution: 'CANCELLED' }));
  });

  it('shows the tax status and hides actions on closed invoices', async () => {
    mockApi(true);
    vi.mocked(einvoiceAdminApi.list).mockResolvedValue({
      items: [
        doc({ status: 'ISSUED', lastErrorCode: null, lastResponse: { SendTaxStatus: 2 } }),
        doc({ id: 'd2', status: 'SKIPPED', lastErrorCode: 'MANUAL_HANDLED' }),
      ],
      total: 2,
      page: 1,
      pageSize: 20,
    });
    renderPanel();
    expect(await screen.findByText('CQT chấp nhận')).toBeTruthy();
    expect(screen.queryByText('Sửa')).toBeNull();
    expect(screen.queryByText('Đưa vào chờ')).toBeNull();
    expect(screen.queryByText('Xóa')).toBeNull();
  });

  it('withdraws a queued invoice by deleting or cancelling it', async () => {
    mockApi(true);
    vi.mocked(einvoiceAdminApi.list).mockResolvedValue({
      items: [doc({ id: 'p1', status: 'PENDING', lastErrorCode: null })],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    renderPanel();
    fireEvent.click(await screen.findByText('Rút khỏi hàng chờ'));
    expect(screen.getByText(/sẽ tự tạo lại hóa đơn/)).toBeTruthy();
    fireEvent.click(screen.getByText('Xác nhận'));
    await waitFor(() => expect(einvoiceAdminApi.remove).toHaveBeenCalledWith('p1'));

    await waitFor(() => expect(screen.queryByText('Xác nhận')).toBeNull());
    fireEvent.click(screen.getByText('Rút khỏi hàng chờ'));
    fireEvent.change(screen.getByLabelText('Cách rút khỏi hàng chờ'), { target: { value: 'CANCELLED' } });
    fireEvent.click(screen.getByText('Xác nhận'));
    await waitFor(() => expect(einvoiceAdminApi.resolve).toHaveBeenCalledWith('p1', { resolution: 'CANCELLED' }));
  });

  it('deletes a cancelled invoice after confirmation', async () => {
    mockApi(false);
    vi.mocked(einvoiceAdminApi.list).mockResolvedValue({
      items: [doc({ id: 'c1', status: 'SKIPPED', lastErrorCode: 'CANCELLED_BY_ADMIN' })],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPanel();
    fireEvent.click(await screen.findByText('Xóa'));
    await waitFor(() => expect(einvoiceAdminApi.remove).toHaveBeenCalledWith('c1'));
    confirm.mockRestore();
  });
});
