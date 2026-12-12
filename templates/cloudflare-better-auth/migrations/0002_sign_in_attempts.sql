-- The failed sign-ins (functions/_lib/sign-in-limit.ts). A row per (address, email) holds the 5 failures within
-- 15 minutes before that account waits at that address; the row with an empty email is the address's own count,
-- 20 failures within 15 minutes for any account before the whole address waits. Old rows are deleted as new
-- ones come.
CREATE TABLE IF NOT EXISTS sign_in_attempts (
  address TEXT NOT NULL,
  email TEXT NOT NULL,
  failures INTEGER NOT NULL,
  first_failed_at TEXT NOT NULL,
  locked_until TEXT,
  PRIMARY KEY (address, email)
);

CREATE INDEX IF NOT EXISTS idx_sign_in_attempts_first ON sign_in_attempts(first_failed_at);
