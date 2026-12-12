CREATE TABLE IF NOT EXISTS reader_reports(
 id TEXT PRIMARY KEY, story_id INTEGER NOT NULL, reason TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reader_reports_story ON reader_reports(story_id,created);
CREATE TABLE IF NOT EXISTS reader_outcomes(
 thread_id TEXT PRIMARY KEY, question TEXT NOT NULL, summary TEXT NOT NULL, source_url TEXT NOT NULL,
 source_title TEXT NOT NULL, publisher TEXT NOT NULL, resolved_at TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0
);
