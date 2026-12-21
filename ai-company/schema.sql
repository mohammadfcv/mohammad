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

-- Direct orders from the company's own shop, paid in USDT (TRC20) to the owner's wallet.
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,      -- secret link the client keeps
  service TEXT NOT NULL,
  details TEXT NOT NULL,
  words INTEGER,
  amount TEXT NOT NULL,            -- exact USDT amount, unique among open orders
  status TEXT DEFAULT 'awaiting_payment',  -- awaiting_payment | paid | delivered | expired | error
  tx_id TEXT UNIQUE,
  deliverable TEXT,
  review TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  paid_at TEXT,
  delivered_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

-- Marketing: articles the team publishes on the company blog (and its Telegram channel).
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  body TEXT NOT NULL,
  service TEXT,
  social TEXT,
  telegram_sent INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
