import { useState } from 'react';

interface TopBarProps {
  fileCount: number;
  hasActiveFile: boolean;
  onCopyCliSummary: () => Promise<boolean>;
  onDownloadJson: () => void;
  onDownloadActiveJson: () => void;
}

export function TopBar({
  fileCount,
  hasActiveFile,
  onCopyCliSummary,
  onDownloadJson,
  onDownloadActiveJson,
}: TopBarProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await onCopyCliSummary();
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <header className="h-11 shrink-0 border-b border-[#D0D7DE] bg-[#F6F8FA] px-4 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <span className="font-mono text-sm font-semibold text-[#1F2328] whitespace-nowrap shrink-0">
          en16931-guard
        </span>
        <span className="font-mono text-xs text-[#57606A] whitespace-nowrap shrink-0">
          local · 0B egress
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={handleCopy}
          disabled={fileCount === 0}
          className="rounded-sm border border-[#D0D7DE] bg-white px-2.5 py-1 text-xs font-medium text-[#1F2328] hover:bg-[#F3F4F6] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copied ? <span className="text-[#1A7F37]">Copied CLI</span> : 'Copy CLI'}
        </button>

        {fileCount > 1 && hasActiveFile && (
          <button
            type="button"
            onClick={onDownloadActiveJson}
            title="Export JSON report for only the currently selected file"
            className="rounded-sm border border-[#D0D7DE] bg-white px-2.5 py-1 text-xs font-medium text-[#1F2328] hover:bg-[#F3F4F6] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Active JSON
          </button>
        )}

        <button
          type="button"
          onClick={onDownloadJson}
          disabled={fileCount === 0}
          title="Export JSON report for all queued files (matches Copy CLI)"
          className="rounded-sm border border-[#D0D7DE] bg-white px-2.5 py-1 text-xs font-medium text-[#1F2328] hover:bg-[#F3F4F6] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
        >
          {fileCount > 1 ? `Export JSON (${fileCount})` : 'Export JSON'}
        </button>
      </div>
    </header>
  );
}
