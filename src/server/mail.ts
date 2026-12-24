import { ImapFlow } from "imapflow";
import type { Account, MailboxMode, MailMessage } from "./types";

const DEFAULT_MS_CLIENT_ID = "9e5f94bc-e8a4-4e73-b8be-63364c29d753";
const DEFAULT_REMAIL_BASE_URL = "https://remail.best";
const DEFAULT_SMAILR_BASE_URL = "https://smailr.com";

interface ImapConfig {
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  mailbox?: string;
  include_spam?: boolean;
}

interface GmailOAuthConfig {
  client_id?: string;
  client_secret?: string;
  refresh_token?: string;
  include_spam?: boolean;
}

interface GraphOAuthConfig {
  client_id?: string;
  refresh_token?: string;
  tenant?: string; // consumers | common
}

interface CfWorkerConfig {
  base_url?: string;
  auth_type?: "bearer" | "admin_auth" | "custom_auth";
  token?: string;
  address?: string;
}

interface ICloudUrlConfig {
  receive_url?: string;
}

interface ReMailConfig {
  base_url?: string;
  service_token?: string;
  address?: string;
}

interface SmailrConfig {
  base_url?: string;
  api_key?: string;
  mailbox_id?: string;
  address?: string;
}

interface HttpJsonConfig {
  url?: string;
  token?: string;
  header_name?: string;
}

export interface FetchMessagesOptions {
  limit?: number;
  onConfigUpdate?: (updatedConfig: Record<string, unknown>) => void;
}

export interface ParsedCredentialLine {
  mailbox_mode: MailboxMode;
  email: string;
  email_type: string;
  mailbox_config: Record<string, unknown>;
}

const API_OTP_KEYS = [
  "verification_code",
  "verificationcode",
  "verify_code",
  "verifycode",
  "mail_code",
  "mailcode",
  "otp",
  "one_time_code",
  "onetimecode",
  "code",
];

const API_IGNORED_KEYS = new Set([
  "email",
  "mail",
  "url",
  "api_url",
  "password",
  "pass",
  "token",
  "status",
  "status_code",
  "timestamp",
  "created_at",
  "updated_at",
  "id",
]);

export function stripHtml(input: string): string {
  return input
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractVerificationCode(text: string): string | undefined {
  if (!text) return undefined;
  const contextual =
    /(?:code|otp|verification|verify|passcode|login\s+code|temporary\s+code|验证码|校验码|动态码)[^\d]{0,24}(\d{5,8})\b/i.exec(
      text
    );
  if (contextual) return contextual[1];
  const standalone = /(?<!\d)(\d{6})(?!\d)/.exec(text);
  return standalone ? standalone[1] : undefined;
}

export function extractOtpFromJsonPayload(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const hit = extractOtpFromJsonPayload(item);
      if (hit) return hit;
    }
    return undefined;
  }
  const obj = payload as Record<string, unknown>;
  for (const key of API_OTP_KEYS) {
    const val = obj[key];
    if (typeof val === "string" || typeof val === "number") {
      const m = /^\s*(\d{5,8})\s*$/.exec(String(val));
      if (m) return m[1];
    }
  }
  for (const [k, v] of Object.entries(obj)) {
    if (API_IGNORED_KEYS.has(k.toLowerCase())) continue;
    if (v && typeof v === "object") {
      const hit = extractOtpFromJsonPayload(v);
      if (hit) return hit;
    }
  }
  return undefined;
}

function looksLikeGuid(value: string): boolean {
  return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
    value.trim()
  );
}

/**
 * Parse common one-line mailbox credential strings into structured read-only config:
 * - iCloud forwarding URL: email----https://... (drops trailing fields)
 * - Outlook/Hotmail OAuth2 (4-part): email----password----clientId----refreshToken (auto-fixes GUID order)
 * - Outlook/Hotmail OAuth2 (3-part): email---password---refreshToken (uses default clientId)
 */
export function parseMailboxCredentialLine(
  line: string
): ParsedCredentialLine | null {
  const value = (line || "").trim().replace(/^\ufeff/, "");
  if (!value || value.startsWith("#")) return null;

  // Check iCloud URL line: email----https://...
  for (const delim of ["----", "---"]) {
    const sep = value.indexOf(delim);
    if (sep <= 0) continue;
    const candidateEmail = value.slice(0, sep).trim().toLowerCase();
    const rest = value.slice(sep + delim.length);
    const nextSep = rest.indexOf(delim);
    const candidateUrl = (nextSep >= 0 ? rest.slice(0, nextSep) : rest).trim();
    const at = candidateEmail.lastIndexOf("@");
    if (at > 0 && at < candidateEmail.length - 1 && !candidateEmail.includes(" ")) {
      if (/^https?:\/\//i.test(candidateUrl)) {
        try {
          new URL(candidateUrl);
          return {
            mailbox_mode: "icloud_url",
            email: candidateEmail,
            email_type: "iCloud URL",
            mailbox_config: { receive_url: candidateUrl },
          };
        } catch {
          // Not a valid URL, continue
        }
      }
    }
  }

  // Check 4-part Outlook/Graph OAuth line: email----password----clientId----refreshToken
  if (value.includes("----")) {
    const parts = value.split("----").map((p) => p.trim());
    if (parts.length >= 4 && parts[0].includes("@")) {
      const email = parts[0];
      const p2 = parts[2];
      const p3 = parts.slice(3).join("----").trim();
      const clientId = looksLikeGuid(p2) || !looksLikeGuid(p3) ? p2 : p3;
      const refreshToken = looksLikeGuid(p2) || !looksLikeGuid(p3) ? p3 : p2;
      if (refreshToken) {
        return {
          mailbox_mode: "graph_oauth",
          email,
          email_type: "Outlook",
          mailbox_config: {
            client_id: clientId || DEFAULT_MS_CLIENT_ID,
            refresh_token: refreshToken,
            tenant: "consumers",
          },
        };
      }
    }
  }

  // Check 3-part Outlook/Graph OAuth line: email---password---refreshToken
  if (value.includes("---")) {
    const parts = value.split("---").map((p) => p.trim());
    if (parts.length >= 3 && parts[0].includes("@") && parts[2]) {
      return {
        mailbox_mode: "graph_oauth",
        email: parts[0],
        email_type: "Outlook",
        mailbox_config: {
          client_id: DEFAULT_MS_CLIENT_ID,
          refresh_token: parts[2],
          tenant: "consumers",
        },
      };
    }
  }

  return null;
}

export async function fetchAccountMessages(
  account: Account,
  limitOrOptions: number | FetchMessagesOptions = 20
): Promise<MailMessage[]> {
  if (account.mailbox_mode === "none") {
    return [];
  }

  const limit =
    typeof limitOrOptions === "number"
      ? limitOrOptions
      : limitOrOptions.limit ?? 20;
  const onConfigUpdate =
    typeof limitOrOptions === "object"
      ? limitOrOptions.onConfigUpdate
      : undefined;

  let config: Record<string, unknown> = {};
  try {
    config = JSON.parse(account.mailbox_config || "{}");
  } catch {
    throw new Error("邮箱配置 JSON 解析失败");
  }

  switch (account.mailbox_mode) {
    case "imap":
      return fetchImapMessages(config as ImapConfig, account.email, limit);
    case "gmail_oauth":
      return fetchGmailOAuthMessages(
        config as GmailOAuthConfig,
        limit,
        onConfigUpdate ? (next) => onConfigUpdate({ ...config, ...next }) : undefined
      );
    case "graph_oauth":
      return fetchGraphOAuthMessages(
        config as GraphOAuthConfig,
        limit,
        onConfigUpdate ? (next) => onConfigUpdate({ ...config, ...next }) : undefined
      );
    case "cfworker":
      return fetchCfWorkerMessages(config as CfWorkerConfig, account.email, limit);
    case "icloud_url":
      return fetchICloudUrlMessages(config as ICloudUrlConfig, account.email, limit);
    case "remail":
      return fetchReMailMessages(config as ReMailConfig, account.email, limit);
    case "smailr":
      return fetchSmailrMessages(config as SmailrConfig, account.email, limit);
    case "http_json":
      return fetchHttpJsonMessages(config as HttpJsonConfig, account.email, limit);
    case "custom_url":
      return [];
    default:
      return [];
  }
}

async function fetchGmailOAuthMessages(
  cfg: GmailOAuthConfig,
  limit: number,
  onRotate?: (patch: Partial<GmailOAuthConfig>) => void
): Promise<MailMessage[]> {
  if (!cfg.client_id || !cfg.client_secret || !cfg.refresh_token) {
    throw new Error("未完整配置 Gmail OAuth2 的 Client ID、Client Secret 或 Refresh Token");
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: cfg.client_id.trim(),
      client_secret: cfg.client_secret.trim(),
      refresh_token: cfg.refresh_token.trim(),
    }).toString(),
    signal: AbortSignal.timeout(15000),
  });
  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Gmail OAuth 换取 Token 失败 (${tokenRes.status}): ${errText.slice(0, 180)}`);
  }
  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
  };
  if (!tokenData.access_token) {
    throw new Error("Gmail OAuth 响应缺少 access_token");
  }
  if (tokenData.refresh_token && tokenData.refresh_token !== cfg.refresh_token) {
    onRotate?.({ refresh_token: tokenData.refresh_token });
  }

  const includeSpam = cfg.include_spam !== false ? "true" : "false";
  const listUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${limit}&includeSpamTrash=${includeSpam}`;
  const listRes = await fetch(listUrl, {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!listRes.ok) {
    const errText = await listRes.text();
    throw new Error(`Gmail 拉取邮件列表失败 (${listRes.status}): ${errText.slice(0, 180)}`);
  }
  const listJson = (await listRes.json()) as { messages?: { id: string }[] };
  const ids = (listJson.messages || []).slice(0, limit).map((m) => m.id);
  if (ids.length === 0) return [];

  const details = await Promise.all(
    ids.map(async (id) => {
      try {
        const res = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`,
          {
            headers: {
              Authorization: `Bearer ${tokenData.access_token}`,
              Accept: "application/json",
            },
            signal: AbortSignal.timeout(12000),
          }
        );
        if (!res.ok) return null;
        return (await res.json()) as {
          id?: string;
          snippet?: string;
          internalDate?: string;
          payload?: {
            headers?: { name?: string; value?: string }[];
            body?: { data?: string };
            parts?: { mimeType?: string; body?: { data?: string } }[];
          };
        };
      } catch {
        return null;
      }
    })
  );

  const decodeB64Url = (b64?: string) => {
    if (!b64) return "";
    try {
      const normalized = b64.replace(/-/g, "+").replace(/_/g, "/");
      return Buffer.from(normalized, "base64").toString("utf8");
    } catch {
      return "";
    }
  };

  const result: MailMessage[] = [];
  for (const msg of details) {
    if (!msg) continue;
    const headers = msg.payload?.headers || [];
    const headerVal = (name: string) =>
      headers.find((h) => (h.name || "").toLowerCase() === name.toLowerCase())
        ?.value || "";
    const subject = headerVal("Subject") || "(无主题)";
    const from = headerVal("From") || "未知发件人";
    const date =
      headerVal("Date") ||
      (msg.internalDate
        ? new Date(Number(msg.internalDate)).toISOString()
        : "");

    let rawBody = decodeB64Url(msg.payload?.body?.data);
    if (!rawBody && Array.isArray(msg.payload?.parts)) {
      const textPart = msg.payload.parts.find(
        (p) => p.mimeType === "text/plain" && p.body?.data
      );
      const htmlPart = msg.payload.parts.find(
        (p) => p.mimeType === "text/html" && p.body?.data
      );
      rawBody = decodeB64Url(textPart?.body?.data || htmlPart?.body?.data);
    }
    const cleanBody = stripHtml(rawBody || msg.snippet || "");
    result.push({
      id: msg.id || crypto.randomUUID(),
      subject,
      from,
      date,
      snippet: (msg.snippet || cleanBody).slice(0, 180),
      body: cleanBody.slice(0, 4000),
      code: extractVerificationCode(`${subject} ${cleanBody}`),
    });
  }
  return result;
}

async function fetchGraphOAuthMessages(
  cfg: GraphOAuthConfig,
  limit: number,
  onRotate?: (patch: Partial<GraphOAuthConfig>) => void
): Promise<MailMessage[]> {
  if (!cfg.refresh_token) {
    throw new Error("未配置 Microsoft Graph Refresh Token");
  }
  const clientId = (cfg.client_id || "").trim() || DEFAULT_MS_CLIENT_ID;
  const tenant = cfg.tenant || "consumers";
  const tokenRes = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        refresh_token: cfg.refresh_token.trim(),
        grant_type: "refresh_token",
        scope: "https://graph.microsoft.com/Mail.Read offline_access",
      }).toString(),
      signal: AbortSignal.timeout(15000),
    }
  );
  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    if (errText.toLowerCase().includes("invalid_grant") || errText.includes("9002313")) {
      throw new Error("Microsoft OAuth Refresh Token 已失效 (invalid_grant)，请更新凭据");
    }
    throw new Error(`OAuth 换取 Token 失败 (${tokenRes.status}): ${errText.slice(0, 180)}`);
  }
  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
  };
  if (!tokenData.access_token) {
    throw new Error("OAuth 响应缺少 access_token");
  }
  if (tokenData.refresh_token && tokenData.refresh_token !== cfg.refresh_token) {
    onRotate?.({ refresh_token: tokenData.refresh_token, client_id: clientId });
  }

  const mailUrl = `https://graph.microsoft.com/v1.0/me/messages?$top=${limit}&$orderby=receivedDateTime%20desc&$select=id,subject,from,receivedDateTime,bodyPreview,body`;
  const mailRes = await fetch(mailUrl, {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!mailRes.ok) {
    const errText = await mailRes.text();
    throw new Error(`Graph 拉取邮件失败 (${mailRes.status}): ${errText.slice(0, 180)}`);
  }
  const json = (await mailRes.json()) as {
    value?: {
      id?: string;
      subject?: string;
      from?: { emailAddress?: { name?: string; address?: string } };
      receivedDateTime?: string;
      bodyPreview?: string;
      body?: { content?: string };
    }[];
  };

  return (json.value || []).map((m, idx) => {
    const rawBody = stripHtml(m.body?.content || m.bodyPreview || "");
    const subject = m.subject || "(无主题)";
    const fromName = m.from?.emailAddress?.name || "";
    const fromAddr = m.from?.emailAddress?.address || "";
    return {
      id: m.id || String(idx),
      subject,
      from: fromName ? `${fromName} <${fromAddr}>` : fromAddr || "未知发件人",
      date: m.receivedDateTime || "",
      snippet: (m.bodyPreview || rawBody).slice(0, 180),
      body: rawBody.slice(0, 4000),
      code: extractVerificationCode(`${subject} ${rawBody}`),
    };
  });
}

async function fetchCfWorkerMessages(
  cfg: CfWorkerConfig,
  fallbackEmail: string,
  limit: number
): Promise<MailMessage[]> {
  if (!cfg.base_url) {
    throw new Error("未配置 Cloudflare Worker 邮箱服务地址");
  }
  const base = cfg.base_url.replace(/\/+$/, "");
  const address = cfg.address || fallbackEmail;
  const authType = cfg.auth_type || "bearer";
  const headers: Record<string, string> = { Accept: "application/json" };

  let endpoint = `${base}/api/mails?limit=${limit}&offset=0`;
  if (authType === "admin_auth") {
    endpoint = `${base}/admin/mails?limit=${limit}&offset=0${
      address ? `&address=${encodeURIComponent(address)}` : ""
    }`;
    if (cfg.token) headers["x-admin-auth"] = cfg.token;
  } else if (authType === "custom_auth") {
    if (address) endpoint += `&address=${encodeURIComponent(address)}`;
    if (cfg.token) headers["x-custom-auth"] = cfg.token;
  } else {
    if (cfg.token) headers["Authorization"] = `Bearer ${cfg.token}`;
  }

  const res = await fetch(endpoint, {
    headers,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`CFWorker 邮件接口返回错误 (${res.status}): ${errText.slice(0, 180)}`);
  }
  const raw = (await res.json()) as unknown;
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { results?: unknown[] })?.results)
      ? (raw as { results: unknown[] }).results
      : Array.isArray((raw as { mails?: unknown[] })?.mails)
        ? (raw as { mails: unknown[] }).mails
        : Array.isArray((raw as { data?: unknown[] })?.data)
          ? (raw as { data: unknown[] }).data
          : [];

  return list.slice(0, limit).map((item, idx) => {
    const obj = (item || {}) as Record<string, unknown>;
    const rawContent = String(
      obj.text || obj.raw || obj.html || obj.body || obj.content || ""
    );
    const body = stripHtml(rawContent);
    const subject = String(obj.subject || "(无主题)");
    return {
      id: String(obj.id || obj.message_id || idx),
      subject,
      from: String(obj.source || obj.from || obj.sender || "未知发件人"),
      date: String(obj.created_at || obj.date || obj.received_at || ""),
      snippet: body.slice(0, 180),
      body: body.slice(0, 4000),
      code: extractVerificationCode(`${subject} ${body}`),
    };
  });
}

async function fetchICloudUrlMessages(
  cfg: ICloudUrlConfig,
  fallbackEmail: string,
  limit: number
): Promise<MailMessage[]> {
  const url = (cfg.receive_url || "").trim();
  if (!url) {
    throw new Error("未配置 iCloud 转发收件链接 (URL)");
  }
  const res = await fetch(url, {
    headers: {
      Accept: "application/json, text/html;q=0.9, */*;q=0.8",
      "Cache-Control": "no-cache",
      Pragma: "no-cache",
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`iCloud 转发链接返回错误 (${res.status}): ${errText.slice(0, 180)}`);
  }

  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const rawText = await res.text();

  // Attempt JSON parsing first (supports API-style forwarding URLs)
  if (contentType.includes("application/json") || rawText.trim().startsWith("{") || rawText.trim().startsWith("[")) {
    try {
      const json = JSON.parse(rawText) as unknown;
      const list = Array.isArray(json)
        ? json
        : Array.isArray((json as { messages?: unknown[] })?.messages)
          ? (json as { messages: unknown[] }).messages
          : Array.isArray((json as { mails?: unknown[] })?.mails)
            ? (json as { mails: unknown[] }).mails
            : Array.isArray((json as { data?: unknown[] })?.data)
              ? (json as { data: unknown[] }).data
              : null;

      if (list) {
        return list.slice(0, limit).map((item, idx) => {
          const obj = (item || {}) as Record<string, unknown>;
          const body = stripHtml(
            String(obj.body || obj.text || obj.html || obj.content || obj.bodyPreview || "")
          );
          const subject = String(obj.subject || "(无主题)");
          const code =
            extractOtpFromJsonPayload(obj) ||
            extractVerificationCode(`${subject} ${body}`);
          return {
            id: String(obj.id || idx),
            subject,
            from: String(obj.from || obj.sender || obj.source || fallbackEmail || "iCloud 转发"),
            date: String(obj.date || obj.received_at || obj.created_at || ""),
            snippet: body.slice(0, 180),
            body: body.slice(0, 4000),
            code,
          };
        });
      }

      // Single-object JSON OTP response (e.g. { code: "123456", message: "..." })
      const otp = extractOtpFromJsonPayload(json);
      const obj = json as Record<string, unknown>;
      const textBody = stripHtml(
        String(obj.body || obj.content || obj.text || obj.message || JSON.stringify(obj))
      );
      if (otp || textBody) {
        return [
          {
            id: String(obj.id || "icloud-api-latest"),
            subject: String(
              obj.subject || (otp ? `验证码通知 (${otp})` : "最新转发消息")
            ),
            from: String(obj.from || obj.sender || "iCloud 转发渠道"),
            date: String(obj.received_at || obj.created_at || obj.date || new Date().toISOString()),
            snippet: textBody.slice(0, 180),
            body: textBody.slice(0, 4000),
            code: otp || extractVerificationCode(textBody),
          },
        ];
      }
      return [];
    } catch {
      // Fall through to HTML parsing
    }
  }

  // HTML page fallback
  const cleanText = stripHtml(rawText);
  if (!cleanText) return [];
  const code = extractVerificationCode(cleanText);
  return [
    {
      id: "icloud-html-page",
      subject: code ? `转发收件页（检测到验证码 ${code}）` : "iCloud 转发收件页",
      from: fallbackEmail || "iCloud 转发页面",
      date: new Date().toISOString(),
      snippet: cleanText.slice(0, 180),
      body: cleanText.slice(0, 4000),
      code,
    },
  ];
}

async function fetchReMailMessages(
  cfg: ReMailConfig,
  fallbackEmail: string,
  limit: number
): Promise<MailMessage[]> {
  const email = (cfg.address || fallbackEmail || "").trim();
  const token = (cfg.service_token || "").trim();
  if (!email || !token) {
    throw new Error("未配置 ReMail 邮箱地址或 Service Token");
  }
  const base = (cfg.base_url || DEFAULT_REMAIL_BASE_URL).trim().replace(/\/+$/, "");
  const pickupUrl = `${base}/v1/pickup?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}`;

  const res = await fetch(pickupUrl, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`ReMail 接口返回错误 (${res.status}): ${errText.slice(0, 180)}`);
  }

  const json = (await res.json()) as {
    messages?: {
      id?: string;
      sender?: string;
      subject?: string;
      receivedAt?: string;
      bodyPreview?: string;
      body?: string;
      verificationCode?: string;
    }[];
  };

  const list = (json.messages || []).slice(0, limit);
  const messages: MailMessage[] = [];
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    let rawBody = m.body || m.bodyPreview || "";
    const msgId = String(m.id || i);
    // Fetch full body for the latest few messages if only preview is present
    if (!m.body && m.id && i < 5) {
      try {
        const detailRes = await fetch(
          `${base}/v1/pickup/messages/${encodeURIComponent(m.id)}?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}`,
          {
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(10000),
          }
        );
        if (detailRes.ok) {
          const detail = (await detailRes.json()) as { body?: string; text?: string; html?: string };
          rawBody = detail.body || detail.text || detail.html || rawBody;
        }
      } catch {
        // Keep preview if detail fails
      }
    }
    const cleanBody = stripHtml(rawBody);
    const subject = m.subject || "(无主题)";
    const code =
      (m.verificationCode || "").trim() ||
      extractVerificationCode(`${subject} ${cleanBody}`);
    messages.push({
      id: msgId,
      subject,
      from: m.sender || "未知发件人",
      date: m.receivedAt || "",
      snippet: (m.bodyPreview || cleanBody).slice(0, 180),
      body: cleanBody.slice(0, 4000),
      code: code || undefined,
    });
  }
  return messages;
}

async function fetchSmailrMessages(
  cfg: SmailrConfig,
  fallbackEmail: string,
  limit: number
): Promise<MailMessage[]> {
  const apiKey = (cfg.api_key || "").trim();
  if (!apiKey) {
    throw new Error("未配置 Smailr API Key");
  }
  let base = (cfg.base_url || DEFAULT_SMAILR_BASE_URL).trim().replace(/\/+$/, "");
  while (base.toLowerCase().endsWith("/api/v1")) {
    base = base.slice(0, -7).replace(/\/+$/, "");
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "X-API-Key": apiKey,
    Accept: "application/json",
  };

  let mailboxId = (cfg.mailbox_id || "").trim();
  const targetEmail = (cfg.address || fallbackEmail || "").trim().toLowerCase();

  // Auto-resolve mailbox_id by email address if omitted
  if (!mailboxId) {
    const mbRes = await fetch(`${base}/api/v1/mailboxes`, {
      headers,
      signal: AbortSignal.timeout(15000),
    });
    if (!mbRes.ok) {
      const errText = await mbRes.text();
      throw new Error(`Smailr 获取邮箱列表失败 (${mbRes.status}): ${errText.slice(0, 180)}`);
    }
    const mbJson = (await mbRes.json()) as unknown;
    const mbList = Array.isArray(mbJson)
      ? mbJson
      : Array.isArray((mbJson as { data?: unknown[] })?.data)
        ? (mbJson as { data: unknown[] }).data
        : Array.isArray((mbJson as { mailboxes?: unknown[] })?.mailboxes)
          ? (mbJson as { mailboxes: unknown[] }).mailboxes
          : [];
    const matched = mbList.find((item) => {
      const obj = (item || {}) as Record<string, unknown>;
      const addr = String(obj.email || obj.address || "").trim().toLowerCase();
      return targetEmail && addr === targetEmail;
    }) as Record<string, unknown> | undefined;
    if (!matched) {
      throw new Error(
        `在 Smailr 中未找到邮箱 ${targetEmail || "(未填)"}，请填写正确的 Mailbox ID 或邮箱地址`
      );
    }
    mailboxId = String(matched.id || matched.mailbox_id || "");
  }

  const mailsRes = await fetch(
    `${base}/api/v1/mailboxes/${encodeURIComponent(mailboxId)}/mails?page=1&per_page=${Math.max(15, limit)}`,
    {
      headers,
      signal: AbortSignal.timeout(15000),
    }
  );
  if (!mailsRes.ok) {
    const errText = await mailsRes.text();
    throw new Error(`Smailr 拉取邮件失败 (${mailsRes.status}): ${errText.slice(0, 180)}`);
  }
  const mailsJson = (await mailsRes.json()) as unknown;
  const rawList = Array.isArray(mailsJson)
    ? mailsJson
    : Array.isArray((mailsJson as { data?: unknown[] })?.data)
      ? (mailsJson as { data: unknown[] }).data
      : Array.isArray((mailsJson as { mails?: unknown[] })?.mails)
        ? (mailsJson as { mails: unknown[] }).mails
        : [];

  const sliced = rawList.slice(0, limit);
  const messages: MailMessage[] = [];
  for (let i = 0; i < sliced.length; i++) {
    let obj = (sliced[i] || {}) as Record<string, unknown>;
    let bodyVal = String(
      obj.body || obj.body_text || obj.body_html || obj.content || obj.text || obj.html || ""
    );
    const msgId = String(obj.id || obj.mail_id || obj.message_id || i);
    // Fetch full detail if body is missing or truncated preview
    if ((!bodyVal || bodyVal.length <= 200) && (obj.id || obj.mail_id) && i < 8) {
      try {
        const detailRes = await fetch(
          `${base}/api/v1/mails/${encodeURIComponent(msgId)}`,
          { headers, signal: AbortSignal.timeout(10000) }
        );
        if (detailRes.ok) {
          const detailRaw = (await detailRes.json()) as Record<string, unknown>;
          const detailObj = (
            detailRaw.data && typeof detailRaw.data === "object"
              ? detailRaw.data
              : detailRaw
          ) as Record<string, unknown>;
          obj = { ...obj, ...detailObj };
          bodyVal = String(
            obj.body || obj.body_text || obj.body_html || obj.content || obj.text || obj.html || bodyVal
          );
        }
      } catch {
        // Keep list summary
      }
    }
    const cleanBody = stripHtml(bodyVal);
    const subject = String(obj.subject || "(无主题)");
    messages.push({
      id: msgId,
      subject,
      from: String(obj.from || obj.sender || obj.from_address || "未知发件人"),
      date: String(obj.received_at || obj.created_at || obj.date || ""),
      snippet: cleanBody.slice(0, 180),
      body: cleanBody.slice(0, 4000),
      code: extractVerificationCode(`${subject} ${cleanBody}`),
    });
  }
  return messages;
}

async function fetchHttpJsonMessages(
  cfg: HttpJsonConfig,
  email: string,
  limit: number
): Promise<MailMessage[]> {
  if (!cfg.url) {
    throw new Error("未配置 HTTP 收件接口 URL");
  }
  const url = cfg.url.replace("{email}", encodeURIComponent(email));
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (cfg.token) {
    const headerName = cfg.header_name || "Authorization";
    headers[headerName] =
      headerName.toLowerCase() === "authorization" &&
      !cfg.token.startsWith("Bearer ")
        ? `Bearer ${cfg.token}`
        : cfg.token;
  }

  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error(`HTTP 邮件接口返回错误: ${res.status}`);
  }
  const raw = (await res.json()) as unknown;
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { messages?: unknown[] })?.messages)
      ? (raw as { messages: unknown[] }).messages
      : Array.isArray((raw as { results?: unknown[] })?.results)
        ? (raw as { results: unknown[] }).results
        : Array.isArray((raw as { data?: unknown[] })?.data)
          ? (raw as { data: unknown[] }).data
          : [];

  return list.slice(0, limit).map((item, idx) => {
    const obj = (item || {}) as Record<string, unknown>;
    const body = stripHtml(
      String(obj.body || obj.text || obj.html || obj.content || "")
    );
    const subject = String(obj.subject || "(无主题)");
    return {
      id: String(obj.id || obj.uid || idx),
      subject,
      from: String(obj.from || obj.sender || obj.source || "未知发件人"),
      date: String(obj.date || obj.received_at || obj.created_at || ""),
      snippet: String(obj.snippet || body.slice(0, 180)),
      body: body.slice(0, 4000),
      code:
        extractOtpFromJsonPayload(obj) ||
        extractVerificationCode(`${subject} ${body}`),
    };
  });
}

async function fetchImapMessages(
  cfg: ImapConfig,
  fallbackEmail: string,
  limit: number
): Promise<MailMessage[]> {
  if (!cfg.host || !cfg.pass) {
    throw new Error("未完整配置 IMAP 主机或密码/授权码");
  }
  const client = new ImapFlow({
    host: cfg.host,
    port: Number(cfg.port) || 993,
    secure: cfg.secure !== false,
    auth: {
      user: cfg.user || fallbackEmail,
      pass: cfg.pass,
    },
    logger: false,
  });

  await client.connect();
  const messages: MailMessage[] = [];
  const seenKeys = new Set<string>();
  try {
    const primaryFolder = (cfg.mailbox || "INBOX").trim() || "INBOX";
    const foldersToCheck = [primaryFolder];
    if (cfg.include_spam !== false) {
      const hostLower = cfg.host.toLowerCase();
      if (hostLower.includes("gmail")) {
        foldersToCheck.push("[Gmail]/Spam");
      } else if (hostLower.includes("outlook") || hostLower.includes("office365")) {
        foldersToCheck.push("Junk");
      } else {
        foldersToCheck.push("Junk", "Spam");
      }
    }

    for (const folder of foldersToCheck) {
      let lock: Awaited<ReturnType<typeof client.getMailboxLock>> | null = null;
      try {
        lock = await client.getMailboxLock(folder, { readOnly: true });
      } catch {
        continue;
      }
      try {
        const total =
          client.mailbox && typeof client.mailbox === "object"
            ? client.mailbox.exists
            : 0;
        if (total > 0) {
          const perFolderLimit = folder === primaryFolder ? limit : Math.min(8, limit);
          const start = Math.max(1, total - perFolderLimit + 1);
          for await (const msg of client.fetch(`${start}:${total}`, {
            envelope: true,
            source: true,
          })) {
            const key = `${folder}:${msg.uid}`;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            const fromAddr = msg.envelope?.from?.[0];
            const fromStr = fromAddr
              ? `${fromAddr.name ? `${fromAddr.name} ` : ""}<${fromAddr.address || ""}>`.trim()
              : "未知发件人";
            const rawText = msg.source ? msg.source.toString("utf8") : "";
            const bodySplit = rawText.split(/\r?\n\r?\n/);
            const bodyPreview = stripHtml(
              bodySplit.slice(1).join("\n\n") || rawText
            ).slice(0, 4000);
            const subject = msg.envelope?.subject || "(无主题)";
            messages.push({
              id: key,
              subject,
              from: fromStr,
              date: msg.envelope?.date ? msg.envelope.date.toISOString() : "",
              snippet: bodyPreview.slice(0, 180),
              body: bodyPreview,
              code: extractVerificationCode(`${subject} ${bodyPreview}`),
              folder,
            });
          }
        }
      } finally {
        lock?.release();
      }
    }
  } finally {
    await client.logout().catch(() => {});
  }

  return messages
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
    .slice(0, limit);
}
