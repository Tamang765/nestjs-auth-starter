import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { randomUUID } from "node:crypto";
import { QueryFailedError, Repository } from "typeorm";
import { User } from "./entities/user.entity.js";
import type {
  UserCredentials,
  UserProfile,
} from "./types/user-profile.type.js";

@Injectable()
export class UsersRepository {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async create(
    email: string,
    passwordHash: string,
  ): Promise<UserProfile | null> {
    const id = randomUUID();
    try {
      await this.users.insert({
        id,
        email,
        passwordHash,
        emailVerifiedAt: null,
      });
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        error.driverError.code === "23505" &&
        error.driverError.constraint === "users_email_key"
      ) {
        return null;
      }
      throw error;
    }
    return { id, email };
  }

  credentials(
    where: { email: string } | { id: string },
  ): Promise<UserCredentials | null> {
    return this.users.findOne({
      where,
      select: {
        id: true,
        passwordHash: true,
        emailVerifiedAt: true,
        credentialVersion: true,
      },
    });
  }

  profile(id: string, credentialVersion?: number): Promise<UserProfile | null> {
    return this.users.findOne({
      where:
        credentialVersion === undefined ? { id } : { id, credentialVersion },
      select: { id: true, email: true },
    });
  }

  async googleAccount(
    subject: string,
    email: string,
  ): Promise<
    | { kind: "found"; user: Pick<User, "id" | "credentialVersion"> }
    | { kind: "conflict" }
  > {
    // The unique constraints arbitrate concurrent first logins across API processes.
    const existing = await this.users.findOne({
      where: { googleSubject: subject },
      select: {
        id: true,
        email: true,
        credentialVersion: true,
        googleSubject: true,
      },
    });
    if (existing) {
      return existing.email === email
        ? { kind: "found", user: existing }
        : { kind: "conflict" };
    }

    const id = randomUUID();
    try {
      await this.users.insert({
        id,
        email,
        googleSubject: subject,
        passwordHash: null,
        emailVerifiedAt: new Date(),
      });
      return { kind: "found", user: { id, credentialVersion: 0 } };
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        error.driverError.code === "23505" &&
        ["users_google_subject_key", "users_email_key"].includes(
          error.driverError.constraint,
        )
      ) {
        const winner = await this.users.findOne({
          where: { googleSubject: subject },
          select: {
            id: true,
            email: true,
            credentialVersion: true,
            googleSubject: true,
          },
        });
        return winner?.email === email
          ? { kind: "found", user: winner }
          : { kind: "conflict" };
      }
      throw error;
    }
  }
}
