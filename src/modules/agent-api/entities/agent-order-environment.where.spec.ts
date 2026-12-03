import { Prisma } from '@prisma/client';
import {
  agentOrderClientTrace,
  agentOrderEnvironmentWhere,
} from './agent-order-environment.where';

describe('agentOrderEnvironmentWhere', () => {
  it('sandbox requires clientTrace.sandbox === true', () => {
    expect(agentOrderEnvironmentWhere('SANDBOX')).toEqual({
      clientTrace: { path: ['sandbox'], equals: true },
    });
  });

  it('live keeps missing sandbox path via DbNull OR (Postgres NULL trap)', () => {
    expect(agentOrderEnvironmentWhere('PRODUCTION')).toEqual({
      OR: [
        { clientTrace: { path: ['sandbox'], equals: Prisma.DbNull } },
        {
          NOT: {
            clientTrace: {
              path: ['sandbox'],
              equals: true,
            },
          },
        },
      ],
    });
  });
});

describe('agentOrderClientTrace', () => {
  it('writes explicit sandbox flag for both environments', () => {
    expect(agentOrderClientTrace(true)).toEqual({ sandbox: true });
    expect(agentOrderClientTrace(false)).toEqual({ sandbox: false });
  });
});
