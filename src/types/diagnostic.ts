export type ErpProfile = 'auto' | 'odoo' | 'd365bc' | 'sap_s4hana';

export type VatRegime = 'accrual' | 'cash_basis';

export type InvoiceSyntax = 'UBL_2_1' | 'CII_D16B' | 'UNKNOWN' | 'MALFORMED';

export type DocumentKind = 'Invoice' | 'CreditNote' | 'Unknown';

export type Severity = 'FATAL' | 'SILENT_SEMANTIC';

export type ExitCode = 0 | 1 | 2;

export type RuleId =
  | 'XML-WELLFORMEDNESS'
  | 'DE-INBOUND-CORE'
  | 'DE-CIUS-MASTERDATA'
  | 'FR-CN-BT25-ORDER'
  | 'BE-PEPPOL-P0107'
  | 'UBL-CR-600'
  | 'PEPPOL-R120-ARITHMETIC'
  | 'FR-SILENT-BT8-VAT';

export interface ElementSourceLoc {
  lineNumber: number;
  xpath: string;
  tagName: string;
  localName: string;
}

export interface ErpRemediationHint {
  erpTarget: ErpProfile;
  erpLabel: string;
  reference: string;
  rootCause: string;
  action: string;
}

export interface DiagnosticFinding {
  id: string;
  ruleId: RuleId;
  severity: Severity;
  standardRef: string;
  xpath: string;
  lineNumber: number;
  title: string;
  summary: string;
  observed: string;
  expected: string;
  drift?: string;
  formula?: string;
  erpHint: ErpRemediationHint;
}

export interface InvoiceDocumentMeta {
  invoiceId: string;
  issueDate: string;
  typeCode: string;
  currency: string;
  profileId: string;
  customizationId: string;
  sellerName: string;
  sellerCountry: string;
  buyerName: string;
  buyerCountry: string;
  payableAmount: string;
  lineCount: number;
}

export interface DiagnosticResult {
  syntax: InvoiceSyntax;
  documentKind: DocumentKind;
  exitCode: ExitCode;
  fatalCount: number;
  silentCount: number;
  findings: DiagnosticFinding[];
  effectiveVatRegime: VatRegime;
  parseError?: string;
  meta: InvoiceDocumentMeta;
  executionMs: number;
}

export interface DiagnosticConfig {
  erpProfile: ErpProfile;
  vatRegime: VatRegime;
}

export interface QueuedFileEntry {
  id: string;
  filename: string;
  source: 'upload' | 'paste';
  originalXml: string;
  currentXml: string;
  isDirty: boolean;
  /** Optional per-file VAT regime override. */
  vatRegimeOverride?: VatRegime;
  result: DiagnosticResult;
}

export interface ParsedVatBreakdown {
  categoryCode: string;
  rate: string;
  taxableAmount: string;
  taxAmount: string;
  exemptionReasonCode: string;
  exemptionReason: string;
  dueDateTypeCode: string;
  loc: ElementSourceLoc;
  dueDateTypeCodeLoc?: ElementSourceLoc;
  categoryLoc?: ElementSourceLoc;
  rateLoc?: ElementSourceLoc;
  exemptionCodeLoc?: ElementSourceLoc;
}

export interface ParsedAllowanceCharge {
  isCharge: boolean;
  amount: string;
  loc: ElementSourceLoc;
}

export interface ParsedInvoiceLine {
  lineId: string;
  quantity: string;
  unitPrice: string;
  baseQuantity: string;
  lineNetAmount: string;
  allowancesCharges: ParsedAllowanceCharge[];
  taxCategoryCode: string;
  taxRate: string;
  taxExemptionReasonCode: string;
  loc: ElementSourceLoc;
  lineNetLoc?: ElementSourceLoc;
  baseQtyLoc?: ElementSourceLoc;
  taxBlockLoc?: ElementSourceLoc;
  taxExemptionCodeLoc?: ElementSourceLoc;
}

export interface ParsedSettlementChild {
  localName: string;
  tagName: string;
  index: number;
  loc: ElementSourceLoc;
}

export interface ParsedInvoice {
  syntax: InvoiceSyntax;
  documentKind: DocumentKind;
  rootLoc: ElementSourceLoc;
  bt1InvoiceId: string;
  bt1Loc?: ElementSourceLoc;
  bt2IssueDate: string;
  bt2Loc?: ElementSourceLoc;
  bt3TypeCode: string;
  bt3Loc?: ElementSourceLoc;
  bt5Currency: string;
  bt7TaxPointDate: string;
  bt7Loc?: ElementSourceLoc;
  bt8TaxPointDateCode: string;
  bt8Loc?: ElementSourceLoc;
  bt10BuyerReference: string;
  bt10Loc?: ElementSourceLoc;
  profileId: string;
  customizationId: string;
  sellerName: string;
  sellerCountry: string;
  sellerLoc?: ElementSourceLoc;
  sellerContactLoc?: ElementSourceLoc;
  bt41SellerContactName: string;
  bt42SellerContactPhone: string;
  bt43SellerContactEmail: string;
  buyerName: string;
  buyerCountry: string;
  bg23VatBreakdowns: ParsedVatBreakdown[];
  lines: ParsedInvoiceLine[];
  docAllowancesCharges: ParsedAllowanceCharge[];
  bt106SumLineNet: string;
  bt106Loc?: ElementSourceLoc;
  bt107SumAllowances: string;
  bt107Loc?: ElementSourceLoc;
  bt108SumCharges: string;
  bt108Loc?: ElementSourceLoc;
  bt109TaxExclusiveAmount: string;
  bt109Loc?: ElementSourceLoc;
  bt110TotalVatAmount: string;
  bt110Loc?: ElementSourceLoc;
  bt112TaxInclusiveAmount: string;
  bt112Loc?: ElementSourceLoc;
  bt115DuePayableAmount: string;
  bt115Loc?: ElementSourceLoc;
  monetaryTotalLoc?: ElementSourceLoc;
  // CII D16B specific fields
  settlementLoc?: ElementSourceLoc;
  settlementChildren: ParsedSettlementChild[];
  invoiceReferencedDocs: Array<{
    bt25Id: string;
    bt26IssueDate: string;
    loc: ElementSourceLoc;
  }>;
}
