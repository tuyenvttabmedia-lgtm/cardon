import { Module } from '@nestjs/common';
import { SupportRepository } from './repositories/support.repository';
import { SupportAutoCloseCronService } from './services/support-auto-close-cron.service';
import { SupportAutoCloseService } from './services/support-auto-close.service';

/** Worker-safe: no HTTP controllers — idle ticket auto-close cron only. */
@Module({
  providers: [
    SupportRepository,
    SupportAutoCloseService,
    SupportAutoCloseCronService,
  ],
  exports: [SupportRepository, SupportAutoCloseService],
})
export class SupportAutoCloseModule {}
