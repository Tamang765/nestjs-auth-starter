import { Transform } from "class-transformer";
import { IsEmail, Matches, MaxLength } from "class-validator";

export class VerifyEmailDto {
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  token!: string;
}

export class ResendVerificationDto {
  @Transform(({ value }) => typeof value === "string" ? value.trim().toLowerCase() : value)
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
