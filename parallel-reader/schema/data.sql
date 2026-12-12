-- Isolated reader tables. No bindings or tables from the source publisher.
CREATE TABLE IF NOT EXISTS ht_edition (
  day TEXT PRIMARY KEY,
  stamp TEXT NOT NULL,
  revision TEXT NOT NULL,
  checked INTEGER NOT NULL,
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ht_story (
  id INTEGER PRIMARY KEY,
  stamp TEXT NOT NULL,
  days TEXT NOT NULL,
  body TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ht_story_recent ON ht_story(stamp DESC);
CREATE TABLE IF NOT EXISTS ht_resource (
  key TEXT PRIMARY KEY,
  checked INTEGER NOT NULL,
  data TEXT NOT NULL
);
