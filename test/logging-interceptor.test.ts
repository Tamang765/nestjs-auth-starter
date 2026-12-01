import { BadRequestException, Logger, type CallHandler, type ExecutionContext } from "@nestjs/common";
import assert from "node:assert/strict";
import test from "node:test";
import { lastValueFrom, of, throwError } from "rxjs";
import { LoggingInterceptor } from "../src/common/logging.interceptor.js";

test("global logging interceptor records safe request metadata on success and failure", async (t) => {
  const entries: { level: string; value: unknown }[] = [];
  for (const level of ["log", "warn", "error"] as const) {
    t.mock.method(Logger.prototype, level, (value: unknown) => {
      entries.push({ level, value });
    });
  }
  const response = {
    statusCode: 201,
    getHeader: () => "request-123",
  };
  const context = {
    switchToHttp: () => ({
      getRequest: () => ({ method: "POST", url: "/auth/login?token=private" }),
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;
  const interceptor = new LoggingInterceptor();

  await lastValueFrom(interceptor.intercept(context, { handle: () => of({ accessToken: "private" }) } as CallHandler));
  assert.equal(entries[0].level, "log");
  assert.deepEqual(entries[0].value, {
    event: "http.request",
    method: "POST",
    path: "/auth/login",
    statusCode: 201,
    requestId: "request-123",
    durationMs: (entries[0].value as { durationMs: number }).durationMs,
  });
  assert.ok((entries[0].value as { durationMs: number }).durationMs >= 0);
  assert.ok(!JSON.stringify(entries[0].value).includes("private"));

  await assert.rejects(lastValueFrom(interceptor.intercept(context, {
    handle: () => throwError(() => new BadRequestException("private validation detail")),
  } as CallHandler)), BadRequestException);
  assert.equal(entries[1].level, "warn");
  assert.equal((entries[1].value as { statusCode: number }).statusCode, 400);
  assert.ok(!JSON.stringify(entries[1].value).includes("private"));

  await assert.rejects(lastValueFrom(interceptor.intercept(context, {
    handle: () => throwError(() => new Error("private internal detail")),
  } as CallHandler)), /private internal detail/);
  assert.equal(entries[2].level, "error");
  assert.equal((entries[2].value as { statusCode: number }).statusCode, 500);
  assert.ok(!JSON.stringify(entries[2].value).includes("private"));
  assert.equal(entries.length, 3);
});
