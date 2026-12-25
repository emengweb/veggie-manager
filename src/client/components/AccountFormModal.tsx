import React, { useState } from "react";
import { X } from "lucide-react";
import type { Account, AccountMailbox } from "../../server/types";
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

function resolveInitialMailboxes(acc?: Account | null): AccountMailbox[] {
  if (!acc) return [];
  if (acc.mailboxes && acc.mailboxes.length > 0) return acc.mailboxes;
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

interface AccountFormModalProps {
  account?: Account | null;
  nextCode?: string;
  onClose: () => void;
  onSaved: () => void;
  onToast: (msg: string) => void;
}

export const AccountFormModal: React.FC<AccountFormModalProps> = ({
  account,
  nextCode = "#001",
  onClose,
  onSaved,
  onToast,
}) => {
  const isEdit = Boolean(account);
  const [formCode, setFormCode] = useState(account ? account.code : nextCode);
  const [formName, setFormName] = useState(account?.account_name || "");
  const [formMailboxes, setFormMailboxes] = useState<MailboxDraft[]>(() =>
    account
      ? toMailboxDrafts(resolveInitialMailboxes(account))
      : [createEmptyMailboxDraft(0)]
  );
  const [formRegisteredAt, setFormRegisteredAt] = useState(
    account
      ? account.registered_at
        ? formatLocalDateTimeInput(account.registered_at)
        : ""
      : formatLocalDateTimeInput(nowDateTimeMinute())
  );
  const [formNotes, setFormNotes] = useState(account?.notes || "");
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const payload = {
      code: formCode,
      account_name: formName,
      registered_at: formRegisteredAt ? fromDateTimeInput(formRegisteredAt) : null,
      notes: formNotes,
      mailboxes: serializeMailboxDrafts(formMailboxes),
    };
    try {
      if (isEdit && account) {
        await apiFetch(`/api/accounts/${account.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        onToast("账号信息已更新");
      } else {
        await apiFetch("/api/accounts", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        onToast("账号已创建");
      }
      onSaved();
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
        onSubmit={handleSave}
        className="w-full sm:max-w-lg max-h-[92vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-xl"
      >
        <div className="shrink-0 flex items-center justify-between px-5 pt-5 pb-3 border-b border-slate-100 bg-white z-20">
          <h3 className="text-base font-semibold text-slate-900">
            {isEdit ? `编辑账号信息 · ${account?.code}` : "新建账号"}
          </h3>
          <button
            type="button"
            onClick={onClose}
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
              账号备注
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
            onClick={onClose}
            className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving ? "保存中..." : "保存"}
          </button>
        </div>
      </form>
    </div>
  );
};
