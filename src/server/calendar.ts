import type { Database } from "bun:sqlite";
import type {
  AppSettings,
  CycleMode,
  HolidayEntry,
  PlanRangeType,
  PlantingSlot,
  SuitabilityEvaluation,
  SuitabilityLevel,
} from "./types";
import { getHolidayMap, getSettings, updateSettings } from "./db";

const WEEKDAY_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatNowInTimezone(tz = "Asia/Shanghai"): {
  date: string;
  time: string;
  dateTime: string;
} {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(now);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value || "00";
  const year = get("year");
  const month = get("month");
  const day = get("day");
  let hour = get("hour");
  if (hour === "24") hour = "00";
  const minute = get("minute");
  const date = `${year}-${month}-${day}`;
  const time = `${hour}:${minute}`;
  return { date, time, dateTime: `${date} ${time}` };
}

export function normalizeDateTimeMinute(input: string): string {
  const cleaned = input.trim().replace("T", " ");
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{1,2}))?/.exec(
    cleaned
  );
  if (!match) {
    throw new Error(`无效的日期时间格式: ${input}，请使用 YYYY-MM-DD HH:mm`);
  }
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const hh = match[4] !== undefined ? Number(match[4]) : 0;
  const mm = match[5] !== undefined ? Number(match[5]) : 0;
  return `${y}-${pad2(m)}-${pad2(d)} ${pad2(hh)}:${pad2(mm)}`;
}

export function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

export function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(
    dt.getUTCDate()
  )}`;
}

export function getWeekday(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function diffDays(fromDateStr: string, toDateStr: string): number {
  const [y1, m1, d1] = fromDateStr.split("-").map(Number);
  const [y2, m2, d2] = toDateStr.split("-").map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86400000);
}

/**
 * Compute expiration datetime precise to the minute.
 * - monthly_anchor: same day of next month (clamped to end of month if shorter, e.g. Jan 31 -> Feb 28)
 * - fixed_30d: +30 calendar days
 */
export function calculateExpiresAt(
  plantedAt: string,
  mode: CycleMode = "monthly_anchor"
): string {
  const norm = normalizeDateTimeMinute(plantedAt);
  const [datePart, timePart] = norm.split(" ");
  const [y, m, d] = datePart.split("-").map(Number);

  if (mode === "fixed_30d") {
    const nextDate = addDaysToDateStr(datePart, 30);
    return `${nextDate} ${timePart}`;
  }

  let nextYear = y;
  let nextMonth = m + 1;
  if (nextMonth > 12) {
    nextMonth = 1;
    nextYear += 1;
  }
  const maxDay = daysInMonth(nextYear, nextMonth);
  const clampedDay = Math.min(d, maxDay);
  return `${nextYear}-${pad2(nextMonth)}-${pad2(clampedDay)} ${timePart}`;
}

export function getActiveExpiryCountsByDate(db: Database): Map<string, number> {
  const rows = db
    .prepare(
      `SELECT substr(expires_at, 1, 10) as d, COUNT(*) as c
       FROM cycles
       WHERE status = 'active'
       GROUP BY d`
    )
    .all() as { d: string; c: number }[];
  const map = new Map<string, number>();
  for (const r of rows) {
    map.set(r.d, r.c);
  }
  return map;
}

export function getPlantedCountsByDate(
  db: Database,
  planMonth: string
): Map<string, number> {
  const rows = db
    .prepare(
      `SELECT substr(planted_at, 1, 10) as d, COUNT(*) as c
       FROM cycles
       WHERE substr(planted_at, 1, 7) = ?
         AND status != 'cancelled'
       GROUP BY d`
    )
    .all(planMonth) as { d: string; c: number }[];
  const map = new Map<string, number>();
  for (const r of rows) {
    map.set(r.d, r.c);
  }
  return map;
}

export function evaluatePlantingDate(
  plantDateStr: string,
  mode: CycleMode,
  holidays: Map<string, HolidayEntry>,
  expiryCounts: Map<string, number>,
  settings: AppSettings
): SuitabilityEvaluation {
  const expiryDateTime = calculateExpiresAt(`${plantDateStr} 00:00`, mode);
  const expiryDate = expiryDateTime.slice(0, 10);
  const weekday = getWeekday(expiryDate);
  const weekdayLabel = WEEKDAY_LABELS[weekday];
  const existingCount = expiryCounts.get(expiryDate) || 0;

  let level: SuitabilityLevel = "suitable";
  const reasons: string[] = [];
  let holidayName: string | undefined;
  let isMakeupWorkday = false;

  const exactHoliday = holidays.get(expiryDate);
  if (exactHoliday) {
    holidayName = exactHoliday.name;
    if (exactHoliday.isOffDay) {
      level = "unsuitable";
      reasons.push(`到期日为法定节假日「${exactHoliday.name}」`);
    } else {
      isMakeupWorkday = true;
      if (settings.makeup_workday_policy === "unsuitable") {
        level = "unsuitable";
        reasons.push(`到期日为「${exactHoliday.name}」调休补班日（${weekdayLabel}）`);
      } else if (settings.makeup_workday_policy === "caution") {
        level = "caution";
        reasons.push(`到期日为「${exactHoliday.name}」调休补班日（${weekdayLabel}），请确认安排`);
      } else {
        reasons.push(`到期日为「${exactHoliday.name}」调休补班日（按工作日计）`);
      }
    }
  } else if (weekday === 0 || weekday === 6) {
    level = "unsuitable";
    reasons.push(`到期日落在${weekdayLabel}`);
  }

  // Check surrounding buffer days around statutory off-days
  if (level !== "unsuitable") {
    const before = Math.max(0, settings.holiday_buffer_before);
    const after = Math.max(0, settings.holiday_buffer_after);

    for (let offset = 1; offset <= before; offset++) {
      const checkDate = addDaysToDateStr(expiryDate, offset);
      const h = holidays.get(checkDate);
      if (h && h.isOffDay) {
        level = "caution";
        holidayName = holidayName || h.name;
        reasons.push(`到期日在「${h.name}」假期前 ${offset} 天，建议确认假期范围`);
        break;
      }
    }

    for (let offset = 1; offset <= after; offset++) {
      const checkDate = addDaysToDateStr(expiryDate, -offset);
      const h = holidays.get(checkDate);
      if (h && h.isOffDay) {
        level = "caution";
        holidayName = holidayName || h.name;
        reasons.push(`到期日在「${h.name}」假期后 ${offset} 天，建议确认假期范围`);
        break;
      }
    }
  }

  if (
    settings.daily_expiry_limit > 0 &&
    existingCount >= settings.daily_expiry_limit
  ) {
    if (level === "suitable") level = "caution";
    reasons.push(
      `到期日已有 ${existingCount} 棵到期（达到单日上限 ${settings.daily_expiry_limit}）`
    );
  }

  if (reasons.length === 0) {
    reasons.push(`到期日为${weekdayLabel}（正常工作日），适宜种菜`);
  }

  return {
    plant_date: plantDateStr,
    expiry_date: expiryDate,
    expiry_weekday: weekday,
    expiry_weekday_label: weekdayLabel,
    level,
    reasons,
    existing_expiry_count: existingCount,
    holiday_name: holidayName,
    is_makeup_workday: isMakeupWorkday,
  };
}

export interface PlanGenerationResult {
  range_type: PlanRangeType;
  start_date: string;
  end_date: string;
  affected_months: string[];
  slots: PlantingSlot[];
}

export function generatePlanSlotsForRange(
  db: Database,
  options: {
    rangeType: PlanRangeType;
    baseMonth?: string;
    targetCount: number;
    fromTodayOnly?: boolean;
    mode?: CycleMode;
  }
): PlanGenerationResult {
  const settings = getSettings(db);
  const holidays = getHolidayMap(db);
  const expiryCounts = getActiveExpiryCountsByDate(db);
  const mode = options.mode || settings.default_cycle_mode;
  const today = formatNowInTimezone(settings.timezone).date;
  const baseMonth = options.baseMonth || today.slice(0, 7);

  let startDate = "";
  let endDate = "";

  if (options.rangeType === "next_30d") {
    startDate = today;
    endDate = addDaysToDateStr(today, 29);
  } else if (options.rangeType === "next_month") {
    const [y, m] = baseMonth.split("-").map(Number);
    const nextY = m === 12 ? y + 1 : y;
    const nextM = m === 12 ? 1 : m + 1;
    const total = daysInMonth(nextY, nextM);
    startDate = `${nextY}-${pad2(nextM)}-01`;
    endDate = `${nextY}-${pad2(nextM)}-${pad2(total)}`;
  } else {
    const [y, m] = baseMonth.split("-").map(Number);
    const total = daysInMonth(y, m);
    startDate = `${y}-${pad2(m)}-01`;
    endDate = `${y}-${pad2(m)}-${pad2(total)}`;
    if (options.fromTodayOnly && today >= startDate && today <= endDate) {
      startDate = today;
    }
  }

  const affectedMonthSet = new Set<string>();
  const dates: string[] = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    dates.push(cursor);
    affectedMonthSet.add(cursor.slice(0, 7));
    cursor = addDaysToDateStr(cursor, 1);
  }
  const affectedMonths = Array.from(affectedMonthSet).sort();

  const plantedCounts = new Map<string, number>();
  for (const ym of affectedMonths) {
    const map = getPlantedCountsByDate(db, ym);
    for (const [k, v] of map.entries()) plantedCounts.set(k, v);
  }

  const candidates: {
    date: string;
    eval: SuitabilityEvaluation;
    planned: number;
    actual: number;
  }[] = [];

  for (const dateStr of dates) {
    const evaluation = evaluatePlantingDate(
      dateStr,
      mode,
      holidays,
      expiryCounts,
      settings
    );
    candidates.push({
      date: dateStr,
      eval: evaluation,
      planned: 0,
      actual: plantedCounts.get(dateStr) || 0,
    });
  }

  const greenDays = candidates.filter((c) => c.eval.level === "suitable");
  const yellowDays = candidates.filter((c) => c.eval.level === "caution");
  const pool =
    greenDays.length > 0 ? greenDays : yellowDays.length > 0 ? yellowDays : [];

  const remaining = Math.max(0, Math.floor(options.targetCount));
  for (let i = 0; i < remaining; i++) {
    if (pool.length === 0) break;
    let best = pool[0];
    let bestScore = best.eval.existing_expiry_count + best.planned;
    for (const item of pool) {
      const score = item.eval.existing_expiry_count + item.planned;
      if (score < bestScore) {
        best = item;
        bestScore = score;
      }
    }
    best.planned += 1;
  }

  const slots: PlantingSlot[] = candidates
    .filter((c) => c.planned > 0)
    .map((c) => ({
      plan_month: c.date.slice(0, 7),
      slot_date: c.date,
      planned_count: c.planned,
      actual_count: c.actual,
      suitability: c.eval,
      is_manual: 0,
    }));

  return {
    range_type: options.rangeType,
    start_date: startDate,
    end_date: endDate,
    affected_months: affectedMonths,
    slots,
  };
}

export function generateMonthlyPlanSlots(
  db: Database,
  planMonth: string,
  targetCount: number,
  options?: { fromTodayOnly?: boolean; mode?: CycleMode }
): PlantingSlot[] {
  return generatePlanSlotsForRange(db, {
    rangeType: "current_month",
    baseMonth: planMonth,
    targetCount,
    fromTodayOnly: options?.fromTodayOnly,
    mode: options?.mode,
  }).slots;
}

export async function syncHolidaysOnline(
  db: Database,
  years: number[]
): Promise<{ syncedYears: number[]; totalEntries: number; errors: string[] }> {
  const settings = getSettings(db);
  const template =
    settings.holiday_source_url ||
    "https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/{year}.json";
  const syncedYears: number[] = [];
  const errors: string[] = [];
  let totalEntries = 0;

  const upsert = db.prepare(
    `INSERT INTO holidays (date, name, is_off_day) VALUES (?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET name = excluded.name, is_off_day = excluded.is_off_day`
  );

  for (const year of years) {
    const url = template.replace("{year}", String(year));
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (compatible; VeggieManager/1.0)",
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        errors.push(`${year}年拉取失败: HTTP ${res.status}`);
        continue;
      }
      const data = (await res.json()) as {
        days?: { date: string; name: string; isOffDay: boolean }[];
      };
      if (!Array.isArray(data.days)) {
        errors.push(`${year}年数据格式无效`);
        continue;
      }
      const tx = db.transaction(
        (items: { date: string; name: string; isOffDay: boolean }[]) => {
          for (const item of items) {
            upsert.run(item.date, item.name, item.isOffDay ? 1 : 0);
          }
        }
      );
      tx(data.days);
      syncedYears.push(year);
      totalEntries += data.days.length;
    } catch (err) {
      errors.push(
        `${year}年拉取异常: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (syncedYears.length > 0) {
    updateSettings(db, {
      holiday_last_sync: formatNowInTimezone(settings.timezone).dateTime,
    });
  }

  return { syncedYears, totalEntries, errors };
}
