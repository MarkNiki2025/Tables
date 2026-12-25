# Implementation Plan: Milestone 4, Formula Engine

Status: **steps 1 to 4 approved by Mark on 2026-12-24, step 5 started**. Base: `feat/formula-engine` from `main` at `4f3ccad`.
Read `CLAUDE.md` first. If this plan and `CLAUDE.md` disagree, stop and ask Mark.

## 1. Goals

- A cell that starts with `=` shows a computed value, and changing a cell recomputes only the cells that depend on it.
- The same engine runs in the browser and on the server. It lives in `shared`, uses no library and holds no undo or clipboard.
- A broken, endless or hostile formula never freezes a tab or the server.

Out of scope: shifting references when rows and columns are inserted or deleted, the formula editor with highlighted references, CSV export, translated function names (`СУМ`).

## 2. Steps

Each step ends with checks, a report and Mark's review before the commit.

- [x] **1. Parsing** in `shared/src/formula`: tokens, syntax tree, precedence, limits.
- [x] **2. Evaluation** in `shared/src/calc`: operators, the eight functions, ranges, errors as values.
- [x] **3. Dependencies** in `shared/src/calc`: the graph, recomputing in the right order, cycles, a chain of 10,000 cells without recursion.
- [x] **4. Languages** in `shared/src/formula`: `=SUM(1,5;A2)` typed in Ukrainian is stored as `=SUM(1.5,A2)` and shown back in the user's form.
- [x] **5. Connection**: a Web Worker in the browser, the server accepts formulas and checks them with the same parser. `FORMULA_NOT_SUPPORTED` is removed.

Step 5 is split between the backend and the frontend in section 8.

## 3. Syntax

The parser reads only the canonical form: English names, `,` between arguments, `.` in numbers.

| Precedence | Operators                  | Grouping      |
| ---------- | -------------------------- | ------------- |
| highest    | unary `-` and `+`          |               |
|            | `^`                        | right to left |
|            | `*` `/`                    | left to right |
|            | `+` `-`                    | left to right |
|            | `&`                        | left to right |
| lowest     | `=` `<>` `<` `>` `<=` `>=` | left to right |

- The unary minus binds tighter than `^`, so `=-2^2` is 4, as in Google Sheets.
- Values: numbers (`1.5`, `.5`, `1e3`), text in double quotes with `""` for a quote, `TRUE`, `FALSE`, and the five error values. `#REF!` must be readable because deleting a cell will write it into formulas.
- References: `A1`, `$A$1`, `A1:B5`. Letter case does not matter, and the corners of a range may come in any order. `$` changes nothing in a computation; it matters only when a formula is copied.
- An omitted argument, as in `IF(A1,,2)`, is a blank value.
- An unknown name without parentheses is `#NAME?`. A call keeps its name, and evaluation decides whether the function exists.

`parseFormula` returns a tree or a problem: `FORMULA_TOO_LONG`, `FORMULA_TOO_DEEP`, or `FORMULA_SYNTAX` with the position of the first unexpected character. The interface will translate these codes.

## 4. Limits

| Limit                        | Value                           | Checked                                |
| ---------------------------- | ------------------------------- | -------------------------------------- |
| Formula length               | 2,000 characters, including `=` | before reading                         |
| Nested parentheses and calls | 64                              | while parsing                          |
| References                   | 26 columns, 100,000 rows        | while parsing; outside becomes `#REF!` |
| Computation                  | 5 seconds                       | step 5, by stopping the worker         |

`SUM(A1:ZZ999999)` becomes `SUM(#REF!)` and never expands into cells. The parser knows the largest possible sheet, not the current one, so step 3 checks `rowCount`. Evaluation reads only filled cells of a range.

Long chains without parentheses, such as `1+1+1…`, are not nesting. The length limit keeps their tree below 2,000 levels, which is safe for recursion inside one formula. Chains between cells are longer, so step 3 uses no recursion there.

## 5. Error values

`#DIV/0!`, `#REF!`, `#NAME?`, `#VALUE!` and `#CYCLE!` are ordinary values. An operator or function that receives one returns it; with several, the first from left to right wins. `IF` evaluates only the chosen branch, so an error in the other one does not matter.

`COUNT` is the exception: it counts numbers and skips errors, as in Google Sheets. `#VALUE!` also covers results that Google Sheets reports with errors outside the spec: a number too large, a root of a negative number, a wrong number of arguments.

### Values

- Arithmetic turns a blank cell into 0, `TRUE` into 1 and text such as `"5"` into a number. Other text gives `#VALUE!`.
- Comparisons do not convert: any number is less than any text, and any text is less than `FALSE`. Letter case is ignored, and letters follow the Ukrainian alphabet. Numbers are compared by 15 significant digits, so `=0.1+0.2=0.3` is `TRUE`.
- `SUM`, `AVG`, `MIN`, `MAX` and `COUNT` skip text, `TRUE` and `FALSE` in referenced cells, but convert values written directly in the call.
- `CONCAT` accepts any number of values and ranges. In Google Sheets it takes exactly two.
- A text result holds at most 50,000 characters. Without this limit, 30 cells that each double the previous one would fill the memory.
- A range outside a function is `#VALUE!`; Google Sheets would spread it over neighbouring cells.

## 6. Recalculation

`SheetCalculator` keeps the typed values, the formula trees and the computed values of one open sheet. `update` takes changed cells and returns every cell whose value changed. Opening a sheet is an update with all its cells.

1. **Dependents.** For each cell and each range the calculator remembers which formulas use it. Starting from the changed cells it collects every formula that depends on them, directly or through others. Only these are computed again.
2. **Order.** Tarjan's algorithm visits the collected formulas and returns them so that a cell comes after everything it uses. It keeps its own stack instead of recursion, so a chain of 10,000 cells is safe.
3. **Cycles.** The same algorithm returns the cells of one cycle together, and each gets `#CYCLE!`. A cell outside the cycle that uses one receives the error by the usual rules.

Kahn's algorithm was considered. It also gives the order, but what it leaves over mixes the members of a cycle with the cells that only depend on it. Then the result of `COUNT` next to a cycle would depend on whether the sheet was edited or reopened.

- References count even in the branch that `IF` does not choose, so `=IF(TRUE,1,A1)` in `A1` is a cycle.
- A range is stored once with the formulas that use it, never as separate cells.
- A row the sheet does not have gives `#REF!`. A new calculator is created when the number of rows changes.

Measured in Node on the development machine: a chain of 10,000 formulas opens in 0.2 s, 100,000 row sums in 1.6 s, and 10,000 running totals `=SUM(A$1:A5)` in 1.4 s. The last case reads 50 million cells, so range functions use plain loops and arrays instead of generators.

## 7. Languages

`toCanonicalContent` runs when a user finishes typing, and `toLocalContent` when a cell is opened for editing. Only the separators change; function names, references and quoted text stay as they are.

|                   | Ukrainian | Stored and English |
| ----------------- | --------- | ------------------ |
| Between arguments | `;`       | `,`                |
| In numbers        | `1,5`     | `1.5`              |

- Every separator is replaced by exactly one character, so the position of a syntax error is the same in the typed text.
- A comma between arguments in Ukrainian, as in `=SUM(A1,A2)`, is a syntax error. Accepting it would make `=SUM(1,5)` silently mean either one number or two.
- A point in a number is also accepted in Ukrainian, because it has no other meaning there. It is shown back with a comma.
- Numbers typed without a formula follow the same rule: `1,5` is stored as `1.5`. A stored number that starts with a point inside a formula, such as `=.5`, is shown unchanged.

## 8. Connection

### Contract, done first in `feat/formula-engine`

- `@gridly/shared/formula` and `@gridly/shared/calc` are package exports.
- `POST /sheets/:id/operations` may answer 400 with `FORMULA_SYNTAX` (`params.position`, counted from 0 in the stored form), `FORMULA_TOO_DEEP` or `FORMULA_TOO_LONG`. The request schema already limits content to the same 2,000 characters, so over HTTP a long formula gives `VALIDATION_FAILED`; `FORMULA_TOO_LONG` exists because `parseFormula` can return it.
- `FORMULA_NOT_SUPPORTED` stays in the contract until both sides are merged. Then it is removed together with its status, texts and test server entry.
- The database schema does not change, and only entered formulas are stored.

Each side works in its own branch and worktree and does not edit `shared` or this plan. If the contract is not enough, stop and report.

### Backend, `feat/formulas-backend`

- `backend/src/api/operations/operations.service.ts`: replace the refusal of formulas with a check of every content that starts with `=` by `parseFormula`, before the transaction. One broken formula refuses the whole operation.
- `backend/src/api/operations/utils/`: the helper that turns a formula problem into `ApiException`, if it does not fit in the service.
- `backend/src/api/operations/tests/operations.test.ts`: replace the test "refuses a formula".

Accepted when:

1. An editor saves `=SUM(1.5,A2)`, and `GET /sheets/:id` returns exactly that text without a computed value.
2. `=1+` gives 400 `FORMULA_SYNTAX` with position 3, and 65 nested parentheses give `FORMULA_TOO_DEEP`. Nothing is stored and the version does not change, also when the operation has valid cells beside the broken one.
3. `=A1` in `A1` is saved: a cycle is a value, not a refusal.
4. A viewer gets `FORBIDDEN` and a non-member `NOT_FOUND` for a formula, valid or broken.
5. Repeating an operation with a formula does not apply it twice, and a conflict returns the stored formula.

### Frontend, `feat/formulas-frontend`

- `frontend/src/sheet/calculation.worker.ts`: owns one `SheetCalculator` and answers each batch of changed contents with the changed values.
- `frontend/src/sheet/calculation.ts`: starts the worker, sends batches, and stops it when an answer takes longer than 5 seconds. The open sheet receives it as a dependency, like `load` and `send`, because jsdom has no Web Worker.
- `frontend/src/sheet/openSheet.ts`: adds `getValue` beside `getCell`. After every change of the shown contents, including a rejected edit and a reload, it sends only the cells that differ. A new `rowCount` starts a new calculator.
- `frontend/src/sheet/displayValue.ts`: turns a value into text for the current language with `toText` and, for numbers, `toLocalContent`.
- `frontend/src/pages/editor/components/SheetCell.tsx`: shows the value, opens the entered content through `toLocalContent`, and saves through `toCanonicalContent` after `parseFormula` accepts it.
- `frontend/src/pages/editor/hooks/useOpenSheet.ts`, `EditorPage.tsx` and `i18n/`: the wiring, the conflict notice in the user's form, and the notice about a stopped computation.

Behaviour:

- A formula cell shows `…` until its first value arrives.
- With a broken formula Enter keeps the editor open, shows the text of the error and puts the caret at `position`. Leaving the cell also keeps the draft and the error, but does not take the focus back. Escape discards the draft.
- After 5 seconds the worker is stopped, formula cells show `…` and a notice explains why. The next edit starts a new worker with the whole sheet.

Accepted when:

1. After `A1` changes, `B1` with `=A1*2` shows the new value at once, before the server answers.
2. `=SUM(1,5;A2)` typed in Ukrainian is sent as `=SUM(1.5,A2)`, and the editor shows it in the form of the current language. `1,5` is sent as `1.5` and shown as `1,5`.
3. An edit rejected by the server returns the previous formula and recomputes its dependents.
4. A broken formula is not sent, and the caret stands at the mistake.
5. A cell subscribes only to its own value: changing `A1` does not render cells that do not depend on it.
6. A stopped computation leaves the page responsive, and the next edit computes again.
7. No formula is computed on the main thread: outside the worker only types, `toText` and `isError` are imported from `@gridly/shared/calc`.

### After both are merged into `feat/formula-engine`

Remove `FORMULA_NOT_SUPPORTED`, run every check, and test the whole path in a browser: type a formula in Ukrainian, reload, switch to English, make a cycle and repair it.

## 9. Tests

Step 1 covers precedence, every kind of value and reference, omitted arguments, the position of syntax errors, and both limits at the edge and one past it.

Later steps must cover error propagation, ranges, cycles of two and ten cells, and a chain of 10,000 formulas.

## 10. Decisions

1. A formula with a syntax error, such as `=1+`, is not saved. The editor keeps the text open and points at the mistake, and the server refuses it too.
2. `=2^3^2` is 512: `^` groups from right to left, as a published test shows for Google Sheets. Excel gives 64.
3. There is no percent operator, because the spec does not list one. `50%` is a syntax error.
4. A computation stopped after 5 seconds leaves `…` in formula cells and a notice. Old values would look like correct ones. Approved by Mark on 2026-12-24.
