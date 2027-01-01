import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import {
  EInvoiceDocumentStatus,
  FulfillmentStatus,
  OrderChannel,
  OrderPaymentStatus,
  Prisma,
  RefundRequestStatus,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';
import { EXCLUDE_ADMIN_TEST_ORDERS } from '../../order/entities/commercial-order.where';
import { ACTIVE_ORDER_WHERE } from '../../order/entities/order.constants';
import {
  EINVOICE_QUEUE_STATUSES,
  einvoiceIssuedWhere,
  einvoiceListWhere,
  orderCreatedInRange,
  taxStatusWhere,
} from '../entities/einvoice-list-filter';

const DELIVERY_EVENT_TYPES = [
  'CARD_DELIVERED',
  'TOPUP_SUCCESS',
  'DATA_SUCCESS',
  'ORDER_DELIVERED',
  'PROVIDER_SUCCESS',
] as const;

export const EINVOICE_ORDER_SELECT = {
  id: true,
  orderCode: true,
  createdAt: true,
  updatedAt: true,
  guestEmail: true,
  chargeCurrency: true,
  sellAmount: true,
  customerPaid: true,
  invoiceRequired: true,
  invoiceMetadata: true,
  clientTrace: true,
  channel: true,
  agentId: true,
  paymentStatus: true,
  fulfillmentStatus: true,
  deletedAt: true,
  user: { select: { email: true } },
  orderItems: {
    orderBy: { createdAt: 'asc' },
    select: {
      quantity: true,
      unitPrice: true,
      totalAmount: true,
      variant: {
        select: {
          sku: true,
          name: true,
          type: true,
          faceValue: true,
          product: { select: { slug: true, name: true, homeService: true } },
        },
      },
      esimQuote: { select: { providerMode: true } },
    },
  },
  orderEvents: {
    where: { eventType: { in: [...DELIVERY_EVENT_TYPES] } },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true, eventType: true },
  },
} satisfies Prisma.OrderSelect;

export type EInvoiceOrderRow = Prisma.OrderGetPayload<{ select: typeof EINVOICE_ORDER_SELECT }>;

/** Retail orders that are paid and delivered. Agent / admin-test stay out; company invoices are included. */
export function eligibleOrderWhere(startFrom: Date): Prisma.OrderWhereInput {
  return {
    AND: [
      ACTIVE_ORDER_WHERE,
      EXCLUDE_ADMIN_TEST_ORDERS,
      {
        channel: OrderChannel.B2C,
        agentId: null,
        paymentStatus: OrderPaymentStatus.PAID,
        fulfillmentStatus: FulfillmentStatus.COMPLETED,
        createdAt: { gte: startFrom },
        einvoiceDocument: { is: null },
      },
    ],
  };
}

const FINISHED_INVOICE_STATUSES: EInvoiceDocumentStatus[] = [
  EInvoiceDocumentStatus.ISSUED,
  EInvoiceDocumentStatus.DRAFTED,
];

export const RESOLVED_MANUAL = 'MANUAL_HANDLED';
export const RESOLVED_CANCELLED = 'CANCELLED_BY_ADMIN';
export const RESOLVED_CODES = [RESOLVED_MANUAL, RESOLVED_CANCELLED];
/** A DRAFTED document whose draft is no longer on MISA. */
export const DRAFT_MISSING = 'DRAFT_MISSING';
const LEASE_KEY = 'state.einvoice.lease';

/** Paid + delivered retail orders whose invoice is missing or not yet drafted/issued. */
export function gapOrderWhere(since: Date): Prisma.OrderWhereInput {
  return {
    AND: [
      ACTIVE_ORDER_WHERE,
      EXCLUDE_ADMIN_TEST_ORDERS,
      {
        channel: OrderChannel.B2C,
        agentId: null,
        paymentStatus: OrderPaymentStatus.PAID,
        fulfillmentStatus: FulfillmentStatus.COMPLETED,
        createdAt: { gte: since },
        OR: [
          { einvoiceDocument: { is: null } },
          {
            einvoiceDocument: {
              status: { notIn: FINISHED_INVOICE_STATUSES },
              OR: [{ lastErrorCode: null }, { lastErrorCode: { notIn: RESOLVED_CODES } }],
            },
          },
          { einvoiceDocument: { status: EInvoiceDocumentStatus.DRAFTED, lastErrorCode: DRAFT_MISSING } },
        ],
      },
    ],
  };
}

export interface EInvoiceListQuery {
  status?: EInvoiceDocumentStatus;
  q?: string;
  taxStatus?: number;
  range?: { from: Date; toExclusive: Date };
  page: number;
  pageSize: number;
}

@Injectable()
export class EInvoiceRepository {
  constructor(private readonly prisma: PrismaService) {}

  findEligibleOrders(startFrom: Date, limit: number) {
    return this.prisma.order.findMany({
      where: eligibleOrderWhere(startFrom),
      orderBy: { createdAt: 'asc' },
      take: limit,
      select: EINVOICE_ORDER_SELECT,
    });
  }

  findOrderForInvoice(orderId: string) {
    return this.prisma.order.findUnique({ where: { id: orderId }, select: EINVOICE_ORDER_SELECT });
  }

  findOrderIdByCode(orderCode: string) {
    return this.prisma.order.findUnique({ where: { orderCode }, select: { id: true } });
  }

  findOrderCode(orderId: string) {
    return this.prisma.order.findUnique({ where: { id: orderId }, select: { orderCode: true } });
  }

  findGapOrders(since: Date, limit: number) {
    return this.prisma.order.findMany({
      where: gapOrderWhere(since),
      orderBy: { createdAt: 'asc' },
      take: limit,
      select: {
        id: true,
        orderCode: true,
        createdAt: true,
        sellAmount: true,
        customerPaid: true,
        einvoiceDocument: { select: { status: true, lastErrorCode: true } },
      },
    });
  }

  countGapOrders(since: Date) {
    return this.prisma.order.count({ where: gapOrderWhere(since) });
  }

  findOrderScope(orderId: string) {
    return this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        channel: true,
        agentId: true,
        paymentStatus: true,
        fulfillmentStatus: true,
        invoiceRequired: true,
        deletedAt: true,
      },
    });
  }

  /** Returns null when another tick already created the document (unique order_id/ref_id). */
  async createDocument(data: Prisma.EInvoiceDocumentUncheckedCreateInput) {
    try {
      return await this.prisma.eInvoiceDocument.create({ data });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return null;
      }
      throw error;
    }
  }

  findById(id: string) {
    return this.prisma.eInvoiceDocument.findUnique({
      where: { id },
      include: { order: { select: { orderCode: true, createdAt: true } } },
    });
  }

  findByOrderId(orderId: string) {
    return this.prisma.eInvoiceDocument.findUnique({ where: { orderId } });
  }

  async claimPending(now: Date, limit: number) {
    const candidates = await this.prisma.eInvoiceDocument.findMany({
      where: {
        status: EInvoiceDocumentStatus.PENDING,
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
      select: { id: true },
    });
    if (candidates.length === 0) return [];
    const ids = candidates.map((c) => c.id);
    await this.prisma.eInvoiceDocument.updateMany({
      where: { id: { in: ids }, status: EInvoiceDocumentStatus.PENDING },
      data: { status: EInvoiceDocumentStatus.PUBLISHING, publishingAt: now, attempts: { increment: 1 } },
    });
    return this.prisma.eInvoiceDocument.findMany({
      where: { id: { in: ids }, status: EInvoiceDocumentStatus.PUBLISHING, publishingAt: now },
      orderBy: { createdAt: 'asc' },
    });
  }

  async claimOne(id: string, now: Date) {
    const result = await this.prisma.eInvoiceDocument.updateMany({
      where: { id, status: EInvoiceDocumentStatus.PENDING },
      data: { status: EInvoiceDocumentStatus.PUBLISHING, publishingAt: now, attempts: { increment: 1 } },
    });
    if (result.count === 0) return null;
    return this.prisma.eInvoiceDocument.findUnique({ where: { id } });
  }

  /** PUBLISHING rows left behind by a crash or timeout go back to PENDING; MISA dedupes on RefID. */
  releaseStalePublishing(olderThan: Date) {
    return this.prisma.eInvoiceDocument.updateMany({
      where: { status: EInvoiceDocumentStatus.PUBLISHING, publishingAt: { lt: olderThan } },
      data: { status: EInvoiceDocumentStatus.PENDING, nextAttemptAt: null },
    });
  }

  update(id: string, data: Prisma.EInvoiceDocumentUpdateInput) {
    return this.prisma.eInvoiceDocument.update({ where: { id }, data });
  }

  /** Admin retry: only from states that cannot be in flight or already issued. */
  requeue(id: string) {
    return this.prisma.eInvoiceDocument.updateMany({
      where: {
        id,
        status: {
          in: [
            EInvoiceDocumentStatus.NEEDS_REVIEW,
            EInvoiceDocumentStatus.SKIPPED,
            EInvoiceDocumentStatus.DRY_RUN,
          ],
        },
        OR: [{ lastErrorCode: null }, { lastErrorCode: { notIn: RESOLVED_CODES } }],
      },
      data: {
        status: EInvoiceDocumentStatus.PENDING,
        nextAttemptAt: null,
        attempts: 0,
        lastErrorCode: null,
        lastErrorMessage: null,
      },
    });
  }

  /** Lets queued documents run on the next tick after an admin resumes. */
  wakePending() {
    return this.prisma.eInvoiceDocument.updateMany({
      where: { status: EInvoiceDocumentStatus.PENDING, nextAttemptAt: { not: null } },
      data: { nextAttemptAt: null },
    });
  }

  /** Holds queued invoices of orders created before a newly chosen cut-over. */
  holdBeforeStart(startFrom: Date) {
    return this.prisma.eInvoiceDocument.updateMany({
      where: { status: EInvoiceDocumentStatus.PENDING, order: { createdAt: { lt: startFrom } } },
      data: {
        status: EInvoiceDocumentStatus.NEEDS_REVIEW,
        nextAttemptAt: null,
        lastErrorCode: 'BEFORE_START',
        lastErrorMessage: 'Đơn tạo trước mốc bắt đầu mới. Đưa vào chờ nếu vẫn muốn xuất, hoặc đóng hóa đơn.',
      },
    });
  }

  /** Moves rehearsal documents into the live queue once dry run is switched off. */
  promoteDryRuns(startFrom: Date) {
    return this.prisma.eInvoiceDocument.updateMany({
      where: { status: EInvoiceDocumentStatus.DRY_RUN, order: { createdAt: { gte: startFrom } } },
      data: { status: EInvoiceDocumentStatus.PENDING, nextAttemptAt: null, attempts: 0 },
    });
  }

  /** Conditional status change so a concurrent worker cannot be overwritten. */
  updateIfStatus(id: string, statuses: EInvoiceDocumentStatus[], data: Prisma.EInvoiceDocumentUpdateManyMutationInput) {
    return this.prisma.eInvoiceDocument.updateMany({ where: { id, status: { in: statuses } }, data });
  }

  /** Deletes only the exact version that was inspected. */
  deleteIfUnchanged(doc: {
    id: string;
    status: EInvoiceDocumentStatus;
    attempts: number;
    lastErrorCode: string | null;
  }) {
    return this.prisma.eInvoiceDocument.deleteMany({
      where: {
        id: doc.id,
        status: doc.status,
        attempts: doc.attempts,
        lastErrorCode: doc.lastErrorCode,
      },
    });
  }

  updateOrderInvoice(orderId: string, invoiceRequired: boolean, invoiceMetadata: Prisma.InputJsonValue) {
    return this.prisma.order.update({ where: { id: orderId }, data: { invoiceRequired, invoiceMetadata } });
  }

  findDraftedToSync(limit: number) {
    return this.prisma.eInvoiceDocument.findMany({
      where: { status: EInvoiceDocumentStatus.DRAFTED },
      orderBy: { updatedAt: 'asc' },
      take: limit,
    });
  }

  findIssuedToCheck(since: Date, limit: number) {
    return this.prisma.eInvoiceDocument.findMany({
      where: {
        status: EInvoiceDocumentStatus.ISSUED,
        transactionId: { not: null },
        issuedAt: { gte: since },
        lastErrorCode: null,
      },
      orderBy: { updatedAt: 'asc' },
      take: limit,
    });
  }

  findIssuedRefunded(limit: number) {
    return this.prisma.eInvoiceDocument.findMany({
      where: {
        status: { in: FINISHED_INVOICE_STATUSES },
        order: {
          OR: [
            { paymentStatus: OrderPaymentStatus.REFUNDED },
            { refundRequests: { some: { status: RefundRequestStatus.SUCCEEDED } } },
          ],
        },
        OR: [{ lastErrorCode: null }, { lastErrorCode: { not: 'ORDER_REFUNDED' } }],
      },
      include: { order: { select: { orderCode: true, paymentStatus: true } } },
      take: limit,
    });
  }

  /** Cross-process lease so the API and the worker never publish on one series at the same time. */
  async acquireLease(owner: string, ttlMs: number): Promise<boolean> {
    const now = Date.now();
    const value = JSON.stringify({ owner, until: now + ttlMs });
    const rows = await this.prisma.$queryRaw<Array<{ key: string }>>`
      INSERT INTO system_settings (id, key, value, created_at, updated_at)
      VALUES (${randomUUID()}::uuid, ${LEASE_KEY}, ${value}::jsonb, now(), now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
      WHERE COALESCE((system_settings.value->>'until')::bigint, 0) < ${BigInt(now)}
         OR system_settings.value->>'owner' = ${owner}
      RETURNING key`;
    return rows.length > 0;
  }

  async releaseLease(owner: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE system_settings SET value = '{}'::jsonb, updated_at = now()
      WHERE key = ${LEASE_KEY} AND value->>'owner' = ${owner}`;
  }

  async list(query: EInvoiceListQuery) {
    const where = einvoiceListWhere(query);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.eInvoiceDocument.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { order: { select: { orderCode: true, createdAt: true } } },
      }),
      this.prisma.eInvoiceDocument.count({ where }),
    ]);
    return { items, total };
  }

  async countByStatus(range?: { from: Date; toExclusive: Date }) {
    if (!range) {
      return this.prisma.eInvoiceDocument.groupBy({ by: ['status'], _count: { _all: true } });
    }
    const [dated, queued] = await Promise.all([
      this.prisma.eInvoiceDocument.groupBy({
        by: ['status'],
        where: {
          status: { notIn: EINVOICE_QUEUE_STATUSES },
          ...orderCreatedInRange(range),
        },
        _count: { _all: true },
      }),
      this.prisma.eInvoiceDocument.groupBy({
        by: ['status'],
        where: { status: { in: EINVOICE_QUEUE_STATUSES } },
        _count: { _all: true },
      }),
    ]);
    return [...dated, ...queued];
  }

  /** Issued invoice money for the finance page. Drafts, queue, and skipped rows stay out. */
  async issuedTotals(range?: { from: Date; toExclusive: Date }) {
    const where = einvoiceIssuedWhere(range);
    const [agg, taxAccepted] = await Promise.all([
      this.prisma.eInvoiceDocument.aggregate({
        where,
        _count: { _all: true },
        _sum: {
          totalAmountWithoutVat: true,
          totalVatAmount: true,
          totalAmount: true,
        },
      }),
      this.prisma.eInvoiceDocument.count({
        where: { AND: [where, taxStatusWhere(2)] },
      }),
    ]);
    return {
      issuedCount: agg._count._all,
      taxAcceptedCount: taxAccepted,
      amountWithoutVat: (agg._sum.totalAmountWithoutVat ?? new Prisma.Decimal(0)).toFixed(2),
      vatAmount: (agg._sum.totalVatAmount ?? new Prisma.Decimal(0)).toFixed(2),
      amount: (agg._sum.totalAmount ?? new Prisma.Decimal(0)).toFixed(2),
    };
  }
}
