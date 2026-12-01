---
lifecycle: birth
set: cloudflare-better-auth
---
# Prerequisites: web on Cloudflare with Better Auth

What a machine needs to build, run and test a project of the `cloudflare-better-auth` profile, on top of what Buddy himself needs (Claude Code or Antigravity, Node.js and git). Buddy reads this table when the owner chooses the profile, before the project is born: he runs each check, says in plain words what is missing, and installs each tool only with the owner's yes. It is **born with the project**, like the profile's standards: when the project moves to another version of a tool, its Standards Owner updates the row here.

Wrangler, Cloudflare's command line, is not here: it comes with the project as a development dependency, pinned by its lock file (STK-3), and no Cloudflare account or other vendor account is needed until the project decides to publish (OPS-1).

Each row is read by a program, the template's `scripts/check-prerequisites.mjs` (`npm run prerequisites`, and first in `npm run setup`): "How to check it" is one command that prints the version, and "Minimum version" is a plain number, the lowest version that prints there and builds the project; the columns are found by their names. The Windows column is a winget id (`winget install --id <id> -e`), the Mac column a Homebrew formula or cask (`brew install <name>`, `brew install --cask <name>`) and the Linux column an apt package (`sudo apt-get install -y <package>`, on Ubuntu 24.04 or later, Claude's cloud sessions included) or, where apt has none or an older one, the vendor's download; "none" says the tool has no package there and how to install it by hand.

| Tool | How to check it | Minimum version | Windows (winget id) | Mac (Homebrew) | Linux (apt or download) | Needed for |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| Node.js (with npm) | `node --version` | 24 | `OpenJS.NodeJS.LTS` | formula `node` | none: Ubuntu's own package is older. Download Node.js 24 from https://nodejs.org/en/download (the Linux binaries), or use NodeSource's apt repository, and put it first on the PATH | installing the dependencies (`npm run setup`), building the page and running the tests, whose D1 in memory needs Node's `node:sqlite` (STK-3, TST-1) |
| Semgrep | `semgrep --version` | 1 | none: install Python (`Python.Python.3.13`), then `pip install semgrep` (Semgrep's Windows support is in beta) | formula `semgrep` | none: `sudo apt-get install -y pipx` (without `sudo` when you are root, as in Claude's cloud), then `pipx install semgrep` and `pipx ensurepath`, so `semgrep` is on the PATH of a new terminal (Ubuntu refuses a system-wide `pip install`) | the project's Semgrep rules, run by `npm run scan` once per change (DB-2, CRF-1) |
| gitleaks | `gitleaks version` | 8.21 | `Gitleaks.Gitleaks` | formula `gitleaks` | none: Ubuntu's package is older. Download the `linux_x64` archive of the latest release from https://github.com/gitleaks/gitleaks/releases and put `gitleaks` in `/usr/local/bin` | the secrets scan before each commit (SEC-1, SEC-6); without it the commit goes on and says the scan did not run |
