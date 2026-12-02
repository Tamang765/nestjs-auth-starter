import { Injectable, Logger } from "@nestjs/common";
import { setTimeout as delay } from "node:timers/promises";
import { EmailJobsRepository, type EmailJob } from "./email-jobs.repository.js";
import { EmailVerificationRepository } from "./email-verification.repository.js";
import { EmailService } from "./email.service.js";
import { PasswordRecoveryRepository } from "./password-recovery.repository.js";

@Injectable()
export class EmailWorker {
  private readonly logger = new Logger(EmailWorker.name);

  constructor(
    private readonly jobs: EmailJobsRepository,
    private readonly verification: EmailVerificationRepository,
    private readonly recovery: PasswordRecoveryRepository,
    private readonly email: EmailService,
  ) {}

  async run(signal: AbortSignal) {
    while (!signal.aborted) {
      try {
        const job = await this.jobs.claim();
        if (!job) {
          await delay(250, undefined, { signal }).catch(() => undefined);
          continue;
        }
        await this.process(job);
      } catch (error) {
        if (signal.aborted) break;
        this.logger.error("Email worker could not poll the queue", error);
        await delay(1000, undefined, { signal }).catch(() => undefined);
      }
    }
  }

  private async process(job: EmailJob) {
    let token: string | null = null;
    try {
      if (job.kind === "password_reset") {
        token = await this.recovery.issue(job.email, job.attempts > 1);
        if (token) await this.email.sendPasswordReset(job.email, token);
      } else {
        token = await this.verification.issue(
          job.user_id!,
          job.kind === "resend" && job.attempts === 1,
        );
        if (token) await this.email.sendVerification(job.email, token);
      }
      await this.jobs.complete(job);
    } catch (error) {
      // Never persist or log bearer tokens. Each retry issues a fresh token.
      if (token) {
        try {
          if (job.kind === "password_reset") await this.recovery.discard(token);
          else await this.verification.discard(token);
        } catch {
          this.logger.error("Could not invalidate a token after email failure");
          // A retry could send two valid links; do not retry until this can be investigated.
          await this.jobs.fail(job, false);
          return;
        }
      }
      const code = (error as { responseCode?: number }).responseCode;
      const retry = job.attempts < 3 && (!code || code < 500);
      this.logger.warn(
        `Email job ${job.id} delivery failed (attempt ${job.attempts})`,
      );
      await this.jobs.fail(job, retry);
    }
  }
}
