import { JwtService } from "@nestjs/jwt";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { gunzipSync } from "node:zlib";
import "reflect-metadata";
import { DataSource } from "typeorm";
import { SMTPServer } from "smtp-server";
import { databaseOptions } from "../src/database/options.js";

const secret = randomBytes(32).toString("hex");

async function waitFor(check: () => boolean | Promise<boolean>) {
  const end = Date.now() + 15000;
  while (!(await check())) {
    assert.ok(Date.now() < end, "timed out waiting for email worker");
    await delay(20);
  }
}

async function startApp(database: string, smtpPort: number, endpoint = "", googleClientIds = "test-web-client") {
  const env = {
    ...process.env,
    DATABASE_URL: database,
    PORT: "0",
    JWT_SECRET: secret,
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtpPort),
    SMTP_USER: "",
    SMTP_PASSWORD: "",
    SMTP_FROM: "verify@example.test",
    SMTP_REQUIRE_TLS: "false",
    EMAIL_VERIFICATION_URL: "http://localhost:3000/verify-email",
    PASSWORD_RESET_URL: "http://localhost:3000/reset-password",
    ACCESS_TOKEN_TTL_SECONDS: endpoint ? "120" : "900",
    REFRESH_TOKEN_TTL_SECONDS: endpoint ? "3600" : "2592000",
    RATE_LIMIT_REQUESTS_PER_MINUTE: "120",
    OBSERVE_APP_KEY: endpoint ? "test-key" : "",
    OBSERVE_APP_SECRET: endpoint ? "test-secret" : "",
    OBSERVE_ENDPOINT: endpoint,
    GOOGLE_CLIENT_IDS: googleClientIds,
    GOOGLE_TEST_VERIFIER: "true",
    CORS_ORIGINS: "https://app.example.test",
    SHUTDOWN_PROPAGATION_MS: "500",
    SHUTDOWN_DRAIN_MS: "2000",
  };
  const child = fork(new URL("./start-app.mjs", import.meta.url), [], {
    execArgv: [],
    env,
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
  let slowStarted!: () => void;
  const slowReady = new Promise<void>((resolve) => { slowStarted = resolve; });
  child.on("message", (message: { slowStarted?: boolean }) => {
    if (message.slowStarted) slowStarted();
  });
  const timer = setTimeout(() => child.kill("SIGKILL"), 15000);
  try {
    const port = await Promise.race([
      once(child, "message").then(([message]) => message.port as number),
      exit.then(() => {
        throw new Error("Application exited before listening\n" + logs);
      }),
    ]);
    const worker = fork(new URL("../dist/email-worker.main.js", import.meta.url), [], {
      execArgv: [], env, stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    worker.stdout!.on("data", (chunk) => { logs += chunk; });
    worker.stderr!.on("data", (chunk) => { logs += chunk; });
    const workerExit = once(worker, "exit");
    return {
      url: "http://127.0.0.1:" + port,
      slowReady,
      async shutdown() {
        child.kill("SIGTERM");
        const result = await exit;
        worker.kill("SIGTERM");
        await workerExit;
        assert.equal(result[0], 0, logs);
        return logs;
      },
      async close() {
        child.kill("SIGTERM");
        worker.kill("SIGTERM");
        await Promise.all([exit, workerExit]);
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
    const messages: { to: string; raw: string }[] = [];
    let rejectMail = false;
    let rejectOnce = false;
    const smtp = new SMTPServer({
      authOptional: true,
      hideSTARTTLS: true,
      onData(stream, session, callback) {
        const chunks: Buffer[] = [];
        stream.on("data", (chunk: Buffer) => chunks.push(chunk));
        stream.on("end", () => {
          if (rejectOnce) {
            rejectOnce = false;
            return callback(Object.assign(new Error("transient SMTP rejection"), { responseCode: 451 }));
          }
          if (rejectMail) return callback(new Error("simulated SMTP rejection"));
          messages.push({ to: session.envelope.rcptTo[0].address, raw: Buffer.concat(chunks).toString() });
          callback();
        });
        stream.on("error", callback);
      },
    });
    await new Promise<void>((resolve) => smtp.listen(0, "127.0.0.1", resolve));
    const smtpPort = (smtp.server.address() as AddressInfo).port;
    const lastToken = () => {
      const text = (messages.at(-1)?.raw ?? "").replace(/=\r?\n/g, "").replace(/=3D/g, "=");
      const match = /token=([A-Za-z0-9_-]{43})/.exec(text);
      assert.ok(match, "verification token missing from delivered email");
      return match[1];
    };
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
      await new Promise<void>((resolve) => smtp.close(() => resolve()));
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
    assert.equal((await db.runMigrations()).length, 8);
    assert.equal((await db.runMigrations()).length, 0);

    app = await startApp(database, smtpPort);
    async function request(
      path: string,
      status: number | number[],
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
      assert.ok([status].flat().includes(response.status), JSON.stringify(result));
      assert.deepEqual(Object.keys(result).sort(), ["code", "data", "details", "message", "requestId", "statusCode"]);
      assert.equal(result.statusCode, response.status);
      assert.equal(result.requestId, response.headers.get("x-request-id"));
      assert.equal(typeof result.message, "string");
      assert.match(
        response.headers.get("x-request-id") ?? "",
        /^[0-9a-f-]{36}$/i,
      );
      if (response.ok) {
        if (["/auth/login", "/auth/google", "/auth/refresh"].includes(path)) {
          assert.equal(response.headers.get("cache-control"), "no-store");
        }
        assert.equal(result.code, "OK");
        assert.equal(result.message, response.statusText);
        assert.deepEqual(result.details, []);
      } else {
        assert.equal(result.data, null);
        assert.notEqual(result.code, "OK");
        if (result.code === "VALIDATION_FAILED") {
          assert.ok(result.details.length > 0 && result.details.every((detail: unknown) => typeof detail === "string"));
        } else {
          assert.deepEqual(result.details, []);
        }
      }
      return result;
    }
    assert.deepEqual((await request("/health", 200)).data, { status: "ok" });
    assert.deepEqual((await request("/health/live", 200)).data, { status: "ok" });
    assert.deepEqual((await request("/health/ready", 200)).data, { status: "ok" });
    assert.equal((await request("/auth/me", 401)).code, "UNAUTHORIZED");
    assert.equal((await request("/missing", 404)).code, "NOT_FOUND");
    const internal = await request("/_test/failure", 500);
    assert.equal(internal.code, "INTERNAL_SERVER_ERROR");
    assert.equal(internal.message, "Internal Server Error");
    assert.ok(!JSON.stringify(internal).includes("private failure detail"));
    const asyncFailure = await request("/_test/failure-async", 500);
    assert.equal(asyncFailure.code, "INTERNAL_SERVER_ERROR");
    assert.ok(!JSON.stringify(asyncFailure).includes("private async failure detail"));
    const secured = await fetch(app.url + "/health", { headers: { origin: "https://app.example.test" } });
    assert.equal(secured.headers.get("x-content-type-options"), "nosniff");
    assert.equal(secured.headers.get("access-control-allow-origin"), "https://app.example.test");
    assert.match(secured.headers.get("access-control-expose-headers") ?? "", /X-Request-Id/i);
    assert.ok(secured.headers.get("x-request-id"));
    const deniedOrigin = await fetch(app.url + "/health", { headers: { origin: "https://other.example.test" } });
    assert.equal(deniedOrigin.headers.get("access-control-allow-origin"), null);
    const preflight = await fetch(app.url + "/auth/login", {
      method: "OPTIONS",
      headers: {
        origin: "https://app.example.test",
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization,content-type",
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), "https://app.example.test");
    assert.ok(preflight.headers.get("x-request-id"));
    const compressed = await fetch(app.url + "/_test/large", { headers: { "accept-encoding": "gzip" } });
    assert.equal(compressed.headers.get("content-encoding"), "gzip");
    assert.equal((await compressed.json()).data.content.length, 4096);
    const authUncompressed = await fetch(app.url + "/auth/me", { headers: { "accept-encoding": "gzip" } });
    assert.equal(authUncompressed.headers.get("content-encoding"), null);
    const input = {
      email: " Example@Test.org ",
      password: randomBytes(20).toString("hex"),
    };
    await request("/auth/register", 400, { ...input, password: "short" });
    const invalid = await request("/auth/register", 400, { ...input, email: "bad" });
    assert.equal(invalid.code, "VALIDATION_FAILED");
    assert.deepEqual(invalid.details, ["email must be an email"]);
    await request("/auth/register", 400, { ...input, admin: true });
    const { data: user } = await request("/auth/register", 201, input);
    assert.deepEqual(user, { id: user.id, email: "example@test.org" });
    await waitFor(() => messages.length === 1);
    assert.equal(messages[0].to, user.email);
    const firstToken = lastToken();
    assert.equal((await request("/auth/login", 403, input)).code, "EMAIL_NOT_VERIFIED");
    const accepted = { accepted: true };
    assert.deepEqual((await request("/auth/resend-verification", 200, { email: "missing@test.org" })).data, accepted);
    assert.deepEqual((await request("/auth/resend-verification", 200, { email: user.email })).data, accepted);
    assert.equal(messages.length, 1, "resend should respect cooldown");
    await db.query("UPDATE email_verification_tokens SET issued_at = now() - interval '61 seconds' WHERE user_id = $1", [user.id]);
    await request("/auth/resend-verification", 200, { email: user.email });
    await waitFor(() => messages.length === 2);
    const secondToken = lastToken();
    assert.notEqual(firstToken, secondToken);
    assert.deepEqual((await request("/auth/verify-email", 200, { token: secondToken })).data, { verified: true });
    assert.equal((await request("/auth/verify-email", 400, { token: secondToken })).code, "INVALID_VERIFICATION_TOKEN");
    assert.equal((await request("/auth/verify-email", 400, { token: firstToken })).code, "INVALID_VERIFICATION_TOKEN");
    await request("/auth/verify-email", 400, { token: randomBytes(32).toString("base64url") });
    await request("/auth/verify-email", 400, { token: "bad" });
    await request("/auth/resend-verification", 200, { email: user.email });
    assert.equal(messages.length, 2, "already verified users should not receive another email");
    const [{ email_verified_at: verifiedAt }] = await db.query("SELECT email_verified_at FROM users WHERE id = $1", [user.id]);
    assert.ok(verifiedAt instanceof Date);
    const [{ created_at, updated_at, deleted_at }] = await db.query(
      "SELECT created_at, updated_at, deleted_at FROM users WHERE id = $1",
      [user.id],
    );
    assert.ok(created_at instanceof Date);
    assert.ok(updated_at instanceof Date);
    assert.equal(deleted_at, null);
    assert.equal((await request("/auth/register", 409, { ...input, email: user.email })).code,
      "EMAIL_ALREADY_REGISTERED");
    const concurrent = await Promise.all(
      [1, 2].map(() =>
        request("/auth/register", [201, 409], { ...input, email: "race@test.org" }),
      ),
    );
    assert.deepEqual(
      concurrent.map((response) => response.statusCode).sort(),
      [201, 409],
    );
    await waitFor(() => messages.at(-1)?.to === "race@test.org");
    const raceToken = lastToken();
    await db.query("UPDATE email_verification_tokens SET expires_at = now() - interval '1 second' WHERE token_hash = $1", [createHash("sha256").update(raceToken).digest("hex")]);
    assert.equal((await request("/auth/verify-email", 400, { token: raceToken })).code, "INVALID_VERIFICATION_TOKEN");
    await db.query("UPDATE email_verification_tokens SET issued_at = now() - interval '61 seconds' WHERE token_hash = $1", [createHash("sha256").update(raceToken).digest("hex")]);
    await request("/auth/resend-verification", 200, { email: "race@test.org" });
    await waitFor(() => messages.at(-1)?.to === "race@test.org" && messages.length >= 4);
    const raceResendToken = lastToken();
    const verifies = await Promise.all([1, 2].map(() => request("/auth/verify-email", [200, 400], { token: raceResendToken })));
    assert.deepEqual(verifies.map((result) => result.statusCode).sort(), [200, 400]);
    const [{ password_hash: hash }] = await db.query(
      "SELECT password_hash FROM users WHERE id = $1",
      [user.id],
    );
    assert.match(hash, /^\$argon2id\$/);
    const { data: initial } = await request("/auth/login", 200, input);
    assert.equal(initial.expiresIn, 900);

    const googleToken = (subject: string, email: string, overrides: object = {}) => ({
      idToken: "fixture." + Buffer.from(JSON.stringify({
        iss: "https://accounts.google.com", aud: "test-web-client",
        exp: Math.floor(Date.now() / 1000) + 3600, sub: subject, email,
        email_verified: true, ...overrides,
      })).toString("base64url"),
    });
    const googleEmail = "google@test.org";
    const googleInput = googleToken("google-subject-1", googleEmail);
    assert.equal((await request("/auth/google", 400, {})).code, "VALIDATION_FAILED");
    assert.equal((await request("/auth/google", 400, { ...googleInput, extra: true })).code, "VALIDATION_FAILED");
    assert.equal((await request("/auth/google", 401, { idToken: "not-google" })).code, "INVALID_GOOGLE_TOKEN");
    for (const claims of [{ iss: "other" }, { aud: "wrong-client" }, { exp: 1 }, { email_verified: false }, { sub: "" }, { email: "invalid" }]) {
      assert.equal((await request("/auth/google", 401, googleToken("invalid-sub", googleEmail, claims))).code, "INVALID_GOOGLE_TOKEN");
    }
    assert.equal((await request("/auth/google", 409, googleToken("other-sub", user.email))).code, "GOOGLE_ACCOUNT_CONFLICT");
    const { data: googleSession } = await request("/auth/google", 200, googleInput);
    const [{ id: googleId, password_hash: googleHash, email_verified_at: googleVerified, google_subject: googleSubject }] =
      await db.query("SELECT id, password_hash, email_verified_at, google_subject FROM users WHERE email = $1", [googleEmail]);
    assert.equal(googleHash, null);
    assert.equal(googleSubject, "google-subject-1");
    assert.ok(googleVerified instanceof Date);
    assert.deepEqual((await request("/auth/me", 200, undefined, googleSession.accessToken)).data, { id: googleId, email: googleEmail });
    assert.equal((await request("/auth/login", 401, { email: googleEmail, password: input.password })).code, "INVALID_CREDENTIALS");
    assert.equal((await request("/auth/change-password", 403, { currentPassword: input.password, newPassword: input.password }, googleSession.accessToken)).code, "PASSWORD_UNAVAILABLE");
    assert.deepEqual((await request("/auth/forgot-password", 202, { email: googleEmail })).data, { accepted: true });
    await waitFor(async () => {
      const [job] = await db.query("SELECT status FROM email_jobs WHERE kind = 'password_reset' AND email = $1", [googleEmail]);
      return job?.status === "completed";
    });
    assert.equal((await db.query("SELECT count(*)::int AS count FROM password_reset_tokens WHERE user_id = $1", [googleId]))[0].count, 0);
    assert.ok(!messages.some(({ to, raw }) => to === googleEmail && raw.includes("Subject: Reset your password")));
    const { data: googleAgain } = await request("/auth/google", 200, googleInput);
    assert.deepEqual((await request("/auth/me", 200, undefined, googleAgain.accessToken)).data, { id: googleId, email: googleEmail });
    const { data: googleRotated } = await request("/auth/refresh", 200, { refreshToken: googleSession.refreshToken });
    assert.deepEqual((await request("/auth/me", 200, undefined, googleRotated.accessToken)).data, { id: googleId, email: googleEmail });
    await request("/auth/logout", 200, { refreshToken: googleRotated.refreshToken });
    assert.equal((await request("/auth/refresh", 401, { refreshToken: googleRotated.refreshToken })).code, "INVALID_REFRESH_TOKEN");
    assert.equal((await request("/auth/google", 409, googleToken("google-subject-1", "changed@test.org"))).code, "GOOGLE_ACCOUNT_CONFLICT");
    const googleRaces = await Promise.all(Array.from({ length: 2 }, () => request("/auth/google", 200, googleToken("race-subject", "google-race@test.org"))));
    assert.equal((await db.query("SELECT count(*)::int AS count FROM users WHERE google_subject = 'race-subject'"))[0].count, 1);
    assert.equal(googleRaces.length, 2);
    // Keep the original suite's 120-request global limit test independent of these extra cases.
    await db.query("DELETE FROM api_rate_limits WHERE policy = 'global'");

    const passwordOnlyApp = await startApp(database, smtpPort, "", "");
    try {
      const disabledResponse = await fetch(passwordOnlyApp.url + "/auth/google", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(googleInput),
      });
      assert.equal(disabledResponse.status, 503);
      const disabledBody = await disabledResponse.json();
      assert.equal(disabledBody.code, "GOOGLE_SIGN_IN_UNAVAILABLE");
      assert.equal(disabledBody.requestId, disabledResponse.headers.get("x-request-id"));
      const passwordResponse = await fetch(passwordOnlyApp.url + "/auth/login", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      assert.equal(passwordResponse.status, 200);
    } finally {
      await passwordOnlyApp.close();
    }

    await app.close();
    app = undefined;
    // A job committed while no worker is running must survive process restart.
    rejectOnce = true;
    await db.query("INSERT INTO email_jobs (kind, email) VALUES ('password_reset', 'race@test.org')");
    collector.listen(0, "127.0.0.1");
    await once(collector, "listening");
    app = await startApp(
      database, smtpPort,
      "http://127.0.0.1:" + (collector.address() as AddressInfo).port,
    );
    await waitFor(() => messages.some(({ to, raw }) => to === "race@test.org" && raw.includes("Subject: Reset your password")));
    await waitFor(async () => {
      const [job] = await db.query("SELECT status FROM email_jobs WHERE kind = 'password_reset' AND email = 'race@test.org'");
      return job?.status === "completed";
    });
    const [recoveredJob] = await db.query("SELECT status, attempts FROM email_jobs WHERE kind = 'password_reset' AND email = 'race@test.org'");
    assert.equal(recoveredJob.status, "completed");
    assert.equal(recoveredJob.attempts, 2);
    const failure = await request("/auth/login", 401, {
      ...input,
      password: "incorrect",
    });
    const missing = await request("/auth/login", 401, { ...input, email: "missing@test.org" });
    assert.equal(failure.code, "INVALID_CREDENTIALS");
    assert.notEqual(missing.requestId, failure.requestId);
    assert.deepEqual({ ...missing, requestId: failure.requestId }, failure);
    const { data: login } = await request("/auth/login", 200, input);
    assert.equal(login.tokenType, "Bearer");
    assert.equal(login.expiresIn, 120);
    const remaining = Date.parse(login.refreshExpiresAt) - Date.now();
    assert.ok(remaining > 3_590_000 && remaining <= 3_600_000);
    assert.deepEqual(
      (await request("/auth/me", 200, undefined, login.accessToken)).data,
      user,
    );
    const jwt = new JwtService({ secret });
    const claims = jwt.verify(login.accessToken);
    assert.equal(claims.exp - claims.iat, login.expiresIn);
    await request(
      "/auth/me",
      401,
      undefined,
      jwt.sign({ sub: user.id, cv: claims.cv }, { expiresIn: -1 }),
    );
    await request("/auth/me", 401, undefined, jwt.sign({ sub: user.id }, { expiresIn: 900 }));
    await request("/auth/me", 401, undefined, login.accessToken + "x");
    await request(
      "/auth/me",
      401,
      undefined,
      jwt.sign({ sub: randomUUID(), cv: claims.cv }, { expiresIn: 900 }),
    );

    const refresh = (refreshToken: string, status: number | number[] = 200) =>
      request("/auth/refresh", status, { refreshToken });
    const logout = (refreshToken: string) => request("/auth/logout", 200, { refreshToken });
    const digest = (token: string) => createHash("sha256").update(token).digest("hex");

    await request("/auth/me", 401, undefined, login.refreshToken);
    await request("/auth/refresh", 400, {});
    await refresh(login.accessToken, 400);
    const unknown = "rt_" + randomBytes(32).toString("base64url");
    assert.equal((await refresh(unknown, 401)).code, "INVALID_REFRESH_TOKEN");
    assert.deepEqual((await logout(unknown)).data, { loggedOut: true });

    const [{ token_hash: stored }] = await db.query(
      "SELECT token_hash FROM refresh_tokens WHERE token_hash = $1",
      [digest(login.refreshToken)],
    );
    assert.equal(stored, digest(login.refreshToken));
    const { data: persisted } = await refresh(initial.refreshToken);
    assert.equal(persisted.refreshExpiresAt, initial.refreshExpiresAt);
    const { data: rotated } = await refresh(login.refreshToken);
    assert.notEqual(rotated.refreshToken, login.refreshToken);
    assert.notEqual(rotated.accessToken, login.accessToken);
    assert.equal(rotated.refreshExpiresAt, login.refreshExpiresAt);
    assert.deepEqual((await request("/auth/me", 200, undefined, rotated.accessToken)).data, user);

    assert.equal((await refresh(login.refreshToken, 401)).code, "INVALID_REFRESH_TOKEN");
    assert.equal((await refresh(rotated.refreshToken, 401)).code, "INVALID_REFRESH_TOKEN");
    const { data: otherSession } = await refresh(persisted.refreshToken);

    const races = await Promise.all([refresh(otherSession.refreshToken, [200, 401]), refresh(otherSession.refreshToken, [200, 401])]);
    assert.deepEqual(races.map((result) => result.statusCode).sort(), [200, 401]);
    await refresh(races.find((result) => result.statusCode === 200)!.data.refreshToken, 401);

    const { data: expired } = await request("/auth/login", 200, input);
    await db.query(`UPDATE refresh_sessions SET expires_at = now() - interval '1 second'
      WHERE id = (SELECT session_id FROM refresh_tokens WHERE token_hash = $1)`, [digest(expired.refreshToken)]);
    assert.equal((await refresh(expired.refreshToken, 401)).code, "INVALID_REFRESH_TOKEN");

    const { data: active } = await request("/auth/login", 200, input);
    assert.deepEqual((await logout(active.refreshToken)).data, { loggedOut: true });
    assert.deepEqual((await logout(active.refreshToken)).data, { loggedOut: true });
    assert.equal((await refresh(active.refreshToken, 401)).code, "INVALID_REFRESH_TOKEN");
    await request("/auth/me", 200, undefined, active.accessToken);

    const limitedEmail = "limit@test.org";
    const limited = (await request("/auth/register", 201, { ...input, email: limitedEmail })).data;
    await waitFor(() => messages.at(-1)?.to === limitedEmail);
    for (let i = 0; i < 4; i++) {
      await db.query("UPDATE email_verification_tokens SET issued_at = now() - interval '61 seconds' WHERE user_id = $1 AND issued_at > now() - interval '60 seconds'", [limited.id]);
      const before = messages.length;
      await request("/auth/resend-verification", 200, { email: limitedEmail });
      await waitFor(() => messages.length === before + 1);
    }
    const capped = messages.length;
    await db.query("UPDATE email_verification_tokens SET issued_at = now() - interval '61 seconds' WHERE user_id = $1 AND issued_at > now() - interval '60 seconds'", [limited.id]);
    await request("/auth/resend-verification", 200, { email: limitedEmail });
    assert.equal(messages.length, capped, "daily issuance limit must apply");

    rejectMail = true;
    const unavailableEmail = "delivery-down@test.org";
    await request("/auth/register", 201, { ...input, email: unavailableEmail });
    await waitFor(async () => {
      const [job] = await db.query("SELECT status FROM email_jobs WHERE email = $1 AND kind = 'verification'", [unavailableEmail]);
      return job?.status === "failed";
    });
    const [{ email_verified_at: unavailableVerified }] = await db.query("SELECT email_verified_at FROM users WHERE email = $1", [unavailableEmail]);
    assert.equal(unavailableVerified, null);
    assert.deepEqual((await request("/auth/resend-verification", 200, { email: unavailableEmail })).data, accepted);
    assert.notEqual(messages.at(-1)?.to, unavailableEmail);
    rejectMail = false;
    await request("/auth/resend-verification", 200, { email: unavailableEmail });
    await waitFor(() => messages.at(-1)?.to === unavailableEmail);
    await request("/auth/verify-email", 200, { token: lastToken() });
    await request("/auth/login", 200, { ...input, email: unavailableEmail });

    const forgot = (email: string, status = 202) => request("/auth/forgot-password", status, { email });
    const reset = (token: string, newPassword: string, status: number | number[] = 200) =>
      request("/auth/reset-password", status, { token, newPassword });
    const resetMessages = () => messages.filter(({ to, raw }) => to === user.email && raw.includes("Subject: Reset your password"));
    async function mailedReset(count: number) {
      await waitFor(() => resetMessages().length >= count);
      const message = resetMessages()[count - 1];
      assert.equal(message.to, user.email);
      const link = message.raw.replace(/=\r?\n/g, "").replace(/=3D/g, "=");
      const match = /\/reset-password#token=(pr_[A-Za-z0-9_-]{43})/.exec(link);
      assert.ok(match, "missing password reset link");
      return match[1];
    }
    const beforeReset = await Promise.all([1, 2].map(() => request("/auth/login", 200, input)));
    assert.deepEqual((await forgot("not-registered@test.org")).data, accepted);
    assert.deepEqual((await forgot(limitedEmail)).data, accepted);
    assert.deepEqual((await forgot(input.email)).data, accepted);
    const expiredReset = await mailedReset(1);
    const [{ token_hash: resetDigest }] = await db.query("SELECT token_hash FROM password_reset_tokens WHERE user_id = $1", [user.id]);
    assert.equal(resetDigest, digest(expiredReset));
    const newPassword = randomBytes(20).toString("hex");
    await reset(expiredReset, "short", 400);
    await db.query("UPDATE password_reset_tokens SET expires_at = now() - interval '1 second' WHERE token_hash = $1", [resetDigest]);
    assert.equal((await reset(expiredReset, newPassword, 400)).code, "INVALID_RESET_TOKEN");
    await forgot(user.email);
    await delay(100);
    assert.equal(resetMessages().length, 1, "reset mail must be throttled per account");

    const advanceResetCooldown = () => db.query("UPDATE password_reset_tokens SET issued_at = now() - interval '61 seconds' WHERE user_id = $1", [user.id]);
    await advanceResetCooldown();
    rejectMail = true;
    assert.deepEqual((await forgot(user.email)).data, accepted);
    await waitFor(async () => {
      const [result] = await db.query("SELECT invalidated_at FROM password_reset_tokens WHERE user_id = $1 AND token_hash <> $2", [user.id, resetDigest]);
      return Boolean(result?.invalidated_at);
    });
    rejectMail = false;
    await advanceResetCooldown();
    await forgot(user.email);
    const siblingReset = await mailedReset(2);
    await advanceResetCooldown();
    await forgot(user.email);
    const validReset = await mailedReset(3);
    const [resetRace, loginDuringReset, refreshDuringReset] = await Promise.all([
      Promise.all([1, 2].map(() => reset(validReset, newPassword, [200, 400]))),
      request("/auth/login", [200, 401], input),
      refresh(beforeReset[0].data.refreshToken, [200, 401]),
    ]);
    assert.deepEqual(resetRace.map((result) => result.statusCode).sort(), [200, 400]);
    assert.equal((await reset(siblingReset, newPassword, 400)).code, "INVALID_RESET_TOKEN");
    for (const { data } of [...beforeReset, loginDuringReset, refreshDuringReset]) {
      if (!data) continue;
      await request("/auth/me", 401, undefined, data.accessToken);
      await refresh(data.refreshToken, 401);
    }
    await request("/auth/login", 401, input);
    const changedInput = { ...input, password: newPassword };
    const { data: afterReset } = await request("/auth/login", 200, changedInput);

    await advanceResetCooldown();
    await forgot(user.email);
    const pendingReset = await mailedReset(4);
    await advanceResetCooldown();
    await forgot(user.email);
    await delay(100);
    assert.equal(resetMessages().length, 4, "daily reset cap includes failed deliveries");

    const changeBody = { currentPassword: newPassword, newPassword: randomBytes(20).toString("hex") };
    await request("/auth/change-password", 401, changeBody);
    assert.equal((await request("/auth/change-password", 403, { ...changeBody, currentPassword: "wrong" }, afterReset.accessToken)).code, "INVALID_CURRENT_PASSWORD");
    assert.deepEqual((await request("/auth/change-password", 200, changeBody, afterReset.accessToken)).data, { passwordChanged: true });
    await request("/auth/me", 401, undefined, afterReset.accessToken);
    await refresh(afterReset.refreshToken, 401);
    assert.equal((await reset(pendingReset, newPassword, 400)).code, "INVALID_RESET_TOKEN");
    await request("/auth/login", 401, changedInput);

    const finalInput = { ...input, password: changeBody.newPassword };
    const devices = await Promise.all([1, 2].map(() => request("/auth/login", 200, finalInput)));
    await request("/auth/logout-all", 401, {});
    assert.deepEqual((await request("/auth/logout-all", 200, {}, devices[0].data.accessToken)).data, { loggedOut: true });
    for (const { data } of devices) {
      await request("/auth/me", 401, undefined, data.accessToken);
      await refresh(data.refreshToken, 401);
    }
    await request("/auth/login", 200, finalInput);
    await db.query("UPDATE password_recovery_rate_limits SET attempts = 30");
    assert.equal((await forgot("not-registered@test.org", 429)).code, "TOO_MANY_REQUESTS");
    assert.equal((await reset(validReset, newPassword, 429)).code, "TOO_MANY_REQUESTS");

    // Route-specific limits and the global limit share atomic counters across API processes.
    await db.query("UPDATE api_rate_limits SET attempts = 30 WHERE policy = 'auth.login'");
    const loginLimited = await fetch(app.url + "/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(finalInput),
    });
    assert.equal(loginLimited.status, 429);
    assert.equal((await loginLimited.json()).code, "TOO_MANY_REQUESTS");
    assert.ok(Number(loginLimited.headers.get("retry-after")) > 0);

    await db.query("UPDATE api_rate_limits SET attempts = 30 WHERE policy = 'auth.google'");
    assert.equal((await request("/auth/google", 429, googleInput)).code, "TOO_MANY_REQUESTS");

    await db.query("UPDATE api_rate_limits SET attempts = 119 WHERE policy = 'global'");
    const secondApp = await startApp(database, smtpPort);
    try {
      const concurrent = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          fetch((i % 2 ? secondApp.url : app!.url) + "/health"),
        ),
      );
      assert.equal(concurrent.filter((response) => response.status === 200).length, 1);
      assert.equal(concurrent.filter((response) => response.status === 429).length, 9);
      for (const [url, path, token] of [
        [app.url, "/health", ""],
        [secondApp.url, "/auth/me", ""],
        [secondApp.url, "/auth/me", "invalid"],
      ]) {
        const response = await fetch(url + path, {
          headers: token ? { authorization: "Bearer " + token } : {},
        });
        assert.equal(response.status, 429);
        const body = await response.json();
        assert.equal(body.code, "TOO_MANY_REQUESTS");
        assert.equal(body.requestId, response.headers.get("x-request-id"));
        assert.deepEqual(body.details, []);
        assert.equal(body.data, null);
        assert.ok(Number(response.headers.get("retry-after")) > 0);
      }
    } finally {
      await secondApp.close();
    }

    // Probes must not depend on the PostgreSQL-backed global rate limit.
    assert.deepEqual((await request("/health/live", 200)).data, { status: "ok" });
    assert.deepEqual((await request("/health/ready", 200)).data, { status: "ok" });

    await db.query("UPDATE api_rate_limits SET attempts = 0 WHERE policy = 'global'");
    const drainingApp = await startApp(database, smtpPort);
    try {
      const inFlight = fetch(drainingApp.url + "/_test/slow");
      await drainingApp.slowReady;
      const shutdown = drainingApp.shutdown();
      const unready = await fetch(drainingApp.url + "/health/ready");
      assert.equal(unready.status, 503);
      const unreadyBody = await unready.json();
      assert.equal(unreadyBody.code, "NOT_READY");
      assert.equal(unreadyBody.requestId, unready.headers.get("x-request-id"));
      assert.deepEqual((await (await fetch(drainingApp.url + "/health/live")).json()).data, { status: "ok" });
      const completed = await inFlight;
      assert.equal(completed.status, 200);
      assert.deepEqual((await completed.json()).data, { completed: true });
      await shutdown;
    } catch (error) {
      await drainingApp.close();
      throw error;
    }

    const logs = await app.close();
    app = undefined;
    const telemetry = batches.join("\n");
    assert.match(telemetry, /\/auth\/me/);
    for (const value of [input.password, hash, secret, firstToken, secondToken, login.accessToken, login.refreshToken, rotated.refreshToken, active.refreshToken, validReset, pendingReset, newPassword, changeBody.newPassword]) {
      assert.ok(
        !telemetry.includes(value) && !logs.includes(value),
        "Credential found in output",
      );
    }
  },
);
