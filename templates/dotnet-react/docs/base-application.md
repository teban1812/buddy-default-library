# The base application

What the project was born with, from the default library's profile dotnet-react. The project's own README says what it is for.

A .NET 10 minimal API (`src/BuddyApp.Api`) with xUnit tests (`tests/BuddyApp.Api.Tests`), which also test its architecture rules,
and a React + Vite + TypeScript web app (`web/`) tested with Vitest and Testing Library.

## Requirements

- .NET SDK 10
- Node.js 24 and npm
- Semgrep and gitleaks, for the project's scans. Each tool, with the command that checks it, its minimum version and how to install it on Windows, Mac and Linux, is in `docs/standards/dotnet-react/prerequisites.md`. `npm run prerequisites` checks them on this machine and names each tool missing or too old with the command that installs it here (winget on Windows, Homebrew on Mac, apt on Linux, with sudo unless it runs as root, or how to get it by hand where no package works); `npm run prerequisites -- --install` offers each install, one at a time, and runs it only after your yes (never in CI). `npm run setup` runs the check first and stops when something is missing.

## Setup and validation

```sh
npm run prerequisites  # checks this machine has the tools in docs/standards/dotnet-react/prerequisites.md
npm run setup      # checks the prerequisites, then installs the web dependencies (npm ci in web/) and the check before each commit
npm run validate   # runs the .NET tests (the architecture rules among them), the web tests and the tests of the personal-data scan and the prerequisites check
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
node scripts/scan-personal-data.mjs --allow tests/BuddyApp.Api.Tests/<file> --reason "<why it is allowed>"
git add .personal-data-allow.json tests/BuddyApp.Api.Tests/<file>
```

## Architecture rules

The architecture rules are tests (TST-3 in `docs/standards/`), run with the other .NET tests in `npm run validate`:

- `tests/BuddyApp.Api.Tests/EndpointSecurityTests.cs` starts the application and reads every endpoint it serves. An endpoint
  that answers without permission must be on the approved list at the top of that file (`GET /api/health`, and the stub
  sign-in described below); any other fails the test, named with its method and route. It also checks that an unauthenticated call outside the list
  gets 401 and that every response carries the security headers.
- `tests/BuddyApp.Api.Tests/ArchitectureTests.cs` reads the compiled code with [ArchUnitNET](https://github.com/TNG/ArchUnitNET)
  (Apache 2.0, a test dependency only, pinned to 0.13.5): the API must not depend on the tests or on test libraries
  (xUnit, Bogus, the test host), and no migration may change rows (`InsertData`, `UpdateData`, `DeleteData`; `Sql` is
  refused too, since the test cannot tell structure from rows in raw SQL, so a migration whose raw SQL only changes
  structure, which TST-3 allows, narrows that check in the same change). The template has no Entity Framework yet, so
  the migration rule has nothing to check until the project has migrations.

What the tests guard is in `src/BuddyApp.Api/Program.cs`: every endpoint asks for a signed-in user unless it says
`AllowAnonymous()` (a fallback authorization policy), the session is a cookie (`HttpOnly`, `Secure`, `SameSite`) and an
unauthenticated call gets 401 rather than a redirect, and a small middleware sets the security headers. A new endpoint is
protected by default; to open one, add `AllowAnonymous()` and its line to the approved list in the same change.

## Sign-in

Until the project has a real identity provider, it has a stub sign-in for development (SEC-6 in `docs/standards/`), so the
work does not wait for one. `POST /api/dev/sign-in` (`src/BuddyApp.Api/StubSignIn.cs`) signs in a made-up user, Dev User
(`dev@example.com`, role `Member`), into the same session cookie a real provider will use; `GET /api/me` answers who is
signed in, and 401 to anyone who is not. `Program.cs` maps the stub only when the environment is `Development` (as
`dotnet run` sets it); in any other environment, a test environment or production, it does not exist and every protected
call without a real session gets 401. `tests/BuddyApp.Api.Tests/StubSignInTests.cs` starts the application in `Production`
and in `Staging` and fails if the stub is there, and checks that in `Development` the stub user gets through a protected call.
The approved list in `EndpointSecurityTests.cs` carries the stub's line because those tests run in `Development`.

To try it with the API running (below):

```sh
curl -i -c cookies.txt -X POST http://localhost:5080/api/dev/sign-in   # 204, and the session cookie
curl -i -b cookies.txt http://localhost:5080/api/me                    # 200 with Dev User; without -b, 401
```

A real provider (Entra ID, say, through OpenID Connect in the API, as SEC-5 asks) replaces the stub without touching the
rest: add the provider as the challenge scheme that signs into the same cookie, delete `StubSignIn.cs`, the lines in
`Program.cs` that map it, its line on the approved list and the Development test in `StubSignInTests.cs`; the tests that it
is absent outside Development can stay, guarding that it never comes back. The cookie, the fallback policy, the endpoints and
the tests that guard them stay as they are.

## Test data

Test data is invented and the same on every run (QLT-4 in `docs/standards/`). In the .NET tests it comes from
`tests/BuddyApp.Api.Tests/SampleData.cs`, a builder on [Bogus](https://github.com/bchavez/Bogus) (MIT, a test
dependency only) with a fixed seed; emails are on `example.com`. A test that needs data asks the builder for it, and
a new kind of data gets its own method there with the same seed. `SampleDataTests.cs` fails if the seed stops giving
the same data.

`validate` builds the .NET projects into `.artifacts/validate/`, apart from their `bin/` and `obj/`, so it runs
while the API is up with `dotnet run`.

## Run in development

In one terminal, start the API on http://localhost:5080:

```sh
dotnet run --project src/BuddyApp.Api
```

In another, start the web app (Vite proxies `/api` to the API):

```sh
npm --prefix web run dev
```

Then open the URL Vite prints (http://localhost:5173 by default). The page shows the API status
from `GET /api/health`, inside the application's frame (`web/src/components/app-shell.tsx`: a navigation that
marks the current screen, at the side or across the top (see The navigation's shape), and a header with the screen's name and the colour choice; below 800 px the navigation is a row
above the header, with nothing hidden). When the check fails, the page says which
failure it was and what to do (an alert: "API unreachable" when the request does not arrive or the dev proxy finds no API,
"API answered with an error (HTTP 500)" when the API answers and has failed); "Check again" shows progress, ignores a second
press while it checks, and the result is announced in a polite status region. The page has a three-way colour choice
(System, Light, Dark): System keeps nothing and follows the system's setting as it changes.

## The look

It lives in `web/src/look.css` (the frame, the cards, the messages), over the theme's variables only, so replacing the
theme repaints it; the one button shape is `web/src/components/ui/button.tsx`, icons are Lucide's and
`web/src/components/brand-mark.tsx` holds the application's mark (the project puts its own there). A new screen goes in
the frame (`<AppShell title="...">`), gets its link in the navigation with `aria-current="page"` on the current one, and
uses the same classes (`card`, `message`). To lay the application out another way, replace that file and the class
names in `web/src/`.

A theme says more than colour: the look reads its finishing variables (letter and headings, corners, depth, the page's background and the header, the navigation and how the current item is marked, buttons and focus), under the names and with the fallbacks of Buddy's theme sample page, so pasting another theme changes those too; `web/src/theme-finish.test.ts` fails when one stops being read. The header sits on the page's opaque colour, so a theme that paints it half transparent keeps what scrolls under it out of sight. The shared button keeps its own solid focus ring in `--ring`; `--focus-outline` draws the focus of links. The template has no fields yet, so nothing reads the theme's `--field-background` and `--field-shadow`: a field the project adds should.

## The navigation's shape

The navigation is at the side or in a top bar, one setting for the whole application: `NAVIGATION` in `web/src/navigation.ts`. `'side'`, as born, is a column at the left from 800 px wide; `'top'` is a bar across the top with no column, its links wrapping when they do not fit. Below 800 px both are a row above the header. The shape the owner chose at discovery, recorded in `docs/discovery/flows.md` under "Design", maps to it: "side navigation at the left" is `'side'`, "top bar only" is `'top'`. In either shape the current screen is marked, the page reads in the order it is seen, and the theme colours the navigation through its `--sidebar-*` variables and finish; its artwork at the foot of the navigation (`--nav-foot-art`) shows at the side only. `web/src/navigation.test.tsx` tests both shapes.

## Readable by default

`web/src/theme-contrast.test.ts` measures the tokens of `web/src/theme.css` (jsdom cannot compute colours, so it reads
them with `web/src/test/contrast.ts`) and fails below 3:1 for a field's border `--input` and the focus ring `--ring`, against
the page, the card and the side navigation, in light and in dark mode, and below 4.5:1 for the error text
`--destructive` on the page and the card. It also fails when `web/src/look.css`, `web/src/App.tsx` or a component of the
project (not shadcn's in `components/ui/`) writes a colour of its own instead of the theme's. It also checks that
the shared button (`web/src/components/ui/button.tsx`) draws its focus ring solid, never as a translucent halo, and that its
outlined variant uses `--input` for its border in both modes. A theme pasted over `theme.css` is held to the same numbers:
one whose `--input` or `--ring` is below 3:1 has to raise them, and so does one whose error text
(`--destructive`) is below 4.5:1. A gap in the page's colour separates the focus ring from the button, so a theme may
paint both in the same colour. The library's own themes meet these numbers.
