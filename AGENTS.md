# Project goal

This is a reusable NestJS API starter for projects that need email and password authentication on native Node HTTP. PostgreSQL stores users. NestJS Observe is optional.

## Extending the API

Group new features into Nest modules. Inject UsersService for user lookups. Keep password hashing, credential checks and JWT issuance in AuthModule. Add schema changes as TypeORM migrations and run them before serving traffic.

Request ID middleware runs first. The global JWT guard then authenticates each protected request and attaches its user. Use @Public() only on intentionally anonymous handlers. The global ValidationPipe checks decorated DTOs and rejects unknown fields. Return explicit response objects so internal fields stay private.

Add a controller to its feature module and import the module into AppModule. Protected handlers inherit authentication automatically. Exercise the route over HTTP with a signed token and assert a 401 without one. Follow the README for local setup and the PostgreSQL integration suite.

## Adding a feature

1. Start with a flat directory under `src/features/`. Define the module and its injectable service in separate files, register the service as a provider, and add a controller for HTTP routes.
2. Keep the DTOs, entities, types, interfaces, enums, guards, and decorators that a feature uses beside its module. Shared HTTP errors and validation live in `src/common/errors/`, and request ID middleware lives directly in `src/common/`.
3. For a persistent feature, put its repository beside the service and register it privately in the module. Export the service when another module consumes it. Keep queries and database-specific error detection in the repository. Register entities in the database options and add migrations under `src/database/migrations/`.
4. Map known business failures to stable application error codes at the service boundary. The shared exception filter owns the HTTP error shape. Cover the status, code, request ID, and relevant validation details in HTTP tests.

Return the endpoint payload directly from a JSON controller. The global interceptor places it in `data`, and the exception filter formats failures. Follow the [API response contract](docs/api-responses.md).
