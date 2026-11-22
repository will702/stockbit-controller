import { DatabaseSync } from 'node:sqlite';

export function openDatabase(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA synchronous = NORMAL;
  `);
  runMigrations(db);
  return db;
}

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      profile_dir TEXT NOT NULL UNIQUE,
      is_master INTEGER NOT NULL DEFAULT 0,
      is_market_feed INTEGER NOT NULL DEFAULT 0,
      low_memory_mode INTEGER NOT NULL DEFAULT 1,
      block_heavy_media INTEGER NOT NULL DEFAULT 0,
      default_multiplier REAL NOT NULL DEFAULT 1.0,
      max_order_idr INTEGER NOT NULL DEFAULT 50000000,
      daily_order_limit INTEGER NOT NULL DEFAULT 50,
      buy_fee_bps INTEGER NOT NULL DEFAULT 15,
      sell_fee_bps INTEGER NOT NULL DEFAULT 25,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS account_groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL DEFAULT '#3b82f6',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS account_group_members (
      group_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      PRIMARY KEY (group_id, account_id),
      FOREIGN KEY (group_id) REFERENCES account_groups(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS endpoint_bindings (
      action TEXT PRIMARY KEY,
      host TEXT NOT NULL,
      method TEXT NOT NULL,
      url_template TEXT NOT NULL,
      required_headers_json TEXT NOT NULL,
      body_template_json TEXT,
      response_path_hints_json TEXT NOT NULL,
      sample_status INTEGER,
      verified_at TEXT,
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Phase 2-4 forward-compatible tables (populated in later phases)
    CREATE TABLE IF NOT EXISTS order_batches (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT NOT NULL UNIQUE,
      symbol TEXT NOT NULL,
      side TEXT NOT NULL,
      price INTEGER NOT NULL,
      dry_run INTEGER NOT NULL,
      intent_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_legs (
      id TEXT PRIMARY KEY,
      batch_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      lots INTEGER NOT NULL,
      price INTEGER NOT NULL,
      status TEXT NOT NULL,
      broker_order_id TEXT,
      error_message TEXT,
      latency_ms INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (batch_id) REFERENCES order_batches(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tpsl_rules (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      mode TEXT NOT NULL,
      tp_price INTEGER,
      sl_price INTEGER,
      trailing_percent REAL,
      high_watermark INTEGER,
      sell_percent REAL NOT NULL DEFAULT 100,
      native_order_id TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS copy_trade_rules (
      id TEXT PRIMARY KEY,
      master_account_id TEXT NOT NULL,
      follower_account_id TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      mode TEXT NOT NULL DEFAULT 'CONFIRM_QUEUE',
      sizing_strategy TEXT NOT NULL DEFAULT 'PROPORTIONAL_RDN_RATIO',
      ratio REAL NOT NULL DEFAULT 1.0,
      mirror_buys INTEGER NOT NULL DEFAULT 1,
      mirror_sells INTEGER NOT NULL DEFAULT 1,
      mirror_cancels INTEGER NOT NULL DEFAULT 1,
      mirror_auto_orders INTEGER NOT NULL DEFAULT 0,
      symbol_allowlist_json TEXT NOT NULL DEFAULT '[]',
      symbol_blocklist_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (master_account_id, follower_account_id),
      FOREIGN KEY (master_account_id) REFERENCES accounts(id) ON DELETE CASCADE,
      FOREIGN KEY (follower_account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS dry_run_wallets (
      account_id TEXT PRIMARY KEY,
      rdn_cash_idr INTEGER NOT NULL,
      buying_power_idr INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS dry_run_positions (
      account_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      total_lots INTEGER NOT NULL,
      available_lots INTEGER NOT NULL,
      avg_price REAL NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (account_id, symbol),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS dry_run_orders (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      side TEXT NOT NULL,
      price INTEGER NOT NULL,
      lots INTEGER NOT NULL,
      filled_lots INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS dry_run_auto_orders (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      side TEXT NOT NULL,
      trigger_condition TEXT NOT NULL,
      trigger_price INTEGER NOT NULL,
      order_price INTEGER NOT NULL,
      lots INTEGER NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS copy_trade_audit_log (
      id TEXT PRIMARY KEY,
      proposal_id TEXT NOT NULL,
      master_account_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      symbol TEXT NOT NULL,
      price INTEGER NOT NULL,
      lots INTEGER NOT NULL,
      mode TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  ensureColumn(db, 'tpsl_rules', 'is_fca', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'tpsl_rules', 'dry_run', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(
    db,
    'tpsl_rules',
    'order_slippage_ticks',
    'INTEGER NOT NULL DEFAULT 1',
  );
  ensureColumn(db, 'tpsl_rules', 'native_tp_order_id', 'TEXT');
  ensureColumn(db, 'tpsl_rules', 'native_sl_order_id', 'TEXT');
  ensureColumn(db, 'tpsl_rules', 'triggered_reason', 'TEXT');
  ensureColumn(db, 'tpsl_rules', 'triggered_price', 'INTEGER');
  ensureColumn(db, 'tpsl_rules', 'execution_order_id', 'TEXT');
  ensureColumn(db, 'tpsl_rules', 'last_error', 'TEXT');
}

function ensureColumn(
  db: DatabaseSync,
  tableName: string,
  columnName: string,
  columnDef: string,
): void {
  const cols = db
    .prepare(`PRAGMA table_info(${tableName})`)
    .all() as Array<{ name: string }>;
  const exists = cols.some((c) => c.name === columnName);
  if (!exists) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`);
  }
}
