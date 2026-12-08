import type { EInvoiceOrderRow } from '../repositories/einvoice.repository';
import { EInvoiceLine, ResolvedEInvoiceSettings } from './einvoice-settings';
import {
  EInvoiceBuyerInput,
  EInvoiceOrderInput,
  EInvoiceSkipError,
  vietnamInvoiceDate,
} from './misa-invoice.builder';
import { isValidVnTaxCode, normalizeTaxCode } from './tax-code.util';

export function resolveEInvoiceLine(
  variantType: string | null | undefined,
  homeService: string | null | undefined,
): EInvoiceLine | null {
  if (variantType === 'ESIM' || homeService === 'ESIM') return 'ESIM';
  switch (homeService) {
    case 'PHONE_CARD':
    case 'GAME_CARD':
    case 'TOPUP':
    case 'DATA':
      return homeService;
    default:
      return null;
  }
}

/**
 * InvDate = ngày chuyển giao hàng (NĐ 123/70): ưu tiên order event giao hàng,
 * không dùng “hôm nay lúc cron chạy” nếu đơn giao hôm trước.
 */
export function resolveInvoiceDate(row: EInvoiceOrderRow, now: Date = new Date()): string {
  const deliveredAt = row.orderEvents[0]?.createdAt ?? row.updatedAt ?? row.createdAt;
  return vietnamInvoiceDate(deliveredAt ?? now);
}

function readInvoiceMetadata(row: EInvoiceOrderRow): Record<string, unknown> {
  return (row.invoiceMetadata ?? {}) as Record<string, unknown>;
}

function readCompanyBuyer(row: EInvoiceOrderRow): EInvoiceBuyerInput {
  const meta = readInvoiceMetadata(row);
  const companyName = String(meta.companyName ?? '').trim();
  const taxCode = normalizeTaxCode(String(meta.taxCode ?? ''));
  const address = String(meta.address ?? '').trim();
  if (!companyName || !taxCode || !address) {
    throw new EInvoiceSkipError(
      'INVALID_BUYER',
      'Đơn yêu cầu HĐ công ty nhưng thiếu tên / MST / địa chỉ',
    );
  }
  if (!isValidVnTaxCode(taxCode)) {
    throw new EInvoiceSkipError('INVALID_TAX_CODE', `MST không hợp lệ: ${taxCode}`);
  }
  return {
    kind: 'company',
    legalName: companyName,
    taxCode,
    address,
  };
}

/** Prefer checkout invoice email (company HĐ) over account/guest email for MISA ReceiverEmail. */
function resolveReceiverEmail(row: EInvoiceOrderRow): string | null {
  const meta = readInvoiceMetadata(row);
  const invoiceEmail = String(meta.invoiceEmail ?? '').trim().toLowerCase();
  if (invoiceEmail) return invoiceEmail;
  return row.guestEmail ?? row.user?.email ?? null;
}

export function mapOrderToInvoiceInput(
  row: EInvoiceOrderRow,
  settings: ResolvedEInvoiceSettings,
): EInvoiceOrderInput {
  if (row.chargeCurrency && row.chargeCurrency.toUpperCase() !== 'VND') {
    throw new EInvoiceSkipError(
      'NON_VND_CURRENCY',
      `Đơn thanh toán bằng ${row.chargeCurrency} — cần xuất hóa đơn ngoại tệ thủ công`,
    );
  }
  const items = row.orderItems.map((item) => {
    const line = resolveEInvoiceLine(item.variant.type, item.variant.product.homeService);
    if (!line) {
      throw new EInvoiceSkipError('UNSUPPORTED_LINE', `Loại hàng ${item.variant.sku} chưa hỗ trợ xuất hóa đơn`);
    }
    if (!settings.lines[line].enabled) {
      throw new EInvoiceSkipError('LINE_DISABLED', `Nhóm ${line} đang tắt xuất hóa đơn tự động`);
    }
    if (line === 'ESIM' && item.esimQuote?.providerMode === 'MOCK') {
      throw new EInvoiceSkipError('SANDBOX_ORDER', 'Đơn eSIM sandbox (MOCK) — không xuất hóa đơn');
    }
    return {
      line,
      sku: item.variant.sku,
      productSlug: item.variant.product.slug,
      productName: item.variant.product.name,
      variantName: item.variant.name,
      faceValue: Number(item.variant.faceValue),
      unitPriceInclVat: Number(item.unitPrice),
      quantity: item.quantity,
    };
  });

  const buyer: EInvoiceBuyerInput = row.invoiceRequired
    ? readCompanyBuyer(row)
    : { kind: 'consumer' };

  return {
    orderId: row.id,
    orderCode: row.orderCode,
    receiverEmail: resolveReceiverEmail(row),
    buyer,
    items,
  };
}
