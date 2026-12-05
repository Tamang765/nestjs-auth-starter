import { SetMetadata } from "@nestjs/common";

export const RATE_LIMIT = "rate-limit";

export interface RateLimitPolicy {
  name: string;
  limit: number;
  windowSeconds: number;
}

export const RateLimit = (policy: RateLimitPolicy) => SetMetadata(RATE_LIMIT, policy);
