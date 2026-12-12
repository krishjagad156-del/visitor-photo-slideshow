const fs = require('fs');
const path = require('path');
const { Database } = require('./sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS visitors (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  phone         TEXT NOT NULL UNIQUE,            -- normalised E.164, the identity of a visitor
  name          TEXT NOT NULL,
  visit_count   INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  last_visit_at TEXT
);
CREATE TABLE IF NOT EXISTS visits (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id      INTEGER NOT NULL REFERENCES visitors(id) ON DELETE CASCADE,
  token_hash      TEXT NOT NULL,                 -- sha256 of the one-time upload token
  consent_version TEXT NOT NULL,
  consented_at    TEXT NOT NULL,
  photo_count     INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS photos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id INTEGER NOT NULL REFERENCES visitors(id) ON DELETE CASCADE,
  visit_id   INTEGER NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
  filename   TEXT NOT NULL UNIQUE,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_photos_visitor ON photos(visitor_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_photos_created ON photos(created_at);
CREATE INDEX IF NOT EXISTS idx_visits_visitor ON visits(visitor_id);
`;

function openDb(dataDir) {
  fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true });
  const db = new Database(path.join(dataDir, 'app.db'));
  db.pragma('journal_mode = WAL'); // readers do not block the writer -> safe for simultaneous uploads
  db.pragma('busy_timeout = 5000'); // wait instead of failing when another upload holds the write lock
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

module.exports = { openDb };
