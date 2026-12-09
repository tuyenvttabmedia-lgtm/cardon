import {
  CardRecordStatus,
  FulfillmentStatus,
  HomeServiceType,
  OrderEventType,
  ProductVariantType,
} from '@prisma/client';

export type ProcessingJournalEvent = { at: string; text: string };

type JournalOrderEvent = {
  eventType: OrderEventType | string;
  message?: string | null;
  createdAt: Date | string;
};

type JournalProviderTx = {
  status: string;
  action: string;
  providerName?: string | null;
  providerCode?: string | null;
  createdAt: Date | string;
};

type JournalCard = {
  status: string;
  createdAt: Date | string;
  firstViewedAt?: Date | string | null;
  pinFirstViewedAt?: Date | string | null;
};

type JournalItem = {
  quantity: number;
  variantType?: string | null;
  homeService?: string | null;
  name?: string | null;
  cardRecords?: JournalCard[];
};

function iso(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  return typeof v === 'string' ? v : v.toISOString();
}

/** Human label for PDF — never PIN / eSIM secret. */
export function productCategoryLabel(input: {
  homeService?: string | null;
  productType?: string | null;
}): string {
  const home = (input.homeService ?? '').toUpperCase();
  const type = (input.productType ?? '').toUpperCase();
  if (home === HomeServiceType.GAME_CARD || home === 'GAME_CARD') return 'Thẻ game';
  if (home === HomeServiceType.PHONE_CARD || home === 'PHONE_CARD') return 'Thẻ điện thoại';
  if (home === HomeServiceType.TOPUP || type === ProductVariantType.TOPUP) {
    return 'Nạp tiền điện thoại';
  }
  if (home === HomeServiceType.DATA || type === ProductVariantType.DATA) return 'Gói data';
  if (home === HomeServiceType.ESIM || type === ProductVariantType.ESIM) return 'eSIM';
  if (type === ProductVariantType.CARD) return 'Thẻ điện tử';
  if (type === ProductVariantType.SOFTWARE) return 'Phần mềm / mã kích hoạt';
  return 'Sản phẩm số CardOn';
}

function orderEventText(event: JournalOrderEvent): string {
  switch (event.eventType) {
    case OrderEventType.PAYMENT_SUCCESS:
      return 'Thanh toán thành công — đã khớp đơn trên CardOn';
    case OrderEventType.PROVIDER_REQUEST:
      return 'Đã gửi yêu cầu lấy mã / nạp tới nhà cung cấp';
    case OrderEventType.PROVIDER_SUCCESS:
      return 'Nhà cung cấp xác nhận thành công';
    case OrderEventType.CARD_DELIVERED:
      return 'Hệ thống đã giao mã thẻ điện tử cho khách';
    case OrderEventType.EMAIL_SENT:
      return 'Đã gửi email thông báo / mã thẻ tới khách hàng';
    case OrderEventType.PIN_VIEWED:
      return 'Khách hàng đã mở xem mã thẻ trên hệ thống CardOn (không ghi PIN trong báo cáo)';
    case OrderEventType.TOPUP_SUCCESS:
      return 'Nhà mạng xác nhận nạp tiền thành công';
    case OrderEventType.DATA_SUCCESS:
      return 'Nhà mạng xác nhận gói data thành công';
    case OrderEventType.ORDER_DELIVERED:
      return 'Đơn đã giao hoàn tất trên CardOn';
    case OrderEventType.ORDER_NEED_SUPPORT:
      return 'Đơn chuyển trạng thái cần hỗ trợ';
    default:
      return event.message?.trim() || `Sự kiện đơn: ${event.eventType}`;
  }
}

function providerText(tx: JournalProviderTx): string {
  const who = tx.providerName || tx.providerCode || 'NCC';
  const action = (tx.action || '').toUpperCase();
  const status = (tx.status || '').toUpperCase();
  if (action.includes('BUY') || action.includes('CARD')) {
    if (status === 'SUCCESS' || status === 'COMPLETED') {
      return `${who}: đã cấp mã thẻ điện tử`;
    }
    return `${who}: gọi lấy mã thẻ (${status || '—'})`;
  }
  if (action.includes('TOPUP') || action.includes('DATA')) {
    if (status === 'SUCCESS' || status === 'COMPLETED') {
      return `${who}: nạp / data thành công`;
    }
    return `${who}: gửi yêu cầu nạp/data (${status || '—'})`;
  }
  return `${who}: giao dịch NCC ${action || '—'} / ${status || '—'}`;
}

function dedupeJournal(events: ProcessingJournalEvent[]): ProcessingJournalEvent[] {
  const sorted = [...events].sort((a, b) => a.at.localeCompare(b.at));
  const out: ProcessingJournalEvent[] = [];
  for (const event of sorted) {
    const prev = out[out.length - 1];
    if (prev && prev.at === event.at && prev.text === event.text) continue;
    if (
      prev &&
      prev.text === event.text &&
      Math.abs(Date.parse(prev.at) - Date.parse(event.at)) < 2000
    ) {
      continue;
    }
    out.push(event);
  }
  return out;
}

/**
 * Order fulfillment journal for partner PDF (MegaPay/EPAY/bank).
 * Never includes PIN, serial plaintext, or eSIM install secret.
 */
export function buildProcessingJournal(input: {
  orderCode: string;
  createdAt: Date | string;
  updatedAt?: Date | string | null;
  paymentStatus: string;
  fulfillmentStatus: string;
  paidAt?: Date | string | null;
  orderEvents?: JournalOrderEvent[];
  providerTransactions?: JournalProviderTx[];
  items?: JournalItem[];
}): {
  events: ProcessingJournalEvent[];
  delivered: boolean;
  cardsIssued: number;
  productSummary: string;
} {
  const events: ProcessingJournalEvent[] = [];
  const createdAt = iso(input.createdAt) ?? new Date().toISOString();
  events.push({
    at: createdAt,
    text: `Tạo đơn ${input.orderCode} trên hệ thống CardOn`,
  });

  const paidAt = iso(input.paidAt);
  if (paidAt && input.paymentStatus === 'PAID') {
    events.push({
      at: paidAt,
      text: 'Thanh toán thành công — đã khớp đơn trên CardOn',
    });
  }

  for (const ev of input.orderEvents ?? []) {
    const at = iso(ev.createdAt);
    if (!at) continue;
    events.push({ at, text: orderEventText(ev) });
  }

  for (const tx of input.providerTransactions ?? []) {
    const at = iso(tx.createdAt);
    if (!at) continue;
    events.push({ at, text: providerText(tx) });
  }

  const cards = (input.items ?? []).flatMap((it) => it.cardRecords ?? []);
  const deliveredCards = cards.filter(
    (c) => c.status === CardRecordStatus.DELIVERED || c.status === 'DELIVERED',
  );
  const cardsIssued = deliveredCards.length || cards.length;

  if (cards.length > 0) {
    const first = iso(cards[0]!.createdAt) ?? createdAt;
    events.push({
      at: first,
      text: `Hệ thống đã phát hành ${cardsIssued} mã thẻ điện tử (đã lưu trên đơn — không kèm PIN)`,
    });
    const last = cards[cards.length - 1]!;
    if (cards.length > 1) {
      events.push({
        at: iso(last.createdAt) ?? first,
        text: `Hoàn tất phát hành mã thẻ cuối cùng (${cardsIssued}/${cardsIssued})`,
      });
    }
    const firstView = cards
      .map((c) => iso(c.firstViewedAt) ?? iso(c.pinFirstViewedAt))
      .filter((v): v is string => Boolean(v))
      .sort()[0];
    if (firstView) {
      events.push({
        at: firstView,
        text: 'Khách hàng đã mở xem mã thẻ trên hệ thống CardOn (không ghi PIN trong báo cáo)',
      });
    }
  }

  const delivered =
    input.fulfillmentStatus === FulfillmentStatus.COMPLETED ||
    input.fulfillmentStatus === 'COMPLETED' ||
    (input.orderEvents ?? []).some(
      (e) =>
        e.eventType === OrderEventType.ORDER_DELIVERED ||
        e.eventType === OrderEventType.CARD_DELIVERED,
    );

  if (delivered) {
    const hasDeliveredLine = events.some(
      (e) => e.text.includes('đã giao') || e.text.includes('giao hoàn tất'),
    );
    if (!hasDeliveredLine) {
      const at =
        iso(input.updatedAt) ??
        iso(cards[cards.length - 1]?.createdAt) ??
        paidAt ??
        createdAt;
      events.push({
        at,
        text: 'Đơn ở trạng thái đã giao — sản phẩm số đã sẵn sàng cho khách trên CardOn',
      });
    }
  }

  const labels = (input.items ?? []).map((it) =>
    productCategoryLabel({
      homeService: it.homeService,
      productType: it.variantType,
    }),
  );
  const unique = [...new Set(labels)];
  const productSummary =
    unique.length === 0
      ? 'Sản phẩm số CardOn'
      : unique.length === 1
        ? unique[0]!
        : unique.join(', ');

  return {
    events: dedupeJournal(events),
    delivered,
    cardsIssued,
    productSummary,
  };
}
