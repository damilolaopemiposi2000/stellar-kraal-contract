import Database from 'better-sqlite3';
import path from 'path';

export type DbInstance = Database.Database;

/**
 * Open (or create) the SQLite database and apply the schema.
 * Pass `:memory:` for an in-process test database.
 */
export function openDb(filePath: string = path.join(__dirname, '../../data/stellarkraal.db')): DbInstance {
  const db = new Database(filePath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  applySchema(db);
  return db;
}

function applySchema(db: DbInstance): void {
  db.exec(`
    -- Users -------------------------------------------------------------------
    CREATE TABLE IF NOT EXISTS users (
      id          TEXT PRIMARY KEY,
      wallet      TEXT UNIQUE NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Carbon projects ---------------------------------------------------------
    CREATE TABLE IF NOT EXISTS carbon_projects (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      registry_id   TEXT NOT NULL,
      vintage_year  INTEGER NOT NULL,
      methodology   TEXT NOT NULL,
      country       TEXT NOT NULL,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Credit holdings (portfolio) --------------------------------------------
    CREATE TABLE IF NOT EXISTS credit_holdings (
      id          TEXT PRIMARY KEY,
      user_id     TEXT NOT NULL REFERENCES users(id),
      project_id  TEXT NOT NULL REFERENCES carbon_projects(id),
      amount      INTEGER NOT NULL,  -- tonnes CO2e
      acquired_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Trade history -----------------------------------------------------------
    CREATE TABLE IF NOT EXISTS trades (
      id              TEXT PRIMARY KEY,
      user_id         TEXT NOT NULL REFERENCES users(id),
      project_id      TEXT NOT NULL REFERENCES carbon_projects(id),
      trade_type      TEXT NOT NULL CHECK (trade_type IN ('BUY','SELL')),
      quantity        INTEGER NOT NULL,  -- tonnes CO2e
      price_usd_cents INTEGER NOT NULL,  -- price per tonne in USD cents
      counterparty_id TEXT,
      traded_at       TEXT NOT NULL DEFAULT (datetime('now')),
      settlement_date TEXT,
      instrument_id   TEXT NOT NULL  -- MiFID II instrument identifier
    );

    -- Retirement records ------------------------------------------------------
    CREATE TABLE IF NOT EXISTS retirements (
      id              TEXT PRIMARY KEY,
      user_id         TEXT NOT NULL REFERENCES users(id),
      project_id      TEXT NOT NULL REFERENCES carbon_projects(id),
      quantity        INTEGER NOT NULL,  -- tonnes CO2e
      beneficiary     TEXT NOT NULL,
      retirement_reason TEXT NOT NULL,
      retired_at      TEXT NOT NULL DEFAULT (datetime('now')),
      serial_number   TEXT NOT NULL UNIQUE
    );

    -- Audit log ---------------------------------------------------------------
    CREATE TABLE IF NOT EXISTS audit_log (
      id          TEXT PRIMARY KEY,
      user_id     TEXT NOT NULL,
      action      TEXT NOT NULL,
      resource    TEXT NOT NULL,
      detail      TEXT,           -- JSON blob
      export_hash TEXT,           -- SHA-256 hex of exported payload
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}
