# Sign-in API

The schemas in `shared/src/contracts/` are the source of truth for every body below. All paths start with `/api`.

## Endpoints

| Request               | Body                                  | Success                         | Errors                                                     |
| --------------------- | ------------------------------------- | ------------------------------- | ---------------------------------------------------------- |
| `POST /auth/register` | `email`, `password`, `name`, `locale` | 201 `AuthResponse` + cookie     | `VALIDATION_FAILED`, `EMAIL_TAKEN`, `RATE_LIMITED`         |
| `POST /auth/login`    | `email`, `password`                   | 200 `AuthResponse` + cookie     | `VALIDATION_FAILED`, `INVALID_CREDENTIALS`, `RATE_LIMITED` |
| `POST /auth/refresh`  | none, uses the cookie                 | 200 `AuthResponse` + new cookie | `REFRESH_INVALID`                                          |
| `POST /auth/logout`   | none, uses the cookie                 | 204, clears the cookie          | none                                                       |
| `GET /auth/me`        | none                                  | 200 `User`                      | `UNAUTHENTICATED`                                          |
| `PATCH /auth/me`      | `locale`                              | 200 `User`                      | `VALIDATION_FAILED`, `UNAUTHENTICATED`                     |

`/auth/me` needs `Authorization: Bearer <accessToken>`. So does every future route, unless its handler is marked `@Public()`.

## Errors

Every error body is an `ErrorResponse`: `{ code }`, or for `VALIDATION_FAILED` also `params.fields`, a list of `{ path, code }`.

| Status | Codes                                                       |
| ------ | ----------------------------------------------------------- |
| 400    | `VALIDATION_FAILED`                                         |
| 401    | `INVALID_CREDENTIALS`, `UNAUTHENTICATED`, `REFRESH_INVALID` |
| 404    | `NOT_FOUND`                                                 |
| 409    | `EMAIL_TAKEN`                                               |
| 429    | `RATE_LIMITED`                                              |
| 500    | `INTERNAL_ERROR`                                            |

- A body that is not valid JSON or is too large returns `VALIDATION_FAILED` with an empty `fields` list.
- `RATE_LIMITED` comes after 10 requests in a minute from one IP address, counted separately for register and login. The `Retry-After` header holds the wait in seconds.
- `GET /health` is the exception: its 503 body is a `HealthResponse`.

## Tokens

- The access token is a JWT that lives 15 minutes. `expiresIn` is in seconds. Keep it in memory only.
- The refresh token travels only in the `refreshToken` cookie: `HttpOnly`, `SameSite=Strict`, `Path=/api/auth`, 30 days, and `Secure` when `NODE_ENV=production`.
- Every refresh replaces the refresh token. Using a replaced token revokes its whole family, so a client must never send two refreshes at the same time.
- Logout revokes only the family of the token in the cookie. An issued access token stays valid until it expires.
- After `REFRESH_INVALID` the only way forward is a new sign-in.

## Running the server

1. Fill in `docker/.env` from `docker/.env.example`. The server refuses to start without a `JWT_ACCESS_SECRET` of at least 32 characters.
2. `npm run dev` from the repository root starts PostgreSQL, applies migrations and runs everything.
3. `npm run seed -w backend` creates or resets the two test accounts. It needs a built `shared`, an applied migration, and refuses to run with `NODE_ENV=production`.

| Email               | Password       | Language |
| ------------------- | -------------- | -------- |
| `olena@example.com` | `gridly-olena` | `uk`     |
| `taras@example.com` | `gridly-taras` | `en`     |

Set `NODE_ENV=production` on a real server, otherwise the cookie is not `Secure`. Behind a reverse proxy, Express must also be told to trust it, or all clients share one rate limit.

## Tests

`npm test -w backend` needs PostgreSQL running and `shared` built. The tests create, migrate and write only to the database in `TEST_DATABASE_URL`, and stop if it is the database from `DATABASE_URL`.
