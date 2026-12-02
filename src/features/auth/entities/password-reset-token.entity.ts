import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";
import { User } from "../../users/entities/user.entity.js";

@Entity("password_reset_tokens")
@Index("password_reset_tokens_user_issued_idx", ["userId", "issuedAt"])
export class PasswordResetToken {
  @PrimaryColumn("text", { name: "token_hash" })
  tokenHash!: string;

  @Column("uuid", { name: "user_id" })
  userId!: string;

  @ManyToOne(() => User, { nullable: false, onDelete: "CASCADE" })
  @JoinColumn({ name: "user_id", foreignKeyConstraintName: "password_reset_tokens_user_fk" })
  user!: User;

  @Column("timestamptz", { name: "issued_at" })
  issuedAt!: Date;

  @Column("timestamptz", { name: "expires_at" })
  expiresAt!: Date;

  @Column("timestamptz", { name: "invalidated_at", nullable: true })
  invalidatedAt!: Date | null;
}
