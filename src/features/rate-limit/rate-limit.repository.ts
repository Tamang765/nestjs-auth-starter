import { Injectable } from "@nestjs/common";
import { createHash } from "node:crypto";
import { DataSource } from "typeorm";
import type { RateLimitPolicy } from "./rate-limit.decorator.js";

@Injectable()
export class RateLimitRepository {
  constructor(private readonly db: DataSource) {}

  async allow(policy: RateLimitPolicy, source: string) {
    const windowMs = policy.windowSeconds * 1000;
    const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
    const sourceHash = createHash("sha256").update(source).digest("hex");
    const rows: unknown[] = await this.db.query(
      `INSERT INTO api_rate_limits (policy, source_hash, window_start, attempts)
       VALUES ($1, $2, $3, 1)
       ON CONFLICT (policy, source_hash, window_start) DO UPDATE
         SET attempts = api_rate_limits.attempts + 1
         WHERE api_rate_limits.attempts < $4
       RETURNING attempts`,
      [policy.name, sourceHash, windowStart, policy.limit],
    );
    return {
      allowed: rows.length > 0,
      retryAfter: Math.max(1, Math.ceil((windowStart.getTime() + windowMs - Date.now()) / 1000)),
    };
  }
}
