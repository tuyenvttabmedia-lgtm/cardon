/** Copy builders for retail order action confirmation modals (D2-A1). */

export type OrderActionConfirmKind =
  | 'retry'
  | 'resend_email'
  | 'switch_provider'
  | 'mark_fulfilled'
  | 'substitute_fulfill'
  | 'fulfill_half_batch_1'
  | 'fulfill_half_batch_2'
  | 'refund';

export type OrderActionConfirmCopy = {
  kind: OrderActionConfirmKind;
  title: string;
  confirmLabel: string;
  /** Stronger visual for financial / irreversible status changes. */
  danger: boolean;
  lines: string[];
};

export function buildOrderActionConfirmCopy(input: {
  kind: OrderActionConfirmKind;
  orderCode: string;
  paymentStatus?: string | null;
  fulfillmentStatus?: string | null;
  /** Customer destination email when known — never invent. */
  customerEmail?: string | null;
  /** Order total when present — never invent a refund amount. */
  orderTotalLabel?: string | null;
  retryLabel: string;
}): OrderActionConfirmCopy {
  const statusLine = [
    input.paymentStatus ? `Thanh toán: ${input.paymentStatus}` : null,
    input.fulfillmentStatus ? `Giao hàng: ${input.fulfillmentStatus}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const base = [`Mã đơn: ${input.orderCode}`, statusLine || null].filter(Boolean) as string[];

  switch (input.kind) {
    case 'retry':
      return {
        kind: 'retry',
        title: `Xác nhận: ${input.retryLabel}`,
        confirmLabel: `Xác nhận ${input.retryLabel}`,
        danger: false,
        lines: [
          ...base,
          `Thao tác «${input.retryLabel}» sẽ gửi lại yêu cầu fulfillment cho đơn này.`,
          'Chỉ tiếp tục sau khi đã đối chiếu thanh toán nếu nghi ngờ tiền chưa về cổng.',
        ],
      };
    case 'resend_email':
      return {
        kind: 'resend_email',
        title: 'Xác nhận: Gửi lại email',
        confirmLabel: 'Xác nhận gửi lại email',
        danger: false,
        lines: [
          ...base,
          input.customerEmail
            ? `Email sẽ được gửi lại tới: ${input.customerEmail}`
            : 'Email sẽ được gửi lại tới địa chỉ khách trên đơn (nếu hệ thống có).',
          'Hủy sẽ không gửi email.',
        ],
      };
    case 'switch_provider':
      return {
        kind: 'switch_provider',
        title: 'Xác nhận: Đổi nhà cung cấp',
        confirmLabel: 'Xác nhận đổi NCC',
        danger: true,
        lines: [
          ...base,
          'Thao tác recovery «Đổi NCC» có thể chuyển đơn sang nhà cung cấp khác theo quy trình hiện tại.',
          'Không dùng nếu đơn đã giao thành công.',
        ],
      };
    case 'mark_fulfilled':
      return {
        kind: 'mark_fulfilled',
        title: 'Xác nhận: Đánh dấu hoàn tất',
        confirmLabel: 'Xác nhận đánh dấu hoàn tất',
        danger: true,
        lines: [
          ...base,
          'Thao tác recovery sẽ đánh dấu đơn đã giao xong trên hệ thống.',
          'Chỉ dùng khi đã xác minh khách đã nhận hàng ngoài hệ thống.',
        ],
      };
    case 'substitute_fulfill':
      return {
        kind: 'substitute_fulfill',
        title: 'Xác nhận: Giao thay (substitute)',
        confirmLabel: 'Xác nhận giao thay + mua NCC',
        danger: true,
        lines: [
          ...base,
          'Đổi line hàng trên đơn rồi mua NCC theo SKU thay thế (giữ nguyên tiền khách đã trả).',
          'Chỉ dùng khi khách đã đồng ý đổi mệnh giá và SKU gốc không mua được trên NCC.',
          'Không bấm nếu đơn đã có thẻ hoặc còn TIMEOUT/PENDING phía NCC.',
        ],
      };
    case 'fulfill_half_batch_1':
      return {
        kind: 'fulfill_half_batch_1',
        title: 'Xác nhận: Giao lần 1 (nửa đơn)',
        confirmLabel: 'Xác nhận giao lần 1',
        danger: true,
        lines: [
          ...base,
          'Chỉ ORD-20261212-7707AC: tách 57×50k (~2,85tr) rồi mua đúng batch 1 — dừng, không mua nốt.',
          'Sau 0h (quota 100 thẻ/ngày reset) mới bấm Giao lần 2.',
        ],
      };
    case 'fulfill_half_batch_2':
      return {
        kind: 'fulfill_half_batch_2',
        title: 'Xác nhận: Giao lần 2 (phần còn lại)',
        confirmLabel: 'Xác nhận giao lần 2',
        danger: true,
        lines: [
          ...base,
          'Mua nốt 57×50k + 1×20k (~2,87tr, 58 thẻ). Chỉ bấm sau khi lần 1 đã có thẻ và đã qua reset quota ngày.',
        ],
      };
    case 'refund':
      return {
        kind: 'refund',
        title: 'Xác nhận: Hoàn tiền (recovery)',
        confirmLabel: 'Xác nhận hoàn tiền',
        danger: true,
        lines: [
          ...base,
          input.orderTotalLabel
            ? `Số tiền trên đơn (tham chiếu, không tự tính hoàn): ${input.orderTotalLabel}`
            : 'Số tiền hoàn theo quy trình recovery hiện tại — không tự tính thêm trên giao diện.',
          'Đây là thao tác tài chính / recovery. Hủy sẽ không gọi API.',
        ],
      };
  }
}
