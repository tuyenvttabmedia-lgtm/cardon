import { Module, forwardRef } from '@nestjs/common';
import { NotificationCenterModule } from '../notification-center/notification-center.module';
import { NotificationModule } from '../notification/notification.module';
import { SupportAccountController } from './controllers/support-account.controller';
import { SupportAdminController } from './controllers/support-admin.controller';
import { SupportAdminFilesController } from './controllers/support-admin-files.controller';
import { SupportAutoCloseModule } from './support-auto-close.module';
import { SupportService } from './services/support.service';
import { SupportUploadService } from './services/support-upload.service';

@Module({
  imports: [
    forwardRef(() => NotificationModule),
    NotificationCenterModule,
    SupportAutoCloseModule,
  ],
  controllers: [
    SupportAccountController,
    SupportAdminController,
    SupportAdminFilesController,
  ],
  providers: [SupportService, SupportUploadService],
  exports: [SupportService, SupportAutoCloseModule],
})
export class SupportModule {}
