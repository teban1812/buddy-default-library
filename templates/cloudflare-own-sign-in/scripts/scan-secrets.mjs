#!/usr/bin/env node
// The secrets scan before each commit (standard SEC-1, no secret in the repository). Born with the project from Buddy's default library.
// It runs gitleaks on what is staged, with the project's .gitleaks.toml when there is one, and names each finding with its file and line:
// the secret itself is never printed (gitleaks redacts it, and only the file, line and rule are read from its report).
//
//   node scripts/scan-secrets.mjs      what is staged (the pre-commit hook, .githooks/pre-commit)
//
// Exit 0: nothing found, or gitleaks is not installed or cannot run here, which is said and lets the commit go on (the pipeline runs
// gitleaks on every push). Exit 1: a secret found, which stops the commit. GITLEAKS_BIN names another gitleaks executable (the tests use it).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const GITLEAKS = process.env.GITLEAKS_BIN || 'gitleaks';
const CONFIG = '.gitleaks.toml';
const INSTALL = 'npm run prerequisites -- --install';
// gitleaks changed its syntax between versions: the newest first, the older after it.
const SYNTAX = [['git', '--pre-commit', '--staged'], ['protect', '--staged']];

const notRun = why => {
  process.stderr.write(`The secrets scan did not run (${why}), so this commit was not checked for secrets (standard SEC-1). Install gitleaks with: ${INSTALL}\n`);
  return 0;
};

function scan() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-secrets-'));
  const report = path.join(dir, 'report.json');
  try {
    let last = '';
    for (const syntax of SYNTAX) {
      fs.rmSync(report, { force: true });
      const args = [...syntax, '--redact', '--no-banner', '--report-format', 'json', '--report-path', report, ...(fs.existsSync(CONFIG) ? ['--config', CONFIG] : [])];
      const r = spawnSync(GITLEAKS, args, { encoding: 'utf8', timeout: 120000 });
      if (r.error) return r.error.code === 'ENOENT' ? notRun('gitleaks is not installed') : notRun(r.error.message);
      const out = `${r.stdout || ''}${r.stderr || ''}`;
      if (r.status === 0) return 0;
      if (r.status === 1 && !/unknown (command|flag)|unknown shorthand/i.test(out)) return found(report, out);
      last = out;
    }
    return notRun(`gitleaks could not run: ${last.trim().split('\n').pop().slice(0, 200)}`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function found(report, out) {
  let findings = [];
  try { findings = JSON.parse(fs.readFileSync(report, 'utf8')); } catch (e) { out = `${out}\n(gitleaks' report could not be read: ${e.message})`; }
  const lines = findings.map(f => `  ${String(f.File).split(path.sep).join('/')}:${f.StartLine}  ${f.Description || f.RuleID}`);
  process.stderr.write(`${[
    'The commit is stopped: gitleaks found what looks like a secret in what is staged (standard SEC-1).',
    '',
    ...(lines.length ? lines : [out.trim()]),
    '',
    'Take it out of the file and keep it in the environment or a secrets store; if it was ever real, rotate it. The secret is not printed here.',
    'If it is invented (a test value), change it so it no longer looks like one, or allow it in .gitleaks.toml with a reason.',
  ].join('\n')}\n`);
  return 1;
}

process.exit(scan());
