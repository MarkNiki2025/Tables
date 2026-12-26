# Implementation Plan: Inserting and Deleting Rows and Columns

Status: **approved by Mark on 2026-12-25, with all three recommendations of section 11.** Branch: `feat/structure`, on top of `feat/grid-final` at `ffa80c8`.
Read `CLAUDE.md` first. If this plan and `CLAUDE.md` disagree, stop and ask Mark.

## 1. Goals

- Insert and delete rows and columns from a context menu, by mouse and by keyboard.
- Formulas follow: `=A5` becomes `=A6`. A reference to a deleted cell becomes `#REF!`.
- Several people change structure and cells at once: everyone ends with the same sheet, and nobody's value disappears silently.

Out of scope: undo and history (section 8 says what they need), formatting, column widths, dragging rows, opening the menu by touch.

**No new package and no schema change.** The operation contract does change (section 4).

## 2. Facts about the current code

- `Operation.change` and `Operation.previous` are JSON, so a new kind of operation fits. `sheetChangeSchema` accepts only `SET_CONTENT`.
- A row is stored under its number (`SheetRow.position`), its cells under the column number. Both must be rewritten when they shift.
- Each cell keeps the version of its last change (`contentVersion`). Conflicts compare it with the version the author saw.
- `move-references.ts` finds and rewrites references in a formula. `moveReferences` is reusable. `shiftReferences` is not: it skips `$`, and inserting a row must move `$A$5` too.
- The browser holds the whole sheet, so it can apply a structure change itself. The broadcast stays tiny.
- Browser code keeps addresses in many places: waiting and answered edits, the open editor, selection, cut border, remembered copy (`useGrid.ts`), the cells of the joined conflict notice (`refusedCells` in `EditorPage.tsx`), "Move again" (`refusedMoves` in `useGrid.ts`), other people's selected ranges.
- **A request already sent can be repeated after a lost answer.** The server compares it with the saved operation, so shifting its addresses in between would make the repeat look like a different request.
- After a long absence the browser reloads the whole sheet and never sees the operations in between. It would not know how to shift its waiting edits.
- `Menu.tsx` is a button with a dropdown. It cannot open at a cell yet.

### Measured on this PC

Temporary PostgreSQL database, prototype code, 260,000 cells, one row inserted near the top:

| Step                                  | 100,000 rows | 10,000 rows × 26 |
| ------------------------------------- | ------------ | ---------------- |
| Formulas changed                      | 160,000      | 80,000           |
| Shift row positions                   | 1.0 s        | 0.2 s            |
| Read rows with formulas               | 0.3 s        | 0.2 s            |
| Rewrite formulas in Node              | 1.0 s        | 0.5 s            |
| Write them back                       | 1.7 s        | 1.0 s            |
| **Server total**                      | **4.1 s**    | **2.0 s**        |
| Browser: shift its copy (main thread) | 1.0 s        | 0.6 s            |
| Worker: recalculate everything        | 2.4 s        | 1.2 s            |

- Inserting a column took 2.1 s and 1.0 s, but no formula changed in that run. If many change, expect about the row figures.
- Finding structure changes among 100 logged operations of 10,000 cells: 16 ms, so no index or column is needed.
- These are the largest sheets allowed. The transaction limit is 20 s.

## 3. Rules

**Inserting.** New empty lines go before the first selected one, as many as are selected, at most 1,000. Cells from there on move down or right.

**The edge of the sheet.** There are always 26 columns, so inserting one pushes the last one out. If the lines pushed out hold content, the insert is refused with a notice; otherwise it works. The same rule holds for row 100,000. Silently deleting someone's column Z would lose data, and more than 26 columns is against the spec's size.

**Row count.** Inserting raises `rowCount`, up to 100,000. Deleting lowers it, but not below 1,000. Deleting columns adds empty ones at Z.

**References**, with or without `$`:

| Case                                              | Result                            |
| ------------------------------------------------- | --------------------------------- |
| Cell at or after an inserted line                 | moves with it                     |
| Line inserted inside a range                      | range grows                       |
| Line inserted right before or right after a range | range moves / stays the same size |
| Deleted cell                                      | `#REF!`                           |
| Range partly deleted                              | range shrinks                     |
| Range fully deleted                               | `#REF!`                           |
| Range pushed past the edge                        | cut at the edge                   |
| Single empty cell pushed past the edge            | `#REF!`                           |

A rewritten formula keeps its `contentVersion`: it is not an edit, so it must not conflict with one. If a rewritten formula would exceed 2,000 characters (`A999` → `A1000`), the whole operation is refused with that cell's address, because the client could not load it.

## 4. Contract

`change` becomes a union by `type`:

- `SET_CONTENT`, as now.
- `INSERT_ROWS`, `DELETE_ROWS`, `INSERT_COLUMNS`, `DELETE_COLUMNS`, each with `at` and `count`.

Other changes:

- **`addressedAt`** in every request: the sheet version whose addresses and formulas the request uses. `baseVersion` cannot say this: it says what the author had seen, and stays old while the browser shifts the address.
- `addressedAt` is required in every request. There is no fallback to `baseVersion`.
- **`SHEET_OUTDATED`** (HTTP 409, no parameters) answers a request that is more than `MISSED_STRUCTURE_CHANGES_MAX` = 5 structure changes behind its `addressedAt`. Nothing is saved. A repeat of a saved request is still recognised and gets its normal answer.
- The browser freezes queued requests and re-addresses them only on `SHEET_OUTDATED`. This is safe because a request that was saved never gets that answer.
- **`rejected`** cells keep the address _as sent_. A cell whose line was deleted gets `reason: 'DELETED'` and the name of the person who deleted it.
- **`refusal`** in the result of a structure request: `LAST_LINE_NOT_EMPTY`, `CHANGED_MEANWHILE` with names, `FORMULA_TOO_LONG` with an address.
- **`structureChanges`** in the answer about missed operations: always complete, even when `operations` is empty and the browser must reload. Stage 1 always sends it. The field is optional in the schema until stage 2 makes it required.

Types: `LoggedOperation` and `missedLogSchema` cover every kind of change. `AcceptedOperation` and `missedOperationsSchema` still hold cell edits only, so the browser compiles unchanged; stage 2 replaces them.

## 5. Server

One transaction, with the sheet locked as today:

1. Check the role and a repeated `operationId`.
2. Read structure changes after `addressedAt` and carry the request through them (section 6).
3. For a delete, refuse if a cell in it changed after `baseVersion`, or if someone inserted a line inside it. For an insert, check the edge.
4. Save the deleted cells for undo, then delete them.
5. Shift. Rows: two updates through negative numbers, because one update breaks the unique key halfway. Columns: rebuild the JSON keys in SQL. All parameterised, all in the `operations` module.
6. Read only rows that contain a formula, rewrite them with the function from `shared`, write back only changed rows. Work in batches and let other requests run between them: in one piece it blocks the server for up to a second.
7. Save version, `rowCount` and the operation. Broadcast after the commit.

If more than 5 structure changes were missed, the browser is told to reload: each one costs it up to a second.

Rejected: stable row ids with an order column. Shifting would be cheap, but it changes the schema, every query and the formula addresses, for a gain only on the largest sheets.

## 6. Simultaneous changes

The server numbers all operations and clients apply them in that order, so all sheets are equal if the shared function is deterministic. No CRDT is needed.

**A cell edit made before someone's insert is carried over, not refused.** Its address and formula go through every structure change after `addressedAt`, by the same function. If the carried formula exceeds 2,000 characters, the server rejects that cell. Then the usual conflict check runs. Refusing would throw away edits that conflict with nothing.

| Situation                                  | Result                                              |
| ------------------------------------------ | --------------------------------------------------- |
| Olena edits `A5`, Taras inserted row 2     | her value lands in `A6`                             |
| Olena edits `A5`, Taras deleted row 5      | rejected; the notice names Taras and shows her text |
| A move or cut touches a deleted line       | the whole move is refused, as for any conflict      |
| Two people insert at the same place        | both lines appear                                   |
| Two people delete the same row             | deleted once; the second gets a normal answer       |
| Taras deletes row 5, Olena just changed it | see decision 2                                      |

## 7. Browser

- `serverCopy` applies a structure change to its cells. The same step shifts every address listed in section 2, through one function `positionAfter(change, position)` that returns nothing for a deleted cell.
- **A sent request is frozen** and repeated unchanged. The browser keeps the shifted cells next to it for drawing, and matches answers by the address as sent.
- The joined conflict notice names addresses, so its text and its `refusedCells` shift together when a structure change arrives. A refused cell in a deleted line stays in the notice as text, without restore.
- Notices, a remembered copy and "Move again" keep the version they belong to and are carried forward when used.
- Computed values shift at once, so numbers do not flicker. Then the worker gets the whole sheet again.
- An open editor moves with its cell, and references in its draft are rewritten if the draft can be read. If its row is deleted, it closes and a notice shows the text.
- A structure change is not drawn before the server accepts it. It waits its turn behind earlier edits, one at a time. Edits made meanwhile are shifted when it arrives.
- A selected range follows its lines like a range in a formula. If all of it is deleted, the cell at the same place is selected.
- After a shift each browser sends its own selection again, so other people's frames correct themselves. The server needs nothing for this.

**Context menu.** Insert rows above, insert columns to the left, delete rows, delete columns, clear. Labels carry the number of selected lines. It opens by right click, `Shift+F10` and the menu key. A right click outside the selection selects that cell first. `role="menu"`, arrows, Home, End, Esc; focus returns to the cell. The list part of `Menu.tsx` is separated so that both menus use it. Viewers get no menu, and the server refuses them anyway.

## 8. Undo and history later

- One structure change is one version.
- For a delete, `previous` holds the deleted cells and every formula that cannot be restored by shifting back (`#REF!`, shrunk ranges), in the same shape as now, with addresses from before the change.
- Undo of an insert is a delete, refused if someone has filled the new lines. Undo of a delete is an insert plus `previous`, as one operation. That needs one more kind of change, designed together with undo.
- Deleting a full column of 100,000 cells stores several megabytes in `previous`. It happens once per such delete, so there is no limit on it.

## 9. Stages

Each ends with all checks green and a review.

0. **`shared`**: contract, line shifting, reference rewriting, carrying a request through structure changes.
1. **Server**: apply, refuse, repeat, catch up. Measure again on 260,000 cells.
2. **Browser sync**: serverCopy, edit queue, frozen requests, reload with waiting edits, values.
3. **Grid**: context menu, editor, selection, clipboard, notices in both languages, e2e.

Stages 0 and 1 can be merged alone. Stages 2 and 3 only together: with the menu but no shifting, waiting edits would land in wrong cells.

## 10. Tests

- `shared`: every row of the reference table, for rows and columns, `$`, reversed ranges, text that looks like a reference; carrying edits through several changes.
- Server: each role for each operation; a repeated request before and after someone's insert; edit against delete; insert at the edge; two inserts at once; rows and formulas after a shift.
- Convergence: the existing test with three clients gets structure changes, lost answers and long absences. A second check: every accepted value is still in the sheet, was changed by someone who saw it, or was in a deleted line.
- Browser unit: a frozen repeat, a reload with waiting edits, an editor in a deleted row.
- e2e: Olena inserts a row while Taras types below it; Taras deletes the row Olena is editing; the menu by keyboard only.

## 11. Decisions

Mark chose the recommended option in all three on 2026-12-25. "Delete anyway" is a new request: the browser moves the lines to their current address and sends the version the notice came with.

1. **Inserting a column when Z has data.** Recommended: refuse with a notice. Alternative: delete Z's data.
2. **Deleting a row that someone changed a moment ago, before you saw it.** Recommended: refuse, name the person and offer "Delete anyway", as with every other conflict here. Alternative: delete at once.
3. **Without a connection.** Recommended: the insert and delete items are disabled, and cell editing works as now. Alternative: queue them; the sheet would not change on screen until the connection returns, which invites repeated clicks.
