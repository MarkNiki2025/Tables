# Implementation Plan: Milestone 4, Formula Engine

Status: **steps 1 and 2 approved by Mark on 2026-12-24**. Base: `feat/formula-engine` from `main` at `4f3ccad`.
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
- [ ] **5. Connection**: a Web Worker in the browser, the server accepts formulas and checks them with the same parser. `FORMULA_NOT_SUPPORTED` is removed.

`@gridly/shared/formula` and `@gridly/shared/calc` are added to the package exports in step 5, when something outside `shared` first imports them.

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

## 8. Tests

Step 1 covers precedence, every kind of value and reference, omitted arguments, the position of syntax errors, and both limits at the edge and one past it.

Later steps must cover error propagation, ranges, cycles of two and ten cells, and a chain of 10,000 formulas.

## 9. Decisions

1. A formula with a syntax error, such as `=1+`, is not saved. The editor keeps the text open and points at the mistake, and the server refuses it too.
2. `=2^3^2` is 512: `^` groups from right to left, as a published test shows for Google Sheets. Excel gives 64.
3. There is no percent operator, because the spec does not list one. `50%` is a syntax error.
