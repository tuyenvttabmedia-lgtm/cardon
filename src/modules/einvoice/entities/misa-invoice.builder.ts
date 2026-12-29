import { esaleInvoiceGoodsName, roundVnd, vndInWords } from '../../finance/entities/vat-invoice.engine';
import {
  EInvoiceLine,
  ResolvedEInvoiceSettings,
  seriesForDate,
  vatRatePctFor,
} from './einvoice-settings';

export const MISA_MAX_LINES_PER_INVOICE = 400;
const UNIT_PRICE_DECIMALS = 4;
const TOPUP_UNIT_PRICE_DECIMALS = 5;

export interface EInvoiceOrderItemInput {
  line: EInvoiceLine;
  sku: string;
  productSlug: string;
  productName: string;
  variantName: string;
  faceValue: number;
  /** Website sell price per unit, VAT-inclusive (order_items.unit_price). */
  unitPriceInclVat: number;
  quantity: number;
  /** Exact VAT-inclusive line total; wins over unitPriceInclVat × quantity. */
  lineTotalInclVat?: number;
  /** Goods name that replaces the catalog-derived name. */
  goodsNameOverride?: string;
}

export type EInvoiceBuyerInput =
  | { kind: 'consumer' }
  | { kind: 'company'; legalName: string; taxCode: string; address: string };

export interface EInvoiceOrderInput {
  orderId: string;
  orderCode: string;
  receiverEmail: string | null;
  buyer?: EInvoiceBuyerInput;
  items: EInvoiceOrderItemInput[];
}

export interface MisaInvoiceDetail {
  /** 1 = goods, 4 = note line. */
  ItemType: 1 | 4;
  SortOrder: number | null;
  LineNumber: number;
  ItemCode?: string;
  ItemName: string;
  UnitName?: string;
  Quantity: number;
  UnitPrice: number;
  AmountOC: number;
  Amount: number;
  DiscountRate: 0;
  DiscountAmountOC: 0;
  DiscountAmount: 0;
  AmountWithoutVATOC: number;
  AmountWithoutVAT: number;
  VATRateName: string | null;
  VATAmountOC: number;
  VATAmount: number;
}

export interface MisaTaxRateInfo {
  VATRateName: string;
  AmountWithoutVATOC: number;
  VATAmountOC: number;
}

export interface MisaInvoiceData {
  RefID: string;
  InvSeries: string;
  InvTemplateNo?: string;
  InvDate: string;
  CurrencyCode: 'VND';
  ExchangeRate: 1;
  PaymentMethodName: string;
  IsInvoiceSummary: false;
  IsSendEmail: boolean;
  ReceiverName?: string;
  ReceiverEmail?: string;
  BuyerFullName?: string;
  BuyerLegalName?: string;
  BuyerTaxCode?: string;
  BuyerAddress?: string;
  BuyerOrderCode: string;
  TotalSaleAmountOC: number;
  TotalSaleAmount: number;
  TotalDiscountAmountOC: 0;
  TotalDiscountAmount: 0;
  TotalAmountWithoutVATOC: number;
  TotalAmountWithoutVAT: number;
  TotalVATAmountOC: number;
  TotalVATAmount: number;
  TotalAmountOC: number;
  TotalAmount: number;
  TotalAmountInWords: string;
  OriginalInvoiceDetail: MisaInvoiceDetail[];
  TaxRateInfo: MisaTaxRateInfo[];
  OptionUserDefined: Record<string, string>;
}

export interface BuiltMisaInvoice {
  invoice: MisaInvoiceData;
  totals: { amountWithoutVat: number; vatAmount: number; amount: number };
}

export class EInvoiceSkipError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** MISA rejects XML containing emoji (InvalidXMLContainEmoji); also drop control chars. */
export function sanitizeInvoiceText(value: string): string {
  return value
    .replace(/[\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/[\u0000-\u001F\u007F\uFE0F\u200D]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatFace(faceValue: number): string {
  return Math.round(faceValue)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Topup lines mirror supplier input invoices (Thanh Sơn sample 1C26TTS):
 * ItemCode VTET_CNH · name "Nạp tiền điện thoại trả trước Viettel_CNHN" · unit VND · qty = face.
 */
const TOPUP_CARRIER: Record<string, { code: string; label: string }> = {
  'viettel-topup': { code: 'VTET_CNH', label: 'Viettel_CNHN' },
  'vinaphone-topup': { code: 'VINA_CNH', label: 'Vinaphone_CNHN' },
  'mobifone-topup': { code: 'MOBI_CNH', label: 'Mobifone_CNHN' },
  'vietnamobile-topup': { code: 'VNMB_CNH', label: 'Vietnamobile_CNHN' },
};

export function topupInvoiceItemCode(productSlug: string): string | null {
  return TOPUP_CARRIER[productSlug.trim().toLowerCase()]?.code ?? null;
}

export function topupInvoiceGoodsName(productSlug: string): string | null {
  const carrier = TOPUP_CARRIER[productSlug.trim().toLowerCase()];
  return carrier ? `Nạp tiền điện thoại trả trước ${carrier.label}` : null;
}

export function invoiceGoodsName(item: EInvoiceOrderItemInput, template: string): string {
  if (item.goodsNameOverride?.trim()) return item.goodsNameOverride.trim();
  if (template) {
    return template
      .replace(/\{product\}/g, item.productName)
      .replace(/\{variant\}/g, item.variantName)
      .replace(/\{face\}/g, formatFace(item.faceValue));
  }
  if (item.line === 'TOPUP') {
    return topupInvoiceGoodsName(item.productSlug) ?? item.variantName;
  }
  if (item.line === 'ESIM') {
    const variant = item.variantName.trim();
    const product = item.productName.trim();
    if (!product || variant.toLowerCase().includes(product.toLowerCase())) return variant;
    // "eSIM Châu Á" + "Châu Á — 500 MB" → "eSIM Châu Á — 500 MB".
    const destination = /^esim\s+(.+)$/i.exec(product)?.[1].toLowerCase();
    if (destination && variant.toLowerCase().startsWith(destination)) {
      const rest = variant.slice(destination.length);
      if (!rest || /^[\s\-–—,:]/.test(rest)) return `eSIM ${variant}`;
    }
    return `${product} - ${variant}`;
  }
  return esaleInvoiceGoodsName({
    productSlug: item.productSlug,
    faceValue: item.faceValue,
    fallbackName: item.variantName,
  });
}

function roundTo(value: number, decimals: number): number {
  return Number(value.toFixed(decimals));
}

/**
 * Splits the line total so VAT stays within 1đ of AmountWithoutVAT × rate.
 * The unit price keeps decimals so Quantity × UnitPrice still rounds to the line amount.
 */
export function splitInvoiceLine(
  unitPriceInclVat: number,
  quantity: number,
  vatRatePct: number,
  lineTotalInclVat?: number,
) {
  const amount = roundVnd(lineTotalInclVat ?? roundVnd(unitPriceInclVat) * quantity);
  const amountWithoutVat = roundVnd(amount / (1 + vatRatePct / 100));
  return {
    unitPriceExclVat: roundTo(amountWithoutVat / quantity, UNIT_PRICE_DECIMALS),
    amountWithoutVat,
    vatAmount: amount - amountWithoutVat,
    amount,
  };
}

/**
 * Topup: quantity = face × order qty (ĐVT VND), unit price keeps decimals like 0.90909.
 * Line total still equals what the customer paid (sell price × order qty).
 */
export function splitTopupInvoiceLine(
  unitPriceInclVat: number,
  orderQuantity: number,
  faceValue: number,
  vatRatePct: number,
  lineTotalInclVat?: number,
) {
  const qty = Math.round(orderQuantity);
  const face = Math.round(faceValue);
  if (qty < 1 || face < 1) {
    throw new EInvoiceSkipError('INVALID_AMOUNT', 'Nạp cước thiếu mệnh giá hoặc số lượng');
  }
  const amount = roundVnd(lineTotalInclVat ?? roundVnd(unitPriceInclVat) * qty);
  const amountWithoutVat = roundVnd(amount / (1 + vatRatePct / 100));
  const quantity = face * qty;
  const unitPriceExclVat = roundTo(amountWithoutVat / quantity, TOPUP_UNIT_PRICE_DECIMALS);
  return {
    quantity,
    unitPriceExclVat,
    amountWithoutVat,
    vatAmount: amount - amountWithoutVat,
    amount,
  };
}

export function buildMisaInvoice(
  order: EInvoiceOrderInput,
  settings: ResolvedEInvoiceSettings,
  invDate: string,
): BuiltMisaInvoice {
  if (order.items.length === 0) {
    throw new EInvoiceSkipError('NO_ITEMS', 'Đơn không có dòng hàng');
  }
  const noteLines = settings.showOrderCode ? 1 : 0;
  if (order.items.length + noteLines > MISA_MAX_LINES_PER_INVOICE) {
    throw new EInvoiceSkipError('TOO_MANY_LINES', 'Đơn vượt 400 dòng hàng/hóa đơn');
  }

  const details: MisaInvoiceDetail[] = [];
  const taxGroups = new Map<string, MisaTaxRateInfo>();
  let totalWithoutVat = 0;
  let totalVat = 0;
  let total = 0;

  let unitPriceDecimals = 0;

  order.items.forEach((item, index) => {
    const lineConfig = settings.lines[item.line];
    const orderQty = Math.round(item.quantity);
    const lineTotal = item.lineTotalInclVat ?? item.unitPriceInclVat * orderQty;
    if (!Number.isFinite(item.unitPriceInclVat) || item.unitPriceInclVat <= 0 || orderQty < 1 || !(lineTotal > 0)) {
      throw new EInvoiceSkipError('INVALID_AMOUNT', `Dòng ${item.sku} có giá hoặc số lượng không hợp lệ`);
    }
    const ratePct = vatRatePctFor(lineConfig, invDate);
    const vatRateName = `${ratePct}%`;
    const name = sanitizeInvoiceText(invoiceGoodsName(item, lineConfig.goodsNameTemplate));
    if (!name) {
      throw new EInvoiceSkipError('EMPTY_GOODS_NAME', `Dòng ${item.sku} không có tên hàng hóa`);
    }

    const isTopup = item.line === 'TOPUP';
    const split = isTopup
      ? splitTopupInvoiceLine(item.unitPriceInclVat, orderQty, item.faceValue, ratePct, item.lineTotalInclVat)
      : {
          quantity: orderQty,
          ...splitInvoiceLine(item.unitPriceInclVat, orderQty, ratePct, item.lineTotalInclVat),
        };
    if (isTopup) unitPriceDecimals = TOPUP_UNIT_PRICE_DECIMALS;
    else if (!Number.isInteger(split.unitPriceExclVat)) {
      unitPriceDecimals = Math.max(unitPriceDecimals, UNIT_PRICE_DECIMALS);
    }

    const itemCode = isTopup
      ? sanitizeInvoiceText(topupInvoiceItemCode(item.productSlug) ?? item.sku).slice(0, 50)
      : sanitizeInvoiceText(item.sku).slice(0, 50);
    const unitName = isTopup ? 'VND' : sanitizeInvoiceText(lineConfig.unitName);

    details.push({
      ItemType: 1,
      SortOrder: index + 1,
      LineNumber: index + 1,
      ItemCode: itemCode,
      ItemName: name.slice(0, 500),
      UnitName: unitName,
      Quantity: split.quantity,
      UnitPrice: split.unitPriceExclVat,
      AmountOC: split.amountWithoutVat,
      Amount: split.amountWithoutVat,
      DiscountRate: 0,
      DiscountAmountOC: 0,
      DiscountAmount: 0,
      AmountWithoutVATOC: split.amountWithoutVat,
      AmountWithoutVAT: split.amountWithoutVat,
      VATRateName: vatRateName,
      VATAmountOC: split.vatAmount,
      VATAmount: split.vatAmount,
    });

    const group = taxGroups.get(vatRateName) ?? {
      VATRateName: vatRateName,
      AmountWithoutVATOC: 0,
      VATAmountOC: 0,
    };
    group.AmountWithoutVATOC += split.amountWithoutVat;
    group.VATAmountOC += split.vatAmount;
    taxGroups.set(vatRateName, group);

    totalWithoutVat += split.amountWithoutVat;
    totalVat += split.vatAmount;
    total += split.amount;
  });

  if (settings.showOrderCode) {
    details.push({
      ItemType: 4,
      SortOrder: null,
      LineNumber: details.length + 1,
      ItemName: `Mã đơn hàng: ${sanitizeInvoiceText(order.orderCode)}`,
      Quantity: 0,
      UnitPrice: 0,
      AmountOC: 0,
      Amount: 0,
      DiscountRate: 0,
      DiscountAmountOC: 0,
      DiscountAmount: 0,
      AmountWithoutVATOC: 0,
      AmountWithoutVAT: 0,
      VATRateName: null,
      VATAmountOC: 0,
      VATAmount: 0,
    });
  }

  const email = order.receiverEmail?.trim() ?? '';
  const buyer = order.buyer ?? { kind: 'consumer' as const };
  // Consumer invoices are never emailed; only customers who requested an invoice receive one.
  const sendEmail =
    buyer.kind === 'company' && settings.sendEmail && email.length > 0 && email.length <= 255;
  const buyerFields =
    buyer.kind === 'company'
      ? {
          BuyerLegalName: sanitizeInvoiceText(buyer.legalName).slice(0, 400),
          BuyerTaxCode: buyer.taxCode,
          BuyerAddress: sanitizeInvoiceText(buyer.address).slice(0, 400),
        }
      : {
          BuyerFullName: sanitizeInvoiceText(settings.buyerFullName),
        };
  const receiverName = buyer.kind === 'company' ? sanitizeInvoiceText(buyer.legalName).slice(0, 255) : '';

  const invoice: MisaInvoiceData = {
    RefID: order.orderId,
    InvSeries: seriesForDate(settings.invSeries, invDate),
    ...(settings.invTemplateNo ? { InvTemplateNo: settings.invTemplateNo } : {}),
    InvDate: invDate,
    CurrencyCode: 'VND',
    ExchangeRate: 1,
    PaymentMethodName: settings.paymentMethodName,
    IsInvoiceSummary: false,
    IsSendEmail: sendEmail,
    ...(sendEmail ? { ReceiverName: receiverName, ReceiverEmail: email } : {}),
    ...buyerFields,
    BuyerOrderCode: order.orderCode,
    TotalSaleAmountOC: totalWithoutVat,
    TotalSaleAmount: totalWithoutVat,
    TotalDiscountAmountOC: 0,
    TotalDiscountAmount: 0,
    TotalAmountWithoutVATOC: totalWithoutVat,
    TotalAmountWithoutVAT: totalWithoutVat,
    TotalVATAmountOC: totalVat,
    TotalVATAmount: totalVat,
    TotalAmountOC: total,
    TotalAmount: total,
    TotalAmountInWords: vndInWords(total),
    OriginalInvoiceDetail: details,
    TaxRateInfo: Array.from(taxGroups.values()),
    OptionUserDefined: {
      MainCurrency: 'VND',
      QuantityDecimalDigits: '0',
      UnitPriceOCDecimalDigits: String(unitPriceDecimals),
      UnitPriceDecimalDigits: String(unitPriceDecimals),
      AmountOCDecimalDigits: '0',
      AmountDecimalDigits: '0',
      CoefficientDecimalDigits: '2',
      ExchangRateDecimalDigits: '0',
    },
  };

  return {
    invoice,
    totals: { amountWithoutVat: totalWithoutVat, vatAmount: totalVat, amount: total },
  };
}

/** Invoice date in Vietnam time (MISA InvDate, yyyy-MM-dd). */
export function vietnamInvoiceDate(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
