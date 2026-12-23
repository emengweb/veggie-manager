import React, { useEffect, useState } from "react";
import { Bell, Calendar, Lock, RefreshCw, Save, Send } from "lucide-react";
import type { AppSettings } from "../../server/types";
import { apiFetch } from "../api";

interface SettingsPageProps {
  onSettingsUpdated: (s: AppSettings) => void;
  onToast: (msg: string) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  onSettingsUpdated,
  onToast,
}) => {
  const [form, setForm] = useState<AppSettings | null>(null);
  const [holidayCount, setHolidayCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [curPass, setCurPass] = useState("");
  const [newPass, setNewPass] = useState("");

  useEffect(() => {
    apiFetch<{ settings: AppSettings; holiday_count: number }>("/api/settings")
      .then((res) => {
        setForm(res.settings);
        setHolidayCount(res.holiday_count);
      })
      .catch((err) => onToast(err instanceof Error ? err.message : "加载设置失败"));
  }, []);

  if (!form) {
    return <div className="py-16 text-center text-sm text-slate-400">加载设置...</div>;
  }

  const update = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    setForm((prev) => (prev ? { ...prev, [key]: val } : prev));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: AppSettings }>("/api/settings", {
        method: "PUT",
        body: JSON.stringify(form),
      });
      setForm(res.settings);
      onSettingsUpdated(res.settings);
      onToast("系统设置已保存");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleSyncHolidays = async () => {
    setSyncing(true);
    try {
      const res = await apiFetch<{
        syncedYears: number[];
        totalEntries: number;
        errors: string[];
      }>("/api/holidays/sync", { method: "POST", body: JSON.stringify({}) });
      if (res.syncedYears.length > 0) {
        onToast(`已同步 ${res.syncedYears.join("、")} 年节假日共 ${res.totalEntries} 条`);
      } else {
        onToast(res.errors[0] || "同步失败，将使用内置离线数据");
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "同步失败");
    } finally {
      setSyncing(false);
    }
  };

  const handleTestNotify = async (channel: "telegram" | "smtp" | "webhook") => {
    try {
      await apiFetch("/api/settings", {
        method: "PUT",
        body: JSON.stringify(form),
      });
      await apiFetch("/api/notifications/test", {
        method: "POST",
        body: JSON.stringify({ channel }),
      });
      onToast(`${channel.toUpperCase()} 测试通知已发送`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "发送失败");
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ current_password: curPass, new_password: newPass }),
      });
      setCurPass("");
      setNewPass("");
      onToast("密码已修改");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "修改密码失败");
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSave} className="space-y-4">
        {/* General & Cost Rules */}
        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs space-y-3.5">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Calendar className="h-4 w-4 text-emerald-600" />
            种菜周期、默认成本与节假日规则
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                到期前提醒天数
              </label>
              <input
                type="number"
                min="1"
                max="30"
                value={form.remind_days}
                onChange={(e) => update("remind_days", Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                初始默认成本 ({form.currency_symbol})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.default_cost}
                onChange={(e) => update("default_cost", Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                货币符号
              </label>
              <input
                type="text"
                value={form.currency_symbol}
                onChange={(e) => update("currency_symbol", e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                默认周期算法
              </label>
              <select
                value={form.default_cycle_mode}
                onChange={(e) =>
                  update(
                    "default_cycle_mode",
                    e.target.value as AppSettings["default_cycle_mode"]
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="monthly_anchor">次月同日（GPT Team 默认）</option>
                <option value="fixed_30d">固定 30 天</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                节前缓冲天数（标黄确认）
              </label>
              <input
                type="number"
                min="0"
                max="7"
                value={form.holiday_buffer_before}
                onChange={(e) =>
                  update("holiday_buffer_before", Number(e.target.value))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                节后缓冲天数（标黄确认）
              </label>
              <input
                type="number"
                min="0"
                max="7"
                value={form.holiday_buffer_after}
                onChange={(e) =>
                  update("holiday_buffer_after", Number(e.target.value))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                调休补班日判定
              </label>
              <select
                value={form.makeup_workday_policy}
                onChange={(e) =>
                  update(
                    "makeup_workday_policy",
                    e.target.value as AppSettings["makeup_workday_policy"]
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="caution">谨慎/需确认（推荐）</option>
                <option value="suitable">按正常工作日（适宜）</option>
                <option value="unsuitable">按周末（不宜）</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                单日到期数上限
              </label>
              <input
                type="number"
                min="0"
                value={form.daily_expiry_limit}
                onChange={(e) =>
                  update("daily_expiry_limit", Number(e.target.value))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                每日定时推送时间
              </label>
              <input
                type="time"
                value={form.notify_time}
                onChange={(e) => update("notify_time", e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-500">
            <span>
              当前已内置/同步中国节假日记录：{holidayCount} 条
              {form.holiday_last_sync ? `（上次同步：${form.holiday_last_sync}）` : ""}
            </span>
            <button
              type="button"
              onClick={handleSyncHolidays}
              disabled={syncing}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              在线更新节假日
            </button>
          </div>
        </div>

        {/* Notifications: Telegram, SMTP, Webhook */}
        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs space-y-4">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Bell className="h-4 w-4 text-emerald-600" />
            多渠道到期提醒（Telegram / SMTP / Webhook）
          </h3>

          {/* Telegram */}
          <div className="rounded-xl border border-slate-200 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.telegram_enabled}
                  onChange={(e) => update("telegram_enabled", e.target.checked)}
                  className="h-4 w-4 rounded text-emerald-600"
                />
                启用 Telegram Bot 通知
              </label>
              <button
                type="button"
                onClick={() => handleTestNotify("telegram")}
                className="inline-flex items-center gap-1 text-xs text-emerald-600 font-medium hover:underline"
              >
                <Send className="h-3 w-3" /> 测试发送
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={form.telegram_bot_token}
                onChange={(e) => update("telegram_bot_token", e.target.value)}
                placeholder="Bot Token (例如 123456:ABC-DEF...)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={form.telegram_chat_id}
                onChange={(e) => update("telegram_chat_id", e.target.value)}
                placeholder="Chat ID (个人或群组 ID)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>

          {/* SMTP */}
          <div className="rounded-xl border border-slate-200 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.smtp_enabled}
                  onChange={(e) => update("smtp_enabled", e.target.checked)}
                  className="h-4 w-4 rounded text-emerald-600"
                />
                启用 SMTP 邮件通知
              </label>
              <button
                type="button"
                onClick={() => handleTestNotify("smtp")}
                className="inline-flex items-center gap-1 text-xs text-emerald-600 font-medium hover:underline"
              >
                <Send className="h-3 w-3" /> 测试发送
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={form.smtp_host}
                onChange={(e) => update("smtp_host", e.target.value)}
                placeholder="SMTP 主机 (如 smtp.qq.com)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="number"
                value={form.smtp_port}
                onChange={(e) => update("smtp_port", Number(e.target.value))}
                placeholder="端口 (465/587)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <label className="flex items-center gap-2 text-xs text-slate-600 px-2">
                <input
                  type="checkbox"
                  checked={form.smtp_secure}
                  onChange={(e) => update("smtp_secure", e.target.checked)}
                />
                SSL/TLS (465端口勾选)
              </label>
              <input
                type="text"
                value={form.smtp_user}
                onChange={(e) => update("smtp_user", e.target.value)}
                placeholder="SMTP 用户名"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="password"
                value={form.smtp_pass}
                onChange={(e) => update("smtp_pass", e.target.value)}
                placeholder="SMTP 密码 / 授权码"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={form.smtp_to}
                onChange={(e) => update("smtp_to", e.target.value)}
                placeholder="收件人邮箱"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>

          {/* Webhook */}
          <div className="rounded-xl border border-slate-200 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.webhook_enabled}
                  onChange={(e) => update("webhook_enabled", e.target.checked)}
                  className="h-4 w-4 rounded text-emerald-600"
                />
                启用通用 Webhook（Bark / 飞书 / 企业微信 / ntfy）
              </label>
              <button
                type="button"
                onClick={() => handleTestNotify("webhook")}
                className="inline-flex items-center gap-1 text-xs text-emerald-600 font-medium hover:underline"
              >
                <Send className="h-3 w-3" /> 测试发送
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="url"
                value={form.webhook_url}
                onChange={(e) => update("webhook_url", e.target.value)}
                placeholder="https://..."
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={form.webhook_secret}
                onChange={(e) => update("webhook_secret", e.target.value)}
                placeholder="可选 Header Secret (X-Webhook-Secret)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? "保存中..." : "保存全部设置"}
          </button>
        </div>
      </form>

      {/* Change Admin Password */}
      <form
        onSubmit={handleChangePassword}
        className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs space-y-3"
      >
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
          <Lock className="h-4 w-4 text-slate-600" />
          修改管理员密码
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="password"
            required
            value={curPass}
            onChange={(e) => setCurPass(e.target.value)}
            placeholder="当前密码"
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="password"
            required
            minLength={6}
            value={newPass}
            onChange={(e) => setNewPass(e.target.value)}
            placeholder="新密码（至少6位）"
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            更新密码
          </button>
        </div>
      </form>
    </div>
  );
};
