import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddGoogleIdentity1796000000007 implements MigrationInterface {
  async up(db: QueryRunner) {
    await db.query("ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL");
    await db.query("ALTER TABLE users ADD COLUMN google_subject text CONSTRAINT users_google_subject_key UNIQUE");
    await db.query("ALTER TABLE users ADD CONSTRAINT users_credential_present CHECK (password_hash IS NOT NULL OR google_subject IS NOT NULL)");
  }

  async down(db: QueryRunner) {
    // Google-only accounts must be resolved before the original NOT NULL constraint can be restored.
    await db.query("ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL");
    await db.query("ALTER TABLE users DROP CONSTRAINT users_credential_present");
    await db.query("ALTER TABLE users DROP COLUMN google_subject");
  }
}
