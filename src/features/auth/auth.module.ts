import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { JwtGuard } from "./guards/jwt.guard.js";
import { UsersModule } from "../users/users.module.js";
import { AuthConfig } from "./auth.config.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { EmailService } from "./email.service.js";
import { EmailWorker } from "./email.worker.js";
import { EmailJobsRepository } from "./email-jobs.repository.js";
import { EmailVerificationRepository } from "./email-verification.repository.js";
import { PasswordRecoveryRepository } from "./password-recovery.repository.js";
import { RefreshSessionsRepository } from "./refresh-sessions.repository.js";
import { GoogleIdTokenVerifier } from "./google-id-token.verifier.js";

@Module({
  imports: [
    UsersModule,
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET;
        if (!secret || Buffer.byteLength(secret) < 32)
          throw new Error("JWT_SECRET must contain at least 32 bytes");
        return {
          secret,
          signOptions: {
            algorithm: "HS256" as const,
          },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthConfig,
    AuthService,
    GoogleIdTokenVerifier,
    EmailService,
    EmailWorker,
    EmailJobsRepository,
    EmailVerificationRepository,
    PasswordRecoveryRepository,
    RefreshSessionsRepository,
    { provide: APP_GUARD, useClass: JwtGuard },
  ],
})
export class AuthModule {}
