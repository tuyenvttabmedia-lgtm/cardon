import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { isValidVnTaxCode, normalizeTaxCode } from '../entities/tax-code.util';
import { MisaTt86Client, MisaTt86Error, Tt86CompanyInfo } from '../providers/misa-tt86.client';
import { PublicTaxCodeClient, PublicTaxSource } from '../providers/public-tax-code.client';
import { EInvoiceSettingsService } from './einvoice-settings.service';

const MISA_RETRY_AFTER_MS = 10 * 60 * 1000;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 500;

type LookupSource = 'MISA_TT86' | PublicTaxSource;

function toView(company: Tt86CompanyInfo, source: LookupSource) {
  return {
    ok: true as const,
    taxCode: company.taxCode,
    companyName: company.companyName,
    address: company.address,
    activeStatus: company.activeStatus,
    status: company.status,
    owner: company.owner,
    /** status "00" observed as đang hoạt động on CQT via MISA. */
    isActive: company.status === '00' || /đang hoạt động/i.test(company.activeStatus ?? ''),
    source,
  };
}

@Injectable()
export class TaxCodeLookupService {
  private misaDownUntil = 0;
  private readonly cache = new Map<string, { at: number; view: ReturnType<typeof toView> }>();

  constructor(
    private readonly settings: EInvoiceSettingsService,
    private readonly tt86: MisaTt86Client,
    private readonly fallback: PublicTaxCodeClient,
  ) {}

  async lookup(rawTaxCode: string) {
    const taxCode = normalizeTaxCode(rawTaxCode || '');
    if (!isValidVnTaxCode(taxCode)) {
      throw new BadRequestException('MST không hợp lệ (10 số, 12 số hoặc 10-3 chi nhánh)');
    }
    const cached = this.cache.get(taxCode);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.view;

    let view: ReturnType<typeof toView> | null = null;
    let misaNotFound = false;
    if (Date.now() >= this.misaDownUntil) {
      try {
        const resolved = await this.settings.resolve();
        view = toView(await this.tt86.lookup(resolved, taxCode), 'MISA_TT86');
      } catch (error) {
        if (!(error instanceof MisaTt86Error)) throw error;
        if (error.code === 'NOT_FOUND') misaNotFound = true;
        else if (error.code !== 'LOOKUP_FAILED' && error.code !== 'INCOMPLETE') {
          this.misaDownUntil = Date.now() + MISA_RETRY_AFTER_MS;
        }
      }
    }
    if (!view) {
      try {
        const found = await this.fallback.lookup(taxCode);
        view = toView(found.company, found.source);
      } catch (error) {
        if (misaNotFound || (error instanceof MisaTt86Error && error.code === 'NOT_FOUND')) {
          throw new BadRequestException('Không tìm thấy doanh nghiệp với MST này trên CQT');
        }
        throw new ServiceUnavailableException(
          'Tra cứu MST tạm thời chưa sẵn sàng. Vui lòng nhập tay tên và địa chỉ công ty.',
        );
      }
    }
    if (this.cache.size >= CACHE_MAX) this.cache.clear();
    this.cache.set(taxCode, { at: Date.now(), view });
    return view;
  }
}
