import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { BUNDLED_CN_HOLIDAYS } from "./holidays-data";
import type { AppSettings, HolidayEntry } from "./types";

export const DEFAULT_SETTINGS: AppSettings = {
  remind_days: 3,
  default_cycle_mode: "monthly_anchor",
  default_cost: 0,
  currency_symbol: "¥",
  timezone: "Asia/Shanghai",
  notify_time: "09:00",
  holiday_buffer_before: 2,
  holiday_buffer_after: 1,
  makeup_workday_policy: "caution",
  daily_expiry_limit: 5,
  webhook_enabled: false,
  webhook_url: "",
  webhook_secret: "",
  telegram_enabled: false,
  telegram_bot_token: "",
  telegram_chat_id: "",
  smtp_enabled: false,
  smtp_host: "",
  smtp_port: 465,
  smtp_secure: true,
  smtp_user: "",
  smtp_pass: "",
  smtp_from: "",
  smtp_to: "",
  holiday_source_url: "https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/{year}.json",
  holiday_last_sync: "",
};

let dbInstance: Database | null = null;

export function createDatabase(dbPath: string): Database {
  if (dbPath !== ":memory:") {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new Database(dbPath, { create: true });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      account_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      email_type TEXT NOT NULL DEFAULT '',
      registered_at TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      notes TEXT NOT NULL DEFAULT '',
      mailbox_mode TEXT NOT NULL DEFAULT 'none',
      mailbox_config TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cycles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      planted_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      cycle_mode TEXT NOT NULL DEFAULT 'monthly_anchor',
      remind_days INTEGER NOT NULL DEFAULT 3,
      cost REAL NOT NULL DEFAULT 0,
      is_sold INTEGER NOT NULL DEFAULT 0,
      sale_price REAL,
      sold_at TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      muted INTEGER NOT NULL DEFAULT 0,
      renewed_from_id INTEGER,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_cycles_expires_at ON cycles(expires_at);
    CREATE INDEX IF NOT EXISTS idx_cycles_planted_at ON cycles(planted_at);
    CREATE INDEX IF NOT EXISTS idx_cycles_sold_at ON cycles(sold_at);
    CREATE INDEX IF NOT EXISTS idx_cycles_status ON cycles(status);

    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL DEFAULT '#10b981',
      is_system INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cycle_tags (
      cycle_id INTEGER NOT NULL,
      tag_id INTEGER NOT NULL,
      PRIMARY KEY (cycle_id, tag_id),
      FOREIGN KEY (cycle_id) REFERENCES cycles(id) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS planting_plans (
      plan_month TEXT PRIMARY KEY,
      target_count INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS planting_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_month TEXT NOT NULL,
      slot_date TEXT NOT NULL UNIQUE,
      planned_count INTEGER NOT NULL DEFAULT 0,
      is_manual INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_planting_slots_month ON planting_slots(plan_month);

    CREATE TABLE IF NOT EXISTS holidays (
      date TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      is_off_day INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notification_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel TEXT NOT NULL,
      trigger_date TEXT NOT NULL,
      cycle_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS quick_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS account_mailboxes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      email_type TEXT NOT NULL DEFAULT '',
      mailbox_mode TEXT NOT NULL DEFAULT 'none',
      mailbox_config TEXT NOT NULL DEFAULT '{}',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_account_mailboxes_account_id ON account_mailboxes(account_id);
  `);

  // Migrate legacy single-email accounts into account_mailboxes if not yet migrated
  db.exec(`
    INSERT INTO account_mailboxes (account_id, label, email, email_type, mailbox_mode, mailbox_config, sort_order)
    SELECT a.id, '母号', a.email, a.email_type, a.mailbox_mode, a.mailbox_config, 0
    FROM accounts a
    WHERE (a.email != '' OR a.mailbox_mode != 'none')
      AND NOT EXISTS (SELECT 1 FROM account_mailboxes m WHERE m.account_id = a.id);
  `);

  seedInitialData(db);
  return db;
}

function seedInitialData(db: Database) {
  // Preset tag: 自用
  db.prepare(
    `INSERT OR IGNORE INTO tags (name, color, is_system) VALUES ('自用', '#3b82f6', 1)`
  ).run();

  // Seed default settings
  const insertSetting = db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`
  );
  for (const [key, val] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(key, JSON.stringify(val));
  }

  // Seed bundled holidays if empty
  const holidayCount = (
    db.prepare(`SELECT COUNT(*) as c FROM holidays`).get() as { c: number }
  ).c;
  if (holidayCount === 0) {
    const insertHoliday = db.prepare(
      `INSERT OR IGNORE INTO holidays (date, name, is_off_day) VALUES (?, ?, ?)`
    );
    const tx = db.transaction((items: HolidayEntry[]) => {
      for (const h of items) {
        insertHoliday.run(h.date, h.name, h.isOffDay ? 1 : 0);
      }
    });
    tx(BUNDLED_CN_HOLIDAYS);
  }

  // Seed single admin account from env if no user exists
  const userCount = (
    db.prepare(`SELECT COUNT(*) as c FROM users`).get() as { c: number }
  ).c;
  if (userCount === 0) {
    const username = process.env.ADMIN_USERNAME || "admin";
    const password = process.env.ADMIN_PASSWORD || "admin123456";
    const hash = Bun.password.hashSync(password, {
      algorithm: "bcrypt",
      cost: 10,
    });
    db.prepare(`INSERT INTO users (username, password_hash) VALUES (?, ?)`).run(
      username,
      hash
    );
  }
}

export function getDb(): Database {
  if (!dbInstance) {
    const dbPath = process.env.DB_PATH || "./data/veggie-manager.db";
    dbInstance = createDatabase(dbPath);
  }
  return dbInstance;
}

export function getSettings(db: Database): AppSettings {
  const rows = db.prepare(`SELECT key, value FROM settings`).all() as {
    key: string;
    value: string;
  }[];
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    try {
      merged[row.key] = JSON.parse(row.value);
    } catch {
      merged[row.key] = row.value;
    }
  }
  return merged as unknown as AppSettings;
}

export function updateSettings(
  db: Database,
  patch: Partial<AppSettings>
): AppSettings {
  const stmt = db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  );
  const tx = db.transaction((entries: [string, unknown][]) => {
    for (const [k, v] of entries) {
      if (k in DEFAULT_SETTINGS && v !== undefined) {
        stmt.run(k, JSON.stringify(v));
      }
    }
  });
  tx(Object.entries(patch));
  return getSettings(db);
}

export function getHolidayMap(db: Database): Map<string, HolidayEntry> {
  const rows = db
    .prepare(`SELECT date, name, is_off_day FROM holidays`)
    .all() as { date: string; name: string; is_off_day: number }[];
  const map = new Map<string, HolidayEntry>();
  for (const r of rows) {
    map.set(r.date, {
      date: r.date,
      name: r.name,
      isOffDay: r.is_off_day === 1,
    });
  }
  return map;
}

export function generateNextAccountCode(db: Database): string {
  const rows = db.prepare(`SELECT code FROM accounts`).all() as {
    code: string;
  }[];
  let maxNum = 0;
  for (const r of rows) {
    const match = /^#(\d+)$/.exec(r.code.trim());
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  const next = maxNum + 1;
  return `#${String(next).padStart(3, "0")}`;
}

export function normalizeAccountCode(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("#")) return trimmed;
  if (/^\d+$/.test(trimmed)) return `#${trimmed.padStart(3, "0")}`;
  return `#${trimmed}`;
}
