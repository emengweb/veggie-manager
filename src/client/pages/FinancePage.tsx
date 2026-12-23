import React, { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3 } from "lucide-react";
import { apiFetch, formatMoney } from "../api";

interface AnalyticsResponse {
  currency_symbol: string;
  exclude_self_use: boolean;
  year: number;
  summary: {
    from: string;
    to: string;
    cost: number;
    revenue: number;
    net: number;
    planted_count: number;
    sold_count: number;
  };
  trend: {
    label: string;
    cost: number;
    revenue: number;
    net: number;
    planted_count: number;
    sold_count: number;
  }[];
  bimonthly: {
    label: string;
    from: string;
    to: string;
    cost: number;
    revenue: number;
    net: number;
    planted_count: number;
    sold_count: number;
  }[];
  tag_breakdown: {
    tag: string;
    color: string;
    cost: number;
    revenue: number;
    net: number;
    count: number;
  }[];
}

function shiftDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

export const FinancePage: React.FC<{
  refreshKey: number;
  onToast: (msg: string) => void;
}> = ({ refreshKey, onToast }) => {
  const [from, setFrom] = useState(() => shiftDate(-29));
  const [to, setTo] = useState(() => shiftDate(0));
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [excludeSelfUse, setExcludeSelfUse] = useState(false);
  const [data, setData] = useState<AnalyticsResponse | null>(null);

  useEffect(() => {
    const params = new URLSearchParams({
      from,
      to,
      year: String(year),
      exclude_self_use: excludeSelfUse ? "true" : "false",
    });
    apiFetch<AnalyticsResponse>(`/api/analytics?${params.toString()}`)
      .then(setData)
      .catch((err) => onToast(err instanceof Error ? err.message : "加载统计失败"));
  }, [from, to, year, excludeSelfUse, refreshKey]);

  const applyPreset = (days: number) => {
    setTo(shiftDate(0));
    setFrom(shiftDate(-(days - 1)));
  };

  if (!data) {
    return <div className="py-16 text-center text-sm text-slate-400">加载收支统计...</div>;
  }

  const sym = data.currency_symbol;

  return (
    <div className="space-y-4">
      {/* Filter Controls */}
      <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">收支盈余统计</h2>
          </div>
          <label className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={excludeSelfUse}
              onChange={(e) => setExcludeSelfUse(e.target.checked)}
              className="h-3.5 w-3.5 rounded text-emerald-600"
            />
            排除「自用」标签
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => applyPreset(7)}
            className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
          >
            近 7 天
          </button>
          <button
            onClick={() => applyPreset(30)}
            className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
          >
            近 30 天
          </button>
          <button
            onClick={() => applyPreset(60)}
            className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
          >
            近 60 天（双月）
          </button>
          <button
            onClick={() => {
              setFrom(`${year}-01-01`);
              setTo(`${year}-12-31`);
            }}
            className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
          >
            {year} 全年
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">开始日期</label>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">结束日期</label>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label className="block text-[11px] text-slate-500 mb-1">双月周期年份</label>
            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            >
              {[year - 1, year, year + 1].map((y) => (
                <option key={y} value={y}>
                  {y} 年
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs">
          <div className="text-xs text-slate-500">区间总收入</div>
          <div className="mt-1 text-xl sm:text-2xl font-bold text-indigo-600">
            {formatMoney(data.summary.revenue, sym)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            售出 {data.summary.sold_count} 笔
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs">
          <div className="text-xs text-slate-500">区间总成本</div>
          <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900">
            {formatMoney(data.summary.cost, sym)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            种菜 {data.summary.planted_count} 棵
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs">
          <div className="text-xs text-slate-500">区间净盈余</div>
          <div
            className={`mt-1 text-xl sm:text-2xl font-bold ${
              data.summary.net >= 0 ? "text-emerald-600" : "text-rose-600"
            }`}
          >
            {data.summary.net >= 0 ? "+" : ""}
            {formatMoney(data.summary.net, sym)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {data.summary.from} ~ {data.summary.to}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs">
          <div className="text-xs text-slate-500">投资回报率 (ROI)</div>
          <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900">
            {data.summary.cost > 0
              ? `${((data.summary.net / data.summary.cost) * 100).toFixed(1)}%`
              : "—"}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {excludeSelfUse ? "已排除自用" : "含全部标签"}
          </div>
        </div>
      </div>

      {/* Chart 1: Custom Range Trend */}
      <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">
          自定义区间收支与净盈余趋势
        </h3>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data.trend}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="revenue" name="收入" fill="#6366f1" radius={[4, 4, 0, 0]} />
              <Bar dataKey="cost" name="成本" fill="#94a3b8" radius={[4, 4, 0, 0]} />
              <Line
                type="monotone"
                dataKey="net"
                name="净盈余"
                stroke="#10b981"
                strokeWidth={2}
                dot={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Chart 2 & 3: Bimonthly Comparison + Tag Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            {data.year} 年双月周期收支对比
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.bimonthly}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="revenue" name="收入" fill="#6366f1" radius={[4, 4, 0, 0]} />
                <Bar dataKey="cost" name="成本" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                <Bar dataKey="net" name="净盈余" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            按标签收支构成
          </h3>
          {data.tag_breakdown.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-400">
              当前区间暂无数据
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.tag_breakdown}
                      dataKey="cost"
                      nameKey="tag"
                      cx="50%"
                      cy="50%"
                      innerRadius={40}
                      outerRadius={70}
                      paddingAngle={2}
                    >
                      {data.tag_breakdown.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 text-xs">
                {data.tag_breakdown.map((t) => (
                  <div
                    key={t.tag}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: t.color }}
                      />
                      <span className="font-medium text-slate-800">
                        {t.tag} ({t.count})
                      </span>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-slate-600">
                        支 {formatMoney(t.cost, sym)} / 收 {formatMoney(t.revenue, sym)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
