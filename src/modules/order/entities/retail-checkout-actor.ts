import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AuthenticatedUser } from '../../auth/interfaces/authenticated-user.interface';

/**
 * Retail B2C checkout (`POST /orders`) accepts guest or CUSTOMER only.
 * AGENT / staff JWTs must use their own portals — FE already redirects, API must enforce.
 */
export function assertRetailCheckoutActor(user?: AuthenticatedUser): void {
  if (!user) {
    return;
  }
  if (user.role !== UserRole.CUSTOMER) {
    throw new ForbiddenException(
      'Only customer accounts can checkout on the retail storefront',
    );
  }
}
