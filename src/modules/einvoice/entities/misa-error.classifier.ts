/**
 * How the issuer reacts to a MISA error code.
 * - RETRY: transient, back off and publish again (MISA dedupes on RefID).
 * - DUPLICATE: RefID already exists on MISA → look up status instead of republishing.
 * - AUTH: drop cached token, log in again.
 * - BLOCKING: account/declaration/tax-period problem that affects every invoice → pause + alert.
 * - REVIEW: data problem on this invoice → admin must fix and retry.
 */
export type MisaErrorAction = 'RETRY' | 'DUPLICATE' | 'AUTH' | 'BLOCKING' | 'REVIEW';

const RETRY_CODES = new Set([
  'InvoiceDuplicated',
  'InvoiceNumberNotCotinuous',
  'InvoiceNumberNotContinuous',
  'SystemError',
  'TooManyRequests',
  'NETWORK_ERROR',
  'HTTP_5XX',
]);

const DUPLICATE_CODES = new Set(['DuplicateInvoiceRefID']);

const AUTH_CODES = new Set(['TokenExpiredCode', 'InvalidTokenCode', 'UnAuthorize', 'Unauthorized', 'HTTP_401']);

const BLOCKING_CODES = new Set([
  'LicenseInfo_OutOfInvoice',
  'LicenseInfo_Expired',
  'LicenseInfo_NotBuy',
  'DeclarationNotExist',
  'InvalidDeclaration',
  'TaxReductionDateInValid',
  'InvalidInvoiceDate',
  'ExistsInvoiceNextYear',
  'APINotSupportTypeInvoice',
  'InvalidTaxCode',
  'InvalidSignType',
  'CertificateNotFound',
  'InvalidCertificate',
  'CertificateExpired',
  'InvalidInvSeries',
  'InvoiceTemplateNotExist',
  'MISSING_CREDENTIALS',
  'LOGIN_FAILED',
]);

export function classifyMisaError(code: string | null | undefined): MisaErrorAction {
  const c = (code ?? '').trim();
  if (!c) return 'RETRY';
  if (DUPLICATE_CODES.has(c)) return 'DUPLICATE';
  if (AUTH_CODES.has(c)) return 'AUTH';
  if (RETRY_CODES.has(c)) return 'RETRY';
  if (BLOCKING_CODES.has(c) || c.startsWith('LicenseInfo_')) return 'BLOCKING';
  return 'REVIEW';
}

export const EINVOICE_MAX_ATTEMPTS = 8;

/** 1m, 2m, 4m … capped at 60m. */
export function einvoiceBackoffMs(attempt: number): number {
  const minutes = Math.min(60, 2 ** Math.max(0, attempt - 1));
  return minutes * 60_000;
}

const BLOCKING_HINTS: Record<string, string> = {
  LicenseInfo_OutOfInvoice: 'Hết số lượng hóa đơn trong gói MISA — cần mua thêm.',
  LicenseInfo_Expired: 'Gói hóa đơn MISA đã hết hạn.',
  DeclarationNotExist: 'Chưa có tờ khai được CQT chấp nhận.',
  InvalidDeclaration: 'Tờ khai không hợp lệ với loại hóa đơn/ký hiệu đang dùng.',
  TaxReductionDateInValid: 'Thuế suất giảm (8%) không còn hiệu lực — kiểm tra cấu hình thuế thẻ game.',
  InvalidInvoiceDate: 'Ngày hóa đơn nhỏ hơn ngày hóa đơn cuối cùng của ký hiệu.',
  ExistsInvoiceNextYear: 'Đã có hóa đơn năm sau trên ký hiệu này.',
  LOGIN_FAILED: 'Đăng nhập MISA thất bại — kiểm tra ClientID/Secret/tài khoản (không bật 2FA).',
  MISSING_CREDENTIALS: 'Thiếu cấu hình kết nối MISA.',
};

export function blockingHint(code: string): string {
  return BLOCKING_HINTS[code] ?? 'Lỗi chặn toàn bộ phát hành — kiểm tra tài khoản MISA.';
}
