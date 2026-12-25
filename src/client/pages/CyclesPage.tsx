import React, { useEffect, useState } from "react";
import {
  DollarSign,
  Edit3,
  ExternalLink,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Tag as TagIcon,
  Trash2,
  UserCog,
} from "lucide-react";
import type { Account, Cycle, MailboxMode, Tag } from "../../server/types";
import { apiFetch, formatMoney } from "../api";
import { CopyChip } from "../components/CopyChip";
import { MAILBOX_MODE_LABELS } from "../components/MailboxListEditor";

interface CyclesPageProps {
  refreshKey: number;
  currencySymbol: string;
  accounts: Account[];
  tags: Tag[];
  onTagsChanged: () => void;
  onNewCycle: () => void;
  onEditCycle: (cycle: Cycle) => void;
  onEditAccount: (account: Account) => void;
  onSellCycle: (cycle: Cycle) => void;
  onRenewCycle: (cycle: Cycle) => void;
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

const STATUS_LABELS: Record<string, { text: string; cls: string }> = {
  active: { text: "进行中", cls: "bg-emerald-50 text-emerald-700" },
  renewed: { text: "已续期", cls: "bg-blue-50 text-blue-700" },
  expired: { text: "已过期", cls: "bg-slate-100 text-slate-600" },
  cancelled: { text: "已取消", cls: "bg-rose-50 text-rose-600" },
};

export const CyclesPage: React.FC<CyclesPageProps> = ({
  refreshKey,
  currencySymbol,
  accounts,
  tags,
  onTagsChanged,
  onNewCycle,
  onEditCycle,
  onEditAccount,
  onSellCycle,
  onRenewCycle,
  onToast,
}) => {
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [statusFilter, setStatusFilter] = useState("active");
  const [tagFilter, setTagFilter] = useState<string>("");
  const [query, setQuery] = useState("");
  const [newTagName, setNewTagName] = useState("");
  const [newTagColor, setNewTagColor] = useState("#10b981");
  const [showTagBar, setShowTagBar] = useState(false);

  const loadCycles = () => {
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (tagFilter) params.set("tag_id", tagFilter);
    if (query.trim()) params.set("q", query.trim());
    apiFetch<{ cycles: Cycle[] }>(`/api/cycles?${params.toString()}`)
      .then((res) => setCycles(res.cycles))
      .catch((err) => onToast(err instanceof Error ? err.message : "加载失败"));
  };

  useEffect(() => {
    loadCycles();
  }, [statusFilter, tagFilter, refreshKey]);

  const handleDelete = async (cycle: Cycle) => {
    if (!confirm(`确定删除 ${cycle.account_code} ${cycle.account_name} 的该条周期记录？`)) {
      return;
    }
    try {
      await apiFetch(`/api/cycles/${cycle.id}`, { method: "DELETE" });
      onToast("已删除周期记录");
      loadCycles();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除失败");
    }
  };

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    try {
      await apiFetch("/api/tags", {
        method: "POST",
        body: JSON.stringify({ name: newTagName.trim(), color: newTagColor }),
      });
      setNewTagName("");
      onTagsChanged();
      onToast("标签已创建");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "创建标签失败");
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5 sm:p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {[
              { k: "active", label: "进行中" },
              { k: "renewed", label: "已续期" },
              { k: "all", label: "全部" },
            ].map((tab) => (
              <button
                key={tab.k}
                onClick={() => setStatusFilter(tab.k)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition shrink-0 ${
                  statusFilter === tab.k
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowTagBar((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <TagIcon className="h-3.5 w-3.5" />
              标签管理
            </button>
            <button
              onClick={onNewCycle}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              种菜
            </button>
          </div>
        </div>

        {/* Search & Tag Filter */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && loadCycles()}
              placeholder="搜索 #编号、账号名称、邮箱、标签或备注..."
              className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-xs sm:text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <select
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm"
          >
            <option value="">全部标签</option>
            {tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        {/* Tag Creator Drawer */}
        {showTagBar && (
          <form
            onSubmit={handleCreateTag}
            className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100"
          >
            <input
              type="text"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              placeholder="新标签名（如：长期客户）"
              className="flex-1 min-w-[140px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <input
              type="color"
              value={newTagColor}
              onChange={(e) => setNewTagColor(e.target.value)}
              className="h-8 w-10 rounded border border-slate-200 cursor-pointer"
            />
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
            >
              添加标签
            </button>
          </form>
        )}
      </div>

      {/* Responsive Cards List */}
      <div className="space-y-2.5">
        {cycles.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200/80 p-10 text-center text-sm text-slate-400">
            暂无符合条件的种菜周期记录
          </div>
        ) : (
          cycles.map((c) => {
            const st = STATUS_LABELS[c.status] || STATUS_LABELS.active;
            const displayTitle = c.account_name
              ? `${c.account_code} ${c.account_name}`
              : `${c.account_code}`;
            const summaryText = `${displayTitle} | 到期 ${c.expires_at}`;
            const linkedAccount = accounts.find((a) => a.id === c.account_id);
            const mbList =
              c.account_mailboxes && c.account_mailboxes.length > 0
                ? c.account_mailboxes
                : linkedAccount?.mailboxes && linkedAccount.mailboxes.length > 0
                  ? linkedAccount.mailboxes
                  : c.account_email
                    ? [
                        {
                          label: "",
                          email: c.account_email,
                          email_type: linkedAccount?.email_type || "",
                          mailbox_mode: linkedAccount?.mailbox_mode || ("none" as const),
                          mailbox_config: linkedAccount?.mailbox_config || "{}",
                        },
                      ]
                    : [];
            return (
              <div
                key={c.id}
                className="rounded-2xl bg-white border border-slate-200/80 p-3.5 sm:p-4 shadow-xs space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                        {c.account_code}
                      </span>
                      {c.account_name && (
                        <span className="font-semibold text-sm text-slate-900">
                          {c.account_name}
                        </span>
                      )}
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${st.cls}`}>
                        {st.text}
                      </span>
                      {c.is_sold === 1 && (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                          已售 {formatMoney(c.sale_price, currencySymbol)}
                        </span>
                      )}
                      {c.tags?.map((t) => (
                        <span
                          key={t.id}
                          className="rounded-full px-2 py-0.5 text-[11px] font-medium text-white"
                          style={{ backgroundColor: t.color }}
                        >
                          {t.name}
                        </span>
                      ))}
                    </div>

                    {/* Account info & per-mailbox list + edit account entry */}
                    <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 p-2.5 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          <span className="font-semibold text-slate-700">
                            账号信息
                          </span>
                          {linkedAccount?.registered_at && (
                            <span>注册：{linkedAccount.registered_at}</span>
                          )}
                          {linkedAccount?.notes && (
                            <span className="text-slate-600">
                              账号备注：{linkedAccount.notes}
                            </span>
                          )}
                        </div>
                        {linkedAccount && (
                          <button
                            type="button"
                            onClick={() => onEditAccount(linkedAccount)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:border-emerald-300 hover:text-emerald-700 transition"
                          >
                            <UserCog className="h-3 w-3" />
                            编辑账号
                          </button>
                        )}
                      </div>

                      {mbList.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {mbList.map((mb, idx) => {
                            const customUrl = getCustomMailboxUrl(mb);
                            return (
                              <div
                                key={mb.id || `${c.id}-mb-${idx}`}
                                className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-white border border-slate-200/80 px-2 py-1 text-[11px]"
                              >
                                {mb.label && (
                                  <span
                                    className={`rounded px-1.5 py-0.2 font-medium ${
                                      mb.label === "母号"
                                        ? "bg-emerald-100/80 text-emerald-800"
                                        : "bg-slate-200/80 text-slate-700"
                                    }`}
                                  >
                                    {mb.label}
                                  </span>
                                )}
                                <span className="font-mono text-slate-800 break-all">
                                  {mb.email || "(未填邮箱)"}
                                </span>
                                {mb.email_type && (
                                  <span className="rounded bg-slate-100 px-1 text-[10px] text-slate-500">
                                    {mb.email_type}
                                  </span>
                                )}
                                {mb.mailbox_mode && mb.mailbox_mode !== "none" && (
                                  <span className="rounded bg-blue-50 px-1 text-[10px] font-medium text-blue-700">
                                    {MAILBOX_MODE_LABELS[mb.mailbox_mode] || mb.mailbox_mode}
                                  </span>
                                )}
                                {mb.email && (
                                  <CopyChip
                                    label="复制"
                                    value={mb.email}
                                    onCopied={onToast}
                                    className="py-0 px-1.5 text-[10px]"
                                  />
                                )}
                                {customUrl && (
                                  <a
                                    href={customUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="打开自定义收件网址"
                                    className="inline-flex items-center gap-0.5 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 hover:bg-blue-100"
                                  >
                                    <Mail className="h-3 w-3" />
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-400">
                          暂未配置邮箱，点击右侧「编辑账号」添加
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>
                        种菜：<span className="font-mono text-slate-700">{c.planted_at}</span>
                      </span>
                      <span>
                        到期：<span className="font-mono text-slate-900 font-medium">{c.expires_at}</span>
                      </span>
                      <span>
                        成本：{formatMoney(c.cost, currencySymbol)}
                      </span>
                    </div>

                    {c.notes && (
                      <p className="text-xs text-slate-500 bg-slate-50 rounded-lg px-2.5 py-1.5">
                        备注：{c.notes}
                      </p>
                    )}
                  </div>

                  {c.status === "active" && (
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                        (c.days_left ?? 0) < 0
                          ? "bg-rose-100 text-rose-700"
                          : (c.days_left ?? 0) <= c.remind_days
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {(c.days_left ?? 0) < 0
                        ? `过期 ${Math.abs(c.days_left ?? 0)} 天`
                        : (c.days_left ?? 0) === 0
                          ? "今日到期"
                          : `剩 ${c.days_left} 天`}
                    </span>
                  )}
                </div>

                {/* Copy & Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap gap-1.5">
                    <CopyChip
                      label={c.account_code || "#编号"}
                      value={c.account_code || ""}
                      onCopied={onToast}
                    />
                    {c.account_name && (
                      <CopyChip
                        label={c.account_name}
                        value={c.account_name}
                        onCopied={onToast}
                      />
                    )}
                    {mbList[0]?.email && (
                      <CopyChip
                        label={mbList[0].label ? `${mbList[0].label}邮箱` : "邮箱"}
                        value={mbList[0].email}
                        onCopied={onToast}
                      />
                    )}
                    <CopyChip
                      label="到期时间"
                      value={c.expires_at}
                      onCopied={onToast}
                    />
                    <CopyChip
                      label="摘要"
                      value={summaryText}
                      onCopied={onToast}
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    {c.status === "active" && (
                      <button
                        onClick={() => onRenewCycle(c)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        续期1月
                      </button>
                    )}
                    <button
                      onClick={() => onSellCycle(c)}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                    >
                      <DollarSign className="h-3.5 w-3.5" />
                      {c.is_sold ? "改售价" : "售出"}
                    </button>
                    <button
                      onClick={() => onEditCycle(c)}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                      title="编辑"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => handleDelete(c)}
                      className="rounded-lg border border-slate-200 p-1.5 text-rose-500 hover:bg-rose-50"
                      title="删除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
