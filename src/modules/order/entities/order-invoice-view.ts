import { Prisma } from '@prisma/client';

export interface OrderInvoiceView {
  companyName: string;
  taxCode: string;
  address: string;
  invoiceEmail: string | null;
}

/** Company invoice details the customer entered at checkout, for admin screens. */
export function mapOrderInvoiceView(
  order: { invoiceRequired: boolean; invoiceMetadata: Prisma.JsonValue | null },
  fallbackEmail: string | null,
): OrderInvoiceView | null {
  if (!order.invoiceRequired) return null;
  const raw =
    order.invoiceMetadata && typeof order.invoiceMetadata === 'object' && !Array.isArray(order.invoiceMetadata)
      ? (order.invoiceMetadata as Record<string, unknown>)
      : {};
  const text = (key: string) => String(raw[key] ?? '').trim();
  return {
    companyName: text('companyName'),
    taxCode: text('taxCode'),
    address: text('address'),
    invoiceEmail: text('invoiceEmail') || fallbackEmail || null,
  };
}
