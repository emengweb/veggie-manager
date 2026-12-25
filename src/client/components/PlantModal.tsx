import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  Sprout,
  X,
  XCircle,
} from "lucide-react";
import type {
  Account,
  AppSettings,
  Cycle,
  CycleMode,
  SuitabilityEvaluation,
  Tag,
} from "../../server/types";
import {
  apiFetch,
  formatLocalDateTimeInput,
  fromDateTimeInput,
  nowDateTimeMinute,
} from "../api";
import {
  createEmptyMailboxDraft,
  MailboxDraft,
  MailboxListEditor,
  serializeMailboxDrafts,
  toMailboxDrafts,
} from "./MailboxListEditor";
import { ScrollFadeArea } from "./ScrollFadeArea";

const TAG_COLOR_PRESETS = [
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
  "#f59e0b",
  "#ec4899",
  "#64748b",
];

interface PlantModalProps {
  initialDate?: string; // YYYY-MM-DD (optional, from calendar click)
  editingCycle?: Cycle | null;
  accounts: Account[];
  nextCode: string;
  tags: Tag[];
  settings: AppSettings;
  onTagsChanged?: () => void;
  onClose: () => void;
  onSuccess: () => void;
  onToast: (msg: string) => void;
}

export const PlantModal: React.FC<PlantModalProps> = ({
  initialDate,
  editingCycle,
  accounts,
  nextCode,
  tags,
  settings,
  onTagsChanged,
  onClose,
  onSuccess,
  onToast,
}) => {
  const isEdit = Boolean(editingCycle);
  const defaultNow = nowDateTimeMinute();
  const initialPlanted = editingCycle
    ? editingCycle.planted_at
    : initialDate
      ? `${initialDate} ${defaultNow.slice(11, 16)}`
      : defaultNow;

  // 新建种菜默认选中左侧「快速新建账号」tab
  const [useExistingAccount, setUseExistingAccount] = useState(isEdit);
  const [accountId, setAccountId] = useState<string>(
    editingCycle
      ? String(editingCycle.account_id)
      : accounts[0]
        ? String(accounts[0].id)
        : ""
  );
  const editingAccount = editingCycle
    ? accounts.find((a) => a.id === editingCycle.account_id)
    : undefined;
  const initialEditMailboxes = editingCycle
    ? editingCycle.account_mailboxes && editingCycle.account_mailboxes.length > 0
      ? editingCycle.account_mailboxes
      : editingAccount?.mailboxes && editingAccount.mailboxes.length > 0
        ? editingAccount.mailboxes
        : editingCycle.account_email
          ? [
              {
                label: "",
                email: editingCycle.account_email,
                email_type: editingAccount?.email_type || "",
                mailbox_mode: editingAccount?.mailbox_mode || ("none" as const),
                mailbox_config: editingAccount?.mailbox_config || "{}",
              },
            ]
          : []
    : [];

  const [accountCode, setAccountCode] = useState(
    editingCycle ? editingCycle.account_code || editingAccount?.code || nextCode : nextCode
  );
  const [accountName, setAccountName] = useState(
    editingCycle ? editingCycle.account_name ?? editingAccount?.account_name ?? "" : ""
  );
  const [mailboxes, setMailboxes] = useState<MailboxDraft[]>(() =>
    editingCycle ? toMailboxDrafts(initialEditMailboxes) : [createEmptyMailboxDraft(0)]
  );

  const [plantedAt, setPlantedAt] = useState(
    formatLocalDateTimeInput(initialPlanted)
  );
  const [expiresAt, setExpiresAt] = useState(
    editingCycle ? formatLocalDateTimeInput(editingCycle.expires_at) : ""
  );
  const [customExpiry, setCustomExpiry] = useState(Boolean(editingCycle));
  const [cycleMode, setCycleMode] = useState<CycleMode>(
    editingCycle?.cycle_mode || settings.default_cycle_mode
  );
  const [remindDays, setRemindDays] = useState(
    String(editingCycle?.remind_days ?? settings.remind_days)
  );
  const [cost, setCost] = useState(
    String(editingCycle?.cost ?? settings.default_cost)
  );
  const [isSold, setIsSold] = useState(Boolean(editingCycle?.is_sold));
  const [salePrice, setSalePrice] = useState(
    editingCycle?.sale_price !== null && editingCycle?.sale_price !== undefined
      ? String(editingCycle.sale_price)
      : ""
  );
  const [soldAt, setSoldAt] = useState(
    formatLocalDateTimeInput(editingCycle?.sold_at || defaultNow)
  );

  // Local tags list synced with props + inline custom tag creation
  const [localTags, setLocalTags] = useState<Tag[]>(tags);
  useEffect(() => {
    setLocalTags(tags);
  }, [tags]);

  const [selectedTags, setSelectedTags] = useState<number[]>(
    editingCycle?.tags?.map((t) => t.id) || []
  );
  const [customTagName, setCustomTagName] = useState("");
  const [customTagColor, setCustomTagColor] = useState(TAG_COLOR_PRESETS[0]);
  const [creatingTag, setCreatingTag] = useState(false);

  const [notes, setNotes] = useState(editingCycle?.notes || "");
  const [evaluation, setEvaluation] = useState<SuitabilityEvaluation | null>(
    null
  );
  const [saving, setSaving] = useState(false);

  // Live suitability evaluation whenever plantedAt date or cycleMode changes
  useEffect(() => {
    const datePart = plantedAt.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return;
    apiFetch<SuitabilityEvaluation>(
      `/api/calendar/evaluate?date=${datePart}&mode=${cycleMode}`
    )
      .then((res) => {
        setEvaluation(res);
        if (!customExpiry) {
          const timePart = plantedAt.slice(11, 16) || "00:00";
          setExpiresAt(`${res.expiry_date}T${timePart}`);
        }
      })
      .catch(() => {});
  }, [plantedAt, cycleMode, customExpiry]);

  const toggleTag = (id: number) => {
    setSelectedTags((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAddCustomTag = async () => {
    const name = customTagName.trim();
    if (!name || creatingTag) return;

    const existing = localTags.find(
      (t) => t.name.toLowerCase() === name.toLowerCase()
    );
    if (existing) {
      if (!selectedTags.includes(existing.id)) {
        setSelectedTags((prev) => [...prev, existing.id]);
      }
      setCustomTagName("");
      return;
    }

    setCreatingTag(true);
    try {
      const res = await apiFetch<{ tag: Tag }>("/api/tags", {
        method: "POST",
        body: JSON.stringify({ name, color: customTagColor }),
      });
      setLocalTags((prev) => [...prev, res.tag]);
      setSelectedTags((prev) => [...prev, res.tag.id]);
      setCustomTagName("");
      onTagsChanged?.();
      onToast(`已创建并选中标签「${res.tag.name}」`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "创建标签失败");
    } finally {
      setCreatingTag(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        planted_at: fromDateTimeInput(plantedAt),
        expires_at: expiresAt ? fromDateTimeInput(expiresAt) : undefined,
        cycle_mode: cycleMode,
        remind_days: Number(remindDays) || settings.remind_days,
        cost: Number(cost) || 0,
        is_sold: isSold,
        sale_price: isSold ? Number(salePrice) || 0 : null,
        sold_at: isSold ? fromDateTimeInput(soldAt) : null,
        notes,
        tag_ids: selectedTags,
      };

      if (isEdit && editingCycle) {
        payload.account_code = accountCode;
        payload.account_name = accountName;
        payload.mailboxes = serializeMailboxDrafts(mailboxes);
        await apiFetch(`/api/cycles/${editingCycle.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        onToast("周期与账号邮箱信息已更新");
      } else {
        if (useExistingAccount && accountId) {
          payload.account_id = Number(accountId);
        } else {
          payload.account_code = accountCode;
          payload.account_name = accountName;
          payload.mailboxes = serializeMailboxDrafts(mailboxes);
        }
        await apiFetch("/api/cycles", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        onToast("种菜成功！");
      }
      onSuccess();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-lg max-h-[92vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-xl"
      >
        {/* Fixed Header (never leaks scrolled content) */}
        <div className="shrink-0 flex items-center justify-between px-5 pt-5 pb-3 border-b border-slate-100 bg-white z-20">
          <div className="flex items-center gap-2">
            <Sprout className="h-5 w-5 text-emerald-600" />
            <h3 className="text-base font-semibold text-slate-900">
              {isEdit ? "编辑种菜周期" : "新建种菜"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body with Top/Bottom Fade Masks */}
        <ScrollFadeArea
          className="flex-1"
          scrollClassName="px-5 py-4 space-y-4"
        >
          {!isEdit && (
            <div className="rounded-xl bg-slate-50 p-3 space-y-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setUseExistingAccount(false)}
                  className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition ${
                    !useExistingAccount
                      ? "bg-emerald-600 text-white"
                      : "bg-white text-slate-600 border border-slate-200"
                  }`}
                >
                  快速新建账号
                </button>
                <button
                  type="button"
                  onClick={() => setUseExistingAccount(true)}
                  disabled={accounts.length === 0}
                  className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition ${
                    useExistingAccount
                      ? "bg-emerald-600 text-white"
                      : "bg-white text-slate-600 border border-slate-200 disabled:opacity-40"
                  }`}
                >
                  选择已有账号
                </button>
              </div>

              {useExistingAccount ? (
                <select
                  required
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code}
                      {a.account_name ? ` · ${a.account_name}` : ""}
                      {a.email ? ` (${a.email})` : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        编号（#开头）
                      </label>
                      <input
                        type="text"
                        value={accountCode}
                        onChange={(e) => setAccountCode(e.target.value)}
                        placeholder="#001"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        账号名称（可选）
                      </label>
                      <input
                        type="text"
                        value={accountName}
                        onChange={(e) => setAccountName(e.target.value)}
                        placeholder="留空则按编号显示"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  <MailboxListEditor
                    value={mailboxes}
                    onChange={setMailboxes}
                    onToast={onToast}
                  />
                </div>
              )}
            </div>
          )}

          {isEdit && (
            <div className="rounded-xl bg-slate-50 p-3 space-y-3">
              <div className="text-xs font-semibold text-slate-700">
                关联账号与邮箱信息
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    编号（#开头）
                  </label>
                  <input
                    type="text"
                    value={accountCode}
                    onChange={(e) => setAccountCode(e.target.value)}
                    placeholder="#001"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    账号名称（可选）
                  </label>
                  <input
                    type="text"
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    placeholder="留空则按编号显示"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <MailboxListEditor
                value={mailboxes}
                onChange={setMailboxes}
                onToast={onToast}
              />
            </div>
          )}

          {/* Live suitability preview */}
          {evaluation && (
            <div
              className={`rounded-xl p-3 text-xs border ${
                evaluation.level === "suitable"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : evaluation.level === "caution"
                    ? "bg-amber-50 border-amber-200 text-amber-800"
                    : "bg-rose-50 border-rose-200 text-rose-800"
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold mb-1">
                {evaluation.level === "suitable" && (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                )}
                {evaluation.level === "caution" && (
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                )}
                {evaluation.level === "unsuitable" && (
                  <XCircle className="h-4 w-4 text-rose-600" />
                )}
                <span>
                  预计到期：{evaluation.expiry_date}（{evaluation.expiry_weekday_label}）
                </span>
              </div>
              <ul className="list-disc pl-4 space-y-0.5">
                {evaluation.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                种菜时间（精确到分钟）
              </label>
              <input
                type="datetime-local"
                required
                value={plantedAt}
                onChange={(e) => {
                  setPlantedAt(e.target.value);
                  setCustomExpiry(false);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                到期时间（精确到分钟）
              </label>
              <input
                type="datetime-local"
                required
                value={expiresAt}
                onChange={(e) => {
                  setExpiresAt(e.target.value);
                  setCustomExpiry(true);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                周期方式
              </label>
              <select
                value={cycleMode}
                onChange={(e) => {
                  setCycleMode(e.target.value as CycleMode);
                  setCustomExpiry(false);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs sm:text-sm"
              >
                <option value="monthly_anchor">次月同日</option>
                <option value="fixed_30d">固定30天</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                提前提醒(天)
              </label>
              <input
                type="number"
                min="1"
                max="30"
                value={remindDays}
                onChange={(e) => setRemindDays(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                成本 ({settings.currency_symbol})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {/* Tags with inline custom tag creation */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">
              标签（支持自定义）
            </label>
            <div className="flex flex-wrap gap-1.5">
              {localTags.map((t) => {
                const active = selectedTags.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => toggleTag(t.id)}
                    className={`rounded-full px-3 py-1 text-xs font-medium border transition ${
                      active
                        ? "border-transparent text-white shadow-xs"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                    style={active ? { backgroundColor: t.color } : undefined}
                  >
                    {t.name}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 border border-slate-200/80 p-2">
              <input
                type="text"
                value={customTagName}
                onChange={(e) => setCustomTagName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddCustomTag();
                  }
                }}
                placeholder="输入新标签名（如：长期客户）"
                className="flex-1 min-w-[130px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs focus:border-emerald-500 focus:outline-none"
              />
              <div className="flex items-center gap-1">
                {TAG_COLOR_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCustomTagColor(c)}
                    title={c}
                    className={`h-4 w-4 rounded-full transition ${
                      customTagColor === c
                        ? "ring-2 ring-offset-1 ring-slate-700 scale-110"
                        : "opacity-75 hover:opacity-100"
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <button
                type="button"
                disabled={!customTagName.trim() || creatingTag}
                onClick={handleAddCustomTag}
                className="inline-flex items-center gap-0.5 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                添加
              </button>
            </div>
          </div>

          {/* Sold toggle */}
          <div className="rounded-xl border border-slate-200 p-3 space-y-2.5">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isSold}
                onChange={(e) => setIsSold(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600"
              />
              已售出（记录售出价格与时间）
            </label>
            {isSold && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    售出价格 ({settings.currency_symbol})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={salePrice}
                    onChange={(e) => setSalePrice(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    售出时间
                  </label>
                  <input
                    type="datetime-local"
                    value={soldAt}
                    onChange={(e) => setSoldAt(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              备注
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="记录订阅席位、付款方式、客户信息或其他备注..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </ScrollFadeArea>

        {/* Fixed Footer */}
        <div className="shrink-0 flex gap-2 px-5 py-3.5 border-t border-slate-100 bg-white z-20">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving ? "保存中..." : isEdit ? "保存修改" : "确认种菜"}
          </button>
        </div>
      </form>
    </div>
  );
};
