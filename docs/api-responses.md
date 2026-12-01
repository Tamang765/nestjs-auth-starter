# API response contract

Every JSON response from the starter has these six required top-level fields. The HTTP status identifies the outcome and the response header `X-Request-Id` identifies the request.

| Field        | Type                     | Meaning                                                                                |
| ------------ | ------------------------ | -------------------------------------------------------------------------------------- |
| `statusCode` | number                   | Matches the HTTP response status.                                                      |
| `code`       | string                   | `OK` on success, or a stable error code from the table below.                          |
| `message`    | string                   | HTTP status text on success, or a human-readable explanation on failure.               |
| `requestId`  | string                   | Matches the value in the `X-Request-Id` response header.                               |
| `data`       | endpoint payload or null | Contains the result on success and is null on failure.                                 |
| `details`    | string array             | Contains validation messages for invalid DTOs. All other responses use an empty array. |

Clients upgrading from the previous format should read successful response fields under `data`. For example, extract the bearer token from `data.accessToken` after login.

## Examples

### GET /health

```json
{
  "statusCode": 200,
  "code": "OK",
  "message": "OK",
  "requestId": "cefbc709-893c-4987-9137-7a5950346329",
  "data": {
    "status": "ok"
  },
  "details": []
}
```

`GET /health/live` returns the same payload without checking dependencies. `GET /health/ready` returns it only while PostgreSQL is reachable and the instance is not draining; otherwise it returns 503 with `code: "NOT_READY"`, `data: null`, and an empty `details` array. Both probe routes bypass the database-backed rate limit. The legacy `/health` route retains its existing behavior.

### POST /auth/register

```json
{
  "statusCode": 201,
  "code": "OK",
  "message": "Created",
  "requestId": "4f04e374-d048-4912-9101-815dd06ec058",
  "data": {
    "id": "be84c770-9272-4679-9334-1bdca8f4440c",
    "email": "dev@example.com"
  },
  "details": []
}
```

### POST /auth/login, POST /auth/google, and POST /auth/refresh

```json
{
  "statusCode": 200,
  "code": "OK",
  "message": "OK",
  "requestId": "69f9b883-078e-4c17-a0dd-eb4e1cf93f04",
  "data": {
    "accessToken": "<signed JWT>",
    "tokenType": "Bearer",
    "expiresIn": 900,
    "refreshToken": "<opaque refresh token>",
    "refreshExpiresAt": "2027-01-01T12:00:00.000Z"
  },
  "details": []
}
```

`expiresIn` is the access token lifetime in seconds. `refreshExpiresAt` is the fixed session deadline in UTC. `POST /auth/logout` returns the same response envelope with `data: { "loggedOut": true }`.

### GET /auth/me

```json
{
  "statusCode": 200,
  "code": "OK",
  "message": "OK",
  "requestId": "13a50219-387f-42a6-a42c-01438fc53d93",
  "data": {
    "id": "be84c770-9272-4679-9334-1bdca8f4440c",
    "email": "dev@example.com"
  },
  "details": []
}
```

### POST /auth/register with an invalid email

```json
{
  "statusCode": 400,
  "code": "VALIDATION_FAILED",
  "message": "Request validation failed",
  "requestId": "4ea076dc-d302-4ebe-be6d-f9ea085a5e1e",
  "data": null,
  "details": ["email must be an email"]
}
```

## Password recovery and session controls

These responses use the same envelope as the examples above.

| Endpoint                     | Status | `data`                                                                       |
| ---------------------------- | ------ | ---------------------------------------------------------------------------- |
| `POST /auth/forgot-password` | 202    | `{ "accepted": true }` regardless of account eligibility or delivery outcome |
| `POST /auth/reset-password`  | 200    | `{ "passwordReset": true }`                                                  |
| `POST /auth/change-password` | 200    | `{ "passwordChanged": true }`                                                |
| `POST /auth/logout-all`      | 200    | `{ "loggedOut": true }`                                                      |

## Error codes

| Code                         | HTTP status                    | Meaning                                                                                                              |
| ---------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `VALIDATION_FAILED`          | 400                            | A request DTO failed validation. See `details` for the reasons.                                                      |
| `INVALID_CREDENTIALS`        | 401                            | The email and password did not authenticate a user.                                                                  |
| `INVALID_GOOGLE_TOKEN`       | 401                            | The Google ID token could not be authenticated or lacks a verified email.                                            |
| `GOOGLE_ACCOUNT_CONFLICT`    | 409                            | The email belongs to another account, or the Google identity's email changed. Accounts are not linked automatically. |
| `GOOGLE_SIGN_IN_UNAVAILABLE` | 503                            | Google sign-in is not configured with accepted client IDs.                                                           |
| `PASSWORD_UNAVAILABLE`       | 403                            | The signed-in Google-only account has no password to change.                                                         |
| `INVALID_REFRESH_TOKEN`      | 401                            | The refresh token is unknown, expired, revoked, or has already been used.                                            |
| `UNAUTHORIZED`               | 401                            | A protected endpoint requires a valid, unrevoked bearer token for an existing user.                                  |
| `INVALID_RESET_TOKEN`        | 400                            | The password reset token is unknown, expired, or no longer usable.                                                   |
| `INVALID_CURRENT_PASSWORD`   | 403                            | The current password provided for a signed-in password change was incorrect.                                         |
| `TOO_MANY_REQUESTS`          | 429                            | An API-wide or auth-specific rate limit was reached. Check the `Retry-After` response header (seconds).              |
| `NOT_FOUND`                  | 404                            | The requested route or resource could not be found.                                                                  |
| `EMAIL_ALREADY_REGISTERED`   | 409                            | The normalized email is already registered.                                                                          |
| `INTERNAL_SERVER_ERROR`      | 500                            | The server encountered an unexpected failure.                                                                        |
| `HTTP_ERROR`                 | Status from the HTTP exception | A framework HTTP error has no more specific application code.                                                        |
