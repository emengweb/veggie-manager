import { ImapFlow } from "imapflow";
import type { Account, MailMessage } from "./types";

interface ImapConfig {
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  mailbox?: string;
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

interface HttpJsonConfig {
  url?: string;
  token?: string;
  header_name?: string;
}

export function stripHtml(input: string): string {
  return input
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractVerificationCode(text: string): string | undefined {
  if (!text) return undefined;
  const contextual =
    /(?:code|otp|verification|verify|验证码|校验码)[^\d]{0,20}(\d{6})\b/i.exec(
      text
    );
  if (contextual) return contextual[1];
  const standalone = /\b(\d{6})\b/.exec(text);
  return standalone ? standalone[1] : undefined;
}

export async function fetchAccountMessages(
  account: Account,
  limit = 20
): Promise<MailMessage[]> {
  if (account.mailbox_mode === "none") {
    return [];
  }

  let config: Record<string, unknown> = {};
  try {
    config = JSON.parse(account.mailbox_config || "{}");
  } catch {
    throw new Error("邮箱配置 JSON 解析失败");
  }

  if (account.mailbox_mode === "graph_oauth") {
    return fetchGraphOAuthMessages(config as GraphOAuthConfig, limit);
  }

  if (account.mailbox_mode === "cfworker") {
    return fetchCfWorkerMessages(
      config as CfWorkerConfig,
      account.email,
      limit
    );
  }

  if (account.mailbox_mode === "http_json") {
    return fetchHttpJsonMessages(
      config as HttpJsonConfig,
      account.email,
      limit
    );
  }

  if (account.mailbox_mode === "imap") {
    return fetchImapMessages(config as ImapConfig, account.email, limit);
  }

  return [];
}

async function fetchGraphOAuthMessages(
  cfg: GraphOAuthConfig,
  limit: number
): Promise<MailMessage[]> {
  if (!cfg.client_id || !cfg.refresh_token) {
    throw new Error("未配置 Microsoft Graph Client ID 或 Refresh Token");
  }
  const tenant = cfg.tenant || "consumers";
  const tokenRes = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: cfg.client_id,
        refresh_token: cfg.refresh_token,
        grant_type: "refresh_token",
        scope: "https://graph.microsoft.com/Mail.Read offline_access",
      }).toString(),
      signal: AbortSignal.timeout(12000),
    }
  );
  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`OAuth 换取 Token 失败 (${tokenRes.status}): ${errText.slice(0, 180)}`);
  }
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    throw new Error("OAuth 响应缺少 access_token");
  }

  const mailUrl = `https://graph.microsoft.com/v1.0/me/messages?$top=${limit}&$orderby=receivedDateTime%20desc&$select=id,subject,from,receivedDateTime,bodyPreview,body`;
  const mailRes = await fetch(mailUrl, {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(12000),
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
    signal: AbortSignal.timeout(12000),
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
    signal: AbortSignal.timeout(12000),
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
      code: extractVerificationCode(`${subject} ${body}`),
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
  try {
    const lock = await client.getMailboxLock(cfg.mailbox || "INBOX", {
      readOnly: true,
    });
    try {
      const total =
        client.mailbox && typeof client.mailbox === "object"
          ? client.mailbox.exists
          : 0;
      if (total > 0) {
        const start = Math.max(1, total - limit + 1);
        for await (const msg of client.fetch(`${start}:${total}`, {
          envelope: true,
          source: true,
        })) {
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
            id: String(msg.uid),
            subject,
            from: fromStr,
            date: msg.envelope?.date ? msg.envelope.date.toISOString() : "",
            snippet: bodyPreview.slice(0, 180),
            body: bodyPreview,
            code: extractVerificationCode(`${subject} ${bodyPreview}`),
          });
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }

  return messages.reverse();
}
