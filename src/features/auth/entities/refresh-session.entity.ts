import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from "typeorm";
import { User } from "../../users/entities/user.entity.js";

@Entity("refresh_sessions")
@Index("refresh_sessions_user_id_idx", ["userId"])
@Index("refresh_sessions_expires_at_idx", ["expiresAt"])
export class RefreshSession {
  @PrimaryColumn("uuid")
  id: string;

  @Column("uuid", { name: "user_id" })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: "CASCADE" })
  @JoinColumn({
    name: "user_id",
    foreignKeyConstraintName: "refresh_sessions_user_fk",
  })
  user: User;

  @Column("timestamptz", { name: "expires_at" })
  expiresAt: Date;

  @Column("timestamptz", { name: "revoked_at", nullable: true })
  revokedAt: Date | null;
}
