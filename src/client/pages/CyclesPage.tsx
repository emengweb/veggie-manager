import React, { useEffect, useState } from "react";
import {
  DollarSign,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  Tag as TagIcon,
  Trash2,
} from "lucide-react";
import type { Cycle, Tag } from "../../server/types";
import { apiFetch, formatMoney } from "../api";
import { CopyChip } from "../components/CopyChip";

interface CyclesPageProps {
  refreshKey: number;
  currencySymbol: string;
  tags: Tag[];
  onTagsChanged: () => void;
  onNewCycle: () => void;
  onEditCycle: (cycle: Cycle) => void;
  onSellCycle: (cycle: Cycle) => void;
  onRenewCycle: (cycle: Cycle) => void;
  onToast: (msg: string) => void;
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
  tags,
  onTagsChanged,
  onNewCycle,
  onEditCycle,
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
              placeholder="搜索账号名称、#编号、邮箱或备注..."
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
            const summaryText = `${c.account_code} ${c.account_name} | 到期 ${c.expires_at}`;
            return (
              <div
                key={c.id}
                className="rounded-2xl bg-white border border-slate-200/80 p-3.5 sm:p-4 shadow-xs space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                        {c.account_code}
                      </span>
                      <span className="font-semibold text-sm text-slate-900">
                        {c.account_name}
                      </span>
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
                      label={c.account_name || "名称"}
                      value={c.account_name || ""}
                      onCopied={onToast}
                    />
                    <CopyChip
                      label={c.account_code || "#编号"}
                      value={c.account_code || ""}
                      onCopied={onToast}
                    />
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
