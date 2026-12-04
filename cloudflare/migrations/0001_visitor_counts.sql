CREATE TABLE analytics_visitors (
  visitor_id TEXT PRIMARY KEY NOT NULL,
  first_seen INTEGER NOT NULL DEFAULT (unixepoch()),
  last_seen INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE analytics_sessions (
  session_id TEXT PRIMARY KEY NOT NULL,
  visitor_id TEXT NOT NULL REFERENCES analytics_visitors (visitor_id) ON DELETE CASCADE,
  last_seen INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE analytics_stats (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  unique_visitors INTEGER NOT NULL DEFAULT 0
);

INSERT INTO analytics_stats (id, unique_visitors) VALUES (1, 0);

CREATE TRIGGER analytics_visitor_inserted
AFTER INSERT ON analytics_visitors
BEGIN
  UPDATE analytics_stats
  SET unique_visitors = unique_visitors + 1
  WHERE id = 1;
END;

CREATE INDEX analytics_sessions_last_seen_idx
  ON analytics_sessions (last_seen);
