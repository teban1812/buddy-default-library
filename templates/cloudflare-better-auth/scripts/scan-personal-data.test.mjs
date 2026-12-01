// Tests of the personal-data scan (standard SEC-8), run by `npm run validate` with Node's own test runner.
// The personal data below is built while the test runs, never written as it is, so this file passes the scan itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCAN = fileURLToPath(new URL('./scan-personal-data.mjs', import.meta.url));
const PROJECT = path.dirname(path.dirname(SCAN));

const email = ['ana.rojas.mora', 'gmail.com'].join('@');
const phone = ['+506', '8812', '3456'].join(' ');
const card = ['4111', '1111', '1111', '1111'].join(' ');        // a test number of the card networks: it passes Luhn
const cedula = ['1', '0234', '0567'].join('-');

const git = (cwd, ...args) => spawnSync('git', ['-c', 'user.name=Sample', '-c', 'user.email=sample@example.com', ...args], { cwd, encoding: 'utf8' });
const scan = (cwd, ...args) => spawnSync(process.execPath, [SCAN, ...args], { cwd, encoding: 'utf8' });
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-data-'));
  git(dir, 'init', '-q');
  fs.mkdirSync(path.join(dir, 'tests', 'fixtures'), { recursive: true });
  return dir;
}
const fixture = ['{', `  "email": "${email}",`, `  "phone": "${phone}",`, `  "card": "${card}",`, `  "id": "${cedula}"`, '}', ''].join('\n');

test('a fixture with an email on gmail.com, a phone, a card number and a cédula is refused, naming the file and each line', () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'tests', 'fixtures', 'customer.json'), fixture);
  const r = scan(dir);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  for (const [line, kind] of [[2, 'email address'], [3, 'phone number'], [4, 'card number'], [5, 'national identity number']])
    assert.match(r.stderr, new RegExp(`tests/fixtures/customer\\.json:${line} +an? ${kind}`));
  assert.ok(!r.stderr.includes(email) && !r.stderr.includes(card), 'the finding is not printed whole');
  assert.match(r.stderr, /--allow <file> --reason/);
});

test('with an allowlist entry for its content the file passes, and once it changes it is refused again', () => {
  const dir = repo();
  const file = path.join(dir, 'tests', 'fixtures', 'customer.json');
  fs.writeFileSync(file, fixture);
  const allowed = scan(dir, '--allow', 'tests/fixtures/customer.json', '--reason', 'Invented customer for the import test');
  assert.equal(allowed.status, 0, allowed.stdout + allowed.stderr);
  const list = JSON.parse(fs.readFileSync(path.join(dir, '.personal-data-allow.json'), 'utf8'));
  assert.deepEqual(list.allow.map(e => [e.path, e.reason, e.sha256.length]), [['tests/fixtures/customer.json', 'Invented customer for the import test', 64]]);
  assert.equal(scan(dir).status, 0);

  fs.appendFileSync(file, '\n');
  const again = scan(dir);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /tests\/fixtures\/customer\.json:2 +an email address/);
  assert.match(again.stderr, /changed since its exception was approved/);
});

test('before a commit: what is staged is refused, the allowlist entry lets it through, a change is refused again', () => {
  const dir = repo();
  const file = path.join(dir, 'tests', 'fixtures', 'customer.json');
  fs.writeFileSync(file, fixture);
  fs.mkdirSync(path.join(dir, '.githooks'));
  fs.copyFileSync(path.join(PROJECT, '.githooks', 'pre-commit'), path.join(dir, '.githooks', 'pre-commit'));
  fs.chmodSync(path.join(dir, '.githooks', 'pre-commit'), 0o755);
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.copyFileSync(SCAN, path.join(dir, 'scripts', 'scan-personal-data.mjs'));
  fs.copyFileSync(path.join(PROJECT, 'scripts', 'scan-secrets.mjs'), path.join(dir, 'scripts', 'scan-secrets.mjs'));   // the hook runs it too
  git(dir, 'config', 'core.hooksPath', '.githooks');
  git(dir, 'add', 'tests/fixtures/customer.json', 'scripts/scan-personal-data.mjs', '.githooks/pre-commit');
  const refused = git(dir, 'commit', '-q', '-m', 'test: add a fixture');
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /tests\/fixtures\/customer\.json:4 +a card number/);

  assert.equal(scan(dir, '--allow', 'tests/fixtures/customer.json', '--reason', 'Invented customer').status, 0);
  const unstaged = git(dir, 'commit', '-q', '-m', 'test: add a fixture');
  assert.notEqual(unstaged.status, 0, 'the allowlist counts once it is part of the commit');
  assert.match(unstaged.stderr, /git add \.personal-data-allow\.json/);
  git(dir, 'add', '.personal-data-allow.json');
  const passed = git(dir, 'commit', '-q', '-m', 'test: add a fixture');
  assert.equal(passed.status, 0, passed.stderr);

  fs.appendFileSync(file, `"${email}"\n`);
  git(dir, 'add', 'tests/fixtures/customer.json');
  const changed = git(dir, 'commit', '-q', '-m', 'test: change the fixture');
  assert.notEqual(changed.status, 0);
  assert.match(changed.stderr, /tests\/fixtures\/customer\.json:7 +an email address/);
});

test('a work document (Markdown anywhere, a text document under docs/) may name people and their work email; code and data files may not, docs/ included', () => {
  const dir = repo();
  const author = `Written by Ana Rojas Mora (${email}), approved by the board.`;
  fs.mkdirSync(path.join(dir, 'docs', 'inputs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'docs', 'exports'));
  fs.mkdirSync(path.join(dir, 'src', 'docs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'policies'));
  fs.writeFileSync(path.join(dir, 'policies', 'travel.md'), `# Travel policy\n\n${author}\n`);
  fs.writeFileSync(path.join(dir, 'README.MD'), `${author}\n`);
  fs.writeFileSync(path.join(dir, 'docs', 'minutes.md'), `Present: ${author}\n`);
  fs.writeFileSync(path.join(dir, 'docs', 'notes.txt'), `${author}\n`);
  fs.writeFileSync(path.join(dir, 'docs', 'inputs', 'regulation.txt'), `${author}\n`);
  const documents = scan(dir);
  assert.equal(documents.status, 0, documents.stderr);
  const named = scan(dir, 'policies/travel.md', 'docs/minutes.md', 'docs/notes.txt');
  assert.equal(named.status, 0, named.stderr);

  fs.writeFileSync(path.join(dir, 'src', 'owner.ts'), `const owner = '${email}';\n`);
  fs.writeFileSync(path.join(dir, 'tests', 'fixtures', 'people.json'), `[{ "email": "${email}" }]\n`);
  fs.writeFileSync(path.join(dir, 'tests', 'fixtures', 'people.csv'), `name,email\nAna Rojas Mora,${email}\n`);
  fs.writeFileSync(path.join(dir, 'src', 'docs.json'), `{ "email": "${email}" }\n`);
  fs.writeFileSync(path.join(dir, 'src', 'docs', 'people.json'), `{ "email": "${email}" }\n`);
  fs.writeFileSync(path.join(dir, 'notes.mdx'), `${author}\n`);
  fs.writeFileSync(path.join(dir, 'docs', 'inputs', 'signatures.csv'), `name,email\nAna Rojas Mora,${email}\n`);
  fs.writeFileSync(path.join(dir, 'docs', 'exports', 'people.csv'), `name,email\nAna Rojas Mora,${email}\n`);
  fs.writeFileSync(path.join(dir, 'docs', 'exports', 'staff.TSV'), `name\temail\nAna Rojas Mora\t${email}\n`);
  fs.writeFileSync(path.join(dir, 'docs', 'data.json'), `{ "email": "${email}" }\n`);
  const r = scan(dir);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  for (const file of ['src/owner.ts:1', 'tests/fixtures/people.json:1', 'tests/fixtures/people.csv:2', 'src/docs.json:1', 'src/docs/people.json:1', 'notes.mdx:1',
    'docs/inputs/signatures.csv:2', 'docs/exports/people.csv:2', 'docs/exports/staff.TSV:2', 'docs/data.json:1'])
    assert.match(r.stderr, new RegExp(`${file.replace(/\./g, '\\.')} +an email address`));
  assert.doesNotMatch(r.stderr, /travel\.md|README\.MD|minutes\.md|notes\.txt|regulation\.txt/);
  const one = scan(dir, 'docs/exports/people.csv');
  assert.equal(one.status, 1, one.stdout + one.stderr);
});

test('before a commit: a Markdown document naming its author passes, a fixture with the same email is refused', () => {
  const dir = repo();
  fs.mkdirSync(path.join(dir, '.githooks'));
  fs.copyFileSync(path.join(PROJECT, '.githooks', 'pre-commit'), path.join(dir, '.githooks', 'pre-commit'));
  fs.chmodSync(path.join(dir, '.githooks', 'pre-commit'), 0o755);
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.copyFileSync(SCAN, path.join(dir, 'scripts', 'scan-personal-data.mjs'));
  fs.copyFileSync(path.join(PROJECT, 'scripts', 'scan-secrets.mjs'), path.join(dir, 'scripts', 'scan-secrets.mjs'));   // the hook runs it too
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs', 'minutes.md'), `Present: Ana Rojas Mora (${email}).\n`);
  git(dir, 'config', 'core.hooksPath', '.githooks');
  git(dir, 'add', 'docs/minutes.md', 'scripts/scan-personal-data.mjs', '.githooks/pre-commit');
  const passed = git(dir, 'commit', '-q', '-m', 'docs: add the minutes');
  assert.equal(passed.status, 0, passed.stderr);

  fs.writeFileSync(path.join(dir, 'tests', 'fixtures', 'people.json'), `[{ "email": "${email}" }]\n`);
  git(dir, 'add', 'tests/fixtures/people.json');
  const refused = git(dir, 'commit', '-q', '-m', 'test: add people');
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /tests\/fixtures\/people\.json:1 +an email address/);
});

test('reserved domains, documentation numbers and everyday numbers pass', () => {
  const dir = repo();
  const lines = [
    'admin@example.com, reader@example.org, x@example.net, a@shop.example.com, b@host.test, c@no.invalid, d@dev.localhost',
    'logo@2x.png, react@19.3.1, version 4.168.0, the date 2026-11-26, the years 2025-2026',
    'a hash 8a0da4d4e75c5539cde9d56e7074422d, 100000 iterations, a limit of 500000000, a timestamp 1764192000000',
    'a seed 20261126, port 5173, a price 1234.56',
  ];
  fs.writeFileSync(path.join(dir, 'tests', 'fixtures', 'clean.txt'), lines.join('\n') + '\n');
  const r = scan(dir);
  assert.equal(r.status, 0, r.stderr);
});

test('a cédula of nine digits next to a comma is found: a CSV row, a JSON number, a SQL tuple', () => {
  const dir = repo();
  const id = ['102', '340', '567'].join('');
  const files = { 'a.csv': `cedula,name\n${id},Ana\n`, 'd.csv': `name,cedula\nAna,${id}\n`, 'b.json': `{"cedula": ${id}, "name": "Ana"}\n`, 'c.sql': `INSERT INTO p VALUES (${id}, 'Ana');\n`, 'e.csv': `${id}\n` };
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, 'tests', 'fixtures', name), text);
  const r = scan(dir);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  for (const [name, line] of [['a.csv', 2], ['d.csv', 2], ['b.json', 1], ['c.sql', 1], ['e.csv', 1]]) assert.match(r.stderr, new RegExp(`tests/fixtures/${name.replace('.', '\\.')}:${line} +a national identity number`));
});

test('longer digit runs, decimals and thousands separators are not a cédula', () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'tests', 'fixtures', 'numbers.csv'), 'total,1,234,567,890\nx,1234567890,y\nprice,123456789.50\nid,1234567890123\n');
  const r = scan(dir);
  assert.equal(r.status, 0, r.stderr);
});

test('a UTF-16 file (BOM, little or big endian, or none) is read like any other; a real binary file is skipped', () => {
  const dir = repo();
  const text = `name,email\nAna,${email}\n`;
  const le = Buffer.from(text, 'utf16le');
  const be = Buffer.from(le); be.swap16();
  const dirf = path.join(dir, 'tests', 'fixtures');
  fs.writeFileSync(path.join(dirf, 'le.csv'), Buffer.concat([Buffer.from([0xff, 0xfe]), le]));
  fs.writeFileSync(path.join(dirf, 'be.csv'), Buffer.concat([Buffer.from([0xfe, 0xff]), be]));
  fs.writeFileSync(path.join(dirf, 'nobom.csv'), le);
  const r = scan(dir);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  for (const name of ['le.csv', 'be.csv', 'nobom.csv']) assert.match(r.stderr, new RegExp(`tests/fixtures/${name.replace('.', '\\.')}:2 +an email address`));
  const binary = Buffer.alloc(2000); binary.write(email, 100); binary[500] = 7;
  const clean = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-data-'));
  git(clean, 'init', '-q');
  fs.writeFileSync(path.join(clean, 'image.bin'), binary);
  assert.equal(scan(clean).status, 0);
  // an exception for a UTF-16 file covers its content and no other
  assert.equal(scan(dir, '--allow', 'tests/fixtures/le.csv', '--reason', 'Invented customer').status, 0);
  assert.equal(scan(dir, 'tests/fixtures/le.csv').status, 0);
});

test('the SSH user git@github.com and GitHub\'s own senders are not a person', () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, '.gitmodules'), '[submodule "x"]\n\turl = git@github.com:org/x.git\n');
  fs.writeFileSync(path.join(dir, 'release.yml'), 'git config user.email "github-actions@github.com"\n');
  assert.equal(scan(dir).status, 0);
  fs.writeFileSync(path.join(dir, 'tests', 'fixtures', 'p.json'), '{"email": "ana' + '@github.com"}\n');
  assert.equal(scan(dir).status, 1);
});

test('the seeds and test data the project was born with pass', () => {
  const born = ['seeds/seed.sql', 'tests/helpers/test-data.ts', 'tests/BuddyApp.Api.Tests/SampleData.cs', 'docs/base-application.md']
    .filter(f => fs.existsSync(path.join(PROJECT, f)));
  assert.ok(born.length >= 2, `found ${born.join(', ')}`);
  const r = scan(PROJECT, ...born);
  assert.equal(r.status, 0, r.stderr);
});

test('a malformed allowlist stops the scan and says why', () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, '.personal-data-allow.json'), JSON.stringify({ allow: [{ path: 'a.txt', sha256: 'x' }] }));
  const r = scan(dir);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /\.personal-data-allow\.json.*reason/);
});
