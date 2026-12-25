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
import type {
  Account,
  AccountMailbox,
  MailboxMode,
  MailMessage,
} from "../../server/types";
import {
  apiFetch,
  formatLocalDateTimeInput,
  fromDateTimeInput,
  nowDateTimeMinute,
} from "../api";
import { CopyChip } from "../components/CopyChip";
import {
  createEmptyMailboxDraft,
  MAILBOX_MODE_LABELS,
  MailboxDraft,
  MailboxListEditor,
  serializeMailboxDrafts,
  toMailboxDrafts,
} from "../components/MailboxListEditor";
import { ScrollFadeArea } from "../components/ScrollFadeArea";

interface AccountsPageProps {
  refreshKey: number;
  onChanged: () => void;
  onToast: (msg: string) => void;
}

function getCustomMailboxUrl(mb: {
  mailbox_mode?: MailboxMode;
  mailbox_config?: string;
}): string | null {
  if (mb.mailbox_mode !== "custom_url") return null;
  try {
    const cfg = JSON.parse(mb.mailbox_config || "{}") as { url?: string };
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

function getAccountMailboxes(acc: Account): AccountMailbox[] {
  if (acc.mailboxes && acc.mailboxes.length > 0) {
    return acc.mailboxes;
  }
  if (acc.email || (acc.mailbox_mode && acc.mailbox_mode !== "none")) {
    return [
      {
        id: 0,
        account_id: acc.id,
        label: "",
        email: acc.email || "",
        email_type: acc.email_type || "",
        mailbox_mode: acc.mailbox_mode || "none",
        mailbox_config: acc.mailbox_config || "{}",
        sort_order: 0,
        created_at: acc.created_at,
        updated_at: acc.updated_at,
      },
    ];
  }
  return [];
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
  const [formMailboxes, setFormMailboxes] = useState<MailboxDraft[]>([
    createEmptyMailboxDraft(0),
  ]);
  const [formRegisteredAt, setFormRegisteredAt] = useState("");
  const [formNotes, setFormNotes] = useState("");

  // Batch Import Modal
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState("");
  const [importPreview, setImportPreview] = useState<
    { line: number; account_name: string; email: string; email_type: string; notes: string }[]
  >([]);

  // Read-only Inbox Modal (per-mailbox)
  const [mailAccount, setMailAccount] = useState<Account | null>(null);
  const [mailTarget, setMailTarget] = useState<AccountMailbox | null>(null);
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

  const openCreate = () => {
    setEditing(null);
    setFormCode(nextCode);
    setFormName("");
    setFormMailboxes([createEmptyMailboxDraft(0)]);
    setFormRegisteredAt(formatLocalDateTimeInput(nowDateTimeMinute()));
    setFormNotes("");
    setShowForm(true);
  };

  const openEdit = (acc: Account) => {
    setEditing(acc);
    setFormCode(acc.code);
    setFormName(acc.account_name || "");
    const existingList = getAccountMailboxes(acc);
    setFormMailboxes(toMailboxDrafts(existingList));
    setFormRegisteredAt(
      acc.registered_at ? formatLocalDateTimeInput(acc.registered_at) : ""
    );
    setFormNotes(acc.notes || "");
    setShowForm(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      code: formCode,
      account_name: formName,
      registered_at: formRegisteredAt ? fromDateTimeInput(formRegisteredAt) : null,
      notes: formNotes,
      mailboxes: serializeMailboxDrafts(formMailboxes),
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
    const label = acc.account_name ? `${acc.code} ${acc.account_name}` : acc.code;
    if (!confirm(`确定删除账号 ${label} 及其关联周期？`)) {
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

  const fetchMailbox = async (
    acc: Account,
    mb: AccountMailbox | null,
    limit = mailLimit
  ) => {
    setMailLoading(true);
    setMailError("");
    try {
      const mbParam = mb && mb.id && mb.id > 0 ? `&mailbox_id=${mb.id}` : "";
      const res = await apiFetch<{
        configured: boolean;
        messages: MailMessage[];
        message?: string;
        error?: string;
      }>(`/api/accounts/${acc.id}/messages?limit=${limit}${mbParam}`);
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

  useEffect(() => {
    if (!mailAccount || !mailAutoRefresh) return;
    const timer = setInterval(() => {
      fetchMailbox(mailAccount, mailTarget, mailLimit);
    }, 5000);
    return () => clearInterval(timer);
  }, [mailAccount, mailTarget, mailAutoRefresh, mailLimit]);

  const openMailbox = (acc: Account, mb: AccountMailbox | null) => {
    setMailAccount(acc);
    setMailTarget(mb);
    setMailSearch("");
    setMailAutoRefresh(false);
    fetchMailbox(acc, mb, mailLimit);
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
            placeholder="搜索 #编号、账号名称、邮箱、标签或备注..."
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
            暂无账号，点击右上角「新建账号」或「批量导入」
          </div>
        ) : (
          accounts.map((acc) => {
            const mbList = getAccountMailboxes(acc);
            const displayTitle = acc.account_name
              ? `${acc.code} ${acc.account_name}`
              : acc.code;
            const mbSummary = mbList
              .map((m) => (m.label && m.email ? `${m.label}:${m.email}` : m.email || m.label))
              .filter(Boolean)
              .join(" / ");
            const summaryParts = [
              displayTitle,
              acc.latest_expires_at ? `到期 ${acc.latest_expires_at}` : "",
              mbSummary,
            ].filter(Boolean);
            const summaryText = summaryParts.join(" | ");
            return (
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
                      {acc.account_name && (
                        <span className="font-semibold text-sm text-slate-900">
                          {acc.account_name}
                        </span>
                      )}
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700">
                        在田 {acc.active_cycle_count || 0}
                      </span>
                      {mbList.length > 0 && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                          {mbList.length} 个邮箱
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 space-y-0.5">
                      {acc.registered_at && <p>注册时间：{acc.registered_at}</p>}
                      {acc.latest_expires_at && (
                        <p>最近到期：{acc.latest_expires_at}</p>
                      )}
                      {acc.notes && <p className="text-slate-600">备注：{acc.notes}</p>}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => openEdit(acc)}
                      title="编辑账号"
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => handleDelete(acc)}
                      title="删除账号"
                      className="rounded-lg border border-slate-200 p-1.5 text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Per-mailbox list with individual tags & inbox actions */}
                {mbList.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {mbList.map((mb, idx) => {
                      const customUrl = getCustomMailboxUrl(mb);
                      return (
                        <div
                          key={mb.id || `${acc.id}-mb-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50/80 border border-slate-100 px-2.5 py-1.5"
                        >
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0 text-xs">
                            {mb.label && (
                              <span
                                className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                                  mb.label === "母号"
                                    ? "bg-emerald-100/80 text-emerald-800"
                                    : "bg-slate-200/80 text-slate-700"
                                }`}
                              >
                                {mb.label}
                              </span>
                            )}
                            <span className="font-mono text-slate-800 break-all">
                              {mb.email || "(未填写邮箱)"}
                            </span>
                            {mb.email_type && (
                              <span className="rounded-full bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-500">
                                {mb.email_type}
                              </span>
                            )}
                            {mb.mailbox_mode && mb.mailbox_mode !== "none" && (
                              <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                                {MAILBOX_MODE_LABELS[mb.mailbox_mode] || mb.mailbox_mode}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {mb.email && (
                              <CopyChip
                                label="复制"
                                value={mb.email}
                                onCopied={onToast}
                                className="py-0.5 text-[11px]"
                              />
                            )}
                            {mb.mailbox_mode === "custom_url" ? (
                              customUrl ? (
                                <a
                                  href={customUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="打开自定义收件网址"
                                  className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100"
                                >
                                  <Mail className="h-3.5 w-3.5" />
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : null
                            ) : mb.mailbox_mode && mb.mailbox_mode !== "none" ? (
                              <button
                                type="button"
                                onClick={() => openMailbox(acc, mb)}
                                title="查看该邮箱最新邮件"
                                className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100"
                              >
                                <Mail className="h-3.5 w-3.5" />
                                收件箱
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                  <CopyChip label={acc.code} value={acc.code} onCopied={onToast} />
                  {acc.account_name && (
                    <CopyChip
                      label={acc.account_name}
                      value={acc.account_name}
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
                  <CopyChip
                    label="摘要"
                    value={summaryText}
                    onCopied={onToast}
                  />
                </div>
              </div>
            );
          })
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
              {/* 编号在前，账号名称（可选）在后 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    编号（#开头）
                  </label>
                  <input
                    type="text"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="#001"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    账号名称（可选）
                  </label>
                  <input
                    type="text"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="留空则按编号显示"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Multi-mailbox & per-email OTP/inbox config */}
              <MailboxListEditor
                value={formMailboxes}
                onChange={setFormMailboxes}
                onToast={onToast}
              />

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
                    只读收件箱 · {mailAccount.code}
                    {mailAccount.account_name ? ` ${mailAccount.account_name}` : ""}
                  </h3>
                  <p className="text-xs text-slate-500 truncate">
                    {mailTarget?.label ? `[${mailTarget.label}] ` : ""}
                    {mailTarget?.email || mailAccount.email} ·{" "}
                    {MAILBOX_MODE_LABELS[
                      mailTarget?.mailbox_mode || mailAccount.mailbox_mode
                    ] ||
                      mailTarget?.mailbox_mode ||
                      mailAccount.mailbox_mode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMailAccount(null);
                    setMailTarget(null);
                  }}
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
                    fetchMailbox(mailAccount, mailTarget, nextLimit);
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
                  onClick={() => fetchMailbox(mailAccount, mailTarget, mailLimit)}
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
