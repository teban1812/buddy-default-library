// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createTestDb, migrationFiles, type SqliteD1Database } from './helpers/d1-sqlite.ts';

describe('the D1 schema and the seed', () => {
  let db: SqliteD1Database | null = null;
  afterEach(() => {
    db?.close();
    db = null;
  });

  it('numbers the migrations so they apply in order', () => {
    const files = migrationFiles();
    expect(files[0]).toBe('0001_init.sql');
    for (const name of files) expect(name).toMatch(/^\d{4}_[a-z0-9_]+\.sql$/);
  });

  it('creates the tables Better Auth and its rate limiter need', async () => {
    db = createTestDb();
    const { results } = await db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all<{ name: string }>();
    expect(results.map((r) => r.name)).toEqual(
      expect.arrayContaining(['account', 'rateLimit', 'session', 'user', 'verification']),
    );
    // The sign-in limit is Better Auth's own, counted in rateLimit: the template keeps no table of its own for it.
    expect(results.map((r) => r.name)).not.toContain('sign_in_attempts');
    const columns = await db.prepare('PRAGMA table_info("user")').all<{ name: string }>();
    expect(columns.results.map((c) => c.name)).toContain('role');
  });

  it('seeds one account per role, with hashed passwords and no broken reference', async () => {
    db = createTestDb({ seed: true });
    const roles = await db
      .prepare('SELECT role, COUNT(*) AS total FROM "user" GROUP BY role ORDER BY role')
      .all<{ role: string; total: number }>();
    expect(roles.results).toEqual([
      { role: 'admin', total: 1 },
      { role: 'readonly', total: 1 },
    ]);
    const accounts = await db
      .prepare('SELECT password FROM "account" WHERE providerId = ?')
      .bind('credential')
      .all<{ password: string | null }>();
    expect(accounts.results.length).toBe(2);
    for (const row of accounts.results) {
      expect(row.password).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
    }
    expect((await db.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
  });
});
