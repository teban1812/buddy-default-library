-- Sample accounts for the local database only (never loaded into production, standard DB-3).
-- Passwords are Better Auth scrypt hashes (salt:key):
--   admin@example.com  / local-admin-2026  (role: admin)
--   reader@example.com / local-reader-2026 (role: readonly)
INSERT OR IGNORE INTO "user" ("id", "name", "email", "emailVerified", "image", "createdAt", "updatedAt", "role")
VALUES
  ('usr-admin', 'Sample Administrator', 'admin@example.com', 1, NULL, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', 'admin'),
  ('usr-reader', 'Sample Reader', 'reader@example.com', 1, NULL, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', 'readonly');

INSERT OR IGNORE INTO "account" ("id", "accountId", "providerId", "userId", "password", "createdAt", "updatedAt")
VALUES
  (
    'acc-admin',
    'usr-admin',
    'credential',
    'usr-admin',
    '565059a49d1ec800d93d194d0554a195:4930ff45dff5162b9ed0274428bfa5d583351aa4c4990990304cb118d86b510fd8eb8af403d9eb4bca9a517f2d73cc9d2ea3615e85f09d78a84ebadb79293456',
    '2026-12-01T00:00:00.000Z',
    '2026-12-01T00:00:00.000Z'
  ),
  (
    'acc-reader',
    'usr-reader',
    'credential',
    'usr-reader',
    '0e52ab7672209ec13acf84649d103010:186e5b7e98d6f65148552831d0264c0bbe01d7249b8a9774878b26ac32f3eef99bfd4e4b1eb01aacbce46d36ab465032c903dd35ff4c0aa2b39fcbdbd3aa579a',
    '2026-12-01T00:00:00.000Z',
    '2026-12-01T00:00:00.000Z'
  );
