import { Injectable, Logger } from '@nestjs/common';
import { AgentStatus, UserRole, UserStatus } from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';

const KEEP_STATUSES: AgentStatus[] = [AgentStatus.ACTIVE];

/**
 * Soft-delete spam / abandoned agent registrations without touching retail users
 * or ACTIVE (KYC-approved) agents.
 */
@Injectable()
export class AgentStaleRegistrationService {
  private readonly logger = new Logger(AgentStaleRegistrationService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Soft-delete every non-ACTIVE agent (+ owner user), anonymizing unique email/phone.
   * Skips agents that still have orders or ledger rows (safety).
   */
  async softDeleteNonActiveAgents(opts?: { dryRun?: boolean }): Promise<{
    scanned: number;
    deleted: number;
    skipped: string[];
  }> {
    const rows = await this.prisma.agent.findMany({
      where: {
        deletedAt: null,
        status: { notIn: KEEP_STATUSES },
      },
      select: {
        id: true,
        userId: true,
        status: true,
        companyName: true,
        _count: { select: { orders: true, ledgerEntries: true } },
      },
    });

    const skipped: string[] = [];
    const toDelete = rows.filter((row) => {
      if (row._count.orders > 0 || row._count.ledgerEntries > 0) {
        skipped.push(row.id);
        return false;
      }
      return true;
    });

    if (opts?.dryRun) {
      return { scanned: rows.length, deleted: toDelete.length, skipped };
    }

    let deleted = 0;
    for (const row of toDelete) {
      await this.softDeleteAgentUserPair(row.id, row.userId);
      deleted += 1;
    }

    this.logger.log(
      `agent soft-delete non-ACTIVE scanned=${rows.length} deleted=${deleted} skipped=${skipped.length}`,
    );
    return { scanned: rows.length, deleted, skipped };
  }

  /**
   * PENDING_KYC (or REJECTED) older than `olderThanDays` with no commerce rows.
   */
  async sweepStalePending(olderThanDays = 7): Promise<{ deleted: number }> {
    const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
    const rows = await this.prisma.agent.findMany({
      where: {
        deletedAt: null,
        status: { in: [AgentStatus.PENDING_KYC, AgentStatus.REJECTED] },
        createdAt: { lt: cutoff },
      },
      select: {
        id: true,
        userId: true,
        _count: { select: { orders: true, ledgerEntries: true } },
      },
    });

    let deleted = 0;
    for (const row of rows) {
      if (row._count.orders > 0 || row._count.ledgerEntries > 0) continue;
      await this.softDeleteAgentUserPair(row.id, row.userId);
      deleted += 1;
    }

    if (deleted > 0) {
      this.logger.log(`agent stale PENDING/REJECTED sweep deleted=${deleted} olderThanDays=${olderThanDays}`);
    }
    return { deleted };
  }

  private async softDeleteAgentUserPair(agentId: string, userId: string): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.refreshToken.deleteMany({ where: { userId } });
      await tx.emailVerificationToken.deleteMany({ where: { userId } });
      await tx.passwordResetToken.deleteMany({ where: { userId } });

      await tx.agent.update({
        where: { id: agentId },
        data: {
          deletedAt: now,
          apiEnabled: false,
          liveApiEnabled: false,
          apiKeyHash: null,
          apiKeyLookup: null,
          secretKeyEncrypted: null,
          sandboxApiKeyHash: null,
          sandboxApiKeyLookup: null,
          sandboxSecretKeyEncrypted: null,
        },
      });

      // Free unique email/phone/username for future real registrations.
      await tx.user.update({
        where: { id: userId },
        data: {
          deletedAt: now,
          status: UserStatus.BANNED,
          role: UserRole.AGENT,
          email: `deleted+${userId.replace(/-/g, '')}@invalid.agent.local`,
          phone: null,
          username: null,
          emailVerifiedAt: null,
        },
      });
    });
  }
}
