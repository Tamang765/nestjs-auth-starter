import { User } from '../users/user.entity.js';
import { CreateUsers1796000000000 } from './create-users.js';

export function databaseOptions() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  return {
    type: 'postgres' as const,
    url,
    entities: [User],
    migrations: [CreateUsers1796000000000],
    synchronize: false,
  };
}
