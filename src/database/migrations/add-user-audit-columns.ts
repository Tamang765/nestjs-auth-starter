import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddUserAuditColumns1796000000002 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query(`ALTER TABLE users
      ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
      ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
      ADD COLUMN deleted_at timestamptz`);
  }

  async down(db: QueryRunner) {
    await db.query(`ALTER TABLE users
      DROP COLUMN deleted_at,
      DROP COLUMN updated_at,
      DROP COLUMN created_at`);
  }
}
