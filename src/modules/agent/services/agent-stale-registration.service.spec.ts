import { AgentStatus } from '@prisma/client';
import { AgentStaleRegistrationService } from './agent-stale-registration.service';

describe('AgentStaleRegistrationService', () => {
  it('dryRun counts non-ACTIVE agents without orders/ledger', async () => {
    const prisma = {
      agent: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'a1',
            userId: 'u1',
            status: AgentStatus.PENDING_KYC,
            companyName: 'Spam',
            _count: { orders: 0, ledgerEntries: 0 },
          },
          {
            id: 'a2',
            userId: 'u2',
            status: AgentStatus.REJECTED,
            companyName: 'Has order',
            _count: { orders: 1, ledgerEntries: 0 },
          },
        ]),
      },
      $transaction: jest.fn(),
    };
    const service = new AgentStaleRegistrationService(prisma as never);
    const result = await service.softDeleteNonActiveAgents({ dryRun: true });
    expect(result.scanned).toBe(2);
    expect(result.deleted).toBe(1);
    expect(result.skipped).toEqual(['a2']);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
