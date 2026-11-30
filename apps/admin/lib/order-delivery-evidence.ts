import { formatDateTime } from '@/lib/utils';
import type { AdminOrderDetail } from '@/types/api';

export type DigitalDeliveryEvidence = {
  orderCode: string;
  productSummary: string;
  goodsKindLabel: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  emailDeliveryStatus: string | null;
  deliveredAtLabel: string | null;
  nonRefundableNote: string;
};

function productSummary(detail: AdminOrderDetail): string {
  const products = detail.overview.products ?? [];
  if (products.length === 0) return '—';
  return products
    .map((p) => `${p.name} × ${p.quantity} (${p.type})`)
    .join('; ');
}

function goodsKindLabel(detail: AdminOrderDetail): string {
  const types = new Set((detail.overview.products ?? []).map((p) => p.type));
  if (types.has('CARD')) return 'Hàng hóa điện tử — thẻ/mã số (digital card)';
  if (types.has('TOPUP') || types.has('DATA')) return 'Hàng hóa điện tử — dịch vụ nạp (digital topup)';
  if (types.has('ESIM')) return 'Hàng hóa điện tử — eSIM';
  return 'Hàng hóa điện tử (digital goods)';
}

function deliveredAtLabel(detail: AdminOrderDetail): string | null {
  const events = detail.fulfillmentTimeline ?? [];
  const delivered = [...events]
    .reverse()
    .find((e) => e.eventType === 'ORDER_DELIVERED' || e.eventType === 'CARD_DELIVERED');
  if (delivered) return formatDateTime(delivered.createdAt);
  if (detail.overview.fulfillmentStatus === 'COMPLETED' && events.length > 0) {
    return formatDateTime(events[events.length - 1]!.createdAt);
  }
  return null;
}

/** Screenshot-friendly summary proving digital goods were delivered (non-recoverable). */
export function buildDigitalDeliveryEvidence(detail: AdminOrderDetail): DigitalDeliveryEvidence {
  return {
    orderCode: detail.overview.orderCode,
    productSummary: productSummary(detail),
    goodsKindLabel: goodsKindLabel(detail),
    paymentStatus: detail.overview.paymentStatus,
    fulfillmentStatus: detail.overview.fulfillmentStatus,
    emailDeliveryStatus: detail.cardDelivery?.emailDeliveryStatus ?? null,
    deliveredAtLabel: deliveredAtLabel(detail),
    nonRefundableNote:
      'Hàng đã cung cấp dưới dạng mã/thẻ điện tử tới khách. Sau khi giao thành công, mã không thể thu hồi; không đủ căn cứ hoàn tiền như hàng vật lý chưa nhận.',
  };
}

export function formatFulfillmentEventMeta(eventType: string, createdAt: string): string {
  return `${eventType} · ${formatDateTime(createdAt)}`;
}
