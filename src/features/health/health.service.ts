import { Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";
import { ApplicationError } from "../../common/errors/application.error.js";
import { ErrorCode } from "../../common/errors/error-code.enum.js";
import { ReadinessService } from "./readiness.service.js";

@Injectable()
export class HealthService {
  constructor(
    private readonly db: DataSource,
    private readonly readiness: ReadinessService,
  ) {}

  getStatus() {
    return { status: "ok" };
  }

  async getReadiness() {
    if (this.readiness.isDraining) throw new ApplicationError(ErrorCode.NotReady);
    let timer: NodeJS.Timeout | undefined;
    try {
      // Fail promptly even when the pool cannot establish a connection.
      await Promise.race([
        this.db.query("SELECT 1"),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Database probe timed out")), 1000);
          timer.unref();
        }),
      ]);
    } catch {
      throw new ApplicationError(ErrorCode.NotReady);
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (this.readiness.isDraining) throw new ApplicationError(ErrorCode.NotReady);
    return this.getStatus();
  }
}
