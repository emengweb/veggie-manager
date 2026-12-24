import React, { useEffect, useMemo, useState } from "react";
import {
  Edit3,
  ExternalLink,
  Globe,
  Link2,
  Plus,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import type { QuickLink } from "../../server/types";
import { apiFetch } from "../api";
import { ScrollFadeArea } from "./ScrollFadeArea";

interface QuickLinksCardProps {
  refreshKey: number;
  onToast: (msg: string) => void;
}

function extractHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export const QuickLinksCard: React.FC<QuickLinksCardProps> = ({
  refreshKey,
  onToast,
}) => {
  const [links, setLinks] = useState<QuickLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTag, setActiveTag] = useState<string>("");
  const [manageMode, setManageMode] = useState(false);

  // Add / Edit Modal
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<QuickLink | null>(null);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [newTagInput, setNewTagInput] = useState("");
  const [saving, setSaving] = useState(false);

  const loadLinks = () => {
    apiFetch<{ links: QuickLink[] }>("/api/quick-links")
      .then((res) => setLinks(res.links))
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadLinks();
  }, [refreshKey]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const l of links) {
      for (const t of l.tags || []) {
        if (t.trim()) set.add(t.trim());
      }
    }
    return Array.from(set);
  }, [links]);

  const filteredLinks = useMemo(() => {
    if (!activeTag) return links;
    return links.filter((l) => l.tags?.includes(activeTag));
  }, [links, activeTag]);

  const openCreate = () => {
    setEditing(null);
    setTitle("");
    setUrl("");
    setNotes("");
    setSelectedTags(activeTag ? [activeTag] : []);
    setNewTagInput("");
    setShowModal(true);
  };

  const openEdit = (link: QuickLink) => {
    setEditing(link);
    setTitle(link.title);
    setUrl(link.url);
    setNotes(link.notes || "");
    setSelectedTags(link.tags || []);
    setNewTagInput("");
    setShowModal(true);
  };

  const toggleFormTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]
    );
  };

  const handleAddCustomTag = () => {
    const cleaned = newTagInput.trim();
    if (!cleaned) return;
    if (!selectedTags.includes(cleaned)) {
      setSelectedTags((prev) => [...prev, cleaned]);
    }
    setNewTagInput("");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const pendingTag = newTagInput.trim();
    const finalTags =
      pendingTag && !selectedTags.includes(pendingTag)
        ? [...selectedTags, pendingTag]
        : selectedTags;

    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        url: url.trim(),
        tags: finalTags,
        notes: notes.trim(),
      };
      if (editing) {
        await apiFetch(`/api/quick-links/${editing.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        onToast("常用链接已更新");
      } else {
        await apiFetch("/api/quick-links", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        onToast("常用链接已添加");
      }
      setShowModal(false);
      loadLinks();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (link: QuickLink) => {
    if (!confirm(`确定删除常用链接「${link.title}」？`)) return;
    try {
      await apiFetch(`/api/quick-links/${link.id}`, { method: "DELETE" });
      onToast("已删除链接");
      loadLinks();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除失败");
    }
  };

  // Merge existing link tags + currently selected tags for modal selector
  const modalTagChoices = useMemo(() => {
    const set = new Set<string>([...allTags, ...selectedTags]);
    return Array.from(set);
  }, [allTags, selectedTags]);

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-xs overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-100">
        <div className="flex items-center gap-1.5">
          <Link2 className="h-4 w-4 text-emerald-600" />
          <h3 className="text-sm font-semibold text-slate-900">
            常用链接
            {links.length > 0 && (
              <span className="ml-1 text-xs font-normal text-slate-400">
                ({links.length})
              </span>
            )}
          </h3>
        </div>

        <div className="flex items-center gap-1.5">
          {links.length > 0 && (
            <button
              type="button"
              onClick={() => setManageMode((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium border transition ${
                manageMode
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              {manageMode ? "完成" : "管理"}
            </button>
          )}
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200/70 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 transition"
          >
            <Plus className="h-3.5 w-3.5" />
            添加链接
          </button>
        </div>
      </div>

      {/* Tag filter bar */}
      {allTags.length > 0 && (
        <div className="flex items-center gap-1.5 px-4 pt-2.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTag("")}
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
              activeTag === ""
                ? "bg-slate-900 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            全部
          </button>
          {allTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setActiveTag(activeTag === tag ? "" : tag)}
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                activeTag === tag
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {tag}
            </button>
          ))}
        </div>
      )}

      <div className="p-3.5 sm:p-4">
        {loading ? (
          <div className="py-4 text-center text-xs text-slate-400">
            加载常用链接...
          </div>
        ) : filteredLinks.length === 0 ? (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-3.5 text-xs text-slate-500">
            <span>
              {links.length === 0
                ? "暂无常用链接，可添加常用工具、邮箱平台、后台入口，点击即可在新窗口打开。"
                : `标签「${activeTag}」下暂无链接。`}
            </span>
            <button
              type="button"
              onClick={openCreate}
              className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:border-emerald-300 hover:bg-emerald-50"
            >
              <Plus className="h-3.5 w-3.5" />
              新增链接
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {filteredLinks.map((link) => {
              const host = extractHost(link.url);
              return (
                <div
                  key={link.id}
                  className="group relative flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/40 p-2.5 hover:border-emerald-300 hover:bg-emerald-50/30 transition"
                >
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-1 items-start gap-2.5 min-w-0"
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white border border-slate-200/80 text-emerald-600 shadow-2xs">
                      <Globe className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <span className="truncate text-xs sm:text-sm font-semibold text-slate-900 group-hover:text-emerald-700">
                          {link.title}
                        </span>
                        <ExternalLink className="h-3 w-3 shrink-0 text-slate-400 group-hover:text-emerald-600" />
                      </div>
                      <p className="truncate text-[11px] text-slate-400">
                        {link.notes || host}
                      </p>
                      {link.tags && link.tags.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {link.tags.map((t) => (
                            <span
                              key={t}
                              className="rounded-full bg-white border border-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </a>

                  {manageMode && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(link)}
                        title="编辑"
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(link)}
                        title="删除"
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-rose-500 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Quick Link Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4">
          <form
            onSubmit={handleSave}
            className="w-full sm:max-w-md max-h-[90vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-xl"
          >
            {/* Fixed Header */}
            <div className="shrink-0 flex items-center justify-between px-5 pt-5 pb-3 border-b border-slate-100 bg-white z-20">
              <div className="flex items-center gap-2">
                <Link2 className="h-5 w-5 text-emerald-600" />
                <h3 className="text-base font-semibold text-slate-900">
                  {editing ? "编辑常用链接" : "添加常用链接"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable Body with Top/Bottom Fade Masks */}
            <ScrollFadeArea
              className="flex-1"
              scrollClassName="px-5 py-4 space-y-3.5"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  链接名称 *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如 ChatGPT 后台 / Cloudflare 邮箱"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  链接地址 (URL) *
                </label>
                <input
                  type="text"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://chatgpt.com"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  自定义标签
                </label>
                {modalTagChoices.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {modalTagChoices.map((tag) => {
                      const active = selectedTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleFormTag(tag)}
                          className={`rounded-full px-2.5 py-1 text-xs font-medium border transition ${
                            active
                              ? "border-emerald-600 bg-emerald-600 text-white"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddCustomTag();
                      }
                    }}
                    placeholder="输入自定义标签（如：工具、平台、邮箱）"
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomTag}
                    className="shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    + 添加
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  备注（可选）
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="简短说明用途..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </ScrollFadeArea>

            {/* Fixed Footer */}
            <div className="shrink-0 flex gap-2 px-5 py-3.5 border-t border-slate-100 bg-white z-20">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving ? "保存中..." : editing ? "保存修改" : "确认添加"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
