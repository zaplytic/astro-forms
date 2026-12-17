CREATE TABLE zaplytic_submissions (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  form_id TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  dedupe_key TEXT NOT NULL,
  name TEXT,
  phone TEXT,
  email TEXT,
  message TEXT,
  metadata TEXT NOT NULL CHECK(json_valid(metadata)),
  notifications TEXT NOT NULL CHECK(json_valid(notifications)),
  UNIQUE(site_id, form_id, dedupe_key)
) STRICT;
CREATE INDEX zaplytic_site_time ON zaplytic_submissions(site_id, created_at);
CREATE INDEX zaplytic_recovery ON zaplytic_submissions(site_id, created_at)
WHERE instr(notifications, '"state":"pending"') OR instr(notifications, '"state":"retry"');
