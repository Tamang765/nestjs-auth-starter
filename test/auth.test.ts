import { JwtService } from "@nestjs/jwt";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import "reflect-metadata";
import { DataSource } from "typeorm";
import { databaseOptions } from "../src/database/options.js";

const secret = randomBytes(32).toString("hex");

async function startApp(database: string, endpoint = "") {
  const child = fork(new URL("./start-app.mjs", import.meta.url), [], {
    execArgv: [],
    env: {
      ...process.env,
      DATABASE_URL: database,
      PORT: "0",
      JWT_SECRET: secret,
      OBSERVE_APP_KEY: endpoint ? "test-key" : "",
      OBSERVE_APP_SECRET: endpoint ? "test-secret" : "",
      OBSERVE_ENDPOINT: endpoint,
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let logs = "";
  child.stdout!.on("data", (chunk) => {
    logs += chunk;
  });
  child.stderr!.on("data", (chunk) => {
    logs += chunk;
  });
  const exit = once(child, "exit");
  const timer = setTimeout(() => child.kill("SIGKILL"), 15000);
  try {
    const port = await Promise.race([
      once(child, "message").then(([message]) => message.port as number),
      exit.then(() => {
        throw new Error("Application exited before listening\n" + logs);
      }),
    ]);
    return {
      url: "http://127.0.0.1:" + port,
      async close() {
        child.kill("SIGTERM");
        await exit;
        return logs;
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

test(
  "authentication, persistence and Observe through native HTTP",
  { timeout: 60000 },
  async (t) => {
    const base = databaseOptions();
    const admin = await new DataSource(base).initialize();
    const name = "starter_test_" + randomBytes(8).toString("hex");
    const url = new URL(base.url);
    url.pathname = "/" + name;
    const database = url.toString();
    let created = false;
    let app: Awaited<ReturnType<typeof startApp>> | undefined;
    const db = new DataSource({ ...base, url: database });
    const batches: string[] = [];
    const collector = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const raw = Buffer.concat(chunks);
      batches.push(
        (req.headers["content-encoding"] === "gzip"
          ? gunzipSync(raw)
          : raw
        ).toString(),
      );
      res.writeHead(200, { "content-type": "application/json" }).end("{}");
    });
    t.after(async () => {
      await app?.close();
      if (collector.listening)
        await new Promise<void>((resolve) => collector.close(() => resolve()));
      if (db?.isInitialized) await db.destroy();
      try {
        if (created) await admin.query('DROP DATABASE "' + name + '"');
      } finally {
        await admin.destroy();
      }
    });
    await admin.query('CREATE DATABASE "' + name + '"');
    created = true;
    await db.initialize();
    assert.equal((await db.runMigrations()).length, 1);
    assert.equal((await db.runMigrations()).length, 0);

    app = await startApp(database);
    async function request(
      path: string,
      status: number,
      body?: object,
      token?: string,
    ) {
      const response = await fetch(app!.url + path, {
        method: body ? "POST" : "GET",
        headers: {
          ...(body && { "content-type": "application/json" }),
          ...(token && { authorization: "Bearer " + token }),
        },
        body: body && JSON.stringify(body),
      });
      const result = await response.json();
      assert.equal(response.status, status, JSON.stringify(result));
      assert.match(
        response.headers.get("x-request-id") ?? "",
        /^[0-9a-f-]{36}$/i,
      );
      return result;
    }
    await request("/health", 200);
    await request("/auth/me", 401);
    const input = {
      email: " Example@Test.org ",
      password: randomBytes(20).toString("hex"),
    };
    await request("/auth/register", 400, { ...input, password: "short" });
    await request("/auth/register", 400, { ...input, email: "bad" });
    await request("/auth/register", 400, { ...input, admin: true });
    const user = await request("/auth/register", 201, input);
    assert.deepEqual(user, { id: user.id, email: "example@test.org" });
    await request("/auth/register", 409, { ...input, email: user.email });
    const concurrent = await Promise.all(
      [1, 2].map(() =>
        fetch(app!.url + "/auth/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...input, email: "race@test.org" }),
        }),
      ),
    );
    assert.deepEqual(
      concurrent.map((response) => response.status).sort(),
      [201, 409],
    );
    const [{ password_hash: hash }] = await db.query(
      "SELECT password_hash FROM users WHERE id = $1",
      [user.id],
    );
    assert.match(hash, /^\$argon2id\$/);

    await app.close();
    app = undefined;
    collector.listen(0, "127.0.0.1");
    await once(collector, "listening");
    app = await startApp(
      database,
      "http://127.0.0.1:" + (collector.address() as AddressInfo).port,
    );
    const failure = await request("/auth/login", 401, {
      ...input,
      password: "incorrect",
    });
    assert.deepEqual(
      await request("/auth/login", 401, {
        ...input,
        email: "missing@test.org",
      }),
      failure,
    );
    const login = await request("/auth/login", 200, input);
    assert.equal(login.tokenType, "Bearer");
    assert.equal(login.expiresIn, 900);
    assert.deepEqual(
      await request("/auth/me", 200, undefined, login.accessToken),
      user,
    );
    const jwt = new JwtService({ secret });
    await request(
      "/auth/me",
      401,
      undefined,
      jwt.sign({ sub: user.id }, { expiresIn: -1 }),
    );
    await request("/auth/me", 401, undefined, login.accessToken + "x");
    await request(
      "/auth/me",
      401,
      undefined,
      jwt.sign({ sub: randomUUID() }, { expiresIn: 900 }),
    );
    const logs = await app.close();
    app = undefined;
    const telemetry = batches.join("\n");
    assert.match(telemetry, /\/auth\/me/);
    for (const value of [input.password, hash, secret, login.accessToken]) {
      assert.ok(
        !telemetry.includes(value) && !logs.includes(value),
        "Credential found in output",
      );
    }
  },
);
