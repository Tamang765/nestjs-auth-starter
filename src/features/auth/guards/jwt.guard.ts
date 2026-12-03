import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { isUUID } from "class-validator";
import { PUBLIC } from "../decorators/public.decorator.js";
import type { AuthenticatedRequest } from "../interface/authenticated-request.interface.js";
import { UsersService } from "../../users/users.service.js";

@Injectable()
export class JwtGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly users: UsersService,
  ) {}

  async canActivate(context: ExecutionContext) {
    if (
      this.reflector.getAllAndOverride<boolean>(PUBLIC, [
        context.getHandler(),
        context.getClass(),
      ])
    )
      return true;
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = /^Bearer ([^\s]+)$/i.exec(
      req.headers.authorization ?? "",
    )?.[1];
    if (!token) throw new UnauthorizedException();

    let claims;
    try {
      claims = await this.jwt.verifyAsync(token, { algorithms: ["HS256"] });
    } catch {
      throw new UnauthorizedException();
    }
    if (
      !isUUID(claims.sub, "4") ||
      typeof claims.exp !== "number" ||
      typeof claims.cv !== "number" ||
      !Number.isSafeInteger(claims.cv) ||
      claims.cv < 0
    )
      throw new UnauthorizedException();
    const user = await this.users.profile(claims.sub, claims.cv);
    if (!user) throw new UnauthorizedException();
    req.user = user;
    req.credentialVersion = claims.cv;
    return true;
  }
}
