export const EINVOICE_SETTINGS_KEY = 'settings.einvoice';

export const DEFAULT_MISA_BASE_URL = 'https://developer.misa.vn/apis/itg/meinvoice';

export const EINVOICE_LINES = ['PHONE_CARD', 'GAME_CARD', 'TOPUP', 'DATA', 'ESIM'] as const;
export type EInvoiceLine = (typeof EINVOICE_LINES)[number];

export const EINVOICE_LINE_LABELS: Record<EInvoiceLine, string> = {
  PHONE_CARD: 'Thẻ điện thoại',
  GAME_CARD: 'Thẻ game',
  TOPUP: 'Nạp cước',
  DATA: 'Data',
  ESIM: 'eSIM',
};

export interface EInvoiceLineConfig {
  enabled: boolean;
  /** Rate applied while `vatRateUntil` is empty or InvDate ≤ `vatRateUntil`. */
  vatRatePct: number;
  /** Last day (yyyy-MM-dd, Vietnam time) of `vatRatePct`. Empty = no end date. */
  vatRateUntil: string;
  /** Rate applied after `vatRateUntil`. */
  vatRateAfterPct: number;
  unitName: string;
  /** Empty = same goods name as the finance retail VAT pack. Placeholders: {product} {variant} {face}. */
  goodsNameTemplate: string;
}

export type EInvoiceIssueMode = 'DRAFT' | 'PUBLISH';

export interface StoredEInvoiceSettings {
  enabled?: boolean;
  dryRun?: boolean;
  /** DRAFT = only create drafts on MISA (never publish). Missing value = DRAFT. */
  issueMode?: string;
  baseUrl?: string;
  clientId?: string;
  clientSecretEnc?: string;
  taxCode?: string;
  username?: string;
  passwordEnc?: string;
  signType?: number;
  invSeries?: string;
  invTemplateNo?: string;
  sendEmail?: boolean;
  showOrderCode?: boolean;
  buyerFullName?: string;
  paymentMethodName?: string;
  /** ISO timestamp. Orders created before this are never auto-invoiced (no backfill). */
  startFrom?: string;
  lines?: Partial<Record<EInvoiceLine, Partial<EInvoiceLineConfig>>>;
}

export interface ResolvedEInvoiceSettings {
  enabled: boolean;
  dryRun: boolean;
  issueMode: EInvoiceIssueMode;
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  taxCode: string;
  username: string;
  password: string;
  signType: 2 | 5;
  invSeries: string;
  invTemplateNo: string;
  sendEmail: boolean;
  /** Appends a note line with the order code so it is printed on the invoice. */
  showOrderCode: boolean;
  buyerFullName: string;
  paymentMethodName: string;
  startFrom: string | null;
  lines: Record<EInvoiceLine, EInvoiceLineConfig>;
}

export const DEFAULT_EINVOICE_LINES: Record<EInvoiceLine, EInvoiceLineConfig> = {
  PHONE_CARD: {
    enabled: true,
    vatRatePct: 10,
    vatRateUntil: '',
    vatRateAfterPct: 10,
    unitName: 'Thẻ',
    goodsNameTemplate: '',
  },
  GAME_CARD: {
    enabled: true,
    vatRatePct: 8,
    vatRateUntil: '2026-12-31',
    vatRateAfterPct: 10,
    unitName: 'Thẻ',
    goodsNameTemplate: '',
  },
  TOPUP: {
    enabled: true,
    vatRatePct: 10,
    vatRateUntil: '',
    vatRateAfterPct: 10,
    /** Builder always uses VND + face quantity for TOPUP (supplier invoice style). */
    unitName: 'VND',
    goodsNameTemplate: '',
  },
  DATA: {
    enabled: true,
    vatRatePct: 10,
    vatRateUntil: '',
    vatRateAfterPct: 10,
    unitName: 'Lần',
    goodsNameTemplate: '',
  },
  ESIM: {
    enabled: true,
    vatRatePct: 10,
    vatRateUntil: '',
    vatRateAfterPct: 10,
    unitName: 'Gói',
    goodsNameTemplate: '',
  },
};

export const DEFAULT_BUYER_FULL_NAME = 'Bán cho người tiêu dùng';
export const DEFAULT_PAYMENT_METHOD_NAME = 'TM/CK';

const ALLOWED_VAT_RATES = [0, 5, 8, 10];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function normalizeRate(value: unknown, fallback: number): number {
  const n = Number(value);
  return ALLOWED_VAT_RATES.includes(n) ? n : fallback;
}

function normalizeLine(
  stored: Partial<EInvoiceLineConfig> | undefined,
  defaults: EInvoiceLineConfig,
): EInvoiceLineConfig {
  const until = String(stored?.vatRateUntil ?? defaults.vatRateUntil).trim();
  return {
    enabled: stored?.enabled ?? defaults.enabled,
    vatRatePct: normalizeRate(stored?.vatRatePct, defaults.vatRatePct),
    vatRateUntil: DATE_RE.test(until) ? until : '',
    vatRateAfterPct: normalizeRate(stored?.vatRateAfterPct, defaults.vatRateAfterPct),
    unitName: (stored?.unitName ?? defaults.unitName).trim() || defaults.unitName,
    goodsNameTemplate: (stored?.goodsNameTemplate ?? '').trim(),
  };
}

export function resolveEInvoiceSettings(
  stored: StoredEInvoiceSettings | null | undefined,
  decrypt: (enc?: string) => string | undefined,
): ResolvedEInvoiceSettings {
  const s = stored ?? {};
  const lines = {} as Record<EInvoiceLine, EInvoiceLineConfig>;
  for (const line of EINVOICE_LINES) {
    lines[line] = normalizeLine(s.lines?.[line], DEFAULT_EINVOICE_LINES[line]);
  }
  return {
    enabled: s.enabled === true,
    dryRun: s.dryRun !== false,
    // Safe default: anything but an explicit PUBLISH stays draft-only.
    issueMode: s.issueMode === 'PUBLISH' ? 'PUBLISH' : 'DRAFT',
    baseUrl: (s.baseUrl?.trim() || DEFAULT_MISA_BASE_URL).replace(/\/+$/, ''),
    clientId: s.clientId?.trim() ?? '',
    clientSecret: decrypt(s.clientSecretEnc)?.trim() ?? '',
    taxCode: s.taxCode?.trim() ?? '',
    username: s.username?.trim() ?? '',
    password: decrypt(s.passwordEnc) ?? '',
    // Every published invoice is signed with HSM/eSign so the seller signature is printed.
    signType: 2,
    invSeries: s.invSeries?.trim() ?? '',
    invTemplateNo: s.invTemplateNo?.trim() ?? '',
    sendEmail: s.sendEmail !== false,
    showOrderCode: s.showOrderCode !== false,
    buyerFullName: s.buyerFullName?.trim() || DEFAULT_BUYER_FULL_NAME,
    paymentMethodName: s.paymentMethodName?.trim() || DEFAULT_PAYMENT_METHOD_NAME,
    startFrom: s.startFrom && !Number.isNaN(Date.parse(s.startFrom)) ? s.startFrom : null,
    lines,
  };
}

export function missingCredentialFields(settings: ResolvedEInvoiceSettings): string[] {
  const missing: string[] = [];
  if (!settings.clientId) missing.push('clientId');
  if (!settings.clientSecret) missing.push('clientSecret');
  if (!settings.taxCode) missing.push('taxCode');
  if (!settings.username) missing.push('username');
  if (!settings.password) missing.push('password');
  if (!settings.invSeries) missing.push('invSeries');
  return missing;
}

/** Phát hành thật bắt buộc mẫu số; chế độ nháp vẫn chạy được khi để trống. */
export function missingPublishFields(settings: ResolvedEInvoiceSettings): string[] {
  const missing = missingCredentialFields(settings);
  if (settings.issueMode === 'PUBLISH' && !settings.invTemplateNo) missing.push('invTemplateNo');
  return missing;
}

/** VAT rate for a line on a given invoice date (yyyy-MM-dd). String compare is safe for ISO dates. */
export function vatRatePctFor(config: EInvoiceLineConfig, invDate: string): number {
  if (config.vatRateUntil && invDate > config.vatRateUntil) {
    return config.vatRateAfterPct;
  }
  return config.vatRatePct;
}

const SERIES_RE = /^(\d[CK])(\d{2})([A-Z0-9]{3})$/;

/** Rewrites the two year digits of a series (1C26MKY → 1C27MKY) to match the invoice date. */
export function seriesForDate(invSeries: string, invDate: string): string {
  const series = invSeries.trim().toUpperCase();
  const match = SERIES_RE.exec(series);
  const year = /^\d{4}-/.exec(invDate)?.[0].slice(2, 4);
  if (!match || !year) return invSeries;
  return `${match[1]}${year}${match[3]}`;
}

/** Same series template regardless of the year digits. */
export function sameSeriesTemplate(a: string, b: string): boolean {
  const left = a.trim().toUpperCase();
  const right = b.trim().toUpperCase();
  if (!left || !right) return false;
  if (left === right) return true;
  const l = SERIES_RE.exec(left);
  const r = SERIES_RE.exec(right);
  return Boolean(l && r && l[1] === r[1] && l[3] === r[3]);
}

/** Series 2nd char: C = có mã CQT, K = không mã. 5th char: M = máy tính tiền. */
export function seriesFlags(invSeries: string): { invoiceWithCode: boolean; invoiceCalcu: boolean } {
  const s = invSeries.trim().toUpperCase();
  return {
    invoiceWithCode: s.charAt(1) === 'C',
    invoiceCalcu: s.charAt(4) === 'M',
  };
}
