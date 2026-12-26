# Implementation Plan: Version History, Undo and Redo

Status: **approved by Mark on 2026-12-26, with the answers in section 11.** Branch: `feat-history`, from local `main` at `3428d87`.
Read `CLAUDE.md` first. If this plan and `CLAUDE.md` disagree, stop and ask Mark.

## 1. Goals

- **History**: who changed what and when, newest first, in pages. Open any version, see what it changed, restore it.
- **Undo and redo** of the user's own actions only. Other people's edits are never undone.
- One user action is one version. Restoring and undoing add a new version; the log is never modified.

Out of scope: naming versions, comparing two versions, undo after a page reload, deleting old history.

**No new package and no schema change.** The operation contract does change (section 3).

## 2. Facts about the current code

- **Every operation already stores what it replaced.** `Operation.previous` holds the old content of each changed cell. For a structure change it holds the deleted cells and the formulas that shifting back would not restore. So any old version can be rebuilt by walking back from the current sheet.
- **There is one bug in that data, to fix first.** `followInRow` (`follow-formulas.ts`) saves a formula only if the change altered it. A formula that reaches the edge, such as `=SUM(A2:A100000)` or `=SUM(A1:Z1)`, stays the same on insert, but the reverse step turns it into `=SUM(A2:A99999)`. In a prototype with such formulas, all 300 random histories came back wrong; with unchanged formulas checked too, all 300 were exact. Structure changes saved before the fix keep this gap, for such formulas only.
- `Operation` has the author and the time. The row count before an edit that grew the sheet is not stored.
- `carryCell` and `carryStructureChange` move a request through later structure changes. More than 5 of them give `SHEET_OUTDATED`.
- A browser that missed too much reloads the whole sheet (`reloadAfterAbsence`).
- The edit queue sends one request at a time, so a request waits until all earlier ones have their versions.
- `createOpenSheet` gets `load`, `send` and `live` from outside, and a viewer cannot edit. The same store can show an old version.
- The editor page has no toolbar yet.

### Measured on this PC

Largest sheet allowed: 260,000 cells in 100,000 rows. Temporary PostgreSQL database, prototype code.

| Step                                                        | Time      |
| ----------------------------------------------------------- | --------- |
| Page of 50 versions, 3 cells each (summary read in SQL)     | 3 ms      |
| Page of 50 versions, 10,000 cells each, loaded whole        | 0.3 s     |
| Read `previous` of 100 operations of 10,000 cells           | 0.6 s     |
| Read the whole sheet                                        | 0.3 s     |
| Walk back over one edit of 10,000 cells                     | 3 ms      |
| **Walk back over one structure change**                     | **0.9 s** |
| The same on a sheet of 1,000 cells                          | 3 ms      |
| Restore: delete all rows and write 100,000 back             | 1.8 s     |
| Restore: save its `previous`, 12 MB when everything differs | 0.6 s     |

## 3. Contract

Reading, in the new `history` module:

- `GET /sheets/:id/versions?before=N`: 50 entries, newest first. Entry: `version`, `author` (name only), `createdAt`, `summary`. The summary is a cell count with the first address, a structure change, or "restored vN", plus `undoes` if it was an undo.
- `GET /sheets/:id/versions/:version`: the sheet at that version in the shape of `sheetContentSchema`, plus `changedCells`, the addresses this version changed.

Writing goes through the existing `POST /sheets/:id/operations`, so there is still one write path. Two new requests:

- `{ type: 'UNDO', version }`, with `allOrNothing` beside it in the request as for edits: undo my operation `version`. **Redo is the same request aimed at the undo itself**, so it needs no code of its own on the server.
- `{ type: 'RESTORE', version }`: make the sheet equal to that version.

What is saved in the log:

- Undo of an edit: an ordinary `SET_CONTENT`. Undo of an insert: an ordinary delete. Other browsers need nothing new for these.
- Undo of a delete: an insert with a new optional field `cells`, the content to put back after the shift.
- Restore: `{ type: 'RESTORE', version, rowCount, previousRowCount, movesLines }`. `movesLines` is true if any structure change happened after the restored version. Its `previous` holds the cells that differed.
- An undo also carries `undoes: version`. The history shows it, and a repeated request is recognised by it.

New codes: the refusal `UNDO_TOO_LARGE` (section 6) and the HTTP error `VERSION_TOO_FAR`, for opening, restoring (section 4) and an undo that would cross more than 100 structure changes.

In the list of structure changes a restore appears only if it moved lines, as `{ type: 'RESTORE' }`. An edit lost to it is rejected with the reason `RESTORED`.

## 4. Rebuilding an old version

Walk back from the current sheet, newest operation first: reverse the structure change, then put `previous` in place. This is one function in `shared`, `stepBack(state, operation)`, used for both preview and restore.

|                 | Walk back over `previous` (**recommended**) | Snapshots every N versions     |
| --------------- | ------------------------------------------- | ------------------------------ |
| Database        | nothing new                                 | new table, migration           |
| Storage         | already there                               | up to about 12 MB per snapshot |
| Existing sheets | work, except the gap in section 2           | no snapshots for old versions  |
| Slow case       | many structure changes on a huge sheet      | bounded                        |

- Limit: current cells × structure changes to cross ≤ 3,000,000, about 9 s. Beyond it: `VERSION_TOO_FAR`, "this version is too far back". The largest sheet reaches 11 structure changes back, a sheet of 5,000 cells 600. Ordinary edits barely count.
- Snapshots can be added later without changing the contract, if this limit gets in the way.
- An old version never changes, so it is computed outside the sheet lock, from one consistent read. The work is done in batches with pauses, as in `followFormulas`, so other requests are served in between.
- The rebuilt sheet can have extra empty rows at the bottom, because growth is not logged. No content is affected.

## 5. Restore

1. Rebuild version N before taking the lock.
2. In the sheet's queue, in one transaction: lock, check the role again, compare with the current sheet, write the rows, save the operation. If nothing differs, no version is created.
3. After the commit, broadcast the operation. It is small and holds no cells: every browser, the author's too, reloads the sheet as after a long absence. A missed list that contains a restore comes back without operations, which already means "reload".

About 4 s with the lock held on the largest sheet, well inside the 20 s limit.

**Other people's waiting edits**

- No lines moved since N: normal rules. An edit of a cell the restore changed is a conflict with "Restore my value"; the rest are saved.
- Lines moved: the old address may now be a different cell, so the edit is refused and its author sees the text they typed. Writing it by the old address could overwrite the wrong cell. The same goes for an open editor. A copied range is forgotten.
- To make this work, `savedStructureChange` may also be a `RESTORE`, and `carryCell` treats one with `movesLines` like a deleted cell.

Changes made while someone looks at the preview do not block the restore. They stay in the history, and the dialog says so. Refusing would make restoring impossible in a busy sheet.

## 6. Undo and redo

**Browser.** Two stacks per tab, up to 100 actions, holding only versions (operation ids until the answer comes). Lost on reload. An accepted action goes on the undo stack and clears redo. An accepted undo goes on the redo stack, and the other way round. `Ctrl+Z`, `Ctrl+Y`, `Ctrl+Shift+Z` (with `Cmd` on a Mac) and toolbar buttons ↶ ↷. While a cell is being edited, the keys undo typing in the field, as usual.

An undo waits in the edit queue behind earlier edits and is drawn after the server's answer. It is disabled without a connection, like inserting rows, because the browser cannot know what others have changed.

**Server.** It checks that the operation belongs to this user, then:

| Undone action       | What happens                                                              | When it is skipped or refused                                                                                                                         |
| ------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Edit                | Old content returns, moved to where the cells are now                     | A cell is skipped if another user was the last to change it, or if its content is no longer what this action wrote. Its line was deleted: skipped too |
| Move by cut or drag | The same, but all or nothing                                              | Any skipped cell refuses the whole undo. Otherwise the value could vanish from both places                                                            |
| Insert              | The lines are deleted                                                     | Someone else filled them or inserted inside them: refused, with their name                                                                            |
| Delete              | The lines return with their cells, and formulas get their references back | More than 10,000 filled cells: `UNDO_TOO_LARGE`, "restore the version from the history"                                                               |
| Restore             | The version before it is restored                                         | Anyone else changed the sheet since: refused, because it would erase their work                                                                       |

- Skipped cells come back in `rejected`, as for conflicts. Notice: "Не скасовано 2 клітинки: їх змінила Олена". An undo that did nothing leaves the stack.
- If the lines of an undone insert are already gone, there is nothing to do and no notice.
- **Hardest part: undoing a delete after later structure changes**, including the user's own that were made and undone since. The content was saved with addresses from before the delete, and the later changes do not know those lines. A new shared function rewrites each later change as if the lines had never been deleted; a later delete across the gap becomes two. Then `carryCell` moves the content as usual.
- The limit of 5 structure changes does not suit undo, since own undone changes count too. Undo allows 100.

**Accepted edge cases**

- Olena types 5, Taras types 5 over it, Olena types 7 and undoes twice: the second undo also removes Taras's equal value.
- If the answer to an undo is lost, the repeat succeeds but no longer lists the skipped cells.

## 7. History panel

- Button "Історія змін" opens a panel on the right: "v248 · Олена · Сьогодні 09:14 · 2 клітинки", "вставлено рядок 3", "відновлено v240", "скасовано v247". `Intl` formats the time. "Show more" loads the next page.
- The list is TanStack Query data in `entities/sheet`; the panel is in `features/history`. A broadcast refreshes the first page while the panel is open, at most once a second.
- Choosing a version shows it in the same grid, read only: a second `createOpenSheet` with that version as `load`, the role `VIEWER` and no live connection. Its formulas are computed in their own worker. The live sheet keeps receiving changes underneath.
- Changed cells are highlighted, and so are inserted lines. For a delete the entry text says what was removed.
- "Відновити цю версію" for owners and editors, with a confirmation: "Поточний стан залишиться в історії як v251". Esc or "Назад до таблиці" closes the preview.

## 8. Permissions

| Action                 | Owner | Editor | Viewer      | Not a member |
| ---------------------- | ----- | ------ | ----------- | ------------ |
| List and open versions | yes   | yes    | yes         | `NOT_FOUND`  |
| Undo, redo, restore    | yes   | yes    | `FORBIDDEN` | `NOT_FOUND`  |

Share links do not show history; `CLAUDE.md` already says so. Emails are never sent, only names.

## 9. Stages

0. **Shared** (lead): contracts, `stepBack`, rewriting later changes for a returned delete, `carryCell` with `RESTORE`.
1. **Backend**: first the `followInRow` fix with its test, then `UNDO` and `RESTORE` in `operations`, then the `history` module.
2. **Frontend, history**: receiving a restore, panel, preview, restore button.
3. **Frontend, undo**: stacks, shortcuts, toolbar, notices.
4. **Together** (lead): review, checks, e2e, README.

Stages 0 and 1 change nothing visible. No undo or restore may be sent before every browser understands them, so stages 1 to 3 go to `main` together. The `followInRow` fix can go alone, and the sooner the better: every insert or delete made before it may be saved incompletely.

Stages 2 and 3 both change `openSheet.ts`, so one after the other.

## 10. Tests

Only where bugs are likely:

- `shared`: random histories, walked back step by step, equal every earlier state (the prototype already does this). Undo of a delete after random later changes.
- `backend`: the formula at the edge; permissions for every role; undo skips another user's cell; undo of someone else's operation is refused; restore during someone's edit; a repeated undo is not applied twice.
- `frontend`: undo and restore added to the existing convergence test.
- e2e: two people edit, Olena undoes, Taras's value stays; restoring a version is seen by both.

## 11. Decisions

Mark chose the recommended option in all four on 2026-12-26.

1. **How to rebuild old versions?** Recommended: from the previous values already stored. No migration. The price: on the very largest sheets, versions behind more than about 11 row or column changes cannot be opened. Alternative: snapshots, with a new table and more storage.
2. **Do viewers see the history?** Recommended: yes, they can open versions but not restore. Alternative: owners and editors only.
3. **Does undo survive a page reload?** Recommended: no. The history still allows restoring any version.
4. **Ask before restoring?** Recommended: yes, because it changes the sheet for everyone at once, even though it can be undone.
