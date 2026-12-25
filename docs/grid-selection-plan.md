# Implementation Plan: Grid Selection, Editing and Clipboard

Status: approved by Mark on 2026-12-25. Based on `main` at `0581d6f`.

## 1. Goals

- Select a cell or a range with the mouse and the keyboard.
- Edit in the cell or in a formula bar, as in the mockup: cell name on the left, `fx` and the content on the right.
- Clear a range with Delete.
- Copy, cut and paste inside the sheet and to and from other programs. Relative references shift, `$` stays.
- Show the ranges other people have selected.

Out of scope, but not blocked: fill handle, column resizing, formatting, inserting references by clicking and colouring them, undo, inserting rows, context menu. The spec asks only for viewing on a phone.

No new package and no database change.

## 2. Facts about the current code

- **One operation holds at most 100 cells** (`CHANGED_CELLS_MAX`). A 10 × 11 paste is already refused.
- The server applies a change of many cells in one transaction and one version, and rejects only the conflicting cells. A test shows it for two cells.
- An operation has one `baseVersion` for all its cells. The frontend queue (`editQueue.ts`) holds one cell per edit and reports one notice per conflict.
- The server refuses the whole operation if any formula in it is broken.
- The JSON body limit is 1 MB in Express and, by default, in nginx.
- The limit of 260,000 filled cells is not checked anywhere.
- `GET operations?after=N` returns up to 200 operations of any size.
- One click opens the editor. The draft lives in `SheetCell`. A viewer's cells cannot be focused.
- Column widths depend on content, so a selection cannot be drawn from calculated coordinates.
- Presence already carries ranges. The server accepts them from viewers too; only the frontend stops that. Cursors are drawn at the top left corner only.
- Tokens keep their position in the formula, so references can be replaced without rebuilding the text.

Measured on this PC with the test database, one operation through HTTP with the limit lifted:

| Cells  | 26 wide | One column | Request |
| ------ | ------- | ---------- | ------- |
| 1,000  | 0.08 s  | 0.15 s     | 40 KB   |
| 10,000 | 0.2 s   | 0.9 s      | 410 KB  |
| 20,000 | 0.45 s  | 1.8 s      | 840 KB  |

10,000 formulas of about 45 characters: 0.27 s, 695 KB.

Also checked in Chromium on a plain `http` page: `copy`, `cut` and `paste` events arrive at a focused cell without selected text, `setData` works, and a key pressed on a cell lands in an input focused during `keydown`. `navigator.clipboard` does not exist there. WebKit has a history of not sending `copy` without a text selection, so Safari must be tried by hand.

## 3. Design

### Selection

- `sheet/selection.ts`, an external store like `presence.ts`: the active cell, the fixed corner and the opposite corner. The grid, the formula bar and presence read it.
- Each visible cell renders a small `CellSelection` child that subscribes to its own address and gets a primitive: not selected, selected with these outer edges, or active. Moving the selection re-renders only the children whose value changed, never the content.
- Ctrl+A selects all rows the grid shows at that moment. Rows added later are not included. Copy and Delete look only at filled cells, so the size of the sheet does not matter.
- When another user's edit adds rows, the selection stays.

### Keyboard and mouse

| Input                         | Selecting                                  | Editing                                     |
| ----------------------------- | ------------------------------------------ | ------------------------------------------- |
| Arrows                        | move                                       | typing: save and move; after F2: move caret |
| Shift + arrows, Shift + click | extend the range                           | text selection                              |
| Tab / Shift+Tab               | right / left                               | save, then right / left                     |
| Enter / Shift+Enter           | open the editor / up                       | save, then down / up                        |
| Home / End                    | first / last column                        | start / end of the text                     |
| Ctrl+Home / Ctrl+End          | A1 / last filled cell                      | browser default                             |
| Page Up / Page Down           | one screen                                 | browser default                             |
| F2, double click              | open with the content                      |                                             |
| A character                   | open and replace the content               |                                             |
| Esc                           | cancel a cut; the next Tab leaves the grid | close without saving                        |
| Delete, Backspace             | clear the filled cells of the range        | browser default                             |

- While a formula is typed, arrows move the caret. Inserting references with them belongs to the formula editor step.
- One click selects and no longer opens the editor. Dragging extends the range and scrolls near the edge.
- A character key opens an empty editor inside `keydown`, and the browser itself types the character. This keeps other layouts and input methods working.

### Editing and the formula bar

- `sheet/cellEditor.ts` holds the draft, the address, the version seen when it opened, and whether it was opened by typing or by F2. The cell and the bar show the same draft.
- The draft no longer depends on a mounted row, so scrolling cannot lose it.
- The bar shows the entered content of the active cell in the user's locale.

### Accessibility and phones

- The table gets `role="grid"`, cells `gridcell`, `aria-selected`, `aria-colindex` and `aria-multiselectable`. Focus is on the active cell with a roving `tabindex`.
- The active row stays mounted, as the row being edited does now. After a jump the grid scrolls first and focuses the cell once it is mounted.
- Viewers select and copy. Editing keys, Delete, cut and paste do nothing, and the bar is read-only. Their selection is shown to others.
- On touch a tap selects and a drag scrolls. A tap on the bar edits.

### One action, one operation

- The limit rises from 100 to **10,000 cells**. A larger paste, cut or clear is refused before sending, with a notice that gives the limit. It is not split, because one action must be one version. The client also refuses a request close to 1 MB.
- The queue holds edits of many cells. The waiting content, seen versions and answers stay per cell.
- **A seen version per cell.** With one version for a whole range, a waiting edit of one cell would force the oldest version on all of them, and the user would get a conflict with their own edit. A cell in the request may carry its own `baseVersion`; it is left out when equal to the common one. It is used for checking only and is neither stored nor sent to others.
- **Partial conflict.** Cells nobody touched are saved, the rest are not. One notice says how many and who changed them, and one button restores all of them as one operation.
- **Broken formulas.** If pasted text contains one, nothing is pasted, and the notice names the cell.
- `GET operations` stops at 20,000 cells and answers with an empty list, which already means "load the whole sheet".

### Copy and paste

- Only clipboard events are used. They need no permission and work without HTTPS, for example over a local network address. A copy button in a later context menu will need `navigator.clipboard`, which needs HTTPS or `localhost`.
- Outside, the text is TSV with the shown values: `1,5` in Ukrainian, results instead of formulas. A cell with a tab, a quote or a line break is quoted. Copying stops at the last filled row and column of the range.
- Inside the sheet the copied contents are also remembered. If the pasted text is the same as the copied one, formulas are pasted with shifted references. In another tab or sheet the values are pasted.
- Text from outside is read as TSV with quotes and both kinds of line breaks, then goes through `toCanonicalContent`, as if typed. A line break inside a cell becomes a space, because the editor has one line.
- One copied cell fills the selected range. A block repeats if the range is an exact multiple of it. Otherwise it is pasted once from the top left corner.
- Pasting an empty cell clears the target.
- Past the last row the sheet grows, up to 100,000. **Past column Z or row 100,000 the paste is refused** and the notice says why, because silently cutting off data is worse.

### References

`shared/src/formula/move-references.ts`, two pure functions over the tokens:

- `shiftReferences(formula, { rows, columns })` for copy and later for fill. A reference that leaves the sheet becomes `#REF!`; for a range, the whole range does.
- `followMovedCells(formula, block, { rows, columns })` for cut. A single reference follows if its cell is in the block, a range only if it is entirely inside. A range that is moved only partly keeps its address; one guide to Google Sheets describes the same, Google's own documentation does not cover it. Inserting rows will need a similar walk over the tokens.

A word before `(` is a function name, and text in quotes is left alone.

### Cut

- Cut marks the range with a dashed border. Nothing changes until paste, and Esc cancels it.
- Pasting a cut writes the target, clears the source and updates the formulas that pointed at the moved cells, all in one operation. The client already has all contents, so it finds these formulas itself.
- **A move must be saved whole or not at all.** If the target cell were refused and the source cleared, the value would be gone. The request gets an optional `allOrNothing: true`: one conflict refuses everything, and the notice offers to try again.
- A formula that somebody else adds at the same moment, pointing at the old place, does not follow.
- Many dependent formulas count towards the 10,000 cells.

## 4. Changes by side

**Shared:** `document/limits.ts`, `contracts/operation.ts` (a request schema with the two optional fields; stored and sent operations stay as they are), `document/apply-change.ts`, `formula/move-references.ts`.

**Backend:** `operations.service.ts`: the new fields, also when an operation is repeated, and the limit in `listMissed`.

**Frontend:**

- `sheet/`: `selection.ts`, `cellEditor.ts`, `clipboard.ts` (TSV and the remembered copy), `pasteCells.ts` (block, repeating, moving); changes in `editQueue.ts`, `openSheet.ts`, `presence.ts`.
- `pages/editor/components/`: `FormulaBar.tsx`, `CellSelection.tsx`; `SheetGrid.tsx`, `SheetCell.tsx`, `RemoteCursors.tsx` change.
- `pages/editor/hooks/`: `useGridKeyboard.ts`, `useRangeDrag.ts`, `useClipboard.ts`.
- `i18n/`: both languages.

## 5. Stages

Each ends with types, lint, tests and a commit.

0. **Shared contract and references.** Then backend and frontend can work at the same time.
1. **Backend.** The two fields, the larger limit, the cut-off for missed operations.
2. **Selection and editing.** Mouse, keyboard, formula bar, Delete, edits of many cells.
3. **Clipboard.** Copy and paste, then cut with following references.
4. **Other people's ranges and browser tests.**

## 6. Accepted when

1. Everything in the keyboard table works, also across rows that are not mounted.
2. Moving the selection does not render the content of any cell again.
3. Clearing or pasting 10,000 cells is one version, and 10,001 is refused with a notice.
4. If one of three pasted cells was changed by someone else, two are saved, one notice appears, and restoring works.
5. An edit still waiting to be sent, followed by a paste over the same cell, gives no conflict with the user's own edit.
6. `=A1+$B$1` copied one row down becomes `=A2+$B$1`; copied off the sheet it contains `#REF!`.
7. After cutting `A1` to `C5`, `=A1` elsewhere becomes `=C5`. If someone changed `C5` meanwhile, nothing changes and nothing is lost.
8. A block copied to LibreOffice and back keeps tabs, quotes and Ukrainian decimals.
9. A viewer can select and copy, and the server still refuses their edits.
10. Two users see each other's ranges.

Tests: `shared` for both reference functions and `applyChange`; the server for the new fields with every role and for repeated operations; the store for waiting edits of many cells, conflicts and moves; the random convergence test gets range edits and moves; TSV round trips; Playwright for the keyboard, copy and paste, and a remote range. Existing tests that open a cell with one click and find it as a button are updated to the new behaviour, not removed.

By hand: Safari, a screen reader, LibreOffice or Excel, a phone.

## 7. Risks

- **Safari** may not send `copy` without a text selection. If so, the grid needs a small hidden selected text; only `useClipboard.ts` changes.
- **Large pastes** hold the sheet's lock for up to about a second on this PC, and other edits wait.
- **Known limit, for the README:** when more than 10 very large pastes reach one sheet at the same moment, some can still get a 500, probably because all 10 database connections wait for the sheet's lock; meanwhile edits of other sheets wait too. Nothing is half-saved and the browser tries again. A queue per sheet in the server's memory would fix it.
- **260,000 filled cells** becomes easier to reach. Checking it needs a counter or a full count, so it is left for the CSV import step, where it matters most.
- **TanStack Virtual** is forbidden by the spec. Selection only uses "scroll to this row" and "keep this row mounted", so replacing it later stays possible.

## 8. Decisions

Mark approved these on 2026-12-25:

1. Formulas follow cells that were cut and pasted, as in Google Sheets.
2. One action changes at most 10,000 cells. More is refused with a notice.
3. A paste that does not fit up to column Z is refused with a notice, not cut off.
