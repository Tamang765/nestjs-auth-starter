# NestJS native HTTP authentication starter

A TypeScript API with NestJS 12, PostgreSQL, and optional NestJS Observe. It runs as native ECMAScript modules. Use explicit `.js` extensions for relative TypeScript imports. The compiler emits decorator metadata for Nest dependency injection and DTO validation.

## Run locally

Use the Node.js version in `.nvmrc`, npm, and Docker Compose.

```sh
nvm use
npm ci
cp .env.example .env
openssl rand -hex 32
```

Set `JWT_SECRET` in `.env` to the generated value. Set `SMTP_USER` and `SMTP_PASSWORD` to your Mailtrap Sandbox SMTP credentials (or another SMTP provider), and set `EMAIL_VERIFICATION_URL` and `PASSWORD_RESET_URL` to your frontend verification and reset screens. The example database URL matches the local Compose service.

```sh
docker compose up -d --wait postgres
npm run migration:run
npm run dev
```

In a second terminal, run `npm run worker:dev` to recompile and restart the worker on changes. The API listens at `http://localhost:3000`. For production, run `npm run build` once, then start the compiled API with `npm start` and the compiled worker with `npm run worker`. See [email worker operations](docs/email-worker.md).

### Run the full stack with Docker

Copy `.env.example` to `.env`, generate and set `JWT_SECRET`, and configure SMTP and link URLs as described above. Then run:

```sh
docker compose up --build -d --wait
docker compose logs -f api worker
```

Compose runs PostgreSQL, applies migrations in a one-shot `migrate` service, and then starts the API and separate email worker. The API is available at `http://localhost:3000`; its health check uses `/health/ready`. Inside Compose, `DATABASE_URL` uses the `postgres` service hostname instead of the localhost value in `.env`. The same `.env` supplies the API and worker; it is excluded from the image build. On an existing stack, `docker compose up --build -d --wait` rebuilds the image and runs migrations before recreating the services. To run migrations manually after a rebuild, use `docker compose run --rm migrate`. Stop the stack with `docker compose down` (omit `-v` to retain PostgreSQL data). This Compose configuration uses local-development database credentials and localhost-bound ports; replace these settings and manage secrets separately for deployment.

## Authentication

| Method | Route                     | Response                                                                                                                                     |
| ------ | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | /health                   | 200 with application liveness (legacy route)                                                                                                 |
| GET    | /health/live              | 200 without checking PostgreSQL                                                                                                              |
| GET    | /health/ready             | 200 when PostgreSQL responds and the instance accepts traffic; 503 `NOT_READY` otherwise                                                     |
| POST   | /auth/register            | 201 with user ID and normalized email, or 409 for a duplicate                                                                                |
| POST   | /auth/verify-email        | 200 after consuming a valid verification token; 400 for an invalid or expired token                                                          |
| POST   | /auth/resend-verification | 200 with a generic acknowledgment, regardless of whether the email exists                                                                    |
| POST   | /auth/login               | 200 with an access token and a refresh token; 403 until the email is verified                                                                |
| POST   | /auth/google              | 200 with the same token pair after verifying a Google ID token; 401 for an invalid token, 409 for an existing email, 503 when not configured |
| POST   | /auth/refresh             | 200 with a new token pair, or 401 for an unknown, expired, revoked, or reused refresh token                                                  |
| POST   | /auth/logout              | 200 with `data.loggedOut: true`; revokes the refresh session if it exists                                                                    |
| POST   | /auth/logout-all          | 200 with `data.loggedOut: true`; requires an access token and revokes all sessions and access tokens                                         |
| POST   | /auth/forgot-password     | 202 with a generic acknowledgment, regardless of whether the email is registered or verified                                                 |
| POST   | /auth/reset-password      | 200 with `data.passwordReset: true`; requires a valid reset token                                                                            |
| POST   | /auth/change-password     | 200 with `data.passwordChanged: true`; requires an access token and the current password                                                     |
| GET    | /auth/me                  | 200 with the authenticated user's ID and email, or 401                                                                                       |

Registration and login accept JSON with `email` and `password`. Registration requires 12–128 characters for the password. Registration emails a 24-hour verification link; the frontend reads its `token` query parameter and submits it to `/auth/verify-email`. Resend accepts `{ "email": "..." }`, with a 60-second cooldown and five emails per account per rolling 24 hours. Refresh and logout accept JSON with `refreshToken` and do not require an access token. Malformed requests return 400. Use the access token in the `Authorization: Bearer` header for protected routes.

### Google sign-in (optional)

Create OAuth client IDs for your web/native clients in Google Cloud, then set `GOOGLE_CLIENT_IDS` to a comma-separated list of those IDs on the API. Your client obtains a **Google ID token** using Google's sign-in SDK and sends it to this API:

```sh
curl -H 'Content-Type: application/json' -d '{"idToken":"GOOGLE_ID_TOKEN"}' http://localhost:3000/auth/google
```

The API checks Google's signature and issuer, expiration, allowed audience, and verified email, then issues its own access and refresh tokens in `data` (just like `/auth/login`). It does not store Google access/refresh tokens or request permission to call Google APIs. With no `GOOGLE_CLIENT_IDS`, the route returns `503 GOOGLE_SIGN_IN_UNAVAILABLE`; all password routes keep working. An invalid token returns `401 INVALID_GOOGLE_TOKEN`. Sign-in creates a verified, passwordless account the first time, identified thereafter by Google's stable subject (`sub`). It never links an existing account by email: an existing email or a changed email for an existing Google subject returns `409 GOOGLE_ACCOUNT_CONFLICT`. Google-only users cannot use password login, change-password, or password recovery; forgot-password still returns its usual generic acknowledgment. Use `/auth/refresh` and `/auth/logout` as usual. Do not log ID tokens, send them in URLs, or confuse them with this API's own JWTs.

Run `npm run migration:run` before deploying Google sign-in; it permits passwordless users and adds a unique Google subject. Rolling back this migration requires resolving Google-only accounts first, because the previous schema requires a password hash.

```sh
curl -H 'Content-Type: application/json' -d '{"email":"dev@example.com","password":"local-example-password"}' http://localhost:3000/auth/register
curl -H 'Content-Type: application/json' -d '{"token":"TOKEN_FROM_EMAIL_LINK"}' http://localhost:3000/auth/verify-email
curl -H 'Content-Type: application/json' -d '{"email":"dev@example.com"}' http://localhost:3000/auth/resend-verification
curl -H 'Content-Type: application/json' -d '{"email":"dev@example.com","password":"local-example-password"}' http://localhost:3000/auth/login
curl -H "Authorization: Bearer $ACCESS_TOKEN" http://localhost:3000/auth/me
curl -H 'Content-Type: application/json' -d "{\"refreshToken\":\"$REFRESH_TOKEN\"}" http://localhost:3000/auth/refresh
curl -H 'Content-Type: application/json' -d "{\"refreshToken\":\"$REFRESH_TOKEN\"}" http://localhost:3000/auth/logout
```

Set `ACCESS_TOKEN` and `REFRESH_TOKEN` from the login response's `data.accessToken` and `data.refreshToken`. After refreshing, replace both tokens before sending another request. Serialize refresh attempts for the same session and don't retry with a token that might already have been used: reuse revokes the session, including its newest refresh token. On `INVALID_REFRESH_TOKEN`, sign in again. Logout does not revoke access JWTs already issued; they remain usable until their own expiry.

SMTP settings are `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, and optional paired `SMTP_USER`/`SMTP_PASSWORD`. Port 465 uses implicit TLS; other ports require STARTTLS by default. `SMTP_REQUIRE_TLS=false` is intended only for a trusted local SMTP test server. Mailtrap Sandbox captures messages for development and does not deliver them to actual inboxes. Use a real delivery provider and an HTTPS `EMAIL_VERIFICATION_URL` in production. The link's token is single-use; the database stores only its SHA-256 digest. Never log or share verification URLs. Registration returns 201 after queueing (503 only if queueing fails); SMTP failures happen in the worker and leave the user unverified. After restoring SMTP, request a resend. Resend deliberately returns the same response even if delivery fails or the address is unknown. Accounts created before this migration are marked verified; new accounts are not.

### Password recovery

1. `POST /auth/forgot-password` with `{ "email": "dev@example.com" }`. A `202` confirms queueing, not delivery. Only verified accounts receive an email; the separate worker delivers it. If a message doesn't arrive, retry after the cooldown.
2. The reset screen reads `token` from the `#token=…` URL fragment, removes the fragment from browser history, and submits `{ "token": "…", "newPassword": "…" }` as JSON to `POST /auth/reset-password`. The link expires after 20 minutes. Only the API submission consumes it; opening the link doesn't. Don't log the token or include it in analytics.
3. After reset, sign in with the new password. Reset and signed-in password change invalidate all outstanding reset links, access tokens, and refresh sessions. To change a known password, send `{ "currentPassword": "…", "newPassword": "…" }` to `POST /auth/change-password` with a bearer access token. To sign out everywhere without changing the password, call `POST /auth/logout-all` with a bearer access token.

Recovery sends at most five emails per account per rolling 24 hours, with a 60-second cooldown between attempts. Forgot and reset also have separate 15-minute connection-IP limits (20 and 30 requests, respectively), shared across app instances through PostgreSQL. An exceeded IP limit returns `429`. The API does not trust forwarded IP headers. If deployed behind a reverse proxy, configure per-client throttling at the edge and account for the app seeing the proxy address.

### API rate limiting

Every HTTP endpoint except `/health/live` and `/health/ready`, including the legacy `/health` and protected routes with missing or invalid tokens, has a shared per-connection-IP limit of 120 requests per fixed minute. Set `RATE_LIMIT_REQUESTS_PER_MINUTE` to a positive integer to change it. Auth endpoints have additional per-IP limits over 15 minutes: register 20, verify-email 30, resend-verification 20, login 30, and refresh 60. The existing forgot/reset-password limits (20/30 per 15 minutes) remain in force alongside the global limit. Limits apply before authentication and expensive endpoint work; successful and failed attempts both count. A denied request returns `429 TOO_MANY_REQUESTS` in the standard response envelope with a `Retry-After` header in seconds. PostgreSQL makes counters consistent across API instances. Run migrations before starting the updated API, and periodically prune old counters with `DELETE FROM api_rate_limits WHERE window_start < now() - interval '1 day'`. The API uses the socket address, not `X-Forwarded-For`; behind a proxy, apply per-client limits at the edge and consider that all clients may share the proxy's API-side limit. Use the exempt probe endpoints for orchestrator checks.

### Shutdown and orchestration

Point the orchestrator's liveness probe at `GET /health/live` and readiness probe at `GET /health/ready`. Readiness checks PostgreSQL with a one-second deadline and returns the standard error envelope with `NOT_READY` on failure. Liveness intentionally does not query dependencies. On `SIGTERM` or `SIGINT`, readiness changes to 503 immediately; the API waits `SHUTDOWN_PROPAGATION_MS` (default 1000 ms) for routing updates, then stops accepting connections and drains active HTTP responses for up to `SHUTDOWN_DRAIN_MS` (default 10000 ms) before closing Nest and its PostgreSQL pool. Exceeding the drain deadline closes remaining connections. Set the orchestrator termination grace period longer than the sum of these delays plus cleanup time. The separate email worker completes its current job before closing its application context.

`ACCESS_TOKEN_TTL_SECONDS` defaults to `900` (15 minutes) and is reported as `data.expiresIn`. `REFRESH_TOKEN_TTL_SECONDS` defaults to `2592000` (30 days) and determines the session's fixed `data.refreshExpiresAt` timestamp. Rotation doesn't extend that deadline. Both settings accept positive integers in seconds.

Run `npm run migration:run` before deploying the updated API and worker. PostgreSQL stores only refresh-token hashes, including consumed hashes for reuse detection. Schedule periodic `DELETE FROM refresh_sessions WHERE expires_at <= now()` and `DELETE FROM email_verification_tokens WHERE expires_at <= now()` to remove expired sessions and verification tokens. Prune terminal email jobs as described in [email worker operations](docs/email-worker.md). Use HTTPS outside local development, store refresh tokens in secure client storage, and never log them.

After upgrading, pre-upgrade access JWTs are rejected; clients can use existing refresh tokens to get a new pair. Finish upgrading all API instances before relying on automatic revocation. Keep reset issuance records for the full 24-hour rate-limit window. Periodically prune them with `DELETE FROM password_reset_tokens WHERE issued_at < now() - interval '1 day' AND expires_at <= now()` and prune old buckets with `DELETE FROM password_recovery_rate_limits WHERE window_start < now() - interval '1 hour'`.

## Observe

To enable hosted telemetry, set both `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in `.env` and restart the application. Repeat the login and authenticated profile requests. In the Observe dashboard, select the service `nest-node-auth-starter`, open its HTTP requests, and find `GET /auth/me`. Choose a distinct service ID in the root module when copying the starter. HTTP payload capture, database instrumentation, and log forwarding are disabled. [NestJS Observe SDK](https://docs.nestjs.com/observability/sdk)

## Request logging

The first HTTP middleware assigns a server-generated `X-Request-Id` and logs each completed request once: method, path (without query parameters), status, request ID, and duration in milliseconds. This includes guard rejections (401/429), unknown routes (404), and CORS preflights. Aborted connections log as 499. Successful responses use the normal log level, 4xx responses use warn, and 5xx responses use error. It never logs request or response bodies, headers, or credentials. The global exception filter maps rejected async handlers and unexpected failures to the standard error envelope and hides internal error details. Async middleware must forward failures with `next(error)` rather than leave rejected promises unhandled. Observe log forwarding remains disabled.

## HTTP security and imports

Helmet sets security response headers. Set `CORS_ORIGINS` to a comma-separated list of exact HTTP(S) browser origins, such as `https://app.example.com,http://localhost:5173`; unset means no cross-origin browser access. Preflights return 204 before route guards and do not use the JSON response envelope. CORS does not replace authentication. Compression is enabled for eligible non-authentication responses; `/auth/*` responses are not compressed to avoid compression side channels involving tokens. The existing PostgreSQL-backed guard remains the only application rate limiter; it uses socket IPs rather than untrusted forwarded headers, so apply per-client limits at a trusted edge behind a proxy. Helmet, compression, and the Node adapter's CORS dependency are MIT licensed.

Use `#app/...` for cross-feature imports (for example, `#app/common/errors/application.error`). The package import map resolves these paths to `dist/*.js` in Node; TypeScript resolves them back to `src/` while compiling. Keep relative `.js` imports for files within a feature. The API and email worker use the same import map; run `npm run build` before executing compiled entry points.

## Verify changes

```sh
npm run lint
npm test
```

Tests build the application, create a randomly named database on the PostgreSQL server identified by `DATABASE_URL`, and drop that database after the run. Use a local database role with database creation privileges. The Compose configuration provides one. The suite starts the compiled application twice and sends telemetry to a local collector using test credentials.

See [agent.md](agent.md) for conventions when adding modules, migrations, and protected routes.

## Feature structure

Each Nest feature lives in a flat directory under `src/features/`. Start with a module and an injectable service. Add a controller for HTTP routes and place DTOs, entities, repositories, guards, and types beside the module as the feature needs them. Controllers call services; services own business decisions and call feature-private repositories for database work. Export a service, not its repository, when another feature needs it. For example, `health/` contains just its module, controller, and service.

Registration flows from `AuthController` to `AuthService`, which hashes the password and calls `UsersService`. The users service delegates the insert to `UsersRepository`. That repository owns the TypeORM queries and recognizes the database's email uniqueness violation, including during concurrent requests. Database configuration and migrations live in `src/database/`.

`RateLimitModule` owns its repository and global guard and is imported before `AuthModule`, so limits also apply to unauthenticated requests. `AuthModule` owns the global JWT guard and imports `UsersModule` for lookups. Shared HTTP response, error, and request-ID concerns remain in `src/common/`.

## API responses

Every JSON response uses the same six fields. Read the endpoint payload from `data`, use `code` to identify errors, and match `requestId` to the `X-Request-Id` header. See the [API response contract and examples](docs/api-responses.md).
