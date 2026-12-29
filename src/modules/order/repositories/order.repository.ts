import { Injectable } from '@nestjs/common';
import {
  FinancialTransactionStatus,
  FinancialTransactionType,
  FulfillmentStatus,
  OrderChannel,
  OrderPaymentStatus,
  PaymentSettlementType,
  Prisma,
} from '@prisma/client';
import {
  exactInsensitiveFilter,
  isExactInsensitiveMatch,
} from '../../../common/utils/exact-insensitive-match.util';
import { PrismaService } from '../../../database/prisma.service';
import { ACTIVE_ORDER_WHERE } from '../entities/order.constants';

const ORDER_INCLUDE = {
  orderItems: {
    include: {
      variant: {
        select: { sku: true, name: true },
      },
    },
  },
} satisfies Prisma.OrderInclude;

const ORDER_INCLUDE_WITH_CARDS = {
  orderItems: {
    include: {
      variant: {
        select: { sku: true, name: true, type: true, product: { select: { name: true } } },
      },
      esimQuote: {
        select: { providerProductCode: true },
      },
      esimProfile: {
        select: {
          id: true,
          installSecretEnc: true,
          iccid: true,
          sharingLink: true,
          sharingAccessCode: true,
        },
      },
      cardRecords: {
        select: {
          id: true,
          encryptedSerial: true,
          encryptedPin: true,
          pinViewCount: true,
          pinFirstViewedAt: true,
          viewCount: true,
          firstViewedAt: true,
        },
      },
    },
  },
  orderEvents: {
    orderBy: { createdAt: 'asc' as const },
    select: {
      eventType: true,
      createdAt: true,
    },
  },
} satisfies Prisma.OrderInclude;

export interface CreateOrderRecordInput {
  orderCode: string;
  transactionId: string;
  userId?: string;
  guestEmail?: string;
  guestPhone?: string;
  isGuestOrder: boolean;
  invoiceRequired: boolean;
  invoiceMetadata: Prisma.InputJsonValue;
  customerNote?: string;
  clientTrace?: Prisma.InputJsonValue;
  totalAmount: Prisma.Decimal;
  faceValue: Prisma.Decimal;
  sellAmount: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  paymentMethodCode: string;
  methodDisplayName: string;
  paymentGateway: string;
  settlementType: PaymentSettlementType;
  paymentFeePercent: Prisma.Decimal;
  paymentFeeFixed: Prisma.Decimal;
  paymentFeeAmount: Prisma.Decimal;
  customerPaid: Prisma.Decimal;
  providerCost: Prisma.Decimal;
  profit: Prisma.Decimal;
  paymentExpiresAt: Date;
  catalogCurrency?: string | null;
  catalogAmount?: Prisma.Decimal | null;
  chargeCurrency?: string | null;
  chargeAmount?: Prisma.Decimal | null;
  costCurrency?: string | null;
  costAmount?: Prisma.Decimal | null;
  fxRateId?: string | null;
  fxRateValue?: Prisma.Decimal | null;
  fxAsOf?: Date | null;
  esimMarket?: string | null;
  pricingLockedAt?: Date | null;
  checkoutIdempotencyKey?: string | null;
}

export interface CreateOrderItemRecordInput {
  orderId: string;
  variantId: string;
  quantity: number;
  unitPrice: Prisma.Decimal;
  discount: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
}

@Injectable()
export class OrderRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string) {
    return this.prisma.order.findFirst({
      where: { id, ...ACTIVE_ORDER_WHERE },
      include: ORDER_INCLUDE,
    });
  }

  findByIdForUser(id: string, userId: string) {
    return this.prisma.order.findFirst({
      where: { id, userId, ...ACTIVE_ORDER_WHERE },
      include: ORDER_INCLUDE,
    });
  }

  async findByCodeForGuest(orderCode: string, guestEmail: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        ...ACTIVE_ORDER_WHERE,
        // Guest lookup must not open account-owned orders via user.email.
        isGuestOrder: true,
        userId: null,
        orderCode: exactInsensitiveFilter(orderCode),
        guestEmail: exactInsensitiveFilter(guestEmail),
      },
      include: ORDER_INCLUDE,
    });
    return this.keepExactGuestMatch(order, guestEmail, orderCode);
  }

  async findByCodeForGuestWithCards(orderCode: string, guestEmail: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        ...ACTIVE_ORDER_WHERE,
        isGuestOrder: true,
        userId: null,
        orderCode: exactInsensitiveFilter(orderCode),
        guestEmail: exactInsensitiveFilter(guestEmail),
      },
      include: ORDER_INCLUDE_WITH_CARDS,
    });
    return this.keepExactGuestMatch(order, guestEmail, orderCode);
  }

  private keepExactGuestMatch<T extends { orderCode: string; guestEmail: string | null }>(
    order: T | null,
    guestEmail: string,
    orderCode?: string,
  ): T | null {
    if (!order || !isExactInsensitiveMatch(order.guestEmail, guestEmail)) return null;
    if (orderCode !== undefined && !isExactInsensitiveMatch(order.orderCode, orderCode)) {
      return null;
    }
    return order;
  }

  findByIdForUserWithCards(id: string, userId: string) {
    return this.prisma.order.findFirst({
      where: { id, userId, ...ACTIVE_ORDER_WHERE },
      include: ORDER_INCLUDE_WITH_CARDS,
    });
  }

  findByIdForUserWithDelivery(id: string, userId: string) {
    return this.findByIdForUserWithCards(id, userId);
  }

  findByCodeForGuestWithDelivery(orderCode: string, guestEmail: string) {
    return this.findByCodeForGuestWithCards(orderCode, guestEmail);
  }

  async findByIdForGuestWithDelivery(orderId: string, guestEmail: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        ...ACTIVE_ORDER_WHERE,
        isGuestOrder: true,
        userId: null,
        guestEmail: exactInsensitiveFilter(guestEmail),
      },
      include: ORDER_INCLUDE_WITH_CARDS,
    });
    return this.keepExactGuestMatch(order, guestEmail);
  }

  findAiraloPackageByCode(providerPackageId: string) {
    return this.prisma.esimAiraloPackage.findUnique({
      where: { providerPackageId },
      select: {
        title: true,
        dataAmountMb: true,
        isUnlimited: true,
        validityDays: true,
        fupClear: true,
        lifecycle: true,
        rawSafeMeta: true,
        variant: { select: { name: true, metadata: true } },
      },
    });
  }

  incrementCardPinView(cardId: string, isFirstView: boolean, viewedAt: Date) {
    return this.prisma.cardRecord.update({
      where: { id: cardId },
      data: {
        pinViewCount: { increment: 1 },
        viewCount: { increment: 1 },
        ...(isFirstView
          ? {
              pinFirstViewedAt: viewedAt,
              firstViewedAt: viewedAt,
            }
          : {}),
      },
    });
  }

  findManyByUserId(userId: string) {
    return this.prisma.order.findMany({
      where: { userId, ...ACTIVE_ORDER_WHERE },
      include: ORDER_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  findManyAdmin(filters: {
    paymentStatus?: OrderPaymentStatus;
    fulfillmentStatus?: FulfillmentStatus;
    dateFrom?: Date;
    dateTo?: Date;
    skip?: number;
    take?: number;
  }) {
    const where: Prisma.OrderWhereInput = { ...ACTIVE_ORDER_WHERE };

    if (filters.paymentStatus) {
      where.paymentStatus = filters.paymentStatus;
    }
    if (filters.fulfillmentStatus) {
      where.fulfillmentStatus = filters.fulfillmentStatus;
    }
    if (filters.dateFrom || filters.dateTo) {
      where.createdAt = {};
      if (filters.dateFrom) {
        where.createdAt.gte = filters.dateFrom;
      }
      if (filters.dateTo) {
        where.createdAt.lte = filters.dateTo;
      }
    }

    return this.prisma.order.findMany({
      where,
      include: ORDER_INCLUDE,
      orderBy: { createdAt: 'desc' },
      skip: filters.skip,
      take: filters.take ?? 50,
    });
  }

  findWaitingPaymentExpired(now: Date) {
    return this.prisma.order.findMany({
      where: {
        paymentStatus: OrderPaymentStatus.WAITING_PAYMENT,
        paymentExpiresAt: { lt: now },
        ...ACTIVE_ORDER_WHERE,
      },
      select: { id: true, orderCode: true },
    });
  }

  createWithTransaction(
    tx: Prisma.TransactionClient,
    input: CreateOrderRecordInput,
  ) {
    return tx.order.create({
      data: {
        orderCode: input.orderCode,
        transactionId: input.transactionId,
        userId: input.userId,
        guestEmail: input.guestEmail,
        guestPhone: input.guestPhone,
        isGuestOrder: input.isGuestOrder,
        channel: OrderChannel.B2C,
        invoiceRequired: input.invoiceRequired,
        invoiceMetadata: input.invoiceMetadata,
        customerNote: input.customerNote,
        clientTrace: input.clientTrace ?? {},
        totalAmount: input.totalAmount,
        faceValue: input.faceValue,
        sellAmount: input.sellAmount,
        discountAmount: input.discountAmount,
        paymentMethodCode: input.paymentMethodCode,
        methodDisplayName: input.methodDisplayName,
        paymentGateway: input.paymentGateway,
        settlementType: input.settlementType,
        paymentFeePercent: input.paymentFeePercent,
        paymentFeeFixed: input.paymentFeeFixed,
        paymentFeeAmount: input.paymentFeeAmount,
        customerPaid: input.customerPaid,
        providerCost: input.providerCost,
        profit: input.profit,
        catalogCurrency: input.catalogCurrency,
        catalogAmount: input.catalogAmount,
        chargeCurrency: input.chargeCurrency,
        chargeAmount: input.chargeAmount,
        costCurrency: input.costCurrency,
        costAmount: input.costAmount,
        fxRateId: input.fxRateId,
        fxRateValue: input.fxRateValue,
        fxAsOf: input.fxAsOf,
        esimMarket: input.esimMarket,
        pricingLockedAt: input.pricingLockedAt,
        paymentStatus: OrderPaymentStatus.WAITING_PAYMENT,
        fulfillmentStatus: FulfillmentStatus.PENDING,
        paymentExpiresAt: input.paymentExpiresAt,
        checkoutIdempotencyKey: input.checkoutIdempotencyKey ?? undefined,
      },
      include: ORDER_INCLUDE,
    });
  }

  findByCheckoutIdempotencyKey(checkoutIdempotencyKey: string) {
    return this.prisma.order.findFirst({
      where: {
        checkoutIdempotencyKey,
        ...ACTIVE_ORDER_WHERE,
      },
      include: ORDER_INCLUDE,
    });
  }

  createFinancialTransaction(
    tx: Prisma.TransactionClient,
    input: {
      transactionId: string;
      amount: Prisma.Decimal;
    },
  ) {
    return tx.financialTransaction.create({
      data: {
        transactionId: input.transactionId,
        type: FinancialTransactionType.B2C_CHECKOUT,
        amount: input.amount,
        status: FinancialTransactionStatus.PENDING,
      },
    });
  }

  /**
   * B2C ledger settlement. Scoped to B2C_CHECKOUT so agent HOLD/RELEASE rows
   * can never be touched from the retail payment path.
   */
  private settleB2cFinancialTransaction(
    orderId: string,
    status: FinancialTransactionStatus,
    fromStatuses: FinancialTransactionStatus[],
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    return client.financialTransaction.updateMany({
      where: {
        type: FinancialTransactionType.B2C_CHECKOUT,
        status: { in: fromStatuses },
        deletedAt: null,
        orders: { some: { id: orderId } },
      },
      data: { status },
    });
  }

  /** Customer money received. A later fulfillment failure does not reverse this. */
  completeB2cFinancialTransaction(orderId: string, tx?: Prisma.TransactionClient) {
    return this.settleB2cFinancialTransaction(
      orderId,
      FinancialTransactionStatus.COMPLETED,
      [FinancialTransactionStatus.PENDING, FinancialTransactionStatus.FAILED],
      tx,
    );
  }

  /** Payment failed or the payment window expired — no money was collected. */
  failB2cFinancialTransaction(orderId: string, tx?: Prisma.TransactionClient) {
    return this.settleB2cFinancialTransaction(
      orderId,
      FinancialTransactionStatus.FAILED,
      [FinancialTransactionStatus.PENDING],
      tx,
    );
  }

  createOrderItem(tx: Prisma.TransactionClient, input: CreateOrderItemRecordInput) {
    return tx.orderItem.create({
      data: {
        orderId: input.orderId,
        variantId: input.variantId,
        quantity: input.quantity,
        unitPrice: input.unitPrice,
        discount: input.discount,
        totalAmount: input.totalAmount,
      },
    });
  }

  updatePaymentStatus(
    id: string,
    paymentStatus: OrderPaymentStatus,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    return client.order.update({
      where: { id },
      data: { paymentStatus },
    });
  }

  updateCustomerNote(id: string, customerNote: string | null) {
    return this.prisma.order.update({
      where: { id },
      data: { customerNote },
      include: ORDER_INCLUDE,
    });
  }

  linkActivePayment(id: string, paymentId: string, tx?: Prisma.TransactionClient) {
    const client = tx ?? this.prisma;
    return client.order.update({
      where: { id },
      data: { paymentId },
    });
  }

  findByIdWithPaymentFields(id: string) {
    return this.prisma.order.findFirst({
      where: { id, ...ACTIVE_ORDER_WHERE },
      select: {
        id: true,
        userId: true,
        isGuestOrder: true,
        paymentStatus: true,
        paymentExpiresAt: true,
        paymentId: true,
        totalAmount: true,
      },
    });
  }
}
