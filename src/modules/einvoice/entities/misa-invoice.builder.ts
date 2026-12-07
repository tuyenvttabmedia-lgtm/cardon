import { esaleInvoiceGoodsName, roundVnd, vndInWords } from '../../finance/entities/vat-invoice.engine';
import {
  EInvoiceLine,
  ResolvedEInvoiceSettings,
  vatRatePctFor,
} from './einvoice-settings';

export const MISA_MAX_LINES_PER_INVOICE = 400;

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
}

export interface EInvoiceOrderInput {
  orderId: string;
  orderCode: string;
  receiverEmail: string | null;
  items: EInvoiceOrderItemInput[];
}

export interface MisaInvoiceDetail {
  ItemType: 1;
  SortOrder: number;
  LineNumber: number;
  ItemCode: string;
  ItemName: string;
  UnitName: string;
  Quantity: number;
  UnitPrice: number;
  AmountOC: number;
  Amount: number;
  DiscountRate: 0;
  DiscountAmountOC: 0;
  DiscountAmount: 0;
  AmountWithoutVATOC: number;
  AmountWithoutVAT: number;
  VATRateName: string;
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
  BuyerFullName: string;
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

export function invoiceGoodsName(item: EInvoiceOrderItemInput, template: string): string {
  if (template) {
    return template
      .replace(/\{product\}/g, item.productName)
      .replace(/\{variant\}/g, item.variantName)
      .replace(/\{face\}/g, formatFace(item.faceValue));
  }
  if (item.line === 'ESIM') {
    const variant = item.variantName.trim();
    const product = item.productName.trim();
    if (!product || variant.toLowerCase().includes(product.toLowerCase())) return variant;
    return `${product} - ${variant}`;
  }
  return esaleInvoiceGoodsName({
    productSlug: item.productSlug,
    faceValue: item.faceValue,
    fallbackName: item.variantName,
  });
}

/**
 * Split per unit so UnitPrice × Quantity = AmountWithoutVAT exactly (0 decimals),
 * and VAT is the residual so the invoice total equals what the customer paid for goods.
 */
export function splitInvoiceLine(unitPriceInclVat: number, quantity: number, vatRatePct: number) {
  const unitIncl = roundVnd(unitPriceInclVat);
  const unitExcl = roundVnd(unitIncl / (1 + vatRatePct / 100));
  const amountWithoutVat = unitExcl * quantity;
  const amount = unitIncl * quantity;
  return {
    unitPriceExclVat: unitExcl,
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
  if (order.items.length > MISA_MAX_LINES_PER_INVOICE) {
    throw new EInvoiceSkipError('TOO_MANY_LINES', 'Đơn vượt 400 dòng hàng/hóa đơn');
  }

  const details: MisaInvoiceDetail[] = [];
  const taxGroups = new Map<string, MisaTaxRateInfo>();
  let totalWithoutVat = 0;
  let totalVat = 0;
  let total = 0;

  order.items.forEach((item, index) => {
    const lineConfig = settings.lines[item.line];
    const quantity = Math.round(item.quantity);
    if (!Number.isFinite(item.unitPriceInclVat) || item.unitPriceInclVat <= 0 || quantity < 1) {
      throw new EInvoiceSkipError('INVALID_AMOUNT', `Dòng ${item.sku} có giá hoặc số lượng không hợp lệ`);
    }
    const ratePct = vatRatePctFor(lineConfig, invDate);
    const split = splitInvoiceLine(item.unitPriceInclVat, quantity, ratePct);
    const vatRateName = `${ratePct}%`;
    const name = sanitizeInvoiceText(invoiceGoodsName(item, lineConfig.goodsNameTemplate));
    if (!name) {
      throw new EInvoiceSkipError('EMPTY_GOODS_NAME', `Dòng ${item.sku} không có tên hàng hóa`);
    }

    details.push({
      ItemType: 1,
      SortOrder: index + 1,
      LineNumber: index + 1,
      ItemCode: sanitizeInvoiceText(item.sku).slice(0, 50),
      ItemName: name.slice(0, 500),
      UnitName: sanitizeInvoiceText(lineConfig.unitName),
      Quantity: quantity,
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

  const email = order.receiverEmail?.trim() ?? '';
  const sendEmail = settings.sendEmail && email.length > 0 && email.length <= 255;

  const invoice: MisaInvoiceData = {
    RefID: order.orderId,
    InvSeries: settings.invSeries,
    ...(settings.invTemplateNo ? { InvTemplateNo: settings.invTemplateNo } : {}),
    InvDate: invDate,
    CurrencyCode: 'VND',
    ExchangeRate: 1,
    PaymentMethodName: settings.paymentMethodName,
    IsInvoiceSummary: false,
    IsSendEmail: sendEmail,
    ...(sendEmail ? { ReceiverName: settings.buyerFullName, ReceiverEmail: email } : {}),
    BuyerFullName: sanitizeInvoiceText(settings.buyerFullName),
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
      UnitPriceOCDecimalDigits: '0',
      UnitPriceDecimalDigits: '0',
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
