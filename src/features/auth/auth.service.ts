import { Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { argon2id, hash, verify } from "argon2";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { ApplicationError } from "../../common/errors/application.error.js";
import { ErrorCode } from "../../common/errors/error-code.enum.js";
import { UsersService } from "../users/users.service.js";
import { AuthConfig } from "./auth.config.js";
import type { CredentialsDto, RegisterDto } from "./dtos/credentials.dto.js";
import { EmailJobsRepository } from "./email-jobs.repository.js";
import { EmailVerificationRepository } from "./email-verification.repository.js";
import { GoogleIdTokenVerifier } from "./google-id-token.verifier.js";
import { PasswordRecoveryRepository } from "./password-recovery.repository.js";
import { RefreshSessionsRepository } from "./refresh-sessions.repository.js";

function newRefreshToken() {
  return "rt_" + randomBytes(32).toString("base64url");
}

function hashRefreshToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    private readonly config: AuthConfig,
    private readonly sessions: RefreshSessionsRepository,
    private readonly verification: EmailVerificationRepository,
    private readonly emailJobs: EmailJobsRepository,
    private readonly recovery: PasswordRecoveryRepository,
    private readonly googleVerifier: GoogleIdTokenVerifier,
  ) {}

  async register({ email, password }: RegisterDto) {
    const user = await this.users.create(
      email,
      await hash(password, { type: argon2id }),
    );
    try {
      await this.emailJobs.enqueue("verification", user.email, user.id);
    } catch {
      throw new ApplicationError(ErrorCode.EmailDeliveryUnavailable);
    }
    return user;
  }

  async verifyEmail(token: string) {
    if (!(await this.verification.verify(token)))
      throw new ApplicationError(ErrorCode.InvalidVerificationToken);
    return { verified: true };
  }

  async resendVerification(email: string) {
    const userId = await this.verification.userIdByEmail(email);
    if (userId) await this.emailJobs.enqueue("resend", email, userId);
    return { accepted: true };
  }

  async login({ email, password }: CredentialsDto) {
    const user = await this.users.credentials(email);
    if (!user?.passwordHash || !(await verify(user.passwordHash, password))) {
      throw new ApplicationError(ErrorCode.InvalidCredentials);
    }
    if (!user.emailVerifiedAt)
      throw new ApplicationError(ErrorCode.EmailNotVerified);
    return this.createSession(user.id, user.credentialVersion);
  }

  async google(idToken: string) {
    const { subject, email } = await this.googleVerifier.verify(idToken);
    const account = await this.users.googleAccount(subject, email);
    if (account.kind === "conflict")
      throw new ApplicationError(ErrorCode.GoogleAccountConflict);
    return this.createSession(account.user.id, account.user.credentialVersion);
  }

  async refresh(token: string) {
    const replacement = newRefreshToken();
    const tokens = await this.sessions.rotate(
      hashRefreshToken(token),
      hashRefreshToken(replacement),
      (session, version) =>
        this.tokenPair(session.userId, version, replacement, session.expiresAt),
    );
    if (!tokens) throw new ApplicationError(ErrorCode.InvalidRefreshToken);
    return tokens;
  }

  async logout(token: string) {
    await this.sessions.revoke(hashRefreshToken(token));
    return { loggedOut: true };
  }

  async forgotPassword(email: string, source: string) {
    await this.checkRecoveryRate("forgot", source);
    await this.emailJobs.enqueue("password_reset", email);
    return { accepted: true };
  }

  async resetPassword(token: string, newPassword: string, source: string) {
    await this.checkRecoveryRate("reset", source);
    if (
      !(await this.recovery.reset(token, () =>
        hash(newPassword, { type: argon2id }),
      ))
    ) {
      throw new ApplicationError(ErrorCode.InvalidResetToken);
    }
    return { passwordReset: true };
  }

  async changePassword(
    userId: string,
    version: number,
    currentPassword: string,
    newPassword: string,
  ) {
    const user = await this.users.credentialsById(userId);
    if (!user || user.credentialVersion !== version)
      throw new UnauthorizedException();
    if (!user.passwordHash)
      throw new ApplicationError(ErrorCode.PasswordUnavailable);
    if (!(await verify(user.passwordHash, currentPassword))) {
      throw new ApplicationError(ErrorCode.InvalidCurrentPassword);
    }
    const passwordHash = await hash(newPassword, { type: argon2id });
    if (!(await this.recovery.change(userId, version, passwordHash)))
      throw new UnauthorizedException();
    return { passwordChanged: true };
  }

  async logoutAll(userId: string, version: number) {
    if (!(await this.recovery.logoutAll(userId, version)))
      throw new UnauthorizedException();
    return { loggedOut: true };
  }

  private async checkRecoveryRate(action: "forgot" | "reset", source: string) {
    if (!(await this.recovery.allowAttempt(action, source))) {
      throw new ApplicationError(ErrorCode.TooManyRequests);
    }
  }

  private async createSession(userId: string, credentialVersion: number) {
    const refreshToken = newRefreshToken();
    const expiresAt = new Date(
      Date.now() + this.config.refreshSessionLifetime * 1000,
    );
    const created = await this.sessions.create(
      userId,
      credentialVersion,
      expiresAt,
      hashRefreshToken(refreshToken),
    );
    if (!created) throw new ApplicationError(ErrorCode.InvalidCredentials);
    return this.tokenPair(userId, credentialVersion, refreshToken, expiresAt);
  }

  private async tokenPair(
    userId: string,
    credentialVersion: number,
    refreshToken: string,
    expiresAt: Date,
  ) {
    const expiresIn = this.config.accessTokenLifetime;
    const accessToken = await this.jwt.signAsync(
      { sub: userId, cv: credentialVersion },
      {
        expiresIn,
        jwtid: randomUUID(),
      },
    );
    return {
      accessToken,
      tokenType: "Bearer",
      expiresIn,
      refreshToken,
      refreshExpiresAt: expiresAt.toISOString(),
    };
  }
}
