import { ConflictException, Injectable, Module } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { QueryFailedError, Repository } from 'typeorm';
import { User, UserProfile } from './user.entity.js';

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  async create(email: string, passwordHash: string): Promise<UserProfile> {
    const id = randomUUID();
    try {
      await this.users.insert({ id, email, passwordHash });
    } catch (error) {
      if (error instanceof QueryFailedError && error.driverError.code === '23505'
          && error.driverError.constraint === 'users_email_key') {
        throw new ConflictException('Email is already registered');
      }
      throw error;
    }
    return { id, email };
  }

  credentials(email: string) {
    return this.users.findOne({ where: { email }, select: { id: true, passwordHash: true } });
  }

  profile(id: string): Promise<UserProfile | null> {
    return this.users.findOneBy({ id });
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([User])],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
