import { EInvoiceDocumentStatus, Prisma } from '@prisma/client';

/** Queue rows stay visible even when the list is filtered to another day. */
export const EINVOICE_QUEUE_STATUSES: EInvoiceDocumentStatus[] = [
  EInvoiceDocumentStatus.PENDING,
  EInvoiceDocumentStatus.PUBLISHING,
  EInvoiceDocumentStatus.NEEDS_REVIEW,
];

export interface EInvoiceDateRange {
  from: Date;
  toExclusive: Date;
}

export function isEInvoiceQueueStatus(status?: EInvoiceDocumentStatus): boolean {
  return Boolean(status && EINVOICE_QUEUE_STATUSES.includes(status));
}

export function orderCreatedInRange(range: EInvoiceDateRange): Prisma.EInvoiceDocumentWhereInput {
  return { order: { createdAt: { gte: range.from, lt: range.toExclusive } } };
}

/** Issued invoices counted in the selected order-date range. Queue rows are excluded. */
export function einvoiceIssuedWhere(range?: EInvoiceDateRange): Prisma.EInvoiceDocumentWhereInput {
  return {
    status: EInvoiceDocumentStatus.ISSUED,
    ...(range ? orderCreatedInRange(range) : {}),
  };
}

export function taxStatusWhere(taxStatus: number): Prisma.EInvoiceDocumentWhereInput {
  const values = [taxStatus, String(taxStatus)];
  return {
    OR: values.flatMap((value) => [
      { lastResponse: { path: ['SendTaxStatus'], equals: value } },
      { lastResponse: { path: ['sendTaxStatus'], equals: value } },
    ]),
  };
}

export function einvoiceListWhere(query: {
  status?: EInvoiceDocumentStatus;
  q?: string;
  taxStatus?: number;
  range?: EInvoiceDateRange;
}): Prisma.EInvoiceDocumentWhereInput {
  const filters: Prisma.EInvoiceDocumentWhereInput[] = [];
  const q = query.q?.trim();

  if (query.status) filters.push({ status: query.status });
  if (q) {
    filters.push({
      OR: [
        { order: { orderCode: { contains: q, mode: 'insensitive' } } },
        { invNo: { contains: q } },
        { transactionId: { contains: q } },
      ],
    });
  }
  if (query.taxStatus !== undefined) filters.push(taxStatusWhere(query.taxStatus));

  if (query.range && !isEInvoiceQueueStatus(query.status)) {
    if (query.status) {
      filters.push(orderCreatedInRange(query.range));
    } else {
      filters.push({
        OR: [{ status: { in: EINVOICE_QUEUE_STATUSES } }, orderCreatedInRange(query.range)],
      });
    }
  }

  return filters.length > 0 ? { AND: filters } : {};
}
