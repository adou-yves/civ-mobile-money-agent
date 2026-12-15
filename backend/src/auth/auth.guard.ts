import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Session, User } from '../store/ledger-store.js';
import { AuthService } from './auth.service.js';

/** Marks a route as reachable without a session (login, health). */
export const Public = Reflector.createDecorator<boolean>({
  transform: () => true,
});

/** Routes a user with a temporary PIN may still call (change PIN, who am I, sign out). */
export const AllowTemporaryPin = Reflector.createDecorator<boolean>({
  transform: () => true,
});

interface AuthedRequest {
  headers: Record<string, string>;
  ip?: string;
  user?: User;
  session?: Session;
}

/** The signed-in user, set by AuthGuard. */
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<AuthedRequest>().user,
);
export const CurrentSession = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<AuthedRequest>().session,
);
export const RequestInfo = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    return { ip: req.ip, userAgent: req.headers['user-agent'] };
  },
);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride(Public, targets)) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers['authorization'] ?? '';
    const found = header.startsWith('Bearer ')
      ? await this.auth.authenticate(header.slice(7))
      : null;
    if (!found)
      throw new UnauthorizedException('session expired, sign in again');
    if (
      found.user.mustChangePin &&
      !this.reflector.getAllAndOverride(AllowTemporaryPin, targets)
    ) {
      throw new ForbiddenException('change your temporary PIN first');
    }
    req.user = found.user;
    req.session = found.session;
    return true;
  }
}
