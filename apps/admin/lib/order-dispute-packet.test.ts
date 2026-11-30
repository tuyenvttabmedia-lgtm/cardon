import { describe, expect, it } from 'vitest';
import { buildOrderDisputePacket, formatFulfillmentEventMeta } from './order-dispute-packet';
import type { AdminOrderDetail } from '@/types/api';

function baseDetail(): AdminOrderDetail {
  return {
    overview: {
      orderCode: 'ORD-TEST-1',
      customer: {
        email: 'buyer@example.com',
        phone: '0912345678',
        guestEmail: null,
        guestPhone: null,
        userId: null,
        username: null,
        fullName: null,
      },
      createdAt: '2026-11-29T12:17:05.000Z',
      products: [],
      totalAmount: '100000',
      paymentStatus: 'PAID',
      fulfillmentStatus: 'COMPLETED',
      pricing: {
        faceValue: '100000',
        sellAmount: '100000',
        discountAmount: '0',
        paymentMethodCode: 'ATM',
        methodDisplayName: 'ATM',
        settlementType: 'GROSS',
        paymentGateway: 'MEGAPAY',
        gatewayCode: 'MEGAPAY',
        methodCode: 'ATM',
        paymentFeeAmount: '0',
        customerPaid: '100000',
        providerCost: '0',
        profit: '0',
      },
    },
    delivery: { type: 'CARD', items: [] } as AdminOrderDetail['delivery'],
    paymentTrace: [
      {
        paymentReference: 'PAY-ABC',
        gateway: 'MEGAPAY',
        amount: '100000',
        status: 'SUCCESS',
        paidAt: '2026-11-29T12:17:05.000Z',
        gatewayTransactionId: 'GW-1',
        bankTransactionId: 'BANK-1',
      },
    ],
    providerTrace: [],
    cardDelivery: { cardCount: 0, emailDeliveryStatus: 'SENT', cards: [] },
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

describe('order-dispute-packet', () => {
  it('includes merchant / gateway ids for payment desk paste', () => {
    const text = buildOrderDisputePacket(baseDetail());
    expect(text).toContain('ORD-TEST-1');
    expect(text).toContain('PAY-ABC');
    expect(text).toContain('GW-1');
    expect(text).toContain('BANK-1');
    expect(text).toContain('MEGAPAY');
    expect(text).toContain('ORDER_DELIVERED');
  });

  it('formats journal meta without duplicating event type', () => {
    const meta = formatFulfillmentEventMeta('PAYMENT_SUCCESS', '2026-11-29T12:17:05.000Z');
    expect(meta).toMatch(/^PAYMENT_SUCCESS · /);
    expect(meta).not.toContain('PAYMENT_SUCCESS · PAYMENT_SUCCESS');
  });
});
