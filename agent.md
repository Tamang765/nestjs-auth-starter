# Project goal

This is a reusable NestJS API starter for projects that need email and password authentication on native Node HTTP. PostgreSQL stores users. NestJS Observe is optional.

## Extending the API

Group new features into Nest modules. Inject UsersService for user lookups. Keep password hashing, credential checks and JWT issuance in AuthModule. Add schema changes as TypeORM migrations and run them before serving traffic.

Request ID middleware runs first. The global JWT guard then authenticates each protected request and attaches its user. Use @Public() only on intentionally anonymous handlers. The global ValidationPipe checks decorated DTOs and rejects unknown fields. Return explicit response objects so internal fields stay private.

Add a controller to its feature module and import the module into AppModule. Protected handlers inherit authentication automatically. Exercise the route over HTTP with a signed token and assert a 401 without one. Follow the README for local setup and the PostgreSQL integration suite.
