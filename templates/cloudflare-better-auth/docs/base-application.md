# The base application

What the project was born with, from the default library's profile `cloudflare-better-auth`. The project's own README says what it is for.

A web application for Cloudflare Pages: a React 19 + Vite + TypeScript page (`src/`) styled with Tailwind CSS v4 and the project's theme, an API of Pages Functions (`functions/`), Better Auth on Cloudflare D1 (SQLite) with its migrations (`migrations/`) and an invented seed (`seeds/`), and Vitest tests (`tests/`).

## What it guarantees

- **Sign-up, sign-in, sign-out and sessions through Better Auth.** `functions/api/auth/[[route]].ts` forwards `/api/auth/*` to Better Auth (`functions/_lib/auth.ts`). Passwords are stored and verified by Better Auth (scrypt with a random salt by default); sessions travel in an `HttpOnly`, `SameSite` cookie (`Secure` on HTTPS). The browser never stores the session in `localStorage` or `sessionStorage`.
- **Every other endpoint under `/api` is protected.** `functions/api/_middleware.ts` checks the Better Auth session on every `/api/*` request outside `/api/auth/*`: without a valid session it answers 401 (`GET /api/me` and `GET /api/admin/status` are protected this way). A `readonly` account gets 403 when trying to change data (`POST`, `PUT`, `PATCH`, `DELETE`) or reach an admin-only endpoint (`/api/admin/*`). A new endpoint is protected by being placed under `functions/api/`.
- **Two roles**, `admin` (can change data and reach `/api/admin/*`) and `readonly` (can only read), stored on Better Auth's `user` table. Self-registration (`POST /api/auth/sign-up/email`) defaults to `readonly` and ignores any `role` sent by the client (`input: false`).
- **A limit on failed sign-ins.** Only failures are counted, per account and network address together (`CF-Connecting-IP`, an IPv6 address by its /64 network). After 5 failures for the same email from the same address within 15 minutes, `/sign-in/email` answers 429 "Too many failed sign-ins. Try again later." to that email from that address for 15 minutes, even to the right password, saying in `Retry-After` and `X-Retry-After` how many seconds are left; after 20 failures from one address within 15 minutes, whatever the email, that address gets the same answer for any email. A successful sign-in is never counted and clears its email's count at that address. An email with no account is counted and answered the same way. An attempt takes its place in the count before the password is checked and gives it back unless the password is wrong, so parallel guesses cannot all pass. It is a Better Auth plugin (`functions/_lib/sign-in-limit.ts`) with its own table (`sign_in_attempts`, `migrations/0002_sign_in_attempts.sql`): Better Auth's built-in limiter counts every request per address and path, so it is turned off for `/sign-in/email` and still limits the other authentication paths.
- **Accepted trade-offs (see `docs/standards/cloudflare-better-auth/standards.md`):** failures are not added up per account across addresses; successful sign-ins have no limit of their own (put one in front, such as Cloudflare's, if abuse by a signed-up account matters); session tokens are stored in clear in D1 by default; default scrypt hashing is roughly 3× heavier than PBKDF2 on a Worker (likely needing a paid Workers plan in production); and Better Auth on Cloudflare Pages Functions has been verified locally, not yet in production.
- **Help on the sign-in screens.** A locked-out person sees the time the wait ends, from the server's answer, and the button is unavailable for that email until then (`src/lib/lockout.ts`); another person can still sign in from the same computer. A line under the form says who to ask when a password is forgotten: **the project completes it** in `src/lib/help.ts`. No email is sent and there is no password reset. The create-account screen says that a new account may not give access to work until an administrator grants it.
- **The screens** never stay blank: while the session is checked, when the server cannot be reached (with a way to try again), the sign-in / create-account screen (with a notice when a protected path is requested while signed out), and the signed-in frame (`src/components/AppShell.tsx`), with a light/dark switch that remembers the choice and starts from the system preference. Each screen names itself in the page title and takes focus to its heading (`useScreen` in `src/lib/screen.ts`, the pattern the project's own screens follow); the forms say that every field is required and show the password rule before it fails, send focus to the first field in error and announce the errors, and clear an error as soon as its field is valid; a very long name or email wraps inside the page at phone width, and the header's buttons keep their size.
- **Tests** for sign-up, sign-in, sign-out, the limit on failed sign-ins, middleware, roles and schema run against D1 in memory (Node's `node:sqlite`, `tests/helpers/d1-sqlite.ts`), with no Wrangler and no vendor account; the screens are tested with Testing Library, and axe checks them for accessibility in light and dark mode. `tests/theme-contrast.test.ts` measures the tokens of `src/theme.css` (a field's border `--input` and the focus ring `--ring`, which the outlined buttons also use) and fails below 3:1 against the page, the card and the header in light and in dark mode (jsdom cannot compute colours, so it reads the tokens).

## Patterns it offers

- **An endpoint** is a file under `functions/api/` exporting `onRequestGet`, `onRequestPost` and so on; the signed-in user is in `context.data.user`. Its test calls the function directly with a `Request` and `createTestDb()`, as `tests/auth-api.test.ts` does.
- **SQL** always uses `?` placeholders and `.bind(...)`; the project's Semgrep rule refuses a query built from text.
- **A table** arrives in a new numbered migration (`migrations/0003_<what>.sql` and onwards); a migration already applied is never edited. The tests apply every migration in order.
- **Test data** is invented and the same on every run (QLT-4): `tests/helpers/test-data.ts` holds the seed's sample accounts and a small seeded generator (`samplePeople`, no extra dependency) for the invented people a test needs, on `example.com`; a new kind of data gets its own function there over the same seed. `tests/test-data.test.ts` fails if the seed stops giving the same data, and proves `seeds/seed.sql` holds exactly the sample accounts.
- **The theme** lives in `src/theme.css` (born as `neutral`); `src/index.css` maps its variables to Tailwind. To change the theme, replace the content of `src/theme.css` with one from `docs/design/themes/`; the contrast test then checks the new tokens, and a theme whose `--input` or `--ring` is below 3:1 has to raise them.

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
