-- Isolated reader tables. No bindings or tables from the source publisher.
CREATE TABLE IF NOT EXISTS ht_edition (
  day TEXT PRIMARY KEY,
  stamp TEXT NOT NULL,
  revision TEXT NOT NULL,
  checked INTEGER NOT NULL,
  data TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ht_story (
  id INTEGER PRIMARY KEY,
  stamp TEXT NOT NULL,
  days TEXT NOT NULL,
  body TEXT NOT NULL,
  data TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ht_story_recent ON ht_story(stamp DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ht_resource (
  key TEXT PRIMARY KEY,
  checked INTEGER NOT NULL,
  data TEXT NOT NULL
);
--> statement-breakpoint
-- Optional. Only approved records matching the edition copy are visible.
CREATE TABLE IF NOT EXISTS reader_editorial (
  story_id INTEGER NOT NULL CHECK (story_id > 0),
  source_url TEXT NOT NULL,
  input_summary TEXT NOT NULL DEFAULT '',
  article_published_at TEXT,
  article_updated_at TEXT,
  long_summary TEXT CHECK (length(long_summary) <= 1800),
  correction TEXT CHECK (length(correction) <= 600),
  approved INTEGER NOT NULL DEFAULT 0 CHECK (approved IN (0, 1)),
  PRIMARY KEY (story_id, source_url, input_summary)
);
--> statement-breakpoint
-- Use only in the parallel reader's D1 database.
CREATE TABLE IF NOT EXISTS mail_pending(
  email TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL,
  modes TEXT NOT NULL, expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS mail_expires ON mail_pending(expires);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS mail_subscribers(
  email TEXT PRIMARY KEY, modes TEXT NOT NULL,
  unsub TEXT UNIQUE NOT NULL, confirmed INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS mail_limits(
  bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS mail_issues(
  issue TEXT PRIMARY KEY, subject TEXT NOT NULL, content TEXT NOT NULL, created INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS mail_snapshots(
  issue TEXT PRIMARY KEY, data TEXT NOT NULL, created INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS mail_sent(
  issue TEXT NOT NULL, recipient TEXT NOT NULL,
  claimed INTEGER NOT NULL, state TEXT NOT NULL,
  PRIMARY KEY(issue, recipient)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS reader_reports(
 id TEXT PRIMARY KEY, story_id INTEGER NOT NULL, reason TEXT NOT NULL, created INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reader_reports_story ON reader_reports(story_id,created);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS reader_outcomes(
 thread_id TEXT PRIMARY KEY, question TEXT NOT NULL, summary TEXT NOT NULL, source_url TEXT NOT NULL,
 source_title TEXT NOT NULL, publisher TEXT NOT NULL, resolved_at TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0
);
