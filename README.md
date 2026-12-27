# Gridly

Collaborative spreadsheets, a small analogue of Google Sheets: formulas, several people editing one sheet at the same time, and an interface in Ukrainian and English. It is a training project built from a written specification.

- [What works now](#what-works-now) and [what is not built yet](#not-built-yet)
- [Getting started](#getting-started), [commands](#commands), [tests](#tests), [Docker](#the-whole-project-in-containers)
- [How it works](#how-it-works) and [answers to the specification's questions](#answers-to-the-specifications-questions)
- [Deviations from the specification](#deviations-from-the-specification) and [known limits](#known-limits)

## What works now

- **Accounts:** registration, sign-in, sign-out, Ukrainian and English, light and dark theme.
- **Sheets:** a list of your sheets with a search by name; creating, renaming and deleting them.
- **Grid:** 26 columns and 1,000 rows, growing up to 100,000 rows as you scroll or paste. Selecting ranges with the mouse and keyboard, a formula bar, clearing a range.
- **Clipboard:** copy, cut and paste. The clipboard holds tab-separated text, so text in that form can be pasted in and out; this was tested with a plain text field, not with other spreadsheet programs. Copied formulas shift their references, and formulas follow cells that were cut and pasted.
- **Filling:** drag the small square in the corner of the selection, or press `Ctrl+D` (down) and `Ctrl+R` (right). Formulas shift, and a series such as 1, 2 continues.
- **Formatting:** bold, italic, alignment, eight fill colours, and numbers with thousands separators, in hryvnias or as percent, shown by the rules of the chosen language. `Ctrl+B` and `Ctrl+I` work too. Copying, filling and cutting carry the format.
- **Column width:** drag the edge of a column header, or use the arrow keys on it.
- **Formulas:** `SUM`, `AVG`, `MIN`, `MAX`, `COUNT`, `IF`, `ROUND`, `CONCAT`, ranges, `$` references, and the errors `#DIV/0!`, `#REF!`, `#NAME?`, `#VALUE!`, `#CYCLE!`.
- **Help with formulas:** while a formula is typed, a click or a drag on the grid inserts a reference where one fits, and each reference has its own colour in the text and on the grid. A list suggests function names (arrows, then `Enter` or `Tab`), and inside the brackets a hint shows the parameters.
- **Working together:** accepted edits appear for everyone at once, each person sees who else is in the sheet and which cells they have selected, and conflicts are reported. After a lost connection the browser fetches what it missed and sends the edits that were waiting.
- **Rows and columns:** inserting and deleting them from the menu that opens with a right click on a cell. Formulas follow the shift.
- **Version history:** every saved action is a version with its author and time. Any member can open a version, with its changes highlighted; owners and editors can restore it.
- **Undo and redo:** buttons, `Ctrl+Z`, and `Ctrl+Y` or `Ctrl+Shift+Z` (`Cmd` on a Mac), for up to 100 of your own actions. Other people's changes are not undone.
- **Roles:** the server checks Owner, Editor and Viewer on every request.
- **Sharing:** the owner invites people by email as an editor or viewer, changes their role or removes them, and can create a view-only link that works without an account. A changed role or removed access takes effect in open tabs at once. Emails need [Gmail settings](#emails-through-gmail).
- **CSV:** importing a file as a new sheet, with a preview where the encoding and the delimiter can be changed, and exporting a sheet's values. Any member can export; guests with a link cannot.

## Not built yet

Planned, but not in the code:

- dates as cell values, and currencies other than the hryvnia
- tooltips for the toolbar buttons
- the optional extras: charts, conditional formatting, localized function names, cell comments

The grid has not been checked on a phone, in Safari or with a screen reader.

## Getting started

You need:

- Node.js 22.22.2+, 24.15+ or 26+
- Docker with Docker Compose

```bash
npm install
cp docker/.env.example docker/.env
npm run dev
```

Open http://localhost:5173. The `/status` page shows whether the server and the database work. The server listens on port 3000, and Vite passes requests to `/api` on to it.

If port 5432 is taken, change it in three places in `docker/.env`: `POSTGRES_PORT`, `DATABASE_URL` and `TEST_DATABASE_URL`.

### Emails through Gmail

Invitations are emailed through a Gmail account. Without these settings everything else works, and `npm run dev` writes each invitation link to the server log, so you can open it yourself: look for `Email is not configured, open the link yourself`.

To send real emails:

1. Turn on [2-Step Verification](https://myaccount.google.com/signinoptions/twosv) for the Google account.
2. Create an [app password](https://myaccount.google.com/apppasswords). It is 16 letters; the usual account password does not work here.
3. Put the values in `docker/.env`, which git ignores, and restart the project:

```
SMTP_USER=you@gmail.com
SMTP_PASS=the app password
MAIL_FROM=Gridly <you@gmail.com>
```

`MAIL_FROM` may stay empty; then the sender is `SMTP_USER`. Links in emails start with `APP_URL`.

The containers started with `npm run docker:up` read the same settings, but they run in production mode and never write invitation links to the log. Without Gmail settings an invitation cannot be opened there; a view-only link still works.

### Test accounts

After the first `npm run dev`, create them in another terminal:

```bash
npm run seed -w backend
```

| Email               | Password       | Language  |
| ------------------- | -------------- | --------- |
| `olena@example.com` | `gridly-olena` | Ukrainian |
| `taras@example.com` | `gridly-taras` | English   |

Each account owns one small sheet. Taras can edit Olena's, and Olena can only view his. To see live editing, sign in as each of them in two different browsers, or in a normal and a private window, and open Olena's sheet.

These passwords are public, so the command refuses to run with `NODE_ENV=production`.

## Commands

| Command              | What it does                                                            |
| -------------------- | ----------------------------------------------------------------------- |
| `npm run dev`        | starts PostgreSQL, applies migrations, runs the server and the frontend |
| `npm run build`      | builds all packages                                                     |
| `npm run typecheck`  | checks types                                                            |
| `npm run lint`       | runs ESLint                                                             |
| `npm run format`     | formats the code with Prettier                                          |
| `npm test`           | starts PostgreSQL and runs all tests except the browser ones            |
| `npm run test:e2e`   | runs the browser tests                                                  |
| `npm run db:up`      | starts only PostgreSQL                                                  |
| `npm run db:down`    | stops PostgreSQL and keeps the data                                     |
| `npm run db:migrate` | applies migrations to the development database                          |

To start again with an empty database, run the command below, then `npm run dev` and the seed. **It permanently deletes all data:**

```bash
docker compose -f docker/compose.yml down -v
```

To open the database console (`\dt` lists the tables, `\q` leaves):

```bash
docker exec -it gridly-postgres-1 psql -U gridly -d gridly
```

## Tests

- `shared`: the formula engine, references, languages and the rules for applying changes. No browser or database.
- `backend`: the API and live updates against a real PostgreSQL and real sockets, in a separate test database.
- `frontend`: the sheet store, clipboard and pages in a simulated browser.
- `e2e`: Playwright, several people in one sheet in a real browser.

No test sends real email, even when Gmail is set up.

The browser tests need Chromium, downloaded once:

```bash
npx playwright install chromium
```

`npm run test:e2e` builds the project, creates a temporary database, uses free ports and removes the database at the end. The development database is not touched, and `npm run dev` can keep running.

## The whole project in containers

This runs the application as on a real server. For development `npm run dev` is more convenient.

| Command                            | What it does                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------- |
| `npm run docker:up`                | builds the images, applies migrations, runs everything on http://localhost:8081 |
| `npm run docker:down`              | stops all the project's containers, including the database, and keeps the data  |
| `docker logs -f gridly-backend-1`  | follows the server log                                                          |
| `docker logs -f gridly-frontend-1` | follows the nginx log                                                           |

Run `npm run docker:up` again after changing the code. The database is shared with `npm run dev`, so the accounts are the same.

The server runs with `NODE_ENV=production` there, so the sign-in cookie is `Secure`, while the page is opened over plain HTTP. Whether a browser keeps such a cookie on `localhost` depends on the browser: Safari was seen losing the sign-in on port 8081, and other browsers were not checked systematically.

## How it works

| Folder     | What is in it                                                                              |
| ---------- | ------------------------------------------------------------------------------------------ |
| `shared`   | request schemas, the rules for applying changes and the formula engine, used by both sides |
| `backend`  | NestJS, Socket.IO, Prisma and PostgreSQL                                                   |
| `frontend` | React, Vite, Tailwind CSS, TanStack Query and TanStack Virtual                             |
| `e2e`      | browser tests                                                                              |
| `docker`   | Compose, images and nginx                                                                  |
| `docs`     | plans and the [sign-in API](docs/api/auth.md)                                              |

**One path for every edit.** The browser sends an edit over HTTP as an operation: a unique id, the sheet version the author saw, and the new contents. The server locks the sheet, checks the role again, applies the operation, gives it the next version number and stores it, all in one transaction. After the commit it sends the operation to everyone in the sheet over Socket.IO. An operation sent twice is applied once.

**CSV.** The preview is read in a Web Worker, and the server then reads the original file again as a stream, so it does not trust the browser. The import is version 1 of the new sheet. Text that starts with `=`, `+` or `@` is stored with a leading apostrophe, which marks it as text, so a file never brings formulas in. Export is the only place where the server calculates: in a worker thread, stopped after 5 seconds, one sheet at a time.

**The conflict rule.** The edit the server accepted first wins. A cell is in conflict when somebody changed it after the version the author saw. In a change of many cells only the conflicting ones are refused, except when cells are moved: a move is saved whole or not at all, so nothing can be lost. The author gets a notice with the name of the other person and can restore their value with one button. Conflicts that arrive while the notice is shown join it, and the button restores them all. The offer stays for 15 seconds after the last conflict that joined it, and longer while the notice has focus or the pointer is on it. This is simpler to explain than merging, and nobody's value disappears silently.

**Old versions.** No copies of the sheet are kept. Each operation stores the content it replaced, so an old version is rebuilt by walking back from the current sheet, newest change first. Restoring writes the old content as a new version and never removes anything from the history. Large old versions are rebuilt one at a time, so that other sheets stay responsive.

**Undo.** An undo is an operation too, checked by the server. It returns the old content only to cells that still hold what your action wrote and that nobody else changed later. The skipped cells are reported with the name of the person who changed them.

**Languages in formulas.** The database keeps one form: English function names, `,` between arguments and `.` in numbers. It is translated only when shown or typed. In Ukrainian `=SUM(1,5;A2)` is stored as `=SUM(1.5,A2)`, and an English user sees it that way. So people with different languages share one sheet, and the engine knows one syntax. Function names are English in both languages.

**Sign-in.** The access token (a JWT, 15 minutes) is checked without a database query and lives only in the page's memory. The refresh token (30 days) is in an `HttpOnly` cookie, and the database stores only its hash. Each refresh replaces it, and using an old one ends the whole session, so a stolen token does not last. The price: after sign-out an access token that was already issued stays valid for up to 15 minutes.

## Answers to the specification's questions

**What happens with `A1 = B1` and `B1 = A1`, or with a cycle of ten cells?**
Every cell of the cycle shows `#CYCLE!`, whatever its length. The formulas are saved, because a cycle is a value and not a reason to refuse an edit. Formulas outside that use these cells get the error by the usual rules. When someone breaks the cycle, the cells are calculated again. Cycles are found with Tarjan's algorithm without recursion, so a long chain cannot overflow the stack.

**How is only what is needed recalculated, and in what order?**
The engine remembers which formulas use each cell and each range. After a change it follows these links to collect the affected formulas, then calculates each one after the formulas it depends on. The rest is not touched. A chain of 10,000 formulas is covered by a test.

**What travels between client and server, values or formulas, and where is the calculation?**
Only what was typed: text, numbers and formulas. Results are never sent or stored. Each browser calculates in a Web Worker, so the page stays responsive, and a calculation longer than 5 seconds is stopped with a notice. Outside CSV export, the server only checks that a formula is written correctly. All browsers use the same engine, so they get the same results.

**Two people change `C4` at the same moment. Who wins, and how does the other one learn about it?**
The one whose edit reached the server first. The other gets a notice with that person's name, sees the winning value and can restore their own with a button. The button stays for 15 seconds after the last conflict in the notice, and longer while the notice has focus or the pointer is on it. While someone is typing in a cell, another person's change does not replace the text.

**A row is inserted above row 3. What happens to formulas, history and undo?**

- **Formulas:** references to row 3 and below move down by one, and a range that spans row 3 grows. Deleting a row turns references to its cells into `#REF!`.
- **Edits on their way:** an edit that someone sent before seeing the new row is moved to the right cell by the same rule.
- **History:** the insert is one version, with its author. Older versions open as they were, before the row existed.
- **Undo:** undoing the insert deletes the row, unless someone else has filled it or inserted a line inside it. Undoing an older edit finds its cells at their new address. Undoing a delete returns the row with its content and gives the formulas their references back.

**How do you avoid redrawing 26,000 cells on every change?**
Only the rows in view and a few around them exist on the page. Each cell reads its own content and value from the store and is rendered again only when one of them changes. Moving the selection or another person's cursor does not render the contents of cells.

**How does `=SUM(A1;B1)` look in Ukrainian, and what does the server store?**
It looks exactly like that, and the server stores `=SUM(A1,B1)`. In Ukrainian a comma is the decimal sign, so `=SUM(A1,B1)` typed there is reported as a mistake, with the caret placed on it.

**What does `=SUM(A1:ZZ999999)` do?**
It gives `#REF!` at once, because the range leaves the sheet, which ends at column Z and row 100,000. Nothing is looped over. A range inside the sheet looks only at filled cells. A formula can have at most 2,000 characters and 64 levels of nesting, checked before calculating.

**How can all this be tested without a browser?**
The engine and the rules for applying changes are plain functions in `shared`, without React, a server or a database. The sheet store receives its connection and calculation from outside, so a test connects three simulated clients to a simulated server, with random edits, delays, lost answers and broken connections, and checks that all end with the same sheet. The real server is tested over HTTP and sockets.

## Deviations from the specification

- **TanStack Virtual.** The specification forbids it. It was chosen knowingly, to spend the time on formulas and synchronization. It only decides which rows are mounted; selection, keyboard and editing are our own, so it can be replaced.
- **Express runs inside NestJS**, as its HTTP layer.
- **One server process.** Who is in which sheet is kept in memory, so a second process would need a shared channel.
- **Unsaved edits survive a lost connection, but not closing the tab.**

## Known limits

- One action changes at most 10,000 cells. More is refused with a notice.
- Restoring more than 10,000 refused cells at once is saved in parts, so it becomes several versions instead of one.
- Changes to one sheet are applied one at a time, so a very large paste or a row inserted into the largest sheet makes other edits of that sheet wait for seconds.
- Undo steps live in the browser tab and are lost when the page is reloaded. The version history stays.
- A very old version of a very large sheet cannot be opened or restored: the filled cells multiplied by the row and column changes since then may be at most 3,000,000. In the largest sheet that is 11 such changes back.
- An old version can show a few extra empty rows at the bottom. Its content is exact.
- Deleting rows or columns with more than 10,000 saved cells and formulas cannot be undone, only restored from the history.
- Undoing an insert is an ordinary delete, so a range that reached the edge of the sheet can become shorter, and formats or widths pushed over that edge do not return. Restoring a version keeps it exact.
- Renaming or deleting a sheet does not use that queue.
- The open sharing window does not update by itself when someone joins. Open it again to see them.
- Sending an invitation again always makes it valid for 7 days.
- Edits from your own other tab can still count as a conflict.
- A sheet may have up to 260,000 filled cells. An edit, undo or restore that would go over the limit is refused whole. Formatted empty cells do not count.
- A CSV file may have up to 20 MB, 100,000 rows, 26 columns and 2,000 characters in a cell. A larger file is refused whole.
- CSV carries values only: no formulas, formats or column widths. Numbers are written with 15 significant digits. Text that looks like a number, such as `'007`, becomes a number when the file is imported again.
- To keep other programs from running text as a formula, export puts an apostrophe before text that starts with `=`, `+`, `-` or `@`. Those programs show the apostrophe.
- In a Ukrainian export with a single column, decimal commas can be taken for delimiters. Choose the semicolon in the preview.
