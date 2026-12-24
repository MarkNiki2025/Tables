# Implementation Plan: Milestone 1, Sign-in and Languages

Status: **approved by Mark on 2026-12-24**. Base: `main` at `0df5381`.
Read `CLAUDE.md` first. If this plan and `CLAUDE.md` disagree, stop and ask Mark.

## 1. Goals

- A user can register, sign in, stay signed in after a reload, and sign out.
- Authentication uses a JWT access token and a rotating refresh token.
- The whole UI works in Ukrainian and English, and the choice is remembered.

Out of scope: sheets, roles, invitations, Socket.IO, email confirmation, password reset, the Dialog, Menu, Tooltip and Toast components.

## 2. Order of work

| Stage          | Owner          | Starts when             | Branch                                |
| -------------- | -------------- | ----------------------- | ------------------------------------- |
| 0. Foundation  | Lead           | Mark approves this plan | `feat/auth` from `main`               |
| 1A. Backend    | Backend agent  | Stage 0 is committed    | `feat/auth-backend` from `feat/auth`  |
| 1B. Frontend   | Frontend agent | Stage 0 is committed    | `feat/auth-frontend` from `feat/auth` |
| 2. Integration | Lead           | 1A and 1B are verified  | `feat/auth`                           |

1A and 1B run in parallel and do not depend on each other. The lead is the coordinating planning thread.

## 3. API contract

Defined once in `shared/src/contracts/` as Zod schemas with inferred types. All paths start with `/api`.

| Request               | Body                                  | Success                         | Errors                                                     |
| --------------------- | ------------------------------------- | ------------------------------- | ---------------------------------------------------------- |
| `POST /auth/register` | `email`, `password`, `name`, `locale` | 201 `AuthResponse` + cookie     | `VALIDATION_FAILED`, `EMAIL_TAKEN`, `RATE_LIMITED`         |
| `POST /auth/login`    | `email`, `password`                   | 200 `AuthResponse` + cookie     | `VALIDATION_FAILED`, `INVALID_CREDENTIALS`, `RATE_LIMITED` |
| `POST /auth/refresh`  | none, uses the cookie                 | 200 `AuthResponse` + new cookie | `REFRESH_INVALID`                                          |
| `POST /auth/logout`   | none, uses the cookie                 | 204, clears the cookie          | none                                                       |
| `GET /auth/me`        | none                                  | 200 `User`                      | `UNAUTHENTICATED`                                          |
| `PATCH /auth/me`      | `locale`                              | 200 `User`                      | `VALIDATION_FAILED`, `UNAUTHENTICATED`                     |

`GET /health` keeps its current contract, including the 503 body.

```
User          { id, email, name, locale: "uk" | "en" }
AuthResponse  { accessToken, expiresIn, user }        expiresIn in seconds
ErrorResponse { code, params? }
```

- Field rules: `email` trimmed and lowercased; `password` 8 to 128 characters; `name` trimmed, 1 to 80 characters.
- Statuses: `VALIDATION_FAILED` 400, `INVALID_CREDENTIALS` / `UNAUTHENTICATED` / `REFRESH_INVALID` 401, `NOT_FOUND` 404, `EMAIL_TAKEN` 409, `RATE_LIMITED` 429, `INTERNAL_ERROR` 500.
- `VALIDATION_FAILED` returns `params.fields`: a list of `{ path, code }`.

## 4. Token flow

|                 | Access token            | Refresh token                                                                   |
| --------------- | ----------------------- | ------------------------------------------------------------------------------- |
| Format          | JWT, HS256, claim `sub` | random 256-bit value                                                            |
| Lifetime        | 15 minutes              | 30 days                                                                         |
| Browser storage | memory only             | cookie: `HttpOnly`, `SameSite=Strict`, `Path=/api/auth`, `Secure` in production |
| Server storage  | none                    | SHA-256 hash                                                                    |
| Sent as         | `Authorization: Bearer` | automatically, only to `/api/auth`                                              |

1. Register and login return the access token and set the cookie.
2. On page load the frontend calls `/auth/refresh` to restore the sign-in.
3. On `UNAUTHENTICATED` the frontend refreshes once and repeats the request once. Refresh runs inside `navigator.locks`, so tabs never refresh at the same time.
4. Every refresh replaces the refresh token. Using a replaced token revokes its whole family and requires a new sign-in. The same happens in the rare case when the browser loses the refresh response.
5. Logout revokes the token family. An access token already issued stays valid for up to 15 minutes.

## 5. Stage 0: Foundation

- [x] `shared/src/contracts/`: `auth.ts`, `user.ts`, `errors.ts`, exports and tests.
- [x] Install all dependencies of both workstreams, so `package-lock.json` changes once.
  - Backend: `@nestjs/jwt`, `cookie-parser`, `@nestjs/throttler`; dev: `@types/cookie-parser`, `@types/express`.
  - Frontend: `i18next`, `react-i18next`, `react-router`; dev: `@testing-library/react`, `@testing-library/dom`, `@testing-library/user-event`, `jsdom`.
- [x] Raise the minimum Node version to match these packages.
- [x] `JWT_ACCESS_SECRET` and `TEST_DATABASE_URL` in `.env.example` and in the local `.env`.
- [x] Ignore `.worktrees/` in Git, ESLint and Prettier.
- [x] `CLAUDE.md`: JWT and refresh token rules, the entity API rules from section 7, new commands.

Done when type check, lint, build and tests pass, and the commit is the base for both branches.

## 6. Stage 1A: Backend

Files: `backend/**`, `docs/api/auth.md`.

- [x] Prisma models and the first migration:
  - `User`: `id`, `email` (unique), `name`, `passwordHash`, `locale`, `createdAt`.
  - `RefreshToken`: `id`, `userId`, `familyId`, `tokenHash` (unique), `expiresAt`, `replacedAt`, `revokedAt`, `createdAt`.
- [x] Validate the new variables at startup and update the existing `env` and `health` tests.
- [x] Separate test database, migrated before the tests. Tests must never write to the development database.
- [x] `src/common/`: Zod pipe, exception filter that returns `ErrorResponse` and keeps the health 503 body, `@Public()`, `@CurrentUser()`.
- [x] `src/modules/auth/`: controller, service, token service, password hashing with `scrypt` from `node:crypto`.
- [x] Global access token guard. Every route is closed unless marked `@Public()`.
- [x] Limit register and login to 10 requests a minute per IP address.
- [x] Seed with two test accounts.
- [x] `docs/api/auth.md`: endpoints, cookie behaviour, how to run and seed.

Acceptance:

- Tests on real PostgreSQL cover every endpoint and every error in section 3.
- Rotation, reuse of a replaced token, expiry and logout are tested, including two simultaneous refreshes with one token: at most one succeeds.
- Unknown email and wrong password return the same response, and both run a password hash.
- Passwords, tokens and hashes never appear in responses (except the access token) or logs.

## 7. Stage 1B: Frontend

Files: `frontend/**`.

- [x] `src/entities/http.ts`: the only HTTP client, with the in-memory access token, refresh and retry. It imports no entity.
- [x] `src/entities/user/`: auth and profile requests, types and TanStack Query hooks. Move `entities/health` to the same client.
- [x] `src/features/auth/`: login and register forms. `src/features/locale/`: language switch.
- [x] `src/app/`: routes, providers, route guard.
- [x] Pages: `/login`, `/register`, `/` (protected, empty "My sheets" with sign-out), `/status` (the current status page).
- [x] `src/i18n/`: `uk` and `en` texts for all pages and all error codes.
- [x] Language: saved in the profile when signed in, in `localStorage` for guests. Sign-in applies the profile language.

Entity rules: each entity owns its API requests, types and hooks. Entities contain no React components, use only the client from `entities/http.ts`, and follow `pages → features → entities`. There is no top-level `api/` folder. The health 503 body is a `HealthResponse`, so the client lets `entities/health` read it as a valid answer.

Work without the backend: tests stub `fetch` and build every response through the shared schemas.

Acceptance:

- Tests cover both forms, field errors, server errors, session restore, refresh and retry, failed refresh, the route guard and language switching.
- Several requests that fail with `UNAUTHENTICATED` at once cause one refresh.
- `uk` and `en` have identical keys, and no UI text is hardcoded.
- Forms work with the keyboard, and errors are announced to screen readers.
- The access token is never written to browser storage.

## 8. Working in parallel

- Each agent works in its own Git worktree: `.worktrees/backend` and `.worktrees/frontend`, each with its own `npm install` and `.env`.
- Only the backend agent uses PostgreSQL. It sets `PORT` to a free port. The frontend agent does not start the backend or the database: it tests with `npm run build:shared`, then `npm test -w frontend`, because the root `npm test` starts PostgreSQL.
- An agent edits only the files listed in its stage. `shared/`, root files, `CLAUDE.md` and this plan are frozen after stage 0.
- If the contract, database schema, dependencies or architecture need to change, stop and ask Mark. The lead applies the approved change to `feat/auth`, and both branches take it from there.
- Commit locally in small steps, with English messages and no Claude attribution. Do not push.
- `spannercg sync` runs only in the main folder after merges, because both worktrees share one graph.
- Before handing over, run type check, lint, build and your tests, and report the real results.

## 9. Stage 2: Integration

- [x] Merge `feat/auth-backend`, then `feat/auth-frontend` into `feat/auth`.
- [x] Run type check, lint, build and all tests from a clean install.
- [x] Check in a browser: register, reload, switch language, sign out, sign in, two tabs, an expired access token.
- [x] Update `README.md` with test accounts and the token decision.
- [x] Remove the worktrees, run `spannercg sync`, report to Mark.

Merging `feat/auth` into `main` and pushing need Mark's word.

## 10. Decisions to approve

1. The shared HTTP client lives in `frontend/src/entities/http.ts`: infrastructure that every entity uses.
2. New dependencies beyond the agreed stack: `@nestjs/jwt`, `cookie-parser`, `@nestjs/throttler`, and the frontend test tools.
3. The `Session` entity in the architecture becomes `RefreshToken`.
4. `EMAIL_TAKEN` reveals that an email is registered. Hiding it would require email confirmation.
5. During parallel work `spannercg sync` runs after merges in the main folder, not after every commit in a worktree.
