import React, { useEffect, useState } from "react";
import {
  Edit3,
  ExternalLink,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { Account, MailboxMode, MailMessage } from "../../server/types";
import {
  apiFetch,
  formatLocalDateTimeInput,
  fromDateTimeInput,
  nowDateTimeMinute,
} from "../api";
import { CopyChip } from "../components/CopyChip";
import { ScrollFadeArea } from "../components/ScrollFadeArea";

interface AccountsPageProps {
  refreshKey: number;
  onChanged: () => void;
  onToast: (msg: string) => void;
}

const IMAP_PRESETS = [
  { label: "Gmail", host: "imap.gmail.com", port: 993, secure: true },
  { label: "Outlook", host: "outlook.office365.com", port: 993, secure: true },
  { label: "iCloud", host: "imap.mail.me.com", port: 993, secure: true },
  { label: "QQ邮箱", host: "imap.qq.com", port: 993, secure: true },
  { label: "163邮箱", host: "imap.163.com", port: 993, secure: true },
];

const MAILBOX_LABELS: Record<MailboxMode, string> = {
  none: "未启用",
  imap: "IMAP",
  gmail_oauth: "Gmail OAuth2",
  graph_oauth: "Outlook Graph",
  cfworker: "CFWorker",
  icloud_url: "iCloud URL",
  remail: "ReMail",
  smailr: "Smailr",
  http_json: "HTTP JSON",
  custom_url: "自定义网址",
};

function getCustomMailboxUrl(acc: Account): string | null {
  if (acc.mailbox_mode !== "custom_url") return null;
  try {
    const cfg = JSON.parse(acc.mailbox_config || "{}") as { url?: string };
    const raw = (cfg.url || "").trim();
    if (!raw) return null;
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)
      ? raw
      : `https://${raw}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export const AccountsPage: React.FC<AccountsPageProps> = ({
  refreshKey,
  onChanged,
  onToast,
}) => {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [nextCode, setNextCode] = useState("#001");
  const [query, setQuery] = useState("");

  // Edit / Create Modal
  const [editing, setEditing] = useState<Account | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [formCode, setFormCode] = useState("#001");
  const [formName, setFormName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formEmailType, setFormEmailType] = useState("");
  const [formRegisteredAt, setFormRegisteredAt] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formMailboxMode, setFormMailboxMode] = useState<MailboxMode>("none");
  const [mbCfg, setMbCfg] = useState<Record<string, unknown>>({});
  const [quickCredLine, setQuickCredLine] = useState("");

  // Batch Import Modal
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState("");
  const [importPreview, setImportPreview] = useState<
    { line: number; account_name: string; email: string; email_type: string; notes: string }[]
  >([]);

  // Read-only Inbox Modal
  const [mailAccount, setMailAccount] = useState<Account | null>(null);
  const [messages, setMessages] = useState<MailMessage[]>([]);
  const [mailLoading, setMailLoading] = useState(false);
  const [mailError, setMailError] = useState("");
  const [mailLimit, setMailLimit] = useState(20);
  const [mailSearch, setMailSearch] = useState("");
  const [mailAutoRefresh, setMailAutoRefresh] = useState(false);

  const loadAccounts = () => {
    const q = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
    apiFetch<{ accounts: Account[]; next_code: string }>(`/api/accounts${q}`)
      .then((res) => {
        setAccounts(res.accounts);
        setNextCode(res.next_code);
      })
      .catch((err) => onToast(err instanceof Error ? err.message : "加载账号失败"));
  };

  useEffect(() => {
    loadAccounts();
  }, [refreshKey]);

  const setCfgField = (key: string, value: unknown) => {
    setMbCfg((prev) => ({ ...prev, [key]: value }));
  };

  const openCreate = () => {
    setEditing(null);
    setFormCode(nextCode);
    setFormName("");
    setFormEmail("");
    setFormEmailType("");
    setFormRegisteredAt(formatLocalDateTimeInput(nowDateTimeMinute()));
    setFormNotes("");
    setFormMailboxMode("none");
    setMbCfg({});
    setQuickCredLine("");
    setShowForm(true);
  };

  const openEdit = (acc: Account) => {
    setEditing(acc);
    setFormCode(acc.code);
    setFormName(acc.account_name);
    setFormEmail(acc.email);
    setFormEmailType(acc.email_type);
    setFormRegisteredAt(
      acc.registered_at ? formatLocalDateTimeInput(acc.registered_at) : ""
    );
    setFormNotes(acc.notes);
    setFormMailboxMode(acc.mailbox_mode || "none");
    try {
      setMbCfg(JSON.parse(acc.mailbox_config || "{}"));
    } catch {
      setMbCfg({});
    }
    setQuickCredLine("");
    setShowForm(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      code: formCode,
      account_name: formName,
      email: formEmail,
      email_type: formEmailType,
      registered_at: formRegisteredAt ? fromDateTimeInput(formRegisteredAt) : null,
      notes: formNotes,
      mailbox_mode: formMailboxMode,
      mailbox_config: JSON.stringify(formMailboxMode === "none" ? {} : mbCfg),
    };
    try {
      if (editing) {
        await apiFetch(`/api/accounts/${editing.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        onToast("账号已更新");
      } else {
        await apiFetch("/api/accounts", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        onToast("账号已创建");
      }
      setShowForm(false);
      loadAccounts();
      onChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "保存失败");
    }
  };

  const handleDelete = async (acc: Account) => {
    if (!confirm(`确定删除账号 ${acc.code} ${acc.account_name} 及其关联周期？`)) {
      return;
    }
    try {
      await apiFetch(`/api/accounts/${acc.id}`, { method: "DELETE" });
      onToast("账号已删除");
      loadAccounts();
      onChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除失败");
    }
  };

  const handlePreviewImport = async () => {
    try {
      const res = await apiFetch<{
        preview: {
          line: number;
          account_name: string;
          email: string;
          email_type: string;
          notes: string;
        }[];
      }>("/api/accounts/import", {
        method: "POST",
        body: JSON.stringify({
          text: importText,
          delimiter: "----",
          columns: ["account_name", "email", "email_type", "notes"],
          dry_run: true,
        }),
      });
      setImportPreview(res.preview);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "解析失败");
    }
  };

  const handleConfirmImport = async () => {
    try {
      const res = await apiFetch<{ created_count: number }>(
        "/api/accounts/import",
        {
          method: "POST",
          body: JSON.stringify({
            text: importText,
            delimiter: "----",
            columns: ["account_name", "email", "email_type", "notes"],
            dry_run: false,
          }),
        }
      );
      onToast(`成功导入 ${res.created_count} 个账号`);
      setShowImport(false);
      setImportText("");
      setImportPreview([]);
      loadAccounts();
      onChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "导入失败");
    }
  };

  const fetchMailbox = async (acc: Account, limit = mailLimit) => {
    setMailLoading(true);
    setMailError("");
    try {
      const res = await apiFetch<{
        configured: boolean;
        messages: MailMessage[];
        message?: string;
        error?: string;
      }>(`/api/accounts/${acc.id}/messages?limit=${limit}`);
      if (!res.configured) {
        setMailError(res.message || "未配置收件箱");
        setMessages([]);
      } else {
        setMessages(res.messages);
      }
    } catch (err) {
      setMailError(err instanceof Error ? err.message : "拉取邮件失败");
      setMessages([]);
    } finally {
      setMailLoading(false);
    }
  };

  const handleParseCredentialLine = async () => {
    const line = quickCredLine.trim();
    if (!line) return;
    try {
      const res = await apiFetch<{
        parsed: {
          mailbox_mode: MailboxMode;
          email: string;
          email_type: string;
          mailbox_config: Record<string, unknown>;
        };
      }>("/api/accounts/parse-mailbox-line", {
        method: "POST",
        body: JSON.stringify({ line }),
      });
      setFormMailboxMode(res.parsed.mailbox_mode);
      setMbCfg(res.parsed.mailbox_config);
      if (res.parsed.email) setFormEmail(res.parsed.email);
      if (res.parsed.email_type && !formEmailType) {
        setFormEmailType(res.parsed.email_type);
      }
      if (!formName && res.parsed.email) {
        setFormName(res.parsed.email.split("@")[0]);
      }
      setQuickCredLine("");
      onToast(`已识别为 ${MAILBOX_LABELS[res.parsed.mailbox_mode]} 并自动填充`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "未能识别该凭据格式");
    }
  };

  useEffect(() => {
    if (!mailAccount || !mailAutoRefresh) return;
    const timer = setInterval(() => {
      fetchMailbox(mailAccount, mailLimit);
    }, 5000);
    return () => clearInterval(timer);
  }, [mailAccount, mailAutoRefresh, mailLimit]);

  const openMailbox = (acc: Account) => {
    setMailAccount(acc);
    setMailSearch("");
    setMailAutoRefresh(false);
    fetchMailbox(acc, mailLimit);
  };

  const visibleMessages = mailSearch.trim()
    ? messages.filter(
        (m) =>
          m.subject.toLowerCase().includes(mailSearch.toLowerCase()) ||
          m.from.toLowerCase().includes(mailSearch.toLowerCase()) ||
          m.body.toLowerCase().includes(mailSearch.toLowerCase())
      )
    : messages;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5 sm:p-4 shadow-xs flex flex-col sm:flex-row gap-2.5 sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && loadAccounts()}
            placeholder="搜索账号名称、#编号、邮箱或备注..."
            className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-xs sm:text-sm focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => setShowImport(true)}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5" />
            批量导入
          </button>
          <button
            onClick={openCreate}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            新建账号
          </button>
        </div>
      </div>

      {/* Account Cards */}
      <div className="space-y-2.5">
        {accounts.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200/80 p-10 text-center text-sm text-slate-400">
            暂无账号台账，点击右上角「新建账号」或「批量导入」
          </div>
        ) : (
          accounts.map((acc) => (
            <div
              key={acc.id}
              className="rounded-2xl bg-white border border-slate-200/80 p-3.5 sm:p-4 shadow-xs space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                      {acc.code}
                    </span>
                    <span className="font-semibold text-sm text-slate-900">
                      {acc.account_name}
                    </span>
                    {acc.email_type && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                        {acc.email_type}
                      </span>
                    )}
                    {acc.mailbox_mode && acc.mailbox_mode !== "none" && (
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                        {MAILBOX_LABELS[acc.mailbox_mode] || acc.mailbox_mode}
                      </span>
                    )}
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700">
                      在田 {acc.active_cycle_count || 0}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 space-y-0.5">
                    {acc.email && <p>邮箱：{acc.email}</p>}
                    {acc.registered_at && <p>注册时间：{acc.registered_at}</p>}
                    {acc.latest_expires_at && (
                      <p>最近到期：{acc.latest_expires_at}</p>
                    )}
                    {acc.notes && <p className="text-slate-600">备注：{acc.notes}</p>}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {acc.mailbox_mode === "custom_url" ? (
                    (() => {
                      const customUrl = getCustomMailboxUrl(acc);
                      return customUrl ? (
                        <a
                          href={customUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="打开自定义收件网址"
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null;
                    })()
                  ) : acc.mailbox_mode !== "none" ? (
                    <button
                      type="button"
                      onClick={() => openMailbox(acc)}
                      title="查看最新邮件"
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      收件箱
                    </button>
                  ) : null}
                  <button
                    onClick={() => openEdit(acc)}
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => handleDelete(acc)}
                    className="rounded-lg border border-slate-200 p-1.5 text-rose-500 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                <CopyChip
                  label={acc.account_name}
                  value={acc.account_name}
                  onCopied={onToast}
                />
                <CopyChip label={acc.code} value={acc.code} onCopied={onToast} />
                {acc.email && (
                  <CopyChip
                    label="邮箱"
                    value={acc.email}
                    onCopied={onToast}
                  />
                )}
                {acc.latest_expires_at && (
                  <CopyChip
                    label="到期时间"
                    value={acc.latest_expires_at}
                    onCopied={onToast}
                  />
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Create / Edit Account Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4">
          <form
            onSubmit={handleSaveAccount}
            className="w-full sm:max-w-lg max-h-[92vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-xl"
          >
            <div className="shrink-0 flex items-center justify-between px-5 pt-5 pb-3 border-b border-slate-100 bg-white z-20">
              <h3 className="text-base font-semibold text-slate-900">
                {editing ? "编辑账号" : "新建账号"}
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <ScrollFadeArea className="flex-1" scrollClassName="px-5 py-4 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    账号名称（主字段）*
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="Team-主力01"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    编号（#开头）
                  </label>
                  <input
                    type="text"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    邮箱
                  </label>
                  <input
                    type="text"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="user@example.com"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    邮箱类型
                  </label>
                  <input
                    type="text"
                    value={formEmailType}
                    onChange={(e) => setFormEmailType(e.target.value)}
                    placeholder="Outlook / Gmail / iCloud / CFWorker"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  注册时间（精确到分钟）
                </label>
                <input
                  type="datetime-local"
                  value={formRegisteredAt}
                  onChange={(e) => setFormRegisteredAt(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  备注
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {/* Structured Read-only Mailbox Viewer Config */}
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2.5">
                <label className="block text-xs font-semibold text-slate-700">
                  邮箱接码 / 收件箱配置（选择类型并填写对应值）
                </label>

                {/* One-line credential quick-fill */}
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={quickCredLine}
                    onChange={(e) => setQuickCredLine(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleParseCredentialLine();
                      }
                    }}
                    placeholder="一键粘贴解析：email----pass----clientId----refreshToken 或 email----https://..."
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-mono focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!quickCredLine.trim()}
                    onClick={handleParseCredentialLine}
                    className="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-slate-700 disabled:opacity-40"
                  >
                    识别填充
                  </button>
                </div>

                <select
                  value={formMailboxMode}
                  onChange={(e) => {
                    const next = e.target.value as MailboxMode;
                    setFormMailboxMode(next);
                    setMbCfg({});
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="none">不启用</option>
                  <option value="imap">标准 IMAP（Gmail / Outlook / iCloud / QQ / 163 / 自建）</option>
                  <option value="gmail_oauth">Gmail OAuth2（Google Refresh Token + 垃圾箱扫描）</option>
                  <option value="graph_oauth">Microsoft Graph OAuth2（Outlook / Hotmail）</option>
                  <option value="cfworker">Cloudflare Email Worker（自建域名邮箱 API）</option>
                  <option value="icloud_url">iCloud 转发收件链接（HTML 页面 / JSON API 渠道）</option>
                  <option value="remail">ReMail 收件服务（remail.best / 自定义地址）</option>
                  <option value="smailr">Smailr 收件服务（smailr.com / API Key）</option>
                  <option value="http_json">通用 HTTP JSON 接口（适配任意自定义邮箱 API）</option>
                  <option value="custom_url">自定义网址（点击邮箱图标直接在新窗口打开网页）</option>
                </select>

                {formMailboxMode === "imap" && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap gap-1.5">
                      {IMAP_PRESETS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() =>
                            setMbCfg((prev) => ({
                              ...prev,
                              host: p.host,
                              port: p.port,
                              secure: p.secure,
                            }))
                          }
                          className="rounded-md bg-white border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:border-emerald-400 hover:text-emerald-700"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={String(mbCfg.host || "")}
                        onChange={(e) => setCfgField("host", e.target.value)}
                        placeholder="IMAP 主机 (如 imap.gmail.com)"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        value={String(mbCfg.port ?? 993)}
                        onChange={(e) => setCfgField("port", Number(e.target.value))}
                        placeholder="端口 (993)"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={String(mbCfg.user || "")}
                        onChange={(e) => setCfgField("user", e.target.value)}
                        placeholder="用户名（留空默认用上方邮箱）"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="password"
                        value={String(mbCfg.pass || "")}
                        onChange={(e) => setCfgField("pass", e.target.value)}
                        placeholder="密码 / 应用专用授权码"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={mbCfg.include_spam !== false}
                        onChange={(e) => setCfgField("include_spam", e.target.checked)}
                        className="h-3.5 w-3.5 rounded text-emerald-600"
                      />
                      同时扫描垃圾邮件夹（Junk / Spam）防止漏收验证码
                    </label>
                  </div>
                )}

                {formMailboxMode === "gmail_oauth" && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={String(mbCfg.client_id || "")}
                        onChange={(e) => setCfgField("client_id", e.target.value)}
                        placeholder="Google OAuth Client ID"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="password"
                        value={String(mbCfg.client_secret || "")}
                        onChange={(e) => setCfgField("client_secret", e.target.value)}
                        placeholder="Google OAuth Client Secret"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={String(mbCfg.refresh_token || "")}
                      onChange={(e) => setCfgField("refresh_token", e.target.value)}
                      placeholder="Gmail OAuth2 Refresh Token"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={mbCfg.include_spam !== false}
                        onChange={(e) => setCfgField("include_spam", e.target.checked)}
                        className="h-3.5 w-3.5 rounded text-emerald-600"
                      />
                      包含垃圾箱邮件 (includeSpamTrash)
                    </label>
                  </div>
                )}

                {formMailboxMode === "graph_oauth" && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      value={String(mbCfg.client_id || "")}
                      onChange={(e) => setCfgField("client_id", e.target.value)}
                      placeholder="Microsoft Client ID（留空自动使用默认公共 Client ID）"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                    <textarea
                      rows={2}
                      value={String(mbCfg.refresh_token || "")}
                      onChange={(e) => setCfgField("refresh_token", e.target.value)}
                      placeholder="OAuth2 Refresh Token（支持轮换自动更新）"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                    <select
                      value={String(mbCfg.tenant || "consumers")}
                      onChange={(e) => setCfgField("tenant", e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="consumers">个人版 Outlook / Hotmail (consumers)</option>
                      <option value="common">通用 / 企业版 (common)</option>
                    </select>
                  </div>
                )}

                {formMailboxMode === "cfworker" && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="url"
                      value={String(mbCfg.base_url || "")}
                      onChange={(e) => setCfgField("base_url", e.target.value)}
                      placeholder="Worker 地址 (如 https://mail.yourdomain.com)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={String(mbCfg.auth_type || "bearer")}
                        onChange={(e) => setCfgField("auth_type", e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="bearer">用户 JWT (Bearer)</option>
                        <option value="admin_auth">管理员密钥 (x-admin-auth)</option>
                        <option value="custom_auth">访问密码 (x-custom-auth)</option>
                      </select>
                      <input
                        type="password"
                        value={String(mbCfg.token || "")}
                        onChange={(e) => setCfgField("token", e.target.value)}
                        placeholder="JWT / Admin Key"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                )}

                {formMailboxMode === "icloud_url" && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="url"
                      value={String(mbCfg.receive_url || "")}
                      onChange={(e) => setCfgField("receive_url", e.target.value)}
                      placeholder="iCloud 转发收件链接 (https://...，兼容 HTML 与 JSON 接口)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                )}

                {formMailboxMode === "remail" && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="password"
                      value={String(mbCfg.service_token || "")}
                      onChange={(e) => setCfgField("service_token", e.target.value)}
                      placeholder="ReMail Service Token"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                    <input
                      type="url"
                      value={String(mbCfg.base_url || "")}
                      onChange={(e) => setCfgField("base_url", e.target.value)}
                      placeholder="服务地址（留空默认 https://remail.best）"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                )}

                {formMailboxMode === "smailr" && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="password"
                      value={String(mbCfg.api_key || "")}
                      onChange={(e) => setCfgField("api_key", e.target.value)}
                      placeholder="Smailr API Key"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={String(mbCfg.mailbox_id || "")}
                        onChange={(e) => setCfgField("mailbox_id", e.target.value)}
                        placeholder="Mailbox ID（留空按邮箱自动匹配）"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                      />
                      <input
                        type="url"
                        value={String(mbCfg.base_url || "")}
                        onChange={(e) => setCfgField("base_url", e.target.value)}
                        placeholder="服务地址（默认 https://smailr.com）"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                )}

                {formMailboxMode === "http_json" && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="url"
                      value={String(mbCfg.url || "")}
                      onChange={(e) => setCfgField("url", e.target.value)}
                      placeholder="接口 URL（支持 {email} 占位符）"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={String(mbCfg.header_name || "Authorization")}
                        onChange={(e) => setCfgField("header_name", e.target.value)}
                        placeholder="鉴权 Header 名 (Authorization)"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="password"
                        value={String(mbCfg.token || "")}
                        onChange={(e) => setCfgField("token", e.target.value)}
                        placeholder="Token / API Key"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                )}

                {formMailboxMode === "custom_url" && (
                  <div className="space-y-1.5 pt-1">
                    <input
                      type="text"
                      value={String(mbCfg.url || "")}
                      onChange={(e) => setCfgField("url", e.target.value)}
                      placeholder="自定义收件/接码网址 (如 https://mail.example.com/inbox)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                    <p className="text-[11px] text-slate-500">
                      保存后，在账号列表点击邮箱图标将在新窗口直接打开此网址。
                    </p>
                  </div>
                )}
              </div>
            </ScrollFadeArea>
            <div className="shrink-0 flex gap-2 px-5 py-3.5 border-t border-slate-100 bg-white z-20">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="submit"
                className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                保存
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Batch Import Modal */}
      {showImport && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4">
          <div className="w-full sm:max-w-xl max-h-[90vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-xl">
            <div className="shrink-0 flex items-center justify-between px-5 pt-5 pb-3 border-b border-slate-100 bg-white z-20">
              <h3 className="text-base font-semibold text-slate-900">
                批量导入账号（---- 分隔）
              </h3>
              <button
                type="button"
                onClick={() => setShowImport(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <ScrollFadeArea className="flex-1" scrollClassName="px-5 py-4 space-y-3.5">
            <p className="text-xs text-slate-500">
              每行一条，格式：<code className="bg-slate-100 px-1 rounded">账号名称----邮箱----邮箱类型----备注</code>（编号将自动按 #001 递增生成）
            </p>
            <textarea
              rows={5}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={"Team-A----a@example.com----Outlook----主力号\nTeam-B----b@example.com----CFWorker----备用"}
              className="w-full rounded-xl border border-slate-300 p-3 text-xs font-mono"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handlePreviewImport}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                解析预览
              </button>
              <button
                type="button"
                disabled={!importText.trim()}
                onClick={handleConfirmImport}
                className="flex-1 rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                确认导入
              </button>
            </div>

            {importPreview.length > 0 && (
              <div className="rounded-xl border border-slate-200 overflow-hidden text-xs">
                <div className="bg-slate-50 px-3 py-2 font-semibold text-slate-700">
                  预览（共 {importPreview.length} 条）
                </div>
                <ScrollFadeArea scrollClassName="max-h-48 divide-y divide-slate-100">
                  {importPreview.map((p) => (
                    <div key={p.line} className="px-3 py-2 flex flex-wrap gap-2">
                      <span className="font-semibold">{p.account_name}</span>
                      <span className="text-slate-500">{p.email}</span>
                      {p.email_type && (
                        <span className="bg-slate-100 px-1.5 rounded">{p.email_type}</span>
                      )}
                      {p.notes && <span className="text-slate-400">{p.notes}</span>}
                    </div>
                  ))}
                </ScrollFadeArea>
              </div>
            )}
            </ScrollFadeArea>
          </div>
        </div>
      )}

      {/* Read-only Mailbox Drawer */}
      {mailAccount && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4">
          <div className="w-full sm:max-w-2xl max-h-[88vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-xl">
            <div className="shrink-0 px-5 pt-5 pb-3 border-b border-slate-100 bg-white z-20 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-slate-900 truncate">
                    只读收件箱 · {mailAccount.code} {mailAccount.account_name}
                  </h3>
                  <p className="text-xs text-slate-500 truncate">
                    {mailAccount.email} · {MAILBOX_LABELS[mailAccount.mailbox_mode] || mailAccount.mailbox_mode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMailAccount(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[150px]">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={mailSearch}
                  onChange={(e) => setMailSearch(e.target.value)}
                  placeholder="搜索主题、发件人或正文..."
                  className="w-full rounded-xl border border-slate-200 pl-8 pr-3 py-1.5 text-xs"
                />
              </div>
              <select
                value={mailLimit}
                onChange={(e) => {
                  const nextLimit = Number(e.target.value);
                  setMailLimit(nextLimit);
                  fetchMailbox(mailAccount, nextLimit);
                }}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value={15}>最近 15 封</option>
                <option value={30}>最近 30 封</option>
                <option value={50}>最近 50 封</option>
              </select>
              <button
                type="button"
                onClick={() => setMailAutoRefresh((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                  mailAutoRefresh
                    ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    mailAutoRefresh ? "bg-emerald-500 animate-pulse" : "bg-slate-300"
                  }`}
                />
                {mailAutoRefresh ? "自动刷新中(5s)" : "自动刷新"}
              </button>
              <button
                type="button"
                onClick={() => fetchMailbox(mailAccount, mailLimit)}
                disabled={mailLoading}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${mailLoading ? "animate-spin" : ""}`} />
                刷新
              </button>
              </div>
            </div>

            <ScrollFadeArea className="flex-1" scrollClassName="px-5 py-3">
              {mailLoading ? (
                <div className="py-12 text-center text-sm text-slate-400">
                  拉取最近邮件中...
                </div>
              ) : mailError ? (
                <div className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">
                  {mailError}
                </div>
              ) : visibleMessages.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-400">
                  暂无匹配邮件
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Latest Email Highlight */}
                  {(() => {
                    const latest = visibleMessages[0];
                    return (
                      <div className="rounded-xl border border-emerald-200/90 bg-emerald-50/40 p-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="shrink-0 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                              最新邮件
                            </span>
                            <span className="font-semibold text-sm text-slate-900">
                              {latest.subject}
                            </span>
                          </div>
                          {latest.code && (
                            <CopyChip
                              label={`验证码 ${latest.code}`}
                              value={latest.code}
                              onCopied={onToast}
                              className="border-emerald-400 bg-white text-emerald-700 font-semibold shrink-0 shadow-2xs"
                            />
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span>{latest.from} · {latest.date}</span>
                          {latest.folder && latest.folder !== "INBOX" && (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                              {latest.folder}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-700 whitespace-pre-wrap break-words bg-white/90 border border-emerald-100 rounded-lg p-3 leading-relaxed">
                          {latest.body || latest.snippet}
                        </p>
                      </div>
                    );
                  })()}

                  {/* Earlier Emails */}
                  {visibleMessages.length > 1 && (
                    <div>
                      <div className="text-[11px] font-semibold text-slate-400 mb-1">
                        历史邮件 ({visibleMessages.length - 1})
                      </div>
                      <div className="divide-y divide-slate-100">
                        {visibleMessages.slice(1).map((m) => (
                          <div key={m.id} className="py-3 space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="font-semibold text-sm text-slate-900">
                                {m.subject}
                              </div>
                              {m.code && (
                                <CopyChip
                                  label={`验证码 ${m.code}`}
                                  value={m.code}
                                  onCopied={onToast}
                                  className="border-emerald-300 bg-emerald-50 text-emerald-700 shrink-0"
                                />
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                              <span>{m.from} · {m.date}</span>
                              {m.folder && m.folder !== "INBOX" && (
                                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                                  {m.folder}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-600 whitespace-pre-wrap break-words bg-slate-50 rounded-lg p-2.5">
                              {m.body || m.snippet}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </ScrollFadeArea>
          </div>
        </div>
      )}
    </div>
  );
};
