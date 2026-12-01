import { Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { performance } from "node:perf_hooks";

const logger = new Logger("HttpRequest");

export function requestTrackingMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
) {
  const requestId = randomUUID();
  const start = performance.now();
  let logged = false;
  res.setHeader("X-Request-Id", requestId);
  const log = () => {
    if (logged) return;
    logged = true;
    const statusCode = res.writableFinished ? res.statusCode : 499;
    const entry = {
      event: "http.request",
      method: req.method,
      path: req.url?.split("?", 1)[0],
      statusCode,
      requestId,
      durationMs: Math.round((performance.now() - start) * 100) / 100,
    };
    if (statusCode >= 500) logger.error(entry);
    else if (statusCode >= 400) logger.warn(entry);
    else logger.log(entry);
  };
  res.once("finish", log);
  res.once("close", log);
  next();
}
