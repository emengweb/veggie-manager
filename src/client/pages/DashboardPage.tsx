import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  BellOff,
  CalendarClock,
  CheckCircle2,
  DollarSign,
  Plus,
  RefreshCw,
  Sprout,
  TrendingUp,
  XCircle,
} from "lucide-react";
import type { Cycle, SuitabilityEvaluation } from "../../server/types";
import { apiFetch, formatMoney } from "../api";
import { CopyChip } from "../components/CopyChip";
import { QuickLinksCard } from "../components/QuickLinksCard";

interface DashboardData {
  now: { date: string; time: string; dateTime: string };
  today_advice: SuitabilityEvaluation;
  maturing_soon: Cycle[];
  stats: {
    active_cycles: number;
    expiring_within_remind: number;
    total_accounts: number;
    month_plan_target: number;
    month_planted_count: number;
  };
  finance: {
    currency_symbol: string;
    last_7d: { cost: number; revenue: number; net: number; planted_count: number; sold_count: number };
    last_30d: { cost: number; revenue: number; net: number; planted_count: number; sold_count: number };
  };
}

interface DashboardPageProps {
  refreshKey: number;
  onPlantNow: (date?: string) => void;
  onSellCycle: (cycle: Cycle) => void;
  onRenewCycle: (cycle: Cycle) => void;
  onMuteCycle: (cycle: Cycle) => void;
  onNavigate: (tab: string) => void;
  onToast: (msg: string) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  refreshKey,
  onPlantNow,
  onSellCycle,
  onRenewCycle,
  onMuteCycle,
  onNavigate,
  onToast,
}) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [excludeSelfUse, setExcludeSelfUse] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiFetch<DashboardData>(
      `/api/dashboard?exclude_self_use=${excludeSelfUse ? "true" : "false"}`
    )
      .then(setData)
      .catch((err) => onToast(err instanceof Error ? err.message : "加载失败"))
      .finally(() => setLoading(false));
  }, [refreshKey, excludeSelfUse]);

  if (loading && !data) {
    return (
      <div className="py-16 text-center text-sm text-slate-400">加载仪表盘...</div>
    );
  }
  if (!data) return null;

  const { today_advice: advice, finance, stats, maturing_soon } = data;
  const sym = finance.currency_symbol;

  const adviceStyle =
    advice.level === "suitable"
      ? {
          iconBox: "bg-emerald-50 text-emerald-600 border-emerald-200/80",
          pill: "bg-emerald-50 text-emerald-700 border-emerald-200/70",
          label: "适宜种菜",
          icon: <CheckCircle2 className="h-5 w-5" />,
        }
      : advice.level === "caution"
        ? {
            iconBox: "bg-amber-50 text-amber-600 border-amber-200/80",
            pill: "bg-amber-50 text-amber-700 border-amber-200/70",
            label: "谨慎确认",
            icon: <AlertTriangle className="h-5 w-5" />,
          }
        : {
            iconBox: "bg-rose-50 text-rose-600 border-rose-200/80",
            pill: "bg-rose-50 text-rose-700 border-rose-200/70",
            label: "不宜种菜",
            icon: <XCircle className="h-5 w-5" />,
          };

  const planPct =
    stats.month_plan_target > 0
      ? Math.min(100, Math.round((stats.month_planted_count / stats.month_plan_target) * 100))
      : 0;

  return (
    <div className="space-y-4">
      {/* Compact Today's Planting Advice Card */}
      <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5 sm:p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${adviceStyle.iconBox}`}
              title={adviceStyle.label}
            >
              {adviceStyle.icon}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${adviceStyle.pill}`}
                >
                  今日{adviceStyle.label}
                </span>
                <span className="text-xs sm:text-sm font-semibold text-slate-800">
                  {data.now.date} → 到期 {advice.expiry_date}（
                  {advice.expiry_weekday_label}）
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500 truncate sm:whitespace-normal">
                {advice.reasons.join("；")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => onPlantNow()}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 active:scale-95 transition"
            >
              <Plus className="h-4 w-4" />
              立即种菜
            </button>
            <button
              onClick={() => onNavigate("calendar")}
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 transition"
            >
              日历盘
            </button>
          </div>
        </div>
      </div>

      {/* Custom Quick Links */}
      <QuickLinksCard refreshKey={refreshKey} onToast={onToast} />

      {/* Finance Summary: 7d & 30d */}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
          <TrendingUp className="h-4 w-4 text-emerald-600" />
          近期收支盈余
        </h3>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={excludeSelfUse}
              onChange={(e) => setExcludeSelfUse(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
            />
            排除自用
          </label>
          <button
            onClick={() => onNavigate("finance")}
            className="text-xs font-medium text-emerald-600 hover:underline"
          >
            详细图表 →
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 7d */}
        <div className="rounded-2xl bg-white p-4 border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>近 7 天净盈余</span>
            <span>
              种 {finance.last_7d.planted_count} / 售 {finance.last_7d.sold_count}
            </span>
          </div>
          <div
            className={`mt-1.5 text-2xl font-bold ${
              finance.last_7d.net >= 0 ? "text-emerald-600" : "text-rose-600"
            }`}
          >
            {finance.last_7d.net >= 0 ? "+" : ""}
            {formatMoney(finance.last_7d.net, sym)}
          </div>
          <div className="mt-2 flex justify-between text-xs text-slate-500 border-t border-slate-100 pt-2">
            <span>收 {formatMoney(finance.last_7d.revenue, sym)}</span>
            <span>支 {formatMoney(finance.last_7d.cost, sym)}</span>
          </div>
        </div>

        {/* 30d */}
        <div className="rounded-2xl bg-white p-4 border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>近 30 天净盈余</span>
            <span>
              种 {finance.last_30d.planted_count} / 售 {finance.last_30d.sold_count}
            </span>
          </div>
          <div
            className={`mt-1.5 text-2xl font-bold ${
              finance.last_30d.net >= 0 ? "text-emerald-600" : "text-rose-600"
            }`}
          >
            {finance.last_30d.net >= 0 ? "+" : ""}
            {formatMoney(finance.last_30d.net, sym)}
          </div>
          <div className="mt-2 flex justify-between text-xs text-slate-500 border-t border-slate-100 pt-2">
            <span>收 {formatMoney(finance.last_30d.revenue, sym)}</span>
            <span>支 {formatMoney(finance.last_30d.cost, sym)}</span>
          </div>
        </div>

        {/* Active & Expiring */}
        <div className="rounded-2xl bg-white p-4 border border-slate-200/80 shadow-xs">
          <div className="text-xs text-slate-500">在田菜品 / 临期预警</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">
              {stats.active_cycles}
            </span>
            <span className="text-xs font-medium text-amber-600">
              {stats.expiring_within_remind} 棵临期
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500 border-t border-slate-100 pt-2">
            账号列表：{stats.total_accounts} 个
          </div>
        </div>

        {/* Monthly Plan Progress */}
        <div className="rounded-2xl bg-white p-4 border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>本月种菜计划</span>
            <button
              onClick={() => onNavigate("calendar")}
              className="text-emerald-600 font-medium hover:underline"
            >
              调整槽位
            </button>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold text-slate-900">
              {stats.month_planted_count}
            </span>
            <span className="text-sm text-slate-400">
              / {stats.month_plan_target || "未设"}
            </span>
          </div>
          <div className="mt-2.5 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${planPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Upcoming Maturing Crops */}
      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
            <CalendarClock className="h-4 w-4 text-amber-500" />
            近期即将成熟菜品 ({maturing_soon.length})
          </h3>
          <button
            onClick={() => onNavigate("cycles")}
            className="text-xs font-medium text-emerald-600 hover:underline"
          >
            查看全部 →
          </button>
        </div>

        {maturing_soon.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            <Sprout className="h-8 w-8 mx-auto mb-2 text-slate-300" />
            近期暂无即将到期的菜品
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {maturing_soon.map((item) => {
              const daysLeft = item.days_left ?? 0;
              const badgeCls =
                daysLeft < 0
                  ? "bg-rose-100 text-rose-700"
                  : daysLeft <= item.remind_days
                    ? "bg-amber-100 text-amber-800"
                    : "bg-slate-100 text-slate-700";
              const displayTitle = item.account_name
                ? `${item.account_code} ${item.account_name}`
                : `${item.account_code}`;
              const summaryText = `${displayTitle} | 到期 ${item.expires_at}`;
              const mbList =
                item.account_mailboxes && item.account_mailboxes.length > 0
                  ? item.account_mailboxes
                  : item.account_email
                    ? [
                        {
                          label: "",
                          email: item.account_email,
                          email_type: "",
                          mailbox_mode: "none" as const,
                          mailbox_config: "{}",
                        },
                      ]
                    : [];
              return (
                <div
                  key={item.id}
                  className="p-3.5 sm:p-4 flex flex-col gap-2.5 hover:bg-slate-50/70 transition"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                          {item.account_code}
                        </span>
                        {item.account_name && (
                          <span className="font-semibold text-sm text-slate-900 truncate">
                            {item.account_name}
                          </span>
                        )}
                        {item.is_sold === 1 && (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                            已售 {formatMoney(item.sale_price, sym)}
                          </span>
                        )}
                        {item.tags?.map((t) => (
                          <span
                            key={t.id}
                            className="rounded-full px-2 py-0.5 text-[11px] font-medium text-white"
                            style={{ backgroundColor: t.color }}
                          >
                            {t.name}
                          </span>
                        ))}
                      </div>
                      {mbList.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {mbList.map((mb, idx) => (
                            <span
                              key={mb.id || `${item.id}-mb-${idx}`}
                              className="inline-flex items-center gap-1 rounded-md bg-slate-50 border border-slate-200/70 px-1.5 py-0.5 text-[11px]"
                            >
                              {mb.label && (
                                <span
                                  className={`rounded px-1 font-medium ${
                                    mb.label === "母号"
                                      ? "bg-emerald-100/80 text-emerald-800"
                                      : "bg-slate-200/80 text-slate-700"
                                  }`}
                                >
                                  {mb.label}
                                </span>
                              )}
                              <span className="font-mono text-slate-700 break-all">
                                {mb.email || "(未填邮箱)"}
                              </span>
                            </span>
                          ))}
                        </div>
                      )}
                      <p className="mt-1 text-xs text-slate-500">
                        到期：<span className="font-mono text-slate-700">{item.expires_at}</span>
                        {item.notes ? ` · ${item.notes}` : ""}
                      </p>
                    </div>

                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${badgeCls}`}
                    >
                      {daysLeft < 0
                        ? `过期 ${Math.abs(daysLeft)} 天`
                        : daysLeft === 0
                          ? "今日到期"
                          : `剩 ${daysLeft} 天`}
                    </span>
                  </div>

                  {/* Quick Copy + Quick Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      <CopyChip
                        label={item.account_code || "#编号"}
                        value={item.account_code || ""}
                        onCopied={onToast}
                      />
                      {item.account_name && (
                        <CopyChip
                          label={item.account_name}
                          value={item.account_name}
                          onCopied={onToast}
                        />
                      )}
                      {mbList[0]?.email && (
                        <CopyChip
                          label={mbList[0].label ? `${mbList[0].label}邮箱` : "邮箱"}
                          value={mbList[0].email}
                          onCopied={onToast}
                        />
                      )}
                      <CopyChip
                        label="到期时间"
                        value={item.expires_at}
                        onCopied={onToast}
                      />
                      <CopyChip
                        label="摘要"
                        value={summaryText}
                        onCopied={onToast}
                      />
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => onRenewCycle(item)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 active:scale-95"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        续期1月
                      </button>
                      {item.is_sold === 0 && (
                        <button
                          onClick={() => onSellCycle(item)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 active:scale-95"
                        >
                          <DollarSign className="h-3.5 w-3.5" />
                          售出
                        </button>
                      )}
                      {item.muted === 0 && (
                        <button
                          onClick={() => onMuteCycle(item)}
                          title="静音提醒"
                          className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100"
                        >
                          <BellOff className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
