import assert from "node:assert/strict";
import test from "node:test";
import type { DataSource } from "typeorm";
import { HealthService } from "../src/features/health/health.service.js";
import { ReadinessService } from "../src/features/health/readiness.service.js";

test("readiness fails when PostgreSQL is unavailable or shutdown starts", async () => {
  const readiness = new ReadinessService();
  let queries = 0;
  const db = {
    query: async () => {
      queries++;
      throw new Error("connection refused");
    },
  } as unknown as DataSource;
  const service = new HealthService(db, readiness);
  await assert.rejects(service.getReadiness(), (error: { code?: string; getStatus?: () => number }) =>
    error.code === "NOT_READY" && error.getStatus?.() === 503);
  readiness.startDraining();
  await assert.rejects(service.getReadiness(), (error: { code?: string }) => error.code === "NOT_READY");
  assert.equal(queries, 1);
  assert.deepEqual(service.getStatus(), { status: "ok" });
});
