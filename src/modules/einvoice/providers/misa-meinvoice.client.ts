import { Injectable, Logger } from '@nestjs/common';
import { ResolvedEInvoiceSettings, missingCredentialFields, seriesFlags } from '../entities/einvoice-settings';
import { classifyMisaError } from '../entities/misa-error.classifier';
import { MisaInvoiceData } from '../entities/misa-invoice.builder';

const REQUEST_TIMEOUT_MS = 30_000;
/** MISA token lives 14 days; refresh a day early. */
const TOKEN_TTL_MS = 13 * 24 * 60 * 60 * 1000;
/** /invoice/token is limited to 10 calls/60s — never hammer it after a failed login. */
const LOGIN_FAILURE_COOLDOWN_MS = 60_000;

export class MisaApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly httpStatus?: number,
  ) {
    super(message);
  }
}

export interface MisaPublishItemResult {
  refId: string;
  transactionId: string | null;
  invNo: string | null;
  invSeries: string | null;
  invDate: string | null;
  errorCode: string | null;
  description: string | null;
}

export interface MisaPublishResult {
  success: boolean;
  errorCode: string | null;
  description: string | null;
  items: MisaPublishItemResult[];
  raw: unknown;
}

export interface MisaStatusItem {
  transactionId: string | null;
  refId: string | null;
  invNo: string | null;
  invDate: string | null;
  publishStatus: number | null;
  sendTaxStatus: number | null;
  errorCode: string | null;
  raw: Record<string, unknown>;
}

type Json = Record<string, unknown>;

/** `invoice` = publish API; `web` = draft API on the meInvoice web app (`/invoiceweb/*`). */
export type MisaScope = 'invoice' | 'web';

export interface MisaDraftResult {
  success: boolean;
  errorCode: string | null;
  description: string | null;
  errors: string[];
  raw: unknown;
}

/** MISA mixes PascalCase and camelCase between endpoints. */
export function pickField(obj: unknown, name: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  const record = obj as Json;
  if (name in record) return record[name];
  const lower = name.toLowerCase();
  const key = Object.keys(record).find((k) => k.toLowerCase() === lower);
  return key ? record[key] : undefined;
}

function str(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s ? s : null;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** PublishInvoiceResult / Data are sometimes JSON strings. */
export function parseMaybeJsonArray(value: unknown): Json[] {
  if (Array.isArray(value)) return value as Json[];
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as Json[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function parsePublishResponse(body: unknown): MisaPublishResult {
  const items = parseMaybeJsonArray(pickField(body, 'PublishInvoiceResult')).map((row) => ({
    refId: str(pickField(row, 'RefID')) ?? '',
    transactionId: str(pickField(row, 'TransactionID')),
    invNo: str(pickField(row, 'InvNo')),
    invSeries: str(pickField(row, 'InvSeries')),
    invDate: str(pickField(row, 'InvDate'))?.slice(0, 10) ?? null,
    errorCode: str(pickField(row, 'ErrorCode')),
    description: str(pickField(row, 'DescriptionErrorCode')),
  }));
  return {
    success: pickField(body, 'Success') === true,
    errorCode: str(pickField(body, 'ErrorCode')),
    description: str(pickField(body, 'DescriptionErrorCode')),
    items,
    raw: body,
  };
}

export function parseDraftResponse(body: unknown): MisaDraftResult {
  const rawErrors = pickField(body, 'Errors') ?? pickField(body, 'Error');
  const errors = Array.isArray(rawErrors)
    ? rawErrors.map((e) => (typeof e === 'string' ? e : JSON.stringify(e)))
    : typeof rawErrors === 'string' && rawErrors.trim()
      ? [rawErrors.trim()]
      : [];
  return {
    success: pickField(body, 'Success') === true,
    errorCode: str(pickField(body, 'ErrorCode')),
    description: str(pickField(body, 'DescriptionErrorCode')),
    errors,
    raw: body,
  };
}

export function parseStatusResponse(body: unknown): MisaStatusItem[] {
  return parseMaybeJsonArray(pickField(body, 'Data')).map((row) => ({
    transactionId: str(pickField(row, 'TransactionID')),
    refId: str(pickField(row, 'RefID')),
    invNo: str(pickField(row, 'InvNo')),
    invDate: str(pickField(row, 'InvDate'))?.slice(0, 10) ?? null,
    publishStatus: num(pickField(row, 'PublishStatus') ?? pickField(row, 'StatusCode')),
    sendTaxStatus: num(pickField(row, 'SendTaxStatus')),
    errorCode: str(pickField(row, 'ErrorCode')),
    raw: row,
  }));
}

@Injectable()
export class MisaMeinvoiceClient {
  private readonly logger = new Logger(MisaMeinvoiceClient.name);
  private token: { value: string; key: string; obtainedAt: number } | null = null;
  private lastLoginFailure: { key: string; at: number; code: string } | null = null;
  /** Draft API (`/invoiceweb/*`) has its own token endpoint, so cache it separately. */
  private webToken: { value: string; key: string; obtainedAt: number } | null = null;
  private webLoginFailure: { key: string; at: number; code: string } | null = null;
  private templateIdCache: { key: string; id: string; at: number } | null = null;

  clearToken(): void {
    this.token = null;
    this.webToken = null;
  }

  /** Manual «Kiểm tra kết nối» is a single call — don't let a stale cooldown hide the real result. */
  resetLoginCooldown(): void {
    this.lastLoginFailure = null;
    this.webLoginFailure = null;
  }

  /** Includes secrets so editing ClientSecret/password never reuses a stale token or cooldown. */
  private cacheKey(settings: ResolvedEInvoiceSettings): string {
    return [
      settings.baseUrl,
      settings.clientId,
      settings.clientSecret,
      settings.taxCode,
      settings.username,
      settings.password,
    ].join('|');
  }

  async getToken(settings: ResolvedEInvoiceSettings, force = false, scope: MisaScope = 'invoice'): Promise<string> {
    const web = scope === 'web';
    const missing = missingCredentialFields(settings).filter((f) => f !== 'invSeries');
    if (missing.length > 0) {
      throw new MisaApiError('MISSING_CREDENTIALS', `Thiếu cấu hình MISA: ${missing.join(', ')}`);
    }
    const key = this.cacheKey(settings);
    const cached = web ? this.webToken : this.token;
    if (!force && cached && cached.key === key && Date.now() - cached.obtainedAt < TOKEN_TTL_MS) {
      return cached.value;
    }
    const failure = web ? this.webLoginFailure : this.lastLoginFailure;
    if (failure && failure.key === key && Date.now() - failure.at < LOGIN_FAILURE_COOLDOWN_MS) {
      throw new MisaApiError('LOGIN_FAILED', `Đăng nhập MISA vừa lỗi (${failure.code}), chờ 60 giây`);
    }

    const body = await this.send(settings, 'POST', web ? '/invoiceweb/token' : '/invoice/token', {
      headers: { ClientSecret: settings.clientSecret },
      body: { taxcode: settings.taxCode, username: settings.username, password: settings.password },
    });
    const data = pickField(body, 'Data');
    const token = typeof data === 'string' ? data.trim() : str(pickField(data, 'Token') ?? pickField(data, 'AccessToken'));
    if (pickField(body, 'Success') !== true || !token) {
      const code = str(pickField(body, 'ErrorCode')) ?? 'LOGIN_FAILED';
      const detail =
        str(pickField(body, 'DescriptionErrorCode')) ?? str(pickField(body, 'Errors')) ?? null;
      if (web) this.webLoginFailure = { key, at: Date.now(), code };
      else this.lastLoginFailure = { key, at: Date.now(), code };
      throw new MisaApiError(
        'LOGIN_FAILED',
        `Đăng nhập MISA thất bại: ${code}${detail && detail !== code ? ` — ${detail}` : ''}. ` +
          'Kiểm tra ClientID/ClientSecret, mã số thuế, tài khoản + mật khẩu meInvoice (không bật 2FA) ' +
          'và ứng dụng đã được MISA duyệt sản phẩm meInvoice.',
      );
    }
    if (web) {
      this.webLoginFailure = null;
      this.webToken = { value: token, key, obtainedAt: Date.now() };
    } else {
      this.lastLoginFailure = null;
      this.token = { value: token, key, obtainedAt: Date.now() };
    }
    return token;
  }

  async getTemplates(settings: ResolvedEInvoiceSettings, year?: number): Promise<Json[]> {
    const flags = seriesFlags(settings.invSeries || '1C');
    const body = await this.authorized(settings, 'GET', '/invoice/templates', {
      query: {
        invoiceWithCode: String(flags.invoiceWithCode),
        ticket: 'false',
        year: String(year ?? new Date().getFullYear()),
      },
    });
    this.assertSuccess(body);
    return parseMaybeJsonArray(pickField(body, 'Data'));
  }

  /** Draft templates (`/invoiceweb/templates`) — IPTemplateID is what `/invoiceweb/insert` needs. */
  async getWebTemplates(settings: ResolvedEInvoiceSettings, year?: number): Promise<Json[]> {
    const flags = seriesFlags(settings.invSeries || '1C');
    const body = await this.authorized(settings, 'GET', '/invoiceweb/templates', {
      scope: 'web',
      query: {
        invoiceWithCode: String(flags.invoiceWithCode),
        ticket: 'false',
        year: String(year ?? new Date().getFullYear()),
      },
    });
    this.assertSuccess(body);
    return parseMaybeJsonArray(pickField(body, 'Data'));
  }

  /** IPTemplateID of the configured series; cached 30 min (token/templates endpoints are rate limited). */
  async resolveDraftTemplateId(settings: ResolvedEInvoiceSettings): Promise<string> {
    const key = `${this.cacheKey(settings)}|${settings.invSeries}`;
    if (this.templateIdCache && this.templateIdCache.key === key && Date.now() - this.templateIdCache.at < 30 * 60_000) {
      return this.templateIdCache.id;
    }
    const templates = await this.getWebTemplates(settings);
    const match = templates.find((t) => str(pickField(t, 'InvSeries')) === settings.invSeries);
    const id = match ? str(pickField(match, 'IPTemplateID') ?? pickField(match, 'TemplateID')) : null;
    if (!id) {
      throw new MisaApiError(
        'TEMPLATE_NOT_FOUND',
        `Không tìm thấy mẫu hóa đơn nháp cho ký hiệu ${settings.invSeries} trên MISA (kiểm tra ký hiệu và năm).`,
      );
    }
    this.templateIdCache = { key, id, at: Date.now() };
    return id;
  }

  /** Creates DRAFT invoices on the meInvoice web app. Never publishes / signs / issues. */
  async insertDrafts(settings: ResolvedEInvoiceSettings, invoices: Json[]): Promise<MisaDraftResult> {
    if (invoices.length === 0 || invoices.length > 30) {
      throw new Error('MISA draft insert accepts 1–30 invoices per request');
    }
    const body = await this.authorized(settings, 'POST', '/invoiceweb/insert', { scope: 'web', body: invoices });
    return parseDraftResponse(body);
  }

  async getCertificates(settings: ResolvedEInvoiceSettings): Promise<Json[]> {
    const body = await this.authorized(settings, 'GET', '/invoice/get-certificates');
    this.assertSuccess(body);
    return parseMaybeJsonArray(pickField(body, 'Data'));
  }

  async publish(settings: ResolvedEInvoiceSettings, invoices: MisaInvoiceData[]): Promise<MisaPublishResult> {
    if (invoices.length === 0 || invoices.length > 30) {
      throw new Error('MISA publishing accepts 1–30 invoices per request');
    }
    const body = await this.authorized(settings, 'POST', '/invoice/publishing', {
      body: { SignType: settings.signType, InvoiceData: invoices, PublishInvoiceData: null },
    });
    return parsePublishResponse(body);
  }

  async status(
    settings: ResolvedEInvoiceSettings,
    ids: string[],
    inputType: 1 | 2,
  ): Promise<MisaStatusItem[]> {
    const flags = seriesFlags(settings.invSeries);
    const body = await this.authorized(settings, 'POST', '/invoice/status', {
      query: {
        inputType: String(inputType),
        invoiceWithCode: String(flags.invoiceWithCode),
        invoiceCalcu: String(flags.invoiceCalcu),
      },
      body: ids,
    });
    this.assertSuccess(body);
    return parseStatusResponse(body);
  }

  async downloadPdf(settings: ResolvedEInvoiceSettings, transactionId: string): Promise<Buffer> {
    const flags = seriesFlags(settings.invSeries);
    const body = await this.authorized(settings, 'POST', '/invoice/Download', {
      query: {
        downloadDataType: 'Pdf',
        invoiceWithCode: String(flags.invoiceWithCode),
        invoiceCalcu: String(flags.invoiceCalcu),
      },
      body: [transactionId],
    });
    this.assertSuccess(body);
    const row = parseMaybeJsonArray(pickField(body, 'Data'))[0];
    const data = str(pickField(row, 'Data') ?? pickField(row, 'FileData'));
    if (!data) {
      throw new MisaApiError(str(pickField(row, 'ErrorCode')) ?? 'DOWNLOAD_EMPTY', 'MISA không trả file PDF');
    }
    return Buffer.from(data, 'base64');
  }

  private assertSuccess(body: unknown): void {
    if (pickField(body, 'Success') !== true) {
      const code = str(pickField(body, 'ErrorCode')) ?? 'UNKNOWN';
      const desc = str(pickField(body, 'DescriptionErrorCode')) ?? str(pickField(body, 'Errors')) ?? code;
      throw new MisaApiError(code, desc);
    }
  }

  /** Calls with a cached token; on an auth error logs in again once. */
  private async authorized(
    settings: ResolvedEInvoiceSettings,
    method: 'GET' | 'POST',
    path: string,
    options: { query?: Record<string, string>; body?: unknown; scope?: MisaScope } = {},
  ): Promise<unknown> {
    const scope = options.scope ?? 'invoice';
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.getToken(settings, attempt > 0, scope);
      try {
        const body = await this.send(settings, method, path, {
          query: options.query,
          body: options.body,
          headers: {
            Authorization: `Bearer ${token}`,
            ...(scope === 'web' ? { TaxCode: settings.taxCode } : {}),
          },
        });
        const code = str(pickField(body, 'ErrorCode'));
        if (attempt === 0 && pickField(body, 'Success') !== true && classifyMisaError(code) === 'AUTH') {
          this.clearToken();
          continue;
        }
        return body;
      } catch (error) {
        if (attempt === 0 && error instanceof MisaApiError && error.code === 'HTTP_401') {
          this.clearToken();
          continue;
        }
        throw error;
      }
    }
    throw new MisaApiError('HTTP_401', 'MISA từ chối token sau khi đăng nhập lại');
  }

  private async send(
    settings: ResolvedEInvoiceSettings,
    method: 'GET' | 'POST',
    path: string,
    options: { query?: Record<string, string>; body?: unknown; headers?: Record<string, string> },
  ): Promise<unknown> {
    const url = new URL(`${settings.baseUrl}${path}`);
    for (const [k, v] of Object.entries(options.query ?? {})) {
      url.searchParams.set(k, v);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ClientID: settings.clientId,
          ...(options.headers ?? {}),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new MisaApiError('NETWORK_ERROR', `Không gọi được MISA ${path}: ${message}`);
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (response.status === 429) {
      throw new MisaApiError('TooManyRequests', 'MISA giới hạn tần suất (429)', 429);
    }
    if (response.status === 401 || response.status === 403) {
      throw new MisaApiError('HTTP_401', `MISA từ chối truy cập (${response.status})`, response.status);
    }
    if (response.status >= 500) {
      throw new MisaApiError('HTTP_5XX', `MISA lỗi máy chủ (${response.status})`, response.status);
    }
    if (body === null) {
      this.logger.warn(`MISA ${path} returned non-JSON (HTTP ${response.status})`);
      throw new MisaApiError('INVALID_RESPONSE', `MISA trả dữ liệu không hợp lệ (HTTP ${response.status})`, response.status);
    }
    return body;
  }
}
