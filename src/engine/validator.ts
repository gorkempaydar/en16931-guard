import { parseInvoiceXml } from './xmlParser';
import {
  evaluateBePeppolP0107,
  evaluateDeCiusMasterdata,
  evaluateDeInboundCore,
  evaluateFrCnBt25Order,
  evaluateFrSilentBt8Vat,
  evaluatePeppolR120Arithmetic,
} from './rules';
import type { DiagnosticFinding, DiagnosticResult, ExitCode, VatRegime } from '../types/diagnostic';

const EMPTY_META = {
  invoiceId: '',
  issueDate: '',
  typeCode: '',
  currency: '',
  profileId: '',
  customizationId: '',
  sellerName: '',
  sellerCountry: '',
  buyerName: '',
  buyerCountry: '',
  payableAmount: '',
  lineCount: 0,
};

export function validateInvoiceXml(
  rawXml: string,
  effectiveVatRegime: VatRegime
): DiagnosticResult {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const parsedOutcome = parseInvoiceXml(rawXml);

  if (!parsedOutcome.ok || !parsedOutcome.invoice) {
    const parseErrText = parsedOutcome.parseError ?? 'Malformed XML document.';
    const errLine = parsedOutcome.parseErrorLine ?? 1;
    const malformedFinding: DiagnosticFinding = {
      id: 'XML-WELLFORMEDNESS-ERR',
      ruleId: 'XML-WELLFORMEDNESS',
      severity: 'FATAL',
      standardRef: 'W3C XML 1.0 Well-Formedness',
      xpath: '/',
      lineNumber: errLine,
      title: 'Malformed XML Payload (Exit Code 2)',
      summary: parseErrText,
      observed: 'DOMParser returned <parsererror>',
      expected: 'Well-formed UBL 2.1 or UN/CEFACT CII D16B XML document',
      erpHint: {
        erpTarget: 'auto',
        erpLabel: 'XML Serializer / Transport Layer',
        reference: 'W3C XML 1.0 · Exit Code 2',
        rootCause:
          'Unescaped XML entities (&, <), unclosed elements, or truncated transport bytes prevented DOM parsing.',
        action:
          'Inspect the highlighted line in the XML editor, fix the XML syntax error, and click Re-Validate.',
      },
    };

    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startTime;
    return {
      syntax: 'MALFORMED',
      documentKind: 'Unknown',
      exitCode: 2,
      fatalCount: 1,
      silentCount: 0,
      findings: [malformedFinding],
      effectiveVatRegime,
      parseError: parseErrText,
      meta: EMPTY_META,
      executionMs: Math.max(0.1, Number(elapsed.toFixed(1))),
    };
  }

  const inv = parsedOutcome.invoice;

  if (inv.syntax === 'UNKNOWN') {
    const unknownFinding: DiagnosticFinding = {
      id: 'XML-UNKNOWN-ROOT',
      ruleId: 'DE-INBOUND-CORE',
      severity: 'FATAL',
      standardRef: 'EN 16931-3 Syntax Binding (UBL 2.1 / CII D16B)',
      xpath: inv.rootLoc.xpath,
      lineNumber: inv.rootLoc.lineNumber,
      title: `Unsupported XML Root Element <${inv.rootLoc.tagName}>`,
      summary:
        'Root element is neither UBL 2.1 (Invoice / CreditNote) nor UN/CEFACT CII D16B (CrossIndustryInvoice).',
      observed: `<${inv.rootLoc.tagName}>`,
      expected: 'UBL 2.1 <Invoice>/<CreditNote> or CII D16B <rsm:CrossIndustryInvoice>',
      erpHint: {
        erpTarget: 'd365bc',
        erpLabel: 'E-Invoicing Syntax Detector',
        reference: 'EN 16931-3-2 / EN 16931-3-3',
        rootCause: 'Uploaded XML does not conform to an EN 16931 supported syntax binding.',
        action: 'Provide a UBL 2.1 or UN/CEFACT CII D16B invoice XML payload.',
      },
    };

    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startTime;
    return {
      syntax: 'UNKNOWN',
      documentKind: 'Unknown',
      exitCode: 1,
      fatalCount: 1,
      silentCount: 0,
      findings: [unknownFinding],
      effectiveVatRegime,
      meta: EMPTY_META,
      executionMs: Math.max(0.1, Number(elapsed.toFixed(1))),
    };
  }

  const findings: DiagnosticFinding[] = [
    ...evaluateDeInboundCore(inv),
    ...evaluateDeCiusMasterdata(inv),
    ...evaluateFrCnBt25Order(inv),
    ...evaluateBePeppolP0107(inv),
    ...evaluatePeppolR120Arithmetic(inv),
    ...evaluateFrSilentBt8Vat(inv, effectiveVatRegime),
  ];

  const fatalCount = findings.filter((f) => f.severity === 'FATAL').length;
  const silentCount = findings.filter((f) => f.severity === 'SILENT_SEMANTIC').length;
  // Explicit CI/CD Exit Code contract:
  //   Exit 2 = Malformed XML (returned earlier on <parsererror>)
  //   Exit 1 = Any FATAL or SILENT_SEMANTIC finding (ensures pipelines catch silent VAT & rounding bugs)
  //   Exit 0 = Completely clean
  const exitCode: ExitCode = fatalCount > 0 || silentCount > 0 ? 1 : 0;

  const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startTime;

  return {
    syntax: inv.syntax,
    documentKind: inv.documentKind,
    exitCode,
    fatalCount,
    silentCount,
    findings,
    effectiveVatRegime,
    meta: {
      invoiceId: inv.bt1InvoiceId,
      issueDate: inv.bt2IssueDate,
      typeCode: inv.bt3TypeCode,
      currency: inv.bt5Currency,
      profileId: inv.profileId,
      customizationId: inv.customizationId,
      sellerName: inv.sellerName,
      sellerCountry: inv.sellerCountry,
      buyerName: inv.buyerName,
      buyerCountry: inv.buyerCountry,
      payableAmount: inv.bt112TaxInclusiveAmount || inv.bt115DuePayableAmount,
      lineCount: inv.lines.length,
    },
    executionMs: Math.max(0.1, Number(elapsed.toFixed(1))),
  };
}
