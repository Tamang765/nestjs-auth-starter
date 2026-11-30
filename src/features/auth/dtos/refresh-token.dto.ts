import { IsString, Length, Matches } from "class-validator";

export class RefreshTokenDto {
  @IsString()
  @Length(46, 46)
  @Matches(/^rt_[A-Za-z0-9_-]{43}$/, {
    message: "refreshToken must be a valid refresh token",
  })
  refreshToken!: string;
}
