import { Injectable, Logger } from '@nestjs/common';
import { ResolvedEInvoiceSettings, missingCredentialFields } from '../entities/einvoice-settings';
import { normalizeTaxCode } from '../entities/tax-code.util';

const OAUTH_TIMEOUT_MS = 5_000;
const LOOKUP_TIMEOUT_MS = 6_000;
const TOKEN_TTL_MS = 12 * 24 * 60 * 60 * 1000;
const LOGIN_FAILURE_COOLDOWN_MS = 60_000;
/** meInvoice App v2 (TT86) — separate from Open API publish base URL. */
export const DEFAULT_TT86_BASE_URL = 'https://app.meinvoice.vn/api/v2';

export class MisaTt86Error extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface Tt86CompanyInfo {
  taxCode: string;
  companyName: string;
  address: string;
  activeStatus: string | null;
  /** CQT status code; "00" = đang hoạt động (observed). */
  status: string | null;
  owner: string | null;
}

@Injectable()
export class MisaTt86Client {
  private readonly logger = new Logger(MisaTt86Client.name);
  private token: string | null = null;
  private tokenExpiresAt = 0;
  private loginBlockedUntil = 0;
  private tokenSellerKey: string | null = null;

  async lookup(settings: ResolvedEInvoiceSettings, buyerTaxCode: string): Promise<Tt86CompanyInfo> {
    const missing = missingCredentialFields(settings).filter((f) =>
      ['taxCode', 'username', 'password'].includes(f),
    );
    if (missing.length > 0) {
      throw new MisaTt86Error('MISSING_CREDENTIALS', `Thiếu cấu hình MISA: ${missing.join(', ')}`);
    }
    const taxCode = normalizeTaxCode(buyerTaxCode);
    const token = await this.getToken(settings);
    const res = await this.fetchJson(
      `${DEFAULT_TT86_BASE_URL}/customer/tt86?taxCode=${encodeURIComponent(taxCode)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          TaxCode: settings.taxCode,
          Accept: 'application/json',
        },
      },
      LOOKUP_TIMEOUT_MS,
    );
    if (res.status === 401 || res.status === 403) {
      this.token = null;
      throw new MisaTt86Error('AUTH_FAILED', 'Phiên tra cứu MST MISA đã hết hạn');
    }
    if (!res.okBody?.success) {
      const errMsg =
        typeof res.okBody?.error === 'string' && res.okBody.error
          ? res.okBody.error
          : 'Không tra cứu được MST từ CQT';
      throw new MisaTt86Error('LOOKUP_FAILED', errMsg);
    }
    const rows = parseDataRows(res.okBody.data);
    const row = rows[0];
    if (!row) {
      throw new MisaTt86Error('NOT_FOUND', 'Không tìm thấy doanh nghiệp với MST này');
    }
    const companyName = String(row.companyName ?? '').trim();
    const address = String(row.address ?? '').trim();
    if (!companyName || !address) {
      throw new MisaTt86Error('INCOMPLETE', 'CQT trả về thiếu tên hoặc địa chỉ công ty');
    }
    return {
      taxCode: String(row.taxCode ?? taxCode).trim(),
      companyName,
      address,
      activeStatus: row.activeStatus ? String(row.activeStatus) : null,
      status: row.status != null ? String(row.status) : null,
      owner: row.owner ? String(row.owner) : null,
    };
  }

  private async getToken(settings: ResolvedEInvoiceSettings): Promise<string> {
    const sellerKey = `${settings.taxCode}|${settings.username}`;
    if (this.token && this.tokenSellerKey === sellerKey && Date.now() < this.tokenExpiresAt) {
      return this.token;
    }
    if (Date.now() < this.loginBlockedUntil) {
      throw new MisaTt86Error('AUTH_COOLDOWN', 'Tạm khóa đăng nhập MISA TT86 sau lỗi trước đó');
    }
    const body = new URLSearchParams({
      grant_type: 'password',
      username: settings.username,
      password: settings.password,
    });
    const res = await this.fetchJson(
      `${DEFAULT_TT86_BASE_URL}/oauth`,
      {
        method: 'POST',
        headers: {
          TaxCode: settings.taxCode,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
      },
      OAUTH_TIMEOUT_MS,
    );
    const token = typeof res.okBody?.access_token === 'string' ? res.okBody.access_token : null;
    if (!token) {
      this.loginBlockedUntil = Date.now() + LOGIN_FAILURE_COOLDOWN_MS;
      this.logger.warn(`TT86 oauth failed: ${res.rawText.slice(0, 200)}`);
      throw new MisaTt86Error('AUTH_FAILED', 'Không đăng nhập được meInvoice để tra cứu MST');
    }
    this.token = token;
    this.tokenSellerKey = sellerKey;
    this.tokenExpiresAt = Date.now() + TOKEN_TTL_MS;
    this.loginBlockedUntil = 0;
    return token;
  }

  private async fetchJson(
    url: string,
    init: RequestInit,
    timeoutMs: number,
  ): Promise<{ okBody: Record<string, unknown> | null; rawText: string; status: number }> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      const rawText = await res.text();
      let okBody: Record<string, unknown> | null = null;
      try {
        okBody = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        okBody = null;
      }
      return { okBody, rawText, status: res.status };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new MisaTt86Error('NETWORK_ERROR', `Lỗi mạng khi gọi MISA TT86: ${message}`);
    } finally {
      clearTimeout(timer);
    }
  }
}

function parseDataRows(data: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(data)) return data as Array<Record<string, unknown>>;
  if (typeof data === 'string' && data.trim()) {
    try {
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) return parsed as Array<Record<string, unknown>>;
    } catch {
      return [];
    }
  }
  return [];
}
