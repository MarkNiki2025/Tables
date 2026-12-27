# Implementation Plan: Formula Hints

Status: **approved by Mark on 2026-12-27, with the recommendations below.**
Read `CLAUDE.md` first. If this plan and `CLAUDE.md` disagree, stop and ask Mark.

## 1. Goals

Typing a formula gets three kinds of help:

- a click or a drag on the grid inserts a reference;
- each reference has its own colour, in the text and on the grid;
- a hint lists functions while a name is typed and shows the parameters inside the brackets.

Only `shared` and the browser change. No new dependency, no change to the server or the database.

Out of scope: arrow keys that insert references, tooltips of the toolbar (a separate later step), localized function names.

## 2. Inserting a reference

- A click inserts `A1`, a drag inserts `A1:B3`.
- It works when the caret follows `=`, `(`, an operator or an argument separator, and no operand starts right after the caret.
- It also works right after a reference that a click has just inserted: the next click replaces that reference. The browser remembers its start and end until the user types or moves the caret.
- In every other place a click saves the cell, as it does now.

## 3. Colours

- Six colours, given in the order of first appearance. The same range written twice has one colour.
- The grid shows a frame around each referenced range.
- The field stays an ordinary `input` with transparent text. A layer under it shows the same text with coloured references. No `contenteditable`.
- Colours are added to the theme in `frontend/src/index.css`, each with a light and a dark value.

## 4. Function hint

- While a name is typed, a list shows the functions that start with it. Up and Down choose, Enter or Tab inserts `NAME(`, Escape closes the list and leaves the edit open.
- Inside brackets the hint shows the parameters of the innermost function, with the current one in bold.
- The separator in the hint is `;` in Ukrainian and `,` in English.
- Names of parameters are UI text and live in `i18n`. Function names and parameter counts come from `FUNCTION_PARAMETERS` in `shared`.

## 5. Reading a half-typed formula

`readFormulaDraft(typed, caret, locale)` in `shared/src/formula/formula-draft.ts` reads the text as the user typed it and never throws. Positions refer to the typed text.

| Field                | Meaning                                                                           |
| -------------------- | --------------------------------------------------------------------------------- |
| `references`         | start, end and range of each reference inside the sheet; a range is one reference |
| `canInsertReference` | whether a click may insert a reference at the caret                               |
| `call`               | the innermost function around the caret and the index of its argument, from 0     |
| `typedName`          | the word that ends at the caret, when no bracket follows it                       |

- Text in quotes is skipped, also when the closing quote is missing.
- It lives in `shared` because it uses the same tokens and the same search for references as the engine, so both read a formula by the same rules.
- `call.name` can be a function that does not exist, and `typedName` can be a reference such as `A1`. The browser compares both with `FUNCTION_PARAMETERS`.

## 6. Stages

| Stage | Work                                 | Who      |
| ----- | ------------------------------------ | -------- |
| 0     | This plan and the reader in `shared` | lead     |
| 1     | Click, drag and colours              | frontend |
| 2     | Function hint                        | frontend |
| 3     | Review and one browser test          | lead     |
