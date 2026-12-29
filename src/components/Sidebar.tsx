import { useRef, useState } from 'react';
import { formatSyntaxLabel } from '../engine/exporters';
import type {
  DiagnosticConfig,
  ErpProfile,
  QueuedFileEntry,
  VatRegime,
} from '../types/diagnostic';

interface SidebarProps {
  config: DiagnosticConfig;
  files: QueuedFileEntry[];
  activeFileId: string | null;
  showPastePanel: boolean;
  onConfigChange: (next: DiagnosticConfig) => void;
  onUploadFiles: (fileList: FileList) => void;
  onOpenPastePanel: () => void;
  onSelectFile: (id: string) => void;
  onRemoveFile: (id: string) => void;
  onClearQueue: () => void;
}

const ERP_OPTIONS: Array<{ value: ErpProfile; label: string }> = [
  { value: 'auto', label: 'auto' },
  { value: 'odoo', label: 'odoo (18–20)' },
  { value: 'd365bc', label: 'd365bc' },
  { value: 'sap_s4hana', label: 'sap_s4hana' },
];

export function Sidebar({
  config,
  files,
  activeFileId,
  showPastePanel,
  onConfigChange,
  onUploadFiles,
  onOpenPastePanel,
  onSelectFile,
  onRemoveFile,
  onClearQueue,
}: SidebarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onUploadFiles(e.dataTransfer.files);
    }
  };

  return (
    <aside className="w-[264px] xl:w-[280px] shrink-0 h-full min-h-0 border-r border-[#D0D7DE] bg-[#F6F8FA] flex flex-col overflow-hidden">
      <div className="flex-1 min-h-0 overflow-y-scroll divide-y divide-[#D0D7DE]">
        {/* 1. Input Controls */}
        <section className="p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#1F2328]">Input</span>
            <span className="font-mono text-[11px] text-[#57606A]">UBL 2.1 · CII D16B</span>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`rounded-sm border border-dashed px-2.5 py-2.5 text-center cursor-pointer ${
              isDragging
                ? 'border-[#1F2328] bg-[#EAECEF] text-[#1F2328]'
                : 'border-[#D0D7DE] bg-white hover:border-[#8C959F] text-[#57606A]'
            }`}
          >
            <div className="text-xs font-medium text-[#1F2328]">Drop .xml files or browse</div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xml,text/xml,application/xml"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onUploadFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
          </div>

          <button
            type="button"
            onClick={onOpenPastePanel}
            className={`w-full rounded-sm border px-2.5 py-1 text-xs font-medium cursor-pointer ${
              showPastePanel
                ? 'border-[#1F2328] bg-[#1F2328] text-white'
                : 'border-[#D0D7DE] bg-white text-[#1F2328] hover:bg-[#F3F4F6]'
            }`}
          >
            Paste raw XML
          </button>
        </section>

        {/* 2. Target ERP Profile & Global VAT Regime */}
        <section className="p-3 space-y-2.5">
          <div>
            <label
              htmlFor="erp-profile-select"
              className="block text-[11px] font-semibold text-[#57606A] mb-1"
            >
              Target ERP Profile
            </label>
            <select
              id="erp-profile-select"
              value={config.erpProfile}
              onChange={(e) =>
                onConfigChange({ ...config, erpProfile: e.target.value as ErpProfile })
              }
              className="w-full rounded-sm border border-[#D0D7DE] bg-white px-2 py-1 font-mono text-xs text-[#1F2328] focus:border-[#1F2328] focus:outline-none"
            >
              {ERP_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="vat-regime-select"
              className="block text-[11px] font-semibold text-[#57606A] mb-1"
            >
              VAT Regime
            </label>
            <select
              id="vat-regime-select"
              value={config.vatRegime}
              onChange={(e) =>
                onConfigChange({ ...config, vatRegime: e.target.value as VatRegime })
              }
              className="w-full rounded-sm border border-[#D0D7DE] bg-white px-2 py-1 font-mono text-xs text-[#1F2328] focus:border-[#1F2328] focus:outline-none"
            >
              <option value="accrual">accrual (standard)</option>
              <option value="cash_basis">cash_basis (FR encaissements)</option>
            </select>
          </div>
        </section>

        {/* 3. File Queue */}
        <section className="p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-[#1F2328]">
              File Queue{' '}
              <span className="font-mono font-normal text-[#57606A] tabular-nums">
                ({files.length})
              </span>
            </span>
            {files.length > 0 && (
              <button
                type="button"
                onClick={onClearQueue}
                className="font-mono text-[11px] text-[#57606A] hover:text-[#CF222E] cursor-pointer"
              >
                clear
              </button>
            )}
          </div>

          {files.length === 0 ? (
            <div className="rounded-sm border border-[#D0D7DE] bg-white px-2.5 py-2 font-mono text-[11px] text-[#57606A]">
              0 files queued
            </div>
          ) : (
            <ul className="space-y-1">
              {files.map((file) => {
                const isActive = file.id === activeFileId && !showPastePanel;
                const r = file.result;
                const exitColor =
                  r.exitCode === 0
                    ? 'text-[#1A7F37]'
                    : r.fatalCount > 0 || r.exitCode === 2
                      ? 'text-[#CF222E]'
                      : 'text-[#9A6700]';

                return (
                  <li key={file.id}>
                    <div
                      onClick={() => onSelectFile(file.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectFile(file.id);
                        }
                      }}
                      className={`group rounded-sm border px-2 py-1.5 cursor-pointer ${
                        isActive
                          ? 'border-[#1F2328] bg-white'
                          : 'border-[#D0D7DE] bg-[#F6F8FA] hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-mono text-xs text-[#1F2328] truncate">
                          {file.filename}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className={`font-mono text-[11px] font-semibold tabular-nums ${exitColor}`}>
                            {r.exitCode === 0 ? 'PASS' : r.exitCode === 2 ? 'ERR2' : 'FAIL'}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveFile(file.id);
                            }}
                            aria-label={`Remove ${file.filename}`}
                            className="font-mono text-xs leading-none text-[#57606A] hover:text-[#CF222E] px-0.5 cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                      </div>

                      <div className="mt-0.5 flex items-center flex-wrap gap-x-1.5 font-mono text-[11px] text-[#57606A] tabular-nums">
                        <span>{formatSyntaxLabel(r.syntax)}</span>
                        <span aria-hidden="true">·</span>
                        <span className={r.fatalCount > 0 ? 'text-[#CF222E]' : ''}>
                          {r.fatalCount}F
                        </span>
                        <span aria-hidden="true">/</span>
                        <span className={r.silentCount > 0 ? 'text-[#9A6700]' : ''}>
                          {r.silentCount}S
                        </span>
                        {file.vatRegimeOverride && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{file.vatRegimeOverride}</span>
                          </>
                        )}
                        {file.isDirty && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#1F2328]">edited</span>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </aside>
  );
}
