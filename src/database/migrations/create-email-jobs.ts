import type { MigrationInterface, QueryRunner } from "typeorm";

export class CreateEmailJobs1796000000005 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE email_jobs (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      kind text NOT NULL CHECK (kind IN ('verification', 'resend', 'password_reset')),
      email text NOT NULL,
      user_id uuid,
      status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
      attempts integer NOT NULL DEFAULT 0,
      run_after timestamptz NOT NULL DEFAULT now(),
      locked_until timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      finished_at timestamptz,
      CONSTRAINT email_jobs_user_kind CHECK ((kind = 'password_reset') = (user_id IS NULL))
    )`);
    await db.query("CREATE INDEX email_jobs_ready_idx ON email_jobs (run_after, id) WHERE status = 'pending'");
    await db.query("CREATE INDEX email_jobs_lease_idx ON email_jobs (locked_until) WHERE status = 'processing'");
  }

  async down(db: QueryRunner) {
    await db.query("DROP TABLE email_jobs");
  }
}
