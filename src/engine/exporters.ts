import type { DiagnosticConfig, InvoiceSyntax, QueuedFileEntry } from '../types/diagnostic';

export function formatSyntaxLabel(syntax: InvoiceSyntax): string {
  switch (syntax) {
    case 'UBL_2_1':
      return 'UBL 2.1';
    case 'CII_D16B':
      return 'CII D16B';
    case 'MALFORMED':
      return 'MALFORMED XML';
    default:
      return 'UNKNOWN';
  }
}

export function formatExitLabel(exitCode: 0 | 1 | 2): string {
  if (exitCode === 0) return '0 (PASS)';
  if (exitCode === 2) return '2 (MALFORMED XML)';
  return '1 (FAIL)';
}

export type JsonExportScope = 'batch' | 'active-file';

export function buildJsonReport(
  files: QueuedFileEntry[],
  config: DiagnosticConfig,
  exportScope: JsonExportScope = 'batch'
): string {
  const aggregateExitCode = files.reduce<0 | 1 | 2>((acc, file) => {
    if (file.result.exitCode === 2 || acc === 2) return 2;
    if (file.result.exitCode === 1 || acc === 1) return 1;
    return 0;
  }, 0);

  const report = {
    tool: 'EN16931-Guard',
    executionMode: '100% Local Client-Side · Zero Data Egress',
    exportScope,
    generatedAt: new Date().toISOString(),
    config: {
      erpProfile: config.erpProfile,
      globalVatRegime: config.vatRegime,
    },
    batchSummary: {
      filesChecked: files.length,
      aggregateExitCode,
      totalFatalDefects: files.reduce((s, f) => s + f.result.fatalCount, 0),
      totalSilentSemanticDefects: files.reduce((s, f) => s + f.result.silentCount, 0),
      passedFiles: files.filter((f) => f.result.exitCode === 0).length,
      failedFiles: files.filter((f) => f.result.exitCode !== 0).length,
    },
    files: files.map((file) => ({
      filename: file.filename,
      editedInBrowser: file.isDirty,
      syntaxDetected: formatSyntaxLabel(file.result.syntax),
      documentKind: file.result.documentKind,
      effectiveVatRegime: file.result.effectiveVatRegime,
      vatRegimeOverride: file.vatRegimeOverride ?? null,
      exitCode: file.result.exitCode,
      fatalCount: file.result.fatalCount,
      silentSemanticCount: file.result.silentCount,
      documentMeta: file.result.meta,
      findings: file.result.findings.map((finding) => ({
        ruleId: finding.ruleId,
        severity: finding.severity,
        standardRef: finding.standardRef,
        xpath: finding.xpath,
        lineNumber: finding.lineNumber,
        title: finding.title,
        summary: finding.summary,
        observed: finding.observed,
        expected: finding.expected,
        ...(finding.drift ? { drift: finding.drift } : {}),
        ...(finding.formula ? { formula: finding.formula } : {}),
        erpHint: finding.erpHint,
      })),
    })),
  };

  return JSON.stringify(report, null, 2);
}

export function downloadJsonReport(
  files: QueuedFileEntry[],
  config: DiagnosticConfig,
  exportScope: JsonExportScope = 'batch'
): void {
  const json = buildJsonReport(files, config, exportScope);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const activeStem =
    exportScope === 'active-file' && files[0]
      ? files[0].filename.replace(/\.xml$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '-')
      : 'batch';
  const link = document.createElement('a');
  link.href = url;
  link.download = `en16931-guard-${activeStem}-${stamp}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildCliSummary(files: QueuedFileEntry[], config: DiagnosticConfig): string {
  const totalFatal = files.reduce((s, f) => s + f.result.fatalCount, 0);
  const totalSilent = files.reduce((s, f) => s + f.result.silentCount, 0);
  const aggregateExit = files.reduce<0 | 1 | 2>((acc, f) => {
    if (f.result.exitCode === 2 || acc === 2) return 2;
    if (f.result.exitCode === 1 || acc === 1) return 1;
    return 0;
  }, 0);

  const lines: string[] = [
    'EN16931-Guard :: Deterministic EU E-Invoicing Pre-Flight Report (100% Local · 0B Egress)',
    `Profile: ${config.erpProfile} | Global VAT Regime: ${config.vatRegime} | Files Checked: ${files.length}`,
    `Exit Status: ${formatExitLabel(aggregateExit)} | Fatal: ${totalFatal} | Silent Semantic: ${totalSilent}`,
    '--------------------------------------------------------------------------------',
  ];

  for (const file of files) {
    const r = file.result;
    lines.push(
      `[${formatExitLabel(r.exitCode)}] ${file.filename} (${formatSyntaxLabel(r.syntax)}, VAT=${r.effectiveVatRegime}, Fatal=${r.fatalCount}, Silent=${r.silentCount})`
    );
    if (r.findings.length === 0) {
      lines.push('  OK: All 6 statutory & silent-defect checks passed.');
    } else {
      for (const f of r.findings) {
        lines.push(`  - [${f.severity}] ${f.ruleId} (Line ${f.lineNumber}) ${f.title}`);
        lines.push(`    XPath:    ${f.xpath}`);
        lines.push(`    Observed: ${f.observed}`);
        lines.push(`    Expected: ${f.expected}${f.drift ? ` | Drift: ${f.drift}` : ''}`);
        lines.push(`    ERP Hint: ${f.erpHint.erpLabel} (${f.erpHint.reference})`);
      }
    }
  }

  return lines.join('\n');
}
