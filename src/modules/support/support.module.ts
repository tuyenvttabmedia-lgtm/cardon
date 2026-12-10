import { Module, forwardRef } from '@nestjs/common';
import { NotificationCenterModule } from '../notification-center/notification-center.module';
import { NotificationModule } from '../notification/notification.module';
import { SupportAccountController } from './controllers/support-account.controller';
import { SupportAdminController } from './controllers/support-admin.controller';
import { SupportAdminFilesController } from './controllers/support-admin-files.controller';
import { SupportRepository } from './repositories/support.repository';
import { SupportAutoCloseCronService } from './services/support-auto-close-cron.service';
import { SupportAutoCloseService } from './services/support-auto-close.service';
import { SupportService } from './services/support.service';
import { SupportUploadService } from './services/support-upload.service';

@Module({
  imports: [forwardRef(() => NotificationModule), NotificationCenterModule],
  controllers: [
    SupportAccountController,
    SupportAdminController,
    SupportAdminFilesController,
  ],
  providers: [
    SupportRepository,
    SupportService,
    SupportUploadService,
    SupportAutoCloseService,
    SupportAutoCloseCronService,
  ],
  exports: [SupportService, SupportAutoCloseService],
})
export class SupportModule {}
