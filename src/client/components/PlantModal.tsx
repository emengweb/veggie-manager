import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Sprout, X, XCircle } from "lucide-react";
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

interface PlantModalProps {
  initialDate?: string; // YYYY-MM-DD (optional, from calendar click)
  editingCycle?: Cycle | null;
  accounts: Account[];
  nextCode: string;
  tags: Tag[];
  settings: AppSettings;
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

  const [useExistingAccount, setUseExistingAccount] = useState(
    isEdit || accounts.length > 0
  );
  const [accountId, setAccountId] = useState<string>(
    editingCycle
      ? String(editingCycle.account_id)
      : accounts[0]
        ? String(accounts[0].id)
        : ""
  );
  const [accountName, setAccountName] = useState("");
  const [accountCode, setAccountCode] = useState(nextCode);
  const [email, setEmail] = useState("");
  const [emailType, setEmailType] = useState("");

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
  const [selectedTags, setSelectedTags] = useState<number[]>(
    editingCycle?.tags?.map((t) => t.id) || []
  );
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
        await apiFetch(`/api/cycles/${editingCycle.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        onToast("周期记录已更新");
      } else {
        if (useExistingAccount && accountId) {
          payload.account_id = Number(accountId);
        } else {
          payload.account_name = accountName;
          payload.account_code = accountCode;
          payload.email = email;
          payload.email_type = emailType;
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
      <div className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between mb-4 sticky top-0 bg-white pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Sprout className="h-5 w-5 text-emerald-600" />
            <h3 className="text-base font-semibold text-slate-900">
              {isEdit ? "编辑种菜周期" : "新建种菜"}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {!isEdit && (
            <div className="rounded-xl bg-slate-50 p-3 space-y-3">
              <div className="flex gap-2">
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
                      {a.code} · {a.account_name}{" "}
                      {a.email ? `(${a.email})` : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      账号名称 *
                    </label>
                    <input
                      type="text"
                      required
                      value={accountName}
                      onChange={(e) => setAccountName(e.target.value)}
                      placeholder="例如 Team-主力01"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      编号（#开头）
                    </label>
                    <input
                      type="text"
                      value={accountCode}
                      onChange={(e) => setAccountCode(e.target.value)}
                      placeholder="#001"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      邮箱（可选）
                    </label>
                    <input
                      type="text"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="user@example.com"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      邮箱类型（可选）
                    </label>
                    <input
                      type="text"
                      value={emailType}
                      onChange={(e) => setEmailType(e.target.value)}
                      placeholder="Outlook / 自建 / Gmail"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              )}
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

          {/* Tags */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              标签
            </label>
            <div className="flex flex-wrap gap-2">
              {tags.map((t) => {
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

          <div className="flex gap-2 pt-2">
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
    </div>
  );
};
