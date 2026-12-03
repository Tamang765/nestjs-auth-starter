import { IsString, Length, Matches } from "class-validator";
import { ResendVerificationDto } from "./email-verification.dto.js";

export class ForgotPasswordDto extends ResendVerificationDto {}

class NewPasswordDto {
  @IsString()
  @Length(12, 128)
  newPassword!: string;
}

export class ResetPasswordDto extends NewPasswordDto {
  @Length(46, 46)
  @Matches(/^pr_[A-Za-z0-9_-]{43}$/, { message: "token must be a valid password reset token" })
  token!: string;
}

export class ChangePasswordDto extends NewPasswordDto {
  @IsString()
  @Length(1, 128)
  currentPassword!: string;
}
