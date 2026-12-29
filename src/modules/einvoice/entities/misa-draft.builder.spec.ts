import { resolveEInvoiceSettings } from './einvoice-settings';
import { toMisaDraftInvoice, vatRateFromName } from './misa-draft.builder';
import { buildMisaInvoice } from './misa-invoice.builder';

const settings = resolveEInvoiceSettings(
  { invSeries: '1C26MKY', clientId: 'c', username: 'u', taxCode: '0101' },
  () => undefined,
);

describe('vatRateFromName', () => {
  it.each([
    ['8%', 8],
    ['10%', 10],
    ['5%', 5],
    ['0%', 0],
    ['KCT', 0],
    ['KKKNT', 0],
  ])('%s → %s', (name, expected) => {
    expect(vatRateFromName(name)).toBe(expected);
  });
});

describe('toMisaDraftInvoice', () => {
  const built = buildMisaInvoice(
    {
      orderId: 'order-1',
      orderCode: 'CO100',
      receiverEmail: 'khach@example.com',
      items: [
        {
          line: 'PHONE_CARD',
          sku: 'VT100',
          productSlug: 'viettel-card',
          productName: 'Thẻ Viettel',
          variantName: 'Viettel 100K',
          faceValue: 100_000,
          unitPriceInclVat: 100_000,
          quantity: 2,
        },
      ],
    },
    settings,
    '2026-12-22',
  );

  it('maps the publishing payload to the web draft schema', () => {
    const draft = toMisaDraftInvoice(built.invoice, 'TPL-1', '2026-12-22T10:00:00.000Z') as Record<string, any>;
    expect(draft).toMatchObject({
      RefID: 'order-1',
      InvoiceTemplateID: 'TPL-1',
      InvSeries: '1C26MKY',
      InvDate: '2026-12-22',
      BuyerOrderCode: 'CO100',
      TotalAmount: built.totals.amount,
      TotalVATAmount: built.totals.vatAmount,
      EInvoiceStatus: 1,
    });
    expect(draft).not.toHaveProperty('ReceiverEmail');
    expect(draft.InvoiceDetails).toHaveLength(2);
    expect(draft.InvoiceDetails[1]).toMatchObject({
      InventoryItemType: 3,
      Description: 'Mã đơn hàng: CO100',
      SortOrderView: null,
      SortOrder: 2,
    });
    expect(draft.InvoiceDetails[0]).toMatchObject({
      InventoryItemType: 0,
      Quantity: 2,
      VATRate: 10,
      SortOrderView: 1,
    });
  });

  it('carries no publish / sign instruction', () => {
    const draft = toMisaDraftInvoice(built.invoice, 'TPL-1');
    expect(draft).not.toHaveProperty('SignType');
    expect(draft).not.toHaveProperty('IsSendEmail');
    expect(draft).not.toHaveProperty('OriginalInvoiceDetail');
  });
});
