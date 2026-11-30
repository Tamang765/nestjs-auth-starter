import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from "typeorm";
import { RefreshSession } from "./refresh-session.entity.js";

@Entity("refresh_tokens")
@Index("refresh_tokens_session_id_idx", ["sessionId"])
@Index("refresh_tokens_active_session_idx", ["sessionId"], {
  unique: true,
  where: "consumed_at IS NULL",
})
export abstract class RefreshToken {
  @PrimaryColumn("text", { name: "token_hash" })
  tokenHash: string;

  @Column("uuid", { name: "session_id" })
  sessionId: string;

  @ManyToOne(() => RefreshSession, { nullable: false, onDelete: "CASCADE" })
  @JoinColumn({
    name: "session_id",
    foreignKeyConstraintName: "refresh_tokens_session_fk",
  })
  session: RefreshSession;

  @Column("timestamptz", { name: "consumed_at", nullable: true })
  consumedAt: Date | null;
}
