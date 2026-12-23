import React, { useEffect, useState } from "react";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Sparkles,
  Sprout,
} from "lucide-react";
import type { HolidayEntry, SuitabilityEvaluation } from "../../server/types";
import { apiFetch } from "../api";

interface CalendarDayCell {
  date: string;
  day: number;
  holiday: HolidayEntry | null;
  expiry_count: number;
  planted_count: number;
  planned_count: number;
  evaluation: SuitabilityEvaluation;
}

interface MonthBlock {
  month: string;
  year: number;
  month_num: number;
  days: CalendarDayCell[];
}

interface CalendarResponse {
  now: { date: string; time: string; dateTime: string };
  mode: string;
  current_month: MonthBlock;
  next_month: MonthBlock;
  plan: { plan_month: string; target_count: number; notes: string };
}

interface CalendarPlanPageProps {
  refreshKey: number;
  onPlantOnDate: (date: string) => void;
  onToast: (msg: string) => void;
}

const WEEK_HEADERS = ["日", "一", "二", "三", "四", "五", "六"];

export const CalendarPlanPage: React.FC<CalendarPlanPageProps> = ({
  refreshKey,
  onPlantOnDate,
  onToast,
}) => {
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const [data, setData] = useState<CalendarResponse | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [planTarget, setPlanTarget] = useState<string>("10");
  const [fromTodayOnly, setFromTodayOnly] = useState(true);
  const [generating, setGenerating] = useState(false);

  const loadMonth = () => {
    apiFetch<CalendarResponse>(`/api/calendar/month?month=${month}`)
      .then((res) => {
        setData(res);
        setPlanTarget(String(res.plan.target_count || 10));
        setSelectedDate((prev) => {
          if (prev && prev.startsWith(res.current_month.month)) return prev;
          if (res.now.date.startsWith(res.current_month.month)) return res.now.date;
          return `${res.current_month.month}-01`;
        });
      })
      .catch((err) => onToast(err instanceof Error ? err.message : "加载日历失败"));
  };

  useEffect(() => {
    loadMonth();
  }, [month, refreshKey]);

  const shiftMonth = (delta: number) => {
    const [y, m] = month.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(
      `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`
    );
  };

  const handleGeneratePlan = async () => {
    setGenerating(true);
    try {
      await apiFetch("/api/plans/generate", {
        method: "POST",
        body: JSON.stringify({
          plan_month: month,
          target_count: Number(planTarget) || 0,
          from_today_only: fromTodayOnly,
        }),
      });
      onToast("已自动生成本月建议种菜槽位");
      loadMonth();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "生成计划失败");
    } finally {
      setGenerating(false);
    }
  };

  const handleAdjustSlot = async (slotDate: string, nextCount: number) => {
    try {
      await apiFetch("/api/plans/slot", {
        method: "PUT",
        body: JSON.stringify({
          slot_date: slotDate,
          planned_count: Math.max(0, nextCount),
        }),
      });
      loadMonth();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "更新槽位失败");
    }
  };

  if (!data) {
    return <div className="py-16 text-center text-sm text-slate-400">加载日历盘...</div>;
  }

  const selectedCell =
    data.current_month.days.find((d) => d.date === selectedDate) ||
    data.current_month.days[0];
  const linkedExpiryDate = selectedCell?.evaluation.expiry_date || "";

  const renderGrid = (block: MonthBlock, isPrimary: boolean) => {
    const firstWeekday = new Date(
      Date.UTC(block.year, block.month_num - 1, 1)
    ).getUTCDay();
    const blanks = Array.from({ length: firstWeekday }, (_, i) => i);

    return (
      <div className="rounded-2xl bg-white border border-slate-200/80 p-3 sm:p-4 shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-slate-900">
            {block.year} 年 {block.month_num} 月
            <span className="ml-2 text-xs font-normal text-slate-500">
              {isPrimary ? "种菜盘（点选试算）" : "次月到期联动盘"}
            </span>
          </h3>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-400 mb-1.5">
          {WEEK_HEADERS.map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {blanks.map((b) => (
            <div key={`b-${b}`} className="h-14 sm:h-16" />
          ))}
          {block.days.map((cell) => {
            const isToday = cell.date === data.now.date;
            const isSelected = isPrimary && cell.date === selectedDate;
            const isLinkedExpiry = !isPrimary && cell.date === linkedExpiryDate;

            let bgCls = "bg-slate-50 border-slate-200/70";
            if (isPrimary) {
              if (cell.evaluation.level === "suitable") {
                bgCls = "bg-emerald-50/70 border-emerald-200/80";
              } else if (cell.evaluation.level === "caution") {
                bgCls = "bg-amber-50/80 border-amber-200";
              } else {
                bgCls = "bg-rose-50/70 border-rose-200/70";
              }
            } else {
              const wd = new Date(`${cell.date}T00:00:00Z`).getUTCDay();
              if (cell.holiday?.isOffDay || wd === 0 || wd === 6) {
                bgCls = "bg-rose-50/60 border-rose-200/60";
              }
            }

            const ringCls = isSelected
              ? "ring-2 ring-emerald-600 border-emerald-600 z-10"
              : isLinkedExpiry
                ? "ring-2 ring-indigo-600 border-indigo-600 bg-indigo-50 z-10"
                : "";

            return (
              <button
                key={cell.date}
                type="button"
                onClick={() => isPrimary && setSelectedDate(cell.date)}
                className={`h-14 sm:h-16 rounded-xl border p-1 flex flex-col justify-between text-left transition ${bgCls} ${ringCls} ${
                  isPrimary ? "cursor-pointer active:scale-95" : "cursor-default"
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span
                    className={`text-xs font-semibold leading-none ${
                      isToday
                        ? "rounded-full bg-slate-900 text-white px-1.5 py-0.5"
                        : "text-slate-800"
                    }`}
                  >
                    {cell.day}
                  </span>
                  {cell.holiday && (
                    <span
                      className={`text-[9px] px-1 rounded leading-tight ${
                        cell.holiday.isOffDay
                          ? "bg-rose-500 text-white"
                          : "bg-amber-500 text-white"
                      }`}
                    >
                      {cell.holiday.isOffDay ? "休" : "班"}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-0.5 w-full">
                  {isPrimary && cell.planned_count > 0 && (
                    <div className="text-[10px] font-semibold text-emerald-700 bg-white/80 rounded px-1 truncate">
                      槽 {cell.planted_count}/{cell.planned_count}
                    </div>
                  )}
                  {isPrimary && cell.planned_count === 0 && cell.planted_count > 0 && (
                    <div className="text-[10px] text-slate-600 truncate">
                      种 {cell.planted_count}
                    </div>
                  )}
                  {!isPrimary && cell.expiry_count > 0 && (
                    <div className="text-[10px] font-semibold text-indigo-700 bg-white/80 rounded px-1 truncate">
                      到 {cell.expiry_count}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Month Switcher & Monthly Plan Generator */}
      <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarIcon className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">双月日历盘 & 种菜计划</h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => shiftMonth(-1)}
              className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="font-mono text-sm font-semibold px-2">{month}</span>
            <button
              onClick={() => shiftMonth(1)}
              className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Plan Generator Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-2 flex-1">
            <span className="text-xs font-medium text-slate-600 shrink-0">
              本月计划种菜数
            </span>
            <input
              type="number"
              min="0"
              max="300"
              value={planTarget}
              onChange={(e) => setPlanTarget(e.target.value)}
              className="w-20 rounded-xl border border-slate-300 px-2.5 py-1.5 text-sm font-semibold text-center"
            />
            <label className="flex items-center gap-1 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={fromTodayOnly}
                onChange={(e) => setFromTodayOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded text-emerald-600"
              />
              仅从今天起排
            </label>
          </div>
          <button
            onClick={handleGeneratePlan}
            disabled={generating}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 active:scale-95 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {generating ? "排布中..." : "自动分配建议槽位"}
          </button>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded bg-emerald-400" /> 适宜（工作日）
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded bg-amber-400" /> 谨慎（节假日缓冲/调休/满额）
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded bg-rose-400" /> 不宜（周末/法定假日）
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded ring-2 ring-indigo-600" /> 对应次月到期日
          </span>
        </div>
      </div>

      {/* Selected Day Detail & Slot Micro-Adjustment */}
      {selectedCell && (
        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-slate-900">
                拟种菜：{selectedCell.date}
              </span>
              <span className="text-slate-400">→</span>
              <span className="font-mono text-sm font-bold text-indigo-700">
                到期：{selectedCell.evaluation.expiry_date}（
                {selectedCell.evaluation.expiry_weekday_label}）
              </span>
            </div>
            <div className="text-xs text-slate-600">
              {selectedCell.evaluation.reasons.join("；")}
              {selectedCell.evaluation.existing_expiry_count > 0 && (
                <span className="ml-2 font-medium text-indigo-600">
                  （次月该日已有 {selectedCell.evaluation.existing_expiry_count} 棵到期）
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1">
              <span className="text-xs text-slate-500 mr-1">槽位</span>
              <button
                type="button"
                onClick={() =>
                  handleAdjustSlot(selectedCell.date, selectedCell.planned_count - 1)
                }
                className="rounded-md p-1 hover:bg-white"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-6 text-center text-xs font-bold">
                {selectedCell.planned_count}
              </span>
              <button
                type="button"
                onClick={() =>
                  handleAdjustSlot(selectedCell.date, selectedCell.planned_count + 1)
                }
                className="rounded-md p-1 hover:bg-white"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              onClick={() => onPlantOnDate(selectedCell.date)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 active:scale-95"
            >
              <Sprout className="h-4 w-4" />
              此日种菜
            </button>
          </div>
        </div>
      )}

      {/* Dual Month Calendars */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {renderGrid(data.current_month, true)}
        {renderGrid(data.next_month, false)}
      </div>
    </div>
  );
};
