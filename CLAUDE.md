# Gridly

Collaborative spreadsheets, a small Google Sheets analogue: formulas, simultaneous editing, version history, Ukrainian and English UI.
This is a graded training project built from a written spec. If time runs short, the priority is formulas, then synchronization, then the grid.

Full architecture document (in Ukrainian): https://claude.ai/artifact/5xGHBugoUN7Tuoi3ajKExj
If it contradicts this file, do not guess. Ask Mark.

## How we work

- Talk to Mark in Ukrainian. Write this file and every other file kept as working context for Claude in English.
- Mark makes the final decisions.
- **Never without Mark's approval:** start a new feature, add a dependency, change the directory structure, the database schema or an accepted decision, or refactor beyond the task.
- If Mark's proposal has a weakness, say so and suggest an alternative. Do not agree automatically.
- One logical feature at a time. Do not start the next until the current one is verified.
- **Commit only after Mark confirms it.** Finish the work and the checks, leave the changes uncommitted, report what changed and ask. Approval of a plan is not approval of a commit.
- After every commit run `spannercg sync` from the repository root. To look up code, start with `spannercg explore "<symbols or question>"`.
- Commits carry no `Co-Authored-By` or other Claude attribution.

Process for every feature:

1. Analyse the spec requirements and the related code.
2. Identify the changes to architecture, database and API.
3. Propose a plan. If a library is needed, compare the options: benefit, drawbacks, license, impact.
4. **Wait for approval.**
5. Implement the feature and its tests.
6. Run type check, lint and tests, and fix the failures.
7. Report briefly: what was done, what was verified, which trade-offs remain.
8. **Wait for Mark to confirm, then commit.**

## Stack

| Part | Technologies |
| --- | --- |
| Language | TypeScript 6.0, `strict` |
| Backend | NestJS 12 on the Express adapter, Socket.IO, Zod, Nodemailer |
| Database | PostgreSQL, Prisma 7 |
| Frontend | React 19, Vite, Tailwind CSS 4, TanStack Query, TanStack Virtual, React Router, i18next |
| Formulas | Our own engine in `shared`, no formula library |
| Tests | Vitest, Playwright |
| Environment | npm workspaces, Docker Compose (PostgreSQL) |

Do not upgrade these without discussion:

- **Prisma 7**: Mark's decision, not 8.
- **TypeScript 6.0**: `typescript-eslint` does not support 7 yet.

## Structure

```
shared/src/
  document/     sheet model, operations, index shifting
  formula/      tokens, references, locales, limits
  calc/         our formula engine
  csv/          CSV reader and writer
  contracts/    Zod schemas for requests, events and errors
backend/
  prisma/       schema, migrations, seed
  src/main.ts        entry point
  src/app.ts         creates the application, also used by tests
  src/app.module.ts  root module
  test/         helpers and setup for tests on the test database
  src/api/      modules that accept client requests: auth, sheets, sharing, operations, realtime, history, csv, health
  src/internal/ modules only other modules use: access, mail
  src/common/   guards, pipes, filters, decorators
  src/infra/    configuration, PrismaService, logging
frontend/src/
  app/          providers; routes/ holds the router, routes/components/ the route table, layout and access gate
  pages/        sheet list, editor, import, sign-in
  features/     auth, locale, theme, sheet, history, sharing, csv
  entities/     entity types, requests and hooks; entities/sheet also holds the open sheet; http.ts is the shared HTTP client
  components/   Header, Button, Input, Dialog, Menu, Tooltip, Toast
  i18n/         uk, en
e2e/            Playwright
docker/         .env, Compose, Dockerfiles for backend and frontend, nginx.conf
docs/
```

Create a folder when there is code for it. Do not add empty placeholders.

## Architecture rules

**Boundaries**
- `shared` does not import React, NestJS, Prisma, Node APIs or browser APIs. Code goes there only if both backend and frontend need it. It must never contain secrets.
- `entities` **contains no React components**: only types, API requests and TanStack Query hooks. The one exception is `entities/sheet`, which also holds the open sheet: `store/` (contents and the edit queue), `connection/` (live connection, presence), `calc/` (the worker and its values) and `cell/` (addresses, displayed values). `entities` never imports features or pages.
- All API requests, their types and TanStack Query hooks live in `entities`. Each entity owns its own (`entities/user`, `entities/sheet`, `entities/member`). All of them use the one HTTP client in `entities/http.ts`, which imports no entity. There is no top-level `api/` folder.
- `components` holds reusable UI with no business logic. It knows nothing about sheets or entities and never imports features or pages.
- `features/<feature>/` holds what belongs to one business feature, even if only one page uses it now: `components/`, `hooks/` and `services/`, created when needed. `services/` holds feature logic that does not talk to the server. `features/sheet` also has `grid/` (selection, cell editing, clipboard, filling, formula hints) and `utils/` (colour classes, scrolling to a cell). Move a part to `components` only when several features really reuse it.
- Each page has its own folder: `pages/<page>/<Page>Page.tsx`, with `components/` and `hooks/` beside it for parts that belong to that page alone and to no feature. Create those two only when needed. Nothing outside the folder imports them.
- Routing uses the React Router data router (`createBrowserRouter`) and lives in `app/routes/`. Import from `react-router`; `RouterProvider` comes from `react-router/dom`. Server data stays in TanStack Query, not in route loaders.
- Frontend dependencies go one way: `pages` → `features` → `components`. Pages and features may use `entities`; `components` may not. A feature does not import another feature's internals.
- Each folder in `backend/src/api/` has one module, one controller and one service: `<name>.module.ts`, `<name>.controller.ts`, `<name>.service.ts`. Do not add a second service to it. `realtime` has a gateway instead of a controller. Helpers go in `utils/`, tests in `tests/`.
- A module that accepts no client requests, such as `access` or `mail`, lives in `backend/src/internal/`. It has a module and a service but no controller. If it gets an endpoint, it moves to `api/`.
- `dto/` in that folder has one file per request or response body. A DTO only renames the schema and type from `shared/contracts`; it never redefines fields. Controllers and services import DTOs, not the contracts.
- On the backend a controller or gateway accepts the request, a service applies the rules, and the service calls `PrismaService`. There is no repository layer.

**Sources of truth**
- The server is authoritative: it checks permissions, resolves conflicts, numbers and stores operations.
- Store the entered content and formulas. Never store computed values in the database.
- The browser computes formulas in a Web Worker. The server computes only for CSV export, in `worker_threads` with a timeout.
- We write the formula engine ourselves and keep it simple (Mark's decision). It only computes and holds no undo or clipboard.

**Operations and synchronization**
- Every change to a sheet's content goes through an operation. There is no other write path. Creating, renaming and deleting a sheet are not operations (Mark's decision).
- An operation carries a unique client id and a base version. Sending it again does not apply it twice.
- Applying operations and shifting references are implemented once, in `shared`.
- In a cell conflict, the edit the server accepted first wins. The second author sees a notice and can restore their value.
- Cell content and cell format are checked for conflicts separately. In a range edit only the conflicting cells are rejected.
- Undo reverts only the user's own actions and skips cells another user has since changed.
- One user action is one version. Restoring creates a new version, and the operation log is never modified.
- Cursors are never stored in the database.

**Frontend state**
- Lists, members, history: TanStack Query.
- Open sheet: the store in `entities/sheet/store`. Do not put cells into TanStack Query.
- Dialogs and fields: React state.
- A cell subscribes only to its own address through `useSyncExternalStore`.

## Formulas

- Canonical form in the database: English names, `,` between arguments, `.` in numbers. Translate only at the user boundary: `=SUM(1,5;A2)` in Ukrainian is stored as `=SUM(1.5,A2)`.
- Functions: `SUM`, `AVG`, `MIN`, `MAX`, `COUNT`, `IF`, `ROUND`, `CONCAT`.
- Errors are values and propagate: `#DIV/0!`, `#REF!`, `#NAME?`, `#VALUE!`, `#CYCLE!`.
- Disputed cases follow Google Sheets: `=-2^2` is 4.
- Content that starts with `'` is text without that first apostrophe: `'=1+1` shows `=1+1`.
- Check limits **before** computing: 2,000 characters, 64 nesting levels, ranges inside the sheet, 5 seconds of computation.
- Sheet size: 1,000 rows initially, up to 100,000 after adding more, 26 columns, up to 260,000 filled cells.

## Code

- No `any`. Use `unknown` for unknown data and parse it with Zod. Infer types from schemas instead of duplicating them.
- Everything that arrives over HTTP or Socket.IO is validated by a Zod schema from `shared/contracts`.
- Errors carry a code and parameters, not ready-made text, for example `FORMULA_TOO_LONG`. The frontend translates them.
- All UI text goes through i18next, in both languages at once. `Intl` formats numbers and dates.
- Style with Tailwind utility classes in the markup. Colors come from the theme in `frontend/src/index.css`, where each has a light and a dark value; add a color there, not in a component. No CSS files per component, no `@apply`.
- We write dialogs, menus, tooltips and toasts ourselves: keyboard control, correct focus, ARIA roles.
- Do not write comments in code. Make names and structure clear instead, and put reasons in the commit message or docs. The only exceptions are directives a tool needs to work (ESLint, TypeScript) and legally required license text.
- Imports from another folder use an alias: `@app/`, `@pages/`, `@features/`, `@entities/`, `@components/`, `@i18n/` in `frontend` (`@/` for files directly in `src`); `#api/`, `#internal/`, `#common/`, `#infra/`, `#generated/`, `#test/` in `backend`. Files in the same folder or below use `./`. ESLint rejects `../` there. `shared` has no alias and is imported as `@gridly/shared`.
- Backend aliases are Node subpath imports in `backend/package.json`: types come from `src`, running code from `dist`.
- Add an abstraction when there is a second real use for it.

## Database

- Change the schema only through Prisma migrations. Never edit an applied migration.
- A sheet row is one `SheetRow` record with its cells in JSON. Do not store empty rows.
- An operation runs in one transaction with the sheet locked. Broadcast to other clients only after the commit.
- Raw SQL is allowed only in the `operations` module, for locking, bulk shifting, bulk row writes, counting filled cells and the version list, and only with parameters. The one exception is `SELECT 1` in the `health` module.
- Store refresh, invitation and share link tokens as hashes.

## Sign-in

- A JWT access token (HS256, claim `sub`, 15 minutes) is sent as `Authorization: Bearer`. The browser keeps it in memory only, never in browser storage.
- The refresh token is a random 256-bit value that lives 30 days in a cookie: `HttpOnly`, `SameSite=Strict`, `Path=/api/auth`, `Secure` in production. The `RefreshToken` table stores its SHA-256 hash.
- Every refresh replaces the refresh token. Using a replaced one revokes its whole family. Logout revokes the family, and an issued access token stays valid until it expires.
- The browser refreshes inside `navigator.locks`, so tabs never refresh at the same time.
- Behind a proxy `TRUSTED_PROXY_HOPS` must equal the number of proxies, or the sign-in limit counts all visitors as one. Compose sets it to 1 for nginx.
- Every backend route requires an access token unless it is marked `@Public()`.

## Permissions and security

- The server checks the role (Owner, Editor, Viewer) for every request and operation. For operations it checks again inside the transaction.
- A sheet route declares its lowest role with `@RequireRole()` from `#internal/access/utils/require-role.js`. A member with a lower role gets `FORBIDDEN`, a non-member gets `NOT_FOUND`.
- Hiding a button is not enough: the server must reject a forbidden action.
- An invitation opens access only through the emailed link and only for that same email address.
- A share link is view only, works without sign-in and does not show history or member emails. Revoking it drops active connections.
- Read CSV as a stream with a size limit. On export, escape dangerous text with an apostrophe and leave negative numbers alone.
- Secrets live only in environment variables, locally in `docker/.env`. Never commit it; keep `docker/.env.example` up to date.

## Tests

- Write tests only where bugs are likely or have already occurred; avoid redundant tests.
- Test where behavior is complex, edge cases matter or a break would be serious, and put critical user flows first. Do not write a test for every function, hook or component, component or snapshot tests, or tests only for coverage. The rules below still apply.
- A new sheet rule needs a test in `shared`. A new server action needs a permission test for every role.
- Start a bug fix with a test that reproduces the bug.
- Server tests use a real PostgreSQL. Do not mock the database.
- Must be covered: operator precedence, ranges, cycles, error propagation, reference shifting, a chain of 10,000 formulas, simultaneous edits, convergence of several clients, undo after other users' changes.
- Playwright: two users edit one sheet; the connection drops and recovers.
- Never disable or weaken tests to get a green run.

## What we do not do

- Add ready-made UI libraries (MUI, Ant Design, Chakra, shadcn/ui, Radix, Headless UI): the spec forbids them.
- Change cells without an operation.
- Copy rules from `shared` into the backend or frontend.
- Compute formulas on the main thread of the server or the UI.
- Rely on frontend-only checks.
- Add Redis, microservices, CRDT or a state manager without a real need and approval.

## Deliberate deviations and trade-offs

Explain these in the README:

- The spec forbids TanStack Virtual. Mark chose to use it, knowing this.
- Express runs inside NestJS.
- The server is designed for a single process.
- Unsaved edits survive a lost connection but not closing the tab.

## Commands

Needs Node 22.22.2+, 24.15+ or 26+. Run from the repository root. First time: `npm install`, then `cp docker/.env.example docker/.env`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts PostgreSQL and waits for it, applies migrations, then runs shared watch, backend (3000) and frontend (5173) |
| `npm run build` | Builds all packages |
| `npm run typecheck` | Checks types in all packages |
| `npm run lint` | Runs ESLint |
| `npm run format` | Formats with Prettier |
| `npm test` | Starts PostgreSQL and runs all tests |
| `npm run test:e2e` | Builds everything and runs the Playwright tests on a temporary database and free ports, then drops the database. First time: `npx playwright install chromium` |
| `npm test -w backend` | Backend tests on `TEST_DATABASE_URL`; needs PostgreSQL running and `shared` built |
| `npm run db:up` / `npm run db:down` | Starts / stops PostgreSQL; the data volume is kept |
| `npm run docker:up` / `npm run docker:down` | Builds and runs the whole project in containers on port 8081 / stops it with PostgreSQL; the data volume is kept |
| `npm run build:shared && npm test -w frontend` | Frontend tests; no PostgreSQL needed |
| `npm run seed -w backend` | Creates or resets two test accounts; needs migrations applied and `shared` built |
| `npm run db:migrate` | Applies pending migrations to the development database and regenerates the Prisma client |
| `npm run generate -w backend` | Regenerates the Prisma client after a schema change (`npm install` also does it) |

`backend` and `frontend` import the compiled `shared/dist`. After changing `shared` outside `npm run dev`, run `npm run build:shared`.
