import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { shouldRegisterHttp } from '../../../config/process-role';
import { AgentStaleRegistrationService } from './agent-stale-registration.service';

/** Daily hygiene for abandoned agent signups (API process only). */
const SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const FIRST_DELAY_MS = 5 * 60 * 1000;
const STALE_DAYS = 7;

@Injectable()
export class AgentStaleRegistrationCronService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AgentStaleRegistrationCronService.name);
  private timer?: ReturnType<typeof setInterval>;
  private firstRun?: ReturnType<typeof setTimeout>;
  private running = false;

  constructor(private readonly hygiene: AgentStaleRegistrationService) {}

  onModuleInit(): void {
    if (!shouldRegisterHttp()) return;
    this.firstRun = setTimeout(() => void this.tick(), FIRST_DELAY_MS);
    this.timer = setInterval(() => void this.tick(), SWEEP_INTERVAL_MS);
    this.logger.log(`Agent stale-registration sweep armed (every ${SWEEP_INTERVAL_MS / 3600000}h, >${STALE_DAYS}d)`);
  }

  onModuleDestroy(): void {
    if (this.firstRun) clearTimeout(this.firstRun);
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.hygiene.sweepStalePending(STALE_DAYS);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Agent stale-registration sweep failed: ${message}`);
    } finally {
      this.running = false;
    }
  }
}
