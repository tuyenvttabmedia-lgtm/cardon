import { Injectable } from '@nestjs/common';
import {
  EInvoiceDocumentStatus,
  FulfillmentStatus,
  OrderChannel,
  OrderPaymentStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';
import { EXCLUDE_ADMIN_TEST_ORDERS } from '../../order/entities/commercial-order.where';
import { ACTIVE_ORDER_WHERE } from '../../order/entities/order.constants';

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
  user: { select: { email: true } },
  orderItems: {
    orderBy: { createdAt: 'asc' },
    select: {
      quantity: true,
      unitPrice: true,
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
    orderBy: { createdAt: 'desc' },
    take: 1,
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
          { einvoiceDocument: { status: { notIn: FINISHED_INVOICE_STATUSES } } },
        ],
      },
    ],
  };
}

export interface EInvoiceListQuery {
  status?: EInvoiceDocumentStatus;
  q?: string;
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

  async list(query: EInvoiceListQuery) {
    const q = query.q?.trim();
    const where: Prisma.EInvoiceDocumentWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              { order: { orderCode: { contains: q, mode: 'insensitive' } } },
              { invNo: { contains: q } },
              { transactionId: { contains: q } },
            ],
          }
        : {}),
    };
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

  countByStatus() {
    return this.prisma.eInvoiceDocument.groupBy({ by: ['status'], _count: { _all: true } });
  }
}
