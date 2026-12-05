import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { RateLimit } from "../rate-limit/rate-limit.decorator.js";
import { AuthService } from "./auth.service.js";
import { Public } from "./decorators/public.decorator.js";
import { CredentialsDto, RegisterDto } from "./dtos/credentials.dto.js";
import {
  ResendVerificationDto,
  VerifyEmailDto,
} from "./dtos/email-verification.dto.js";
import { GoogleIdTokenDto } from "./dtos/google-id-token.dto.js";
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  ResetPasswordDto,
} from "./dtos/password-recovery.dto.js";
import { RefreshTokenDto } from "./dtos/refresh-token.dto.js";
import type { AuthenticatedRequest } from "./interface/authenticated-request.interface.js";

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post("register")
  @RateLimit({ name: "auth.register", limit: 20, windowSeconds: 900 })
  register(@Body() input: RegisterDto) {
    return this.auth.register(input);
  }

  @Public()
  @Post("verify-email")
  @RateLimit({ name: "auth.verify-email", limit: 30, windowSeconds: 900 })
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  verifyEmail(@Body() { token }: VerifyEmailDto) {
    return this.auth.verifyEmail(token);
  }

  @Public()
  @Post("resend-verification")
  @RateLimit({
    name: "auth.resend-verification",
    limit: 20,
    windowSeconds: 900,
  })
  @HttpCode(200)
  resendVerification(@Body() { email }: ResendVerificationDto) {
    return this.auth.resendVerification(email);
  }

  @Public()
  @Post("login")
  @RateLimit({ name: "auth.login", limit: 30, windowSeconds: 900 })
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  login(@Body() input: CredentialsDto) {
    return this.auth.login(input);
  }

  @Public()
  @Post("google")
  @RateLimit({ name: "auth.google", limit: 30, windowSeconds: 900 })
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  google(@Body() { idToken }: GoogleIdTokenDto) {
    return this.auth.google(idToken);
  }

  @Public()
  @Post("refresh")
  @RateLimit({ name: "auth.refresh", limit: 60, windowSeconds: 900 })
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  refresh(@Body() { refreshToken }: RefreshTokenDto) {
    return this.auth.refresh(refreshToken);
  }

  @Public()
  @Post("logout")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  logout(@Body() { refreshToken }: RefreshTokenDto) {
    return this.auth.logout(refreshToken);
  }

  @Public()
  @Post("forgot-password")
  @HttpCode(202)
  @Header("Cache-Control", "no-store")
  forgotPassword(
    @Body() { email }: ForgotPasswordDto,
    @Req() req: IncomingMessage,
  ) {
    return this.auth.forgotPassword(
      email,
      req.socket.remoteAddress ?? "unknown",
    );
  }

  @Public()
  @Post("reset-password")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  resetPassword(
    @Body() { token, newPassword }: ResetPasswordDto,
    @Req() req: IncomingMessage,
  ) {
    return this.auth.resetPassword(
      token,
      newPassword,
      req.socket.remoteAddress ?? "unknown",
    );
  }

  @Post("change-password")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  changePassword(
    @Body() { currentPassword, newPassword }: ChangePasswordDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.auth.changePassword(
      req.user.id,
      req.credentialVersion,
      currentPassword,
      newPassword,
    );
  }

  @Post("logout-all")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  logoutAll(@Req() req: AuthenticatedRequest) {
    return this.auth.logoutAll(req.user.id, req.credentialVersion);
  }

  @Get("me")
  me(@Req() request: AuthenticatedRequest) {
    return request.user;
  }
}
