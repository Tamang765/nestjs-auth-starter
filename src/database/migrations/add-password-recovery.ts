import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddPasswordRecovery1796000000004 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query("ALTER TABLE users ADD COLUMN credential_version integer NOT NULL DEFAULT 0");
    await db.query(`CREATE TABLE password_reset_tokens (
      token_hash text PRIMARY KEY,
      user_id uuid NOT NULL CONSTRAINT password_reset_tokens_user_fk REFERENCES users(id) ON DELETE CASCADE,
      issued_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL,
      invalidated_at timestamptz
    )`);
    await db.query("CREATE INDEX password_reset_tokens_user_issued_idx ON password_reset_tokens (user_id, issued_at)");
    await db.query(`CREATE TABLE password_recovery_rate_limits (
      action text NOT NULL,
      source_hash text NOT NULL,
      window_start timestamptz NOT NULL,
      attempts integer NOT NULL,
      PRIMARY KEY (action, source_hash, window_start)
    )`);
  }

  async down(db: QueryRunner) {
    await db.query("DROP TABLE password_recovery_rate_limits");
    await db.query("DROP TABLE password_reset_tokens");
    await db.query("ALTER TABLE users DROP COLUMN credential_version");
  }
}
