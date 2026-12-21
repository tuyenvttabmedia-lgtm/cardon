import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CardEncryptionService } from '../provider/services/card-encryption.service';
import {
  InvestigationAdminController,
  InvestigationOrderController,
} from './controllers/investigation-admin.controller';
import { InvestigationRepository } from './repositories/investigation.repository';
import { InvestigationPdfService } from './services/investigation-pdf.service';
import { InvestigationService } from './services/investigation.service';

/** Additive investigation desk. Reads orders/payments; never mutates money-flow. */
@Module({
  imports: [AuthModule],
  controllers: [InvestigationAdminController, InvestigationOrderController],
  providers: [
    InvestigationRepository,
    InvestigationService,
    InvestigationPdfService,
    // Serial-only decrypt for partner PDF (stateless; same ENCRYPTION_KEY as card_records).
    CardEncryptionService,
  ],
  exports: [InvestigationService],
})
export class InvestigationModule {}
