import { Logger } from "@nestjs/common";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import test from "node:test";
import { requestTrackingMiddleware } from "../src/common/request-id.middleware.js";

test("request tracking logs completed and aborted requests once, without sensitive data", (t) => {
  const entries: Array<{ level: string; entry: Record<string, unknown> }> = [];
  for (const level of ["log", "warn", "error"] as const)
    t.mock.method(Logger.prototype, level, (entry: Record<string, unknown>) => {
      entries.push({ level, entry });
    });

  for (const [status, finished, expectedLevel] of [
    [200, true, "log"], [401, true, "warn"], [404, true, "warn"],
    [429, true, "warn"], [500, true, "error"], [200, false, "warn"],
  ] as const) {
    const response = new EventEmitter() as ServerResponse & EventEmitter;
    const headers = new Map<string, string>();
    response.setHeader = ((name: string, value: string) => { headers.set(name, value); return response; }) as typeof response.setHeader;
    response.statusCode = status;
    Object.defineProperty(response, "writableFinished", { value: finished });
    const request = { method: "GET", url: "/health?token=private" } as IncomingMessage;
    let nextCalled = false;
    requestTrackingMiddleware(request, response, () => { nextCalled = true; });
    assert.ok(nextCalled);
    response.emit(finished ? "finish" : "close");
    response.emit("close");
    const { level, entry } = entries.at(-1)!;
    assert.equal(level, expectedLevel);
    assert.equal(entry.statusCode, finished ? status : 499);
    assert.equal(entry.requestId, headers.get("X-Request-Id"));
    assert.equal(entry.path, "/health");
    assert.ok(!JSON.stringify(entry).includes("private"));
  }
  assert.equal(entries.length, 6);
  assert.equal(new Set(entries.map(({ entry }) => entry.requestId)).size, 6);
});
