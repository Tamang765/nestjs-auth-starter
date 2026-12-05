import { NestFactory } from "@nestjs/core";
import "reflect-metadata";
import { AppModule } from "./app.module.js";
import { EmailWorker } from "./features/auth/email.worker.js";

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  try {
    await app.get(EmailWorker).run(controller.signal);
  } finally {
    await app.close();
  }
}

if (import.meta.main) void main();
