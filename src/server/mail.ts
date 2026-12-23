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

interface HttpJsonConfig {
  url?: string;
  token?: string;
  header_name?: string;
}

export async function fetchAccountMessages(
  account: Account,
  limit = 15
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

  if (account.mailbox_mode === "http_json") {
    return fetchHttpJsonMessages(config as HttpJsonConfig, account.email, limit);
  }

  if (account.mailbox_mode === "imap") {
    return fetchImapMessages(config as ImapConfig, account.email, limit);
  }

  return [];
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
      : Array.isArray((raw as { data?: unknown[] })?.data)
        ? (raw as { data: unknown[] }).data
        : [];

  return list.slice(0, limit).map((item, idx) => {
    const obj = (item || {}) as Record<string, unknown>;
    const body = String(obj.body || obj.text || obj.html || obj.content || "");
    return {
      id: String(obj.id || obj.uid || idx),
      subject: String(obj.subject || "(无主题)"),
      from: String(obj.from || obj.sender || "未知发件人"),
      date: String(obj.date || obj.received_at || obj.created_at || ""),
      snippet: String(obj.snippet || body.slice(0, 160)),
      body,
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
          const bodyPreview = (bodySplit.slice(1).join("\n\n") || rawText)
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 2000);
          messages.push({
            id: String(msg.uid),
            subject: msg.envelope?.subject || "(无主题)",
            from: fromStr,
            date: msg.envelope?.date ? msg.envelope.date.toISOString() : "",
            snippet: bodyPreview.slice(0, 160),
            body: bodyPreview,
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
