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

Set `JWT_SECRET` in `.env` to the generated value. The example database URL matches the local Compose service.

```sh
docker compose up -d --wait
npm run migration:run
npm run dev
```

The API listens at `http://localhost:3000`. The development command recompiles and restarts the server after successful builds. To run the compiled application, use `npm run build` followed by `npm start`.

## Authentication

| Method | Route | Response |
| --- | --- | --- |
| GET | /health | 200 with application liveness |
| POST | /auth/register | 201 with user ID and normalized email, or 409 for a duplicate |
| POST | /auth/login | 200 with accessToken, tokenType, and expiresIn in seconds |
| GET | /auth/me | 200 with the authenticated user's ID and email, or 401 |

Registration and login accept JSON with `email` and `password`. Registration requires 12–128 characters for the password. Validation errors return 400. Send the access token in the Authorization header. Sign in again after 15 minutes.

```sh
curl -H 'Content-Type: application/json' -d '{"email":"dev@example.com","password":"local-example-password"}' http://localhost:3000/auth/register
curl -H 'Content-Type: application/json' -d '{"email":"dev@example.com","password":"local-example-password"}' http://localhost:3000/auth/login
curl -H "Authorization: Bearer $ACCESS_TOKEN" http://localhost:3000/auth/me
```

Set the shell variable `ACCESS_TOKEN` to the login response's `accessToken` before the final command.

## Observe

To enable hosted telemetry, set both `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in `.env` and restart the application. Repeat the login and authenticated profile requests. In the Observe dashboard, select the service `nest-node-auth-starter`, open its HTTP requests, and find `GET /auth/me`. Choose a distinct service ID in the root module when copying the starter. HTTP payload capture, database instrumentation, and log forwarding are disabled. [NestJS Observe SDK](https://docs.nestjs.com/observability/sdk)

## Verify changes

```sh
npm run lint
npm test
```

Tests build the application, create a randomly named database on the PostgreSQL server identified by `DATABASE_URL`, and drop that database after the run. Use a local database role with database creation privileges. The Compose configuration provides one. The suite starts the compiled application twice and sends telemetry to a local collector using test credentials.

See [agent.md](agent.md) for conventions when adding modules, migrations, and protected routes.
