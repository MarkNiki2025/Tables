# Implementation Plan: Milestone 5, Real-time Synchronisation

Status: **approved by Mark on 2026-12-25**: the packages from section 5 and cursors on the focused cell. Base: `feat/realtime-sync`, updated from local `main` at `0c4384c`.
Read `CLAUDE.md` first. If this plan and `CLAUDE.md` disagree, stop and ask Mark.

## 1. Goals

- An accepted edit appears for everyone who has the sheet open, without a reload.
- After a lost connection the client fetches what it missed and keeps its own unsaved edits.
- All clients end with the same sheet.
- People see who else is in the sheet and which cell they are in.

Out of scope: inserting and deleting rows and columns, range selection, undo, history, invitations, share links, live renaming of a sheet, edits that survive closing the tab.

## 2. Facts about the current code

- Edits go through `POST /sheets/:id/operations`. The sheet row is locked, versions have no gaps, a repeated `operationId` is not applied twice, and the role is checked again inside the transaction.
- The `Operation` table already stores every accepted change under the key `(sheetId, version)`. **No schema change is needed.**
- `openSheet.ts` keeps the server's cells and a queue of unsaved edits, and draws the queue over them. It learns about other people's edits only from the answer to its own edit, and then reloads the whole sheet.
- `openSheet.ts` has no separate place for applying one operation. This is the main change in the frontend.
- **The grid has no cell selection.** One click opens the editor, arrows do not move, there are no ranges. Only focus exists, and a viewer's cells cannot be focused. The grid does have virtualization and keeps the focused row.
- A role cannot change yet: the only place that writes `SheetMember` is the creation of a sheet. Access is lost only when the sheet is deleted.
- There is no `e2e/` folder.
- An accepted edit below the last row grows `rowCount` in its transaction through `grownRowCount` from `shared/src/document`. The calculator no longer knows `rowCount`: every row up to 100,000 exists, and an empty one is blank.

### Problems that live updates would expose

1. **Silent overwrite.** `edit` takes the base version when the user saves, not when they start typing. If Taras's change of `C4` arrives while Olena is typing in `C4`, her save would carry the new version and overwrite his value without a conflict.
2. **False conflict.** `SheetCell` compares the draft with the current content. If Olena opens a cell, changes nothing and presses Enter after Taras's change arrived, her old text is sent as an edit.
3. **Lost edit.** After any error except a lost connection the queued edit is dropped. A temporary `INTERNAL_ERROR` therefore loses the user's text.

## 3. Design

### Edits by HTTP, news by Socket.IO

The POST stays as it is. Socket.IO only carries accepted operations and presence, so there is still one write path. If the socket is blocked, editing still works.

### One order of versions

- The client holds the sheet at one `version` and applies an operation only if its version is exactly the next one. An older one is ignored, so an echo of the user's own edit cannot apply twice; an echo is recognised by its version, not by `operationId`. A newer one waits in a buffer, and the client fetches the gap at once instead of waiting a moment for the missing operation to arrive. Two swapped operations therefore cost one extra request, and no timer is needed.
- The answer to an edit does not change the server's cells, with one exception: when nothing was rejected and its version is the next one, it is applied as that operation. This keeps a single user working without a socket.
- An answered edit stays drawn over the cells until the client reaches the version in the answer. Otherwise the cell would flash its old value.
- Any sign of a higher version (a pushed operation, an answer, joining) starts catching up.

### Catching up

`GET /sheets/:id/operations?after=N` returns the current version and the operations after `N`, at most 200. If the client is further behind, the list is empty and the client loads the whole sheet as it does now. This replaces the paged endpoint suggested at first: past 200 operations a reload is cheaper and simpler than paging.

Joining: the server puts the socket in the room first and reads the version second, so no operation falls between them. The client compares that version with its own after every connection.

### Conflicts

The rule does not change: the edit accepted first wins, and the second author gets a notice and can restore their value.

- The version is taken when the editor opens. If nobody else has changed the cell by the time of saving, the current version is used, so the user's own earlier edits are not a conflict. If somebody has, the version from the start is sent, and the server rejects the edit.
- Another person's change never replaces the text in an open editor.
- Pressing Enter without typing sends nothing.
- `INTERNAL_ERROR` is retried up to 5 times with the usual pause before the edit is dropped.

### A sheet that grows

The grid grows by 1,000 rows on scroll, up to 100,000. Two numbers must not be mixed:

- **Sheet rows**, `rowCount`: the same for everyone, stored on the server.
- **Shown rows**, `scrolledRowCount` in `SheetGrid`: how far this user has scrolled. Local, never sent. The grid shows the larger of the two.

How `rowCount` stays the same for everyone:

- `grownRowCount` computes it from the old value and the accepted cells. The server already calls it in the transaction that saves the operation. In stage 2 every client calls it when applying an operation. The result depends only on the operations, so clients at the same version have the same `rowCount`, and it needs no message of its own.
- The user's waiting edits are counted the same way on top. Today `edit` writes the grown number into the header and it stays there when the server rejects the edit, until the next reload. Stage 2 computes it from the server's number and the queue instead.

What follows from it:

- **An edit in a row this client has not shown:** it is applied like any other, formulas that use it are recalculated, and the grid gets longer at the bottom. The scroll position does not move, because rows are only added at the end.
- **A cursor in such a row:** the selection may be in any row up to 100,000, whatever `rowCount` is. It does not make the grid or the sheet longer. The list of people shows the address, such as `C2500`, and the border appears when that row is shown.
- **Catching up:** missed operations grow `rowCount` one by one in the same way. A full reload brings the final number. Neither resets the shown rows or the scroll position.
- **Formulas** do not depend on `rowCount` or on the shown rows, so a growing sheet recalculates only the changed cells.

### Connection and rights

- The access token travels in the Socket.IO `auth` field, not in the URL. The server checks it before accepting the connection.
- The socket lives no longer than its token. The server closes it at expiry, and the client refreshes the token, reconnects and catches up. This happens every 15 minutes, takes a moment, and needs no second mechanism for renewing. Signing out closes the socket at once.
- Joining needs at least the Viewer role. One socket is in one sheet. A viewer receives everything and has no way to send an edit through the socket.
- Deleting a sheet sends `closed` to its room and removes everyone. Later, removing a member, changing a role and revoking a link must do the same for that person; the sharing step adds this.
- The global `AccessTokenGuard` also runs for gateway messages in NestJS 12 and expects an HTTP request, so the gateway is marked `@Public()` and checks the token itself when a socket connects. Incoming messages are parsed by Zod and limited to 10 KB.

### Presence

- Kept in memory of the single server process, never in the database, and removed on disconnect.
- Everyone in the sheet is listed by name, without email. A colour is one of 8 from the theme, the first free one in the room, and the same for all tabs of one user.
- The client sends its cell at most 10 times a second. The server sends the room's list at most 10 times a second, whatever the clients do.
- A selection is a range `{ from, to }`, where `from` is the top left corner. Until range selection exists, both corners are the focused cell. Viewers have no selection yet.
- Presence has its own subscription in the frontend, so a moving cursor does not recheck the content of every cell.

## 4. Contracts in `shared/src/contracts`

Done in stage 0.

`operation.ts`:

- `acceptedOperationSchema`: `{ version, operationId, change }`. The `operationId` tells a client that the operation is its own. `change` holds only the accepted cells.
- `missedOperationsQuerySchema`: `?after=N`.
- `missedOperationsSchema`: `{ version, operations }`, at most `MISSED_OPERATIONS_MAX` (200). An empty list with a higher `version` means: load the whole sheet.

`realtime.ts`, with the types `ClientToServerEvents` and `ServerToClientEvents` for both sides and the path `REALTIME_PATH`, `/api/socket.io`:

| Event       | Direction | Payload                                                                                                |
| ----------- | --------- | ------------------------------------------------------------------------------------------------------ |
| `join`      | to server | `{ sheetId }`; the acknowledgement is `{ ok: true, version, participantId }` or `{ ok: false, error }` |
| `selection` | to server | `{ from, to }` or `null`                                                                               |
| `operation` | to client | `AcceptedOperation`                                                                                    |
| `presence`  | to client | the whole list of `{ id, name, color, selection }`                                                     |
| `closed`    | to client | `{ code: 'NOT_FOUND' }`                                                                                |

- `participantId` is random and made for one connection. The client uses it to leave its own cursor out.
- The client sends the access token as `auth: { token }`. A refused connection fires `connect_error` with `{ code: 'UNAUTHENTICATED' }` in `error.data`.
- `error` in the acknowledgement has the same shape as an HTTP error response.

## 5. Packages

Versions read from npm on 2026-12-25. The Nest packages accept `@nestjs/common` and `core` `^12.0.0`; 12.7.6 is installed.

| Package                      | Version | Where                   | License    |
| ---------------------------- | ------- | ----------------------- | ---------- |
| `@nestjs/websockets`         | 12.7.6  | backend                 | MIT        |
| `@nestjs/platform-socket.io` | 12.7.6  | backend                 | MIT        |
| `socket.io-client`           | 4.8.4   | frontend, backend tests | MIT        |
| `@playwright/test`           | 1.66.1  | root, dev               | Apache-2.0 |

`platform-socket.io` brings `socket.io` 4.8.4, the same version as the client. The backend lists `socket.io` directly, because it imports its types. Playwright also downloads a Chromium browser.

## 6. Stages

Each stage ends with type check, lint, formatting and tests, and with a report. Stages 1 and 2 can run at the same time after stage 0.

### Stage 0: Contract

Done: the contracts from section 4 with their tests, the packages, `ws: true` in `frontend/vite.config.ts`, the upgrade headers in `docker/nginx.conf`. The Chromium for Playwright is downloaded in stage 4.

### Stage 1: Backend

- `api/realtime/realtime.module.ts`, `realtime.gateway.ts`, `realtime.service.ts`: connection, joining, rooms, sending. The gateway takes the place of a controller.
- `api/realtime/utils/presence.ts`: who is in a sheet, colours, selections.
- `common/guards/`: reading an access token moves out of `AccessTokenGuard` into a function used by both, which also returns the expiry time. `AuthModule` makes `JwtModule` global.
- `api/operations/`: `GET` with `@RequireRole('VIEWER')`, and sending after the transaction has committed. An operation where everything was rejected is not sent. A repeated one is sent again with its stored version and accepted cells (added in stage 3): the first attempt may have been saved without being sent, when the database's answer to the commit was lost, and clients ignore a version they already have.
- `api/sheets/sheets.service.ts`: `delete` closes the room.

Accepted when:

1. Two sockets receive the operation of a third client, in order, and only after it can be read from the database.
2. A socket without a token, with a bad one or with an expired one is refused. A connected one is closed when its token expires.
3. Owner, Editor and Viewer can join and call the new `GET`; a non-member gets `NOT_FOUND` in both.
4. `after` returns exactly the missed operations, an empty list with the version past 200, and `VALIDATION_FAILED` above the current version.
5. An operation committed while a client is joining is either in the version it gets or is sent to it.
6. Presence disappears on disconnect, and a client in another sheet receives nothing.
7. An accepted edit in row 2,500 of a sheet with 1,000 rows stores `rowCount` 3,000 together with the operation. A rejected or repeated one does not change it.

### Stage 2: Live changes in the frontend

- `sheet/serverCopy.ts`: version, contents, buffer, applying by version.
- `sheet/editQueue.ts`: unsaved and answered edits, base versions, retries.
- `sheet/openSheet.ts`: joins the two with the calculation. It is about 330 lines now, so the split is part of this step.
- `sheet/liveConnection.ts`: the only file that knows Socket.IO. The store receives it as a dependency, like `load` and `send`. It must reconnect by itself after the server closes the socket or refuses the token, because the Socket.IO client does not do that.
- `entities/http.ts` gives the current access token; `entities/sheet/api.ts` gets the new request.
- `SheetCell.tsx`: the three problems from section 2.
- `EditorPage.tsx` and `i18n/`: a notice that live changes are not arriving, and one that the sheet was deleted.

Accepted when:

1. Another user's edit appears and recalculates formulas without a reload.
2. The answer and the pushed operation may come in either order, or one may be lost, and the result is the same without a flash of the old value.
3. Edits made offline are sent after reconnecting, and missed operations arrive first or later with the same result.
4. Typing in a cell that somebody changes keeps the typed text, and saving shows the conflict notice.
5. **Convergence:** three clients, random edits, delays, lost answers and broken connections, over a server built from `applyChange`. Some edits go below the last row, and one client falls more than 200 operations behind. In the end all have the same cells, computed values and `rowCount` as the server, and each rejected edit was reported. The seed is fixed and printed on failure.
6. An edit in a row that is not shown yet lengthens the grid without moving the scroll position, and scrolling alone sends nothing.

### Stage 3: Presence in the frontend

Backend: `operations.service.ts` also sends a repeated operation, with a test that loses the answer to a commit. `rowCount` and the version still do not change on a repeat.

The list of people can arrive before the answer to `join`, so the frontend keeps the latest list whenever it comes.

`sheet/presence.ts`, the list of people in `pages/editor/components/`, coloured borders with a name in `SheetCell.tsx`, 8 colours in `index.css` for both themes. The name is shown as text, so colour is not the only sign.

Accepted when another user's cell is marked, moves with them and disappears when they leave, a cursor in a row that is not shown appears after scrolling there, and content of cells is not rendered again because of a cursor.

### Stage 4: Playwright

`npm run test:e2e` runs `e2e/run.ts`: it creates a database with a random name, picks free ports, runs Playwright and drops the database, also after a failure or Ctrl+C. The pages are the production build served by `vite preview`, because the Vite dev server reloads the page after a lost connection. They are opened on `127.0.0.1`: the Socket.IO client ignores a lost network on `localhost`.

`e2e/` with its own ports and database, never the development one. Two users open one sheet: one types, the other sees the value and the formula result; both change one cell and the second sees the notice; one loses the connection, edits, and reconnects.

Then a check through Docker on port 8081, because nginx is not covered by the other tests.

## 7. Risks

- **Large sheets.** Every change copies all cells and compares them to find what to calculate. With live updates this happens for other people's edits too. Stage 2 measures it on 26,000 and 260,000 cells and applies only changed cells if it is slow.
- **Rows and columns.** Waiting edits, open editors and selections keep an address. When inserting rows arrives, they must be shifted by each applied operation. Keeping this in `serverCopy` and `editQueue` leaves one place for it.
- **One process.** Rooms and presence live in memory, so a second server process would not see them. This is already an accepted trade-off.
- **A crash between commit and sending.** The operation is saved but not sent. Clients lose the connection at the same moment and fetch it when they reconnect. If only the answer to the commit is lost, the author's client repeats the operation and the server sends it then.

## 8. Decisions

1. The packages from section 5 are added.
2. Until cell selection exists, a cursor shows the focused cell, in a format that already fits ranges.
