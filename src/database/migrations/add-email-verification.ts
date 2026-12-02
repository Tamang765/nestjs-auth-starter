import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddEmailVerification1796000000003 implements MigrationInterface {
  async up(db: QueryRunner) {
    // Existing accounts keep their ability to log in; new inserts default to unverified.
    await db.query(`ALTER TABLE users ADD COLUMN email_verified_at timestamptz`);
    await db.query(`UPDATE users SET email_verified_at = now()`);
    await db.query(`CREATE TABLE email_verification_tokens (
      token_hash text PRIMARY KEY,
      user_id uuid NOT NULL CONSTRAINT email_verification_tokens_user_fk REFERENCES users(id) ON DELETE CASCADE,
      issued_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL
    )`);
    await db.query(`CREATE INDEX email_verification_tokens_user_issued_idx
      ON email_verification_tokens (user_id, issued_at)`);
  }

  async down(db: QueryRunner) {
    await db.query(`DROP TABLE email_verification_tokens`);
    await db.query(`ALTER TABLE users DROP COLUMN email_verified_at`);
  }
}
