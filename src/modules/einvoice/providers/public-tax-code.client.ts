import { Injectable } from '@nestjs/common';
import { MisaTt86Error, Tt86CompanyInfo } from './misa-tt86.client';

const TIMEOUT_MS = 6_000;

export type PublicTaxSource = 'VIETQR' | 'XINVOICE';

export interface PublicTaxLookup {
  source: PublicTaxSource;
  company: Tt86CompanyInfo;
}

type Json = Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function toCompany(taxCode: string, name: unknown, address: unknown, status: unknown): Tt86CompanyInfo {
  const companyName = text(name);
  const addr = text(address);
  if (!companyName || !addr) {
    throw new MisaTt86Error('INCOMPLETE', 'Nguồn tra cứu trả về thiếu tên hoặc địa chỉ công ty');
  }
  return { taxCode, companyName, address: addr, activeStatus: text(status) || null, status: null, owner: null };
}

/** Public business-registry lookups used when MISA TT86 is unreachable. */
@Injectable()
export class PublicTaxCodeClient {
  async lookup(taxCode: string): Promise<PublicTaxLookup> {
    const sources: Array<[PublicTaxSource, () => Promise<Tt86CompanyInfo>]> = [
      ['VIETQR', () => this.vietqr(taxCode)],
      ['XINVOICE', () => this.xinvoice(taxCode)],
    ];
    let notFound = false;
    for (const [source, run] of sources) {
      try {
        return { source, company: await run() };
      } catch (error) {
        if (error instanceof MisaTt86Error && error.code === 'NOT_FOUND') notFound = true;
      }
    }
    if (notFound) throw new MisaTt86Error('NOT_FOUND', 'Không tìm thấy doanh nghiệp với MST này');
    throw new MisaTt86Error('NETWORK_ERROR', 'Không kết nối được nguồn tra cứu MST');
  }

  private async vietqr(taxCode: string): Promise<Tt86CompanyInfo> {
    const { body } = await this.get(`https://api.vietqr.io/v2/business/${encodeURIComponent(taxCode)}`);
    const code = text(body?.code);
    if (code === '51') throw new MisaTt86Error('NOT_FOUND', 'Không tìm thấy doanh nghiệp với MST này');
    const data = body?.data as Json | null | undefined;
    if (code !== '00' || !data) throw new MisaTt86Error('LOOKUP_FAILED', 'VietQR lookup failed');
    return toCompany(text(data.id) || taxCode, data.name, data.address, data.status);
  }

  private async xinvoice(taxCode: string): Promise<Tt86CompanyInfo> {
    const { status, body } = await this.get(
      `https://api.xinvoice.vn/gdt-api/tax-payer/${encodeURIComponent(taxCode)}`,
    );
    if (status === 404) throw new MisaTt86Error('NOT_FOUND', 'Không tìm thấy doanh nghiệp với MST này');
    if (status !== 200 || !body || body.success === false) {
      throw new MisaTt86Error('LOOKUP_FAILED', 'XInvoice lookup failed');
    }
    return toCompany(text(body.taxID) || taxCode, body.name, body.address, body.status);
  }

  private async get(url: string): Promise<{ status: number; body: Json | null }> {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'CardOn/1.0' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const raw = await res.text();
    try {
      return { status: res.status, body: JSON.parse(raw) as Json };
    } catch {
      return { status: res.status, body: null };
    }
  }
}
