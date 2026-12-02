import { Body, Controller, Get, HttpCode, Injectable, Module, Post, Req, UnauthorizedException } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { argon2id, hash, verify } from 'argon2';
import { UsersModule, UsersService } from '../users/users.module.js';
import { CredentialsDto, RegisterDto } from './credentials.dto.js';
import { Public, JwtGuard, type AuthenticatedRequest } from './guard.js';

const expiresIn = 15 * 60;

@Injectable()
class AuthService {
  constructor(private readonly users: UsersService, private readonly jwt: JwtService) {}

  async register({ email, password }: RegisterDto) {
    return this.users.create(email, await hash(password, { type: argon2id }));
  }

  async login({ email, password }: CredentialsDto) {
    const user = await this.users.credentials(email);
    if (!user || !(await verify(user.passwordHash, password))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const accessToken = await this.jwt.signAsync({ sub: user.id });
    return { accessToken, tokenType: 'Bearer', expiresIn };
  }
}

@Controller('auth')
class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  register(@Body() input: RegisterDto) { return this.auth.register(input); }

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() input: CredentialsDto) { return this.auth.login(input); }

  @Get('me')
  me(@Req() request: AuthenticatedRequest) { return request.user; }
}

@Module({
  imports: [UsersModule, JwtModule.registerAsync({
    useFactory: () => {
      const secret = process.env.JWT_SECRET;
      if (!secret || Buffer.byteLength(secret) < 32) throw new Error('JWT_SECRET must contain at least 32 bytes');
      return { secret, signOptions: { expiresIn, algorithm: 'HS256' as const } };
    },
  })],
  controllers: [AuthController],
  providers: [AuthService, { provide: APP_GUARD, useClass: JwtGuard }],
})
export class AuthModule {}
