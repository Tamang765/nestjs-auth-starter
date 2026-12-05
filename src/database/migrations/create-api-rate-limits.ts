import type { MigrationInterface, QueryRunner } from "typeorm";

export class CreateApiRateLimits1796000000006 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`CREATE TABLE api_rate_limits (
      policy text NOT NULL,
      source_hash text NOT NULL,
      window_start timestamptz NOT NULL,
      attempts integer NOT NULL,
      PRIMARY KEY (policy, source_hash, window_start)
    )`);
  }

  async down(db: QueryRunner) {
    await db.query("DROP TABLE api_rate_limits");
  }
}
