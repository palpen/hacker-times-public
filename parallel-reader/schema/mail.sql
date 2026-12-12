-- Use only in the parallel reader's D1 database.
CREATE TABLE IF NOT EXISTS mail_pending(
  email TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL,
  modes TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mail_expires ON mail_pending(expires);
CREATE TABLE IF NOT EXISTS mail_subscribers(
  email TEXT PRIMARY KEY, modes TEXT NOT NULL,
  unsub TEXT UNIQUE NOT NULL, confirmed INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mail_limits(
  bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mail_issues(
  issue TEXT PRIMARY KEY, subject TEXT NOT NULL, content TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mail_snapshots(
  issue TEXT PRIMARY KEY, data TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mail_sent(
  issue TEXT NOT NULL, recipient TEXT NOT NULL,
  claimed INTEGER NOT NULL, state TEXT NOT NULL,
  PRIMARY KEY(issue, recipient)
);
