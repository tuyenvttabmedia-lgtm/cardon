import { EInvoiceDocumentStatus } from '@prisma/client';
import { einvoiceIssuedWhere, einvoiceListWhere, isEInvoiceQueueStatus } from './einvoice-list-filter';

const range = {
  from: new Date('2027-01-02T00:00:00+07:00'),
  toExclusive: new Date('2027-01-03T00:00:00+07:00'),
};

describe('einvoice list date filter', () => {
  it('keeps pending, publishing and review rows outside the selected day', () => {
    expect(isEInvoiceQueueStatus(EInvoiceDocumentStatus.PENDING)).toBe(true);
    expect(einvoiceListWhere({ status: EInvoiceDocumentStatus.NEEDS_REVIEW, range })).toEqual({
      AND: [{ status: EInvoiceDocumentStatus.NEEDS_REVIEW }],
    });
  });

  it('limits issued rows to the order date and still includes the open queue when showing every status', () => {
    expect(einvoiceListWhere({ status: EInvoiceDocumentStatus.ISSUED, range })).toEqual({
      AND: [
        { status: EInvoiceDocumentStatus.ISSUED },
        { order: { createdAt: { gte: range.from, lt: range.toExclusive } } },
      ],
    });
    expect(einvoiceListWhere({ range })).toEqual({
      AND: [
        {
          OR: [
            { status: { in: ['PENDING', 'PUBLISHING', 'NEEDS_REVIEW'] } },
            { order: { createdAt: { gte: range.from, lt: range.toExclusive } } },
          ],
        },
      ],
    });
  });

  it('counts only issued invoices in the selected order-date range', () => {
    expect(einvoiceIssuedWhere(range)).toEqual({
      status: EInvoiceDocumentStatus.ISSUED,
      order: { createdAt: { gte: range.from, lt: range.toExclusive } },
    });
    expect(einvoiceIssuedWhere()).toEqual({ status: EInvoiceDocumentStatus.ISSUED });
  });
});
