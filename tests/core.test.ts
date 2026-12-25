import { describe, expect, test } from "bun:test";
import { createDatabase, getHolidayMap, getSettings } from "../src/server/db";
import {
  calculateExpiresAt,
  evaluatePlantingDate,
  generateMonthlyPlanSlots,
  generatePlanSlotsForRange,
} from "../src/server/calendar";
import { createApp } from "../src/server/app";
import { extractOtpFromJsonPayload, extractVerificationCode, parseMailboxCredentialLine, stripHtml } from "../src/server/mail";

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


  test("supports current_month, next_30d, and next_month plan ranges", () => {
    const db = createDatabase(":memory:");
    const nextMonthPlan = generatePlanSlotsForRange(db, {
      rangeType: "next_month",
      baseMonth: "2027-02",
      targetCount: 8,
    });
    expect(nextMonthPlan.start_date).toBe("2027-03-01");
    expect(nextMonthPlan.end_date).toBe("2027-03-31");
    expect(nextMonthPlan.affected_months).toEqual(["2027-03"]);
    expect(
      nextMonthPlan.slots.reduce((acc, item) => acc + item.planned_count, 0)
    ).toBe(8);
    for (const slot of nextMonthPlan.slots) {
      expect(slot.plan_month).toBe("2027-03");
      expect(slot.suitability?.level).not.toBe("unsuitable");
    }

    const rolling30 = generatePlanSlotsForRange(db, {
      rangeType: "next_30d",
      targetCount: 12,
    });
    expect(
      rolling30.slots.reduce((acc, item) => acc + item.planned_count, 0)
    ).toBe(12);
    for (const slot of rolling30.slots) {
      expect(slot.slot_date >= rolling30.start_date).toBe(true);
      expect(slot.slot_date <= rolling30.end_date).toBe(true);
      expect(slot.suitability?.level).not.toBe("unsuitable");
    }
  });


  test("never schedules planting slots on weekends or statutory holidays and spreads slots evenly", () => {
    const db = createDatabase(":memory:");
    const holidays = getHolidayMap(db);
    // 2027-03 has plenty of green workdays; request 6 slots and verify even spacing & zero weekend/holiday planting
    const res = generatePlanSlotsForRange(db, {
      rangeType: "current_month",
      baseMonth: "2027-03",
      targetCount: 6,
      fromTodayOnly: false,
    });
    expect(res.slots.length).toBe(6);
    for (const slot of res.slots) {
      expect(slot.planned_count).toBe(1);
      const wd = new Date(`${slot.slot_date}T00:00:00Z`).getUTCDay();
      const h = holidays.get(slot.slot_date);
      expect(h?.isOffDay).not.toBe(true);
      if (!h) {
        expect(wd).not.toBe(0);
        expect(wd).not.toBe(6);
      }
      expect(slot.suitability?.level).not.toBe("unsuitable");
    }
    // Check that slots span across the month (not clustered in first week)
    const firstDay = Number(res.slots[0].slot_date.slice(8, 10));
    const lastDay = Number(res.slots[res.slots.length - 1].slot_date.slice(8, 10));
    expect(lastDay - firstDay).toBeGreaterThanOrEqual(15);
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

    // Plan clear scopes: from_today, month, all
    await app.request("/api/plans/slot", {
      method: "PUT",
      headers: authedHeaders,
      body: JSON.stringify({ slot_date: "2020-01-10", planned_count: 2 }),
    });
    await app.request("/api/plans/slot", {
      method: "PUT",
      headers: authedHeaders,
      body: JSON.stringify({ slot_date: "2099-05-10", planned_count: 3 }),
    });
    await app.request("/api/plans/slot", {
      method: "PUT",
      headers: authedHeaders,
      body: JSON.stringify({ slot_date: "2099-06-10", planned_count: 4 }),
    });

    // Clear specific month (2099-05)
    const clearMonthRes = await app.request("/api/plans/clear", {
      method: "POST",
      headers: authedHeaders,
      body: JSON.stringify({ scope: "month", month: "2099-05" }),
    });
    expect(clearMonthRes.status).toBe(200);
    expect(((await clearMonthRes.json()) as { deleted_count: number }).deleted_count).toBe(1);

    // Clear from_today (removes 2099-06, keeps 2020-01)
    const clearTodayRes = await app.request("/api/plans/clear", {
      method: "POST",
      headers: authedHeaders,
      body: JSON.stringify({ scope: "from_today" }),
    });
    expect(clearTodayRes.status).toBe(200);
    expect(((await clearTodayRes.json()) as { deleted_count: number }).deleted_count).toBe(1);

    // Clear all (removes remaining 2020-01)
    const clearAllRes = await app.request("/api/plans/clear", {
      method: "POST",
      headers: authedHeaders,
      body: JSON.stringify({ scope: "all" }),
    });
    expect(clearAllRes.status).toBe(200);
    expect(((await clearAllRes.json()) as { deleted_count: number }).deleted_count).toBe(1);

    // Quick links CRUD with custom tags
    const qlCreateRes = await app.request("/api/quick-links", {
      method: "POST",
      headers: authedHeaders,
      body: JSON.stringify({
        title: "ChatGPT 控制台",
        url: "chatgpt.com",
        tags: ["平台", "工具", "平台"],
        notes: "日常管理入口",
      }),
    });
    expect(qlCreateRes.status).toBe(201);
    const qlCreated = (
      (await qlCreateRes.json()) as {
        link: { id: number; title: string; url: string; tags: string[] };
      }
    ).link;
    expect(qlCreated.url).toBe("https://chatgpt.com/");
    expect(qlCreated.tags).toEqual(["平台", "工具"]);

    const qlUpdateRes = await app.request(`/api/quick-links/${qlCreated.id}`, {
      method: "PUT",
      headers: authedHeaders,
      body: JSON.stringify({
        title: "ChatGPT Business",
        tags: ["平台", "高频"],
      }),
    });
    expect(qlUpdateRes.status).toBe(200);
    const qlUpdated = (
      (await qlUpdateRes.json()) as {
        link: { title: string; tags: string[] };
      }
    ).link;
    expect(qlUpdated.title).toBe("ChatGPT Business");
    expect(qlUpdated.tags).toEqual(["平台", "高频"]);

    const qlListRes = await app.request("/api/quick-links", {
      headers: authedHeaders,
    });
    const qlListJson = (await qlListRes.json()) as {
      links: { id: number }[];
      all_tags: string[];
    };
    expect(qlListJson.links.length).toBe(1);
    expect(qlListJson.all_tags).toEqual(["平台", "高频"]);

    // Reject unsafe URL scheme
    const qlBadRes = await app.request("/api/quick-links", {
      method: "POST",
      headers: authedHeaders,
      body: JSON.stringify({ title: "Bad", url: "javascript:alert(1)" }),
    });
    expect(qlBadRes.status).toBe(400);

    const qlDelRes = await app.request(`/api/quick-links/${qlCreated.id}`, {
      method: "DELETE",
      headers: authedHeaders,
    });
    expect(qlDelRes.status).toBe(200);

    // Optional account_name + multiple per-email mailbox configs
    const multiAccRes = await app.request("/api/accounts", {
      method: "POST",
      headers: authedHeaders,
      body: JSON.stringify({
        code: "#088",
        account_name: "",
        mailboxes: [
          {
            label: "母号",
            email: "mother@example.com",
            email_type: "Outlook",
            mailbox_mode: "custom_url",
            mailbox_config: JSON.stringify({ url: "https://mail.example.com/mother" }),
          },
          {
            label: "子号1",
            email: "sub1@example.com",
            email_type: "CFWorker",
            mailbox_mode: "cfworker",
            mailbox_config: JSON.stringify({ base_url: "https://cf.example.com", token: "tok1" }),
          },
        ],
      }),
    });
    expect(multiAccRes.status).toBe(201);
    const multiAcc = (
      (await multiAccRes.json()) as {
        account: {
          id: number;
          code: string;
          account_name: string;
          email: string;
          mailboxes: { id: number; label: string; email: string; mailbox_mode: string }[];
        };
      }
    ).account;
    expect(multiAcc.code).toBe("#088");
    expect(multiAcc.account_name).toBe("");
    expect(multiAcc.email).toBe("mother@example.com");
    expect(multiAcc.mailboxes.length).toBe(2);
    expect(multiAcc.mailboxes[0].label).toBe("母号");
    expect(multiAcc.mailboxes[1].label).toBe("子号1");
    expect(multiAcc.mailboxes[1].mailbox_mode).toBe("cfworker");

    // Search by sub-mailbox label & email
    const searchSubRes = await app.request(
      `/api/accounts?q=${encodeURIComponent("子号1")}`,
      { headers: authedHeaders }
    );
    const searchSubJson = (await searchSubRes.json()) as {
      accounts: { id: number; mailboxes: { email: string }[] }[];
    };
    expect(searchSubJson.accounts.length).toBe(1);
    expect(searchSubJson.accounts[0].id).toBe(multiAcc.id);

    // Update mailboxes on existing account
    const updMultiRes = await app.request(`/api/accounts/${multiAcc.id}`, {
      method: "PUT",
      headers: authedHeaders,
      body: JSON.stringify({
        code: "#088",
        account_name: "",
        mailboxes: [
          {
            label: "母号",
            email: "mother@example.com",
            mailbox_mode: "custom_url",
            mailbox_config: JSON.stringify({ url: "https://mail.example.com/mother" }),
          },
          {
            label: "子号2",
            email: "sub2@example.com",
            mailbox_mode: "remail",
            mailbox_config: JSON.stringify({ service_token: "st-2" }),
          },
        ],
      }),
    });
    expect(updMultiRes.status).toBe(200);
    const updMulti = (
      (await updMultiRes.json()) as {
        account: { mailboxes: { label: string; email: string; mailbox_mode: string }[] };
      }
    ).account;
    expect(updMulti.mailboxes.length).toBe(2);
    expect(updMulti.mailboxes[1].label).toBe("子号2");
    expect(updMulti.mailboxes[1].mailbox_mode).toBe("remail");

    // Quick-create account inside POST /api/cycles with empty account_name & multiple mailboxes
    const quickCycleRes = await app.request("/api/cycles", {
      method: "POST",
      headers: authedHeaders,
      body: JSON.stringify({
        account_code: "#099",
        account_name: "",
        mailboxes: [
          { label: "母号", email: "quick-m@example.com", mailbox_mode: "none" },
          {
            label: "子号1",
            email: "quick-s1@example.com",
            mailbox_mode: "custom_url",
            mailbox_config: JSON.stringify({ url: "https://mail.example.com/q1" }),
          },
        ],
        planted_at: "2026-12-22 10:00",
        cost: 20,
      }),
    });
    expect(quickCycleRes.status).toBe(201);
    const qAccRes = await app.request(
      `/api/accounts?q=${encodeURIComponent("quick-s1@example.com")}`,
      { headers: authedHeaders }
    );
    const qAccJson = (await qAccRes.json()) as {
      accounts: { code: string; account_name: string; mailboxes: { label: string }[] }[];
    };
    expect(qAccJson.accounts.length).toBe(1);
    expect(qAccJson.accounts[0].code).toBe("#099");
    expect(qAccJson.accounts[0].account_name).toBe("");
    expect(qAccJson.accounts[0].mailboxes.length).toBe(2);

    // GET /api/cycles returns account_mailboxes & supports searching by mailbox label/email
    const quickCycle = (
      (await quickCycleRes.json()) as {
        cycle: { id: number; account_mailboxes: { label: string; email: string }[] };
      }
    ).cycle;
    expect(quickCycle.account_mailboxes.length).toBe(2);
    expect(quickCycle.account_mailboxes[1].label).toBe("子号1");

    const searchCycleRes = await app.request(
      `/api/cycles?status=all&q=${encodeURIComponent("quick-s1@example.com")}`,
      { headers: authedHeaders }
    );
    const searchCycleJson = (await searchCycleRes.json()) as {
      cycles: { id: number; account_mailboxes: { label: string; email: string }[] }[];
    };
    expect(searchCycleJson.cycles.length).toBe(1);
    expect(searchCycleJson.cycles[0].id).toBe(quickCycle.id);

    // PUT /api/cycles/:id can edit linked account mailboxes & optional account_name
    const editCycleMbRes = await app.request(`/api/cycles/${quickCycle.id}`, {
      method: "PUT",
      headers: authedHeaders,
      body: JSON.stringify({
        account_name: "快速备注名",
        mailboxes: [
          { label: "母号", email: "quick-m@example.com", mailbox_mode: "none" },
          {
            label: "子号3",
            email: "quick-s3@example.com",
            mailbox_mode: "custom_url",
            mailbox_config: JSON.stringify({ url: "https://mail.example.com/q3" }),
          },
        ],
      }),
    });
    expect(editCycleMbRes.status).toBe(200);
    const editedCycle = (
      (await editCycleMbRes.json()) as {
        cycle: {
          account_name: string;
          account_mailboxes: { label: string; email: string; mailbox_mode: string }[];
        };
      }
    ).cycle;
    expect(editedCycle.account_name).toBe("快速备注名");
    expect(editedCycle.account_mailboxes.length).toBe(2);
    expect(editedCycle.account_mailboxes[1].label).toBe("子号3");
    expect(editedCycle.account_mailboxes[1].email).toBe("quick-s3@example.com");
  });
});

describe("Read-only Mailbox Helpers", () => {
  test("extracts 6-digit verification codes and strips HTML cleanly", () => {
    expect(extractVerificationCode("Your verification code is 482910.")).toBe("482910");
    expect(extractVerificationCode("您的验证码：739201，5分钟内有效")).toBe("739201");
    expect(extractVerificationCode("No numbers here")).toBeUndefined();
    expect(stripHtml("<div><p>Hello&nbsp;<b>World</b></p></div>")).toBe("Hello World");
  });

  test("parses Outlook OAuth & iCloud URL credential lines and extracts JSON OTPs safely", () => {
    // 4-part Outlook OAuth with swapped GUID/refresh_token positions
    const swapped = parseMailboxCredentialLine(
      "user@outlook.com----pass123----M.C519_BL2.token_value----9e5f94bc-e8a4-4e73-b8be-63364c29d753"
    );
    expect(swapped?.mailbox_mode).toBe("graph_oauth");
    expect(swapped?.email).toBe("user@outlook.com");
    expect(swapped?.mailbox_config.client_id).toBe("9e5f94bc-e8a4-4e73-b8be-63364c29d753");
    expect(swapped?.mailbox_config.refresh_token).toBe("M.C519_BL2.token_value");

    // 3-part Outlook OAuth fallback client_id
    const threePart = parseMailboxCredentialLine("foo@hotmail.com---pwd---M.C123_refresh");
    expect(threePart?.mailbox_mode).toBe("graph_oauth");
    expect(threePart?.mailbox_config.refresh_token).toBe("M.C123_refresh");

    // iCloud URL line drops trailing fields cleanly
    const icloud = parseMailboxCredentialLine(
      "demo@icloud.com----https://mail.example.com/inbox?auth=abc----extra----2fa"
    );
    expect(icloud?.mailbox_mode).toBe("icloud_url");
    expect(icloud?.email).toBe("demo@icloud.com");
    expect(icloud?.mailbox_config.receive_url).toBe("https://mail.example.com/inbox?auth=abc");

    // JSON OTP extraction ignores id and no_code
    expect(extractOtpFromJsonPayload({ id: 123456, code: "no_code" })).toBeUndefined();
    expect(extractOtpFromJsonPayload({ data: { verification_code: "829401" } })).toBe("829401");
  });
});
