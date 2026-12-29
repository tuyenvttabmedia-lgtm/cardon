import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MaintenanceCenterModule } from '../maintenance-center/maintenance-center.module';
import { TelegramNotificationService } from '../notification/providers/telegram-notification.service';
import { EInvoiceAdminController } from './controllers/einvoice-admin.controller';
import { TaxCodeLookupController } from './controllers/tax-code-lookup.controller';
import { MisaMeinvoiceClient } from './providers/misa-meinvoice.client';
import { MisaTt86Client } from './providers/misa-tt86.client';
import { PublicTaxCodeClient } from './providers/public-tax-code.client';
import { EInvoiceRepository } from './repositories/einvoice.repository';
import { EInvoiceAlertService } from './services/einvoice-alert.service';
import { EInvoiceCronService } from './services/einvoice-cron.service';
import { EInvoiceIssuerService } from './services/einvoice-issuer.service';
import { EInvoiceSettingsService } from './services/einvoice-settings.service';
import { TaxCodeLookupService } from './services/tax-code-lookup.service';

/** Standalone: reads orders and only writes their invoice fields on admin correction. No dependency on payment/provider/eSIM modules. */
@Module({
  imports: [AuthModule, MaintenanceCenterModule],
  controllers: [EInvoiceAdminController, TaxCodeLookupController],
  providers: [
    EInvoiceRepository,
    EInvoiceSettingsService,
    EInvoiceAlertService,
    EInvoiceIssuerService,
    EInvoiceCronService,
    MisaMeinvoiceClient,
    MisaTt86Client,
    PublicTaxCodeClient,
    TaxCodeLookupService,
    TelegramNotificationService,
  ],
})
export class EInvoiceModule {}
