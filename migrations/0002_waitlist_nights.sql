-- Each entry belongs to one club night (YYYY-MM-DD; the night runs until 3am
-- the next morning). Seated guests are kept, with the time they were seated.
ALTER TABLE waitlist ADD COLUMN night TEXT;
ALTER TABLE waitlist ADD COLUMN seated_at TEXT;
CREATE INDEX IF NOT EXISTS waitlist_night ON waitlist (night, status, created_at, id);
