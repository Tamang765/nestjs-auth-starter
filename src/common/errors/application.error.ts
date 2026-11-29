import { HttpException } from "@nestjs/common";
import { ErrorCode } from "./error-code.enum.js";

const errors = {
  [ErrorCode.InvalidCredentials]: {
    status: 401,
    message: "Invalid email or password",
  },
  [ErrorCode.InvalidGoogleToken]: {
    status: 401,
    message: "Invalid Google ID token",
  },
  [ErrorCode.GoogleAccountConflict]: {
    status: 409,
    message: "This email is already associated with another account",
  },
  [ErrorCode.GoogleSignInUnavailable]: {
    status: 503,
    message: "Google sign-in is not configured",
  },
  [ErrorCode.NotReady]: {
    status: 503,
    message: "Service is not ready",
  },
  [ErrorCode.PasswordUnavailable]: {
    status: 403,
    message: "This account does not have a password",
  },
  [ErrorCode.InvalidRefreshToken]: {
    status: 401,
    message: "Invalid refresh token",
  },
  [ErrorCode.EmailAlreadyRegistered]: {
    status: 409,
    message: "Email is already registered",
  },
  [ErrorCode.EmailNotVerified]: {
    status: 403,
    message: "Verify your email address before signing in",
  },
  [ErrorCode.InvalidVerificationToken]: {
    status: 400,
    message: "Invalid or expired verification token",
  },
  [ErrorCode.InvalidResetToken]: {
    status: 400,
    message: "Invalid or expired password reset token",
  },
  [ErrorCode.InvalidCurrentPassword]: {
    status: 403,
    message: "Current password is incorrect",
  },
  [ErrorCode.TooManyRequests]: {
    status: 429,
    message: "Too many requests; try again later",
  },
  [ErrorCode.EmailDeliveryUnavailable]: {
    status: 503,
    message: "Verification email could not be sent; request a new one shortly",
  },
  [ErrorCode.ValidationFailed]: {
    status: 400,
    message: "Request validation failed",
  },
};

export class ApplicationError extends HttpException {
  constructor(
    readonly code: keyof typeof errors,
    readonly details?: string[],
  ) {
    super(errors[code].message, errors[code].status);
  }
}
