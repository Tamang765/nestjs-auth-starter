import { Column, Entity, Unique } from "typeorm";
import { BaseEntity } from "../../../common/entities/base.entity.js";

@Entity("users")
@Unique("users_email_key", ["email"])
@Unique("users_google_subject_key", ["googleSubject"])
export class User extends BaseEntity {
  @Column("text")
  email: string;

  @Column("text", { name: "password_hash", nullable: true, select: false })
  passwordHash: string | null;

  @Column("text", { name: "google_subject", nullable: true, select: false })
  googleSubject: string | null;

  @Column("timestamptz", { name: "email_verified_at", nullable: true })
  emailVerifiedAt: Date | null;

  @Column("integer", { name: "credential_version", default: 0 })
  credentialVersion: number;
}
