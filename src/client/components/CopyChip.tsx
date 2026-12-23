import React, { useState } from "react";
import { Check, Copy } from "lucide-react";
import { copyToClipboard } from "../api";

interface CopyChipProps {
  label: string;
  value: string;
  onCopied?: (msg: string) => void;
  className?: string;
}

export const CopyChip: React.FC<CopyChipProps> = ({
  label,
  value,
  onCopied,
  className = "",
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopied(true);
      onCopied?.(`已复制${label}: ${value}`);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={`复制${label}`}
      className={`inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 active:scale-95 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 transition ${className}`}
    >
      {copied ? (
        <Check className="h-3 w-3 text-emerald-600 shrink-0" />
      ) : (
        <Copy className="h-3 w-3 text-slate-400 shrink-0" />
      )}
      <span className="truncate max-w-[140px]">{label}</span>
    </button>
  );
};
