import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { IncomingMessage, ServerResponse } from "node:http";
import { ApplicationError } from "../../common/errors/application.error.js";
import { ErrorCode } from "../../common/errors/error-code.enum.js";
import { PROBE } from "../health/probe.decorator.js";
import { RATE_LIMIT, type RateLimitPolicy } from "./rate-limit.decorator.js";
import { RateLimitService } from "./rate-limit.service.js";

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly rateLimit: RateLimitService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext) {
    if (this.reflector.getAllAndOverride<boolean>(PROBE, [
      context.getHandler(),
      context.getClass(),
    ])) return true;
    const http = context.switchToHttp();
    const request = http.getRequest<IncomingMessage>();
    const response = http.getResponse<ServerResponse>();
    // Never use untrusted forwarding headers as the source of a security limit.
    const source = request.socket.remoteAddress ?? "unknown";
    await this.check(this.rateLimit.globalPolicy, source, response);
    const policy = this.reflector.getAllAndOverride<RateLimitPolicy>(RATE_LIMIT, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (policy) await this.check(policy, source, response);
    return true;
  }

  private async check(policy: RateLimitPolicy, source: string, response: ServerResponse) {
    const result = await this.rateLimit.allow(policy, source);
    if (!result.allowed) {
      response.setHeader("Retry-After", result.retryAfter);
      throw new ApplicationError(ErrorCode.TooManyRequests);
    }
  }
}
