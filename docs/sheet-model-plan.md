# Implementation Plan: Milestone 3, Sheet Model and Operations

Status: **approved by Mark on 2026-12-24**. Base: `feat/sheet-model` from `main` at `d4b501a`.
Read `CLAUDE.md` first. If this plan and `CLAUDE.md` disagree, stop and ask Mark.

## 1. Goals

- A sheet opens at `/sheets/:id` and shows its saved cells.
- An Owner or Editor changes one cell. The change is an operation: checked, numbered and logged by the server.
- Two edits of the same cell are resolved by the accepted rule: the edit the server accepted first stays, and the second author is told.

Out of scope: Socket.IO and live updates, formulas, the real grid (virtualization, selection, clipboard), formatting, column widths, adding, inserting or deleting rows and columns, undo and redo, history, CSV. Until live updates exist, another user's edit appears after a reload or after your own next edit.

## 2. Data model

One new migration. All new `Sheet` fields have defaults, so existing sheets stay valid.

| Model       | Fields                                                                                                                                                                                                               |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Sheet`     | adds `version` int, default 0, and `rowCount` int, default 1,000                                                                                                                                                     |
| `SheetRow`  | `sheetId` (Sheet, cascade), `position` int, `cells` jsonb; primary key `sheetId` + `position`                                                                                                                        |
| `Operation` | `sheetId` (Sheet, cascade), `version` int, `operationId` uuid from the client, `authorId` (User), `createdAt`, `change` jsonb, `previous` jsonb; primary key `sheetId` + `version`, unique `sheetId` + `operationId` |

- `cells` maps a column index (0 to 25) to `{ content, contentVersion }`. `contentVersion` is the sheet version that last changed the content.
- Rows and columns are counted from 0 in data and shown as `A1` to the user.
- `change` holds only the accepted cells. `previous` holds their old values, for undo later.
- The application only inserts operations. It never updates one.
- A cleared cell keeps `{ content: "", contentVersion }`. Without it, a late edit of a cleared cell would not be seen as a conflict. A row that was never filled is not stored. Clients do not receive cleared cells.

Left for the step that first uses them, each as an additive migration:

- `Snapshot`: the current state is always in `SheetRow`, so opening a sheet never replays the log. Snapshots only speed up viewing old versions, so they come with history.
- `format` and `formatVersion` in a cell: with formatting.
- `hasFormulas` in `SheetRow`: with formulas.
- `SheetColumn`: with column widths.

## 3. API contract

Defined in `shared/src/contracts/`. All paths start with `/api`. All need an access token.

| Request                       | Body               | Lowest role | Success               | Errors                                                                 |
| ----------------------------- | ------------------ | ----------- | --------------------- | ---------------------------------------------------------------------- |
| `GET /sheets/:id`             | none               | Viewer      | 200 `SheetContent`    | `NOT_FOUND`                                                            |
| `POST /sheets/:id/operations` | `OperationRequest` | Editor      | 200 `OperationResult` | `VALIDATION_FAILED`, `FORMULA_NOT_SUPPORTED`, `FORBIDDEN`, `NOT_FOUND` |

```
SheetContent     { id, name, role, version, rowCount, cells: [{ row, column, content }] }
OperationRequest { operationId, baseVersion, change: { type: "SET_CONTENT", cells: [{ row, column, content }] } }
OperationResult  { version, rejected: [{ row, column, content, changedBy }] }
```

- `cells` is a list because one user action is one version, and pasting will change many cells at once. Now it takes 1 to 100 cells, each address once. The page sends one.
- `content` is at most 2,000 characters. The JSON body limit rises from the default 100 KB to 1 MB so that a full request fits.
- `rejected` holds the conflicting cells with their current content and the name of the author who changed them. A conflict is a normal result, not an error status.
- If every cell is rejected, no version is created.
- Content that starts with `=` returns the new code `FORMULA_NOT_SUPPORTED`. Formulas must be stored in canonical form, and nothing can translate them yet. The formula step removes this code.

## 4. How the server applies an operation

Everything runs in one transaction:

1. Lock the `Sheet` row with `SELECT ... FOR UPDATE`. This is the only raw SQL.
2. Check the role again inside the transaction. The guard has already checked it once before.
3. If this author already sent this `operationId`, return the same outcome without applying it again. The same id from another author is `VALIDATION_FAILED`.
4. Check that addresses are inside the sheet and `baseVersion` is not above the current version.
5. Reject cells whose `contentVersion` is greater than `baseVersion`. Accept the rest.
6. Save the changed rows, increase `Sheet.version` by 1 and insert the `Operation`.

The lock makes edits of one sheet wait for each other, so versions have no gaps or duplicates. The primary key is the second protection.

After a result the client decides whether it missed something. It reloads the content before sending the next edit when `rejected` is not empty or `version` is above `baseVersion + 1`. Otherwise `version` becomes the new base. The version alone is not enough: when every cell is rejected, no version is created, and the current one can still be `baseVersion + 1`. Without the reload the client could overwrite a change it never showed.

An edit that waits in the queue keeps the base version its author saw when making it. A reload does not raise it, otherwise a waiting edit would overwrite someone else's change without a conflict. Only the author's own accepted edits raise it.

## 5. HTTP now, Socket.IO in the synchronization step

Recommendation: HTTP for this milestone.

- The hard part is the transaction. It lives in the service, which does not know how the request arrived. A gateway will call the same method with the same contracts.
- HTTP reuses the existing guard, validation, error codes and token refresh.
- Socket.IO needs new dependencies, sign-in for connections, rooms and recovery after a break. These belong together in the synchronization step.

The cost is that other users' edits are not live yet. No new dependencies are needed now.

## 6. Order of work

Stage 0 comes first. Stages 1 and 2 then run in parallel, each in its own worktree. The checks run after each stage, and Mark reviews before every commit.

### Stage 0: Foundation

- [ ] Prisma models and migration.
- [ ] `shared/src/contracts/`: the schemas from section 3 and `FORMULA_NOT_SUPPORTED`, with its text in both languages.
- [ ] `shared/src/document/`: cell addresses, limits and one pure function that applies a change and reports conflicts. The server and the browser both use it. New package export `@gridly/shared/document`.

### Stage 1: Backend

- [ ] `backend/src/api/operations/`: one module, controller and service, `dto/`, `tests/`.
- [ ] `GET /sheets/:id` in `api/sheets`. The version and the rows are read in one transaction, so they always match.
- [ ] `AccessService.requireRole` can run inside a given transaction.
- [ ] Seed: a few filled cells in the two test sheets.

### Stage 2: Frontend

- [ ] `entities/sheet/`: the two requests and their types.
- [ ] `sheet/`: the open sheet store, where a cell subscribes only to its own address, and a queue that sends one operation at a time and repeats a failed one with the same `operationId`.
- [ ] `pages/editor/EditorPage.tsx` at `/sheets/:id`: a plain table of the first 50 rows and 26 columns. Click or Enter edits a cell, Enter saves, Escape cancels. A Viewer sees the same table without editing. The grid step replaces this table and keeps the store and queue.
- [ ] Sheet cards in the list become links.
- [ ] Conflict notice, see decision 2. `Toast` gets an optional action button.

### Stage 3: Integration

- [ ] Type check, lint, Prettier, build and all tests.
- [ ] Browser check with two accounts, both languages and both themes.
- [ ] Ask Mark about pushing and merging.

## 7. Tests

- `shared`: applying a change, conflicts by version, a mixed result where only some cells are rejected, an edit of a cleared cell.
- Permissions: Owner, Editor, Viewer and a non-member for both endpoints; a role removed between the guard and the transaction.
- Two simultaneous edits of one cell from the same base: exactly one is accepted, the other gets the winner's value and name.
- Many simultaneous edits of different cells: all are accepted, and the versions are 1 to N without gaps or duplicates.
- The same operation sent twice, also at the same moment, is applied once.
- A failure in the middle of the transaction leaves no partial change.
- Frontend: edit and save, a conflict, a retry after a lost response, a Viewer cannot edit.

## 8. Decisions

Approved by Mark on 2026-12-24:

1. The page edits one cell at a time. The contract accepts several, so pasting needs no new operation type.
2. The conflict notice with a button that restores your value is built in this milestone.
3. HTTP now, Socket.IO in the synchronization step.
4. The server refuses formulas until the formula step.
5. Any cell holds at most 2,000 characters.
6. `Snapshot`, formats, `hasFormulas` and `SheetColumn` come with the steps that use them.

Approved by Mark on 2026-12-24, after the frontend was built:

7. Leaving a cell saves it. Escape cancels the edit.
8. When the server answers with an error, the edit is dropped, the error is shown and the sheet reloads. A lost connection is different: the edit stays in the queue and is sent again.
9. The offer to restore a rejected value stays for 15 seconds.
