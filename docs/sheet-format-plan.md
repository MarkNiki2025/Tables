# Implementation Plan: Fill Handle, Cell Formats, Column Width

Status: **approved by Mark on 2026-12-26, with the answers in section 9.**
Read `CLAUDE.md` first. If this plan and `CLAUDE.md` disagree, stop and ask Mark.

## 1. Goals and order

Two features, done one after the other, each with its own branch:

- **Part A, fill handle** (`feat-fill`). Only the browser changes. It belongs to a 10-point group of the spec, so it goes first.
- **Part B, formats and column width** (`feat-format`). Both change the stored sheet, the operation log and the rebuilding of old versions, so they share one contract change and one migration.

Formats: bold, italic, alignment, number format (thousands, ₴, percent), fill colour. Numbers follow the interface language.

Out of scope: row height, text colour, borders, format of a whole column, conditional formatting, typing `50%` or `₴100` as a number.

## 2. Facts about the current code

- A row is `{ "<column>": { content, contentVersion } }`. `contentVersion` must be positive.
- `SET_CONTENT` carries up to 10,000 cells, each with `content`. The request body limit is 1 MB.
- `applyChange` rejects a cell when its `contentVersion` is newer than the version the author saw.
- **History keeps content only.** `Operation.previous` is a list of contents, and `SheetState.cells` maps a cell to a string. `stepBack`, restore, undo and structure changes all rely on this. Without a change there, restoring a version or undoing a deleted row would lose formats.
- `countFilledCells` counts cells with content, so a formatted empty cell does not count towards 260,000.
- `pastedCells` already repeats a block and shifts formulas with `shiftReferences`. Copying by the fill handle is the same operation.
- `displayValue` shows a plain number with a decimal comma or point and no thousands separator. `Intl.NumberFormat` is not used for cells.
- There is no date type: a date is text.
- Columns are sized by `min-w-28 max-w-60` classes on each cell, so the browser decides the width from the visible rows.
- `Sheet` has no place for column widths.

## 3. Part A: fill handle

- A small square at the lower right corner of the selection. Dragging extends the selection along **one** axis, down, up, right or left, with an outline of the target.
- On release the new cells are written as one `SET_CONTENT` operation: one version, one undo.
- Not shown to viewers, while editing a cell, or in an old version. Keyboard alternative: `Ctrl+D` fills down and `Ctrl+R` fills right inside the selection.
- Over 10,000 cells: the same notice as for a large paste.

| Source line                            | Result                                   |
| -------------------------------------- | ---------------------------------------- |
| Formulas                               | references shift, `$` stays, as in paste |
| One number                             | copied                                   |
| Two or more numbers with an equal step | the series continues                     |
| Anything else                          | the block repeats                        |

Each column (or row, when filling sideways) is judged separately. Dates are text and repeat like any other text. Steps are computed so that `0.1`, `0.2` continues with `0.3`, not `0.30000000000000004`.

Code: `frontend/src/sheet/grid/fillCells.ts` for the rules, next to `pasteCells.ts`; the handle in `features/sheet/components`.

## 4. Part B: contract

**Cell format**

```ts
{ bold?: true, italic?: true, align?: 'LEFT' | 'CENTER' | 'RIGHT',
  number?: 'NUMBER' | 'CURRENCY' | 'PERCENT', fill?: one of 8 colour names }
```

No format is `null`. Fill is a name, not a code, so each colour has a light and a dark value in `index.css`.

**Stored cell**: `{ content, contentVersion, format?, formatVersion? }`. `contentVersion` is 0 for a cell that has only a format. The conflict and undo code looks up an author by this number, so it must skip 0. Old rows stay valid, so existing data needs no conversion.

**Operations** (changed while building: formats travel in their own list beside the contents, so every place that reads contents stays as it was)

- `SET_CONTENT` gets an optional `formats` list next to `cells`; at least one of them has entries. Pasting and filling write both as one action.
- Content and format are checked for conflicts separately, as `CLAUDE.md` requires: a cell can have its format accepted and its content rejected. Rejected formats come back in `rejectedFormats`, without "Show mine".
- New `SET_COLUMN_WIDTH { column, width }`, 40 to 600 pixels, `null` for the default. The last accepted width wins: no data is lost.
- `Operation.previous` keeps the old contents. A new column `previousLook` keeps the old formats of the changed or deleted cells and, when widths change, all widths before the change.
- The body limit becomes 2 MB in the backend and in nginx: 10,000 fully formatted cells take about 1.1 MB.

**Database**: one migration adds `Sheet.columnWidths Json @default("{}")`, for example `{"2": 180}`, and `Operation.previousLook Json?`. A missing column has the default width of 112.

## 5. Part B: history, undo, structure

- `SheetState` holds content and format per cell, plus column widths. `stepBack`, `withLinesMoved` and `returnLines` carry all three.
- Inserting or deleting columns moves widths. Deleting stores the removed formats and widths in the log, so undo returns them.
- Restore brings back contents, formats and widths. Undo of a format skips cells whose format someone else has changed since.
- The version list says "format" or "column width" for such versions. Changed cells are highlighted as now.
- Catching up counts formatted cells towards the same limit as changed contents.

This is the riskiest part. The random-history test in `shared` is extended with formats and widths before any interface work.

## 6. Part B: showing numbers

| Format            | Ukrainian     | English      |
| ----------------- | ------------- | ------------ |
| none              | `12000,5`     | `12000.5`    |
| `NUMBER`          | `12 000,5`    | `12,000.5`   |
| `CURRENCY`        | `12 000,50 ₴` | `₴12,000.50` |
| `PERCENT` of 0.25 | `25%`         | `25%`        |

- Only the display changes. Formulas, `CONCAT`, the formula bar, the clipboard and the CSV file use the exact value.
- A format has no effect on text and errors. Formatters are created once per language and format, not per cell.
- Numbers go right and text left unless an alignment is set.

**Toolbar**: undo and redo stay; then B, I, alignment, `1 234,5`, `₴`, `%`, fill. Buttons show the state of the active cell (`aria-pressed`). `Ctrl+B` and `Ctrl+I` work by physical key, as undo does. Clicking a format that is on turns it off.

**Width**: drag the right edge of a column header. The browser shows the width while dragging and sends one operation on release. The edge is a focusable `separator`; arrows change the width by 10. The table switches to a fixed layout with a `<colgroup>`.

**CSV**: formats and widths are not exported.

## 7. Stages

| Stage | Who      | Work                                                                      |
| ----- | -------- | ------------------------------------------------------------------------- |
| A1    | frontend | fill rules, handle, `Ctrl+D`, `Ctrl+R`                                    |
| A2    | planner  | review, merge                                                             |
| B0    | planner  | shared: contract, applying, rebuilding with formats and widths, migration |
| B1    | backend  | storing, conflicts, structure changes, restore, undo                      |
| B2    | frontend | store, number display, toolbar, column width                              |
| B3    | frontend | paste and fill carry formats                                              |
| B4    | planner  | review, trial with two users, merge                                       |

B1 and B2 can run at the same time after B0.

## 8. Tests

- Fill: series, `0.1` steps, backwards, formulas with `$`.
- Shared: random histories with formats and widths come back exact; one cell with an accepted format and a rejected content.
- Backend: `SET_COLUMN_WIDTH` and a format change for every role; undo of a deleted column returns formats and width.
- Display: the table in section 6, including the English `₴`.
- The convergence test sends formats and widths too.

## 9. Decisions

Mark, 2026-12-26:

1. Two features, the fill handle first.
2. Dates are not extended when filling: not worth the effort.
3. Decimals were left to the planner: thousands and percent show up to 2, currency always 2.
4. ₴ is the only currency.
5. A fixed palette of 8 fill colours.
6. The migration for column widths and the 2 MB limit are allowed.
