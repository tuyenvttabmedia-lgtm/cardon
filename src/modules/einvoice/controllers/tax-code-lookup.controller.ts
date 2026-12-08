import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PlatformMaintenanceGuard } from '../../maintenance-center/guards/platform-maintenance.guard';
import { TaxCodeLookupService } from '../services/tax-code-lookup.service';

/** Authenticated retail checkout: lookup company name/address from CQT via MISA TT86. */
@Controller('tax-code')
@UseGuards(JwtAuthGuard, PlatformMaintenanceGuard)
export class TaxCodeLookupController {
  constructor(private readonly lookupService: TaxCodeLookupService) {}

  @Get('lookup')
  lookup(@Query('taxCode') taxCode: string) {
    return this.lookupService.lookup(taxCode ?? '');
  }
}
