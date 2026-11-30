import { describe, expect, it } from 'vitest';
import {
  buildDigitalDeliveryEvidence,
  formatFulfillmentEventMeta,
} from './order-delivery-evidence';
import type { AdminOrderDetail } from '@/types/api';

function baseDetail(): AdminOrderDetail {
  return {
    overview: {
      orderCode: 'ORD-20261129-B1D81D',
      customer: {
        email: 'buyer@example.com',
        phone: '0912345678',
        guestEmail: null,
        guestPhone: null,
        userId: null,
        username: null,
        fullName: null,
      },
      createdAt: '2026-11-29T12:14:20.000Z',
      products: [
        {
          sku: 'GARENA-500K',
          name: 'Garena 500k',
          type: 'CARD',
          quantity: 100,
          faceValue: '500000',
          sellPrice: '497500',
          unitPrice: '497500',
          totalAmount: '49750000',
          deliveryStatus: 'COMPLETED',
        },
      ],
      totalAmount: '49750000',
      paymentStatus: 'PAID',
      fulfillmentStatus: 'COMPLETED',
      pricing: {
        faceValue: '50000000',
        sellAmount: '49750000',
        discountAmount: '250000',
        paymentMethodCode: 'DEPOSIT_CODE',
        methodDisplayName: 'Chuyển khoản (VietQR)',
        settlementType: 'GATEWAY_SETTLEMENT',
        paymentGateway: 'MEGAPAY',
        gatewayCode: 'MEGAPAY',
        methodCode: 'DEPOSIT_CODE',
        paymentFeeAmount: '383075',
        customerPaid: '49750000',
        providerCost: '0',
        profit: '0',
      },
    },
    delivery: { type: 'CARD', items: [] } as AdminOrderDetail['delivery'],
    paymentTrace: [],
    providerTrace: [],
    cardDelivery: { cardCount: 100, emailDeliveryStatus: 'SENT', cards: [] },
    topupDelivery: { items: [] },
    auditTimeline: [],
    fulfillmentTimeline: [
      {
        id: '1',
        eventType: 'PAYMENT_SUCCESS',
        message: 'Thanh toán thành công',
        metadata: null,
        createdAt: '2026-11-29T12:17:05.000Z',
      },
      {
        id: '2',
        eventType: 'CARD_DELIVERED',
        message: 'Đã lưu 100 mã thẻ',
        metadata: null,
        createdAt: '2026-11-29T12:17:06.000Z',
      },
      {
        id: '3',
        eventType: 'ORDER_DELIVERED',
        message: 'Đơn hàng đã hoàn thành',
        metadata: null,
        createdAt: '2026-11-29T12:17:06.000Z',
      },
    ],
    pinRevealHistory: [],
    order: {} as AdminOrderDetail['order'],
  };
}

describe('order-delivery-evidence', () => {
  it('summarizes digital card delivery for dispute screenshots', () => {
    const evidence = buildDigitalDeliveryEvidence(baseDetail());
    expect(evidence.orderCode).toBe('ORD-20261129-B1D81D');
    expect(evidence.goodsKindLabel).toMatch(/điện tử/i);
    expect(evidence.productSummary).toContain('Garena 500k');
    expect(evidence.productSummary).toContain('100');
    expect(evidence.emailDeliveryStatus).toBe('SENT');
    expect(evidence.deliveredAtLabel).toBeTruthy();
    expect(evidence.nonRefundableNote).toMatch(/không thể thu hồi/i);
  });

  it('formats journal meta without duplicating event type', () => {
    const meta = formatFulfillmentEventMeta('PAYMENT_SUCCESS', '2026-11-29T12:17:05.000Z');
    expect(meta).toMatch(/^PAYMENT_SUCCESS · /);
    expect(meta).not.toContain('PAYMENT_SUCCESS · PAYMENT_SUCCESS');
  });
});
