import { Injectable } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { DataSource, MoreThanOrEqual } from "typeorm";
import { User } from "../users/entities/user.entity.js";
import { EmailVerificationToken } from "./entities/email-verification-token.entity.js";

const tokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const tokenLifetime = 24 * 60 * 60 * 1000;
const resendCooldown = 60 * 1000;
const dailyLimit = 5;

@Injectable()
export class EmailVerificationRepository {
  constructor(private readonly db: DataSource) {}

  async issue(userId: string, resend = false): Promise<string | null> {
    return this.db.transaction("READ COMMITTED", async (tx) => {
      const user = await tx.findOne(User, {
        where: { id: userId },
        lock: { mode: "pessimistic_write" },
      });
      if (!user || user.emailVerifiedAt) return null;

      const now = new Date();
      if (resend) {
        const recent = await tx.findOne(EmailVerificationToken, {
          where: { userId },
          order: { issuedAt: "DESC" },
        });
        if (
          recent &&
          now.getTime() - recent.issuedAt.getTime() < resendCooldown
        )
          return null;
        const count = await tx.count(EmailVerificationToken, {
          where: {
            userId,
            issuedAt: MoreThanOrEqual(new Date(now.getTime() - tokenLifetime)),
          },
        });
        if (count >= dailyLimit) return null;
      }

      const token = randomBytes(32).toString("base64url");
      await tx.insert(EmailVerificationToken, {
        tokenHash: tokenHash(token),
        userId,
        issuedAt: now,
        expiresAt: new Date(now.getTime() + tokenLifetime),
      });
      return token;
    });
  }

  async userIdByEmail(email: string) {
    const user = await this.db
      .getRepository(User)
      .findOne({ where: { email }, select: { id: true } });
    return user?.id;
  }

  async discard(token: string) {
    await this.db
      .getRepository(EmailVerificationToken)
      .delete({ tokenHash: tokenHash(token) });
  }

  async verify(token: string): Promise<boolean> {
    return this.db.transaction("READ COMMITTED", async (tx) => {
      const hash = tokenHash(token);
      const record = await tx.findOneBy(EmailVerificationToken, {
        tokenHash: hash,
      });
      if (!record) return false;

      // Serialize verification with resend and competing attempts on the same user.
      const user = await tx.findOne(User, {
        where: { id: record.userId },
        lock: { mode: "pessimistic_write" },
      });
      const current = await tx.findOneBy(EmailVerificationToken, {
        tokenHash: hash,
      });
      if (
        !user ||
        user.emailVerifiedAt ||
        !current ||
        current.expiresAt <= new Date()
      )
        return false;

      await tx.update(User, user.id, { emailVerifiedAt: new Date() });
      await tx.delete(EmailVerificationToken, { userId: user.id });
      return true;
    });
  }
}
