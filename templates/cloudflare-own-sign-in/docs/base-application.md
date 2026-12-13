# The base application

What the project was born with, from the default library's profile cloudflare-own-sign-in. The project's own README says what it is for.

A web application for Cloudflare Pages: a React 19 + Vite + TypeScript page (`src/`) styled with Tailwind CSS v4 and the project's theme, an API of Pages Functions (`functions/`), a Cloudflare D1 database (SQLite) with its migrations (`migrations/`) and an invented seed (`seeds/`), and Vitest tests (`tests/`).

## What it guarantees

- **Sign-in.** `POST /api/auth/login` checks an email and a password, `GET /api/auth/me` says who is signed in, `POST /api/auth/logout` ends the session. Passwords are kept as PBKDF2-SHA256 hashes (100,000 iterations, a 16-byte salt); a session is a random token in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` on HTTPS) that lasts 12 hours, and D1 keeps only its SHA-256. The browser never stores the session.
- **A limit on failed sign-ins.** The failures are counted per email and network address (Cloudflare's `CF-Connecting-IP`; a local test without it counts under `unknown`). After 5 failures for the same email from the same address within 15 minutes, the sign-in answers 429 "Too many failed sign-ins. Try again later." to that email from that address for 15 minutes, saying in `Retry-After` how many seconds are left, even to the right password, while the same email still signs in from elsewhere; after 20 failures from one address within 15 minutes, whatever the email, that address gets the same answer for any email for 15 minutes. An email with no account is counted and answered the same way, so the wait does not tell which accounts exist. The counts are in D1 (`sign_in_attempts`, `migrations/0003_sign_in_attempts_per_address.sql`, `functions/_lib/sign-in-limit.ts`), old ones are deleted as new failures come, a successful sign-in is never counted, and it clears its email's count at that address. Each failure is counted in one D1 statement, so parallel guesses cannot hide from the limit: one that goes past it answers 429 too. An email longer than 254 characters, a password longer than 1,024 and a body that is not a JSON object answer 400.
- **A locked-out person is told when to come back, and anyone who forgot their password whom to ask.** The sign-in screen shows the time the wait ends, from the server's `Retry-After`, and keeps its button unavailable for that email until then (`src/lib/lockout.ts`); another person can still sign in from the same computer. Under the form, a line says who to ask when a password is forgotten: **the project completes it** in `src/lib/help.ts`. No email is sent and there is no password reset: how a new password is given is the project's to build.
- **The same time for an unknown email.** An email with no account, or a disabled one, computes a PBKDF2 hash against a fixed one, so it answers in the same time as a wrong password and the time does not tell which accounts exist either.
- **Every endpoint under `/api` is protected.** `functions/api/_middleware.ts` answers 401 to a request without a session and 403 when a read-only account tries to change data (`POST`, `PUT`, `PATCH`, `DELETE`). A new endpoint is protected by being placed under `functions/api/`.
- **Two roles**, `admin` (can change data) and `readonly` (can only read), in the `users` table. Who the project's users are and what each may see is the project's decision.
- **The screens** never stay blank: while the session is checked, when the server cannot be reached (with a way to try again), the sign-in and the signed-in frame (`src/components/AppShell.tsx`: a navigation that marks the current screen, with who is signed in, at the side or across the top (see The navigation's shape), and a header with the screen's name and the actions; below 800 px the navigation is a row above the header, with nothing hidden), with a light/dark switch that remembers the choice and starts from the system preference. Each screen names itself in the page title and takes focus to its heading (`useScreen` in `src/lib/screen.ts`, the pattern the project's own screens follow); the form says that every field is required, sends focus to the first field in error and announces the errors, clears an error as soon as its field is valid, and limits the email to 254 characters (an address cannot be longer) with a message of its own when it is longer; a very long name wraps inside the page at phone width, and the header shares the content's container and keeps its buttons' size.
- **Tests** for the sign-in and its limit, the middleware and the schema run against D1 in memory (Node's `node:sqlite`, `tests/helpers/d1-sqlite.ts`), without Wrangler or the network; the screens are tested with Testing Library, and axe checks them for accessibility in light and dark mode. `tests/theme-contrast.test.ts` measures the tokens of `src/theme.css` (a field's border `--input` and the focus ring `--ring`, which the outlined buttons also use) and fails below 3:1 against the page, the card and the side navigation in light and in dark mode (jsdom cannot compute colours, so it reads the tokens). It also fails when `src/look.css` or a component writes a colour of its own instead of the theme's.

## Patterns it offers

- **An endpoint** is a file under `functions/api/` exporting `onRequestGet`, `onRequestPost` and so on; the signed-in user is in `context.data.user`. Its test calls the function directly with a `Request` and `createTestDb()`, as `tests/auth-api.test.ts` does.
- **SQL** always uses `?` placeholders and `.bind(...)`; the project's Semgrep rule refuses a query built from text.
- **A table** arrives in a new numbered migration (`migrations/0004_<what>.sql` and onwards); a migration already applied is never edited. The tests apply every migration in order.
- **Test data** is invented and the same on every run (QLT-4): `tests/helpers/test-data.ts` holds the seed's sample accounts and a small seeded generator (`samplePeople`, no extra dependency) for the invented people a test needs, on `example.com`; a new kind of data gets its own function there over the same seed. `tests/test-data.test.ts` fails if the seed stops giving the same data, and proves `seeds/seed.sql` holds exactly the sample accounts.
- **The look** lives in `src/look.css` (the frame, the cards, the one button and field shape, the messages), over the theme's variables only, so replacing the theme repaints it (its finish included, below); `src/components/Icon.tsx` holds the inline icons and the application's mark (the project puts its own there). A new screen goes in the frame (`<AppShell title="...">`), gets its link in the navigation with `aria-current="page"` on the current one, and uses the same classes (`card`, `btn`, `btn-primary`, `field`, `field-error`). To lay the application out another way, replace that file and the class names in `src/components/`.
- **The finish.** A theme says more than colour: the look reads its finishing variables (letter and headings, corners, depth, the page's background and the header, the navigation and how the current item is marked, buttons, fields and focus), under the names and with the fallbacks of Buddy's theme sample page, so pasting another theme changes those too; `tests/theme-finish.test.ts` fails when one stops being read. The header sits on the page's opaque colour, so a theme that paints it half transparent keeps what scrolls under it out of sight.
- **The theme** lives in `src/theme.css` (born as `neutral`); `src/index.css` maps its variables to Tailwind. To change the theme, replace the content of `src/theme.css` with one from `docs/design/themes/`; the contrast test then checks the new tokens, and a theme whose `--input` or `--ring` is below 3:1 has to raise them.

## The navigation's shape

The navigation is at the side or in a top bar, one setting for the whole application: `NAVIGATION` in `src/navigation.ts`. `'side'`, as born, is a column at the left from 800 px wide; `'top'` is a bar across the top with no column, its links wrapping when they do not fit. Below 800 px both are a row above the header. The shape the owner chose at discovery, recorded in `docs/discovery/flows.md` under "Design", maps to it: "side navigation at the left" is `'side'`, "top bar only" is `'top'`. In either shape the current screen is marked, the page reads in the order it is seen, and the theme colours the navigation through its `--sidebar-*` variables and finish; its artwork at the foot of the navigation (`--nav-foot-art`) shows at the side only. `tests/navigation.test.tsx` tests both shapes.

## Requirements

- Node.js 24 or later (with `node:sqlite`) and npm.
- Wrangler, Cloudflare's command line, comes with the project as a development dependency; no global install and no Cloudflare account are needed to develop and test.
- Semgrep and gitleaks, for the project's scans. Each tool, with the command that checks it, its minimum version and how to install it on Windows, Mac and Linux, is in `docs/standards/cloudflare-own-sign-in/prerequisites.md`. `npm run prerequisites` checks them on this machine and names each tool missing or too old with the command that installs it here (winget on Windows, Homebrew on Mac, apt on Linux, with sudo unless it runs as root, or how to get it by hand where no package works); `npm run prerequisites -- --install` offers each install, one at a time, and runs it only after your yes (never in CI). `npm run setup` runs the check first and stops when something is missing.

## Setup and validation

```sh
npm run prerequisites  # checks this machine has the tools in docs/standards/cloudflare-own-sign-in/prerequisites.md
npm run setup      # checks the prerequisites, then installs the dependencies from the lock file (npm ci) and the check before each commit
npm run validate   # type-checks, builds the page and runs every test, those of the personal-data scan and the prerequisites check among them
npm run scan       # the personal-data scan, then the project's Semgrep rules, locally
```

## Secrets

No secret is kept in the repository (SEC-1 in `docs/standards/`). `.gitleaks.toml` holds the project's rules (gitleaks' own plus a password written in a connection string). Before each commit `.githooks/pre-commit` runs `scripts/scan-secrets.mjs`, which has gitleaks look at what is staged: a secret stops the commit, naming the file and line and never printing the secret. Take it out of the file, keep it in the environment or a secrets store and, if it was ever real, rotate it. The pipeline runs gitleaks again over the whole history.

Without gitleaks on the machine the commit goes on, and git says the secrets scan did not run; `npm run prerequisites -- --install` installs it.

## Personal data

No real people's data is kept as records in the repository (SEC-8 in `docs/standards/`): lists, spreadsheets, seeds, test
data and exports hold invented people only. A work document may name who wrote, approved or is named in it and their work
contacts (a work email): the scan does not read Markdown files nor the text documents under `docs/`; data files (JSON, CSV, SQL, …) it reads everywhere, `docs/` included.
`scripts/scan-personal-data.mjs` looks, in code and data files (JSON, CSV, SQL, …), for emails
outside the reserved domains (`example.com` and the like), phone numbers, national identity numbers (Costa Rica's cédula) and
card numbers, and names each finding with its file and line. It reads UTF-16 files (a PowerShell or Excel export) as text, skips real binary files, and does not count the SSH user `git@github.com` nor GitHub's own senders as people. It runs in `npm run scan`, in the pipeline and before each commit
(`npm run setup` makes git run `.githooks/pre-commit`, which scans what is staged). When a file must keep data that looks
personal, approve the exception with its reason; it is recorded in `.personal-data-allow.json` with the file's hash, so a later
change to the file is refused again until it is approved again:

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

## Not configured

Deployment. `wrangler.toml` binds a local database only (`database_id = "local-buddy-app-db"`). Publishing needs a Cloudflare account, a real D1 database whose id replaces that one, the seed's sample accounts replaced, and the project's own decision on where and how it is published.
