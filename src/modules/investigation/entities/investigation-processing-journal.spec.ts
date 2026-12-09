import { OrderEventType } from '@prisma/client';
import {
  buildProcessingJournal,
  productCategoryLabel,
} from './investigation-processing-journal';

describe('investigation processing journal', () => {
  it('labels game / phone cards clearly', () => {
    expect(productCategoryLabel({ homeService: 'GAME_CARD' })).toBe('Thẻ game');
    expect(productCategoryLabel({ homeService: 'PHONE_CARD' })).toBe('Thẻ điện thoại');
    expect(productCategoryLabel({ productType: 'CARD' })).toBe('Thẻ điện tử');
  });

  it('builds delivery journal without PIN wording beyond exclusion note', () => {
    const journal = buildProcessingJournal({
      orderCode: 'ORD-1',
      createdAt: '2026-11-29T10:00:00.000Z',
      paymentStatus: 'PAID',
      fulfillmentStatus: 'COMPLETED',
      paidAt: '2026-11-29T10:01:00.000Z',
      orderEvents: [
        {
          eventType: OrderEventType.PAYMENT_SUCCESS,
          createdAt: '2026-11-29T10:01:00.000Z',
        },
        {
          eventType: OrderEventType.CARD_DELIVERED,
          createdAt: '2026-11-29T10:02:00.000Z',
        },
        {
          eventType: OrderEventType.EMAIL_SENT,
          createdAt: '2026-11-29T10:03:00.000Z',
        },
      ],
      items: [
        {
          quantity: 1,
          homeService: 'GAME_CARD',
          variantType: 'CARD',
          name: 'Garena 100k',
          cardRecords: [
            {
              status: 'DELIVERED',
              createdAt: '2026-11-29T10:02:00.000Z',
              firstViewedAt: '2026-11-29T10:05:00.000Z',
            },
          ],
        },
      ],
    });

    expect(journal.delivered).toBe(true);
    expect(journal.cardsIssued).toBe(1);
    expect(journal.productSummary).toBe('Thẻ game');
    expect(journal.events.some((e) => e.text.includes('Thanh toán thành công'))).toBe(true);
    expect(journal.events.some((e) => e.text.includes('phát hành'))).toBe(true);
    expect(journal.events.every((e) => !/\b\d{10,}\b/.test(e.text))).toBe(true);
    expect(JSON.stringify(journal.events)).not.toMatch(/encryptedPin|PIN:\s*\d/i);
  });
});
