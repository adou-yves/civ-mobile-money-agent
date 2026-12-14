import { ForbiddenException } from '@nestjs/common';
import { Kiosk, Role, User } from '../store/ledger-store.js';

/**
 * Who sees which point of sale:
 * - ADMIN: every point of the company.
 * - SUPERVISOR: every point in their regions.
 * - AGENT: only the points they are assigned to.
 */
export function canAccessKiosk(user: User, kiosk: Kiosk): boolean {
  if (kiosk.companyId !== user.companyId) return false;
  switch (user.role) {
    case 'ADMIN':
      return true;
    case 'SUPERVISOR':
      return user.regions.includes(kiosk.region);
    case 'AGENT':
      return user.kioskIds.includes(kiosk.id);
  }
}

export function assertKioskAccess(user: User, kiosk: Kiosk): void {
  if (!canAccessKiosk(user, kiosk))
    throw new ForbiddenException('no access to this point of sale');
}

export function assertRole(user: User, ...roles: Role[]): void {
  if (!roles.includes(user.role))
    throw new ForbiddenException(`requires role ${roles.join(' or ')}`);
}
