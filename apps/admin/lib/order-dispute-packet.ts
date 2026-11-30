import { formatDateTime, formatVnd } from '@/lib/utils';
import type { AdminOrderDetail } from '@/types/api';

type PaymentTraceRow = {
  paymentReference?: unknown;
  gateway?: unknown;
  amount?: unknown;
  status?: unknown;
  paidAt?: unknown;
  gatewayTransactionId?: unknown;
  bankTransactionId?: unknown;
};

function str(value: unknown, fallback = '—'): string {
  if (value == null || value === '') return fallback;
  const text = String(value).trim();
  return text || fallback;
}

function pickPrimaryPayment(detail: AdminOrderDetail): PaymentTraceRow | null {
  const rows = (detail.paymentTrace ?? []) as PaymentTraceRow[];
  if (rows.length === 0) return null;
  const paid = rows.find((row) => {
    const status = str(row.status, '').toUpperCase();
    return status === 'SUCCESS' || status === 'PAID' || Boolean(row.paidAt);
  });
  return paid ?? rows[0] ?? null;
}

function lastFulfillmentLine(detail: AdminOrderDetail): string {
  const events = detail.fulfillmentTimeline ?? [];
  if (events.length === 0) return '—';
  const last = events[events.length - 1]!;
  return `${last.message} (${last.eventType} · ${formatDateTime(last.createdAt)})`;
}

/** Plain-text packet ops can paste to MegaPay / gateway dispute desks. */
export function buildOrderDisputePacket(detail: AdminOrderDetail): string {
  const payment = pickPrimaryPayment(detail);
  const lines = [
    '=== Hồ sơ khiếu nại thanh toán — CardOn ===',
    `Mã đơn (Order): ${detail.overview.orderCode}`,
    `Trạng thái đơn: payment=${detail.overview.paymentStatus} · fulfillment=${detail.overview.fulfillmentStatus}`,
    `Thời điểm tạo đơn: ${formatDateTime(detail.overview.createdAt)}`,
    `Số tiền đơn: ${formatVnd(detail.overview.totalAmount)}`,
    `Email khách: ${str(detail.overview.customer.email ?? detail.overview.customer.guestEmail)}`,
    `SĐT khách: ${str(detail.overview.customer.phone ?? detail.overview.customer.guestPhone)}`,
    '',
    '--- Đối soát cổng (gửi cổng thanh toán) ---',
  ];

  if (!payment) {
    lines.push('Chưa có bản ghi payment trên đơn này.');
  } else {
    lines.push(
      `Cổng: ${str(payment.gateway)}`,
      `Merchant trx Id (paymentReference / PAY-…): ${str(payment.paymentReference)}`,
      `Gateway Transaction Id: ${str(payment.gatewayTransactionId)}`,
      `Bank Transaction Id: ${str(payment.bankTransactionId)}`,
      `Số tiền payment: ${formatVnd(str(payment.amount, '0'))}`,
      `Trạng thái payment: ${str(payment.status)}`,
      `Thời điểm thanh toán: ${payment.paidAt ? formatDateTime(String(payment.paidAt)) : '—'}`,
    );
  }

  lines.push(
    '',
    '--- Bằng chứng giao hàng nội bộ CardOn (không thay thế mã cổng) ---',
    `Kết quả gần nhất: ${lastFulfillmentLine(detail)}`,
    `Số sự kiện nhật ký: ${(detail.fulfillmentTimeline ?? []).length}`,
  );

  return lines.join('\n');
}

export function formatFulfillmentEventMeta(eventType: string, createdAt: string): string {
  return `${eventType} · ${formatDateTime(createdAt)}`;
}
