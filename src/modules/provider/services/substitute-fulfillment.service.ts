import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  FulfillmentStatus,
  OrderEventType,
  OrderItemStatus,
  OrderPaymentStatus,
  Prisma,
  ProductVariantStatus,
  ProductVariantType,
  ProviderProductAvailability,
  ProviderProductMappingStatus,
  ProviderTransactionStatus,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';
import { calculateProfit } from '../../payment/entities/payment-fee.engine';
import { OrderEventService } from '../../order/services/order-event.service';
import {
  allocateSubstituteLineTotals,
  sumFaceValue,
} from '../entities/substitute-fulfillment';
import { FulfillmentResult, ProviderService } from './provider.service';

export type SubstituteLineInput = {
  sku: string;
  quantity: number;
};

@Injectable()
export class SubstituteFulfillmentService {
  private readonly logger = new Logger(SubstituteFulfillmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly providerService: ProviderService,
    private readonly orderEvents: OrderEventService,
  ) {}

  /**
   * Replace undelivered CARD lines with substitute SKUs (same payment), then buy via eSale.
   * Keeps customer_paid / sell_amount / payment_fee; updates face_value, provider_cost, profit.
   */
  async substituteAndFulfill(params: {
    orderId: string;
    lines: SubstituteLineInput[];
    note: string;
    adminId?: string;
  }): Promise<FulfillmentResult & { substituted: true; faceValue: number }> {
    const note = params.note?.trim() ?? '';
    if (note.length < 8) {
      throw new BadRequestException(
        'substitute_fulfill requires note (customer consent / reason, min 8 chars)',
      );
    }
    if (!params.lines?.length) {
      throw new BadRequestException('substitute_fulfill requires lines[]');
    }

    const order = await this.prisma.order.findFirst({
      where: { id: params.orderId, deletedAt: null },
      include: {
        orderItems: {
          include: {
            variant: { select: { type: true, sku: true } },
            cardRecords: { select: { id: true }, take: 1 },
          },
        },
        providerTransactions: {
          where: { deletedAt: null },
          select: { status: true, action: true },
        },
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.paymentStatus !== OrderPaymentStatus.PAID) {
      throw new BadRequestException('Order is not PAID');
    }

    const eligible: FulfillmentStatus[] = [
      FulfillmentStatus.WAITING_ADMIN_RETRY,
      FulfillmentStatus.NEED_MANUAL_REVIEW,
      FulfillmentStatus.FAILED,
    ];
    if (!eligible.includes(order.fulfillmentStatus)) {
      throw new BadRequestException(
        `Order fulfillment ${order.fulfillmentStatus} is not eligible for substitute_fulfill`,
      );
    }

    if (order.orderItems.some((item) => item.cardRecords.length > 0)) {
      throw new ConflictException(
        'Order already has card_records — refuse substitute rewrite (no double delivery)',
      );
    }

    const hasRecoverable = order.providerTransactions.some(
      (txn) =>
        txn.status === ProviderTransactionStatus.TIMEOUT ||
        txn.status === ProviderTransactionStatus.PENDING,
    );
    if (hasRecoverable) {
      throw new ConflictException(
        'Order has TIMEOUT/PENDING provider attempt — recover with checkTransaction before substitute',
      );
    }

    if (
      order.orderItems.some((item) => item.variant.type !== ProductVariantType.CARD)
    ) {
      throw new BadRequestException('substitute_fulfill only supports CARD-only orders');
    }

    const normalized = params.lines.map((line) => ({
      sku: String(line.sku || '')
        .trim()
        .toUpperCase(),
      quantity: Number(line.quantity),
    }));
    if (
      normalized.some(
        (line) => !line.sku || !Number.isInteger(line.quantity) || line.quantity < 1,
      )
    ) {
      throw new BadRequestException('Each line needs sku and integer quantity >= 1');
    }

    const variants = await this.prisma.productVariant.findMany({
      where: {
        sku: { in: normalized.map((line) => line.sku) },
        deletedAt: null,
      },
      include: {
        providerMappings: {
          where: {
            status: ProviderProductMappingStatus.ACTIVE,
            availability: ProviderProductAvailability.AVAILABLE,
          },
          orderBy: { priority: 'desc' },
          take: 1,
        },
      },
    });
    const bySku = new Map(variants.map((variant) => [variant.sku.toUpperCase(), variant]));

    const resolved = normalized.map((line) => {
      const variant = bySku.get(line.sku);
      if (!variant) {
        throw new BadRequestException(`Variant SKU not found: ${line.sku}`);
      }
      if (variant.status !== ProductVariantStatus.ACTIVE) {
        throw new BadRequestException(`Variant ${line.sku} is not ACTIVE`);
      }
      if (variant.type !== ProductVariantType.CARD) {
        throw new BadRequestException(`Variant ${line.sku} is not CARD`);
      }
      if (!variant.providerMappings.length) {
        throw new BadRequestException(
          `Variant ${line.sku} has no ACTIVE+AVAILABLE provider mapping`,
        );
      }
      return {
        sku: line.sku,
        quantity: line.quantity,
        variant,
        faceValue: Number(variant.faceValue),
        providerUnitCost: Number(variant.providerMappings[0].providerCost),
      };
    });

    const customerPaid = Number(order.customerPaid);
    const faceTotal = sumFaceValue(resolved);
    if (faceTotal < customerPaid) {
      throw new BadRequestException(
        `Substitute face ${faceTotal} is below customer_paid ${customerPaid}`,
      );
    }

    const lineTotals = allocateSubstituteLineTotals(
      customerPaid,
      resolved.map((line) => ({
        faceValue: line.faceValue,
        quantity: line.quantity,
      })),
    );
    const expectedProviderCost = resolved.reduce(
      (sum, line) => sum + line.providerUnitCost * line.quantity,
      0,
    );
    const paymentFee = Number(order.paymentFeeAmount);
    const profit = calculateProfit(customerPaid, paymentFee, expectedProviderCost);
    const discountAmount = faceTotal - Number(order.sellAmount);

    const previousLines = order.orderItems.map((item) => ({
      sku: item.variant.sku,
      quantity: item.quantity,
      orderItemId: item.id,
    }));

    await this.prisma.$transaction(async (tx) => {
      await tx.orderItem.deleteMany({ where: { orderId: order.id } });

      for (let index = 0; index < resolved.length; index += 1) {
        const line = resolved[index];
        const totalAmount = new Prisma.Decimal(lineTotals[index]);
        const unitPrice = totalAmount.div(line.quantity).toDecimalPlaces(2);
        await tx.orderItem.create({
          data: {
            orderId: order.id,
            variantId: line.variant.id,
            quantity: line.quantity,
            unitPrice,
            discount: new Prisma.Decimal(0),
            totalAmount,
            status: OrderItemStatus.PENDING,
          },
        });
      }

      const trace =
        order.clientTrace &&
        typeof order.clientTrace === 'object' &&
        !Array.isArray(order.clientTrace)
          ? { ...(order.clientTrace as Record<string, unknown>) }
          : {};

      await tx.order.update({
        where: { id: order.id },
        data: {
          faceValue: new Prisma.Decimal(faceTotal),
          providerCost: new Prisma.Decimal(expectedProviderCost),
          profit: new Prisma.Decimal(profit),
          discountAmount: new Prisma.Decimal(Math.max(0, discountAmount)),
          fulfillmentStatus: FulfillmentStatus.WAITING_ADMIN_RETRY,
          clientTrace: {
            ...trace,
            substituteFulfillment: {
              at: new Date().toISOString(),
              note,
              adminId: params.adminId ?? null,
              previousLines,
              lines: resolved.map((line, index) => ({
                sku: line.sku,
                quantity: line.quantity,
                lineTotal: lineTotals[index],
                providerUnitCost: line.providerUnitCost,
              })),
            },
          } as Prisma.InputJsonValue,
        },
      });
    });

    await this.orderEvents.record(
      order.id,
      OrderEventType.ORDER_NEED_SUPPORT,
      `Giao thay (substitute): ${resolved
        .map((line) => `${line.quantity}×${line.sku}`)
        .join(' + ')}`,
      {
        note,
        previousLines,
        lines: resolved.map((line) => ({
          sku: line.sku,
          quantity: line.quantity,
        })),
        faceValue: faceTotal,
        providerCost: expectedProviderCost,
      },
    );

    this.logger.warn(
      `substitute_fulfill order=${order.orderCode} lines=${resolved
        .map((line) => `${line.quantity}x${line.sku}`)
        .join(',')} face=${faceTotal} cost=${expectedProviderCost}`,
    );

    const result = await this.providerService.retryFulfillment(order.id);

    if (result.fulfillmentStatus === FulfillmentStatus.COMPLETED) {
      // Re-assert costs from SUCCESS txns × qty (mapping unit cost on txn row).
      await this.syncCostsFromSuccessfulBuys(order.id, customerPaid, paymentFee);
    }

    return {
      ...result,
      substituted: true,
      faceValue: faceTotal,
    };
  }

  private async syncCostsFromSuccessfulBuys(
    orderId: string,
    customerPaid: number,
    paymentFee: number,
  ) {
    const successTxns = await this.prisma.providerTransaction.findMany({
      where: {
        orderId,
        deletedAt: null,
        status: ProviderTransactionStatus.SUCCESS,
      },
      select: {
        providerCost: true,
        requestPayload: true,
      },
    });

    let providerCost = 0;
    for (const txn of successTxns) {
      const payload =
        txn.requestPayload && typeof txn.requestPayload === 'object'
          ? (txn.requestPayload as Record<string, unknown>)
          : {};
      const quantity = Number(payload.quantity ?? 1);
      const unit = Number(txn.providerCost ?? 0);
      providerCost += unit * (Number.isFinite(quantity) && quantity > 0 ? quantity : 1);
    }

    if (providerCost <= 0) {
      return;
    }

    const profit = calculateProfit(customerPaid, paymentFee, providerCost);
    await this.prisma.order.update({
      where: { id: orderId },
      data: {
        providerCost: new Prisma.Decimal(providerCost),
        profit: new Prisma.Decimal(profit),
      },
    });
  }
}
