CREATE TABLE IF NOT EXISTS stores (id TEXT PRIMARY KEY, name TEXT, admin_key TEXT NOT NULL, export_key TEXT NOT NULL, created TEXT);
CREATE TABLE IF NOT EXISTS products (store_id TEXT NOT NULL, barcode TEXT NOT NULL, name TEXT, PRIMARY KEY (store_id, barcode));
CREATE TABLE IF NOT EXISTS counts (id TEXT PRIMARY KEY, store_id TEXT NOT NULL, barcode TEXT, name TEXT, qty REAL, employee TEXT, branch TEXT, time TEXT);
CREATE INDEX IF NOT EXISTS counts_store ON counts (store_id, time);
