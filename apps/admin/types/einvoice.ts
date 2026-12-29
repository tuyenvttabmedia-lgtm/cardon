export type EInvoiceLine = 'PHONE_CARD' | 'GAME_CARD' | 'TOPUP' | 'DATA' | 'ESIM';

export const EINVOICE_LINES: EInvoiceLine[] = ['PHONE_CARD', 'GAME_CARD', 'TOPUP', 'DATA', 'ESIM'];

export const EINVOICE_LINE_LABELS: Record<EInvoiceLine, string> = {
  PHONE_CARD: 'Thẻ điện thoại',
  GAME_CARD: 'Thẻ game',
  TOPUP: 'Nạp cước',
  DATA: 'Data',
  ESIM: 'eSIM',
};

export interface EInvoiceLineConfig {
  enabled: boolean;
  vatRatePct: number;
  vatRateUntil: string;
  vatRateAfterPct: number;
  unitName: string;
  goodsNameTemplate: string;
}

export interface EInvoiceSettings {
  enabled: boolean;
  dryRun: boolean;
  issueMode: 'DRAFT' | 'PUBLISH';
  baseUrl: string;
  clientId: string;
  clientSecret?: string;
  clientSecretConfigured: boolean;
  taxCode: string;
  username: string;
  password?: string;
  passwordConfigured: boolean;
  signType: 2 | 5;
  invSeries: string;
  invTemplateNo: string;
  sendEmail: boolean;
  buyerFullName: string;
  paymentMethodName: string;
  startFrom: string | null;
  lines: Record<EInvoiceLine, EInvoiceLineConfig>;
  missing: string[];
}

export type EInvoiceSettingsUpdate = Partial<
  Omit<EInvoiceSettings, 'clientSecretConfigured' | 'passwordConfigured' | 'startFrom' | 'missing' | 'lines'>
> & { lines?: Partial<Record<EInvoiceLine, Partial<EInvoiceLineConfig>>> };

export type EInvoiceStatus = 'PENDING' | 'PUBLISHING' | 'ISSUED' | 'NEEDS_REVIEW' | 'SKIPPED' | 'DRY_RUN' | 'DRAFTED';

export const EINVOICE_STATUS_LABELS: Record<EInvoiceStatus, string> = {
  PENDING: 'Chờ phát hành',
  PUBLISHING: 'Đang gửi MISA',
  ISSUED: 'Đã phát hành',
  NEEDS_REVIEW: 'Cần xem',
  SKIPPED: 'Bỏ qua',
  DRY_RUN: 'Chạy thử',
  DRAFTED: 'Đã tạo nháp',
};

export interface EInvoiceDocument {
  id: string;
  orderId: string;
  refId: string;
  status: EInvoiceStatus;
  invSeries: string | null;
  invNo: string | null;
  invDate: string | null;
  transactionId: string | null;
  totalAmountWithoutVat: string;
  totalVatAmount: string;
  totalAmount: string;
  payload: Record<string, unknown>;
  lastResponse: unknown;
  attempts: number;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  nextAttemptAt: string | null;
  issuedAt: string | null;
  createdAt: string;
  order: { orderCode: string; createdAt: string };
}

export interface EInvoiceSummary {
  enabled: boolean;
  dryRun: boolean;
  issueMode: 'DRAFT' | 'PUBLISH';
  startFrom: string | null;
  pause: { paused: boolean; until: string | null; reason: string | null };
  counts: Partial<Record<EInvoiceStatus, number>>;
}

export type EInvoicePreview =
  | { ok: true; invoice: Record<string, unknown>; totals: { amountWithoutVat: number; vatAmount: number; amount: number } }
  | { ok: false; code: string; message: string };

export interface EInvoiceGap {
  orderId: string;
  orderCode: string;
  createdAt: string;
  sellAmount: string;
  customerPaid: string | null;
  invoiceStatus: EInvoiceStatus | null;
  lastErrorCode: string | null;
}

export interface EInvoiceGapList {
  since: string | null;
  total: number;
  items: EInvoiceGap[];
}

export interface DraftFlowResult {
  ok: boolean;
  steps: Array<{ step: string; ok: boolean; detail: string }>;
  refId?: string;
  buyerOrderCode?: string;
  payload?: Record<string, unknown>;
  misaResponse?: unknown;
  probe?: unknown;
}
