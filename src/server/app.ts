import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { serveStatic } from "hono/bun";
import type { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import {
  addDaysToDateStr,
  calculateExpiresAt,
  daysInMonth,
  diffDays,
  evaluatePlantingDate,
  formatNowInTimezone,
  generatePlanSlotsForRange,
  getActiveExpiryCountsByDate,
  getPlantedCountsByDate,
  normalizeDateTimeMinute,
  pad2,
  syncHolidaysOnline,
} from "./calendar";
import {
  generateNextAccountCode,
  getHolidayMap,
  getSettings,
  normalizeAccountCode,
  updateSettings,
} from "./db";
import { getDashboardFinance, getFullAnalytics } from "./analytics";
import {
  dispatchDailyReminders,
  sendSmtpNotification,
  sendTelegramNotification,
  sendWebhookNotification,
} from "./notifications";
import { fetchAccountMessages, parseMailboxCredentialLine } from "./mail";
import type { Account, AccountMailbox, Cycle, CycleMode, MailboxMode, PlanClearScope, PlanRangeType, QuickLink, Tag } from "./types";

const SESSION_COOKIE = "vm_session";
const SESSION_DAYS = 30;

function attachTagsToCycles(db: Database, cycles: Cycle[], today: string): Cycle[] {
  if (cycles.length === 0) return [];
  const ids = cycles.map((c) => c.id);
  const placeholders = ids.map(() => "?").join(",");
  const tagRows = db
    .prepare(
      `SELECT ct.cycle_id, t.id, t.name, t.color, t.is_system, t.created_at
       FROM cycle_tags ct
       JOIN tags t ON t.id = ct.tag_id
       WHERE ct.cycle_id IN (${placeholders})`
    )
    .all(...ids) as (Tag & { cycle_id: number })[];

  const map = new Map<number, Tag[]>();
  for (const row of tagRows) {
    const list = map.get(row.cycle_id) || [];
    list.push({
      id: row.id,
      name: row.name,
      color: row.color,
      is_system: row.is_system,
      created_at: row.created_at,
    });
    map.set(row.cycle_id, list);
  }

  const accountIds = Array.from(new Set(cycles.map((c) => c.account_id)));
  const mbMap = new Map<number, AccountMailbox[]>();
  if (accountIds.length > 0) {
    const accPlaceholders = accountIds.map(() => "?").join(",");
    const mbRows = db
      .prepare(
        `SELECT * FROM account_mailboxes
         WHERE account_id IN (${accPlaceholders})
         ORDER BY sort_order ASC, id ASC`
      )
      .all(...accountIds) as AccountMailbox[];
    for (const mb of mbRows) {
      const list = mbMap.get(mb.account_id!) || [];
      list.push(mb);
      mbMap.set(mb.account_id!, list);
    }
  }

  return cycles.map((c) => ({
    ...c,
    tags: map.get(c.id) || [],
    account_mailboxes: mbMap.get(c.account_id) || [],
    days_left: diffDays(today, c.expires_at.slice(0, 10)),
  }));
}

function syncCycleTags(db: Database, cycleId: number, tagIds?: number[]) {
  if (!Array.isArray(tagIds)) return;
  db.prepare(`DELETE FROM cycle_tags WHERE cycle_id = ?`).run(cycleId);
  const insert = db.prepare(
    `INSERT OR IGNORE INTO cycle_tags (cycle_id, tag_id) VALUES (?, ?)`
  );
  for (const tid of tagIds) {
    if (Number.isInteger(tid) && tid > 0) {
      insert.run(cycleId, tid);
    }
  }
}

function attachMailboxesToAccounts(db: Database, accounts: Account[]): Account[] {
  if (accounts.length === 0) return [];
  const ids = accounts.map((a) => a.id);
  const placeholders = ids.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT * FROM account_mailboxes
       WHERE account_id IN (${placeholders})
       ORDER BY sort_order ASC, id ASC`
    )
    .all(...ids) as AccountMailbox[];

  const map = new Map<number, AccountMailbox[]>();
  for (const r of rows) {
    const list = map.get(r.account_id!) || [];
    list.push(r);
    map.set(r.account_id!, list);
  }
  return accounts.map((a) => ({
    ...a,
    mailboxes: map.get(a.id) || [],
  }));
}

function syncAccountMailboxes(
  db: Database,
  accountId: number,
  mailboxes: Partial<AccountMailbox>[]
) {
  const cleaned = mailboxes
    .map((m, idx) => ({
      label: (m.label || "").trim(),
      email: (m.email || "").trim(),
      email_type: (m.email_type || "").trim(),
      mailbox_mode: (m.mailbox_mode || "none") as MailboxMode,
      mailbox_config:
        typeof m.mailbox_config === "string"
          ? m.mailbox_config
          : JSON.stringify(m.mailbox_config || {}),
      sort_order: Number.isFinite(Number(m.sort_order)) ? Number(m.sort_order) : idx,
    }))
    .filter((m) => m.email || m.mailbox_mode !== "none" || m.label);

  const tx = db.transaction(() => {
    db.prepare(`DELETE FROM account_mailboxes WHERE account_id = ?`).run(accountId);
    const ins = db.prepare(
      `INSERT INTO account_mailboxes (account_id, label, email, email_type, mailbox_mode, mailbox_config, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const m of cleaned) {
      ins.run(
        accountId,
        m.label,
        m.email,
        m.email_type,
        m.mailbox_mode,
        m.mailbox_config,
        m.sort_order
      );
    }
    const primary = cleaned[0];
    db.prepare(
      `UPDATE accounts
       SET email = ?, email_type = ?, mailbox_mode = ?, mailbox_config = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      primary?.email || "",
      primary?.email_type || "",
      primary?.mailbox_mode || "none",
      primary?.mailbox_config || "{}",
      accountId
    );
  });
  tx();
}


function normalizeQuickLinkUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeLinkTags(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of input) {
    const cleaned = String(item || "").trim();
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }
  return result;
}

function parseQuickLinkRow(row: {
  id: number;
  title: string;
  url: string;
  tags: string;
  notes: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}): QuickLink {
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(row.tags || "[]");
    if (Array.isArray(parsed)) {
      tags = parsed.map((t) => String(t).trim()).filter(Boolean);
    }
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    tags,
    notes: row.notes || "",
    sort_order: row.sort_order || 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function createApp(db: Database): Hono {
  const app = new Hono();

  // Healthcheck
  app.get("/api/health", (c) => c.json({ ok: true }));

  // Auth routes
  app.get("/api/auth/me", (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (!token) return c.json({ authenticated: false }, 401);
    const row = db
      .prepare(
        `SELECT u.id, u.username, s.expires_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = ?`
      )
      .get(token) as { id: number; username: string; expires_at: string } | null;

    if (!row || new Date(row.expires_at).getTime() < Date.now()) {
      if (row) db.prepare(`DELETE FROM sessions WHERE token = ?`).run(token);
      return c.json({ authenticated: false }, 401);
    }
    return c.json({ authenticated: true, user: { id: row.id, username: row.username } });
  });

  app.post("/api/auth/login", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      username?: string;
      password?: string;
    };
    const username = (body.username || "").trim();
    const password = body.password || "";
    if (!username || !password) {
      return c.json({ error: "请输入用户名和密码" }, 400);
    }
    const user = db
      .prepare(`SELECT id, username, password_hash FROM users WHERE username = ?`)
      .get(username) as {
      id: number;
      username: string;
      password_hash: string;
    } | null;

    if (!user || !Bun.password.verifySync(password, user.password_hash)) {
      return c.json({ error: "用户名或密码错误" }, 401);
    }

    const token = crypto.randomUUID() + "-" + crypto.randomUUID();
    const expiresAt = new Date(
      Date.now() + SESSION_DAYS * 86400 * 1000
    ).toISOString();
    db.prepare(
      `INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)`
    ).run(token, user.id, expiresAt);

    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "Lax",
      secure: process.env.COOKIE_SECURE === "true",
      path: "/",
      maxAge: SESSION_DAYS * 86400,
    });

    return c.json({ ok: true, user: { id: user.id, username: user.username } });
  });

  app.post("/api/auth/logout", (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) {
      db.prepare(`DELETE FROM sessions WHERE token = ?`).run(token);
    }
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.json({ ok: true });
  });

  // Protect all remaining /api/* routes
  app.use("/api/*", async (c, next) => {
    const path = c.req.path;
    if (
      path === "/api/health" ||
      path === "/api/auth/login" ||
      path === "/api/auth/logout" ||
      path === "/api/auth/me"
    ) {
      return next();
    }
    const token = getCookie(c, SESSION_COOKIE);
    if (!token) return c.json({ error: "未登录" }, 401);
    const session = db
      .prepare(
        `SELECT user_id, expires_at FROM sessions WHERE token = ?`
      )
      .get(token) as { user_id: number; expires_at: string } | null;
    if (!session || new Date(session.expires_at).getTime() < Date.now()) {
      return c.json({ error: "登录已过期" }, 401);
    }
    return next();
  });

  app.post("/api/auth/change-password", async (c) => {
    const token = getCookie(c, SESSION_COOKIE)!;
    const session = db
      .prepare(`SELECT user_id FROM sessions WHERE token = ?`)
      .get(token) as { user_id: number };
    const body = (await c.req.json().catch(() => ({}))) as {
      current_password?: string;
      new_password?: string;
    };
    if (!body.current_password || !body.new_password || body.new_password.length < 6) {
      return c.json({ error: "新密码至少需要 6 位" }, 400);
    }
    const user = db
      .prepare(`SELECT id, password_hash FROM users WHERE id = ?`)
      .get(session.user_id) as { id: number; password_hash: string };
    if (!Bun.password.verifySync(body.current_password, user.password_hash)) {
      return c.json({ error: "当前密码不正确" }, 400);
    }
    const newHash = Bun.password.hashSync(body.new_password, {
      algorithm: "bcrypt",
      cost: 10,
    });
    db.prepare(
      `UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(newHash, user.id);
    return c.json({ ok: true });
  });

  // Dashboard summary
  app.get("/api/dashboard", (c) => {
    const settings = getSettings(db);
    const now = formatNowInTimezone(settings.timezone);
    const holidays = getHolidayMap(db);
    const expiryCounts = getActiveExpiryCountsByDate(db);
    const excludeSelfUse = c.req.query("exclude_self_use") === "true";

    const todayAdvice = evaluatePlantingDate(
      now.date,
      settings.default_cycle_mode,
      holidays,
      expiryCounts,
      settings
    );

    const activeCycles = db
      .prepare(
        `SELECT c.*, a.account_name, a.code as account_code, a.email as account_email
         FROM cycles c
         JOIN accounts a ON a.id = c.account_id
         WHERE c.status = 'active'
         ORDER BY c.expires_at ASC`
      )
      .all() as Cycle[];

    const enriched = attachTagsToCycles(db, activeCycles, now.date);
    const maturingSoon = enriched.filter((item) => {
      const threshold = Math.max(item.remind_days || settings.remind_days, 7);
      return (item.days_left ?? 999) <= threshold;
    });

    const finance = getDashboardFinance(db, excludeSelfUse);
    const totalAccounts = (
      db.prepare(`SELECT COUNT(*) as c FROM accounts WHERE status = 'active'`).get() as {
        c: number;
      }
    ).c;

    // Current month planting plan progress
    const currentMonth = now.date.slice(0, 7);
    const planRow = db
      .prepare(`SELECT target_count FROM planting_plans WHERE plan_month = ?`)
      .get(currentMonth) as { target_count: number } | null;
    const plantedThisMonth = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM cycles
           WHERE substr(planted_at, 1, 7) = ? AND status != 'cancelled'`
        )
        .get(currentMonth) as { c: number }
    ).c;

    return c.json({
      now,
      today_advice: todayAdvice,
      maturing_soon: maturingSoon,
      stats: {
        active_cycles: enriched.length,
        expiring_within_remind: enriched.filter(
          (i) => (i.days_left ?? 999) <= (i.remind_days || settings.remind_days)
        ).length,
        total_accounts: totalAccounts,
        month_plan_target: planRow?.target_count || 0,
        month_planted_count: plantedThisMonth,
      },
      finance,
    });
  });

  // Calendar evaluation & dual-month data
  app.get("/api/calendar/month", (c) => {
    const settings = getSettings(db);
    const now = formatNowInTimezone(settings.timezone);
    const monthParam = c.req.query("month") || now.date.slice(0, 7);
    const mode = (c.req.query("mode") as CycleMode) || settings.default_cycle_mode;

    const match = /^(\d{4})-(\d{2})$/.exec(monthParam);
    if (!match) return c.json({ error: "month 参数格式应为 YYYY-MM" }, 400);
    const y = Number(match[1]);
    const m = Number(match[2]);

    const holidays = getHolidayMap(db);
    const expiryCounts = getActiveExpiryCountsByDate(db);

    const buildMonth = (year: number, month: number) => {
      const ym = `${year}-${pad2(month)}`;
      const total = daysInMonth(year, month);
      const plantedMap = getPlantedCountsByDate(db, ym);
      const slotRows = db
        .prepare(
          `SELECT slot_date, planned_count, is_manual FROM planting_slots WHERE plan_month = ?`
        )
        .all(ym) as { slot_date: string; planned_count: number; is_manual: number }[];
      const slotMap = new Map(slotRows.map((s) => [s.slot_date, s]));

      const days = [];
      for (let d = 1; d <= total; d++) {
        const dateStr = `${year}-${pad2(month)}-${pad2(d)}`;
        const evalResult = evaluatePlantingDate(
          dateStr,
          mode,
          holidays,
          expiryCounts,
          settings
        );
        const h = holidays.get(dateStr);
        const slot = slotMap.get(dateStr);
        days.push({
          date: dateStr,
          day: d,
          holiday: h || null,
          expiry_count: expiryCounts.get(dateStr) || 0,
          planted_count: plantedMap.get(dateStr) || 0,
          planned_count: slot?.planned_count || 0,
          evaluation: evalResult,
        });
      }
      return { month: ym, year, month_num: month, days };
    };

    const nextY = m === 12 ? y + 1 : y;
    const nextM = m === 12 ? 1 : m + 1;

    const plan = db
      .prepare(`SELECT * FROM planting_plans WHERE plan_month = ?`)
      .get(monthParam) as {
      plan_month: string;
      target_count: number;
      notes: string;
    } | null;

    return c.json({
      now,
      mode,
      current_month: buildMonth(y, m),
      next_month: buildMonth(nextY, nextM),
      plan: plan || { plan_month: monthParam, target_count: 0, notes: "" },
    });
  });

  app.get("/api/calendar/evaluate", (c) => {
    const settings = getSettings(db);
    const dateParam =
      c.req.query("date") || formatNowInTimezone(settings.timezone).date;
    const mode = (c.req.query("mode") as CycleMode) || settings.default_cycle_mode;
    const holidays = getHolidayMap(db);
    const expiryCounts = getActiveExpiryCountsByDate(db);
    return c.json(
      evaluatePlantingDate(dateParam, mode, holidays, expiryCounts, settings)
    );
  });

  // Planting plan & suggested slots (current_month | next_30d | next_month)
  app.post("/api/plans/generate", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      range_type?: PlanRangeType;
      plan_month?: string;
      target_count?: number;
      from_today_only?: boolean;
      notes?: string;
    };
    const settings = getSettings(db);
    const rangeType: PlanRangeType =
      body.range_type === "next_30d" || body.range_type === "next_month"
        ? body.range_type
        : "current_month";
    const baseMonth =
      body.plan_month || formatNowInTimezone(settings.timezone).date.slice(0, 7);
    const targetCount = Math.max(0, Number(body.target_count) || 0);

    const generated = generatePlanSlotsForRange(db, {
      rangeType,
      baseMonth,
      targetCount,
      fromTodayOnly: Boolean(body.from_today_only),
    });

    const tx = db.transaction(() => {
      db.prepare(
        `DELETE FROM planting_slots WHERE slot_date >= ? AND slot_date <= ?`
      ).run(generated.start_date, generated.end_date);

      const insertSlot = db.prepare(
        `INSERT INTO planting_slots (plan_month, slot_date, planned_count, is_manual)
         VALUES (?, ?, ?, 0)
         ON CONFLICT(slot_date) DO UPDATE SET
           plan_month = excluded.plan_month,
           planned_count = excluded.planned_count,
           is_manual = 0,
           updated_at = datetime('now')`
      );
      for (const s of generated.slots) {
        insertSlot.run(s.plan_month, s.slot_date, s.planned_count);
      }

      const sumStmt = db.prepare(
        `SELECT COALESCE(SUM(planned_count), 0) as s FROM planting_slots WHERE plan_month = ?`
      );
      const upsertPlan = db.prepare(
        `INSERT INTO planting_plans (plan_month, target_count, notes, updated_at)
         VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(plan_month) DO UPDATE SET
           target_count = excluded.target_count,
           notes = excluded.notes,
           updated_at = datetime('now')`
      );
      for (const ym of generated.affected_months) {
        const total = (sumStmt.get(ym) as { s: number }).s;
        upsertPlan.run(ym, total, body.notes || "");
      }
    });
    tx();

    return c.json({
      ok: true,
      range_type: generated.range_type,
      start_date: generated.start_date,
      end_date: generated.end_date,
      affected_months: generated.affected_months,
      target_count: targetCount,
      slots: generated.slots,
    });
  });

  app.put("/api/plans/slot", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      slot_date?: string;
      planned_count?: number;
    };
    if (!body.slot_date || !/^\d{4}-\d{2}-\d{2}$/.test(body.slot_date)) {
      return c.json({ error: "slot_date 格式无效" }, 400);
    }
    const planMonth = body.slot_date.slice(0, 7);
    const count = Math.max(0, Math.floor(Number(body.planned_count) || 0));

    if (count === 0) {
      db.prepare(`DELETE FROM planting_slots WHERE slot_date = ?`).run(
        body.slot_date
      );
    } else {
      db.prepare(
        `INSERT INTO planting_slots (plan_month, slot_date, planned_count, is_manual, updated_at)
         VALUES (?, ?, ?, 1, datetime('now'))
         ON CONFLICT(slot_date) DO UPDATE SET
           planned_count = excluded.planned_count,
           is_manual = 1,
           updated_at = datetime('now')`
      ).run(planMonth, body.slot_date, count);
    }

    // Update plan total count to reflect sum of slots
    const total = (
      db
        .prepare(
          `SELECT COALESCE(SUM(planned_count), 0) as s FROM planting_slots WHERE plan_month = ?`
        )
        .get(planMonth) as { s: number }
    ).s;
    db.prepare(
      `INSERT INTO planting_plans (plan_month, target_count, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(plan_month) DO UPDATE SET target_count = excluded.target_count, updated_at = datetime('now')`
    ).run(planMonth, total);

    return c.json({ ok: true, slot_date: body.slot_date, planned_count: count, total });
  });

  app.post("/api/plans/clear", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      scope?: PlanClearScope;
      month?: string;
    };
    const settings = getSettings(db);
    const today = formatNowInTimezone(settings.timezone).date;
    const scope: PlanClearScope =
      body.scope === "month" || body.scope === "all"
        ? body.scope
        : "from_today";

    let deletedCount = 0;
    let detail = "";

    const tx = db.transaction(() => {
      if (scope === "all") {
        const res = db.prepare(`DELETE FROM planting_slots`).run();
        db.prepare(`DELETE FROM planting_plans`).run();
        deletedCount = Number(res.changes);
        detail = "已清理全部历史与未来计划槽位";
      } else if (scope === "month") {
        const targetMonth = body.month || today.slice(0, 7);
        if (!/^\d{4}-\d{2}$/.test(targetMonth)) {
          throw new Error("月份格式无效，应为 YYYY-MM");
        }
        const res = db
          .prepare(`DELETE FROM planting_slots WHERE plan_month = ?`)
          .run(targetMonth);
        db.prepare(`DELETE FROM planting_plans WHERE plan_month = ?`).run(
          targetMonth
        );
        deletedCount = Number(res.changes);
        detail = `已清理 ${targetMonth} 的计划槽位`;
      } else {
        const affected = db
          .prepare(
            `SELECT DISTINCT plan_month FROM planting_slots WHERE slot_date >= ?`
          )
          .all(today) as { plan_month: string }[];
        const res = db
          .prepare(`DELETE FROM planting_slots WHERE slot_date >= ?`)
          .run(today);
        deletedCount = Number(res.changes);

        const sumStmt = db.prepare(
          `SELECT COALESCE(SUM(planned_count), 0) as s FROM planting_slots WHERE plan_month = ?`
        );
        const updatePlan = db.prepare(
          `UPDATE planting_plans SET target_count = ?, updated_at = datetime('now') WHERE plan_month = ?`
        );
        const deletePlan = db.prepare(
          `DELETE FROM planting_plans WHERE plan_month = ?`
        );
        for (const row of affected) {
          const remaining = (sumStmt.get(row.plan_month) as { s: number }).s;
          if (remaining > 0) {
            updatePlan.run(remaining, row.plan_month);
          } else {
            deletePlan.run(row.plan_month);
          }
        }
        detail = `已清理 ${today} 及之后的计划槽位`;
      }
    });

    try {
      tx();
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "清理失败" },
        400
      );
    }

    return c.json({ ok: true, scope, deleted_count: deletedCount, detail });
  });

  // Tags CRUD
  app.get("/api/tags", (c) => {
    const tags = db
      .prepare(`SELECT * FROM tags ORDER BY is_system DESC, id ASC`)
      .all() as Tag[];
    return c.json({ tags });
  });

  app.post("/api/tags", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      name?: string;
      color?: string;
    };
    const name = (body.name || "").trim();
    if (!name) return c.json({ error: "标签名不能为空" }, 400);
    const color = body.color || "#10b981";
    try {
      const info = db
        .prepare(`INSERT INTO tags (name, color, is_system) VALUES (?, ?, 0)`)
        .run(name, color);
      const tag = db
        .prepare(`SELECT * FROM tags WHERE id = ?`)
        .get(info.lastInsertRowid) as Tag;
      return c.json({ tag }, 201);
    } catch {
      return c.json({ error: "标签已存在" }, 409);
    }
  });

  app.delete("/api/tags/:id", (c) => {
    const id = Number(c.req.param("id"));
    const tag = db.prepare(`SELECT * FROM tags WHERE id = ?`).get(id) as Tag | null;
    if (!tag) return c.json({ error: "标签不存在" }, 404);
    if (tag.is_system === 1) {
      return c.json({ error: "预置系统标签不可删除" }, 400);
    }
    db.prepare(`DELETE FROM tags WHERE id = ?`).run(id);
    return c.json({ ok: true });
  });

  // Quick Links CRUD (custom links with custom tags)
  app.get("/api/quick-links", (c) => {
    const rows = db
      .prepare(
        `SELECT * FROM quick_links ORDER BY sort_order ASC, id ASC`
      )
      .all() as {
      id: number;
      title: string;
      url: string;
      tags: string;
      notes: string;
      sort_order: number;
      created_at: string;
      updated_at: string;
    }[];
    const links = rows.map(parseQuickLinkRow);
    const tagSet = new Set<string>();
    for (const l of links) {
      for (const t of l.tags) tagSet.add(t);
    }
    return c.json({ links, all_tags: Array.from(tagSet) });
  });

  app.post("/api/quick-links", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      url?: string;
      tags?: string[];
      notes?: string;
      sort_order?: number;
    };
    const title = (body.title || "").trim();
    if (!title) return c.json({ error: "链接名称不能为空" }, 400);
    const normalizedUrl = normalizeQuickLinkUrl(body.url || "");
    if (!normalizedUrl) {
      return c.json({ error: "请输入有效的 http/https 链接地址" }, 400);
    }
    const tags = normalizeLinkTags(body.tags);
    const notes = (body.notes || "").trim();
    const sortOrder = Number.isFinite(Number(body.sort_order))
      ? Number(body.sort_order)
      : 0;

    const info = db
      .prepare(
        `INSERT INTO quick_links (title, url, tags, notes, sort_order)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(title, normalizedUrl, JSON.stringify(tags), notes, sortOrder);

    const row = db
      .prepare(`SELECT * FROM quick_links WHERE id = ?`)
      .get(info.lastInsertRowid) as {
      id: number;
      title: string;
      url: string;
      tags: string;
      notes: string;
      sort_order: number;
      created_at: string;
      updated_at: string;
    };

    return c.json({ link: parseQuickLinkRow(row) }, 201);
  });

  app.put("/api/quick-links/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const existing = db
      .prepare(`SELECT * FROM quick_links WHERE id = ?`)
      .get(id) as {
      id: number;
      title: string;
      url: string;
      tags: string;
      notes: string;
      sort_order: number;
      created_at: string;
      updated_at: string;
    } | null;
    if (!existing) return c.json({ error: "链接不存在" }, 404);

    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      url?: string;
      tags?: string[];
      notes?: string;
      sort_order?: number;
    };
    const title =
      body.title !== undefined ? body.title.trim() : existing.title;
    if (!title) return c.json({ error: "链接名称不能为空" }, 400);

    const normalizedUrl =
      body.url !== undefined
        ? normalizeQuickLinkUrl(body.url)
        : existing.url;
    if (!normalizedUrl) {
      return c.json({ error: "请输入有效的 http/https 链接地址" }, 400);
    }

    const tags =
      body.tags !== undefined
        ? JSON.stringify(normalizeLinkTags(body.tags))
        : existing.tags;
    const notes =
      body.notes !== undefined ? body.notes.trim() : existing.notes;
    const sortOrder =
      body.sort_order !== undefined && Number.isFinite(Number(body.sort_order))
        ? Number(body.sort_order)
        : existing.sort_order;

    db.prepare(
      `UPDATE quick_links
       SET title = ?, url = ?, tags = ?, notes = ?, sort_order = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(title, normalizedUrl, tags, notes, sortOrder, id);

    const updated = db
      .prepare(`SELECT * FROM quick_links WHERE id = ?`)
      .get(id) as {
      id: number;
      title: string;
      url: string;
      tags: string;
      notes: string;
      sort_order: number;
      created_at: string;
      updated_at: string;
    };
    return c.json({ link: parseQuickLinkRow(updated) });
  });

  app.delete("/api/quick-links/:id", (c) => {
    const id = Number(c.req.param("id"));
    db.prepare(`DELETE FROM quick_links WHERE id = ?`).run(id);
    return c.json({ ok: true });
  });

  // Accounts CRUD + Batch Import + Read-Only Mailbox
  app.get("/api/accounts", (c) => {
    const q = (c.req.query("q") || "").trim().toLowerCase();
    const rows = db
      .prepare(
        `SELECT a.*,
                (SELECT COUNT(*) FROM cycles c WHERE c.account_id = a.id AND c.status = 'active') as active_cycle_count,
                (SELECT MAX(c.expires_at) FROM cycles c WHERE c.account_id = a.id AND c.status = 'active') as latest_expires_at
         FROM accounts a
         ORDER BY a.id DESC`
      )
      .all() as Account[];

    const withMailboxes = attachMailboxesToAccounts(db, rows);

    const filtered = q
      ? withMailboxes.filter(
          (r) =>
            r.account_name.toLowerCase().includes(q) ||
            r.code.toLowerCase().includes(q) ||
            r.email.toLowerCase().includes(q) ||
            r.notes.toLowerCase().includes(q) ||
            (r.mailboxes || []).some(
              (m) =>
                m.email.toLowerCase().includes(q) ||
                m.label.toLowerCase().includes(q)
            )
        )
      : withMailboxes;

    return c.json({
      accounts: filtered,
      next_code: generateNextAccountCode(db),
    });
  });

  app.post("/api/accounts", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Partial<Account> & {
      mailboxes?: Partial<AccountMailbox>[];
    };
    const accountName = (body.account_name || "").trim();
    const code = body.code
      ? normalizeAccountCode(body.code)
      : generateNextAccountCode(db);
    const registeredAt = body.registered_at
      ? normalizeDateTimeMinute(body.registered_at)
      : null;

    try {
      const info = db
        .prepare(
          `INSERT INTO accounts (code, account_name, email, email_type, registered_at, status, notes, mailbox_mode, mailbox_config)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          code,
          accountName,
          (body.email || "").trim(),
          (body.email_type || "").trim(),
          registeredAt,
          body.status || "active",
          body.notes || "",
          body.mailbox_mode || "none",
          typeof body.mailbox_config === "string"
            ? body.mailbox_config
            : JSON.stringify(body.mailbox_config || {})
        );
      const accountId = Number(info.lastInsertRowid);
      if (Array.isArray(body.mailboxes)) {
        syncAccountMailboxes(db, accountId, body.mailboxes);
      } else if ((body.email || "").trim() || (body.mailbox_mode && body.mailbox_mode !== "none")) {
        syncAccountMailboxes(db, accountId, [
          {
            label: "母号",
            email: (body.email || "").trim(),
            email_type: (body.email_type || "").trim(),
            mailbox_mode: (body.mailbox_mode || "none") as MailboxMode,
            mailbox_config:
              typeof body.mailbox_config === "string"
                ? body.mailbox_config
                : JSON.stringify(body.mailbox_config || {}),
          },
        ]);
      }
      const account = db
        .prepare(`SELECT * FROM accounts WHERE id = ?`)
        .get(accountId) as Account;
      return c.json(
        { account: attachMailboxesToAccounts(db, [account])[0] },
        201
      );
    } catch (err) {
      return c.json(
        {
          error:
            err instanceof Error && err.message.includes("UNIQUE")
              ? `编号 ${code} 已存在`
              : "创建账号失败",
        },
        409
      );
    }
  });

  app.put("/api/accounts/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const existing = db
      .prepare(`SELECT * FROM accounts WHERE id = ?`)
      .get(id) as Account | null;
    if (!existing) return c.json({ error: "账号不存在" }, 404);

    const body = (await c.req.json().catch(() => ({}))) as Partial<Account> & {
      mailboxes?: Partial<AccountMailbox>[];
    };
    const code = body.code ? normalizeAccountCode(body.code) : existing.code;
    const accountName =
      body.account_name !== undefined
        ? body.account_name.trim()
        : existing.account_name;

    const registeredAt =
      body.registered_at !== undefined
        ? body.registered_at
          ? normalizeDateTimeMinute(body.registered_at)
          : null
        : existing.registered_at;

    try {
      db.prepare(
        `UPDATE accounts
         SET code = ?, account_name = ?, email = ?, email_type = ?, registered_at = ?,
             status = ?, notes = ?, mailbox_mode = ?, mailbox_config = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        code,
        accountName,
        body.email !== undefined ? body.email.trim() : existing.email,
        body.email_type !== undefined
          ? body.email_type.trim()
          : existing.email_type,
        registeredAt,
        body.status || existing.status,
        body.notes !== undefined ? body.notes : existing.notes,
        body.mailbox_mode || existing.mailbox_mode,
        body.mailbox_config !== undefined
          ? typeof body.mailbox_config === "string"
            ? body.mailbox_config
            : JSON.stringify(body.mailbox_config)
          : existing.mailbox_config,
        id
      );
      if (Array.isArray(body.mailboxes)) {
        syncAccountMailboxes(db, id, body.mailboxes);
      }
      const updated = db
        .prepare(`SELECT * FROM accounts WHERE id = ?`)
        .get(id) as Account;
      return c.json({ account: attachMailboxesToAccounts(db, [updated])[0] });
    } catch {
      return c.json({ error: `编号 ${code} 冲突或更新失败` }, 409);
    }
  });

  app.delete("/api/accounts/:id", (c) => {
    const id = Number(c.req.param("id"));
    db.prepare(`DELETE FROM accounts WHERE id = ?`).run(id);
    return c.json({ ok: true });
  });

  // Batch import accounts from `----` delimited lines
  app.post("/api/accounts/import", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      text?: string;
      delimiter?: string;
      columns?: string[]; // e.g. ["account_name", "email", "email_type", "notes"]
      dry_run?: boolean;
    };
    const delimiter = body.delimiter || "----";
    const columns =
      Array.isArray(body.columns) && body.columns.length > 0
        ? body.columns
        : ["account_name", "email", "email_type", "notes"];
    const lines = (body.text || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsed = lines.map((line, idx) => {
      const parts = line.split(delimiter).map((p) => p.trim());
      const record: Record<string, string> = {};
      columns.forEach((col, i) => {
        if (parts[i] !== undefined) record[col] = parts[i];
      });
      if (!record.account_name && record.email) {
        record.account_name = record.email.split("@")[0] || record.email;
      }
      return {
        line: idx + 1,
        account_name: record.account_name || `账号-${idx + 1}`,
        email: record.email || "",
        email_type: record.email_type || "",
        code: record.code ? normalizeAccountCode(record.code) : "",
        notes: record.notes || "",
      };
    });

    if (body.dry_run) {
      return c.json({ preview: parsed, count: parsed.length });
    }

    const created: Account[] = [];
    const errors: { line: number; error: string }[] = [];
    const insert = db.prepare(
      `INSERT INTO accounts (code, account_name, email, email_type, notes)
       VALUES (?, ?, ?, ?, ?)`
    );

    for (const item of parsed) {
      const code = item.code || generateNextAccountCode(db);
      try {
        const info = insert.run(
          code,
          item.account_name,
          item.email,
          item.email_type,
          item.notes
        );
        const accId = Number(info.lastInsertRowid);
        if (item.email) {
          syncAccountMailboxes(db, accId, [
            {
              label: "母号",
              email: item.email,
              email_type: item.email_type,
              mailbox_mode: "none",
              mailbox_config: "{}",
            },
          ]);
        }
        const acc = db
          .prepare(`SELECT * FROM accounts WHERE id = ?`)
          .get(accId) as Account;
        created.push(acc);
      } catch (err) {
        errors.push({
          line: item.line,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return c.json({ ok: true, created_count: created.length, created, errors });
  });

  // Parse one-line mailbox credential into structured read-only config
  app.post("/api/accounts/parse-mailbox-line", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { line?: string };
    const parsed = parseMailboxCredentialLine(body.line || "");
    if (!parsed) {
      return c.json(
        { error: "未识别为支持的邮箱凭据格式（支持 Outlook OAuth 3/4段或 iCloud 转发链接）" },
        400
      );
    }
    return c.json({ parsed });
  });

  // Read-only mailbox viewer for an account (supports per-email ?mailbox_id=)
  app.get("/api/accounts/:id/messages", async (c) => {
    const id = Number(c.req.param("id"));
    const account = db
      .prepare(`SELECT * FROM accounts WHERE id = ?`)
      .get(id) as Account | null;
    if (!account) return c.json({ error: "账号不存在" }, 404);

    const mailboxIdParam = c.req.query("mailbox_id")
      ? Number(c.req.query("mailbox_id"))
      : null;
    let targetMailbox: AccountMailbox | null = null;
    if (mailboxIdParam) {
      targetMailbox = db
        .prepare(
          `SELECT * FROM account_mailboxes WHERE id = ? AND account_id = ?`
        )
        .get(mailboxIdParam, id) as AccountMailbox | null;
      if (!targetMailbox) {
        return c.json({ error: "指定邮箱不存在" }, 404);
      }
    } else {
      targetMailbox = db
        .prepare(
          `SELECT * FROM account_mailboxes
           WHERE account_id = ? AND mailbox_mode != 'none'
           ORDER BY sort_order ASC, id ASC LIMIT 1`
        )
        .get(id) as AccountMailbox | null;
    }

    const effectiveAccount: Account = targetMailbox
      ? {
          ...account,
          email: targetMailbox.email || account.email,
          mailbox_mode: targetMailbox.mailbox_mode,
          mailbox_config: targetMailbox.mailbox_config,
        }
      : account;

    if (effectiveAccount.mailbox_mode === "none") {
      return c.json({
        configured: false,
        messages: [],
        message: "该邮箱尚未配置只读收件箱",
      });
    }
    try {
      const limit = Math.min(50, Math.max(1, Number(c.req.query("limit")) || 20));
      const messages = await fetchAccountMessages(effectiveAccount, {
        limit,
        onConfigUpdate: (updatedCfg) => {
          const serialized = JSON.stringify(updatedCfg);
          if (targetMailbox?.id) {
            db.prepare(
              `UPDATE account_mailboxes SET mailbox_config = ?, updated_at = datetime('now') WHERE id = ?`
            ).run(serialized, targetMailbox.id);
          }
          if (!targetMailbox || targetMailbox.sort_order === 0) {
            db.prepare(
              `UPDATE accounts SET mailbox_config = ?, updated_at = datetime('now') WHERE id = ?`
            ).run(serialized, id);
          }
        },
      });
      return c.json({ configured: true, messages });
    } catch (err) {
      return c.json(
        {
          configured: true,
          error: err instanceof Error ? err.message : String(err),
          messages: [],
        },
        502
      );
    }
  });

  // Cycles CRUD + One-Click Renew + Mark Sold
  app.get("/api/cycles", (c) => {
    const settings = getSettings(db);
    const today = formatNowInTimezone(settings.timezone).date;
    const status = c.req.query("status") || "";
    const tagId = c.req.query("tag_id") ? Number(c.req.query("tag_id")) : null;
    const q = (c.req.query("q") || "").trim().toLowerCase();

    const conditions: string[] = [];
    const args: (string | number)[] = [];
    if (status && status !== "all") {
      conditions.push("c.status = ?");
      args.push(status);
    }
    if (tagId) {
      conditions.push(
        "EXISTS (SELECT 1 FROM cycle_tags ct WHERE ct.cycle_id = c.id AND ct.tag_id = ?)"
      );
      args.push(tagId);
    }
    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const rows = db
      .prepare(
        `SELECT c.*, a.account_name, a.code as account_code, a.email as account_email
         FROM cycles c
         JOIN accounts a ON a.id = c.account_id
         ${whereClause}
         ORDER BY
           CASE c.status WHEN 'active' THEN 0 ELSE 1 END,
           c.expires_at ASC`
      )
      .all(...args) as Cycle[];

    let enriched = attachTagsToCycles(db, rows, today);
    if (q) {
      enriched = enriched.filter(
        (r) =>
          (r.account_name || "").toLowerCase().includes(q) ||
          (r.account_code || "").toLowerCase().includes(q) ||
          (r.account_email || "").toLowerCase().includes(q) ||
          (r.account_mailboxes || []).some(
            (m) =>
              (m.email || "").toLowerCase().includes(q) ||
              (m.label || "").toLowerCase().includes(q)
          ) ||
          (r.notes || "").toLowerCase().includes(q)
      );
    }

    return c.json({ cycles: enriched });
  });

  app.post("/api/cycles", async (c) => {
    const settings = getSettings(db);
    const now = formatNowInTimezone(settings.timezone);
    const body = (await c.req.json().catch(() => ({}))) as {
      account_id?: number;
      // Optional inline quick-create account fields
      account_name?: string;
      account_code?: string;
      email?: string;
      email_type?: string;
      mailboxes?: Partial<AccountMailbox>[];
      planted_at?: string;
      expires_at?: string;
      cycle_mode?: CycleMode;
      remind_days?: number;
      cost?: number;
      is_sold?: boolean;
      sale_price?: number | null;
      sold_at?: string | null;
      notes?: string;
      tag_ids?: number[];
    };

    let accountId = body.account_id ? Number(body.account_id) : 0;
    if (!accountId) {
      const accountName = (body.account_name || "").trim();
      const code = body.account_code
        ? normalizeAccountCode(body.account_code)
        : generateNextAccountCode(db);
      try {
        const info = db
          .prepare(
            `INSERT INTO accounts (code, account_name, email, email_type, registered_at)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(
            code,
            accountName,
            (body.email || "").trim(),
            (body.email_type || "").trim(),
            now.dateTime
          );
        accountId = Number(info.lastInsertRowid);
        if (Array.isArray(body.mailboxes) && body.mailboxes.length > 0) {
          syncAccountMailboxes(db, accountId, body.mailboxes);
        } else if ((body.email || "").trim()) {
          syncAccountMailboxes(db, accountId, [
            {
              label: "母号",
              email: (body.email || "").trim(),
              email_type: (body.email_type || "").trim(),
              mailbox_mode: "none",
              mailbox_config: "{}",
            },
          ]);
        }
      } catch {
        return c.json({ error: `编号 ${code} 已存在` }, 409);
      }
    }

    const mode: CycleMode = body.cycle_mode || settings.default_cycle_mode;
    const plantedAt = body.planted_at
      ? normalizeDateTimeMinute(body.planted_at)
      : now.dateTime;
    const expiresAt = body.expires_at
      ? normalizeDateTimeMinute(body.expires_at)
      : calculateExpiresAt(plantedAt, mode);
    const remindDays =
      body.remind_days !== undefined
        ? Number(body.remind_days)
        : settings.remind_days;
    const cost =
      body.cost !== undefined && body.cost !== null
        ? Number(body.cost)
        : settings.default_cost;
    const isSold = body.is_sold ? 1 : 0;
    const salePrice =
      isSold && body.sale_price !== undefined && body.sale_price !== null
        ? Number(body.sale_price)
        : null;
    const soldAt = isSold
      ? body.sold_at
        ? normalizeDateTimeMinute(body.sold_at)
        : now.dateTime
      : null;

    const info = db
      .prepare(
        `INSERT INTO cycles (account_id, planted_at, expires_at, cycle_mode, remind_days, cost, is_sold, sale_price, sold_at, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
      )
      .run(
        accountId,
        plantedAt,
        expiresAt,
        mode,
        remindDays,
        cost,
        isSold,
        salePrice,
        soldAt,
        body.notes || ""
      );

    const cycleId = Number(info.lastInsertRowid);
    syncCycleTags(db, cycleId, body.tag_ids);

    const created = db
      .prepare(
        `SELECT c.*, a.account_name, a.code as account_code, a.email as account_email
         FROM cycles c JOIN accounts a ON a.id = c.account_id
         WHERE c.id = ?`
      )
      .get(cycleId) as Cycle;

    return c.json(
      { cycle: attachTagsToCycles(db, [created], now.date)[0] },
      201
    );
  });

  app.put("/api/cycles/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const existing = db
      .prepare(`SELECT * FROM cycles WHERE id = ?`)
      .get(id) as Cycle | null;
    if (!existing) return c.json({ error: "周期记录不存在" }, 404);

    const settings = getSettings(db);
    const now = formatNowInTimezone(settings.timezone);
    const body = (await c.req.json().catch(() => ({}))) as {
      planted_at?: string;
      expires_at?: string;
      cycle_mode?: CycleMode;
      remind_days?: number;
      cost?: number;
      is_sold?: boolean | number;
      sale_price?: number | null;
      sold_at?: string | null;
      status?: string;
      muted?: boolean | number;
      notes?: string;
      tag_ids?: number[];
      account_code?: string;
      account_name?: string;
      mailboxes?: Partial<AccountMailbox>[];
    };

    const mode = body.cycle_mode || existing.cycle_mode;
    const plantedAt = body.planted_at
      ? normalizeDateTimeMinute(body.planted_at)
      : existing.planted_at;
    const expiresAt = body.expires_at
      ? normalizeDateTimeMinute(body.expires_at)
      : body.planted_at
        ? calculateExpiresAt(plantedAt, mode)
        : existing.expires_at;
    const isSold =
      body.is_sold !== undefined ? (body.is_sold ? 1 : 0) : existing.is_sold;
    const salePrice =
      isSold === 1
        ? body.sale_price !== undefined
          ? body.sale_price === null
            ? null
            : Number(body.sale_price)
          : existing.sale_price
        : null;
    const soldAt =
      isSold === 1
        ? body.sold_at
          ? normalizeDateTimeMinute(body.sold_at)
          : existing.sold_at || now.dateTime
        : null;

    db.prepare(
      `UPDATE cycles
       SET planted_at = ?, expires_at = ?, cycle_mode = ?, remind_days = ?,
           cost = ?, is_sold = ?, sale_price = ?, sold_at = ?,
           status = ?, muted = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      plantedAt,
      expiresAt,
      mode,
      body.remind_days !== undefined
        ? Number(body.remind_days)
        : existing.remind_days,
      body.cost !== undefined ? Number(body.cost) : existing.cost,
      isSold,
      salePrice,
      soldAt,
      body.status || existing.status,
      body.muted !== undefined ? (body.muted ? 1 : 0) : existing.muted,
      body.notes !== undefined ? body.notes : existing.notes,
      id
    );

    if (body.tag_ids !== undefined) {
      syncCycleTags(db, id, body.tag_ids);
    }

    if (
      body.account_code !== undefined ||
      body.account_name !== undefined ||
      Array.isArray(body.mailboxes)
    ) {
      const accRow = db
        .prepare(`SELECT * FROM accounts WHERE id = ?`)
        .get(existing.account_id) as Account | null;
      if (accRow) {
        const nextCode = body.account_code
          ? normalizeAccountCode(body.account_code)
          : accRow.code;
        const nextName =
          body.account_name !== undefined
            ? body.account_name.trim()
            : accRow.account_name;
        try {
          db.prepare(
            `UPDATE accounts SET code = ?, account_name = ?, updated_at = datetime('now') WHERE id = ?`
          ).run(nextCode, nextName, accRow.id);
        } catch {
          return c.json({ error: `编号 ${nextCode} 已存在` }, 409);
        }
        if (Array.isArray(body.mailboxes)) {
          syncAccountMailboxes(db, accRow.id, body.mailboxes);
        }
      }
    }

    const updated = db
      .prepare(
        `SELECT c.*, a.account_name, a.code as account_code, a.email as account_email
         FROM cycles c JOIN accounts a ON a.id = c.account_id
         WHERE c.id = ?`
      )
      .get(id) as Cycle;

    return c.json({ cycle: attachTagsToCycles(db, [updated], now.date)[0] });
  });

  // One-click renew (+1 month, archive old cycle as 'renewed' and create new active cycle)
  app.post("/api/cycles/:id/renew", async (c) => {
    const id = Number(c.req.param("id"));
    const existing = db
      .prepare(`SELECT * FROM cycles WHERE id = ?`)
      .get(id) as Cycle | null;
    if (!existing) return c.json({ error: "周期记录不存在" }, 404);

    const settings = getSettings(db);
    const now = formatNowInTimezone(settings.timezone);
    const body = (await c.req.json().catch(() => ({}))) as {
      cost?: number;
      notes?: string;
    };

    const newPlantedAt = existing.expires_at;
    const newExpiresAt = calculateExpiresAt(newPlantedAt, existing.cycle_mode);
    const newCost =
      body.cost !== undefined ? Number(body.cost) : settings.default_cost;

    const existingTags = db
      .prepare(`SELECT tag_id FROM cycle_tags WHERE cycle_id = ?`)
      .all(id) as { tag_id: number }[];

    let newCycleId = 0;
    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE cycles SET status = 'renewed', muted = 1, updated_at = datetime('now') WHERE id = ?`
      ).run(id);

      const info = db
        .prepare(
          `INSERT INTO cycles (account_id, planted_at, expires_at, cycle_mode, remind_days, cost, is_sold, sale_price, sold_at, status, muted, renewed_from_id, notes)
           VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, 'active', 0, ?, ?)`
        )
        .run(
          existing.account_id,
          newPlantedAt,
          newExpiresAt,
          existing.cycle_mode,
          existing.remind_days,
          newCost,
          id,
          body.notes !== undefined ? body.notes : existing.notes
        );
      newCycleId = Number(info.lastInsertRowid);
      syncCycleTags(
        db,
        newCycleId,
        existingTags.map((t) => t.tag_id)
      );
    });
    tx();

    const created = db
      .prepare(
        `SELECT c.*, a.account_name, a.code as account_code, a.email as account_email
         FROM cycles c JOIN accounts a ON a.id = c.account_id
         WHERE c.id = ?`
      )
      .get(newCycleId) as Cycle;

    return c.json({
      ok: true,
      previous_id: id,
      cycle: attachTagsToCycles(db, [created], now.date)[0],
    });
  });

  // Quick mark sold with price & sold_at
  app.post("/api/cycles/:id/sell", async (c) => {
    const id = Number(c.req.param("id"));
    const existing = db
      .prepare(`SELECT * FROM cycles WHERE id = ?`)
      .get(id) as Cycle | null;
    if (!existing) return c.json({ error: "周期记录不存在" }, 404);

    const settings = getSettings(db);
    const now = formatNowInTimezone(settings.timezone);
    const body = (await c.req.json().catch(() => ({}))) as {
      sale_price?: number;
      sold_at?: string;
    };

    const salePrice = Number(body.sale_price ?? 0);
    const soldAt = body.sold_at
      ? normalizeDateTimeMinute(body.sold_at)
      : now.dateTime;

    db.prepare(
      `UPDATE cycles
       SET is_sold = 1, sale_price = ?, sold_at = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(salePrice, soldAt, id);

    const updated = db
      .prepare(
        `SELECT c.*, a.account_name, a.code as account_code, a.email as account_email
         FROM cycles c JOIN accounts a ON a.id = c.account_id
         WHERE c.id = ?`
      )
      .get(id) as Cycle;

    return c.json({
      ok: true,
      cycle: attachTagsToCycles(db, [updated], now.date)[0],
    });
  });

  app.delete("/api/cycles/:id", (c) => {
    const id = Number(c.req.param("id"));
    db.prepare(`DELETE FROM cycles WHERE id = ?`).run(id);
    return c.json({ ok: true });
  });

  // Finance analytics
  app.get("/api/analytics", (c) => {
    const from = c.req.query("from") || undefined;
    const to = c.req.query("to") || undefined;
    const year = c.req.query("year") ? Number(c.req.query("year")) : undefined;
    const excludeSelfUse = c.req.query("exclude_self_use") === "true";
    return c.json(getFullAnalytics(db, { from, to, year, excludeSelfUse }));
  });

  // Settings & Holiday Sync & Test Notifications
  app.get("/api/settings", (c) => {
    const settings = getSettings(db);
    const holidayCount = (
      db.prepare(`SELECT COUNT(*) as c FROM holidays`).get() as { c: number }
    ).c;
    const logs = db
      .prepare(`SELECT * FROM notification_logs ORDER BY id DESC LIMIT 20`)
      .all();
    return c.json({ settings, holiday_count: holidayCount, notification_logs: logs });
  });

  app.put("/api/settings", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const updated = updateSettings(db, body);
    return c.json({ settings: updated });
  });

  app.post("/api/holidays/sync", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { years?: number[] };
    const currentYear = new Date().getFullYear();
    const years =
      Array.isArray(body.years) && body.years.length > 0
        ? body.years
        : [currentYear, currentYear + 1];
    const result = await syncHolidaysOnline(db, years);
    return c.json(result);
  });

  app.post("/api/notifications/test", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      channel?: "telegram" | "smtp" | "webhook" | "all";
    };
    const settings = getSettings(db);
    const now = formatNowInTimezone(settings.timezone);
    const testText = `🌱 种菜管理器 · 测试通知\n时间: ${now.dateTime}\n如果你看到这条消息，说明通知渠道配置成功！`;

    try {
      if (body.channel === "telegram") {
        await sendTelegramNotification(settings, testText);
      } else if (body.channel === "smtp") {
        await sendSmtpNotification(
          settings,
          `[种菜管理器] 测试通知 (${now.date})`,
          testText
        );
      } else if (body.channel === "webhook") {
        await sendWebhookNotification(settings, {
          event: "test_notification",
          time: now.dateTime,
          text: testText,
        });
      } else {
        const res = await dispatchDailyReminders(db, { force: true });
        return c.json({ ok: true, ...res });
      }
      return c.json({ ok: true, message: "测试通知已发送" });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        400
      );
    }
  });

  // Serve built frontend static assets in production
  if (existsSync("./dist/client")) {
    app.use("/*", serveStatic({ root: "./dist/client" }));
    app.get("*", serveStatic({ path: "./dist/client/index.html" }));
  }

  return app;
}
