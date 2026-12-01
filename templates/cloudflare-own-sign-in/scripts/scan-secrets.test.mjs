// Tests of the secrets scan before each commit (standard SEC-1), run by `npm run validate` with Node's own test runner.
// The secret below is built while the test runs, never written as it is, so this file passes gitleaks itself.
// The two tests that need gitleaks are skipped on a machine without it (the pipeline installs it); the one about it missing always runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HAS_GITLEAKS = spawnSync('gitleaks', ['version']).status === 0;
const NEEDS = HAS_GITLEAKS ? {} : { skip: 'gitleaks is not installed on this machine' };

// A token that looks like a GitHub personal access token, random on each run.
const token = () => ['ghp', crypto.randomBytes(27).toString('base64url').replace(/[-_]/g, 'x').slice(0, 36)].join('_');

const git = (cwd, ...args) => spawnSync('git', ['-c', 'user.name=Sample', '-c', 'user.email=sample@example.com', ...args], { cwd, encoding: 'utf8' });
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-secrets-'));
  git(dir, 'init', '-q');
  git(dir, 'config', 'core.hooksPath', '.githooks');
  fs.mkdirSync(path.join(dir, '.githooks'));
  fs.mkdirSync(path.join(dir, 'scripts'));
  for (const f of ['.githooks/pre-commit', 'scripts/scan-secrets.mjs', 'scripts/scan-personal-data.mjs', '.gitleaks.toml']) fs.copyFileSync(path.join(PROJECT, f), path.join(dir, f));
  fs.chmodSync(path.join(dir, '.githooks', 'pre-commit'), 0o755);
  return dir;
}
const commit = (dir, env = {}) => spawnSync('git', ['-c', 'user.name=Sample', '-c', 'user.email=sample@example.com', 'commit', '-m', 'test'], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
const stage = (dir, name, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
  git(dir, 'add', name, '.githooks/pre-commit', 'scripts', '.gitleaks.toml');
};

test('a staged file with a secret stops the commit, naming the file and line and never showing the secret', NEEDS, () => {
  const dir = repo(), secret = token();
  stage(dir, 'src/client.js', `// the client\nconst auth = "${secret}";\n`);
  const r = commit(dir);
  assert.notEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /src\/client\.js:2 /);
  assert.ok(!(r.stdout + r.stderr).includes(secret), 'the secret is not printed');
  assert.notEqual(git(dir, 'rev-parse', '--verify', '-q', 'HEAD').status, 0, 'no commit was made');
});

test('a clean commit passes and the secrets scan says nothing is wrong', NEEDS, () => {
  const dir = repo();
  stage(dir, 'src/client.js', 'export const answer = 42;\n');
  const r = commit(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!/did not run/.test(r.stdout + r.stderr));
});

test('with gitleaks missing the commit goes on and says the secrets scan did not run, and how to install it', () => {
  const dir = repo();
  stage(dir, 'src/client.js', `const auth = "${token()}";\n`);
  const r = commit(dir, { GITLEAKS_BIN: 'gitleaks-that-is-not-installed' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /The secrets scan did not run \(gitleaks is not installed\)/);
  assert.match(r.stderr, /npm run prerequisites -- --install/);
  assert.equal(git(dir, 'rev-parse', '--verify', '-q', 'HEAD').status, 0, 'the commit was made');
});
