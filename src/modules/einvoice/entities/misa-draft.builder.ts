import { MisaInvoiceData } from './misa-invoice.builder';

export type MisaDraftInvoice = Record<string, unknown>;

/** /invoiceweb/insert caps ReceiverEmail at 50 characters. */
export const MISA_DRAFT_EMAIL_MAX = 50;

function field(row: Record<string, unknown>, name: string): string {
  const key = name in row ? name : Object.keys(row).find((k) => k.toLowerCase() === name.toLowerCase());
  const value = key ? row[key] : undefined;
  return value == null ? '' : String(value).trim();
}

/** True when a draft already stored on MISA carries the same buyer, date and amount. */
export function sameDraftContent(stored: Record<string, unknown>, next: MisaDraftInvoice): boolean {
  const text = (name: string) => field(stored, name).toLowerCase() === field(next, name).toLowerCase();
  return (
    Math.round(Number(field(stored, 'TotalAmount'))) === Math.round(Number(field(next, 'TotalAmount'))) &&
    Math.round(Number(field(stored, 'TotalVATAmount'))) === Math.round(Number(field(next, 'TotalVATAmount'))) &&
    field(stored, 'InvDate').slice(0, 10) === field(next, 'InvDate').slice(0, 10) &&
    ['AccountObjectTaxCode', 'AccountObjectName', 'AccountObjectAddress', 'ContactName', 'ReceiverEmail'].every(text)
  );
}

/** "8%" → 8, "KCT" / "KKKNT" (no VAT) → 0. */
export function vatRateFromName(name: string): number {
  const match = /^(\d+(?:[.,]\d+)?)\s*%?$/.exec(name.trim());
  return match ? Number(match[1].replace(',', '.')) : 0;
}

function compact<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== '')) as T;
}

/**
 * Maps the publishing payload to the web-app draft schema of `POST /invoiceweb/insert`.
 * The result only ever creates a DRAFT in meInvoice — it carries no signing / issuing instruction.
 */
export function toMisaDraftInvoice(
  invoice: MisaInvoiceData,
  templateId: string,
  nowIso: string = new Date().toISOString(),
): MisaDraftInvoice {
  return compact({
    RefID: invoice.RefID,
    InvoiceTemplateID: templateId,
    InvSeries: invoice.InvSeries,
    InvDate: invoice.InvDate,
    AccountObjectName: invoice.BuyerLegalName,
    AccountObjectTaxCode: invoice.BuyerTaxCode,
    AccountObjectAddress: invoice.BuyerAddress,
    ContactName: invoice.BuyerFullName,
    ReceiverName: invoice.ReceiverName,
    ReceiverEmail: invoice.ReceiverEmail,
    BuyerOrderCode: invoice.BuyerOrderCode,
    PaymentMethod: invoice.PaymentMethodName,
    CurrencyCode: invoice.CurrencyCode,
    ExchangeRate: invoice.ExchangeRate,
    DiscountRate: 0,
    TotalSaleAmountOC: invoice.TotalSaleAmountOC,
    TotalSaleAmount: invoice.TotalSaleAmount,
    TotalDiscountAmountOC: 0,
    TotalDiscountAmount: 0,
    TotalVATAmountOC: invoice.TotalVATAmountOC,
    TotalVATAmount: invoice.TotalVATAmount,
    TotalAmountOC: invoice.TotalAmountOC,
    TotalAmount: invoice.TotalAmount,
    TotalAmountInWords: invoice.TotalAmountInWords,
    CreatedDate: nowIso,
    ModifiedDate: nowIso,
    EInvoiceStatus: 1,
    InvoiceDetails: invoice.OriginalInvoiceDetail.map((d, index) => ({
      InventoryItemType: d.ItemType === 4 ? 3 : 0,
      InventoryItemCode: d.ItemCode,
      Description: d.ItemName,
      SortOrderView: d.ItemType === 4 ? null : index + 1,
      SortOrder: d.LineNumber,
      UnitName: d.UnitName ?? '',
      Quantity: d.Quantity,
      UnitPrice: d.UnitPrice,
      AmountOC: d.AmountOC,
      Amount: d.Amount,
      DiscountRate: 0,
      DiscountAmountOC: 0,
      DiscountAmount: 0,
      VATRate: d.VATRateName === null ? null : vatRateFromName(d.VATRateName),
      VATAmountOC: d.VATAmountOC,
      VATAmount: d.VATAmount,
    })),
  });
}
