import { Injectable } from "@nestjs/common";
import { RateLimitRepository } from "./rate-limit.repository.js";
import type { RateLimitPolicy } from "./rate-limit.decorator.js";

@Injectable()
export class RateLimitService {
  readonly globalPolicy: RateLimitPolicy;

  constructor(private readonly repository: RateLimitRepository) {
    const raw = process.env.RATE_LIMIT_REQUESTS_PER_MINUTE ?? "120";
    const limit = Number(raw);
    if (!Number.isSafeInteger(limit) || limit < 1)
      throw new Error("RATE_LIMIT_REQUESTS_PER_MINUTE must be a positive integer");
    this.globalPolicy = { name: "global", limit, windowSeconds: 60 };
  }

  allow(policy: RateLimitPolicy, source: string) {
    return this.repository.allow(policy, source);
  }
}
