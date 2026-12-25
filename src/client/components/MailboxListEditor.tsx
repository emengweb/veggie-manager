import React, { useState } from "react";
import { ChevronDown, ChevronUp, Mail, Plus, Trash2 } from "lucide-react";
import type { AccountMailbox, MailboxMode } from "../../server/types";
import { apiFetch } from "../api";

export const MAILBOX_LABEL_PRESETS = ["母号", "子号1", "子号2", "子号3", "子号4"];

export const MAILBOX_MODE_LABELS: Record<MailboxMode, string> = {
  none: "未配置",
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

const IMAP_PRESETS = [
  { label: "Gmail", host: "imap.gmail.com", port: 993, secure: true },
  { label: "Outlook", host: "outlook.office365.com", port: 993, secure: true },
  { label: "iCloud", host: "imap.mail.me.com", port: 993, secure: true },
  { label: "QQ邮箱", host: "imap.qq.com", port: 993, secure: true },
  { label: "163邮箱", host: "imap.163.com", port: 993, secure: true },
];

export interface MailboxDraft {
  key: string;
  id?: number;
  label: string;
  email: string;
  email_type: string;
  mailbox_mode: MailboxMode;
  mailbox_config: Record<string, unknown>;
  expanded?: boolean;
}

export function createEmptyMailboxDraft(index = 0): MailboxDraft {
  return {
    key: `mb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label: MAILBOX_LABEL_PRESETS[index] || "",
    email: "",
    email_type: "",
    mailbox_mode: "none",
    mailbox_config: {},
    expanded: false,
  };
}

export function toMailboxDrafts(mailboxes?: AccountMailbox[]): MailboxDraft[] {
  if (!mailboxes || mailboxes.length === 0) {
    return [createEmptyMailboxDraft(0)];
  }
  return mailboxes.map((m, i) => {
    let cfg: Record<string, unknown> = {};
    try {
      cfg = JSON.parse(m.mailbox_config || "{}");
    } catch {
      cfg = {};
    }
    return {
      key: `mb-${m.id || i}-${Math.random().toString(36).slice(2, 6)}`,
      id: m.id,
      label: m.label || "",
      email: m.email || "",
      email_type: m.email_type || "",
      mailbox_mode: m.mailbox_mode || "none",
      mailbox_config: cfg,
      expanded: false,
    };
  });
}

export function serializeMailboxDrafts(drafts: MailboxDraft[]) {
  return drafts
    .filter((d) => d.email.trim() || d.mailbox_mode !== "none" || d.label.trim())
    .map((d, idx) => ({
      id: d.id,
      label: d.label.trim(),
      email: d.email.trim(),
      email_type: d.email_type.trim(),
      mailbox_mode: d.mailbox_mode,
      mailbox_config: JSON.stringify(
        d.mailbox_mode === "none" ? {} : d.mailbox_config
      ),
      sort_order: idx,
    }));
}

interface MailboxListEditorProps {
  value: MailboxDraft[];
  onChange: (next: MailboxDraft[]) => void;
  onToast: (msg: string) => void;
}

export const MailboxListEditor: React.FC<MailboxListEditorProps> = ({
  value,
  onChange,
  onToast,
}) => {
  const [focusedLabelKey, setFocusedLabelKey] = useState<string | null>(null);
  const [quickCredMap, setQuickCredMap] = useState<Record<string, string>>({});

  const updateItem = (key: string, patch: Partial<MailboxDraft>) => {
    onChange(value.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  };

  const updateCfg = (key: string, field: string, fieldVal: unknown) => {
    onChange(
      value.map((item) =>
        item.key === key
          ? {
              ...item,
              mailbox_config: { ...item.mailbox_config, [field]: fieldVal },
            }
          : item
      )
    );
  };

  const handleAdd = () => {
    const usedLabels = new Set(value.map((v) => v.label.trim()));
    const nextPreset =
      MAILBOX_LABEL_PRESETS.find((p) => !usedLabels.has(p)) || "";
    const draft = createEmptyMailboxDraft(value.length);
    draft.label = nextPreset;
    onChange([...value, draft]);
  };

  const handleRemove = (key: string) => {
    if (value.length <= 1) {
      onChange([createEmptyMailboxDraft(0)]);
      return;
    }
    onChange(value.filter((item) => item.key !== key));
  };

  const handleParseLine = async (item: MailboxDraft) => {
    const line = (quickCredMap[item.key] || "").trim();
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
      updateItem(item.key, {
        email: res.parsed.email || item.email,
        email_type: res.parsed.email_type || item.email_type,
        mailbox_mode: res.parsed.mailbox_mode,
        mailbox_config: res.parsed.mailbox_config,
        expanded: true,
      });
      setQuickCredMap((prev) => ({ ...prev, [item.key]: "" }));
      onToast(
        `已识别为 ${MAILBOX_MODE_LABELS[res.parsed.mailbox_mode]} 并自动填充`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "未能识别该凭据格式");
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
          <Mail className="h-3.5 w-3.5 text-emerald-600" />
          邮箱列表与按邮箱接码配置（支持多个）
        </label>
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200/80 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 transition"
        >
          <Plus className="h-3 w-3" />
          添加邮箱
        </button>
      </div>

      <div className="space-y-2">
        {value.map((item, idx) => {
          const isOpen = Boolean(item.expanded);
          const hasConfig = item.mailbox_mode !== "none";
          return (
            <div
              key={item.key}
              className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-2.5 space-y-2"
            >
              {/* Primary Row: Label (with focus popover) + Email + Actions */}
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                {/* Label input with focus recommendation popover */}
                <div className="relative w-28 shrink-0">
                  <input
                    type="text"
                    value={item.label}
                    onFocus={() => setFocusedLabelKey(item.key)}
                    onBlur={() =>
                      setFocusedLabelKey((cur) => (cur === item.key ? null : cur))
                    }
                    onChange={(e) => updateItem(item.key, { label: e.target.value })}
                    placeholder="标签(如母号)"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                  />
                  {focusedLabelKey === item.key && (
                    <div className="absolute left-0 top-full mt-1 z-30 w-44 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                      <div className="px-2 py-1 text-[10px] font-medium text-slate-400">
                        快捷选择邮箱标签
                      </div>
                      <div className="flex flex-wrap gap-1 p-1">
                        {MAILBOX_LABEL_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              updateItem(item.key, { label: preset });
                              setFocusedLabelKey(null);
                            }}
                            className={`rounded-lg px-2 py-1 text-xs font-medium transition ${
                              item.label === preset
                                ? "bg-emerald-600 text-white"
                                : "bg-slate-100 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700"
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Email input */}
                <input
                  type="text"
                  value={item.email}
                  onChange={(e) => updateItem(item.key, { email: e.target.value })}
                  placeholder={`邮箱 ${idx + 1} (如 user@example.com)`}
                  className="flex-1 min-w-[140px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                />

                {/* Expand per-email receive config */}
                <button
                  type="button"
                  onClick={() => updateItem(item.key, { expanded: !isOpen })}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium shrink-0 transition ${
                    hasConfig
                      ? "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <span>
                    {hasConfig
                      ? MAILBOX_MODE_LABELS[item.mailbox_mode]
                      : "接码配置"}
                  </span>
                  {isOpen ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleRemove(item.key)}
                  title="移除此邮箱"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-500 shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Per-email collapsible mailbox/OTP config */}
              {isOpen && (
                <div className="rounded-lg bg-white border border-slate-200/80 p-2.5 space-y-2">
                  {/* One-line credential paste */}
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={quickCredMap[item.key] || ""}
                      onChange={(e) =>
                        setQuickCredMap((prev) => ({
                          ...prev,
                          [item.key]: e.target.value,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleParseLine(item);
                        }
                      }}
                      placeholder="一键粘贴解析：email----pass----clientId----refreshToken 或 email----https://..."
                      className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-mono focus:bg-white focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!(quickCredMap[item.key] || "").trim()}
                      onClick={() => handleParseLine(item)}
                      className="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-700 disabled:opacity-40"
                    >
                      识别
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={item.mailbox_mode}
                      onChange={(e) =>
                        updateItem(item.key, {
                          mailbox_mode: e.target.value as MailboxMode,
                          mailbox_config: {},
                        })
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="none">接码方式：不启用</option>
                      <option value="imap">标准 IMAP（Gmail/Outlook/iCloud/QQ/163）</option>
                      <option value="gmail_oauth">Gmail OAuth2</option>
                      <option value="graph_oauth">Microsoft Graph OAuth2 (Outlook)</option>
                      <option value="cfworker">Cloudflare Email Worker</option>
                      <option value="icloud_url">iCloud 转发收件链接</option>
                      <option value="remail">ReMail 收件服务</option>
                      <option value="smailr">Smailr 收件服务</option>
                      <option value="http_json">通用 HTTP JSON 接口</option>
                      <option value="custom_url">自定义网址（新窗口打开）</option>
                    </select>
                    <input
                      type="text"
                      value={item.email_type}
                      onChange={(e) =>
                        updateItem(item.key, { email_type: e.target.value })
                      }
                      placeholder="邮箱类型备注（可选，如 Outlook/自建）"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>

                  {item.mailbox_mode === "imap" && (
                    <div className="space-y-2 pt-0.5">
                      <div className="flex flex-wrap gap-1">
                        {IMAP_PRESETS.map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() =>
                              updateItem(item.key, {
                                mailbox_config: {
                                  ...item.mailbox_config,
                                  host: p.host,
                                  port: p.port,
                                  secure: p.secure,
                                },
                              })
                            }
                            className="rounded-md bg-slate-50 border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:border-emerald-400 hover:text-emerald-700"
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={String(item.mailbox_config.host || "")}
                          onChange={(e) => updateCfg(item.key, "host", e.target.value)}
                          placeholder="IMAP 主机 (imap.gmail.com)"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="number"
                          value={String(item.mailbox_config.port ?? 993)}
                          onChange={(e) =>
                            updateCfg(item.key, "port", Number(e.target.value))
                          }
                          placeholder="端口 (993)"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          value={String(item.mailbox_config.user || "")}
                          onChange={(e) => updateCfg(item.key, "user", e.target.value)}
                          placeholder="用户名（留空默认用此邮箱）"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="password"
                          value={String(item.mailbox_config.pass || "")}
                          onChange={(e) => updateCfg(item.key, "pass", e.target.value)}
                          placeholder="密码 / 授权码"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.mailbox_config.include_spam !== false}
                          onChange={(e) =>
                            updateCfg(item.key, "include_spam", e.target.checked)
                          }
                          className="h-3.5 w-3.5 rounded text-emerald-600"
                        />
                        同时扫描垃圾邮件夹（Junk / Spam）
                      </label>
                    </div>
                  )}

                  {item.mailbox_mode === "gmail_oauth" && (
                    <div className="space-y-2 pt-0.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={String(item.mailbox_config.client_id || "")}
                          onChange={(e) =>
                            updateCfg(item.key, "client_id", e.target.value)
                          }
                          placeholder="Google Client ID"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="password"
                          value={String(item.mailbox_config.client_secret || "")}
                          onChange={(e) =>
                            updateCfg(item.key, "client_secret", e.target.value)
                          }
                          placeholder="Google Client Secret"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={String(item.mailbox_config.refresh_token || "")}
                        onChange={(e) =>
                          updateCfg(item.key, "refresh_token", e.target.value)
                        }
                        placeholder="Gmail OAuth2 Refresh Token"
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                  )}

                  {item.mailbox_mode === "graph_oauth" && (
                    <div className="space-y-2 pt-0.5">
                      <input
                        type="text"
                        value={String(item.mailbox_config.client_id || "")}
                        onChange={(e) =>
                          updateCfg(item.key, "client_id", e.target.value)
                        }
                        placeholder="Microsoft Client ID（留空使用默认公共 ID）"
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                      />
                      <textarea
                        rows={2}
                        value={String(item.mailbox_config.refresh_token || "")}
                        onChange={(e) =>
                          updateCfg(item.key, "refresh_token", e.target.value)
                        }
                        placeholder="OAuth2 Refresh Token"
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                      />
                      <select
                        value={String(item.mailbox_config.tenant || "consumers")}
                        onChange={(e) => updateCfg(item.key, "tenant", e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="consumers">个人版 Outlook / Hotmail (consumers)</option>
                        <option value="common">通用 / 企业版 (common)</option>
                      </select>
                    </div>
                  )}

                  {item.mailbox_mode === "cfworker" && (
                    <div className="space-y-2 pt-0.5">
                      <input
                        type="url"
                        value={String(item.mailbox_config.base_url || "")}
                        onChange={(e) =>
                          updateCfg(item.key, "base_url", e.target.value)
                        }
                        placeholder="Worker 地址 (https://mail.yourdomain.com)"
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          value={String(item.mailbox_config.auth_type || "bearer")}
                          onChange={(e) =>
                            updateCfg(item.key, "auth_type", e.target.value)
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="bearer">用户 JWT (Bearer)</option>
                          <option value="admin_auth">管理员密钥 (x-admin-auth)</option>
                          <option value="custom_auth">访问密码 (x-custom-auth)</option>
                        </select>
                        <input
                          type="password"
                          value={String(item.mailbox_config.token || "")}
                          onChange={(e) => updateCfg(item.key, "token", e.target.value)}
                          placeholder="JWT / Admin Key"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  {item.mailbox_mode === "icloud_url" && (
                    <input
                      type="url"
                      value={String(item.mailbox_config.receive_url || "")}
                      onChange={(e) =>
                        updateCfg(item.key, "receive_url", e.target.value)
                      }
                      placeholder="iCloud 转发收件链接 (https://...)"
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                    />
                  )}

                  {item.mailbox_mode === "remail" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                      <input
                        type="password"
                        value={String(item.mailbox_config.service_token || "")}
                        onChange={(e) =>
                          updateCfg(item.key, "service_token", e.target.value)
                        }
                        placeholder="ReMail Service Token"
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                      />
                      <input
                        type="url"
                        value={String(item.mailbox_config.base_url || "")}
                        onChange={(e) =>
                          updateCfg(item.key, "base_url", e.target.value)
                        }
                        placeholder="服务地址（默认 https://remail.best）"
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  )}

                  {item.mailbox_mode === "smailr" && (
                    <div className="space-y-2 pt-0.5">
                      <input
                        type="password"
                        value={String(item.mailbox_config.api_key || "")}
                        onChange={(e) =>
                          updateCfg(item.key, "api_key", e.target.value)
                        }
                        placeholder="Smailr API Key"
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={String(item.mailbox_config.mailbox_id || "")}
                          onChange={(e) =>
                            updateCfg(item.key, "mailbox_id", e.target.value)
                          }
                          placeholder="Mailbox ID（留空按邮箱匹配）"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                        />
                        <input
                          type="url"
                          value={String(item.mailbox_config.base_url || "")}
                          onChange={(e) =>
                            updateCfg(item.key, "base_url", e.target.value)
                          }
                          placeholder="服务地址（默认 https://smailr.com）"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  {item.mailbox_mode === "http_json" && (
                    <div className="space-y-2 pt-0.5">
                      <input
                        type="url"
                        value={String(item.mailbox_config.url || "")}
                        onChange={(e) => updateCfg(item.key, "url", e.target.value)}
                        placeholder="接口 URL（支持 {email} 占位符）"
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={String(
                            item.mailbox_config.header_name || "Authorization"
                          )}
                          onChange={(e) =>
                            updateCfg(item.key, "header_name", e.target.value)
                          }
                          placeholder="鉴权 Header (Authorization)"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="password"
                          value={String(item.mailbox_config.token || "")}
                          onChange={(e) => updateCfg(item.key, "token", e.target.value)}
                          placeholder="Token / API Key"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  {item.mailbox_mode === "custom_url" && (
                    <input
                      type="text"
                      value={String(item.mailbox_config.url || "")}
                      onChange={(e) => updateCfg(item.key, "url", e.target.value)}
                      placeholder="自定义收件网址 (https://...，点击邮箱图标在新窗口打开)"
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                    />
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
