import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { assertRetailCheckoutActor } from './retail-checkout-actor';

describe('assertRetailCheckoutActor', () => {
  it('allows guest (no user)', () => {
    expect(() => assertRetailCheckoutActor(undefined)).not.toThrow();
  });

  it('allows CUSTOMER', () => {
    expect(() =>
      assertRetailCheckoutActor({
        id: 'u1',
        email: 'c@test.com',
        role: UserRole.CUSTOMER,
      }),
    ).not.toThrow();
  });

  it('rejects AGENT', () => {
    expect(() =>
      assertRetailCheckoutActor({
        id: 'a1',
        email: 'agent@test.com',
        role: UserRole.AGENT,
      }),
    ).toThrow(ForbiddenException);
  });

  it('rejects staff roles', () => {
    for (const role of [UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.SUPPORT]) {
      expect(() =>
        assertRetailCheckoutActor({
          id: 's1',
          email: 'staff@test.com',
          role,
        }),
      ).toThrow(ForbiddenException);
    }
  });
});
