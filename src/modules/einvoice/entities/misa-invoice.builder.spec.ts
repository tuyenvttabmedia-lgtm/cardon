import {
  DEFAULT_BUYER_FULL_NAME,
  resolveEInvoiceSettings,
  sameSeriesTemplate,
  seriesFlags,
  seriesForDate,
  vatRatePctFor,
} from './einvoice-settings';
import {
  EInvoiceOrderItemInput,
  EInvoiceSkipError,
  buildMisaInvoice,
  invoiceGoodsName,
  sanitizeInvoiceText,
  splitInvoiceLine,
  splitTopupInvoiceLine,
  vietnamInvoiceDate,
} from './misa-invoice.builder';
import { classifyMisaError, einvoiceBackoffMs } from './misa-error.classifier';

const settings = resolveEInvoiceSettings(
  { invSeries: '1C26TAA', clientId: 'c', username: 'u', taxCode: '0101' },
  () => undefined,
);

function item(partial: Partial<EInvoiceOrderItemInput>): EInvoiceOrderItemInput {
  return {
    line: 'PHONE_CARD',
    sku: 'VT100',
    productSlug: 'viettel-card',
    productName: 'Thẻ Viettel',
    variantName: 'Viettel 100K',
    faceValue: 100_000,
    unitPriceInclVat: 99_000,
    quantity: 1,
    ...partial,
  };
}

describe('einvoice settings', () => {
  it('defaults: auto issue off, dry run on, buyer "Bán cho người tiêu dùng"', () => {
    const s = resolveEInvoiceSettings(null, () => undefined);
    expect(s.enabled).toBe(false);
    expect(s.dryRun).toBe(true);
    expect(s.buyerFullName).toBe(DEFAULT_BUYER_FULL_NAME);
    expect(s.lines.GAME_CARD.vatRatePct).toBe(8);
    expect(s.lines.PHONE_CARD.vatRatePct).toBe(10);
    expect(s.lines.ESIM.vatRatePct).toBe(10);
  });

  it('game card 8% until the configured date, then 10%', () => {
    const game = settings.lines.GAME_CARD;
    expect(vatRatePctFor(game, '2026-12-31')).toBe(8);
    expect(vatRatePctFor(game, '2027-01-01')).toBe(10);
    expect(vatRatePctFor({ ...game, vatRateUntil: '' }, '2030-01-01')).toBe(8);
  });

  it('rejects unsupported VAT rates and bad dates', () => {
    const s = resolveEInvoiceSettings(
      { lines: { GAME_CARD: { vatRatePct: 7, vatRateUntil: '31/12/2026' } } },
      () => undefined,
    );
    expect(s.lines.GAME_CARD.vatRatePct).toBe(8);
    expect(s.lines.GAME_CARD.vatRateUntil).toBe('');
  });

  it('rolls the series year with the invoice date', () => {
    expect(seriesForDate('1C26MKY', '2027-01-01')).toBe('1C27MKY');
    expect(sameSeriesTemplate('1C27MKY', '1C26MKY')).toBe(true);
    expect(sameSeriesTemplate('1C27MXX', '1C26MKY')).toBe(false);
  });

  it('reads series flags', () => {
    expect(seriesFlags('1C26TAA')).toEqual({ invoiceWithCode: true, invoiceCalcu: false });
    expect(seriesFlags('1K26MAB')).toEqual({ invoiceWithCode: false, invoiceCalcu: true });
  });
});

describe('splitInvoiceLine', () => {
  it('99.000 @10% → 90.000 + 9.000', () => {
    expect(splitInvoiceLine(99_000, 1, 10)).toEqual({
      unitPriceExclVat: 90_000,
      amountWithoutVat: 90_000,
      vatAmount: 9_000,
      amount: 99_000,
    });
  });

  it('keeps the total equal to the customer price for quantity > 1', () => {
    const r = splitInvoiceLine(98_000, 5, 10);
    expect(r.amount).toBe(490_000);
    expect(r.unitPriceExclVat * 5).toBe(r.amountWithoutVat);
    expect(r.amountWithoutVat + r.vatAmount).toBe(490_000);
  });

  it('keeps VAT within 1đ of the rate for large quantities', () => {
    const r = splitInvoiceLine(9_870, 100, 8);
    expect(r.amount).toBe(987_000);
    expect(Math.abs(r.vatAmount - r.amountWithoutVat * 0.08)).toBeLessThanOrEqual(1);
    expect(Math.round(r.unitPriceExclVat * 100)).toBe(r.amountWithoutVat);
  });

  it('game card 8%', () => {
    const r = splitInvoiceLine(97_000, 1, 8);
    expect(r.amountWithoutVat).toBe(89_815);
    expect(r.vatAmount).toBe(7_185);
  });
});

describe('splitTopupInvoiceLine', () => {
  it('matches supplier style: face 20.000 VND @10% sell 20.000', () => {
    const r = splitTopupInvoiceLine(20_000, 1, 20_000, 10);
    expect(r.quantity).toBe(20_000);
    expect(r.amountWithoutVat).toBe(18_182);
    expect(r.vatAmount).toBe(1_818);
    expect(r.amount).toBe(20_000);
    expect(r.unitPriceExclVat).toBe(0.9091);
  });
});

describe('buildMisaInvoice', () => {
  it('builds a company buyer invoice with MST fields', () => {
    const built = buildMisaInvoice(
      {
        orderId: 'id',
        orderCode: 'CO-CTY',
        receiverEmail: 'ketoan@cty.vn',
        buyer: {
          kind: 'company',
          legalName: 'Công ty TNHH Demo',
          taxCode: '0111555889',
          address: 'Hà Nội',
        },
        items: [item({})],
      },
      settings,
      '2026-12-08',
    );
    expect(built.invoice.BuyerLegalName).toBe('Công ty TNHH Demo');
    expect(built.invoice.BuyerTaxCode).toBe('0111555889');
    expect(built.invoice.BuyerAddress).toBe('Hà Nội');
    expect(built.invoice.BuyerFullName).toBeUndefined();
    expect(built.invoice.IsSendEmail).toBe(true);
    expect(built.invoice.ReceiverEmail).toBe('ketoan@cty.vn');
    expect(built.invoice.ReceiverName).toBe('Công ty TNHH Demo');
  });

  it('builds a consumer invoice with mixed tax rates', () => {
    const built = buildMisaInvoice(
      {
        orderId: '9f8a1c2e-0000-4000-8000-000000000001',
        orderCode: 'CO123',
        receiverEmail: 'khach@example.com',
        items: [
          item({}),
          item({
            line: 'GAME_CARD',
            sku: 'GARENA100',
            productSlug: 'garena-card',
            productName: 'Garena',
            variantName: 'Garena 100K',
            unitPriceInclVat: 97_000,
            quantity: 2,
          }),
        ],
      },
      settings,
      '2026-12-08',
    );
    const inv = built.invoice;
    expect(inv.RefID).toBe('9f8a1c2e-0000-4000-8000-000000000001');
    expect(inv.BuyerFullName).toBe('Bán cho người tiêu dùng');
    expect(inv.BuyerOrderCode).toBe('CO123');
    expect(inv.IsSendEmail).toBe(false);
    expect(inv.ReceiverEmail).toBeUndefined();
    expect(inv.ReceiverName).toBeUndefined();
    expect(inv.OriginalInvoiceDetail.map((d) => d.ItemName)).toEqual([
      'Mã thẻ Viettel 100.000VND',
      'Mã thẻ Garena 100.000VND',
      'Mã đơn hàng: CO123',
    ]);
    expect(inv.OriginalInvoiceDetail.map((d) => d.VATRateName)).toEqual(['10%', '8%', null]);
    expect(inv.OriginalInvoiceDetail[2]).toMatchObject({ ItemType: 4, SortOrder: null, LineNumber: 3, AmountOC: 0 });
    expect(inv.TaxRateInfo).toHaveLength(2);
    expect(inv.TotalAmountOC).toBe(99_000 + 194_000);
    expect(inv.TotalAmountWithoutVATOC + inv.TotalVATAmountOC).toBe(inv.TotalAmountOC);
    const taxSum = inv.TaxRateInfo.reduce((s, t) => s + t.VATAmountOC, 0);
    expect(taxSum).toBe(inv.TotalVATAmountOC);
    expect(inv.TotalAmountInWords).toBe('Hai trăm chín mươi ba nghìn đồng');
  });

  it('switches game card to 10% after the reduced-rate end date', () => {
    const built = buildMisaInvoice(
      {
        orderId: 'id',
        orderCode: 'CO1',
        receiverEmail: null,
        items: [item({ line: 'GAME_CARD', productSlug: 'zing-card' })],
      },
      settings,
      '2027-01-01',
    );
    expect(built.invoice.OriginalInvoiceDetail[0].VATRateName).toBe('10%');
    expect(built.invoice.InvSeries).toBe('1C27TAA');
    expect(built.invoice.IsSendEmail).toBe(false);
    expect(built.invoice.ReceiverEmail).toBeUndefined();
  });

  it('never puts card secrets on the invoice — only goods name, sku, amounts', () => {
    const built = buildMisaInvoice(
      { orderId: 'id', orderCode: 'CO1', receiverEmail: null, items: [item({})] },
      settings,
      '2026-12-08',
    );
    const json = JSON.stringify(built.invoice);
    expect(json).not.toMatch(/pin|serial/i);
  });

  it('rejects zero-amount lines', () => {
    expect(() =>
      buildMisaInvoice(
        { orderId: 'id', orderCode: 'CO1', receiverEmail: null, items: [item({ unitPriceInclVat: 0 })] },
        settings,
        '2026-12-08',
      ),
    ).toThrow(EInvoiceSkipError);
  });
});

describe('goods names', () => {
  it('uses the finance VAT pack wording by default', () => {
    expect(invoiceGoodsName(item({}), '')).toBe('Mã thẻ Viettel 100.000VND');
    expect(invoiceGoodsName(item({ productSlug: 'unknown', variantName: 'Nạp Viettel 50K' }), '')).toBe(
      'Nạp Viettel 50K',
    );
  });

  it('topup: prepaid phone topup wording by carrier (supplier invoice style)', () => {
    expect(
      invoiceGoodsName(item({ line: 'TOPUP', productSlug: 'viettel-topup', variantName: 'NạpViettel 20k' }), ''),
    ).toBe('Nạp tiền điện thoại trả trước Viettel_CNHN');
    expect(
      invoiceGoodsName(item({ line: 'TOPUP', productSlug: 'vinaphone-topup', variantName: 'PopupVina 20k' }), ''),
    ).toBe('Nạp tiền điện thoại trả trước Vinaphone_CNHN');
    expect(
      invoiceGoodsName(item({ line: 'TOPUP', productSlug: 'mobifone-topup', variantName: 'PopupMobi 20k' }), ''),
    ).toBe('Nạp tiền điện thoại trả trước Mobifone_CNHN');
  });

  it('topup line mirrors supplier input invoice fields', () => {
    const built = buildMisaInvoice(
      {
        orderId: 'id',
        orderCode: 'CO-TOPUP',
        receiverEmail: null,
        items: [
          item({
            line: 'TOPUP',
            sku: 'NAPVIETTEL_20K',
            productSlug: 'viettel-topup',
            productName: 'Nạp Viettel',
            variantName: 'NạpViettel 20k',
            faceValue: 20_000,
            unitPriceInclVat: 20_000,
            quantity: 1,
          }),
        ],
      },
      settings,
      '2026-12-08',
    );
    const line = built.invoice.OriginalInvoiceDetail[0];
    expect(line).toMatchObject({
      ItemCode: 'VTET_CNH',
      ItemName: 'Nạp tiền điện thoại trả trước Viettel_CNHN',
      UnitName: 'VND',
      Quantity: 20_000,
      UnitPrice: 0.9091,
      AmountWithoutVAT: 18_182,
      VATAmount: 1_818,
    });
    expect(built.invoice.OptionUserDefined.UnitPriceDecimalDigits).toBe('5');
    expect(built.totals.amount).toBe(20_000);
  });

  it('eSIM: product - variant', () => {
    expect(
      invoiceGoodsName(item({ line: 'ESIM', productName: 'eSIM Hàn Quốc', variantName: '1GB 7 ngày' }), ''),
    ).toBe('eSIM Hàn Quốc - 1GB 7 ngày');
  });

  it('eSIM: does not repeat the destination', () => {
    expect(
      invoiceGoodsName(
        item({ line: 'ESIM', productName: 'eSIM Châu Á', variantName: 'Châu Á — 500 MB - 3 ngày' }),
        '',
      ),
    ).toBe('eSIM Châu Á — 500 MB - 3 ngày');
    expect(invoiceGoodsName(item({ line: 'ESIM', productName: 'eSIM Anh', variantName: 'Anhduc 1GB' }), '')).toBe(
      'eSIM Anh - Anhduc 1GB',
    );
  });

  it('applies a per-line template', () => {
    expect(invoiceGoodsName(item({}), 'Thẻ cào {product} mệnh giá {face}đ')).toBe(
      'Thẻ cào Thẻ Viettel mệnh giá 100.000đ',
    );
  });

  it('strips emoji', () => {
    expect(sanitizeInvoiceText('Garena 🔥 100K')).toBe('Garena 100K');
  });
});

describe('misa error classifier', () => {
  it('maps codes to actions', () => {
    expect(classifyMisaError('InvoiceNumberNotCotinuous')).toBe('RETRY');
    expect(classifyMisaError('DuplicateInvoiceRefID')).toBe('DUPLICATE');
    expect(classifyMisaError('DuplicateRefID')).toBe('DUPLICATE');
    expect(classifyMisaError('InvoiceDuplicated')).toBe('RETRY');
    expect(classifyMisaError('InvalidInvoiceDate')).toBe('REVIEW');
    expect(classifyMisaError('TemplateNotExist')).toBe('BLOCKING');
    expect(classifyMisaError('KeyBlocked')).toBe('BLOCKING');
    expect(classifyMisaError('InActiveAppID')).toBe('BLOCKING');
    expect(classifyMisaError('TokenExpiredCode')).toBe('AUTH');
    expect(classifyMisaError('LicenseInfo_OutOfInvoice')).toBe('BLOCKING');
    expect(classifyMisaError('TaxReductionDateInValid')).toBe('BLOCKING');
    expect(classifyMisaError('InvalidXMLContainEmoji')).toBe('REVIEW');
  });

  it('backs off exponentially up to 60 minutes', () => {
    expect(einvoiceBackoffMs(1)).toBe(60_000);
    expect(einvoiceBackoffMs(3)).toBe(4 * 60_000);
    expect(einvoiceBackoffMs(20)).toBe(60 * 60_000);
  });
});

describe('vietnamInvoiceDate', () => {
  it('uses UTC+7', () => {
    expect(vietnamInvoiceDate(new Date('2026-12-31T17:30:00Z'))).toBe('2027-01-01');
    expect(vietnamInvoiceDate(new Date('2026-12-31T16:59:00Z'))).toBe('2026-12-31');
  });
});
