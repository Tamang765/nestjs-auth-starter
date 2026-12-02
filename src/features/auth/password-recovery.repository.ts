import { Injectable } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import type { EntityManager } from "typeorm";
import { DataSource, IsNull, MoreThanOrEqual } from "typeorm";
import { User } from "../users/entities/user.entity.js";
import { PasswordResetToken } from "./entities/password-reset-token.entity.js";
import { RefreshSessionsRepository } from "./refresh-sessions.repository.js";

export const resetLifetimeSeconds = 20 * 60;
const cooldownMs = 60_000;
const dailyLimit = 5;
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

@Injectable()
export class PasswordRecoveryRepository {
  constructor(
    private readonly db: DataSource,
    private readonly sessions: RefreshSessionsRepository,
  ) {}

  async allowAttempt(action: "forgot" | "reset", source: string) {
    const windowMs = 15 * 60_000;
    const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
    const rows: unknown[] = await this.db.query(
      `
      INSERT INTO password_recovery_rate_limits (action, source_hash, window_start, attempts)
        VALUES ($1, $2, $3, 1)
      ON CONFLICT (action, source_hash, window_start) DO UPDATE
        SET attempts = password_recovery_rate_limits.attempts + 1
        WHERE password_recovery_rate_limits.attempts < $4
      RETURNING attempts`,
      [action, hash(source), windowStart, action === "forgot" ? 20 : 30],
    );
    return rows.length > 0;
  }

  issue(email: string, retry = false) {
    return this.db.transaction("READ COMMITTED", async (tx) => {
      const user = await tx.findOne(User, {
        where: { email },
        select: { id: true, emailVerifiedAt: true, passwordHash: true },
        lock: { mode: "pessimistic_write" },
      });
      if (!user?.emailVerifiedAt || !user.passwordHash) return null;

      const now = new Date();
      const recent = await tx.findOne(PasswordResetToken, {
        where: { userId: user.id },
        order: { issuedAt: "DESC" },
      });
      if (
        !retry &&
        recent &&
        now.getTime() - recent.issuedAt.getTime() < cooldownMs
      )
        return null;
      const issuedToday = await tx.countBy(PasswordResetToken, {
        userId: user.id,
        issuedAt: MoreThanOrEqual(new Date(now.getTime() - 24 * 60 * 60_000)),
      });
      if (issuedToday >= dailyLimit) return null;

      const token = "pr_" + randomBytes(32).toString("base64url");
      await tx.insert(PasswordResetToken, {
        tokenHash: hash(token),
        userId: user.id,
        issuedAt: now,
        expiresAt: new Date(now.getTime() + resetLifetimeSeconds * 1000),
      });
      return token;
    });
  }

  async discard(token: string) {
    await this.db.manager.update(
      PasswordResetToken,
      { tokenHash: hash(token), invalidatedAt: IsNull() },
      { invalidatedAt: new Date() },
    );
  }

  async reset(token: string, makePasswordHash: () => Promise<string>) {
    const tokenHash = hash(token);
    const record = await this.db.manager.findOneBy(PasswordResetToken, {
      tokenHash,
    });
    if (!record || record.invalidatedAt || record.expiresAt <= new Date())
      return false;
    const passwordHash = await makePasswordHash();

    return this.db.transaction("READ COMMITTED", async (tx) => {
      const user = await this.lockUser(tx, record.userId);
      if (!user?.emailVerifiedAt) return false;
      const current = await tx.findOneBy(PasswordResetToken, { tokenHash });
      if (!current || current.invalidatedAt || current.expiresAt <= new Date())
        return false;
      await this.replaceCredentials(tx, user, passwordHash);
      return true;
    });
  }

  change(userId: string, credentialVersion: number, passwordHash: string) {
    return this.db.transaction("READ COMMITTED", async (tx) => {
      const user = await this.lockUser(tx, userId);
      if (!user || user.credentialVersion !== credentialVersion) return false;
      await this.replaceCredentials(tx, user, passwordHash);
      return true;
    });
  }

  logoutAll(userId: string, credentialVersion: number) {
    return this.db.transaction("READ COMMITTED", async (tx) => {
      const user = await this.lockUser(tx, userId);
      if (!user || user.credentialVersion !== credentialVersion) return false;
      await tx.update(User, user.id, {
        credentialVersion: user.credentialVersion + 1,
      });
      await this.sessions.revokeAll(tx, user.id, new Date());
      return true;
    });
  }

  private lockUser(tx: EntityManager, id: string) {
    return tx.findOne(User, {
      where: { id },
      lock: { mode: "pessimistic_write" },
    });
  }

  private async replaceCredentials(
    tx: EntityManager,
    user: User,
    passwordHash: string,
  ) {
    const now = new Date();
    await tx.update(User, user.id, {
      passwordHash,
      credentialVersion: user.credentialVersion + 1,
    });
    await tx.update(
      PasswordResetToken,
      { userId: user.id, invalidatedAt: IsNull() },
      { invalidatedAt: now },
    );
    await this.sessions.revokeAll(tx, user.id, now);
  }
}
