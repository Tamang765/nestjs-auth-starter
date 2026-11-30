import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { EntityManager } from "typeorm";
import { DataSource, IsNull } from "typeorm";
import { User } from "../users/entities/user.entity.js";
import { RefreshSession } from "./entities/refresh-session.entity.js";
import { RefreshToken } from "./entities/refresh-token.entity.js";

@Injectable()
export class RefreshSessionsRepository {
  constructor(private readonly db: DataSource) {}

  create(
    userId: string,
    credentialVersion: number,
    expiresAt: Date,
    tokenHash: string,
  ) {
    const id = randomUUID();
    return this.db.transaction("READ COMMITTED", async (tx) => {
      const user = await this.lockUser(tx, userId);
      if (
        !user?.emailVerifiedAt ||
        user.credentialVersion !== credentialVersion
      )
        return false;
      await tx.insert(RefreshSession, { id, userId, expiresAt });
      await tx.insert(RefreshToken, { sessionId: id, tokenHash });
      return true;
    });
  }

  rotate<T>(
    tokenHash: string,
    replacementHash: string,
    issue: (session: RefreshSession, credentialVersion: number) => Promise<T>,
  ) {
    return this.db.transaction("READ COMMITTED", async (tx) => {
      const sessionId = await this.getSessionId(tx, tokenHash);
      if (!sessionId) return null;
      const owner = await tx.findOneBy(RefreshSession, { id: sessionId });
      if (!owner) return null;
      // Match credential updates: lock the user before locking any session.
      const user = await this.lockUser(tx, owner.userId);
      if (!user?.emailVerifiedAt) return null;
      const session = await this.lockSession(tx, sessionId);
      const now = new Date();
      if (!session || session.revokedAt || session.expiresAt <= now)
        return null;

      // Read consumption state after acquiring the session lock, not before waiting on it.
      const token = await tx.findOneByOrFail(RefreshToken, { tokenHash });
      if (token.consumedAt) {
        await tx.update(RefreshSession, session.id, { revokedAt: now });
        return null; // Commit the revocation before the service returns a 401.
      }

      await tx.update(RefreshToken, tokenHash, { consumedAt: now });
      await tx.insert(RefreshToken, {
        sessionId: session.id,
        tokenHash: replacementHash,
      });
      return issue(session, user.credentialVersion);
    });
  }

  async revoke(tokenHash: string) {
    await this.db.transaction("READ COMMITTED", async (tx) => {
      const sessionId = await this.getSessionId(tx, tokenHash);
      if (!sessionId) return;
      const session = await this.lockSession(tx, sessionId);
      const now = new Date();
      if (session && !session.revokedAt && session.expiresAt > now) {
        await tx.update(RefreshSession, session.id, { revokedAt: now });
      }
    });
  }

  async revokeAll(tx: EntityManager, userId: string, revokedAt: Date) {
    await tx.update(
      RefreshSession,
      { userId, revokedAt: IsNull() },
      { revokedAt },
    );
  }

  private async getSessionId(tx: EntityManager, tokenHash: string) {
    const token = await tx.findOne(RefreshToken, {
      select: { sessionId: true },
      where: { tokenHash },
    });
    return token?.sessionId;
  }

  private lockSession(tx: EntityManager, id: string) {
    return tx.findOne(RefreshSession, {
      where: { id },
      lock: { mode: "pessimistic_write" },
    });
  }

  private lockUser(tx: EntityManager, id: string) {
    return tx.findOne(User, {
      where: { id },
      lock: { mode: "pessimistic_write" },
    });
  }
}
