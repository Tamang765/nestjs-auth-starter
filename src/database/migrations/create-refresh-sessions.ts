import type { MigrationInterface, QueryRunner } from "typeorm";

export class CreateRefreshSessions1796000000001 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE refresh_sessions (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL CONSTRAINT refresh_sessions_user_fk REFERENCES users(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL,
      revoked_at timestamptz
    )`);
    await db.query(
      "CREATE INDEX refresh_sessions_user_id_idx ON refresh_sessions (user_id)",
    );
    await db.query(
      "CREATE INDEX refresh_sessions_expires_at_idx ON refresh_sessions (expires_at)",
    );
    await db.query(`CREATE TABLE refresh_tokens (
      token_hash text PRIMARY KEY,
      session_id uuid NOT NULL CONSTRAINT refresh_tokens_session_fk REFERENCES refresh_sessions(id) ON DELETE CASCADE,
      consumed_at timestamptz
    )`);
    await db.query(
      "CREATE INDEX refresh_tokens_session_id_idx ON refresh_tokens (session_id)",
    );
    await db.query(
      "CREATE UNIQUE INDEX refresh_tokens_active_session_idx ON refresh_tokens (session_id) WHERE consumed_at IS NULL",
    );
  }

  async down(db: QueryRunner) {
    await db.query("DROP TABLE refresh_tokens");
    await db.query("DROP TABLE refresh_sessions");
  }
}
