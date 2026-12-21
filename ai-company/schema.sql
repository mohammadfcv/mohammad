CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS opportunities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  url TEXT,
  title TEXT,
  description TEXT,
  budget TEXT,
  budget_usd REAL,
  contact_email TEXT,
  posted_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  -- new | skipped | qualified | awaiting_decision | approved | submitted | needs_manual
  -- | rejected | won | lost | delivered | error
  status TEXT DEFAULT 'new',
  fit_score INTEGER,
  win_prob INTEGER,
  est_value_usd REAL,
  bid_amount REAL,
  bid_currency TEXT,
  delivery_days INTEGER,
  scam_risk TEXT,
  analysis TEXT,
  proposal TEXT,
  review TEXT,
  ceo_note TEXT,
  owner_note TEXT,
  deliverable TEXT,
  submit_result TEXT,
  bid_id TEXT,
  UNIQUE(source, external_id)
);
CREATE INDEX IF NOT EXISTS idx_opp_status ON opportunities(status, fit_score);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  opp_id INTEGER,
  sender TEXT NOT NULL,   -- 'owner' or an agent key
  content TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
