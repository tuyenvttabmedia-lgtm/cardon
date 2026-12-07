import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TelegramNotificationService } from '../notification/providers/telegram-notification.service';
import { EInvoiceAdminController } from './controllers/einvoice-admin.controller';
import { MisaMeinvoiceClient } from './providers/misa-meinvoice.client';
import { EInvoiceRepository } from './repositories/einvoice.repository';
import { EInvoiceAlertService } from './services/einvoice-alert.service';
import { EInvoiceCronService } from './services/einvoice-cron.service';
import { EInvoiceIssuerService } from './services/einvoice-issuer.service';
import { EInvoiceSettingsService } from './services/einvoice-settings.service';

/** Standalone: reads orders, never writes them. No dependency on payment/provider/eSIM modules. */
@Module({
  imports: [AuthModule],
  controllers: [EInvoiceAdminController],
  providers: [
    EInvoiceRepository,
    EInvoiceSettingsService,
    EInvoiceAlertService,
    EInvoiceIssuerService,
    EInvoiceCronService,
    MisaMeinvoiceClient,
    TelegramNotificationService,
  ],
})
export class EInvoiceModule {}
