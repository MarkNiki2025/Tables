# Implementation Plan: Milestone 2, Sheet List and Roles

Status: **approved by Mark on 2026-12-24**. Base: `feat/sheets` from `main` at `678932a`.
Read `CLAUDE.md` first. If this plan and `CLAUDE.md` disagree, stop and ask Mark.

## 1. Goals

- A signed-in user sees the sheets they are a member of, and can create, rename and delete a sheet.
- Every sheet has members with a role: Owner, Editor or Viewer. The server checks the role on every request.
- The first real `Dialog`, `Menu` and `Toast` components exist, written by us.

Out of scope: `SheetRow` and the cell model, the operation log, the sheet editor page, invitations, share links, `Tooltip`. Until the editor exists, a sheet in the list cannot be opened.

## 2. Order of work

| Stage          | Owner          | Starts when             | Branch                                    |
| -------------- | -------------- | ----------------------- | ----------------------------------------- |
| 0. Foundation  | Lead           | Mark approves this plan | `feat/sheets`                             |
| 1A. Backend    | Backend agent  | Stage 0 is committed    | `feat/sheets-backend` from `feat/sheets`  |
| 1B. Frontend   | Frontend agent | Stage 0 is committed    | `feat/sheets-frontend` from `feat/sheets` |
| 2. Integration | Lead           | 1A and 1B are verified  | `feat/sheets`                             |

1A and 1B run in parallel, each in its own worktree. No new dependencies.

## 3. Data model

One new migration. Existing tables do not change.

| Model         | Fields                                                                                                            |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `Sheet`       | `id` uuid, `name`, `createdAt`, `updatedAt`                                                                       |
| `SheetMember` | `sheetId` (Sheet, cascade), `userId` (User, cascade), `role`; primary key `sheetId` + `userId`, index on `userId` |
| `SheetRole`   | enum: `OWNER`, `EDITOR`, `VIEWER`                                                                                 |

Creating a sheet and its `OWNER` member is one transaction.

- The owner is stored only as the `OWNER` role in `SheetMember`; `Sheet` has no `ownerId`.
- `version` and `rowCount` come in the next milestone, together with `SheetRow` and operations.
- Deleting a sheet is permanent and removes it for all members. The UI asks for confirmation; there is no trash.

## 4. API contract

Defined in `shared/src/contracts/sheet.ts`. All paths start with `/api`. All need an access token.

| Request              | Body   | Who        | Success              | Errors                                        |
| -------------------- | ------ | ---------- | -------------------- | --------------------------------------------- |
| `GET /sheets`        | none   | any user   | 200 `SheetSummary[]` | none                                          |
| `POST /sheets`       | `name` | any user   | 201 `SheetSummary`   | `VALIDATION_FAILED`                           |
| `PATCH /sheets/:id`  | `name` | Owner only | 200 `SheetSummary`   | `VALIDATION_FAILED`, `FORBIDDEN`, `NOT_FOUND` |
| `DELETE /sheets/:id` | none   | Owner only | 204                  | `FORBIDDEN`, `NOT_FOUND`                      |

```
SheetSummary { id, name, role: "OWNER" | "EDITOR" | "VIEWER", updatedAt }
```

- `GET /sheets` returns only sheets the user is a member of, newest `updatedAt` first.
- `name` is trimmed, 1 to 100 characters. Names may repeat.
- New error code `FORBIDDEN`, status 403: a member whose role is too low. Someone who is not a member gets `NOT_FOUND`, so the server does not reveal that the sheet exists.

## 5. Stage 0: Foundation

- [x] Prisma models and migration.
- [x] `sheet.ts` contracts, `FORBIDDEN` in `errors.ts`, its text in both languages.
- [x] `backend/src/internal/access/`: a decorator that names the lowest allowed role and a guard that reads `SheetMember` for `:id` and passes the role to the handler. Later cell and operation endpoints reuse it.

## 6. Stage 1A: Backend

- [ ] `backend/src/api/sheets/`: one module, one controller, one service, `dto/`, `tests/`.
- [ ] The four endpoints from section 4.
- [ ] Permission tests: Owner, Editor, Viewer and a non-member for rename and delete; the list shows only the caller's sheets.
- [ ] Seed: each test account owns one sheet and is a member of the other's, so the roles can be seen before invitations exist.

## 7. Stage 1B: Frontend

- [ ] `entities/sheet/`: types, requests and TanStack Query hooks, no components, like `entities/user`.
- [ ] `components/Dialog.tsx`: moves focus in and returns it, keeps Tab inside, closes on Escape.
- [ ] `components/Menu.tsx`: ARIA roles, arrow keys, Escape closes it.
- [ ] `components/Toast.tsx`: announced to screen readers.
- [ ] `pages/sheets/`: the list with loading, empty and error states. "Create sheet" opens a dialog with a name field. Owners get a row menu: rename opens a dialog, delete asks for confirmation. A toast reports success or failure.
- [ ] Texts in Ukrainian and English.
- [ ] Tests for the create, rename and delete flows. No separate tests for `Dialog`, `Menu` and `Toast`.

## 8. Stage 2: Integration

- [ ] Merge both branches, run type check, lint, Prettier, build and all tests.
- [ ] Browser check with two accounts, in both languages and both themes, keyboard only once.
- [ ] Ask Mark about merging into `main`.

## 9. Decisions

- Rename and delete do not go through an operation: the sheet itself is not part of the operation log, only its content is. The history does not show a rename and undo does not revert it.
- `internal/access` has a module and a service now. Its controller comes with the member endpoints.
