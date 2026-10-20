-- Waitlist for sold-out nights. One row per guest; rows are never deleted,
-- staff "remove" sets status so the history stays.
CREATE TABLE IF NOT EXISTS waitlist (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at  TEXT    NOT NULL,             -- ISO UTC; the queue order
  first_name  TEXT    NOT NULL,
  last_name   TEXT    NOT NULL,
  phone       TEXT    NOT NULL,             -- E.164
  party_size  INTEGER NOT NULL,
  bottles     TEXT    NOT NULL,             -- '1' | '2' | '3' | '4+'
  status      TEXT    NOT NULL DEFAULT 'waiting',  -- 'waiting' | 'removed'
  removed_at  TEXT
);
CREATE INDEX IF NOT EXISTS waitlist_queue ON waitlist (status, created_at, id);
