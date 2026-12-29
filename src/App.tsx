import { useCallback, useMemo, useRef, useState } from 'react';
import { FindingsPanel } from './components/FindingsPanel';
import { Sidebar } from './components/Sidebar';
import { SummaryStrip } from './components/SummaryStrip';
import { TopBar } from './components/TopBar';
import { XmlWorkbench } from './components/XmlWorkbench';
import { buildCliSummary, downloadJsonReport } from './engine/exporters';
import { validateInvoiceXml } from './engine/validator';
import type {
  DiagnosticConfig,
  DiagnosticFinding,
  QueuedFileEntry,
  VatRegime,
} from './types/diagnostic';

const DEFAULT_CONFIG: DiagnosticConfig = {
  erpProfile: 'auto',
  vatRegime: 'accrual',
};

export default function App() {
  const [config, setConfig] = useState<DiagnosticConfig>(DEFAULT_CONFIG);
  const [files, setFiles] = useState<QueuedFileEntry[]>([]);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);

  // Empty-state / Paste raw XML controls
  const [showPastePanel, setShowPastePanel] = useState<boolean>(false);
  const [pasteExpandedInEmpty, setPasteExpandedInEmpty] = useState<boolean>(false);
  const [pastedXml, setPastedXml] = useState<string>('');
  const [pastedFilename, setPastedFilename] = useState<string>('');
  const [isEmptyDragging, setIsEmptyDragging] = useState<boolean>(false);
  const emptyFileInputRef = useRef<HTMLInputElement | null>(null);
  const pasteCounterRef = useRef<number>(1);

  const activeIndex = useMemo(() => {
    if (files.length === 0) return -1;
    const idx = files.findIndex((f) => f.id === activeFileId);
    return idx >= 0 ? idx : 0;
  }, [files, activeFileId]);

  const activeFile = activeIndex >= 0 ? files[activeIndex] : null;

  const focusEntry = useCallback((entry: QueuedFileEntry) => {
    setShowPastePanel(false);
    setActiveFileId(entry.id);
    const firstFinding = entry.result.findings[0] ?? null;
    setSelectedFindingId(firstFinding?.id ?? null);
    setHighlightedLine(firstFinding?.lineNumber ?? null);
  }, []);

  const handleConfigChange = useCallback((nextConfig: DiagnosticConfig) => {
    setConfig(nextConfig);
    setFiles((prev) =>
      prev.map((file) => {
        const effectiveVat = file.vatRegimeOverride ?? nextConfig.vatRegime;
        if (effectiveVat === file.result.effectiveVatRegime) {
          return file;
        }
        return {
          ...file,
          result: validateInvoiceXml(file.currentXml, effectiveVat),
        };
      })
    );
  }, []);

  const handleUploadFiles = useCallback(
    async (fileList: FileList) => {
      const uploaded = Array.from(fileList);
      if (uploaded.length === 0) return;

      const entries: QueuedFileEntry[] = await Promise.all(
        uploaded.map(async (file, idx) => {
          const text = await file.text();
          return {
            id: `upload-${Date.now()}-${idx}-${file.name}`,
            filename: file.name,
            source: 'upload' as const,
            originalXml: text,
            currentXml: text,
            isDirty: false,
            result: validateInvoiceXml(text, config.vatRegime),
          };
        })
      );

      setFiles((prev) => [...entries, ...prev]);
      focusEntry(entries[0]);
    },
    [config.vatRegime, focusEntry]
  );

  const handleValidatePastedXml = useCallback(() => {
    if (!pastedXml.trim()) return;
    const seq = pasteCounterRef.current++;
    const rawName = pastedFilename.trim();
    const filename = rawName
      ? rawName.toLowerCase().endsWith('.xml')
        ? rawName
        : `${rawName}.xml`
      : `pasted-${seq}.xml`;

    const entry: QueuedFileEntry = {
      id: `paste-${Date.now()}-${seq}`,
      filename,
      source: 'paste',
      originalXml: pastedXml,
      currentXml: pastedXml,
      isDirty: false,
      result: validateInvoiceXml(pastedXml, config.vatRegime),
    };

    setFiles((prev) => [entry, ...prev]);
    setPastedXml('');
    setPastedFilename('');
    focusEntry(entry);
  }, [pastedXml, pastedFilename, config.vatRegime, focusEntry]);

  const handleSelectFile = useCallback(
    (id: string) => {
      const target = files.find((f) => f.id === id);
      if (target) {
        focusEntry(target);
      }
    },
    [files, focusEntry]
  );

  const handleRemoveFile = useCallback(
    (id: string) => {
      setFiles((prev) => {
        const remaining = prev.filter((f) => f.id !== id);
        if (activeFileId === id) {
          const next = remaining[0] ?? null;
          setActiveFileId(next?.id ?? null);
          const first = next?.result.findings[0] ?? null;
          setSelectedFindingId(first?.id ?? null);
          setHighlightedLine(first?.lineNumber ?? null);
        }
        return remaining;
      });
    },
    [activeFileId]
  );

  const handleClearQueue = useCallback(() => {
    setFiles([]);
    setActiveFileId(null);
    setSelectedFindingId(null);
    setHighlightedLine(null);
    setShowPastePanel(false);
  }, []);

  const handleSetFileVatOverride = useCallback(
    (fileId: string, override: VatRegime | undefined) => {
      setFiles((prev) =>
        prev.map((file) => {
          if (file.id !== fileId) return file;
          const effectiveVat = override ?? config.vatRegime;
          const nextResult = validateInvoiceXml(file.currentXml, effectiveVat);
          if (fileId === activeFile?.id) {
            const first = nextResult.findings[0] ?? null;
            setSelectedFindingId(first?.id ?? null);
            setHighlightedLine(first?.lineNumber ?? null);
          }
          return {
            ...file,
            vatRegimeOverride: override,
            result: nextResult,
          };
        })
      );
    },
    [config.vatRegime, activeFile?.id]
  );

  const handleRevalidateXml = useCallback(
    (nextXml: string) => {
      if (!activeFile) return;
      const effectiveVat = activeFile.vatRegimeOverride ?? config.vatRegime;
      const nextResult = validateInvoiceXml(nextXml, effectiveVat);

      setFiles((prev) =>
        prev.map((file) =>
          file.id === activeFile.id
            ? {
                ...file,
                currentXml: nextXml,
                isDirty: nextXml !== file.originalXml,
                result: nextResult,
              }
            : file
        )
      );

      const first = nextResult.findings[0] ?? null;
      setSelectedFindingId(first?.id ?? null);
      setHighlightedLine(first?.lineNumber ?? null);
    },
    [activeFile, config.vatRegime]
  );

  const handleResetXml = useCallback(() => {
    if (!activeFile) return;
    const effectiveVat = activeFile.vatRegimeOverride ?? config.vatRegime;
    const nextResult = validateInvoiceXml(activeFile.originalXml, effectiveVat);

    setFiles((prev) =>
      prev.map((file) =>
        file.id === activeFile.id
          ? {
              ...file,
              currentXml: file.originalXml,
              isDirty: false,
              result: nextResult,
            }
          : file
      )
    );

    const first = nextResult.findings[0] ?? null;
    setSelectedFindingId(first?.id ?? null);
    setHighlightedLine(first?.lineNumber ?? null);
  }, [activeFile, config.vatRegime]);

  const handleSelectFinding = useCallback((finding: DiagnosticFinding) => {
    setSelectedFindingId(finding.id);
    setHighlightedLine(finding.lineNumber);
  }, []);

  const handleCopyCliSummary = useCallback(async () => {
    if (files.length === 0) return false;
    try {
      const summary = buildCliSummary(files, config);
      await navigator.clipboard.writeText(summary);
      return true;
    } catch {
      return false;
    }
  }, [files, config]);

  const handleDownloadJson = useCallback(() => {
    if (files.length === 0) return;
    downloadJsonReport(files, config, 'batch');
  }, [files, config]);

  const handleDownloadActiveJson = useCallback(() => {
    if (!activeFile) return;
    downloadJsonReport([activeFile], config, 'active-file');
  }, [activeFile, config]);

  const showWorkspaceSplit = Boolean(activeFile) && !showPastePanel;

  return (
    <div className="h-screen w-full overflow-hidden flex flex-col bg-white text-[#1F2328]">
      <TopBar
        fileCount={files.length}
        hasActiveFile={Boolean(activeFile)}
        onCopyCliSummary={handleCopyCliSummary}
        onDownloadJson={handleDownloadJson}
        onDownloadActiveJson={handleDownloadActiveJson}
      />

      <div className="flex-1 min-h-0 flex flex-row overflow-hidden">
        <Sidebar
          config={config}
          files={files}
          activeFileId={activeFile?.id ?? null}
          showPastePanel={showPastePanel}
          onConfigChange={handleConfigChange}
          onUploadFiles={handleUploadFiles}
          onOpenPastePanel={() => {
            setShowPastePanel((prev) => !prev);
            setPasteExpandedInEmpty(true);
          }}
          onSelectFile={handleSelectFile}
          onRemoveFile={handleRemoveFile}
          onClearQueue={handleClearQueue}
        />

        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-white">
          {showWorkspaceSplit && activeFile ? (
            <>
              <SummaryStrip
                totalFilesChecked={files.length}
                activeIndex={activeIndex}
                activeFile={activeFile}
                globalVatRegime={config.vatRegime}
                onSetFileVatOverride={handleSetFileVatOverride}
              />

              {/* Side-by-side split pane: Findings left, XML right */}
              <div className="flex-1 min-h-0 grid grid-cols-2 divide-x divide-[#D0D7DE] overflow-hidden">
                <div className="min-w-0 min-h-0 h-full overflow-hidden">
                  <FindingsPanel
                    result={activeFile.result}
                    selectedErpProfile={config.erpProfile}
                    selectedFindingId={selectedFindingId}
                    onSelectFinding={handleSelectFinding}
                  />
                </div>

                <div className="min-w-0 min-h-0 h-full overflow-hidden">
                  <XmlWorkbench
                    filename={activeFile.filename}
                    originalXml={activeFile.originalXml}
                    currentXml={activeFile.currentXml}
                    isDirty={activeFile.isDirty}
                    findings={activeFile.result.findings}
                    highlightedLine={highlightedLine}
                    onHighlightLine={setHighlightedLine}
                    onRevalidateXml={handleRevalidateXml}
                    onResetXml={handleResetXml}
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto p-6 flex items-start justify-center">
              <div className="w-full max-w-2xl mt-8 space-y-4">
                {showPastePanel && activeFile && (
                  <div className="flex items-center justify-between border-b border-[#D0D7DE] pb-2">
                    <span className="font-mono text-xs font-semibold text-[#1F2328]">
                      Paste raw XML
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowPastePanel(false)}
                      className="rounded-sm border border-[#D0D7DE] bg-white px-2 py-0.5 font-mono text-[11px] text-[#57606A] hover:text-[#1F2328] cursor-pointer"
                    >
                      Back to {activeFile.filename}
                    </button>
                  </div>
                )}

                {!showPastePanel && (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsEmptyDragging(true);
                    }}
                    onDragLeave={() => setIsEmptyDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsEmptyDragging(false);
                      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                        handleUploadFiles(e.dataTransfer.files);
                      }
                    }}
                    onClick={() => emptyFileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        emptyFileInputRef.current?.click();
                      }
                    }}
                    className={`rounded-sm border border-dashed px-6 py-10 text-center cursor-pointer ${
                      isEmptyDragging
                        ? 'border-[#1F2328] bg-[#F6F8FA]'
                        : 'border-[#D0D7DE] bg-[#F6F8FA]/50 hover:border-[#8C959F] hover:bg-[#F6F8FA]'
                    }`}
                  >
                    <div className="text-sm font-medium text-[#1F2328]">
                      Drop UBL 2.1 or CII D16B .xml files here, or browse
                    </div>
                    <div className="mt-1 font-mono text-xs text-[#57606A]">
                      0 files checked · executes locally in browser memory
                    </div>
                    <input
                      ref={emptyFileInputRef}
                      type="file"
                      accept=".xml,text/xml,application/xml"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          handleUploadFiles(e.target.files);
                          e.target.value = '';
                        }
                      }}
                    />
                  </div>
                )}

                {/* Paste raw XML toggle / textarea */}
                <div className="rounded-sm border border-[#D0D7DE] bg-white">
                  {!showPastePanel && (
                    <button
                      type="button"
                      onClick={() => setPasteExpandedInEmpty((prev) => !prev)}
                      className="w-full px-3 py-2 bg-[#F6F8FA] flex items-center justify-between text-xs font-medium text-[#1F2328] hover:bg-[#EEF1F4] cursor-pointer"
                    >
                      <span>Paste raw XML</span>
                      <span className="font-mono text-[11px] text-[#57606A]">
                        {pasteExpandedInEmpty ? '[-]' : '[+]'}
                      </span>
                    </button>
                  )}

                  {(showPastePanel || pasteExpandedInEmpty) && (
                    <div className="p-3 space-y-2 border-t border-[#D0D7DE]">
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="text"
                          value={pastedFilename}
                          onChange={(e) => setPastedFilename(e.target.value)}
                          placeholder="invoice.xml (optional)"
                          className="w-56 rounded-sm border border-[#D0D7DE] bg-white px-2 py-1 font-mono text-xs text-[#1F2328] placeholder:text-[#8C959F] focus:border-[#1F2328] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleValidatePastedXml}
                          disabled={!pastedXml.trim()}
                          className="rounded-sm border border-[#1F2328] bg-[#1F2328] px-3 py-1 font-mono text-xs font-medium text-white hover:bg-[#32383F] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          Validate
                        </button>
                      </div>

                      <textarea
                        value={pastedXml}
                        onChange={(e) => setPastedXml(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                            e.preventDefault();
                            handleValidatePastedXml();
                          }
                        }}
                        rows={14}
                        spellCheck={false}
                        placeholder="<?xml version=&quot;1.0&quot; encoding=&quot;UTF-8&quot;?>&#10;<Invoice ...>"
                        aria-label="Paste raw XML"
                        className="w-full rounded-sm border border-[#D0D7DE] bg-white p-2.5 font-mono text-xs leading-5 text-[#1F2328] placeholder:text-[#8C959F] focus:border-[#1F2328] focus:outline-none resize-y"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
