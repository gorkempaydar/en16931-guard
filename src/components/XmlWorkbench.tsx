import { useEffect, useMemo, useRef, useState } from 'react';
import type { DiagnosticFinding, Severity } from '../types/diagnostic';

interface XmlWorkbenchProps {
  filename: string;
  originalXml: string;
  currentXml: string;
  isDirty: boolean;
  findings: DiagnosticFinding[];
  highlightedLine: number | null;
  onHighlightLine: (lineNumber: number) => void;
  onRevalidateXml: (nextXml: string) => void;
  onResetXml: () => void;
}

interface HighlightedToken {
  text: string;
  className: string;
}

function tokenizeXmlLine(line: string): HighlightedToken[] {
  const tokens: HighlightedToken[] = [];
  const regex =
    /(<!--[\s\S]*?-->)|(<\/?[A-Za-z0-9_:-]+)|(\/?>)|(\s+[A-Za-z0-9_:-]+)(=)("[^"]*"|'[^']*')|([^<]+)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ text: line.slice(lastIndex, match.index), className: 'text-[#1F2328]' });
    }

    if (match[1]) {
      tokens.push({ text: match[1], className: 'text-[#6E7781]' });
    } else if (match[2]) {
      tokens.push({ text: match[2], className: 'text-[#116329]' });
    } else if (match[3]) {
      tokens.push({ text: match[3], className: 'text-[#116329]' });
    } else if (match[4] && match[5] && match[6]) {
      tokens.push({ text: match[4], className: 'text-[#0550AE]' });
      tokens.push({ text: match[5], className: 'text-[#57606A]' });
      tokens.push({ text: match[6], className: 'text-[#0A3069]' });
    } else if (match[7]) {
      tokens.push({ text: match[7], className: 'text-[#1F2328]' });
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push({ text: line.slice(lastIndex), className: 'text-[#1F2328]' });
  }

  return tokens;
}

export function XmlWorkbench({
  filename,
  originalXml,
  currentXml,
  isDirty,
  findings,
  highlightedLine,
  onHighlightLine,
  onRevalidateXml,
  onResetXml,
}: XmlWorkbenchProps) {
  const [mode, setMode] = useState<'inspect' | 'edit'>('inspect');
  const [draftXml, setDraftXml] = useState<string>(currentXml);
  const [copied, setCopied] = useState(false);
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setDraftXml(currentXml);
  }, [currentXml, filename]);

  useEffect(() => {
    if (mode !== 'inspect' || !highlightedLine) return;
    const target = lineRefs.current[highlightedLine];
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedLine, mode, currentXml]);

  const lines = useMemo(() => currentXml.split(/\r?\n/), [currentXml]);
  const draftLineCount = useMemo(() => draftXml.split(/\r?\n/).length, [draftXml]);

  const lineSeverityMap = useMemo(() => {
    const map = new Map<number, Severity>();
    for (const f of findings) {
      const existing = map.get(f.lineNumber);
      if (!existing || f.severity === 'FATAL') {
        map.set(f.lineNumber, f.severity);
      }
    }
    return map;
  }, [findings]);

  const hasUnvalidatedDraft = draftXml !== currentXml;
  const canReset = isDirty || draftXml !== originalXml;

  const handleApplyRevalidate = () => {
    onRevalidateXml(draftXml);
    setMode('inspect');
  };

  const handleCopyXml = async () => {
    try {
      await navigator.clipboard.writeText(mode === 'edit' ? draftXml : currentXml);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleEditorScroll = () => {
    if (gutterRef.current && textareaRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-white">
      {/* Toolbar */}
      <div className="h-9 shrink-0 flex items-center justify-between gap-2 px-3 border-b border-[#D0D7DE] bg-[#F6F8FA]">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setMode('inspect')}
            className={`rounded-sm border px-2 py-0.5 font-mono text-[11px] whitespace-nowrap cursor-pointer ${
              mode === 'inspect'
                ? 'border-[#1F2328] bg-[#1F2328] text-white'
                : 'border-[#D0D7DE] bg-white text-[#57606A] hover:text-[#1F2328]'
            }`}
          >
            Inspect
          </button>
          <button
            type="button"
            onClick={() => setMode('edit')}
            className={`rounded-sm border px-2 py-0.5 font-mono text-[11px] whitespace-nowrap cursor-pointer ${
              mode === 'edit'
                ? 'border-[#1F2328] bg-[#1F2328] text-white'
                : 'border-[#D0D7DE] bg-white text-[#57606A] hover:text-[#1F2328]'
            }`}
          >
            Edit Buffer
          </button>
          <span className="font-mono text-[11px] text-[#57606A] truncate hidden sm:inline">
            {filename}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {mode === 'edit' && (
            <button
              type="button"
              onClick={handleApplyRevalidate}
              title="Run local validation on edited XML buffer (Ctrl/Cmd+Enter)"
              className={`rounded-sm border px-2 py-0.5 font-mono text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                hasUnvalidatedDraft
                  ? 'border-[#1F2328] bg-[#1F2328] text-white'
                  : 'border-[#D0D7DE] bg-white text-[#1F2328] hover:bg-[#F3F4F6]'
              }`}
            >
              Re-Validate
            </button>
          )}

          {canReset && (
            <button
              type="button"
              onClick={() => {
                setDraftXml(originalXml);
                onResetXml();
              }}
              className="rounded-sm border border-[#D0D7DE] bg-white px-2 py-0.5 font-mono text-[11px] text-[#57606A] hover:text-[#1F2328] hover:bg-[#F3F4F6] whitespace-nowrap cursor-pointer"
            >
              Reset
            </button>
          )}

          <button
            type="button"
            onClick={handleCopyXml}
            className="rounded-sm border border-[#D0D7DE] bg-white px-2 py-0.5 font-mono text-[11px] text-[#57606A] hover:text-[#1F2328] hover:bg-[#F3F4F6] whitespace-nowrap cursor-pointer"
          >
            {copied ? <span className="text-[#1A7F37]">Copied</span> : 'Copy'}
          </button>
        </div>
      </div>

      {/* Inspect or Edit Surface */}
      {mode === 'inspect' ? (
        <div className="flex-1 min-h-0 overflow-auto font-mono text-[12px] leading-5 py-2 bg-white">
          {lines.map((lineText, idx) => {
            const lineNum = idx + 1;
            const defectSeverity = lineSeverityMap.get(lineNum);
            const isHighlighted = highlightedLine === lineNum;

            const rowBg = isHighlighted
              ? defectSeverity === 'SILENT_SEMANTIC'
                ? 'bg-[#FFF8C5]'
                : 'bg-[#FFEBE9]'
              : defectSeverity === 'FATAL'
                ? 'bg-[#FFEBE9]/55 hover:bg-[#FFEBE9]/85'
                : defectSeverity === 'SILENT_SEMANTIC'
                  ? 'bg-[#FFF8C5]/55 hover:bg-[#FFF8C5]/85'
                  : 'hover:bg-[#F6F8FA]';

            return (
              <div
                key={lineNum}
                ref={(el) => {
                  lineRefs.current[lineNum] = el;
                }}
                onClick={() => onHighlightLine(lineNum)}
                className={`flex items-start cursor-pointer ${rowBg}`}
              >
                <span className="w-5 shrink-0 select-none text-center text-[10px] font-semibold pt-[1px]">
                  {defectSeverity === 'FATAL' ? (
                    <span className="text-[#CF222E]" title="Fatal defect on this line">
                      F
                    </span>
                  ) : defectSeverity === 'SILENT_SEMANTIC' ? (
                    <span className="text-[#9A6700]" title="Silent semantic defect on this line">
                      S
                    </span>
                  ) : null}
                </span>
                <span
                  className={`w-11 shrink-0 select-none text-right pr-3 mr-2 border-r border-[#D0D7DE] tabular-nums ${
                    isHighlighted ? 'text-[#1F2328] font-semibold' : 'text-[#57606A]'
                  }`}
                >
                  {lineNum}
                </span>
                <pre className="flex-1 pr-4 whitespace-pre overflow-x-visible">
                  {tokenizeXmlLine(lineText).map((tok, tokIdx) => (
                    <span key={tokIdx} className={tok.className}>
                      {tok.text}
                    </span>
                  ))}
                  {lineText.length === 0 ? ' ' : null}
                </pre>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col bg-white">
          <div className="px-3 py-1 bg-[#F6F8FA] border-b border-[#D0D7DE] flex items-center justify-between font-mono text-[11px] text-[#57606A]">
            <span>Ctrl/Cmd + Enter to re-validate</span>
            {hasUnvalidatedDraft && <span className="text-[#9A6700]">modified</span>}
          </div>

          <div className="flex-1 min-h-0 flex overflow-hidden">
            {/* Synchronized monospace line-number gutter */}
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-12 shrink-0 overflow-hidden select-none bg-[#F6F8FA] border-r border-[#D0D7DE] pt-3 pb-8 pr-2.5 pl-1 text-right font-mono text-[12px] leading-5 text-[#57606A] tabular-nums"
            >
              {Array.from({ length: draftLineCount }, (_, i) => (
                <div key={i + 1} className="h-5">
                  {i + 1}
                </div>
              ))}
            </div>

            <textarea
              ref={textareaRef}
              value={draftXml}
              onChange={(e) => setDraftXml(e.target.value)}
              onScroll={handleEditorScroll}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleApplyRevalidate();
                }
              }}
              wrap="off"
              spellCheck={false}
              aria-label="Editable XML buffer"
              className="flex-1 min-w-0 h-full resize-none bg-white py-3 px-3 font-mono text-[12px] leading-5 text-[#1F2328] whitespace-pre overflow-auto focus:outline-none"
            />
          </div>
        </div>
      )}
    </div>
  );
}
