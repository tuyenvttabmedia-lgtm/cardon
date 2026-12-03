import { ForbiddenException } from '@nestjs/common';
import { AgentStatus } from '@prisma/client';

/** Block suspended agents from partner portal JWT surfaces. */
export function assertAgentNotSuspended(agent: { status: AgentStatus }): void {
  if (agent.status === AgentStatus.SUSPENDED) {
    throw new ForbiddenException('Agent account is suspended');
  }
}

/**
 * Commerce / money / priced catalog / API management require ACTIVE.
 * KYC + onboarding endpoints must NOT call this.
 */
export function assertAgentActiveForCommerce(agent: { status: AgentStatus }): void {
  assertAgentNotSuspended(agent);
  if (agent.status !== AgentStatus.ACTIVE) {
    throw new ForbiddenException(
      'Agent account is not active — complete KYC approval first',
    );
  }
}
