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
