import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { isValidVnTaxCode, normalizeTaxCode } from '../entities/tax-code.util';
import { MisaTt86Client, MisaTt86Error } from '../providers/misa-tt86.client';
import { EInvoiceSettingsService } from './einvoice-settings.service';

@Injectable()
export class TaxCodeLookupService {
  constructor(
    private readonly settings: EInvoiceSettingsService,
    private readonly tt86: MisaTt86Client,
  ) {}

  async lookup(rawTaxCode: string) {
    const taxCode = normalizeTaxCode(rawTaxCode || '');
    if (!isValidVnTaxCode(taxCode)) {
      throw new BadRequestException('MST không hợp lệ (10 số hoặc 10-3 chi nhánh)');
    }
    const resolved = await this.settings.resolve();
    try {
      const company = await this.tt86.lookup(resolved, taxCode);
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
        source: 'MISA_TT86' as const,
      };
    } catch (error) {
      if (error instanceof MisaTt86Error) {
        if (error.code === 'MISSING_CREDENTIALS' || error.code === 'AUTH_FAILED') {
          throw new ServiceUnavailableException(
            'Tra cứu MST tạm thời chưa sẵn sàng. Vui lòng nhập tay tên và địa chỉ công ty.',
          );
        }
        if (error.code === 'NOT_FOUND') {
          throw new BadRequestException('Không tìm thấy doanh nghiệp với MST này trên CQT');
        }
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}
