import { Injectable } from '@nestjs/common';
import { ErrorCode } from '../../common/errors/error-code.enum.js';
import { ApplicationError } from '../../common/errors/application.error.js';
import { UsersRepository } from './users.repository.js';

@Injectable()
export class UsersService {
  constructor(private readonly users: UsersRepository) {}

  async create(email: string, passwordHash: string) {
    const user = await this.users.create(email, passwordHash);
    if (!user) throw new ApplicationError(ErrorCode.EmailAlreadyRegistered);
    return user;
  }

  credentials(email: string) {
    return this.users.credentials({ email });
  }

  credentialsById(id: string) {
    return this.users.credentials({ id });
  }

  profile(id: string, credentialVersion?: number) {
    return this.users.profile(id, credentialVersion);
  }

  googleAccount(subject: string, email: string) {
    return this.users.googleAccount(subject, email);
  }
}
