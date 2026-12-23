import type { Database } from "bun:sqlite";
import nodemailer from "nodemailer";
import { diffDays, formatNowInTimezone } from "./calendar";
import { getSettings } from "./db";
import type { AppSettings } from "./types";

interface ExpiringItem {
  id: number;
  account_code: string;
  account_name: string;
  account_email: string;
  expires_at: string;
  remind_days: number;
  days_left: number;
  is_sold: number;
  notes: string;
}

export function getExpiringCyclesForReminder(
  db: Database,
  settings: AppSettings
): ExpiringItem[] {
  const today = formatNowInTimezone(settings.timezone).date;
  const rows = db
    .prepare(
      `SELECT c.id, c.expires_at, c.remind_days, c.is_sold, c.notes,
              a.code as account_code, a.account_name, a.email as account_email
       FROM cycles c
       JOIN accounts a ON a.id = c.account_id
       WHERE c.status = 'active' AND c.muted = 0
       ORDER BY c.expires_at ASC`
    )
    .all() as Omit<ExpiringItem, "days_left">[];

  const result: ExpiringItem[] = [];
  for (const r of rows) {
    const expiryDate = r.expires_at.slice(0, 10);
    const daysLeft = diffDays(today, expiryDate);
    const threshold = r.remind_days > 0 ? r.remind_days : settings.remind_days;
    if (daysLeft <= threshold) {
      result.push({ ...r, days_left: daysLeft });
    }
  }
  return result;
}

export function formatReminderText(
  items: ExpiringItem[],
  today: string
): string {
  const lines = [
    `🌱 种菜管理器 · 到期提醒 (${today})`,
    `共 ${items.length} 个订阅即将到期或已过期：`,
    "",
  ];
  for (const item of items) {
    const statusTag =
      item.days_left < 0
        ? `已过期 ${Math.abs(item.days_left)} 天`
        : item.days_left === 0
          ? "今日到期"
          : `剩余 ${item.days_left} 天`;
    const soldTag = item.is_sold ? " [已售]" : "";
    lines.push(
      `• ${item.account_code} ${item.account_name}${soldTag} | 到期: ${item.expires_at} (${statusTag})`
    );
  }
  return lines.join("\n");
}

export async function sendTelegramNotification(
  settings: AppSettings,
  text: string
): Promise<void> {
  if (!settings.telegram_bot_token || !settings.telegram_chat_id) {
    throw new Error("未配置 Telegram Bot Token 或 Chat ID");
  }
  const url = `https://api.telegram.org/bot${settings.telegram_bot_token}/sendMessage`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: settings.telegram_chat_id,
      text,
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Telegram 发送失败 (${res.status}): ${body}`);
  }
}

export async function sendWebhookNotification(
  settings: AppSettings,
  payload: Record<string, unknown>
): Promise<void> {
  if (!settings.webhook_url) {
    throw new Error("未配置 Webhook URL");
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (settings.webhook_secret) {
    headers["X-Webhook-Secret"] = settings.webhook_secret;
  }
  const res = await fetch(settings.webhook_url, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Webhook 发送失败 (${res.status}): ${body}`);
  }
}

export async function sendSmtpNotification(
  settings: AppSettings,
  subject: string,
  text: string
): Promise<void> {
  if (!settings.smtp_host || !settings.smtp_to) {
    throw new Error("未配置 SMTP 主机或收件人地址");
  }
  const transporter = nodemailer.createTransport({
    host: settings.smtp_host,
    port: Number(settings.smtp_port) || 465,
    secure: Boolean(settings.smtp_secure),
    auth:
      settings.smtp_user || settings.smtp_pass
        ? { user: settings.smtp_user, pass: settings.smtp_pass }
        : undefined,
  });

  await transporter.sendMail({
    from: settings.smtp_from || settings.smtp_user,
    to: settings.smtp_to,
    subject,
    text,
  });
}

export async function dispatchDailyReminders(
  db: Database,
  options?: { force?: boolean }
): Promise<{
  triggered: boolean;
  count: number;
  results: { channel: string; status: string; detail: string }[];
}> {
  const settings = getSettings(db);
  const now = formatNowInTimezone(settings.timezone);
  const items = getExpiringCyclesForReminder(db, settings);

  if (items.length === 0) {
    return { triggered: false, count: 0, results: [] };
  }

  const text = formatReminderText(items, now.date);
  const results: { channel: string; status: string; detail: string }[] = [];

  const logStmt = db.prepare(
    `INSERT INTO notification_logs (channel, trigger_date, cycle_count, status, detail)
     VALUES (?, ?, ?, ?, ?)`
  );

  const alreadySent = (channel: string) => {
    if (options?.force) return false;
    const row = db
      .prepare(
        `SELECT id FROM notification_logs
         WHERE channel = ? AND trigger_date = ? AND status = 'ok' LIMIT 1`
      )
      .get(channel, now.date);
    return Boolean(row);
  };

  if (settings.telegram_enabled && !alreadySent("telegram")) {
    try {
      await sendTelegramNotification(settings, text);
      logStmt.run("telegram", now.date, items.length, "ok", "已发送");
      results.push({ channel: "telegram", status: "ok", detail: "已发送" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logStmt.run("telegram", now.date, items.length, "error", msg);
      results.push({ channel: "telegram", status: "error", detail: msg });
    }
  }

  if (settings.smtp_enabled && !alreadySent("smtp")) {
    try {
      await sendSmtpNotification(
        settings,
        `[种菜管理器] ${items.length} 个订阅即将到期 (${now.date})`,
        text
      );
      logStmt.run("smtp", now.date, items.length, "ok", "已发送");
      results.push({ channel: "smtp", status: "ok", detail: "已发送" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logStmt.run("smtp", now.date, items.length, "error", msg);
      results.push({ channel: "smtp", status: "error", detail: msg });
    }
  }

  if (settings.webhook_enabled && !alreadySent("webhook")) {
    try {
      await sendWebhookNotification(settings, {
        event: "daily_expiry_reminder",
        date: now.date,
        count: items.length,
        text,
        items,
      });
      logStmt.run("webhook", now.date, items.length, "ok", "已发送");
      results.push({ channel: "webhook", status: "ok", detail: "已发送" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logStmt.run("webhook", now.date, items.length, "error", msg);
      results.push({ channel: "webhook", status: "error", detail: msg });
    }
  }

  return { triggered: results.length > 0, count: items.length, results };
}

export function startReminderScheduler(db: Database): ReturnType<typeof setInterval> {
  return setInterval(async () => {
    try {
      const settings = getSettings(db);
      const now = formatNowInTimezone(settings.timezone);
      if (now.time === settings.notify_time) {
        await dispatchDailyReminders(db);
      }
    } catch (err) {
      console.error("[scheduler] reminder check error:", err);
    }
  }, 45_000);
}
