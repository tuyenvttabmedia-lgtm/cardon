import type { EInvoiceOrderRow } from '../repositories/einvoice.repository';
import { EInvoiceLine, ResolvedEInvoiceSettings } from './einvoice-settings';
import { EInvoiceOrderInput, EInvoiceSkipError } from './misa-invoice.builder';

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
  return {
    orderId: row.id,
    orderCode: row.orderCode,
    receiverEmail: row.guestEmail ?? row.user?.email ?? null,
    items,
  };
}
