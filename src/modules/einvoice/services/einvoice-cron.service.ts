import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { shouldRegisterWorkers } from '../../../config/process-role';
import { EInvoiceIssuerService } from './einvoice-issuer.service';

const DEFAULT_INTERVAL_MS = 2 * 60 * 1000;
const FIRST_DELAY_MS = 60 * 1000;

/**
 * Hard kill switch: EINVOICE_CRON_ENABLED=false stops the timer regardless of admin settings.
 * The admin switch (settings.einvoice.enabled, default OFF) is checked on every tick.
 */
@Injectable()
export class EInvoiceCronService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EInvoiceCronService.name);
  private firstTimer?: ReturnType<typeof setTimeout>;
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(private readonly issuer: EInvoiceIssuerService) {}

  onModuleInit(): void {
    if (!shouldRegisterWorkers()) return;
    if (process.env.EINVOICE_CRON_ENABLED === 'false') {
      this.logger.log('E-invoice cron disabled (EINVOICE_CRON_ENABLED=false)');
      return;
    }
    const intervalMs = Number(process.env.EINVOICE_CRON_INTERVAL_MS) || DEFAULT_INTERVAL_MS;
    this.firstTimer = setTimeout(() => void this.run(), FIRST_DELAY_MS);
    this.timer = setInterval(() => void this.run(), intervalMs);
    this.logger.log(`E-invoice cron started (every ${Math.round(intervalMs / 1000)}s, admin switch decides)`);
  }

  onModuleDestroy(): void {
    if (this.firstTimer) clearTimeout(this.firstTimer);
    if (this.timer) clearInterval(this.timer);
  }

  async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const result = await this.issuer.runTick();
      if (result.created || result.issued || result.drafted || result.retried || result.review) {
        this.logger.log(
          `einvoice state=${result.state} created=${result.created} issued=${result.issued} drafted=${result.drafted} retried=${result.retried} review=${result.review}`,
        );
      }
      await this.issuer.maybeAlertGaps();
      await this.issuer.maybeMonitor().catch((error: unknown) => {
        this.logger.warn(`E-invoice monitor failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    } catch (error) {
      this.logger.warn(`E-invoice tick failed: ${error instanceof Error ? error.message : String(error)}`);
      await this.issuer.alertTickFailure(error).catch(() => undefined);
    } finally {
      this.running = false;
    }
  }
}
