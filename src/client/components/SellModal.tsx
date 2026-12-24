import React, { useState } from "react";
import { X } from "lucide-react";
import type { Cycle } from "../../server/types";
import {
  apiFetch,
  formatLocalDateTimeInput,
  fromDateTimeInput,
  nowDateTimeMinute,
} from "../api";
import { ScrollFadeArea } from "./ScrollFadeArea";

interface SellModalProps {
  cycle: Cycle;
  currencySymbol: string;
  onClose: () => void;
  onSuccess: () => void;
  onToast: (msg: string) => void;
}

export const SellModal: React.FC<SellModalProps> = ({
  cycle,
  currencySymbol,
  onClose,
  onSuccess,
  onToast,
}) => {
  const [salePrice, setSalePrice] = useState(
    cycle.sale_price !== null && cycle.sale_price !== undefined
      ? String(cycle.sale_price)
      : ""
  );
  const [soldAt, setSoldAt] = useState(
    formatLocalDateTimeInput(cycle.sold_at || nowDateTimeMinute())
  );
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch(`/api/cycles/${cycle.id}/sell`, {
        method: "POST",
        body: JSON.stringify({
          sale_price: Number(salePrice) || 0,
          sold_at: fromDateTimeInput(soldAt),
        }),
      });
      onToast("已标记为售出并记录价格");
      onSuccess();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "操作失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-md max-h-[90vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-xl"
      >
        <div className="shrink-0 flex items-center justify-between px-5 pt-5 pb-3 border-b border-slate-100 bg-white z-20">
          <h3 className="text-base font-semibold text-slate-900 truncate pr-2">
            标记售出 · {cycle.account_code} {cycle.account_name}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ScrollFadeArea
          className="flex-1"
          scrollClassName="px-5 py-4 space-y-4"
        >
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              售出价格 ({currencySymbol})
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              autoFocus
              value={salePrice}
              onChange={(e) => setSalePrice(e.target.value)}
              placeholder="例如 160.00"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
            />
            <p className="mt-1 text-xs text-slate-500">
              当前成本：{currencySymbol}
              {Number(cycle.cost || 0).toFixed(2)}
              {salePrice !== "" && (
                <span className="ml-2 font-medium text-emerald-600">
                  预计盈余：{currencySymbol}
                  {(Number(salePrice) - Number(cycle.cost || 0)).toFixed(2)}
                </span>
              )}
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              售出时间（精确到分钟）
            </label>
            <input
              type="datetime-local"
              required
              value={soldAt}
              onChange={(e) => setSoldAt(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </ScrollFadeArea>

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
            {saving ? "保存中..." : "确认售出"}
          </button>
        </div>
      </form>
    </div>
  );
};
