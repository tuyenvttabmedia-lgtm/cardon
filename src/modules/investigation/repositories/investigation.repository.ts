import { Injectable } from '@nestjs/common';
import {
  InvestigationBankEvidenceKind,
  InvestigationChannel,
  InvestigationOutcome,
  InvestigationReportKind,
  InvestigationRequestType,
  InvestigationStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';

const CASE_DETAIL_INCLUDE = {
  caseOrders: {
    include: {
      order: {
        select: {
          id: true,
          orderCode: true,
          paymentStatus: true,
          fulfillmentStatus: true,
          totalAmount: true,
          customerPaid: true,
          sellAmount: true,
          channel: true,
          guestEmail: true,
          guestPhone: true,
          isGuestOrder: true,
          clientTrace: true,
          paymentGateway: true,
          paymentMethodCode: true,
          createdAt: true,
          updatedAt: true,
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              phone: true,
            },
          },
          orderItems: {
            select: {
              quantity: true,
              unitPrice: true,
              variant: {
                select: {
                  sku: true,
                  name: true,
                  type: true,
                  product: { select: { name: true, homeService: true } },
                },
              },
              // No encryptedSerial / encryptedPin — count + view timestamps only
              cardRecords: {
                select: {
                  status: true,
                  createdAt: true,
                  firstViewedAt: true,
                  pinFirstViewedAt: true,
                },
              },
            },
          },
          orderEvents: {
            orderBy: { createdAt: 'asc' as const },
            take: 80,
            select: {
              eventType: true,
              message: true,
              createdAt: true,
            },
          },
          providerTransactions: {
            orderBy: { createdAt: 'asc' as const },
            take: 20,
            select: {
              id: true,
              requestId: true,
              status: true,
              action: true,
              providerTransactionId: true,
              providerReference: true,
              createdAt: true,
              updatedAt: true,
              provider: { select: { code: true, name: true } },
            },
          },
        },
      },
      payment: {
        select: {
          id: true,
          paymentReference: true,
          gateway: true,
          gatewayTransactionId: true,
          bankTransactionId: true,
          bankReference: true,
          amount: true,
          currency: true,
          status: true,
          paidAt: true,
          methodCode: true,
          gatewayResponse: true,
          createdAt: true,
        },
      },
      reconcileFields: { orderBy: { fieldKey: 'asc' as const } },
      bankEvidence: { orderBy: { createdAt: 'desc' as const } },
    },
  },
  reconcileFields: { orderBy: { fieldKey: 'asc' as const } },
  reportVersions: { orderBy: { versionNo: 'desc' as const } },
  sendRecords: { orderBy: { sentAt: 'desc' as const } },
  statusEvents: { orderBy: { createdAt: 'asc' as const } },
  createdBy: { select: { id: true, email: true, fullName: true } },
  assignee: { select: { id: true, email: true, fullName: true } },
} satisfies Prisma.InvestigationCaseInclude;

@Injectable()
export class InvestigationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async nextCaseCode(year: number): Promise<string> {
    const row = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.investigationCodeCounter.findUnique({ where: { year } });
      if (!existing) {
        await tx.investigationCodeCounter.create({ data: { year, lastValue: 1 } });
        return 1;
      }
      const updated = await tx.investigationCodeCounter.update({
        where: { year },
        data: { lastValue: { increment: 1 } },
      });
      return updated.lastValue;
    });
    return `INV-${year}-${String(row).padStart(6, '0')}`;
  }

  findOrderWithPayments(orderId: string) {
    return this.prisma.order.findFirst({
      where: { id: orderId, deletedAt: null },
      select: {
        id: true,
        orderCode: true,
        paymentStatus: true,
        fulfillmentStatus: true,
        totalAmount: true,
        customerPaid: true,
        sellAmount: true,
        channel: true,
        guestEmail: true,
        guestPhone: true,
        isGuestOrder: true,
        clientTrace: true,
        paymentGateway: true,
        paymentMethodCode: true,
        paymentId: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
          },
        },
        payments: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            paymentReference: true,
            gateway: true,
            gatewayTransactionId: true,
            bankTransactionId: true,
            bankReference: true,
            amount: true,
            currency: true,
            status: true,
            paidAt: true,
            methodCode: true,
            gatewayResponse: true,
            createdAt: true,
          },
        },
        orderItems: {
          select: {
            quantity: true,
            unitPrice: true,
            variant: {
              select: {
                sku: true,
                name: true,
                type: true,
                product: { select: { name: true, homeService: true } },
              },
            },
            cardRecords: {
              select: {
                status: true,
                createdAt: true,
                firstViewedAt: true,
                pinFirstViewedAt: true,
              },
            },
          },
        },
        orderEvents: {
          orderBy: { createdAt: 'asc' },
          take: 80,
          select: {
            eventType: true,
            message: true,
            createdAt: true,
          },
        },
        providerTransactions: {
          orderBy: { createdAt: 'asc' },
          take: 20,
          select: {
            id: true,
            requestId: true,
            status: true,
            action: true,
            providerTransactionId: true,
            providerReference: true,
            createdAt: true,
            updatedAt: true,
            provider: { select: { code: true, name: true } },
          },
        },
      },
    });
  }

  /**
   * Partner PDF only: encrypted serial + expiry meta. Never selects encryptedPin.
   * Kept separate from CASE_DETAIL_INCLUDE so admin case JSON does not carry serial ciphertext.
   */
  findCardDeliveryItems(orderId: string) {
    return this.prisma.orderItem.findMany({
      where: { orderId },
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
            product: { select: { name: true, homeService: true } },
          },
        },
        cardRecords: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            encryptedSerial: true,
            providerResponse: true,
            status: true,
            createdAt: true,
            firstViewedAt: true,
          },
        },
      },
    });
  }

  findPayment(paymentId: string) {
    return this.prisma.payment.findFirst({
      where: { id: paymentId, deletedAt: null },
    });
  }

  lookupPayments(q: string) {
    const term = q.trim();
    if (!term) return Promise.resolve([]);
    // MegaPay desk uses:
    // - Merchant trx Id → payments.payment_reference (merTrxId)
    // - Transaction ID  → often only gateway_response.trxId (column gateway_transaction_id may be null)
    return this.prisma.payment.findMany({
      where: {
        deletedAt: null,
        OR: [
          { paymentReference: { contains: term, mode: 'insensitive' } },
          { gatewayTransactionId: { contains: term, mode: 'insensitive' } },
          { bankReference: { contains: term, mode: 'insensitive' } },
          { bankTransactionId: { contains: term, mode: 'insensitive' } },
          { order: { orderCode: { contains: term, mode: 'insensitive' } } },
          { gatewayResponse: { path: ['trxId'], string_contains: term } },
          { gatewayResponse: { path: ['TrxId'], string_contains: term } },
          { gatewayResponse: { path: ['transId'], string_contains: term } },
          { gatewayResponse: { path: ['merTrxId'], string_contains: term } },
          { gatewayResponse: { path: ['gatewayTransactionId'], string_contains: term } },
        ],
      },
      take: 20,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        paymentReference: true,
        gateway: true,
        gatewayTransactionId: true,
        gatewayResponse: true,
        bankReference: true,
        amount: true,
        currency: true,
        status: true,
        paidAt: true,
        orderId: true,
        order: { select: { id: true, orderCode: true, paymentStatus: true, fulfillmentStatus: true } },
      },
    });
  }

  createCase(data: {
    code: string;
    channel: InvestigationChannel;
    requestType: InvestigationRequestType;
    counterpartyName: string;
    counterpartyRequestCode: string;
    counterpartyRequestBody: string;
    reason: string;
    receivedAt: Date | null;
    dueAt: Date | null;
    bankName: string;
    bankFtRef: string | null;
    createdByUserId: string;
    orderId: string;
    paymentId: string;
    note?: string | null;
  }) {
    return this.prisma.investigationCase.create({
      data: {
        code: data.code,
        channel: data.channel,
        requestType: data.requestType,
        counterpartyName: data.counterpartyName,
        counterpartyRequestCode: data.counterpartyRequestCode,
        counterpartyRequestBody: data.counterpartyRequestBody,
        reason: data.reason,
        receivedAt: data.receivedAt,
        dueAt: data.dueAt,
        bankName: data.bankName,
        bankFtRef: data.bankFtRef,
        createdByUserId: data.createdByUserId,
        statusEvents: {
          create: {
            fromStatus: null,
            toStatus: InvestigationStatus.DRAFT,
            createdByUserId: data.createdByUserId,
            note: 'Case created',
          },
        },
        caseOrders: {
          create: {
            orderId: data.orderId,
            paymentId: data.paymentId,
            isPrimary: true,
            note: data.note ?? null,
          },
        },
      },
      include: CASE_DETAIL_INCLUDE,
    });
  }

  findById(id: string) {
    return this.prisma.investigationCase.findUnique({
      where: { id },
      include: CASE_DETAIL_INCLUDE,
    });
  }

  findByCode(code: string) {
    return this.prisma.investigationCase.findUnique({
      where: { code },
      include: CASE_DETAIL_INCLUDE,
    });
  }

  /** Read-only aggregates for the admin overview (no secrets, no writes). */
  async statsSource(from: Date | null) {
    const [paid, cases, active] = await Promise.all([
      this.prisma.payment.groupBy({
        by: ['gateway'],
        where: {
          status: 'SUCCESS',
          deletedAt: null,
          ...(from ? { paidAt: { gte: from } } : { paidAt: { not: null } }),
        },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      this.prisma.investigationCase.findMany({
        where: from ? { createdAt: { gte: from } } : {},
        select: {
          status: true,
          outcome: true,
          channel: true,
          requestType: true,
          dueAt: true,
          openedAt: true,
          completedAt: true,
          caseOrders: {
            select: {
              orderId: true,
              payment: { select: { gateway: true, amount: true } },
            },
          },
        },
      }),
      this.prisma.investigationCase.findMany({
        where: {
          status: { in: ['OPEN', 'WAITING_DOCUMENTS', 'READY_FOR_SEND', 'SENT', 'WAITING_RESPONSE'] },
        },
        select: { status: true, dueAt: true },
      }),
    ]);
    return { paid, cases, active };
  }

  async list(params: {
    q?: string;
    status?: InvestigationStatus;
    channel?: InvestigationChannel;
    orderId?: string;
    skip: number;
    take: number;
  }) {
    const where: Prisma.InvestigationCaseWhereInput = {};
    if (params.status) where.status = params.status;
    if (params.channel) where.channel = params.channel;
    if (params.orderId) {
      where.caseOrders = { some: { orderId: params.orderId } };
    }
    if (params.q?.trim()) {
      const q = params.q.trim();
      where.OR = [
        { code: { contains: q, mode: 'insensitive' } },
        { counterpartyRequestCode: { contains: q, mode: 'insensitive' } },
        { bankFtRef: { contains: q, mode: 'insensitive' } },
        {
          caseOrders: {
            some: {
              OR: [
                { order: { orderCode: { contains: q, mode: 'insensitive' } } },
                { payment: { paymentReference: { contains: q, mode: 'insensitive' } } },
                { payment: { gatewayTransactionId: { contains: q, mode: 'insensitive' } } },
              ],
            },
          },
        },
      ];
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.investigationCase.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: params.skip,
        take: params.take,
        include: {
          caseOrders: {
            take: 1,
            where: { isPrimary: true },
            include: {
              order: { select: { id: true, orderCode: true } },
              payment: {
                select: {
                  id: true,
                  paymentReference: true,
                  gateway: true,
                  amount: true,
                  status: true,
                },
              },
            },
          },
          createdBy: { select: { id: true, email: true, fullName: true } },
          assignee: { select: { id: true, email: true, fullName: true } },
          _count: { select: { reportVersions: true, sendRecords: true } },
        },
      }),
      this.prisma.investigationCase.count({ where }),
    ]);

    return { items, total };
  }

  updateDraft(
    id: string,
    data: Prisma.InvestigationCaseUpdateInput,
  ) {
    return this.prisma.investigationCase.update({
      where: { id },
      data,
      include: CASE_DETAIL_INCLUDE,
    });
  }

  async transition(params: {
    id: string;
    fromStatus: InvestigationStatus;
    toStatus: InvestigationStatus;
    note?: string;
    outcome?: InvestigationOutcome | null;
    openedAt?: Date | null;
    completedAt?: Date | null;
    caseSnapshot?: Prisma.InputJsonValue | null;
    userId: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.investigationCase.update({
        where: { id: params.id },
        data: {
          status: params.toStatus,
          outcome: params.outcome === undefined ? undefined : params.outcome,
          openedAt: params.openedAt === undefined ? undefined : params.openedAt,
          completedAt: params.completedAt === undefined ? undefined : params.completedAt,
          caseSnapshot:
            params.caseSnapshot === undefined
              ? undefined
              : params.caseSnapshot === null
                ? Prisma.DbNull
                : params.caseSnapshot,
        },
      });
      await tx.investigationStatusEvent.create({
        data: {
          caseId: params.id,
          fromStatus: params.fromStatus,
          toStatus: params.toStatus,
          note: params.note ?? null,
          createdByUserId: params.userId,
        },
      });
      return updated;
    }).then(() => this.findById(params.id));
  }

  replaceReconcileFields(
    caseId: string,
    caseOrderId: string,
    rows: Array<{
      fieldKey: string;
      cardonValue: string | null;
      gatewayValue: string | null;
      bankValue: string | null;
      status: Prisma.InvestigationReconcileFieldCreateManyInput['status'];
      cardonSource: string | null;
      gatewaySource: string | null;
      bankSource: string | null;
      computedAt: Date;
    }>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.investigationReconcileField.deleteMany({ where: { caseOrderId } });
      if (rows.length) {
        await tx.investigationReconcileField.createMany({
          data: rows.map((r) => ({
            caseId,
            caseOrderId,
            ...r,
          })),
        });
      }
      return tx.investigationReconcileField.findMany({
        where: { caseOrderId },
        orderBy: { fieldKey: 'asc' },
      });
    });
  }

  patchReconcileField(
    caseOrderId: string,
    fieldKey: string,
    data: { staffNote?: string | null; bankValue?: string | null },
  ) {
    return this.prisma.investigationReconcileField.update({
      where: { caseOrderId_fieldKey: { caseOrderId, fieldKey } },
      data,
    });
  }

  createBankEvidence(data: {
    caseId: string;
    caseOrderId: string;
    kind: InvestigationBankEvidenceKind;
    rawPayload: Prisma.InputJsonValue;
    rawStorageKey?: string | null;
    rawChecksum?: string | null;
    normalized: Prisma.InputJsonValue;
    sourceLabel: string;
    collectedAt: Date;
    collectedByUserId: string;
  }) {
    return this.prisma.investigationBankEvidence.create({ data });
  }

  nextVersionNo(caseId: string) {
    return this.prisma.investigationReportVersion
      .aggregate({ where: { caseId }, _max: { versionNo: true } })
      .then((r) => (r._max.versionNo ?? 0) + 1);
  }

  createReportVersion(data: {
    caseId: string;
    versionNo: number;
    kind: InvestigationReportKind;
    reportSnapshot: Prisma.InputJsonValue;
    pdfStorageKey: string;
    sha256: string;
    createdByUserId: string;
    note?: string | null;
  }) {
    return this.prisma.investigationReportVersion.create({ data });
  }

  findReportVersion(caseId: string, versionId: string) {
    return this.prisma.investigationReportVersion.findFirst({
      where: { id: versionId, caseId },
    });
  }

  createSendRecord(data: {
    caseId: string;
    versionId: string;
    sentAt: Date;
    sentByUserId: string;
    recipient: string;
    channel?: string | null;
    counterpartyRequestCode?: string | null;
    note?: string | null;
  }) {
    return this.prisma.investigationSendRecord.create({ data });
  }

  /** Ordered delete: send rows first (Restrict→version), then case cascades the rest. */
  deleteCase(id: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.investigationSendRecord.deleteMany({ where: { caseId: id } });
      await tx.investigationCase.delete({ where: { id } });
    });
  }
}
