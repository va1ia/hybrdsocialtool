CREATE TABLE instagram_sync (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  snapshot TEXT,
  run_id TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  last_attempt INTEGER NOT NULL DEFAULT 0,
  day_key TEXT NOT NULL DEFAULT '',
  day_count INTEGER NOT NULL DEFAULT 0,
  month_key TEXT NOT NULL DEFAULT '',
  month_count INTEGER NOT NULL DEFAULT 0
);
