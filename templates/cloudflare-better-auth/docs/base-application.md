# The base application

What the project was born with, from the default library's profile `cloudflare-better-auth`. The project's own README says what it is for.

A web application for Cloudflare Pages: a React 19 + Vite + TypeScript page (`src/`) styled with Tailwind CSS v4 and the project's theme, an API of Pages Functions (`functions/`), Better Auth on Cloudflare D1 (SQLite) with its migrations (`migrations/`) and an invented seed (`seeds/`), and Vitest tests (`tests/`).

## What it guarantees

- **Sign-up, sign-in, sign-out and sessions through Better Auth.** `functions/api/auth/[[route]].ts` forwards `/api/auth/*` to Better Auth (`functions/_lib/auth.ts`). Passwords are stored and verified by Better Auth (scrypt with a random salt by default); sessions travel in an `HttpOnly`, `SameSite` cookie (`Secure` on HTTPS). The browser never stores the session in `localStorage` or `sessionStorage`.
- **Every other endpoint under `/api` is protected.** `functions/api/_middleware.ts` checks the Better Auth session on every `/api/*` request outside `/api/auth/*`: without a valid session it answers 401 (`GET /api/me` and `GET /api/admin/status` are protected this way). A `readonly` account gets 403 when trying to change data (`POST`, `PUT`, `PATCH`, `DELETE`) or reach an admin-only endpoint (`/api/admin/*`). A new endpoint is protected by being placed under `functions/api/`.
- **Two roles**, `admin` (can change data and reach `/api/admin/*`) and `readonly` (can only read), stored on Better Auth's `user` table. Self-registration (`POST /api/auth/sign-up/email`) defaults to `readonly` and ignores any `role` sent by the client (`input: false`).
- **Rate limiting on sign-in (Better Auth).** Better Auth's database-backed rate limiter stores counters in D1 (`rateLimit` table) and limits `/sign-in/email` to 5 requests per client IP address (`CF-Connecting-IP`) and path; the count clears only after 15 minutes without a request it let through, so requests spaced closer than that add up. **Accepted trade-offs (see `docs/standards/cloudflare-better-auth/standards.md`):** rate limiting is per address and path (counting all requests, not only failed attempts per email); session tokens are stored in clear in D1 by default; default scrypt hashing is roughly 3× heavier than PBKDF2 on a Worker (likely needing a paid Workers plan in production); and Better Auth on Cloudflare Pages Functions has been verified locally, not yet in production.
- **Help on the sign-in screens.** A person whose sign-in the limiter refuses sees the time the wait ends, from the `X-Retry-After` header of its 429 answer, and the button is unavailable until then, whatever email is typed, since the limit is of the address (`src/lib/lockout.ts`; reloading the page forgets it, and the next try shows it again). A line under the form says who to ask when a password is forgotten: **the project completes it** in `src/lib/help.ts`. No email is sent and there is no password reset. The create-account screen says that a new account may not give access to work until an administrator grants it.
- **The screens** never stay blank: while the session is checked, when the server cannot be reached (with a way to try again), the sign-in / create-account screen (with a notice when a protected path is requested while signed out), and the signed-in frame (`src/components/AppShell.tsx`: a navigation that marks the current screen, with who is signed in, at the side or across the top (see The navigation's shape), and a header with the screen's name and the actions; below 800 px the navigation is a row above the header, with nothing hidden), with a light/dark switch that remembers the choice and starts from the system preference. Each screen names itself in the page title and takes focus to its heading (`useScreen` in `src/lib/screen.ts`, the pattern the project's own screens follow); the forms say that every field is required and show the password rule before it fails, send focus to the first field in error and announce the errors, and clear an error as soon as its field is valid; a very long name or email wraps inside the page at phone width, and the header's buttons keep their size.
- **Tests** for sign-up, sign-in, sign-out, rate limiting, middleware, roles and schema run against D1 in memory (Node's `node:sqlite`, `tests/helpers/d1-sqlite.ts`), with no Wrangler and no vendor account; the screens are tested with Testing Library, and axe checks them for accessibility in light and dark mode. `tests/theme-contrast.test.ts` measures the tokens of `src/theme.css` (a field's border `--input` and the focus ring `--ring`, which the outlined buttons also use) and fails below 3:1 against the page, the card and the side navigation in light and in dark mode (jsdom cannot compute colours, so it reads the tokens). It also fails when `src/look.css` or a component writes a colour of its own instead of the theme's.

## Patterns it offers

- **An endpoint** is a file under `functions/api/` exporting `onRequestGet`, `onRequestPost` and so on; the signed-in user is in `context.data.user`. Its test calls the function directly with a `Request` and `createTestDb()`, as `tests/auth-api.test.ts` does.
- **SQL** always uses `?` placeholders and `.bind(...)`; the project's Semgrep rule refuses a query built from text.
- **A table** arrives in a new numbered migration (`migrations/0002_<what>.sql` and onwards); a migration already applied is never edited. The tests apply every migration in order.
- **Test data** is invented and the same on every run (QLT-4): `tests/helpers/test-data.ts` holds the seed's sample accounts and a small seeded generator (`samplePeople`, no extra dependency) for the invented people a test needs, on `example.com`; a new kind of data gets its own function there over the same seed. `tests/test-data.test.ts` fails if the seed stops giving the same data, and proves `seeds/seed.sql` holds exactly the sample accounts.
- **The look** lives in `src/look.css` (the frame, the cards, the one button and field shape, the messages), over the theme's variables only, so replacing the theme repaints it (its finish included, below); `src/components/Icon.tsx` holds the inline icons and the application's mark (the project puts its own there). A new screen goes in the frame (`<AppShell title="...">`), gets its link in the navigation with `aria-current="page"` on the current one, and uses the same classes (`card`, `btn`, `btn-primary`, `field`, `field-error`). To lay the application out another way, replace that file and the class names in `src/components/`.
- **The finish.** A theme says more than colour: the look reads its finishing variables (letter and headings, corners, depth, the page's background and the header, the navigation and how the current item is marked, buttons, fields and focus), under the names and with the fallbacks of Buddy's theme sample page, so pasting another theme changes those too; `tests/theme-finish.test.ts` fails when one stops being read. The header sits on the page's opaque colour, so a theme that paints it half transparent keeps what scrolls under it out of sight.
- **The theme** lives in `src/theme.css` (born as `neutral`); `src/index.css` maps its variables to Tailwind. To change the theme, replace the content of `src/theme.css` with one from `docs/design/themes/`; the contrast test then checks the new tokens, and a theme whose `--input` or `--ring` is below 3:1 has to raise them.

## The navigation's shape

The navigation is at the side or in a top bar, one setting for the whole application: `NAVIGATION` in `src/navigation.ts`. `'side'`, as born, is a column at the left from 800 px wide; `'top'` is a bar across the top with no column, its links wrapping when they do not fit. Below 800 px both are a row above the header. The shape the owner chose at discovery, recorded in `docs/discovery/flows.md` under "Design", maps to it: "side navigation at the left" is `'side'`, "top bar only" is `'top'`. In either shape the current screen is marked, the page reads in the order it is seen, and the theme colours the navigation through its `--sidebar-*` variables and finish; its artwork at the foot of the navigation (`--nav-foot-art`) shows at the side only. `tests/navigation.test.tsx` tests both shapes.

## Requirements

- Node.js 24 or later (with `node:sqlite`) and npm.
- Wrangler, Cloudflare's command line, comes with the project as a development dependency; no global install and no Cloudflare or other vendor account are needed to develop and test.
- Semgrep and gitleaks, for the project's scans. Each tool, with the command that checks it, its minimum version and how to install it on Windows, Mac and Linux, is in `docs/standards/cloudflare-better-auth/prerequisites.md`. `npm run prerequisites` checks them on this machine and names each tool missing or too old with the command that installs it here; `npm run prerequisites -- --install` offers each install, one at a time, and runs it only after your yes (never in CI). `npm run setup` runs the check first and stops when something is missing.

## Setup and validation

```sh
npm run prerequisites  # checks this machine has the tools in docs/standards/cloudflare-better-auth/prerequisites.md
npm run setup          # checks prerequisites, installs git hooks, creates local .dev.vars (BETTER_AUTH_SECRET), and runs npm ci
npm run validate       # type-checks, builds the page and runs every test, including scan and prerequisite script tests
npm run scan           # the personal-data scan, then the project's Semgrep rules, locally
```

## Secrets

No secret is kept in the repository (SEC-1 and SEC-6 in `docs/standards/`). `npm run setup` creates a local `.dev.vars` (ignored by git) with a random `BETTER_AUTH_SECRET` for `wrangler pages dev`. `.gitleaks.toml` holds the project's rules (gitleaks' own plus a password written in a connection string). Before each commit `.githooks/pre-commit` runs `scripts/scan-secrets.mjs`, which has gitleaks look at what is staged: a secret stops the commit, naming the file and line and never printing the secret.

## Personal data

No real people's data is kept as records in the repository (SEC-8 in `docs/standards/`): lists, spreadsheets, seeds, test data and exports hold invented people only. `scripts/scan-personal-data.mjs` runs in `npm run scan`, in the pipeline and before each commit. When a file must keep data that looks personal, approve the exception with its reason in `.personal-data-allow.json`:

```sh
node scripts/scan-personal-data.mjs --allow tests/fixtures/<file> --reason "<why it is allowed>"
git add .personal-data-allow.json tests/fixtures/<file>
```

## Run in development

Create the local database and load the sample accounts (once, and again after a new migration):

```sh
npm run db:migrate:local
npm run db:seed:local
```

Then build the page and serve it with its Functions and the local D1 on http://localhost:8788:

```sh
npm run dev:pages
```

For live reload while editing the page, leave `dev:pages` running and start Vite in another terminal (`npm run dev`, http://localhost:5173); it sends `/api` to port 8788.

The seed's sample accounts, for the local database only:

| Role | Email | Password |
| :-- | :-- | :-- |
| admin | `admin@example.com` | `local-admin-2026` |
| readonly | `reader@example.com` | `local-reader-2026` |

You can also create a new account directly from the sign-in screen ("Need an account? Create one"); new accounts start with the `readonly` role.

## Not configured

Deployment. `wrangler.toml` binds a local database only (`database_id = "local-buddy-app-db"`). Publishing needs a Cloudflare account, a real D1 database whose id replaces that one, a production `BETTER_AUTH_SECRET` in Cloudflare secrets, verification of Better Auth on Pages Functions and Workers CPU limits in production, the seed's sample accounts replaced, and the project's own decision on where and how it is published.
