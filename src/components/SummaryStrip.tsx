import { formatSyntaxLabel } from '../engine/exporters';
import type { QueuedFileEntry, VatRegime } from '../types/diagnostic';

interface SummaryStripProps {
  totalFilesChecked: number;
  activeIndex: number;
  activeFile: QueuedFileEntry;
  globalVatRegime: VatRegime;
  onSetFileVatOverride: (fileId: string, override: VatRegime | undefined) => void;
}

export function SummaryStrip({
  totalFilesChecked,
  activeIndex,
  activeFile,
  globalVatRegime,
  onSetFileVatOverride,
}: SummaryStripProps) {
  const r = activeFile.result;
  const meta = r.meta;
  const xmlLineCount = activeFile.currentXml.split(/\r?\n/).length;

  const exitColor =
    r.exitCode === 0
      ? 'text-[#1A7F37]'
      : r.exitCode === 2 || r.fatalCount > 0
        ? 'text-[#CF222E]'
        : 'text-[#9A6700]';

  const exitLabel =
    r.exitCode === 0
      ? 'EXIT 0 PASS'
      : r.exitCode === 2
        ? 'EXIT 2 MALFORMED'
        : 'EXIT 1 FAIL';

  return (
    <div className="shrink-0 border-b border-[#D0D7DE] bg-[#F6F8FA] px-3 py-1.5 flex items-center justify-between gap-3 overflow-x-auto">
      <div className="font-mono text-xs text-[#1F2328] whitespace-nowrap flex items-center gap-2 tabular-nums">
        <span className={`font-semibold ${exitColor}`}>{exitLabel}</span>
        <span className="text-[#D0D7DE]" aria-hidden="true">|</span>
        <span>{formatSyntaxLabel(r.syntax)}</span>
        <span className="text-[#D0D7DE]" aria-hidden="true">|</span>
        <span>
          <span className={r.fatalCount > 0 ? 'text-[#CF222E] font-semibold' : 'text-[#57606A]'}>
            {r.fatalCount} fatal
          </span>
          <span className="text-[#57606A]"> · </span>
          <span className={r.silentCount > 0 ? 'text-[#9A6700] font-semibold' : 'text-[#57606A]'}>
            {r.silentCount} silent
          </span>
        </span>
        <span className="text-[#D0D7DE]" aria-hidden="true">|</span>
        <span className="text-[#57606A]">{xmlLineCount} lines</span>
        {meta.invoiceId && (
          <>
            <span className="text-[#D0D7DE]" aria-hidden="true">|</span>
            <span>BT-1: {meta.invoiceId}</span>
          </>
        )}
        {meta.payableAmount && (
          <>
            <span className="text-[#D0D7DE]" aria-hidden="true">|</span>
            <span>
              {meta.payableAmount} {meta.currency || ''}
            </span>
          </>
        )}
        {totalFilesChecked > 1 && (
          <>
            <span className="text-[#D0D7DE]" aria-hidden="true">|</span>
            <span className="text-[#57606A]">
              file {activeIndex + 1}/{totalFilesChecked}
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <label
          htmlFor="per-file-vat-override"
          className="font-mono text-[11px] text-[#57606A] whitespace-nowrap"
        >
          vat:
        </label>
        <select
          id="per-file-vat-override"
          value={activeFile.vatRegimeOverride ?? 'inherit'}
          onChange={(e) => {
            const val = e.target.value;
            onSetFileVatOverride(
              activeFile.id,
              val === 'inherit' ? undefined : (val as VatRegime)
            );
          }}
          className="rounded-sm border border-[#D0D7DE] bg-white px-1.5 py-0.5 font-mono text-[11px] text-[#1F2328] focus:border-[#1F2328] focus:outline-none"
        >
          <option value="inherit">inherit ({globalVatRegime})</option>
          <option value="accrual">accrual</option>
          <option value="cash_basis">cash_basis</option>
        </select>
      </div>
    </div>
  );
}
