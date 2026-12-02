import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import type { IncomingMessage } from 'node:http';
import { UsersService } from '../users/users.module.js';
import type { UserProfile } from '../users/user.entity.js';

const PUBLIC = Symbol('public');
export const Public = () => SetMetadata(PUBLIC, true);
export interface AuthenticatedRequest extends IncomingMessage {
  user: UserProfile;
}

@Injectable()
export class JwtGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly jwt: JwtService,
              private readonly users: UsersService) {}

  async canActivate(context: ExecutionContext) {
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, [context.getHandler(), context.getClass()])) return true;
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw new UnauthorizedException();

    let claims;
    try {
      claims = await this.jwt.verifyAsync(token, { algorithms: ['HS256'] });
    } catch {
      throw new UnauthorizedException();
    }
    if (!isUUID(claims.sub, '4') || typeof claims.exp !== 'number') throw new UnauthorizedException();
    const user = await this.users.profile(claims.sub);
    if (!user) throw new UnauthorizedException();
    req.user = user;
    return true;
  }
}
