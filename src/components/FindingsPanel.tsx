import { useState } from 'react';
import type {
  DiagnosticFinding,
  DiagnosticResult,
  ErpProfile,
  Severity,
} from '../types/diagnostic';

interface FindingsPanelProps {
  result: DiagnosticResult;
  selectedErpProfile: ErpProfile;
  selectedFindingId: string | null;
  onSelectFinding: (finding: DiagnosticFinding) => void;
}

type FilterMode = 'ALL' | Severity;

const CHECKED_RULE_IDS = [
  'DE-INBOUND-CORE',
  'DE-CIUS-MASTERDATA',
  'FR-CN-BT25-ORDER',
  'BE-PEPPOL-P0107',
  'PEPPOL-R120-ARITHMETIC',
  'FR-SILENT-BT8-VAT',
] as const;

export function FindingsPanel({
  result,
  selectedErpProfile,
  selectedFindingId,
  onSelectFinding,
}: FindingsPanelProps) {
  const [filter, setFilter] = useState<FilterMode>('ALL');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const visibleFindings = result.findings.filter((f) =>
    filter === 'ALL' ? true : f.severity === filter
  );

  const toggleExpand = (finding: DiagnosticFinding) => {
    setExpandedIds((prev) => ({
      ...prev,
      [finding.id]: !prev[finding.id],
    }));
    onSelectFinding(finding);
  };

  const hasSilentSemantic = result.silentCount > 0;

  return (
    <div className="flex flex-col h-full min-h-0 bg-white">
      {/* Toolbar */}
      <div className="h-9 shrink-0 flex items-center justify-between gap-2 px-3 border-b border-[#D0D7DE] bg-[#F6F8FA]">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[#1F2328]">Findings</span>
          <span className="font-mono text-[11px] text-[#57606A] tabular-nums">
            ({result.findings.length})
          </span>
        </div>

        <div className="flex items-center gap-1">
          {(
            [
              { id: 'ALL', label: `All (${result.findings.length})` },
              { id: 'FATAL', label: `Fatal (${result.fatalCount})` },
              { id: 'SILENT_SEMANTIC', label: `Silent (${result.silentCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-sm border px-2 py-0.5 font-mono text-[11px] whitespace-nowrap cursor-pointer tabular-nums ${
                filter === tab.id
                  ? 'border-[#1F2328] bg-[#1F2328] text-white'
                  : 'border-[#D0D7DE] bg-white text-[#57606A] hover:text-[#1F2328]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Findings Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
        {hasSilentSemantic && (() => {
          const hasVatSilent = result.findings.some((f) => f.ruleId === 'FR-SILENT-BT8-VAT');
          const hasR120Silent = result.findings.some(
            (f) => f.ruleId === 'PEPPOL-R120-ARITHMETIC' && f.severity === 'SILENT_SEMANTIC'
          );
          const hasUblCr600 = result.findings.some((f) => f.ruleId === 'UBL-CR-600');

          return (
            <div className="rounded-sm border border-[#9A6700]/40 bg-[#FFF8C5] px-3 py-2 text-xs text-[#4D2D00]">
              <div className="font-mono font-semibold text-[#9A6700]">
                {hasVatSilent
                  ? 'SILENT_SEMANTIC · VAT filing defect'
                  : hasR120Silent
                    ? 'SILENT_SEMANTIC · Sub-tolerance ±0.02 rounding drift'
                    : 'SILENT_SEMANTIC · UBL-CR-600 warning'}
              </div>
              <p className="mt-0.5 leading-snug">
                {hasVatSilent
                  ? 'Passes standard Schematron with 0 errors, but creates legally invalid VAT filing.'
                  : hasR120Silent
                    ? 'Passes Peppol ±0.02 slack, causes ERP/GL penny drift.'
                    : hasUblCr600
                      ? 'Line-level cbc:TaxExemptionReasonCode violates UBL-CR-600; declare on BG-23 only.'
                      : 'Exit status set to 1.'}
              </p>
            </div>
          );
        })()}

        {/* Clinical Pass State (Exit 0) */}
        {result.findings.length === 0 ? (
          <div className="rounded-sm border border-[#D0D7DE] bg-white p-3.5">
            <div className="font-mono text-xs font-semibold text-[#1A7F37]">
              PASS (exit 0) — 0 fatal, 0 silent semantic findings
            </div>
            <ul className="mt-2.5 space-y-1 font-mono text-xs text-[#57606A]">
              {CHECKED_RULE_IDS.map((ruleId) => (
                <li key={ruleId} className="flex items-center gap-2">
                  <span className="text-[#1A7F37]">[ok]</span>
                  <span className="text-[#1F2328]">{ruleId}</span>
                  {ruleId === 'FR-SILENT-BT8-VAT' && (
                    <span className="text-[#57606A]">({result.effectiveVatRegime})</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : visibleFindings.length === 0 ? (
          <div className="rounded-sm border border-[#D0D7DE] bg-[#F6F8FA] p-3 font-mono text-xs text-[#57606A]">
            No findings match filter.
          </div>
        ) : (
          <div className="space-y-2">
            {visibleFindings.map((finding) => {
              const isSelected = finding.id === selectedFindingId;
              const isExpanded = expandedIds[finding.id] ?? isSelected;
              const isSilent = finding.severity === 'SILENT_SEMANTIC';
              const erpMatches =
                selectedErpProfile !== 'auto' && finding.erpHint.erpTarget === selectedErpProfile;

              return (
                <article
                  key={finding.id}
                  className={`rounded-sm border bg-white ${
                    isSelected ? 'border-[#1F2328]' : 'border-[#D0D7DE] hover:border-[#8C959F]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleExpand(finding)}
                    className="w-full text-left px-3 py-2.5 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center flex-wrap gap-2 font-mono text-xs">
                          <span
                            className={`rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold ${
                              isSilent
                                ? 'border-[#9A6700]/45 bg-[#FFF8C5] text-[#9A6700]'
                                : 'border-[#CF222E]/40 bg-[#FFEBE9] text-[#CF222E]'
                            }`}
                          >
                            {isSilent ? 'SILENT' : 'FATAL'}
                          </span>
                          <span className="font-semibold text-[#1F2328]">{finding.ruleId}</span>
                          <span className="text-[#57606A] tabular-nums">
                            line {finding.lineNumber}
                          </span>
                        </div>

                        <div className="mt-1 text-xs font-semibold text-[#1F2328] leading-snug">
                          {finding.title}
                        </div>
                        <p className="mt-0.5 text-xs text-[#57606A] leading-snug">
                          {finding.summary}
                        </p>
                      </div>

                      <span className="font-mono text-xs text-[#57606A] shrink-0">
                        {isExpanded ? '[-]' : '[+]'}
                      </span>
                    </div>

                    <div className="mt-2 pt-2 border-t border-[#D0D7DE] space-y-1 font-mono text-[11px]">
                      <div className="flex gap-2">
                        <span className="text-[#57606A] w-16 shrink-0">ref</span>
                        <span className="text-[#1F2328] break-all">{finding.standardRef}</span>
                      </div>
                      <div className="flex gap-2">
                        <span className="text-[#57606A] w-16 shrink-0">xpath</span>
                        <span className="text-[#1F2328] break-all">{finding.xpath}</span>
                      </div>
                      <div className="flex gap-2">
                        <span className="text-[#57606A] w-16 shrink-0">observed</span>
                        <span
                          className={`break-all ${isSilent ? 'text-[#9A6700]' : 'text-[#CF222E]'}`}
                        >
                          {finding.observed}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <span className="text-[#57606A] w-16 shrink-0">expected</span>
                        <span className="text-[#1A7F37] break-all">{finding.expected}</span>
                      </div>
                      {finding.drift && (
                        <div className="flex gap-2">
                          <span className="text-[#57606A] w-16 shrink-0">drift</span>
                          <span
                            className={`font-semibold tabular-nums break-all ${
                              isSilent ? 'text-[#9A6700]' : 'text-[#CF222E]'
                            }`}
                          >
                            {finding.drift}
                            {finding.formula ? `  (${finding.formula})` : ''}
                          </span>
                        </div>
                      )}
                    </div>
                  </button>

                  {isExpanded && (
                    <div
                      className={`border-t border-[#D0D7DE] px-3 py-2.5 text-xs ${
                        erpMatches ? 'bg-[#F0F4F8]' : 'bg-[#F6F8FA]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px] mb-1">
                        <span className="font-semibold text-[#1F2328]">
                          ERP Hint · {finding.erpHint.erpLabel}
                          {erpMatches ? ' [matched]' : ''}
                        </span>
                        <span className="text-[#57606A] shrink-0">{finding.erpHint.reference}</span>
                      </div>
                      <p className="text-[#57606A] leading-snug">{finding.erpHint.rootCause}</p>
                      <p className="mt-1 text-[#1F2328] leading-snug">
                        <span className="font-mono font-semibold">fix: </span>
                        {finding.erpHint.action}
                      </p>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
