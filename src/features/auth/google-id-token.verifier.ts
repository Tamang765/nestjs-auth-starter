import { Injectable } from "@nestjs/common";
import { OAuth2Client } from "google-auth-library";
import { ApplicationError } from "../../common/errors/application.error.js";
import { ErrorCode } from "../../common/errors/error-code.enum.js";

@Injectable()
export class GoogleIdTokenVerifier {
  private readonly client = new OAuth2Client();
  private readonly audiences: string[];

  constructor() {
    this.audiences = (process.env.GOOGLE_CLIENT_IDS ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
  }

  async verify(idToken: string): Promise<{ subject: string; email: string }> {
    if (!this.audiences.length)
      throw new ApplicationError(ErrorCode.GoogleSignInUnavailable);

    try {
      const ticket = await this.client.verifyIdToken({
        idToken,
        audience: this.audiences,
      });
      const claims = ticket.getPayload();
      if (
        !claims ||
        !["accounts.google.com", "https://accounts.google.com"].includes(claims.iss) ||
        !this.audiences.includes(claims.aud) ||
        typeof claims.exp !== "number" || claims.exp * 1000 <= Date.now() ||
        typeof claims.sub !== "string" || !claims.sub ||
        typeof claims.email !== "string" || !claims.email ||
        claims.email_verified !== true
      ) throw new Error("Invalid Google identity claims");

      const email = claims.email.trim().toLowerCase();
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw new Error("Invalid Google email");
      return { subject: claims.sub, email };
    } catch {
      // Do not expose Google library errors or token contents to clients/logs.
      throw new ApplicationError(ErrorCode.InvalidGoogleToken);
    }
  }
}
