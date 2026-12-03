import { ForbiddenException } from '@nestjs/common';
import { AgentStatus } from '@prisma/client';
import {
  assertAgentActiveForCommerce,
  assertAgentNotSuspended,
} from './agent-portal-access';

describe('agent-portal-access', () => {
  it('allows ACTIVE for commerce', () => {
    expect(() =>
      assertAgentActiveForCommerce({ status: AgentStatus.ACTIVE }),
    ).not.toThrow();
  });

  it('blocks SUSPENDED everywhere', () => {
    expect(() =>
      assertAgentNotSuspended({ status: AgentStatus.SUSPENDED }),
    ).toThrow(ForbiddenException);
    expect(() =>
      assertAgentActiveForCommerce({ status: AgentStatus.SUSPENDED }),
    ).toThrow(ForbiddenException);
  });

  it('blocks PENDING_KYC and REJECTED from commerce', () => {
    for (const status of [AgentStatus.PENDING_KYC, AgentStatus.REJECTED]) {
      expect(() => assertAgentActiveForCommerce({ status })).toThrow(
        ForbiddenException,
      );
      expect(() => assertAgentNotSuspended({ status })).not.toThrow();
    }
  });
});
