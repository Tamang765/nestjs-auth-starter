import { type Type } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import compression from "compression";
import helmet from "helmet";
import type { Server } from "node:http";
import qs from "qs";
import "reflect-metadata";
import { AppModule, observeEnabled, ObserveInstrument } from "./app.module.js";
import { RequestValidationPipe } from "./common/errors/request-validation.pipe.js";
import { requestTrackingMiddleware } from "./common/request-id.middleware.js";
import { readinessState } from "./features/health/readiness.service.js";

function corsOrigins(): string[] {
  return (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => {
      const url = new URL(origin);
      if (!["http:", "https:"].includes(url.protocol) || url.origin !== origin)
        throw new Error(
          `CORS_ORIGINS must contain only HTTP(S) origins: ${origin}`,
        );
      return origin;
    });
}

function duration(name: string, fallback: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error(`${name} must be a non-negative integer in milliseconds`);
  return value;
}

export async function bootstrap(root: Type = AppModule) {
  const propagationMs = duration("SHUTDOWN_PROPAGATION_MS", 1000);
  const drainMs = duration("SHUTDOWN_DRAIN_MS", 10000);
  const app = await NestFactory.create(
    root,
    new NodeAdapter({
      querystringParser: (query) =>
        qs.parse(query, { depth: 5, parameterLimit: 1000 }),
    }),
    {
      instrument: observeEnabled ? ObserveInstrument : undefined,
    },
  );
  // await NestFactory.create(AppModule, {
  //   routeConflictPolicy: { duplicate: "error", shadow: "warn" },
  // });

  app.use(requestTrackingMiddleware);
  app.use(helmet());
  const origins = corsOrigins();
  if (origins.length)
    app.enableCors({
      origin: origins,
      methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["Authorization", "Content-Type", "X-Request-Id"],
      exposedHeaders: ["X-Request-Id", "Retry-After"],
      maxAge: 600,
    });
  // Avoid compressing authentication responses containing secrets (BREACH).
  app.use(
    compression({
      filter: (req, res) =>
        !req.url?.startsWith("/auth/") && compression.filter(req, res),
    }),
  );
  app.useGlobalPipes(new RequestValidationPipe());
  await app.listen(Number(process.env.PORT ?? 3000));
  const server = app.getHttpServer() as Server;
  let stopping: Promise<void> | undefined;
  const stop = () =>
    (stopping ??= (async () => {
      readinessState.startDraining();
      if (propagationMs)
        await new Promise<void>((resolve) =>
          setTimeout(resolve, propagationMs),
        );

      // server.close() stops accepting connections and waits for active responses.
      // Do not call app.close() until then: TypeORM's shutdown hook closes its pool.
      const closed = new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      const timer = setTimeout(() => server.closeAllConnections(), drainMs);
      try {
        await closed;
      } finally {
        clearTimeout(timer);
        await app.close();
      }
    })());
  const onSignal = () => {
    void stop().catch((error: unknown) => {
      console.error("HTTP shutdown failed", error);
      process.exitCode = 1;
    });
  };
  process.once("SIGTERM", onSignal);
  process.once("SIGINT", onSignal);
  return app;
}

if (import.meta.main) void bootstrap();
