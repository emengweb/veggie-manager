import React, { useEffect, useState } from "react";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Minus,
  Plus,
  Sparkles,
  Sprout,
  X,
} from "lucide-react";
import type {
  HolidayEntry,
  PlanClearScope,
  PlanRangeType,
  SuitabilityEvaluation,
} from "../../server/types";
import { apiFetch } from "../api";
import { ScrollFadeArea } from "../components/ScrollFadeArea";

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

const RANGE_OPTIONS: { id: PlanRangeType; label: string }[] = [
  { id: "current_month", label: "当月" },
  { id: "next_30d", label: "未来30天" },
  { id: "next_month", label: "下个月" },
];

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
  const [rangeType, setRangeType] = useState<PlanRangeType>("current_month");
  const [planTarget, setPlanTarget] = useState<string>("10");
  const [fromTodayOnly, setFromTodayOnly] = useState(true);
  const [generating, setGenerating] = useState(false);

  // Clear slots modal state
  const [showClearModal, setShowClearModal] = useState(false);
  const [clearScope, setClearScope] = useState<PlanClearScope>("from_today");
  const [clearMonth, setClearMonth] = useState(month);
  const [clearing, setClearing] = useState(false);

  const loadMonth = () => {
    apiFetch<CalendarResponse>(`/api/calendar/month?month=${month}`)
      .then((res) => {
        setData(res);
        setPlanTarget((prev) =>
          res.plan.target_count > 0 ? String(res.plan.target_count) : prev
        );
        setSelectedDate((prev) => {
          if (
            prev &&
            (prev.startsWith(res.current_month.month) ||
              prev.startsWith(res.next_month.month))
          ) {
            return prev;
          }
          if (res.now.date.startsWith(res.current_month.month)) {
            return res.now.date;
          }
          return `${res.current_month.month}-01`;
        });
      })
      .catch((err) =>
        onToast(err instanceof Error ? err.message : "加载日历失败")
      );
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
      const res = await apiFetch<{
        start_date: string;
        end_date: string;
        target_count: number;
      }>("/api/plans/generate", {
        method: "POST",
        body: JSON.stringify({
          range_type: rangeType,
          plan_month: month,
          target_count: Number(planTarget) || 0,
          from_today_only: rangeType === "current_month" ? fromTodayOnly : false,
        }),
      });
      onToast(
        `已为 ${res.start_date} ~ ${res.end_date} 分配 ${res.target_count} 个建议槽位`
      );
      loadMonth();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "生成计划失败");
    } finally {
      setGenerating(false);
    }
  };

  const handleClearSlots = async () => {
    setClearing(true);
    try {
      const res = await apiFetch<{ deleted_count: number; detail: string }>(
        "/api/plans/clear",
        {
          method: "POST",
          body: JSON.stringify({
            scope: clearScope,
            month: clearScope === "month" ? clearMonth : undefined,
          }),
        }
      );
      onToast(`${res.detail}（共清理 ${res.deleted_count} 天）`);
      setShowClearModal(false);
      loadMonth();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "清理失败");
    } finally {
      setClearing(false);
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
    return (
      <div className="py-16 text-center text-sm text-slate-400">
        加载日历盘...
      </div>
    );
  }

  const allDays = [...data.current_month.days, ...data.next_month.days];
  const selectedCell =
    allDays.find((d) => d.date === selectedDate) || data.current_month.days[0];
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
              {isPrimary ? "当月种菜盘（点选试算）" : "次月联动 / 跨月槽位盘"}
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
            const isSelected = cell.date === selectedDate;
            const isLinkedExpiry = cell.date === linkedExpiryDate;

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
              } else if (cell.planned_count > 0) {
                bgCls = "bg-emerald-50/60 border-emerald-200/80";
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
                onClick={() => setSelectedDate(cell.date)}
                className={`h-14 sm:h-16 rounded-xl border p-1 flex flex-col justify-between text-left transition cursor-pointer active:scale-95 ${bgCls} ${ringCls}`}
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
                  {cell.planned_count > 0 && (
                    <div className="text-[10px] font-semibold text-emerald-700 bg-white/85 rounded px-1 truncate">
                      槽 {cell.planted_count}/{cell.planned_count}
                    </div>
                  )}
                  {isPrimary && cell.planned_count === 0 && cell.planted_count > 0 && (
                    <div className="text-[10px] text-slate-600 truncate">
                      种 {cell.planted_count}
                    </div>
                  )}
                  {!isPrimary && cell.expiry_count > 0 && (
                    <div className="text-[10px] font-semibold text-indigo-700 bg-white/85 rounded px-1 truncate">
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
      {/* Month Switcher & Plan Generator */}
      <div className="rounded-2xl bg-white border border-slate-200/80 p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarIcon className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">
              双月日历盘 & 自动种菜计划
            </h2>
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
        <div className="flex flex-col gap-2.5 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-600 shrink-0">
              计划范围
            </span>
            <div className="inline-flex rounded-xl bg-slate-100 p-1">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRangeType(opt.id)}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                    rangeType === opt.id
                      ? "bg-white text-emerald-700 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <span className="text-xs font-medium text-slate-600 shrink-0">
                计划种菜数
              </span>
              <input
                type="number"
                min="0"
                max="300"
                value={planTarget}
                onChange={(e) => setPlanTarget(e.target.value)}
                className="w-20 rounded-xl border border-slate-300 px-2.5 py-1.5 text-sm font-semibold text-center"
              />
              {rangeType === "current_month" && (
                <label className="flex items-center gap-1 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fromTodayOnly}
                    onChange={(e) => setFromTodayOnly(e.target.checked)}
                    className="h-3.5 w-3.5 rounded text-emerald-600"
                  />
                  仅从今天起排
                </label>
              )}
              {rangeType === "next_30d" && (
                <span className="text-xs text-slate-400">
                  从今日起连续 30 天跨月排布
                </span>
              )}
              {rangeType === "next_month" && (
                <span className="text-xs text-slate-400">
                  排布到 {data.next_month.month} 整月
                </span>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setClearScope("from_today");
                  setClearMonth(month);
                  setShowClearModal(true);
                }}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition"
              >
                <Eraser className="h-3.5 w-3.5" />
                清理槽位
              </button>
              <button
                onClick={handleGeneratePlan}
                disabled={generating}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 active:scale-95 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                {generating ? "排布中..." : "自动分配建议槽位"}
              </button>
            </div>
          </div>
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

      {/* Clear Slots Modal */}
      {showClearModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4">
          <div className="w-full sm:max-w-md max-h-[90vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-xl">
            <div className="shrink-0 flex items-center justify-between px-5 pt-5 pb-3 border-b border-slate-100 bg-white z-20">
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-1.5">
                <Eraser className="h-4 w-4 text-rose-500" />
                清理计划种菜槽位
              </h3>
              <button
                type="button"
                onClick={() => setShowClearModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <ScrollFadeArea className="flex-1" scrollClassName="px-5 py-4 space-y-2.5">
              <label
                className={`block rounded-xl border p-3 cursor-pointer transition ${
                  clearScope === "from_today"
                    ? "border-emerald-500 bg-emerald-50/50"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="clear_scope"
                    checked={clearScope === "from_today"}
                    onChange={() => setClearScope("from_today")}
                    className="text-emerald-600"
                  />
                  <span className="text-sm font-semibold text-slate-900">
                    清理今日及以后（默认）
                  </span>
                </div>
                <p className="mt-1 pl-6 text-xs text-slate-500">
                  清除 {data.now.date} 及之后的所有预定槽位，保留历史计划记录。
                </p>
              </label>

              <label
                className={`block rounded-xl border p-3 cursor-pointer transition ${
                  clearScope === "month"
                    ? "border-emerald-500 bg-emerald-50/50"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="clear_scope"
                    checked={clearScope === "month"}
                    onChange={() => setClearScope("month")}
                    className="text-emerald-600"
                  />
                  <span className="text-sm font-semibold text-slate-900">
                    清理指定月份
                  </span>
                </div>
                <div className="mt-2 pl-6">
                  <input
                    type="month"
                    value={clearMonth}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      setClearScope("month");
                      setClearMonth(e.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
              </label>

              <label
                className={`block rounded-xl border p-3 cursor-pointer transition ${
                  clearScope === "all"
                    ? "border-rose-500 bg-rose-50/60"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="clear_scope"
                    checked={clearScope === "all"}
                    onChange={() => setClearScope("all")}
                    className="text-rose-600"
                  />
                  <span className="text-sm font-semibold text-rose-700">
                    清理所有（含历史计划）
                  </span>
                </div>
                <p className="mt-1 pl-6 text-xs text-rose-600/80">
                  清空数据库中的全部历史与未来计划槽位（不影响已种菜记录）。
                </p>
              </label>
            </ScrollFadeArea>

            <div className="shrink-0 flex gap-2 px-5 py-3.5 border-t border-slate-100 bg-white z-20">
              <button
                type="button"
                onClick={() => setShowClearModal(false)}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={handleClearSlots}
                className="flex-1 rounded-xl bg-rose-600 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {clearing ? "清理中..." : "确认清理"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
