# Implementation Plan: Authentication UI

Status: **approved by Mark on 2026-12-24, implemented**. Written against `feat/auth` at `a028920`.
Read `CLAUDE.md` first. If this plan and `CLAUDE.md` disagree, stop and ask Mark.

## 1. Goal and scope

Build a small set of our own UI components, then use them to restyle the Sign In and Sign Up pages. Both pages already work on `feat/auth`: validation, server errors, focus on the first invalid field and protection from double submits are done. This task replaces how they look and are composed, not how they behave.

Out of scope: backend, API contracts, database, dependencies other than Tailwind CSS, "remember me", password reset, Google sign-in, Dialog, Menu, Tooltip, Toast.

## 2. Components

Three new components, all shared, in `frontend/src/components/`. Everything else is plain markup inside the existing forms and pages.

| Component | Responsibility                                                                                                                                                                                                                | Used by                                             |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `Button`  | Variants `primary` and `secondary`, native `disabled`, and `loading`: a spinner beside the label, `aria-disabled` so focus is not lost, clicks ignored.                                                                       | Form submit, sign-out, both "Try again" buttons     |
| `Input`   | Label, native input, hint and error as one field, connected with `aria-describedby` and `aria-invalid`. An error replaces the hint. Optional `trailing` slot inside the frame. Receives translated text, never an error code. | Name, email, password                               |
| `Card`    | Surface with border, radius and responsive padding.                                                                                                                                                                           | Both auth pages; next, the sheet list from the spec |

No new components in `features/auth/components/`:

- `CredentialsForm` keeps its logic and renders `Input` and `Button`. The Show / Hide password button is a few lines inside it, not a component.
- `LoginForm` and `RegisterForm` stay as they are.
- `LoginPage` and `RegisterPage` put the heading, form and link straight into `Card`.
- Error messages stay `<p role="alert" className="error-text">`, as now.

Not needed: Checkbox (no "remember me", every session lasts 30 days), Separator (one sign-in method), button sizes, input icons.

## 3. Page structure

```
┌ ▦ Gridly ──────────────────────── UK | EN ┐   header from the spec
│                                           │
│        ┌───────────────────────────┐      │
│        │ Вхід                      │      │   h1
│        │ Електронна пошта          │      │
│        │ [                       ] │      │
│        │ Пароль                    │      │
│        │ [               Показати] │      │
│        │ (server error)            │      │   only after a failure
│        │ [        Увійти         ] │      │
│        │ Ще немає запису? Створити │      │   link to the other page
│        └───────────────────────────┘      │
└───────────────────────────────────────────┘
```

Sign Up is the same card with a Name field first and the length hint under the password. Tab order follows the visual order, and Enter submits from any field.

## 4. Styling

- **Tailwind CSS 4.3.5** (Mark's decision), MIT license. Two dev dependencies in `frontend`: `tailwindcss` and `@tailwindcss/vite`, whose peer range includes our Vite 8. It only generates CSS, so it is not a ready-made component library, which the spec forbids.
- Utility classes go straight into the markup. No CSS files per component and no `@apply`. `index.css` holds the Tailwind import, the theme below and a few base rules for `body`, `h1`, `main` and links, because Tailwind resets the browser defaults the other pages rely on.
- **The design follows the mockups in `sheet-task.html`.** The spec has no sign-in mockup, so these pages are assembled from its parts: the header, the dialog card, inputs, labels and buttons. Mockup text is 10 to 12px because the screens are drawn small, so sizes are scaled up and proportions kept.
- Colors are the exact values from the spec, set in `@theme`. Tailwind 4's own greens and grays are slightly different.

| Theme color    | Light (from the spec) | Dark (ours) | Use                                |
| -------------- | --------------------- | ----------- | ---------------------------------- |
| `accent`       | `#15803d`             | `#4ade80`   | Logo, primary button, links        |
| `accent-hover` | `#166534` (ours)      | `#86efac`   | Primary button hover               |
| `on-accent`    | `#ffffff`             | `#052e16`   | Text on the primary button         |
| `selection`    | `#16a34a`             | `#22c55e`   | Focus ring, selected cell later    |
| `ink`          | `#1f2937`             | `#f3f4f6`   | Text                               |
| `quiet`        | `#6b7280`             | `#9ca3af`   | Labels, hints, inactive language   |
| `line`         | `#e5e7eb`             | `#374151`   | Header and card borders            |
| `control-line` | `#d1d5db`             | `#4b5563`   | Input and secondary button borders |
| `canvas`       | `#f9fafb`             | `#111827`   | Page background                    |
| `surface`      | `#ffffff`             | `#1f2937`   | Header, card, inputs               |
| `error`        | `#b91c1c`             | `#fca5a5`   | Error text and border              |

- **Shapes**: card radius 14px, inputs and buttons 8px, no shadows or gradients. Labels are small gray capitals, as in the spec dialog, made with CSS so the text itself does not change.
- **Type**: system font. Heading 1.375rem, inputs and buttons 1rem (a smaller input makes iOS zoom in), hints 0.875rem, labels 0.75rem.
- **States**: a focused input gets the 2px green frame of a selected cell; buttons and links get the same ring with an offset. Primary hover is a darker green. Errors have a red border and text, never color alone. The spinner respects `prefers-reduced-motion`.
- **Header**: green "▦ Gridly" on the left and "UK | EN" on the right, as in every mockup. The language buttons keep their full names for screen readers.
- **Responsive**: the card is up to 25rem wide and centered, with a 1rem margin on phones. Fields and buttons are 2.75rem high. Checked down to 320px.
- **Light and dark themes**, chosen by the system setting. The mockups are light only, so the dark values are ours, set with `light-dark()` in the theme.

Known trade-off: the light gray input border from the spec has a contrast of about 1.5:1 (1.9:1 in the dark theme), below the 3:1 that WCAG asks for control borders. Labels and the focus frame stay clear. One theme value changes it if accessibility matters more here.

## 5. Languages

No existing text changes. New keys in both `uk.ts` and `en.ts`, for the password button only:

| Key                 | Ukrainian       | English       |
| ------------------- | --------------- | ------------- |
| `auth.show`         | Показати        | Show          |
| `auth.hide`         | Сховати         | Hide          |
| `auth.showPassword` | Показати пароль | Show password |
| `auth.hidePassword` | Сховати пароль  | Hide password |

The first two are visible, the last two are the names read by screen readers.

## 6. Existing files to change

| File                                                                | Change                                                |
| ------------------------------------------------------------------- | ----------------------------------------------------- |
| `frontend/package.json`, `package-lock.json`                        | `tailwindcss`, `@tailwindcss/vite`                    |
| `frontend/vite.config.ts`                                           | Tailwind plugin                                       |
| `frontend/src/index.css`                                            | Replaced by the Tailwind import, theme and base rules |
| `features/auth/components/CredentialsForm.tsx`, `SignOutButton.tsx` | Use `Input` and `Button`                              |
| `pages/login/LoginPage.tsx`, `pages/register/RegisterPage.tsx`      | Use `Card`                                            |
| `app/routes/components/AppLayout.tsx`                               | Header as in the spec                                 |
| `features/locale/components/LocaleSwitch.tsx`                       | "UK \| EN" and Tailwind classes                       |
| `app/routes/components/SessionGate.tsx`, `RouteError.tsx`           | Use `Button`                                          |
| `i18n/uk.ts`, `i18n/en.ts`                                          | Keys from section 5                                   |
| `CLAUDE.md`                                                         | Tailwind in the stack table, testing philosophy       |

`SessionGate`, `RouteError`, `SignOutButton`, `LocaleSwitch` and `AppLayout` are included because they depend on the global styles being removed. Their behavior does not change. The sheet list and status pages only pick up the new colors.

## 7. Tests

- **No new automated tests.** The new components hold little logic, and the critical flows are already covered.
- **All existing tests stay, unedited.** `app/App.test.tsx` (26 cases) opens the whole app and finds elements by label and role: sign-in by keyboard, field and server errors, focus, double submit, registration, language. These are user flows, not component tests, so they fit the testing philosophy and protect this restyle. If one fails, the change is wrong, not the test.
- The remaining frontend tests cover the HTTP client, session, health request and translations, which this task does not restructure.

## 8. Order of work and verification

Branch: `feat/auth-ui` from `feat/auth`, or from `main` if `feat/auth` is merged first. Before switching the branch, check that the folder has no one else's uncommitted changes. No push without Mark's word.

1. **Components**: Tailwind setup, theme, `Button`, `Input`, `Card`. Check every state on a temporary local page that is never committed. Send Mark screenshots.
2. **Sign In**: `CredentialsForm`, `LoginPage`, and the header and other files that relied on global styles. `CredentialsForm` is shared, so Sign Up already gets the new fields here.
3. **Sign Up**: move `RegisterPage` to `Card` and check its hint and three fields.

Each step is one or more commits and ends with type check, lint, build and the frontend tests. After steps 2 and 3, also check in a real browser with the backend running:

- sign in, register, wrong password, taken email, server stopped;
- keyboard only, visible focus, accessible names of fields and buttons;
- widths 320, 768 and 1280px, Ukrainian and English, 200% zoom;
- the container build (`npm run docker:up`), because Tailwind adds a native build package.

## 9. Decisions

All decided by Mark:

- Tailwind CSS for styles, the design from the spec, and no separate components for every part of the auth card.
- Keep both the light and the dark theme.
- Add the Show / Hide password button.
- Record Tailwind and the testing philosophy in `CLAUDE.md`.
