import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LedgerStore, User } from '../store/ledger-store.js';
import { verifyToken } from './token.js';

/** Marks a route as reachable without a session (login, health). */
export const Public = Reflector.createDecorator<boolean>({
  transform: () => true,
});

/** The signed-in user, set by AuthGuard. */
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<{ user: User }>().user,
);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly store: LedgerStore,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride(Public, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) return true;
    const req = ctx
      .switchToHttp()
      .getRequest<{ headers: Record<string, string>; user?: User }>();
    const header = req.headers['authorization'] ?? '';
    const claims = header.startsWith('Bearer ')
      ? verifyToken(header.slice(7))
      : null;
    const user = claims && (await this.store.getUser(claims.sub));
    if (!user || !user.active) throw new UnauthorizedException();
    req.user = user;
    return true;
  }
}
