import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUsers1796000000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE users (
      id uuid PRIMARY KEY,
      email text NOT NULL CONSTRAINT users_email_key UNIQUE,
      password_hash text NOT NULL
    )`);
  }

  async down(db: QueryRunner) {
    await db.query('DROP TABLE users');
  }
}
