/** Mẫu cố định EPAY / NH khiếu nại gian lận — đồng bộ với API investigation-templates. */

export const MEGAPAY_EPAY_DEFAULT_REASON =
  'Khách hàng khiếu nại bị lừa đảo/gian lận — EPAY/NH yêu cầu chứng từ phản hồi';

export function buildMegapayEpayRequestBody(input: {
  merchantTrxId?: string | null;
  transactionId?: string | null;
  orderCode?: string | null;
  amount?: string | null;
  currency?: string | null;
}): string {
  const amountLine =
    input.amount != null && String(input.amount).trim()
      ? `${String(input.amount).trim()}${input.currency ? ` ${input.currency}` : ' VND'}`
      : '—';
  return [
    'EPAY nhận được tra soát từ ngân hàng về giao dịch bên dưới — khách hàng khiếu nại bị lừa đảo/gian lận.',
    '',
    'Nhờ kiểm tra và cung cấp chứng từ để EPAY có căn cứ phản hồi ngân hàng.',
    '',
    'Thông tin giao dịch:',
    `- Merchant trx Id: ${input.merchantTrxId?.trim() || '—'}`,
    `- Transaction ID: ${input.transactionId?.trim() || '—'}`,
    `- Mã đơn CardOn: ${input.orderCode?.trim() || '—'}`,
    `- Số tiền: ${amountLine}`,
  ].join('\n');
}
