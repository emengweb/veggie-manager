import { describe, expect, test } from "bun:test";
import { createDatabase, getHolidayMap, getSettings } from "../src/server/db";
import {
  calculateExpiresAt,
  evaluatePlantingDate,
  generateMonthlyPlanSlots,
} from "../src/server/calendar";
import { createApp } from "../src/server/app";

describe("Calendar & Suitability Engine", () => {
  test("calculates next-month anchor precise to the minute with end-of-month clamping", () => {
    expect(calculateExpiresAt("2026-12-23 22:15", "monthly_anchor")).toBe(
      "2027-01-23 22:15"
    );
    expect(calculateExpiresAt("2026-01-31 09:45", "monthly_anchor")).toBe(
      "2026-02-28 09:45"
    );
    expect(calculateExpiresAt("2026-03-01 08:05", "fixed_30d")).toBe(
      "2026-03-31 08:05"
    );
  });

  test("evaluates weekend, Chinese statutory holiday, and holiday buffer days", () => {
    const db = createDatabase(":memory:");
    const settings = getSettings(db);
    const holidays = getHolidayMap(db);
    const emptyCounts = new Map<string, number>();

    // 2026-12-23 -> expires 2027-01-23 (Saturday) => unsuitable
    const weekendEval = evaluatePlantingDate(
      "2026-12-23",
      "monthly_anchor",
      holidays,
      emptyCounts,
      settings
    );
    expect(weekendEval.expiry_date).toBe("2027-01-23");
    expect(weekendEval.level).toBe("unsuitable");

    // 2027-01-05 -> expires 2027-02-05 (Spring Festival off-day) => unsuitable
    const holidayEval = evaluatePlantingDate(
      "2027-01-05",
      "monthly_anchor",
      holidays,
      emptyCounts,
      settings
    );
    expect(holidayEval.expiry_date).toBe("2027-02-05");
    expect(holidayEval.level).toBe("unsuitable");
    expect(holidayEval.holiday_name).toBe("春节");

    // 2027-01-04 -> expires 2027-02-04 (1 day before Spring Festival) => caution
    const bufferEval = evaluatePlantingDate(
      "2027-01-04",
      "monthly_anchor",
      holidays,
      emptyCounts,
      settings
    );
    expect(bufferEval.expiry_date).toBe("2027-02-04");
    expect(bufferEval.level).toBe("caution");

    // 2027-02-16 -> expires 2027-03-16 (Tuesday, normal workday) => suitable
    const normalEval = evaluatePlantingDate(
      "2027-02-16",
      "monthly_anchor",
      holidays,
      emptyCounts,
      settings
    );
    expect(normalEval.expiry_date).toBe("2027-03-16");
    expect(normalEval.level).toBe("suitable");
  });

  test("allocates monthly planting slots avoiding red days", () => {
    const db = createDatabase(":memory:");
    const slots = generateMonthlyPlanSlots(db, "2027-03", 10, {
      fromTodayOnly: false,
    });
    const totalPlanned = slots.reduce((sum, s) => sum + s.planned_count, 0);
    expect(totalPlanned).toBe(10);
    for (const s of slots) {
      expect(s.suitability?.level).not.toBe("unsuitable");
    }
  });
});

describe("API Integration (Auth, Accounts, Cycles, Renew, Sell, Finance)", () => {
  test("full lifecycle end-to-end", async () => {
    process.env.ADMIN_USERNAME = "admin";
    process.env.ADMIN_PASSWORD = "testpassword123";
    const db = createDatabase(":memory:");
    const app = createApp(db);

    // Unauthenticated request blocked
    const unauth = await app.request("/api/dashboard");
    expect(unauth.status).toBe(401);

    // Login
    const loginRes = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "testpassword123" }),
    });
    expect(loginRes.status).toBe(200);
    const setCookieHeader = loginRes.headers.get("set-cookie") || "";
    const cookiePair = setCookieHeader.split(";")[0];
    expect(cookiePair).toContain("vm_session=");

    const authedHeaders = {
      "Content-Type": "application/json",
      Cookie: cookiePair,
    };

    // Preset tag '自用' exists
    const tagsRes = await app.request("/api/tags", { headers: authedHeaders });
    const tagsJson = (await tagsRes.json()) as {
      tags: { id: number; name: string }[];
    };
    const selfUseTag = tagsJson.tags.find((t) => t.name === "自用");
    expect(selfUseTag).toBeDefined();

    // Batch import accounts with ---- delimiter
    const importRes = await app.request("/api/accounts/import", {
      method: "POST",
      headers: authedHeaders,
      body: JSON.stringify({
        text: "主力号A----a@example.com----Outlook----首批\n自用号B----b@example.com----Gmail----自用",
        dry_run: false,
      }),
    });
    const importJson = (await importRes.json()) as {
      created_count: number;
      created: { id: number; code: string; account_name: string }[];
    };
    expect(importJson.created_count).toBe(2);
    expect(importJson.created[0].code).toBe("#001");
    expect(importJson.created[1].code).toBe("#002");

    // Plant cycle 1 (commercial) and mark sold
    const c1Res = await app.request("/api/cycles", {
      method: "POST",
      headers: authedHeaders,
      body: JSON.stringify({
        account_id: importJson.created[0].id,
        planted_at: "2026-12-20 10:30",
        cost: 100,
        notes: "测试备注",
      }),
    });
    expect(c1Res.status).toBe(201);
    const c1 = ((await c1Res.json()) as { cycle: { id: number; expires_at: string } }).cycle;
    expect(c1.expires_at).toBe("2027-01-20 10:30");

    const sellRes = await app.request(`/api/cycles/${c1.id}/sell`, {
      method: "POST",
      headers: authedHeaders,
      body: JSON.stringify({ sale_price: 180, sold_at: "2026-12-21 15:00" }),
    });
    expect(sellRes.status).toBe(200);

    // Plant cycle 2 (tagged 自用)
    const c2Res = await app.request("/api/cycles", {
      method: "POST",
      headers: authedHeaders,
      body: JSON.stringify({
        account_id: importJson.created[1].id,
        planted_at: "2026-12-21 09:00",
        cost: 50,
        tag_ids: [selfUseTag!.id],
      }),
    });
    expect(c2Res.status).toBe(201);

    // One-click renew cycle 1 (+1 month, keeps minute)
    const renewRes = await app.request(`/api/cycles/${c1.id}/renew`, {
      method: "POST",
      headers: authedHeaders,
      body: JSON.stringify({ cost: 100 }),
    });
    expect(renewRes.status).toBe(200);
    const renewed = (
      (await renewRes.json()) as {
        cycle: { planted_at: string; expires_at: string };
      }
    ).cycle;
    expect(renewed.planted_at).toBe("2027-01-20 10:30");
    expect(renewed.expires_at).toBe("2027-02-20 10:30");

    // Analytics: include vs exclude 自用
    const incRes = await app.request(
      "/api/analytics?from=2026-12-01&to=2026-12-31&year=2026&exclude_self_use=false",
      { headers: authedHeaders }
    );
    const incJson = (await incRes.json()) as {
      summary: { cost: number; revenue: number; net: number };
      bimonthly: unknown[];
    };
    expect(incJson.summary.cost).toBe(150);
    expect(incJson.summary.revenue).toBe(180);
    expect(incJson.summary.net).toBe(30);
    expect(incJson.bimonthly.length).toBe(6);

    const excRes = await app.request(
      "/api/analytics?from=2026-12-01&to=2026-12-31&year=2026&exclude_self_use=true",
      { headers: authedHeaders }
    );
    const excJson = (await excRes.json()) as {
      summary: { cost: number; revenue: number; net: number };
    };
    expect(excJson.summary.cost).toBe(100);
    expect(excJson.summary.revenue).toBe(180);
    expect(excJson.summary.net).toBe(80);
  });
});
