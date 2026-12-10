import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { shouldRegisterWorkers } from '../../../config/process-role';
import { SupportAutoCloseService } from './support-auto-close.service';

const DEFAULT_INTERVAL_MS = 6 * 60 * 60 * 1000;
const FIRST_DELAY_MS = 2 * 60 * 1000;

/**
 * Hard kill: SUPPORT_AUTO_CLOSE_ENABLED must be true (default OFF).
 * Only runs on worker / APP_ROLE=all.
 */
@Injectable()
export class SupportAutoCloseCronService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SupportAutoCloseCronService.name);
  private firstTimer?: ReturnType<typeof setTimeout>;
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly autoClose: SupportAutoCloseService,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit(): void {
    if (!shouldRegisterWorkers()) return;
    if (!this.autoClose.isEnabled()) {
      this.logger.log(
        'Support auto-close cron idle (SUPPORT_AUTO_CLOSE_ENABLED!=true)',
      );
      return;
    }
    const intervalMs =
      this.configService.get<number>('supportAutoClose.intervalMs') ||
      DEFAULT_INTERVAL_MS;
    this.firstTimer = setTimeout(() => void this.run(), FIRST_DELAY_MS);
    this.timer = setInterval(() => void this.run(), intervalMs);
    this.logger.log(
      `Support auto-close cron started (every ${Math.round(intervalMs / 1000)}s, idleDays=${this.autoClose.idleDays()})`,
    );
  }

  onModuleDestroy(): void {
    if (this.firstTimer) clearTimeout(this.firstTimer);
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<void> {
    if (this.running) return;
    if (!this.autoClose.isEnabled()) return;
    this.running = true;
    try {
      await this.autoClose.sweep();
    } catch (error) {
      this.logger.warn(
        `Support auto-close tick failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.running = false;
    }
  }
}
