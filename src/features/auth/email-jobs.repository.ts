import { Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";

export type EmailJobKind = "verification" | "resend" | "password_reset";
export type EmailJob = {
  id: string;
  kind: EmailJobKind;
  email: string;
  user_id: string | null;
  attempts: number;
};

@Injectable()
export class EmailJobsRepository {
  constructor(private readonly db: DataSource) {}

  async enqueue(
    kind: EmailJobKind,
    email: string,
    userId: string | null = null,
  ) {
    await this.db.query(
      "INSERT INTO email_jobs (kind, email, user_id) VALUES ($1, $2, $3)",
      [kind, email, userId],
    );
  }

  async claim(): Promise<EmailJob | null> {
    await this.db
      .query(`UPDATE email_jobs SET status = 'failed', locked_until = NULL, finished_at = now()
      WHERE status = 'processing' AND locked_until <= now() AND attempts >= 3`);
    // TypeORM returns [rows, rowCount] for UPDATE ... RETURNING on PostgreSQL.
    const [jobs]: [EmailJob[], number] = await this.db.query(`
      WITH next AS (
        SELECT id FROM email_jobs
        WHERE (status = 'pending' AND run_after <= now())
           OR (status = 'processing' AND locked_until <= now())
        ORDER BY run_after, id FOR UPDATE SKIP LOCKED LIMIT 1
      )
      UPDATE email_jobs j SET status = 'processing', attempts = j.attempts + 1,
        locked_until = now() + interval '60 seconds'
      FROM next WHERE j.id = next.id
      RETURNING j.id, j.kind, j.email, j.user_id, j.attempts`);
    return jobs[0] ?? null;
  }

  async complete(job: EmailJob) {
    await this.db.query(
      `UPDATE email_jobs SET status = 'completed', locked_until = NULL, finished_at = now()
      WHERE id = $1 AND status = 'processing' AND attempts = $2`,
      [job.id, job.attempts],
    );
  }

  async fail(job: EmailJob, retry: boolean) {
    await this.db.query(
      `UPDATE email_jobs SET status = CASE WHEN $3 THEN 'pending' ELSE 'failed' END,
      run_after = now() + ($4 * interval '1 second'), locked_until = NULL,
      finished_at = CASE WHEN $3 THEN NULL ELSE now() END
      WHERE id = $1 AND status = 'processing' AND attempts = $2`,
      [job.id, job.attempts, retry, Math.min(60, 2 ** job.attempts)],
    );
  }
}
