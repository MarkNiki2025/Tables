# Implementation Plan: Sharing

Status: **approved by Mark on 2026-12-26, with the answers in section 9.** Branch for the work: `feat-access`, from local `main`.
Read `CLAUDE.md` first. If this plan and `CLAUDE.md` disagree, stop and ask Mark.

## 1. Goals

- The owner invites a person by email as Editor or Viewer, changes a role, removes a member, cancels an invitation.
- A person without an account gets the same email and joins after signing up (Mark's decision).
- One view-only link per sheet: no sign-in, live updates, no history, no emails (Mark's decision). It expires and can be revoked.
- A lost role takes effect at once, also in open tabs.

Out of scope: transferring ownership, leaving a sheet, several links per sheet, groups.

## 2. Facts about the current code

- `SheetMember` holds roles, but only `SheetsService.create` writes to it. Nobody can be added today.
- `AccessService.requireRole` guards every sheet route and runs again inside the operation transaction. HTTP needs no change when a role changes.
- **Sockets check the role only in `join`.** A removed member keeps receiving operations until the socket's access token expires, up to 15 minutes. `join` enters the room first and reads the membership again after it, so a removal during a join is already safe if the removal closes sockets after its commit.
- `closed` with `NOT_FOUND` already makes the browser stop and show that the sheet is gone.
- **Registration does not verify the email.** Anyone can register someone else's address. An account with the right email is therefore not proof; only the token from the mailbox is. Sign-up alone must never open an invited sheet.
- `RealtimeService` depends on `AccessService`. Member changes must call `RealtimeService`, so putting them in `AccessService` would make a circular dependency.
- A broadcast operation has no author name. Presence does carry names.
- `createOpenSheet` gets `load`, `send`, `fetchMissed` and `live` from outside, so a guest page can reuse it.
- Nodemailer is in the approved stack but not installed. The throttler is set up only in `auth`.

## 3. Database

One migration, two tables:

| Table        | Fields                                                                                                      |
| ------------ | ----------------------------------------------------------------------------------------------------------- |
| `Invitation` | `id`, `sheetId`, `email`, `role`, `tokenHash` unique, `expiresAt`, `createdAt`; unique (`sheetId`, `email`) |
| `ShareLink`  | `sheetId` primary key, `tokenHash` unique, `expiresAt`, `createdAt`                                         |

Both are deleted with the sheet. Tokens are 256 random bits; only the SHA-256 hash is stored, like refresh tokens. The role of an invitation is `EDITOR` or `VIEWER`, never `OWNER`.

## 4. Contract

New `shared/src/contracts/sharing.ts`. All routes start with `/api`.

| Route                                                              | Who                                      | Result                                                                                        |
| ------------------------------------------------------------------ | ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| `GET /sheets/:id/sharing`                                          | Owner                                    | members (name, email, role), pending invitations (email, role, expiry), link expiry or `null` |
| `POST /sheets/:id/invitations` `{ email, role, days: 1, 7 or 30 }` | Owner                                    | the invitation and `emailSent`                                                                |
| `DELETE /sheets/:id/invitations/:invitationId`                     | Owner                                    | 204                                                                                           |
| `PATCH /sheets/:id/members/:userId` `{ role }`                     | Owner                                    | the member                                                                                    |
| `DELETE /sheets/:id/members/:userId`                               | Owner                                    | 204                                                                                           |
| `PUT /sheets/:id/link` `{ days: 1, 7 or 30 }`                      | Owner                                    | the token, shown once, and the expiry; replaces the old link                                  |
| `DELETE /sheets/:id/link`                                          | Owner                                    | 204                                                                                           |
| `POST /invitations/view` `{ token }`                               | public                                   | sheet name, invited email, role                                                               |
| `POST /invitations/accept` `{ token }`                             | signed in                                | sheet id                                                                                      |
| `GET /shared` and `GET /shared/operations?after=N`                 | link token in the `X-Share-Token` header | content with the role `VIEWER`; missed operations                                             |

- Tokens travel in a body or a header, never in an API address, so they stay out of server logs.
- New error codes: `INVITATION_INVALID` (unknown, used or expired), `INVITATION_OTHER_EMAIL`, `ALREADY_MEMBER`, `LINK_INVALID`. Unknown, revoked and expired links give the same answer.
- The owner's own role cannot be changed or removed: `FORBIDDEN`.
- Live: the socket handshake accepts `{ token }` or `{ shareToken }`. New server event `role` with the new role.

## 5. Behaviour

**Invitation**

1. The owner sends an email address, a role and how long the invitation lives (7 days by default). Inviting the same address again replaces the token, role and expiry, and sends a new email.
2. The answer does not say whether the address has an account.
3. The row is saved first, then the email is sent. If sending fails, the invitation stays and the dialog offers "Send again".
4. The link opens `/invite#<token>`. The part after `#` never reaches a server or a `Referer` header.
5. Signed in with the same email: "Join" adds the member and deletes the invitation in one transaction. Signed in with another email: a message with the invited address and "Sign out". Signed out: sign-in or registration with the address filled in, then back to the invitation.

**Link**

- Address `/s#<token>`. We store only the hash, so the full link is visible only right after it is created. Later the dialog shows the expiry, "New link" (the old one stops working) and "Revoke".
- A guest gets the content, operations and missed operations. A guest gets **no presence**, because it holds names, and is not shown to members. History and undo are absent from the page and refused by the server.

**Open tabs**

- Role changed: send `role` to that person's sockets in the room. The page switches between editing and viewing without a reload. Queued edits of a demoted person are refused by the server and reported.
- Removed: send `closed` and take those sockets out of the room, after the commit.
- Link revoked or replaced: the same for all guest sockets of the sheet.
- A guest socket lives until the link expires or 15 minutes, whichever is sooner, then reconnects and is checked again. This also avoids `setTimeout`, which cannot wait longer than about 24.8 days.

**Rate limits**: 20 invitations per hour per owner, so the server cannot be used to send spam; 30 requests a minute per IP address on `/invitations/*` and 120 on `/shared*`.

**Email**: plain text, in the owner's interface language, with the owner's name, the sheet name and the link. The address in the link comes from `APP_URL`, never from the request's `Host` header.

## 6. Where the code goes

- `backend/src/api/sharing/`: one module, controller and service for members, invitations and links. It uses `access`, `realtime` and `mail`. A new folder, approved by Mark.
- `backend/src/internal/mail/`: a service that sends one message. No controller.
- Mail goes through an ordinary Gmail account over SMTP (`smtp.gmail.com`, port 465). No Mailpit. Gmail needs 2-Step Verification and an app password; Mark puts the values into `docker/.env` himself.
- Environment: `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `APP_URL`; `docker/.env.example` lists them, the secrets empty.
- Without the SMTP settings the project still runs: the invitation is saved and the answer says `emailSent: false`. Outside production the server also writes the link to its log, so a reviewer can try invitations without a Gmail account.
- Tests never send real email: they replace the sender.
- Frontend: `entities/member`, `features/sharing` (dialog), `pages/invite`, `pages/shared`. Both pages sit outside `SessionGate`. The shared page shows the grid with no toolbar and the words "View only".

New packages: `nodemailer` 11.4 (MIT-0, no dependencies) and `@types/nodemailer` (MIT, development only). Read the current Nodemailer documentation for timeouts before writing the transport.

## 7. Stages

| Stage | Who      | Work                                                                                     |
| ----- | -------- | ---------------------------------------------------------------------------------------- |
| 0     | planner  | contracts, error codes, migration, texts of the errors, Mailpit removed from `CLAUDE.md` |
| 1     | backend  | mail through Gmail, sharing module, sockets, permission tests                            |
| 2     | frontend | share dialog, invite page, sign-in that returns to the invitation                        |
| 3     | frontend | guest page and guest connection, role change in an open tab                              |
| 4     | planner  | review, trial with two people and a guest, merge                                         |

Stages 1 and 2 can run at the same time after stage 0.

## 8. Tests

- Backend: every new route for owner, editor, viewer, non-member and guest.
- Backend: an invitation works once, only for its email, and not after expiry; registering with an invited email alone opens nothing.
- Backend: removal, demotion and link revocation reach open sockets; a guest socket never gets presence.
- One Playwright test: the owner invites, the person registers from the email link and edits; the owner removes them and their tab closes.

## 9. Decisions

Mark, 2026-12-26:

1. Server code lives in a new folder `api/sharing`.
2. No Mailpit. Email is sent through an ordinary Gmail account. `nodemailer` is installed to talk to it.
3. Only the owner sees members' emails.
4. The owner chooses how long an invitation and a link live: 1, 7 or 30 days, 7 by default.
5. The full link is shown once.
6. Guests do not see other people's cursors.
