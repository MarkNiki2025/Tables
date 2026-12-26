# Implementation Plan: CSV Import and Export

Status: **approved by Mark on 2026-12-26, with the answers in section 9.** Branch for the work: `feat-csv`, from local `main`.
Read `CLAUDE.md` first. If this plan and `CLAUDE.md` disagree, stop and ask Mark.

## 1. Goals

- **Import** from the sheet list: choose a file, see a preview, create a new sheet.
- **Export** the computed values of a sheet.
- Large files must not freeze the server. Quotes, line breaks inside cells, encodings and delimiters work correctly. Nothing dangerous runs in Excel or Google Sheets.

Out of scope: importing into an existing sheet, exporting formulas or formats, XLSX.

## 2. Facts about the current code

- **Text that starts with `=` cannot be stored today.** Every content that starts with `=` is a formula. Importing `=1+1` "as plain text", as the mockup asks, needs a new sheet rule.
- `+` and `@` do not start formulas here, but `+5` is read as the number 5, so a phone number would lose its plus.
- `SheetsService.create` makes an empty sheet at version 0. All content must come from an operation.
- `writeManyRows` writes many rows in one statement. `KeyedQueue` runs heavy work one at a time.
- The JSON body limit is 1 MB. `nginx.conf` sets no body size, and nginx's own default is also 1 MB, so a larger file would be refused before it reaches the backend.
- `SheetCalculator` works in Node. The server has no worker thread yet.
- The 260,000 filled cell limit is written in `CLAUDE.md` but not enforced on edits. Import must enforce it itself.
- `TextDecoder` in Node and browsers reads UTF-8, UTF-16 and Windows-1251. No library is needed for encodings.

**Measured on this PC**, one run of a prototype: a file of 4.1 MB with 260,000 cells, some of them quoted, is decoded and parsed in about 60 ms.

## 3. New sheet rule: a leading apostrophe means text

As in Google Sheets, `'=1+1` is the text `=1+1`. The cell shows the text without the apostrophe; the formula bar and the editor show it with the apostrophe. The rule lives in `shared`: `readTypedValue` for the value and one function that marks a text. A sheet that already has text starting with an apostrophe will show it without the first one.

## 4. The parser

Our own, in `shared/src/csv/`, about 150 lines, used by both the preview and the server. It accepts text in pieces, so memory does not grow with the file. It handles `""` inside quotes, delimiters and line breaks inside quotes, `\n`, `\r\n` and `\r`, and a missing last line break. A quote in the middle of an unquoted cell is an ordinary character. `TextDecoder` removes the byte order mark, so decoding stays outside `shared`, which knows no browser or Node API.

| Option                | For                                                                                            | Against                                            |
| --------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| **Own parser**        | same rules in browser and server; easy to explain at the defence; limits checked while reading | we test it ourselves                               |
| `csv-parse` 7.0 (MIT) | mature, streams                                                                                | built for Node first; one more dependency          |
| `papaparse` 5.7 (MIT) | works in browsers, guesses the delimiter                                                       | delimiter and limits still need our code around it |

The spec does not forbid a CSV library.

**Encoding**: a byte order mark decides; otherwise UTF-8 if the whole file is valid, else Windows-1251. **Delimiter**: `;`, `,` or tab, the one that gives the most even number of columns in the first 20 rows. The user can change both, and the preview updates.

**Limits**, checked while reading: file 20 MB, 100,000 rows, 26 columns, 260,000 filled cells, 2,000 characters per cell. A file over a limit is refused whole, with the line number; nothing is cut silently. An unclosed quote is also an error with its line.

## 5. Import

1. `/import`, opened by "Import CSV" in the sheet list. The browser parses the file in a Web Worker and shows: name, rows, columns, encoding, delimiter, the first 20 rows, and how many cells will become text.
2. "Import" sends the **original file** as the request body with the chosen encoding and delimiter. The server parses it again with the same code and does not trust the preview.
3. `POST /api/sheets/import?name=…&fileName=…&encoding=…&delimiter=…`, any signed-in user, answers with the new sheet's summary. The body is read as a stream and dropped once it passes 20 MB.
4. One transaction creates the sheet and the owner, writes the rows in batches of 1,000, and logs version 1.

**Cell rules**

- Starts with `=`, `+` or `@`: stored as text with an apostrophe and counted in the warning.
- Starts with `-`: a negative number stays a number; anything else is already plain text. Not counted.
- Starts with an apostrophe: gets a second one, so nothing is lost. Exception: apostrophes followed by `=`, `+`, `-`, `@`, a tab or a line break are the escape that our export and other programs write, so they stay as they are.
- When the delimiter is not a comma, `12,5` is read as the number 12.5.

**Log**: a new change `{ type: 'IMPORT', fileName, rowCount, cellCount }` without the cells, so the log does not hold a copy of the file. Stepping back over it gives an empty sheet. History shows "CSV import", as in the mockup. It cannot be undone; the owner can delete the sheet.

**Load**: parsing happens in short pieces between chunks of the upload, so other users' requests run in between. Two imports run at once per server, the rest wait. Five imports a minute per user.

`nginx.conf` gets `client_max_body_size 20m` for this route only.

## 6. Export

- `GET /api/sheets/:id/export?locale=uk`, lowest role Viewer. The browser downloads it with the access token and saves the file under the sheet's name.
- The server reads the sheet and computes it in a `worker_threads` worker, stopped after 5 seconds of computation: `EXPORT_TOO_SLOW`. One export at a time per server, dropped if the client leaves, as large version rebuilds are.
- Values, not formulas. Errors as their text, `#DIV/0!`. Numbers unformatted. The file ends at the last filled row and column.
- UTF-8 with a byte order mark, so Excel reads Cyrillic. In Ukrainian `;` and a decimal comma, in English `,` and a decimal point.
- **Text** that starts with `=`, `+`, `-`, `@`, a tab or a line break, also after apostrophes, gets an apostrophe. Numbers, negative ones too, are left alone. Our own import reads such a file back without changes. One exception: text that looks like a number, such as `'007`, comes back as a number.

## 7. Stages

| Stage | Who      | Work                                                                           |
| ----- | -------- | ------------------------------------------------------------------------------ |
| 0     | planner  | apostrophe rule, parser and writer in `shared`, contracts, `IMPORT` in the log |
| 1     | backend  | import, export in a worker thread, limits, nginx                               |
| 2     | frontend | import page with preview, export button, history text                          |
| 3     | planner  | trial with files from Excel and Google Sheets, load check, merge               |

Stages 1 and 2 can run at the same time after stage 0. New error codes: `CSV_TOO_LARGE`, `CSV_TOO_MANY_ROWS`, `CSV_TOO_MANY_COLUMNS`, `CSV_TOO_MANY_CELLS`, `CSV_CELL_TOO_LONG`, `CSV_BROKEN_QUOTES`, `CSV_NOT_TEXT` (the bytes do not fit the encoding, or the file is not text), `EXPORT_TOO_SLOW`. Columns, a long cell and quotes carry the line number of the file.

## 8. Tests

- Parser: quotes, line breaks in cells, all line endings, and the same result when the text is cut at every position.
- Dangerous text in both directions; a negative number stays a number; export and import again give the same values.
- Backend: each limit; export for every role; a sheet too slow to compute stops without blocking other requests.
- Windows-1251 with Ukrainian letters.

## 9. Decisions

Mark, 2026-12-26:

1. Mark asked which is better. The planner's choice is our own parser, for the reasons in section 4.
2. The apostrophe rule is added to the sheet.
3. The largest file is 20 MB.
4. A file over a limit is refused whole.
5. The export follows the interface language.
6. Guests with a view-only link cannot export.
