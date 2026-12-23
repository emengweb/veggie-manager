import type { Database } from "bun:sqlite";
import { addDaysToDateStr, formatNowInTimezone, pad2 } from "./calendar";
import { getSettings } from "./db";

export interface PeriodSummary {
  from: string;
  to: string;
  cost: number;
  revenue: number;
  net: number;
  planted_count: number;
  sold_count: number;
}

export interface TrendPoint {
  label: string;
  cost: number;
  revenue: number;
  net: number;
  planted_count: number;
  sold_count: number;
}

export interface TagBreakdown {
  tag: string;
  color: string;
  cost: number;
  revenue: number;
  net: number;
  count: number;
}

interface RawCycleRow {
  id: number;
  planted_date: string;
  sold_date: string | null;
  cost: number;
  is_sold: number;
  sale_price: number | null;
  status: string;
  tag_names: string | null;
  tag_colors: string | null;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function loadFinanceRows(db: Database, excludeSelfUse: boolean): RawCycleRow[] {
  const rows = db
    .prepare(
      `SELECT c.id,
              substr(c.planted_at, 1, 10) as planted_date,
              CASE WHEN c.sold_at IS NOT NULL THEN substr(c.sold_at, 1, 10) ELSE substr(c.planted_at, 1, 10) END as sold_date,
              c.cost,
              c.is_sold,
              c.sale_price,
              c.status,
              GROUP_CONCAT(t.name, '||') as tag_names,
              GROUP_CONCAT(t.color, '||') as tag_colors
       FROM cycles c
       LEFT JOIN cycle_tags ct ON ct.cycle_id = c.id
       LEFT JOIN tags t ON t.id = ct.tag_id
       WHERE c.status != 'cancelled'
       GROUP BY c.id`
    )
    .all() as RawCycleRow[];

  if (!excludeSelfUse) return rows;
  return rows.filter((r) => {
    if (!r.tag_names) return true;
    const tags = r.tag_names.split("||");
    return !tags.includes("自用");
  });
}

export function computeRangeSummary(
  rows: RawCycleRow[],
  from: string,
  to: string
): PeriodSummary {
  let cost = 0;
  let revenue = 0;
  let plantedCount = 0;
  let soldCount = 0;

  for (const r of rows) {
    if (r.planted_date >= from && r.planted_date <= to) {
      cost += Number(r.cost) || 0;
      plantedCount += 1;
    }
    if (
      r.is_sold === 1 &&
      r.sold_date &&
      r.sold_date >= from &&
      r.sold_date <= to
    ) {
      revenue += Number(r.sale_price) || 0;
      soldCount += 1;
    }
  }

  return {
    from,
    to,
    cost: round2(cost),
    revenue: round2(revenue),
    net: round2(revenue - cost),
    planted_count: plantedCount,
    sold_count: soldCount,
  };
}

export function getDashboardFinance(db: Database, excludeSelfUse = false) {
  const settings = getSettings(db);
  const today = formatNowInTimezone(settings.timezone).date;
  const rows = loadFinanceRows(db, excludeSelfUse);

  const last7From = addDaysToDateStr(today, -6);
  const last30From = addDaysToDateStr(today, -29);

  return {
    currency_symbol: settings.currency_symbol,
    today,
    last_7d: computeRangeSummary(rows, last7From, today),
    last_30d: computeRangeSummary(rows, last30From, today),
  };
}

export function getFullAnalytics(
  db: Database,
  params: {
    from?: string;
    to?: string;
    year?: number;
    excludeSelfUse?: boolean;
  }
) {
  const settings = getSettings(db);
  const today = formatNowInTimezone(settings.timezone).date;
  const excludeSelfUse = Boolean(params.excludeSelfUse);
  const rows = loadFinanceRows(db, excludeSelfUse);

  const to = params.to || today;
  const from = params.from || addDaysToDateStr(to, -59);
  const summary = computeRangeSummary(rows, from, to);

  // Build daily or monthly trend inside [from, to]
  const startDt = new Date(`${from}T00:00:00Z`);
  const endDt = new Date(`${to}T00:00:00Z`);
  const spanDays = Math.max(
    1,
    Math.round((endDt.getTime() - startDt.getTime()) / 86400000) + 1
  );

  const trend: TrendPoint[] = [];
  if (spanDays <= 92) {
    const bucket = new Map<string, TrendPoint>();
    for (let i = 0; i < spanDays; i++) {
      const d = addDaysToDateStr(from, i);
      bucket.set(d, {
        label: d.slice(5),
        cost: 0,
        revenue: 0,
        net: 0,
        planted_count: 0,
        sold_count: 0,
      });
    }
    for (const r of rows) {
      const p = bucket.get(r.planted_date);
      if (p) {
        p.cost += Number(r.cost) || 0;
        p.planted_count += 1;
      }
      if (r.is_sold === 1 && r.sold_date) {
        const s = bucket.get(r.sold_date);
        if (s) {
          s.revenue += Number(r.sale_price) || 0;
          s.sold_count += 1;
        }
      }
    }
    for (const item of bucket.values()) {
      item.cost = round2(item.cost);
      item.revenue = round2(item.revenue);
      item.net = round2(item.revenue - item.cost);
      trend.push(item);
    }
  } else {
    const bucket = new Map<string, TrendPoint>();
    let curY = startDt.getUTCFullYear();
    let curM = startDt.getUTCMonth() + 1;
    const endY = endDt.getUTCFullYear();
    const endM = endDt.getUTCMonth() + 1;
    while (curY < endY || (curY === endY && curM <= endM)) {
      const ym = `${curY}-${pad2(curM)}`;
      bucket.set(ym, {
        label: ym,
        cost: 0,
        revenue: 0,
        net: 0,
        planted_count: 0,
        sold_count: 0,
      });
      curM += 1;
      if (curM > 12) {
        curM = 1;
        curY += 1;
      }
    }
    for (const r of rows) {
      if (r.planted_date >= from && r.planted_date <= to) {
        const p = bucket.get(r.planted_date.slice(0, 7));
        if (p) {
          p.cost += Number(r.cost) || 0;
          p.planted_count += 1;
        }
      }
      if (
        r.is_sold === 1 &&
        r.sold_date &&
        r.sold_date >= from &&
        r.sold_date <= to
      ) {
        const s = bucket.get(r.sold_date.slice(0, 7));
        if (s) {
          s.revenue += Number(r.sale_price) || 0;
          s.sold_count += 1;
        }
      }
    }
    for (const item of bucket.values()) {
      item.cost = round2(item.cost);
      item.revenue = round2(item.revenue);
      item.net = round2(item.revenue - item.cost);
      trend.push(item);
    }
  }

  // Bimonthly (双月周期) breakdown for target year
  const targetYear = params.year || Number(to.slice(0, 4));
  const bimonthly: (PeriodSummary & { label: string })[] = [];
  for (let startM = 1; startM <= 11; startM += 2) {
    const endM = startM + 1;
    const bFrom = `${targetYear}-${pad2(startM)}-01`;
    const lastDay = new Date(Date.UTC(targetYear, endM, 0)).getUTCDate();
    const bTo = `${targetYear}-${pad2(endM)}-${pad2(lastDay)}`;
    const sum = computeRangeSummary(rows, bFrom, bTo);
    bimonthly.push({
      label: `${pad2(startM)}-${pad2(endM)}月`,
      ...sum,
    });
  }

  // Tag breakdown inside [from, to]
  const tagMap = new Map<string, TagBreakdown>();
  for (const r of rows) {
    const inPlanted = r.planted_date >= from && r.planted_date <= to;
    const inSold =
      r.is_sold === 1 &&
      Boolean(r.sold_date) &&
      r.sold_date! >= from &&
      r.sold_date! <= to;
    if (!inPlanted && !inSold) continue;

    const names = r.tag_names ? r.tag_names.split("||") : ["未分类"];
    const colors = r.tag_colors ? r.tag_colors.split("||") : ["#64748b"];
    // Attribute to primary tag to avoid double-counting totals
    const primaryTag = names[0] || "未分类";
    const primaryColor = colors[0] || "#64748b";
    const entry = tagMap.get(primaryTag) || {
      tag: primaryTag,
      color: primaryColor,
      cost: 0,
      revenue: 0,
      net: 0,
      count: 0,
    };
    if (inPlanted) {
      entry.cost += Number(r.cost) || 0;
      entry.count += 1;
    }
    if (inSold) {
      entry.revenue += Number(r.sale_price) || 0;
    }
    tagMap.set(primaryTag, entry);
  }

  const tag_breakdown: TagBreakdown[] = [];
  for (const t of tagMap.values()) {
    t.cost = round2(t.cost);
    t.revenue = round2(t.revenue);
    t.net = round2(t.revenue - t.cost);
    tag_breakdown.push(t);
  }
  tag_breakdown.sort((a, b) => b.cost + b.revenue - (a.cost + a.revenue));

  return {
    currency_symbol: settings.currency_symbol,
    exclude_self_use: excludeSelfUse,
    year: targetYear,
    summary,
    trend,
    bimonthly,
    tag_breakdown,
  };
}
