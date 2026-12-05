import { RefreshSession } from "../features/auth/entities/refresh-session.entity.js";
import { EmailVerificationToken } from "../features/auth/entities/email-verification-token.entity.js";
import { RefreshToken } from "../features/auth/entities/refresh-token.entity.js";
import { PasswordResetToken } from "../features/auth/entities/password-reset-token.entity.js";
import { User } from "../features/users/entities/user.entity.js";
import { AddUserAuditColumns1796000000002 } from "./migrations/add-user-audit-columns.js";
import { AddEmailVerification1796000000003 } from "./migrations/add-email-verification.js";
import { AddPasswordRecovery1796000000004 } from "./migrations/add-password-recovery.js";
import { CreateRefreshSessions1796000000001 } from "./migrations/create-refresh-sessions.js";
import { CreateUsers1796000000000 } from "./migrations/create-users.js";
import { CreateEmailJobs1796000000005 } from "./migrations/create-email-jobs.js";
import { CreateApiRateLimits1796000000006 } from "./migrations/create-api-rate-limits.js";
import { AddGoogleIdentity1796000000007 } from "./migrations/add-google-identity.js";

export function databaseOptions() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  return {
    type: "postgres" as const,
    url,
    entities: [User, RefreshSession, RefreshToken, EmailVerificationToken, PasswordResetToken],
    migrations: [
      CreateUsers1796000000000,
      CreateRefreshSessions1796000000001,
      AddUserAuditColumns1796000000002,
      AddEmailVerification1796000000003,
      AddPasswordRecovery1796000000004,
      CreateEmailJobs1796000000005,
      CreateApiRateLimits1796000000006,
      AddGoogleIdentity1796000000007,
    ],
    synchronize: false,
  };
}
