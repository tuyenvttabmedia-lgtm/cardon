import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  SUPPORT_AUTO_CLOSE_BATCH_DEFAULT,
  SUPPORT_AUTO_CLOSE_IDLE_DAYS_DEFAULT,
} from '../entities/support.constants';
import { SupportRepository } from '../repositories/support.repository';

@Injectable()
export class SupportAutoCloseService {
  private readonly logger = new Logger(SupportAutoCloseService.name);

  constructor(
    private readonly repository: SupportRepository,
    private readonly configService: ConfigService,
  ) {}

  isEnabled(): boolean {
    return this.configService.get<boolean>('supportAutoClose.enabled') === true;
  }

  idleDays(): number {
    const n = this.configService.get<number>('supportAutoClose.idleDays');
    return Number.isFinite(n) && (n as number) > 0
      ? Math.floor(n as number)
      : SUPPORT_AUTO_CLOSE_IDLE_DAYS_DEFAULT;
  }

  batchSize(): number {
    const n = this.configService.get<number>('supportAutoClose.batchSize');
    return Number.isFinite(n) && (n as number) > 0
      ? Math.min(Math.floor(n as number), 200)
      : SUPPORT_AUTO_CLOSE_BATCH_DEFAULT;
  }

  /**
   * Close OPEN/PROCESSING tickets with no messages from either side within idleDays.
   * Safe no-op when feature flag is OFF.
   */
  async sweep(opts?: { dryRun?: boolean }): Promise<{
    enabled: boolean;
    idleDays: number;
    scanned: number;
    closed: number;
    dryRun: boolean;
  }> {
    const idleDays = this.idleDays();
    const dryRun = opts?.dryRun === true;
    if (!this.isEnabled() && !dryRun) {
      return { enabled: false, idleDays, scanned: 0, closed: 0, dryRun: false };
    }

    const cutoff = new Date(Date.now() - idleDays * 24 * 60 * 60 * 1000);
    const candidates = await this.repository.findIdleOpenTickets(
      cutoff,
      this.batchSize(),
    );

    if (dryRun || !this.isEnabled()) {
      return {
        enabled: this.isEnabled(),
        idleDays,
        scanned: candidates.length,
        closed: candidates.length,
        dryRun: true,
      };
    }

    let closed = 0;
    const note = `Hệ thống tự đóng ticket do không có trao đổi từ hai phía trong ${idleDays} ngày.`;
    for (const row of candidates) {
      const result = await this.repository.autoCloseIdleTicket(row.id, note);
      if (result.closed) closed += 1;
    }

    if (closed > 0) {
      this.logger.log(
        `support auto-close idleDays=${idleDays} scanned=${candidates.length} closed=${closed}`,
      );
    }

    return {
      enabled: true,
      idleDays,
      scanned: candidates.length,
      closed,
      dryRun: false,
    };
  }
}
