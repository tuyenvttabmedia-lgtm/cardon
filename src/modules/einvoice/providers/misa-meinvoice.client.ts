import { randomUUID } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  ResolvedEInvoiceSettings,
  missingCredentialFields,
  sameSeriesTemplate,
  seriesFlags,
} from '../entities/einvoice-settings';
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
  invSeries: string | null;
  publishStatus: number | null;
  sendTaxStatus: number | null;
  errorCode: string | null;
  raw: Record<string, unknown>;
}

type Json = Record<string, unknown>;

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

/** The draft API returns ErrorCode as a list of codes. */
function errorCodeOf(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const code = str(entry);
      if (code) return code;
    }
    return null;
  }
  return str(value);
}

function descriptionOf(body: unknown): string | null {
  return str(pickField(body, 'DescriptionErrorCode')) ?? str(pickField(body, 'ErrorDescription'));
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
    errorCode: errorCodeOf(pickField(row, 'ErrorCode')),
    description: descriptionOf(row),
  }));
  return {
    success: pickField(body, 'Success') === true,
    errorCode: errorCodeOf(pickField(body, 'ErrorCode')),
    description: descriptionOf(body),
    items,
    raw: body,
  };
}

export function parseDraftResponse(body: unknown): MisaDraftResult {
  const rawErrors = pickField(body, 'Errors') ?? pickField(body, 'Error');
  // /invoiceweb/insert reports per-invoice failures as a JSON string: [{"RefID":…,"ErrorMessage":"DuplicateRefID"}].
  const itemErrors = parseMaybeJsonArray(rawErrors)
    .filter((e) => e && typeof e === 'object')
    .map((e) => str(pickField(e, 'ErrorMessage')) ?? str(pickField(e, 'ErrorCode')))
    .filter((e): e is string => e !== null);
  const errors =
    itemErrors.length > 0
      ? itemErrors
      : Array.isArray(rawErrors)
        ? rawErrors.map((e) => (typeof e === 'string' ? e : JSON.stringify(e)))
        : typeof rawErrors === 'string' && rawErrors.trim()
          ? [rawErrors.trim()]
          : [];
  const itemCode = itemErrors.find((e) => /^[A-Za-z][A-Za-z0-9_]*$/.test(e)) ?? null;
  return {
    success: pickField(body, 'Success') === true,
    errorCode: errorCodeOf(pickField(body, 'ErrorCode')) ?? itemCode,
    description: descriptionOf(body),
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
    invSeries: str(pickField(row, 'InvSeries')),
    publishStatus: num(pickField(row, 'PublishStatus') ?? pickField(row, 'StatusCode')),
    sendTaxStatus: num(pickField(row, 'SendTaxStatus')),
    errorCode: errorCodeOf(pickField(row, 'ErrorCode')),
    raw: row,
  }));
}

/**
 * `/invoiceweb/token` returns the token as a string. Depending on the response it may arrive wrapped:
 * a JSON-encoded string (extra quotes), a JSON object string, or already prefixed with "Bearer ".
 * Returns the bare token, or null when nothing usable was found.
 */
export function normalizeWebToken(data: unknown): string | null {
  let value: unknown = data;
  for (let i = 0; i < 3 && typeof value === 'string'; i++) {
    const s = value.trim();
    if (s.startsWith('{') || (s.startsWith('"') && s.endsWith('"'))) {
      try {
        value = JSON.parse(s);
        continue;
      } catch {
        break;
      }
    }
    break;
  }
  if (value && typeof value === 'object') {
    value = pickField(value, 'Token') ?? pickField(value, 'AccessToken') ?? pickField(value, 'access_token') ?? null;
  }
  if (typeof value !== 'string') return null;
  const token = value.trim().replace(/^Bearer\s+/i, '').trim();
  return token || null;
}

/** Token facts safe to show in admin diagnostics: never the token itself. */
export function describeWebToken(raw: unknown, token: string | null): string {
  const parts = token ? token.split('.') : [];
  const jwt = parts.length === 3 && parts.every((p) => /^[A-Za-z0-9_-]+$/.test(p));
  const rawText = typeof raw === 'string' ? raw.trim() : '';
  return [
    `kiểu=${describeShape(raw)}`,
    rawText.startsWith('"') ? 'có dấu nháy bao ngoài' : null,
    rawText.startsWith('{') ? 'là chuỗi JSON object' : null,
    /^Bearer\s/i.test(rawText) ? 'có sẵn tiền tố Bearer' : null,
    /\s/.test(rawText) ? 'có khoảng trắng/xuống dòng' : null,
    token ? `token sau chuẩn hóa dài ${token.length}` : 'không tách được token',
    jwt ? 'dạng JWT' : token ? 'không phải JWT' : null,
  ]
    .filter(Boolean)
    .join(', ');
}

/** Shape of an unknown MISA payload for diagnostics: keys, types and lengths only — no values. */
export function describeShape(value: unknown): string {
  if (typeof value === 'string') return `string(len ${value.length})`;
  if (value && typeof value === 'object') {
    return Object.entries(value as Json)
      .map(([k, v]) => `${k}:${typeof v === 'string' ? `str(${v.length})` : typeof v}`)
      .join(', ');
  }
  return String(value);
}

/** meInvoice web PublishStatus: 4 waiting for tax code, 6 code granted, 7 code refused. */
const WEB_PUBLISHED_STATUSES = new Set([4, 6, 7]);

function isEmptyList(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === 'string' && /^(\[\s*\])?$/.test(value.trim());
}

/** Normalizes a published meInvoice web row, or returns null while it is still a draft. */
export function asWebPublished(row: MisaStatusItem): MisaStatusItem | null {
  if (!WEB_PUBLISHED_STATUSES.has(row.publishStatus ?? -1) || !row.transactionId || !/^\d+$/.test(row.invNo ?? '')) {
    return null;
  }
  return { ...row, publishStatus: 1, sendTaxStatus: num(pickField(row.raw, 'SendToTaxStatus')) };
}

function vietnamYear(now: Date = new Date()): number {
  return new Date(now.getTime() + 7 * 60 * 60 * 1000).getUTCFullYear();
}

@Injectable()
export class MisaMeinvoiceClient {
  private readonly logger = new Logger(MisaMeinvoiceClient.name);
  private token: { value: string; key: string; obtainedAt: number } | null = null;
  private lastLoginFailure: { key: string; at: number; code: string } | null = null;
  private templateIdCache: { key: string; id: string; at: number } | null = null;
  /** The draft API (`/invoiceweb/*`, meInvoice web app) has its own token endpoint and token. */
  private webToken: { value: string; key: string; obtainedAt: number } | null = null;
  /** Key names + value lengths of the last /invoiceweb/token Data (never the secret value). */
  webTokenShape: string | null = null;
  private webLoginFailure: { key: string; at: number; code: string } | null = null;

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

  /** Token for the draft API (POST /invoiceweb/token). */
  getWebToken(settings: ResolvedEInvoiceSettings, force = false): Promise<string> {
    return this.getToken(settings, force, true);
  }

  async getToken(settings: ResolvedEInvoiceSettings, force = false, web = false): Promise<string> {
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
    const token = web
      ? normalizeWebToken(data)
      : typeof data === 'string'
        ? data.trim()
        : str(pickField(data, 'Token') ?? pickField(data, 'AccessToken') ?? pickField(data, 'access_token'));
    if (web) {
      this.webTokenShape = describeWebToken(data, token);
      this.logger.log(`MISA invoiceweb token: ${this.webTokenShape}`);
    }
    if (pickField(body, 'Success') !== true || !token) {
      const code = errorCodeOf(pickField(body, 'ErrorCode')) ?? 'LOGIN_FAILED';
      const detail = descriptionOf(body) ?? str(pickField(body, 'Errors')) ?? null;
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
        year: String(year ?? vietnamYear()),
      },
    });
    this.assertSuccess(body);
    return parseMaybeJsonArray(pickField(body, 'Data'));
  }

  /**
   * IPTemplateID of the configured series (from `/invoice/templates`) — `/invoiceweb/insert` needs it as
   * InvoiceTemplateID. Cached 30 min because the templates endpoint is rate limited.
   */
  async resolveDraftTemplateId(settings: ResolvedEInvoiceSettings): Promise<string> {
    const key = `${this.cacheKey(settings)}|${settings.invSeries}`;
    if (this.templateIdCache && this.templateIdCache.key === key && Date.now() - this.templateIdCache.at < 30 * 60_000) {
      return this.templateIdCache.id;
    }
    const templates = await this.getTemplates(settings);
    const match = templates.find((t) => sameSeriesTemplate(str(pickField(t, 'InvSeries')) ?? '', settings.invSeries));
    const id = match ? str(pickField(match, 'IPTemplateID')) : null;
    if (!id) {
      throw new MisaApiError(
        'TEMPLATE_NOT_FOUND',
        `Không tìm thấy mẫu hóa đơn cho ký hiệu ${settings.invSeries} trên MISA (kiểm tra ký hiệu và năm).`,
      );
    }
    this.templateIdCache = { key, id, at: Date.now() };
    return id;
  }

  /** Creates DRAFT invoices on the meInvoice web app (unsigned, unnumbered). Never publishes. */
  async insertDrafts(settings: ResolvedEInvoiceSettings, invoices: Json[]): Promise<MisaDraftResult> {
    if (invoices.length === 0 || invoices.length > 30) {
      throw new Error('MISA draft insert accepts 1–30 invoices per request');
    }
    const body = await this.authorized(settings, 'POST', '/invoiceweb/insert', {
      body: invoices,
      headers: { TaxCode: settings.taxCode },
      web: true,
    });
    return parseDraftResponse(body);
  }

  /** Claim names (and short values) of the draft-API JWT, to compare with what `/invoiceweb/insert` expects. */
  static describeJwt(token: string): Record<string, string> {
    try {
      const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as Json;
      return Object.fromEntries(
        Object.entries(payload).map(([k, v]) => [k, String(typeof v === 'object' ? JSON.stringify(v) : v).slice(0, 60)]),
      );
    } catch {
      return { error: 'not a JWT' };
    }
  }

  /**
   * Diagnostics for `/invoiceweb/insert` 401: tries header variants (stops at the first success) and reports the raw
   * status + body of each. Every attempt carries a fresh RefID, so a success just leaves one TEST draft behind.
   */
  async probeDraftInsert(settings: ResolvedEInvoiceSettings, invoice: Json) {
    const webToken = await this.getWebToken(settings, true);
    const invoiceToken = await this.getToken(settings);
    const taxCode = settings.taxCode;
    const variants: Array<{ name: string; headers: Record<string, string> }> = [
      { name: 'web token, Bearer, TaxCode (hiện tại)', headers: { Authorization: `Bearer ${webToken}`, TaxCode: taxCode } },
      { name: 'web token không có chữ Bearer', headers: { Authorization: webToken, TaxCode: taxCode } },
      { name: 'web token, Bearer, không TaxCode', headers: { Authorization: `Bearer ${webToken}` } },
      {
        name: 'web token, Bearer, TaxCode, ClientSecret',
        headers: { Authorization: `Bearer ${webToken}`, TaxCode: taxCode, ClientSecret: settings.clientSecret },
      },
      { name: 'invoice token, Bearer, TaxCode', headers: { Authorization: `Bearer ${invoiceToken}`, TaxCode: taxCode } },
    ];
    const results: Array<{ variant: string; status: number | string; body: string }> = [];
    let workingVariant: string | null = null;
    for (const v of variants) {
      try {
        const response = await fetch(new URL(`${settings.baseUrl}/invoiceweb/insert`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ClientID: settings.clientId, ...v.headers },
          body: JSON.stringify([{ ...invoice, RefID: randomUUID() }]),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const text = (await response.text()).replace(/\s+/g, ' ').trim().slice(0, 300);
        results.push({ variant: v.name, status: response.status, body: text });
        if (response.ok && /"success"\s*:\s*true/i.test(text)) {
          workingVariant = v.name;
          break;
        }
      } catch (error) {
        results.push({ variant: v.name, status: 'ERROR', body: error instanceof Error ? error.message : String(error) });
      }
    }
    return { webToken: this.webTokenShape, webTokenClaims: MisaMeinvoiceClient.describeJwt(webToken), results, workingVariant };
  }

  async getCertificates(settings: ResolvedEInvoiceSettings): Promise<Json[]> {
    const body = await this.authorized(settings, 'GET', '/invoice/get-certificates');
    this.assertSuccess(body);
    return parseMaybeJsonArray(pickField(body, 'Data'));
  }

  async publish(
    settings: ResolvedEInvoiceSettings,
    invoices: MisaInvoiceData[],
    signType: 2 | 5 = 2,
  ): Promise<MisaPublishResult> {
    if (invoices.length === 0 || invoices.length > 30) {
      throw new Error('MISA publishing accepts 1–30 invoices per request');
    }
    const body = await this.authorized(settings, 'POST', '/invoice/publishing', {
      body: { SignType: signType, InvoiceData: invoices, PublishInvoiceData: null },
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

  /** Invoices (drafts included) present on the meInvoice web app, looked up by RefID. */
  async webList(settings: ResolvedEInvoiceSettings, refIds: string[]): Promise<MisaStatusItem[]> {
    const flags = seriesFlags(settings.invSeries);
    const body = await this.authorized(settings, 'POST', '/invoiceweb/getlist', {
      query: { invoiceWithCode: String(flags.invoiceWithCode) },
      body: refIds,
      headers: { TaxCode: settings.taxCode },
      web: true,
    });
    this.assertSuccess(body);
    const data = pickField(body, 'Data');
    const rows = parseStatusResponse(body);
    // An unreadable payload must not be mistaken for deleted drafts.
    if (rows.length === 0 && data != null && !isEmptyList(data)) {
      throw new MisaApiError('INVALID_RESPONSE', 'MISA trả danh sách hóa đơn nháp không đọc được');
    }
    return rows.filter((row) => pickField(row.raw, 'IsInvoiceDeleted') !== true);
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
      const code = errorCodeOf(pickField(body, 'ErrorCode')) ?? 'UNKNOWN';
      const desc = descriptionOf(body) ?? str(pickField(body, 'Errors')) ?? code;
      throw new MisaApiError(code, desc);
    }
  }

  /** Calls with a cached token; on an auth error logs in again once. */
  private async authorized(
    settings: ResolvedEInvoiceSettings,
    method: 'GET' | 'POST',
    path: string,
    options: { query?: Record<string, string>; body?: unknown; headers?: Record<string, string>; web?: boolean } = {},
  ): Promise<unknown> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.getToken(settings, attempt > 0, options.web === true);
      try {
        const body = await this.send(settings, method, path, {
          query: options.query,
          body: options.body,
          headers: { ...(options.headers ?? {}), Authorization: `Bearer ${token}` },
        });
        const code = errorCodeOf(pickField(body, 'ErrorCode'));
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
    const bodyCode = errorCodeOf(pickField(body, 'ErrorCode'));
    if (response.status >= 400 && (bodyCode === 'KeyBlocked' || bodyCode === 'KeyPermanentlyBlocked')) {
      throw new MisaApiError(bodyCode, descriptionOf(body) ?? bodyCode, response.status);
    }
    if (response.status === 429) {
      throw new MisaApiError('TooManyRequests', 'MISA giới hạn tần suất (429)', 429);
    }
    if (response.status === 401 || response.status === 403) {
      const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 300);
      throw new MisaApiError(
        'HTTP_401',
        `MISA từ chối truy cập (${response.status}) tại ${method} ${path}${snippet ? `: ${snippet}` : ''}`,
        response.status,
      );
    }
    if (response.status >= 500) {
      throw new MisaApiError('HTTP_5XX', `MISA lỗi máy chủ (${response.status})`, response.status);
    }
    if (body === null) {
      this.logger.warn(`MISA ${path} returned non-JSON (HTTP ${response.status})`);
      throw new MisaApiError('INVALID_RESPONSE', `MISA trả dữ liệu không hợp lệ (HTTP ${response.status}) tại ${method} ${path}`, response.status);
    }
    return body;
  }
}
