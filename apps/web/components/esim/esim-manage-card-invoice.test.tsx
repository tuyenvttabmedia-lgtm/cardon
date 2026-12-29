import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EsimManageCard } from '@/components/esim/EsimManageCard';
import { getSiteConfig } from '@/lib/cms-api';
import { accountApi } from '@/services/api-client';
import type { EsimDelivery } from '@/types/api';

vi.mock('@/services/api-client', () => ({
  ApiClientError: class extends Error {},
  taxCodeApi: { lookup: vi.fn() },
  accountApi: {
    getEsimUsage: vi.fn().mockResolvedValue({ usage: null }),
    listEsimTopups: vi.fn().mockResolvedValue({
      packages: [{ providerPackageId: 'pack-1', title: '1GB', sellPriceVnd: 100000 }],
    }),
    createEsimTopup: vi.fn(),
  },
  paymentApi: { create: vi.fn() },
}));
vi.mock('@/lib/cms-api', () => ({ getSiteConfig: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true }) }));
vi.mock('@/lib/esim-vn-checkout', () => ({
  esimCheckoutErrorMessage: () => 'stopped',
  fetchPublicPaymentMethods: vi.fn().mockResolvedValue([{ methodCode: 'SEPAY', gatewayCode: 'SEPAY' }]),
  preferEsimVnMethodCode: () => 'SEPAY',
  resolveEsimVnPayResult: vi.fn(),
}));

const esim = {
  kind: 'ready',
  orderId: 'order-1',
  destination: 'Japan',
  packageName: '1GB',
  topupSupported: true,
} as unknown as EsimDelivery;

const INVOICE_LABEL = 'Xuất hóa đơn điện tử cho doanh nghiệp';

async function openTopup() {
  render(<EsimManageCard esim={esim} />);
  fireEvent.click(screen.getByRole('button', { name: 'Gia hạn gói' }));
  return screen.findByRole('button', { name: 'Thanh toán gia hạn' });
}

describe('EsimManageCard top-up invoice', () => {
  beforeEach(() => {
    vi.mocked(getSiteConfig).mockResolvedValue({ einvoice: { enabled: true } } as never);
    vi.mocked(accountApi.createEsimTopup).mockReset().mockRejectedValue(new Error('stop'));
  });
  afterEach(cleanup);

  it('sends company invoice details with the top-up order', async () => {
    const pay = await openTopup();
    fireEvent.click(await screen.findByLabelText(INVOICE_LABEL));
    fireEvent.change(screen.getByPlaceholderText('0101234567'), { target: { value: '0101243150' } });
    fireEvent.change(screen.getByPlaceholderText('Công ty TNHH …'), { target: { value: 'ACME' } });
    fireEvent.change(screen.getByPlaceholderText('Số nhà, đường, phường/xã, tỉnh/thành'), {
      target: { value: 'Hà Nội' },
    });
    const email = screen.getByPlaceholderText('ketoan@congty.vn');

    fireEvent.change(email, { target: { value: `${'a'.repeat(45)}@acme.vn` } });
    fireEvent.click(pay);
    expect(screen.getAllByText('Email nhận hóa đơn tối đa 50 ký tự').length).toBeGreaterThan(0);
    expect(accountApi.createEsimTopup).not.toHaveBeenCalled();

    fireEvent.change(email, { target: { value: 'kt@acme.vn' } });
    fireEvent.click(pay);
    await waitFor(() =>
      expect(accountApi.createEsimTopup).toHaveBeenCalledWith('order-1', {
        packageId: 'pack-1',
        paymentMethodCode: 'SEPAY',
        invoiceRequired: true,
        companyName: 'ACME',
        taxCode: '0101243150',
        address: 'Hà Nội',
        invoiceEmail: 'kt@acme.vn',
      }),
    );
  });

  it('keeps the consumer top-up when company invoices are off', async () => {
    vi.mocked(getSiteConfig).mockResolvedValue({ einvoice: { enabled: false } } as never);
    const pay = await openTopup();
    expect(screen.queryByLabelText(INVOICE_LABEL)).toBeNull();
    fireEvent.click(pay);
    await waitFor(() =>
      expect(accountApi.createEsimTopup).toHaveBeenCalledWith('order-1', {
        packageId: 'pack-1',
        paymentMethodCode: 'SEPAY',
      }),
    );
  });
});
