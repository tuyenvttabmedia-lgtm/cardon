import {
  BadRequestException,
  ForbiddenException,
  ConflictException,
  HttpStatus,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { FulfillmentStatus, OrderPaymentStatus, Prisma } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { ErrorCode } from '../../../common/constants/error-codes.constants';
import { AppHttpException } from '../../../common/exceptions/app-http.exception';
import { PrismaService } from '../../../database/prisma.service';
import { CardEncryptionService } from '../../provider/services/card-encryption.service';
import { PricingService } from '../../product/services/pricing.service';
import { ProviderMappingRepository } from '../../product/repositories/provider-mapping.repository';
import { VariantRepository } from '../../product/repositories/variant.repository';
import { SettingsStoreService } from '../../settings/services/settings-store.service';
import { calculateCustomerPaid, calculateProfit } from '../../payment/entities/payment-fee.engine';
import { AuthenticatedUser } from '../../auth/interfaces/authenticated-user.interface';
import { vietnamDayBounds, vietnamDayEndInclusive } from '../../../common/utils/vietnam-time.util';
import { AdminOrderQueryDto } from '../dto/admin-order-query.dto';
import {
  CreateOrderDto,
  RETAIL_ORDER_MAX_QUANTITY_PER_LINE,
} from '../dto/create-order.dto';
import { UpdateOrderNoteDto } from '../dto/update-order.dto';
import {
  DEFAULT_PAYMENT_TIMEOUT_MINUTES,
  EXTERNAL_QR_MIN_TIMEOUT_MINUTES,
  requiresExtendedPaymentWindow,
} from '../entities/order.constants';
import {
  generateOrderCode,
  generateTransactionId,
} from '../entities/order-code.generator';
import { mapOrder } from '../entities/order.mapper';
import { assertCanModifyOrderMetadata, assertCanMarkPaid, assertPaymentTransition } from '../entities/order-state.machine';
import { OrderRepository } from '../repositories/order.repository';
import { OrderAuditService } from './order-audit.service';
import { EsimOrderService } from '../../esim/esim-order.service';
import {
  resolveRetailMarket,
  retailMarketAllowsHomeService,
  VN_ONLY_MARKET_NOTICE,
  type RetailMarket,
} from '../../product/entities/retail-market';
import { assertRetailCheckoutActor } from '../entities/retail-checkout-actor';

function buildClientTrace(
  dto: CreateOrderDto,
  user: AuthenticatedUser | undefined,
  requestMeta?: { ip?: string | null; userAgent?: string | null },
): Prisma.InputJsonValue {
  return {
    customerId: user?.id ?? null,
    customerEmail: user?.email ?? dto.guestEmail ?? null,
    phone: dto.guestPhone ?? null,
    ipAddress: requestMeta?.ip ?? null,
    userAgent: requestMeta?.userAgent ?? null,
    locale: dto.locale === 'en' ? 'en' : 'vi',
    deviceInfo: (dto.clientDeviceInfo ?? null) as Prisma.InputJsonValue,
    capturedAt: new Date().toISOString(),
  };
}

interface ResolvedLineItem {
  variantId: string;
  quantity: number;
  unitPrice: Decimal;
  faceValue: Decimal;
  lineDiscount: Decimal;
  lineTotal: Decimal;
  lineProviderCost: Decimal;
}

@Injectable()
export class OrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orderRepository: OrderRepository,
    private readonly variantRepository: VariantRepository,
    private readonly pricingService: PricingService,
    private readonly mappingRepository: ProviderMappingRepository,
    private readonly settingsStore: SettingsStoreService,
    private readonly orderAuditService: OrderAuditService,
    private readonly cardEncryption: CardEncryptionService,
    @Optional() private readonly esimOrders?: EsimOrderService,
  ) {}

  async createOrder(
    dto: CreateOrderDto,
    user?: AuthenticatedUser,
    requestMeta?: { ip?: string | null; userAgent?: string | null; countryCode?: string | null },
    checkoutIdempotencyKey?: string,
  ) {
    assertRetailCheckoutActor(user);
    const isGuest = !user;
    if (isGuest && !dto.guestEmail) {
      throw new BadRequestException('guestEmail is required for guest checkout');
    }

    if (dto.invoiceRequired) {
      if (
        !dto.companyName?.trim() ||
        !dto.taxCode?.trim() ||
        !dto.address?.trim() ||
        !dto.invoiceEmail?.trim()
      ) {
        throw new BadRequestException(
          'companyName, taxCode, address, and invoiceEmail are required when invoiceRequired is true',
        );
      }
      const taxCode = dto.taxCode.trim().replace(/\s+/g, '');
      if (!/^(\d{10}(-\d{3})?|\d{12})$/.test(taxCode)) {
        throw new BadRequestException('taxCode must be a valid Vietnam MST (10 or 12 digits, or 10-3 branch)');
      }
      dto.taxCode = taxCode;
      dto.companyName = dto.companyName.trim();
      dto.address = dto.address.trim();
      dto.invoiceEmail = dto.invoiceEmail.trim().toLowerCase();
    }

    const idemKey = checkoutIdempotencyKey?.trim() || undefined;
    if (idemKey) {
      const existing = await this.orderRepository.findByCheckoutIdempotencyKey(idemKey);
      if (existing) {
        this.assertCheckoutIdempotencyAccess(existing, user, dto.guestEmail);
        return mapOrder(existing);
      }
    }

    const esimLane = await this.classifyEsimLane(dto);
    if (esimLane === 'mixed') {
      throw new BadRequestException('eSIM orders cannot include other product types');
    }
    if (esimLane === 'esim') {
      if (!this.esimOrders) {
        throw new BadRequestException('eSIM sales are disabled');
      }
      return this.esimOrders.create(dto, user, requestMeta);
    }

    const retailMarket = resolveRetailMarket(requestMeta?.countryCode);
    const lineItems = await this.resolveLineItems(dto, retailMarket);
    const sellAmount = lineItems.reduce(
      (sum, item) => sum.add(item.lineTotal),
      new Decimal(0),
    );
    const faceValue = lineItems.reduce(
      (sum, item) => sum.add(item.faceValue.mul(item.quantity)),
      new Decimal(0),
    );
    const discountAmount = lineItems.reduce(
      (sum, item) => sum.add(item.lineDiscount),
      new Decimal(0),
    );
    const providerCost = lineItems.reduce(
      (sum, item) => sum.add(item.lineProviderCost),
      new Decimal(0),
    );

    const paymentMethod = this.resolvePaymentMethod(dto.paymentMethodCode);
    const sellAmountNumber = Number(sellAmount.toFixed(0));
    const feeBearerMode = this.settingsStore.resolvePaymentFeeBearerMode();
    const feeResult = calculateCustomerPaid(
      sellAmountNumber,
      paymentMethod.percentageFee,
      paymentMethod.fixedFee,
      feeBearerMode,
    );
    const paymentFeeAmount = new Decimal(feeResult.paymentFee);
    const customerPaid = new Decimal(feeResult.totalPayment);
    const profit = new Decimal(
      calculateProfit(feeResult.totalPayment, feeResult.paymentFee, Number(providerCost.toFixed(0))),
    );

    const orderLimits = this.settingsStore.resolveOrderConfig();
    const maxAmount = isGuest
      ? orderLimits.guestMaxOrderAmount ?? 0
      : orderLimits.customerMaxOrderAmount ?? 0;
    if (maxAmount > 0 && Number(customerPaid) > maxAmount) {
      throw new AppHttpException(
        ErrorCode.ORDER_AMOUNT_LIMIT,
        'Đơn hàng vượt quá giới hạn.',
        HttpStatus.BAD_REQUEST,
        { limit: maxAmount, current: Number(customerPaid) },
      );
    }

    const paymentTimeoutMinutes = Math.max(
      await this.getPaymentTimeoutMinutes(),
      // MegaPay giữ phiên VA/VNPAYQR 30 phút. Nếu CardOn hết hạn sớm hơn, khách có thể
      // tạo phiên cùng số tiền trong lúc phiên cũ còn sống và MegaPay trả FL_902.
      requiresExtendedPaymentWindow(paymentMethod.methodCode)
        ? EXTERNAL_QR_MIN_TIMEOUT_MINUTES
        : 0,
    );
    const paymentExpiresAt = new Date(
      Date.now() + paymentTimeoutMinutes * 60_000,
    );

    const orderCode = generateOrderCode();
    const txnCode = generateTransactionId();

    const invoiceMetadata = dto.invoiceRequired
      ? {
          companyName: dto.companyName,
          taxCode: dto.taxCode,
          address: dto.address,
          invoiceEmail: dto.invoiceEmail,
        }
      : {};

    let order;
    try {
      order = await this.prisma.$transaction(async (tx) => {
        const financialTransaction =
          await this.orderRepository.createFinancialTransaction(tx, {
            transactionId: txnCode,
            amount: customerPaid,
          });

        const created = await this.orderRepository.createWithTransaction(tx, {
          orderCode,
          transactionId: financialTransaction.id,
          userId: user?.id,
          guestEmail: isGuest ? dto.guestEmail : user?.email,
          guestPhone: dto.guestPhone,
          isGuestOrder: isGuest,
          invoiceRequired: dto.invoiceRequired ?? false,
          invoiceMetadata,
          customerNote: dto.customerNote,
          clientTrace: buildClientTrace(dto, user, requestMeta),
          totalAmount: customerPaid,
          faceValue,
          sellAmount,
          discountAmount,
          paymentMethodCode: paymentMethod.methodCode,
          methodDisplayName: paymentMethod.displayName,
          paymentGateway: paymentMethod.gatewayCode,
          settlementType: paymentMethod.settlementType,
          paymentFeePercent: new Decimal(paymentMethod.percentageFee),
          paymentFeeFixed: new Decimal(paymentMethod.fixedFee),
          paymentFeeAmount,
          customerPaid,
          providerCost,
          profit,
          paymentExpiresAt,
          checkoutIdempotencyKey: idemKey,
        });

        for (const item of lineItems) {
          await this.orderRepository.createOrderItem(tx, {
            orderId: created.id,
            variantId: item.variantId,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discount: item.lineDiscount,
            totalAmount: item.lineTotal,
          });
        }

        return tx.order.findFirst({
          where: { id: created.id },
          include: {
            orderItems: {
              include: {
                variant: { select: { sku: true, name: true } },
              },
            },
          },
        });
      });
    } catch (error) {
      if (
        idemKey &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const raced = await this.orderRepository.findByCheckoutIdempotencyKey(idemKey);
        if (raced) {
          this.assertCheckoutIdempotencyAccess(raced, user, dto.guestEmail);
          return mapOrder(raced);
        }
      }
      throw error;
    }

    if (!order) {
      throw new ConflictException('Order creation failed');
    }

    await this.orderAuditService.recordOrderCreated({
      orderId: order.id,
      actorUserId: user?.id,
      metadata: {
        orderCode: order.orderCode,
        isGuestOrder: order.isGuestOrder,
        totalAmount: customerPaid.toFixed(2),
        paymentMethodCode: paymentMethod.methodCode,
        customerPaid: customerPaid.toFixed(2),
      },
    });

    return mapOrder(order);
  }

  listCustomerOrders(userId: string) {
    return this.orderRepository
      .findManyByUserId(userId)
      .then((orders) => orders.map((order) => mapOrder(order)));
  }

  async getCustomerOrder(orderId: string, userId: string) {
    const order = await this.orderRepository.findByIdForUser(orderId, userId);
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return mapOrder(order);
  }

  async lookupGuestOrder(orderCode: string, email: string) {
    const order = await this.orderRepository.findByCodeForGuest(
      orderCode,
      email.trim(),
    );
    if (!order) {
      throw new NotFoundException(
        'Không tìm thấy đơn hàng. Kiểm tra lại mã đơn và email đã dùng khi mua.',
      );
    }
    return mapOrder(order);
  }

  async getGuestOrderCards(orderCode: string, email: string) {
    return this.getGuestOrderCardsSummary(orderCode, email);
  }

  async getCustomerOrderCards(orderId: string, userId: string) {
    return this.getCustomerOrderCardsSummary(orderId, userId);
  }

  requireGuestEmailForDelivery(): never {
    throw new BadRequestException('email is required for guest order delivery lookup');
  }

  async getGuestOrderCardsSummary(orderCode: string, email: string) {
    const order = await this.orderRepository.findByCodeForGuestWithCards(
      orderCode,
      email.trim(),
    );
    if (!order) {
      throw new NotFoundException(
        'Không tìm thấy đơn hàng. Kiểm tra lại mã đơn và email đã dùng khi mua.',
      );
    }
    return this.buildMaskedCardsResponse(order);
  }

  async getCustomerOrderCardsSummary(orderId: string, userId: string) {
    const order = await this.orderRepository.findByIdForUserWithCards(
      orderId,
      userId,
    );
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return this.buildMaskedCardsResponse(order);
  }

  private buildMaskedCardsResponse(order: {
    orderCode: string;
    paymentStatus: OrderPaymentStatus;
    fulfillmentStatus: FulfillmentStatus;
    orderItems: Array<{
      cardRecords: Array<{
        id: string;
        encryptedSerial: string;
        pinViewCount: number;
        pinFirstViewedAt: Date | null;
      }>;
    }>;
  }) {
    if (
      order.paymentStatus !== OrderPaymentStatus.PAID ||
      order.fulfillmentStatus !== FulfillmentStatus.COMPLETED
    ) {
      throw new ForbiddenException('Cards are not available for this order yet');
    }

    const cards: Array<{
      id: string;
      serial: string;
      pinMasked: string;
      pinViewCount: number;
      pinFirstViewedAt: string | null;
    }> = [];
    for (const item of order.orderItems) {
      for (const card of item.cardRecords) {
        cards.push({
          id: card.id,
          serial: this.cardEncryption.decrypt(card.encryptedSerial),
          pinMasked: '************',
          pinViewCount: card.pinViewCount,
          pinFirstViewedAt: card.pinFirstViewedAt?.toISOString() ?? null,
        });
      }
    }

    return {
      orderCode: order.orderCode,
      cards,
    };
  }

  listAdminOrders(query: AdminOrderQueryDto) {
    return this.orderRepository
      .findManyAdmin({
        paymentStatus: query.paymentStatus,
        fulfillmentStatus: query.fulfillmentStatus,
        dateFrom: query.dateFrom ? vietnamDayBounds(query.dateFrom).start : undefined,
        dateTo: query.dateTo ? vietnamDayEndInclusive(query.dateTo) : undefined,
        skip: query.skip,
        take: query.take,
      })
      .then((orders) => orders.map((order) => mapOrder(order)));
  }

  async getAdminOrder(orderId: string) {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return mapOrder(order);
  }

  async updateCustomerNote(orderId: string, dto: UpdateOrderNoteDto) {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    assertCanModifyOrderMetadata({
      paymentStatus: order.paymentStatus,
      fulfillmentStatus: order.fulfillmentStatus,
    });

    const updated = await this.orderRepository.updateCustomerNote(
      orderId,
      dto.customerNote ?? null,
    );

    return mapOrder(updated);
  }

  async markPaid(orderId: string, paymentId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.markPaidInTransaction(tx, orderId, paymentId);
    });
  }

  async markPaidInTransaction(
    tx: import('@prisma/client').Prisma.TransactionClient,
    orderId: string,
    paymentId: string,
  ): Promise<void> {
    const order = await tx.order.findFirst({
      where: { id: orderId, deletedAt: null },
      select: {
        paymentStatus: true,
        paymentExpiresAt: true,
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    assertCanMarkPaid({
      paymentStatus: order.paymentStatus,
      paymentExpiresAt: order.paymentExpiresAt,
    });
    assertPaymentTransition(order.paymentStatus, OrderPaymentStatus.PAID);

    await this.orderRepository.updatePaymentStatus(
      orderId,
      OrderPaymentStatus.PAID,
      tx,
    );
    await this.orderRepository.linkActivePayment(orderId, paymentId, tx);
    await this.orderRepository.completeB2cFinancialTransaction(orderId, tx);
  }

  /** Admin manual review — allow EXPIRED or late WAITING_PAYMENT orders. */
  async markPaidAfterManualReviewInTransaction(
    tx: import('@prisma/client').Prisma.TransactionClient,
    orderId: string,
    paymentId: string,
  ): Promise<void> {
    const order = await tx.order.findFirst({
      where: { id: orderId, deletedAt: null },
      select: { paymentStatus: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.paymentStatus === OrderPaymentStatus.PAID) {
      return;
    }

    if (
      order.paymentStatus !== OrderPaymentStatus.WAITING_PAYMENT &&
      order.paymentStatus !== OrderPaymentStatus.EXPIRED
    ) {
      throw new BadRequestException(
        'Order cannot be marked paid from manual review',
      );
    }

    await this.orderRepository.updatePaymentStatus(
      orderId,
      OrderPaymentStatus.PAID,
      tx,
    );
    await this.orderRepository.linkActivePayment(orderId, paymentId, tx);
    await this.orderRepository.completeB2cFinancialTransaction(orderId, tx);
  }

  async markPaymentFailed(orderId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.markPaymentFailedInTransaction(tx, orderId);
    });
  }

  async markPaymentFailedInTransaction(
    tx: import('@prisma/client').Prisma.TransactionClient,
    orderId: string,
  ): Promise<void> {
    const order = await tx.order.findFirst({
      where: { id: orderId, deletedAt: null },
      select: { paymentStatus: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    assertPaymentTransition(order.paymentStatus, OrderPaymentStatus.FAILED);
    await this.orderRepository.updatePaymentStatus(
      orderId,
      OrderPaymentStatus.FAILED,
      tx,
    );
    await this.orderRepository.failB2cFinancialTransaction(orderId, tx);
  }

  private assertCheckoutIdempotencyAccess(
    order: { userId: string | null; guestEmail: string | null },
    user?: AuthenticatedUser,
    guestEmail?: string,
  ): void {
    if (order.userId) {
      if (!user?.id || user.id !== order.userId) {
        throw new NotFoundException('Order not found');
      }
      return;
    }
    const expected = (order.guestEmail ?? '').trim().toLowerCase();
    const provided = (guestEmail ?? '').trim().toLowerCase();
    if (!expected || !provided || expected !== provided) {
      throw new NotFoundException('Order not found');
    }
  }

  private resolvePaymentMethod(code?: string) {
    if (code?.trim()) {
      const method = this.settingsStore.resolvePaymentMethod(code);
      if (!method) {
        throw new BadRequestException('Payment method is not available');
      }
      return method;
    }

    const methods = this.settingsStore.getPublicPaymentMethods();
    if (!methods.length) {
      throw new BadRequestException('No payment methods are available');
    }
    const fallback = this.settingsStore.resolvePaymentMethod(methods[0].methodCode);
    if (!fallback) {
      throw new BadRequestException('No payment methods are available');
    }
    return fallback;
  }

  private async resolveLineItems(
    dto: CreateOrderDto,
    market: RetailMarket,
  ): Promise<ResolvedLineItem[]> {
    const resolved: ResolvedLineItem[] = [];

    for (const item of dto.items) {
      if (item.quantity < 1 || item.quantity > RETAIL_ORDER_MAX_QUANTITY_PER_LINE) {
        throw new BadRequestException('Order line quantity is out of range');
      }
      const variant = await this.variantRepository.findActiveById(item.variantId);
      if (!variant) {
        throw new BadRequestException(
          `Variant ${item.variantId} is not available`,
        );
      }

      if (
        !retailMarketAllowsHomeService(
          market,
          variant.product?.homeService,
          String(variant.type),
        )
      ) {
        throw new BadRequestException(VN_ONLY_MARKET_NOTICE);
      }

      const dataEnabled = this.settingsStore.resolveSystemConfig().customerDataEnabled === true;
      if (
        !dataEnabled &&
        (variant.type === 'DATA' || variant.product.homeService === 'DATA')
      ) {
        throw new AppHttpException(
          ErrorCode.SERVICE_UNAVAILABLE,
          'Dịch vụ nạp data tạm ngưng.',
          HttpStatus.BAD_REQUEST,
        );
      }

      const unitPriceStr = await this.pricingService.getCustomerPrice(
        item.variantId,
      );
      const unitPrice = new Decimal(unitPriceStr);
      const faceValue = new Decimal(variant.faceValue);
      const perUnitDiscount = Decimal.max(new Decimal(0), faceValue.sub(unitPrice));
      const lineDiscount = perUnitDiscount.mul(item.quantity);
      const lineTotal = unitPrice.mul(item.quantity);

      const lowestCost = await this.mappingRepository.findLowestActiveCost(
        item.variantId,
      );
      const lineProviderCost = lowestCost
        ? new Decimal(lowestCost.providerCost).mul(item.quantity)
        : new Decimal(0);

      resolved.push({
        variantId: item.variantId,
        quantity: item.quantity,
        unitPrice,
        faceValue,
        lineDiscount,
        lineTotal,
        lineProviderCost,
      });
    }

    return resolved;
  }

  private async classifyEsimLane(
    dto: CreateOrderDto,
  ): Promise<'none' | 'esim' | 'mixed'> {
    let esim = 0;
    let other = 0;
    for (const item of dto.items) {
      const variant = await this.variantRepository.findActiveById(item.variantId);
      if (!variant) {
        if (esim > 0) {
          throw new BadRequestException(`Variant ${item.variantId} is not available`);
        }
        continue;
      }
      if (String(variant.type) === 'ESIM') esim += 1;
      else other += 1;
    }
    if (esim > 0 && other > 0) return 'mixed';
    if (esim > 0) return 'esim';
    return 'none';
  }

  private async getPaymentTimeoutMinutes(): Promise<number> {
    const setting = await this.prisma.systemSetting.findUnique({
      where: { key: 'payment.timeout_minutes' },
    });

    const value = setting?.value;
    const configured =
      typeof value === 'number' && value > 0
        ? value
        : DEFAULT_PAYMENT_TIMEOUT_MINUTES;

    // Never shorter than the MegaPay session floor (also the product default).
    return Math.max(configured, DEFAULT_PAYMENT_TIMEOUT_MINUTES);
  }
}
