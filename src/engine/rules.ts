import { ExactDecimal } from './exactDecimal';
import type { DiagnosticFinding, ParsedInvoice, VatRegime } from '../types/diagnostic';

/**
 * Authoritative UN/CEFACT CrossIndustryInvoice (CII) D16B XSD child-element sequence
 * for `ram:ApplicableHeaderTradeSettlement` (`HeaderTradeSettlementType`).
 *
 * Source:
 *   UN/CEFACT CrossIndustryInvoice_ReusableAggregateBusinessInformationEntity_100pD16B.xsd
 *   (EN 16931-1 / Factur-X 1.0 / ZUGFeRD 2.x / XRechnung CII D16B)
 *
 * Audit this ordered array directly against official ZUGFeRD / Factur-X D16B XSD schemas.
 */
export const CII_D16B_SETTLEMENT_ORDER: readonly string[] = [
  'CreditorReferenceID',
  'PaymentReference',
  'TaxCurrencyCode',
  'InvoiceCurrencyCode',
  'InvoiceIssuerReference',
  'InvoicerTradeParty',
  'InvoiceeTradeParty',
  'PayeeTradeParty',
  'PayerTradeParty',
  'TaxApplicableTradeCurrencyExchange',
  'SpecifiedTradeSettlementPaymentMeans',
  'ApplicableTradeTax',
  'BillingSpecifiedPeriod',
  'SpecifiedTradeAllowanceCharge',
  'SpecifiedLogisticsServiceCharge',
  'SpecifiedTradePaymentTerms',
  'SpecifiedTradeSettlementHeaderMonetarySummation',
  'InvoiceReferencedDocument',
  'ReceivableSpecifiedTradeAccountingAccount',
  'SpecifiedAdvancePayment',
] as const;

const SETTLEMENT_ORDER_INDEX = new Map<string, number>(
  CII_D16B_SETTLEMENT_ORDER.map((tag, idx) => [tag, idx])
);

// EN 16931 BR-CL-06 strict syntax-specific cash-basis VAT exigibility codes:
//  - CII (ram:DueDateTypeCode): UNTDID 2475 -> "72" (Paid to date)
//  - UBL (cac:InvoicePeriod/cbc:DescriptionCode): UNTDID 2005 -> "432" (Paid to date)
const CII_CASH_BASIS_BT8_CODE = '72';
const UBL_CASH_BASIS_BT8_CODE = '432';

function isFrenchContext(inv: ParsedInvoice): boolean {
  const combinedProfile = `${inv.customizationId} ${inv.profileId}`.toLowerCase();
  return (
    inv.sellerCountry === 'FR' ||
    inv.buyerCountry === 'FR' ||
    combinedProfile.includes('factur-x') ||
    combinedProfile.includes('chorus') ||
    combinedProfile.includes('pdp')
  );
}

/**
 * Rule 1 [DE-INBOUND-CORE] (FATAL)
 * Mandatory § 14 UStG content completeness (accepts both UBL 2.1 and standalone CII D16B XML).
 */
export function evaluateDeInboundCore(inv: ParsedInvoice): DiagnosticFinding[] {
  const findings: DiagnosticFinding[] = [];
  const erpHint = {
    erpTarget: 'd365bc' as const,
    erpLabel: 'Dynamics 365 Business Central',
    reference: 'microsoft/alappextensions #30263',
    rootCause:
      'Dynamics 365 Business Central German E-Document app skips mandatory § 14 UStG content validation on inbound files and can silently ingest structurally incomplete XML payloads.',
    action:
      'Enforce pre-flight § 14 UStG completeness before ERP import and reject inbound documents missing BT-1, BT-2, BT-3, BG-23 VAT breakdown, or BT-112 GrandTotal/PayableAmount.',
  };

  if (!inv.bt1InvoiceId) {
    findings.push({
      id: 'DE-INBOUND-CORE-BT1',
      ruleId: 'DE-INBOUND-CORE',
      severity: 'FATAL',
      standardRef: '§ 14 Abs. 4 UStG · EN 16931 BT-1',
      xpath: inv.bt1Loc?.xpath ?? `${inv.rootLoc.xpath}/[missing BT-1]`,
      lineNumber: inv.bt1Loc?.lineNumber ?? inv.rootLoc.lineNumber,
      title: 'Missing Invoice Number (BT-1)',
      summary: 'Mandatory statutory invoice identifier (BT-1) is missing or blank.',
      observed: '(empty / missing)',
      expected: 'Non-empty unique invoice number (BT-1)',
      erpHint,
    });
  }

  if (!inv.bt2IssueDate) {
    findings.push({
      id: 'DE-INBOUND-CORE-BT2',
      ruleId: 'DE-INBOUND-CORE',
      severity: 'FATAL',
      standardRef: '§ 14 Abs. 4 UStG · EN 16931 BT-2',
      xpath: inv.bt2Loc?.xpath ?? `${inv.rootLoc.xpath}/[missing BT-2]`,
      lineNumber: inv.bt2Loc?.lineNumber ?? inv.rootLoc.lineNumber,
      title: 'Missing Invoice Issue Date (BT-2)',
      summary: 'Mandatory statutory issue date (BT-2) is missing or blank.',
      observed: '(empty / missing)',
      expected: 'Valid ISO/102 issue date (BT-2)',
      erpHint,
    });
  }

  if (!inv.bt3TypeCode) {
    findings.push({
      id: 'DE-INBOUND-CORE-BT3',
      ruleId: 'DE-INBOUND-CORE',
      severity: 'FATAL',
      standardRef: '§ 14 Abs. 4 UStG · EN 16931 BT-3',
      xpath: inv.bt3Loc?.xpath ?? `${inv.rootLoc.xpath}/[missing BT-3]`,
      lineNumber: inv.bt3Loc?.lineNumber ?? inv.rootLoc.lineNumber,
      title: 'Missing Invoice Type Code (BT-3)',
      summary: 'Mandatory UNTDID 1001 document type code (BT-3, e.g., 380 or 381) is missing.',
      observed: '(empty / missing)',
      expected: 'Valid UNTDID 1001 TypeCode (e.g. 380, 381, 384)',
      erpHint,
    });
  }

  const validVatBlocks = inv.bg23VatBreakdowns.filter(
    (b) => b.categoryCode.length > 0 && ExactDecimal.tryParse(b.taxableAmount) !== null
  );
  if (validVatBlocks.length === 0) {
    const fallbackLoc = inv.settlementLoc ?? inv.monetaryTotalLoc ?? inv.rootLoc;
    findings.push({
      id: 'DE-INBOUND-CORE-BG23',
      ruleId: 'DE-INBOUND-CORE',
      severity: 'FATAL',
      standardRef: '§ 14 Abs. 4 Nr. 8 UStG · EN 16931 BG-23',
      xpath: `${fallbackLoc.xpath}/[missing BG-23 VAT breakdown]`,
      lineNumber: fallbackLoc.lineNumber,
      title: 'Missing Valid VAT Breakdown Block (BG-23)',
      summary:
        'At least one complete BG-23 VAT breakdown block (Tax Category + Taxable Basis Amount) is required under § 14 UStG.',
      observed:
        inv.bg23VatBreakdowns.length === 0
          ? '0 BG-23 VAT breakdown blocks'
          : `${inv.bg23VatBreakdowns.length} incomplete BG-23 block(s)`,
      expected: '≥ 1 BG-23 block with CategoryCode and numeric TaxableAmount/BasisAmount',
      erpHint,
    });
  }

  const bt112Val = ExactDecimal.tryParse(inv.bt112TaxInclusiveAmount);
  const bt115Val = ExactDecimal.tryParse(inv.bt115DuePayableAmount);
  if (!bt112Val) {
    const loc = inv.bt112Loc ?? inv.monetaryTotalLoc ?? inv.settlementLoc ?? inv.rootLoc;
    findings.push({
      id: 'DE-INBOUND-CORE-BT112',
      ruleId: 'DE-INBOUND-CORE',
      severity: 'FATAL',
      standardRef: '§ 14 Abs. 4 UStG · EN 16931 BT-112',
      xpath: inv.bt112Loc?.xpath ?? `${loc.xpath}/[missing BT-112]`,
      lineNumber: loc.lineNumber,
      title: 'Missing Grand Total / Tax-Inclusive Amount (BT-112)',
      summary:
        'Mandatory BT-112 TaxInclusiveAmount / GrandTotalAmount is missing or non-numeric' +
        (bt115Val ? ` (only BT-115 PayableAmount=${bt115Val.toFixed(2)} found).` : '.'),
      observed: inv.bt112TaxInclusiveAmount || '(empty / missing)',
      expected: 'Numeric BT-112 TaxInclusiveAmount / GrandTotalAmount',
      erpHint,
    });
  }

  return findings;
}

/**
 * Rule 2 [DE-CIUS-MASTERDATA] (FATAL)
 * Trigger strictly when CustomizationID or ProfileID contains "xrechnung" (case-insensitive).
 * Enforces BT-10 Buyer Reference (Leitweg-ID) and complete Seller Contact BG-6 (BT-41, BT-42, BT-43).
 */
export function evaluateDeCiusMasterdata(inv: ParsedInvoice): DiagnosticFinding[] {
  const isXRechnung =
    inv.customizationId.toLowerCase().includes('xrechnung') ||
    inv.profileId.toLowerCase().includes('xrechnung');

  if (!isXRechnung) {
    return [];
  }

  const findings: DiagnosticFinding[] = [];
  const erpHint = {
    erpTarget: 'sap_s4hana' as const,
    erpLabel: 'SAP S/4HANA eDocument Cockpit',
    reference: 'SAP Community #14444209 · BAdI EDOC_ADAPTOR',
    rootCause:
      'BR-DE-15 / BR-DE-2 / BR-DE-5 / BR-DE-6 / BR-DE-7 XRechnung rejections in SAP S/4HANA eDocument Cockpit are caused by master-data and value-mapping gaps (Customer Leitweg-ID / Company Code Contact Person), not invoice entry screen fields.',
    action:
      'Maintain Leitweg-ID in Business Partner master data / EDOMAPV and populate complete Seller Contact (BT-41/42/43) via company-code address master data or BAdI EDOC_ADAPTOR (SET_OUTPUT_DATA).',
  };

  if (!inv.bt10BuyerReference) {
    const loc = inv.bt10Loc ?? inv.rootLoc;
    findings.push({
      id: 'DE-CIUS-MASTERDATA-BT10',
      ruleId: 'DE-CIUS-MASTERDATA',
      severity: 'FATAL',
      standardRef: 'XRechnung CIUS · BR-DE-15 (BT-10)',
      xpath: inv.bt10Loc?.xpath ?? `${loc.xpath}/[missing BT-10 BuyerReference]`,
      lineNumber: loc.lineNumber,
      title: 'Missing XRechnung Buyer Reference / Leitweg-ID (BT-10)',
      summary:
        'German XRechnung profile detected, but mandatory Buyer Reference (BT-10 / Leitweg-ID) is empty or absent.',
      observed: '(empty / missing)',
      expected: 'Non-empty BuyerReference / Leitweg-ID (BT-10)',
      erpHint,
    });
  }

  const missingContactFields: string[] = [];
  if (!inv.bt41SellerContactName) missingContactFields.push('BT-41 Contact Name');
  if (!inv.bt42SellerContactPhone) missingContactFields.push('BT-42 Contact Phone');
  if (!inv.bt43SellerContactEmail) missingContactFields.push('BT-43 Contact Email');

  if (missingContactFields.length > 0) {
    const loc = inv.sellerContactLoc ?? inv.sellerLoc ?? inv.rootLoc;
    findings.push({
      id: 'DE-CIUS-MASTERDATA-BG6',
      ruleId: 'DE-CIUS-MASTERDATA',
      severity: 'FATAL',
      standardRef: 'XRechnung CIUS · BR-DE-2 / BR-DE-5 / BR-DE-6 / BR-DE-7 (BG-6)',
      xpath: loc.xpath,
      lineNumber: loc.lineNumber,
      title: 'Incomplete XRechnung Seller Contact Block (BG-6)',
      summary: `German XRechnung requires all three Seller Contact fields in BG-6. Missing: ${missingContactFields.join(', ')}.`,
      observed: [
        `BT-41=${inv.bt41SellerContactName || 'MISSING'}`,
        `BT-42=${inv.bt42SellerContactPhone || 'MISSING'}`,
        `BT-43=${inv.bt43SellerContactEmail || 'MISSING'}`,
      ].join(' · '),
      expected: 'Non-empty BT-41 (Name), BT-42 (Telephone), and BT-43 (Email)',
      erpHint,
    });
  }

  return findings;
}

/**
 * Rule 3 [FR-CN-BT25-ORDER] (FATAL)
 *  - Run strict UN/CEFACT CII D16B XSD child-element sequence validation inside
 *    `ApplicableHeaderTradeSettlement` across ALL CII D16B documents.
 *  - Require `ram:InvoiceReferencedDocument` (BT-25/BT-26) strictly for French Credit Notes (TypeCode 381).
 */
export function evaluateFrCnBt25Order(inv: ParsedInvoice): DiagnosticFinding[] {
  if (inv.syntax !== 'CII_D16B') {
    return [];
  }

  const findings: DiagnosticFinding[] = [];
  const erpHint = {
    erpTarget: 'odoo' as const,
    erpLabel: 'Odoo 18 / 19 (l10n_fr_pdp)',
    reference: 'odoo/odoo #310963 · BR-FR-CO-05',
    rootCause:
      'Odoo 18/19 l10n_fr_pdp XML builder omits ram:InvoiceReferencedDocument (BT-25/BT-26) on Credit Notes and serializes ApplicableHeaderTradeSettlement children out of UN/CEFACT CII D16B XSD sequence.',
    action:
      'Patch account_edi_xml_cii_facturx / l10n_fr_pdp templates to emit ram:InvoiceReferencedDocument (BT-25/BT-26) strictly after SpecifiedTradeSettlementHeaderMonetarySummation and preserve exact CII_D16B_SETTLEMENT_ORDER.',
  };

  // Part A: Strict CII D16B XSD child-element sequence check across ALL CII D16B documents
  let maxRank = -1;
  let maxElementName = '';
  let maxElementPos = 0;

  for (const child of inv.settlementChildren) {
    const rank = SETTLEMENT_ORDER_INDEX.get(child.localName);
    if (rank === undefined) {
      continue;
    }
    if (rank < maxRank) {
      const expectedBeforeRank = maxRank;
      findings.push({
        id: `FR-CN-BT25-ORDER-SEQ-${child.index + 1}-${child.localName}`,
        ruleId: 'FR-CN-BT25-ORDER',
        severity: 'FATAL',
        standardRef: 'UN/CEFACT CII D16B XSD · HeaderTradeSettlementType',
        xpath: child.loc.xpath,
        lineNumber: child.loc.lineNumber,
        title: `Out-of-Order CII Settlement Node: <${child.tagName}>`,
        summary: `Child #${child.index + 1} <${child.tagName}> (XSD slot ${rank + 1}) appears after child #${maxElementPos} <${maxElementName}> (XSD slot ${expectedBeforeRank + 1}), violating strict CII D16B xsd:sequence order.`,
        observed: `<${child.tagName}> at child position #${child.index + 1} (after <${maxElementName}>)`,
        expected: `<${child.tagName}> (slot ${rank + 1}) MUST precede <${maxElementName}> (slot ${expectedBeforeRank + 1})`,
        erpHint,
      });
    } else {
      maxRank = rank;
      maxElementName = child.tagName;
      maxElementPos = child.index + 1;
    }
  }

  // Part B: Mandatory BT-25/BT-26 Preceding Invoice Reference for French Credit Notes (TypeCode 381)
  if (inv.bt3TypeCode === '381' && isFrenchContext(inv)) {
    const validRefs = inv.invoiceReferencedDocs.filter((ref) => ref.bt25Id.length > 0);
    if (validRefs.length === 0) {
      const targetLoc = inv.settlementLoc ?? inv.rootLoc;
      findings.push({
        id: 'FR-CN-BT25-ORDER-MISSING-BT25',
        ruleId: 'FR-CN-BT25-ORDER',
        severity: 'FATAL',
        standardRef: 'French PDP / Chorus Pro · BR-FR-CO-05 (BT-25 / BT-26)',
        xpath: `${targetLoc.xpath}/[missing ram:InvoiceReferencedDocument]`,
        lineNumber: targetLoc.lineNumber,
        title: 'Missing Preceding Invoice Reference (BT-25/BT-26) on French Credit Note',
        summary:
          'French CII D16B Credit Note (TypeCode 381) omits ram:InvoiceReferencedDocument (BT-25 IssuerAssignedID / BT-26 FormattedIssueDateTime) inside ApplicableHeaderTradeSettlement.',
        observed:
          inv.invoiceReferencedDocs.length === 0
            ? 'No ram:InvoiceReferencedDocument element'
            : 'ram:InvoiceReferencedDocument present with empty ram:IssuerAssignedID',
        expected:
          'ram:InvoiceReferencedDocument with non-empty ram:IssuerAssignedID (BT-25) placed after SpecifiedTradeSettlementHeaderMonetarySummation',
        erpHint,
      });
    }
  }

  return findings;
}

/**
 * Rule 4 [BE-PEPPOL-P0107] (FATAL) & [UBL-CR-600] Guard
 * - Scoped strictly to document-level BG-23 (`cac:TaxSubtotal/cac:TaxCategory` in UBL,
 *   `ram:ApplicableHeaderTradeSettlement/ram:ApplicableTradeTax` in CII).
 * - Trims all XML text nodes and compares VAT rate numerically (`rate.isZero()`).
 * - If a UBL 2.1 document contains `cbc:TaxExemptionReasonCode` inside line-level
 *   `cac:ClassifiedTaxCategory`, emits a distinct `UBL-CR-600` warning rather than `BE-PEPPOL-P0107`.
 */
export function evaluateBePeppolP0107(inv: ParsedInvoice): DiagnosticFinding[] {
  const findings: DiagnosticFinding[] = [];
  const erpHint = {
    erpTarget: 'odoo' as const,
    erpLabel: 'Odoo 19 (Multi-Entity Fiscal Positions)',
    reference: 'odoo/odoo #275975 · PEPPOL-EN16931-P0107',
    rootCause:
      'Multi-entity Odoo 19 upgrade regression where noupdate=True tax records drift across fiscal positions, emitting VATEX-EU-AE reverse-charge exemption codes in BG-23 paired with non-AE categories or non-zero tax rates.',
    action:
      'Audit account.tax records across all Belgian/EU companies and ensure every BG-23 VAT breakdown carrying exemption code VATEX-EU-AE enforces Tax Category "AE" and 0% VAT rate.',
  };

  // Inspect document-level BG-23 VAT breakdown blocks strictly
  inv.bg23VatBreakdowns.forEach((block, idx) => {
    const exCode = block.exemptionReasonCode.trim();
    if (exCode !== 'VATEX-EU-AE') {
      return;
    }

    const category = block.categoryCode.trim();
    const rateRaw = block.rate.trim();
    const parsedRate = ExactDecimal.tryParse(rateRaw);
    const rateIsZero = parsedRate !== null && parsedRate.isZero();

    if (category !== 'AE' || !rateIsZero) {
      const targetLoc = block.exemptionCodeLoc ?? block.categoryLoc ?? block.loc;
      findings.push({
        id: `BE-PEPPOL-P0107-BG23-${idx + 1}`,
        ruleId: 'BE-PEPPOL-P0107',
        severity: 'FATAL',
        standardRef: 'Peppol BIS Billing 3.0 · BR-AE / PEPPOL-EN16931-P0107 (BG-23)',
        xpath: targetLoc.xpath,
        lineNumber: targetLoc.lineNumber,
        title: `Reverse-Charge Tax Drift in BG-23 Block #${idx + 1} (VATEX-EU-AE)`,
        summary:
          'Document-level BG-23 Exemption Reason Code "VATEX-EU-AE" requires Tax Category Code "AE" and a numerically zero (0%) VAT rate.',
        observed: `ExemptionCode="VATEX-EU-AE" · Category="${category || 'MISSING'}" · Rate="${rateRaw || 'MISSING'}%"`,
        expected: 'Category="AE" · Rate=0 (0%)',
        erpHint,
      });
    }
  });

  // UBL-CR-600 guard: UBL prohibits cbc:TaxExemptionReasonCode inside ClassifiedTaxCategory
  if (inv.syntax === 'UBL_2_1') {
    const ublCr600Hint = {
      erpTarget: 'odoo' as const,
      erpLabel: 'UBL 2.1 Line Tax Serializer',
      reference: 'OpenPeppol BIS Billing 3.0 · UBL-CR-600',
      rootCause:
        'UBL 2.1 syntax binding (UBL-CR-600) forbids cbc:TaxExemptionReasonCode inside cac:InvoiceLine/cac:Item/cac:ClassifiedTaxCategory; exemption codes belong strictly on document-level BG-23 (cac:TaxTotal/cac:TaxSubtotal/cac:TaxCategory).',
      action:
        'Remove cbc:TaxExemptionReasonCode from cac:ClassifiedTaxCategory on invoice lines and emit it only on document-level BG-23 cac:TaxSubtotal/cac:TaxCategory.',
    };

    inv.lines.forEach((line, idx) => {
      const exCode = line.taxExemptionReasonCode.trim();
      if (!exCode) {
        return;
      }

      const targetLoc = line.taxExemptionCodeLoc ?? line.taxBlockLoc ?? line.loc;
      findings.push({
        id: `UBL-CR-600-LINE-${line.lineId || idx + 1}`,
        ruleId: 'UBL-CR-600',
        severity: 'SILENT_SEMANTIC',
        standardRef: 'EN 16931 UBL Syntax · UBL-CR-600',
        xpath: targetLoc.xpath,
        lineNumber: targetLoc.lineNumber,
        title: `Disallowed Line-Level TaxExemptionReasonCode on Line ${line.lineId || idx + 1} (UBL-CR-600)`,
        summary:
          'cbc:TaxExemptionReasonCode is not permitted inside cac:ClassifiedTaxCategory under UBL-CR-600. Tax exemption codes must appear strictly in document-level BG-23.',
        observed: `cac:ClassifiedTaxCategory/cbc:TaxExemptionReasonCode="${exCode}"`,
        expected: 'Omit cbc:TaxExemptionReasonCode on line ClassifiedTaxCategory (declare on BG-23 only)',
        erpHint: ublCr600Hint,
      });
    });
  }

  return findings;
}

const PEPPOL_R120_SLACK = ExactDecimal.parse('0.02');

/**
 * Rule 5 [PEPPOL-R120-ARITHMETIC] (FATAL + SILENT_SEMANTIC sub-tolerance tiering)
 * Official May/June 2026 OpenPeppol BIS Billing 3.0 Schematron rules:
 *  - Exact BigInt rational arithmetic: (BT-129 * BT-146) / BT-149 + Line Charges - Line Allowances,
 *    with signed ROUND_HALF_UP applied strictly ONCE at 0.01.
 *  - Guard BT-149 (BaseQuantity) <= 0 with a clean FATAL finding instead of throwing.
 *  - Tiering against official ±0.02 slack:
 *      * |observed - exact_unrounded| > 0.02 => FATAL (PEPPOL-EN16931-R120 Access Point rejection)
 *      * |observed - exact_rounded_half_up| > 0.00 AND |observed - exact_unrounded| <= 0.02
 *          => SILENT_SEMANTIC ("Sub-Tolerance Rounding Drift — Passes Peppol ±0.02 Slack, Causes ERP/GL Penny Drift")
 *  - Separate EN 16931 document total tie-outs:
 *      1) BT-106 == sum(BT-131)
 *      2) BT-109 == BT-106 + BT-108 (doc charges) - BT-107 (doc allowances)
 *      3) BT-112 == BT-109 + BT-110 (total VAT)
 */
export function evaluatePeppolR120Arithmetic(inv: ParsedInvoice): DiagnosticFinding[] {
  const findings: DiagnosticFinding[] = [];
  const erpHint = {
    erpTarget: 'auto' as const,
    erpLabel: 'Peppol Access Point / ERP Rounding Engine',
    reference: 'PEPPOL-EN16931-R120 (±0.02 Slack) · BR-CO-10 / BR-CO-13 / BR-CO-15',
    rootCause:
      'ERP rounded intermediate unit prices or used IEEE-754 floating-point / round-half-to-even (banker’s rounding) instead of exact rational arithmetic with single-step ROUND_HALF_UP to 0.01.',
    action:
      'Compute (BT-129 * BT-146) / BT-149 + Line Charges - Line Allowances in exact rational/decimal arithmetic, apply ROUND_HALF_UP once to 0.01 for BT-131, and tie out BT-106, BT-109, and BT-112 separately.',
  };

  let sumBt131 = ExactDecimal.ZERO;
  let parsedLineCount = 0;

  inv.lines.forEach((line, idx) => {
    const qty = ExactDecimal.tryParse(line.quantity);
    const price = ExactDecimal.tryParse(line.unitPrice);
    const baseQty = ExactDecimal.tryParse(line.baseQuantity || '1');
    const actualNet = ExactDecimal.tryParse(line.lineNetAmount);

    if (actualNet) {
      sumBt131 = sumBt131.add(actualNet);
      parsedLineCount++;
    }

    // Explicit FATAL guard when BT-149 (BaseQuantity) is 0 or negative
    if (baseQty && (baseQty.isZero() || baseQty.isNegative())) {
      const targetLoc = line.baseQtyLoc ?? line.loc;
      findings.push({
        id: `PEPPOL-R120-BT149-INVALID-${line.lineId || idx + 1}`,
        ruleId: 'PEPPOL-R120-ARITHMETIC',
        severity: 'FATAL',
        standardRef: 'EN 16931 BT-149 · PEPPOL-EN16931-R120 (BaseQuantity > 0)',
        xpath: targetLoc.xpath,
        lineNumber: targetLoc.lineNumber,
        title: `Invalid Base Quantity on Line ${line.lineId || idx + 1} (BT-149 ≤ 0)`,
        summary: `Item price base quantity (BT-149) must be strictly positive (> 0); received "${line.baseQuantity}". Division aborted safely without runtime error.`,
        observed: `BT-149 = ${line.baseQuantity}`,
        expected: 'Positive numeric BT-149 BaseQuantity (> 0)',
        erpHint,
      });
      return;
    }

    if (!qty || !price || !baseQty || !actualNet) {
      return;
    }

    // Exact rational computation without premature division rounding:
    // (BT-129 * BT-146) / BT-149
    let exactUnrounded = qty.mul(price).div(baseQty);
    let chargesTotal = ExactDecimal.ZERO;
    let allowancesTotal = ExactDecimal.ZERO;

    for (const ac of line.allowancesCharges) {
      const acAmt = ExactDecimal.tryParse(ac.amount);
      if (!acAmt) continue;
      if (ac.isCharge) {
        chargesTotal = chargesTotal.add(acAmt);
      } else {
        allowancesTotal = allowancesTotal.add(acAmt);
      }
    }

    exactUnrounded = exactUnrounded.add(chargesTotal).sub(allowancesTotal);
    const expectedRounded = exactUnrounded.roundHalfUp(2);
    const unroundedAbsDiff = actualNet.sub(exactUnrounded).abs();
    const roundedDiff = actualNet.sub(expectedRounded);

    const exceedsPeppolSlack = unroundedAbsDiff.compare(PEPPOL_R120_SLACK) > 0;
    const hasSubToleranceDrift = !exceedsPeppolSlack && !roundedDiff.isZero();

    if (exceedsPeppolSlack || hasSubToleranceDrift) {
      const driftSign = roundedDiff.isNegative() ? '' : '+';
      const basePart =
        baseQty.eq(ExactDecimal.ONE)
          ? `${line.quantity} * ${line.unitPrice}`
          : `${line.quantity} * (${line.unitPrice} / ${line.baseQuantity})`;
      const acPart =
        (!chargesTotal.isZero() ? ` + ${chargesTotal.toExactString()}` : '') +
        (!allowancesTotal.isZero() ? ` - ${allowancesTotal.toExactString()}` : '');
      const formula = `${basePart}${acPart} = ${exactUnrounded.toExactString()} -> ${expectedRounded.toFixed(2)}`;
      const targetLoc = line.lineNetLoc ?? line.loc;

      if (exceedsPeppolSlack) {
        findings.push({
          id: `PEPPOL-R120-LINE-${line.lineId || idx + 1}`,
          ruleId: 'PEPPOL-R120-ARITHMETIC',
          severity: 'FATAL',
          standardRef: 'PEPPOL-EN16931-R120 (BT-131 ±0.02 Slack Exceeded)',
          xpath: targetLoc.xpath,
          lineNumber: targetLoc.lineNumber,
          title: `Line ${line.lineId || idx + 1} Net Amount Rejects at Peppol AP (BT-131 Drift > 0.02)`,
          summary: `Exact BigInt rational calculation (${formula}) differs from reported BT-131 (${actualNet.toFixed(2)}) by |Δ|=${unroundedAbsDiff.toExactString()}, exceeding official PEPPOL-EN16931-R120 ±0.02 tolerance.`,
          observed: actualNet.toFixed(2),
          expected: `${expectedRounded.toFixed(2)} (unrounded ${exactUnrounded.toExactString()}, |Δ|=${unroundedAbsDiff.toExactString()} > 0.02)`,
          drift: `${driftSign}${roundedDiff.toFixed(2)}`,
          formula,
          erpHint,
        });
      } else {
        findings.push({
          id: `PEPPOL-R120-SUBTOL-LINE-${line.lineId || idx + 1}`,
          ruleId: 'PEPPOL-R120-ARITHMETIC',
          severity: 'SILENT_SEMANTIC',
          standardRef: 'PEPPOL-EN16931-R120 (±0.02 Slack) · ERP/GL Ledger Rounding',
          xpath: targetLoc.xpath,
          lineNumber: targetLoc.lineNumber,
          title:
            'Sub-Tolerance Rounding Drift — Passes Peppol ±0.02 Slack, Causes ERP/GL Penny Drift',
          summary: `Line ${line.lineId || idx + 1} (${formula}) reports ${actualNet.toFixed(2)}. Unrounded variance |Δ|=${unroundedAbsDiff.toExactString()} ≤ 0.02 passes Peppol Access Points, but causes silent penny drift in ERP/GL reconciliation.`,
          observed: actualNet.toFixed(2),
          expected: `${expectedRounded.toFixed(2)} (unrounded ${exactUnrounded.toExactString()}, |Δ|=${unroundedAbsDiff.toExactString()} ≤ 0.02)`,
          drift: `${driftSign}${roundedDiff.toFixed(2)}`,
          formula,
          erpHint: {
            ...erpHint,
            rootCause:
              'ERP applied half-to-even (banker’s rounding) or truncated intermediate precision. Because |observed - exact_unrounded| ≤ 0.02, OpenPeppol R120 allows the file through, causing silent penny reconciliation mismatches between buyer and seller ledgers.',
          },
        });
      }
    }
  });

  // Document Tie-Out 1: BT-106 == sum(BT-131)
  const bt106 = ExactDecimal.tryParse(inv.bt106SumLineNet);
  if (bt106 && parsedLineCount > 0) {
    const expectedBt106 = sumBt131.roundHalfUp(2);
    if (!bt106.eq(expectedBt106)) {
      const drift = bt106.sub(expectedBt106);
      const driftSign = drift.isNegative() ? '' : '+';
      const loc = inv.bt106Loc ?? inv.monetaryTotalLoc ?? inv.rootLoc;
      findings.push({
        id: 'PEPPOL-R120-TIEOUT-BT106',
        ruleId: 'PEPPOL-R120-ARITHMETIC',
        severity: 'FATAL',
        standardRef: 'EN 16931 BR-CO-10 (BT-106 = Σ BT-131)',
        xpath: loc.xpath,
        lineNumber: loc.lineNumber,
        title: 'Document Line Total Tie-Out Mismatch (BT-106)',
        summary: `Sum of invoice line net amounts Σ(BT-131) = ${expectedBt106.toFixed(2)}, but BT-106 reports ${bt106.toFixed(2)}.`,
        observed: bt106.toFixed(2),
        expected: expectedBt106.toFixed(2),
        drift: `${driftSign}${drift.toFixed(2)}`,
        formula: `sum(BT-131 across ${parsedLineCount} lines) = ${expectedBt106.toFixed(2)}`,
        erpHint,
      });
    }
  }

  // Document Tie-Out 2: BT-109 == BT-106 + BT-108 (doc charges) - BT-107 (doc allowances)
  const bt109 = ExactDecimal.tryParse(inv.bt109TaxExclusiveAmount);
  if (bt106 && bt109) {
    const bt107 = ExactDecimal.tryParse(inv.bt107SumAllowances) ?? ExactDecimal.ZERO;
    const bt108 = ExactDecimal.tryParse(inv.bt108SumCharges) ?? ExactDecimal.ZERO;
    const expectedBt109 = bt106.add(bt108).sub(bt107).roundHalfUp(2);

    if (!bt109.eq(expectedBt109)) {
      const drift = bt109.sub(expectedBt109);
      const driftSign = drift.isNegative() ? '' : '+';
      const loc = inv.bt109Loc ?? inv.monetaryTotalLoc ?? inv.rootLoc;
      findings.push({
        id: 'PEPPOL-R120-TIEOUT-BT109',
        ruleId: 'PEPPOL-R120-ARITHMETIC',
        severity: 'FATAL',
        standardRef: 'EN 16931 BR-CO-13 (BT-109 = BT-106 + BT-108 - BT-107)',
        xpath: loc.xpath,
        lineNumber: loc.lineNumber,
        title: 'Tax-Exclusive Total Tie-Out Mismatch (BT-109)',
        summary: `BT-106 (${bt106.toFixed(2)}) + BT-108 (${bt108.toFixed(2)}) - BT-107 (${bt107.toFixed(2)}) = ${expectedBt109.toFixed(2)}, but BT-109 reports ${bt109.toFixed(2)}.`,
        observed: bt109.toFixed(2),
        expected: expectedBt109.toFixed(2),
        drift: `${driftSign}${drift.toFixed(2)}`,
        formula: `${bt106.toFixed(2)} + ${bt108.toFixed(2)} - ${bt107.toFixed(2)} = ${expectedBt109.toFixed(2)}`,
        erpHint,
      });
    }
  }

  // Document Tie-Out 3: BT-112 == BT-109 + BT-110 (total VAT)
  const bt112 = ExactDecimal.tryParse(inv.bt112TaxInclusiveAmount);
  if (bt109 && bt112) {
    const bt110 = ExactDecimal.tryParse(inv.bt110TotalVatAmount) ?? ExactDecimal.ZERO;
    const expectedBt112 = bt109.add(bt110).roundHalfUp(2);

    if (!bt112.eq(expectedBt112)) {
      const drift = bt112.sub(expectedBt112);
      const driftSign = drift.isNegative() ? '' : '+';
      const loc = inv.bt112Loc ?? inv.monetaryTotalLoc ?? inv.rootLoc;
      findings.push({
        id: 'PEPPOL-R120-TIEOUT-BT112',
        ruleId: 'PEPPOL-R120-ARITHMETIC',
        severity: 'FATAL',
        standardRef: 'EN 16931 BR-CO-15 (BT-112 = BT-109 + BT-110)',
        xpath: loc.xpath,
        lineNumber: loc.lineNumber,
        title: 'Tax-Inclusive Grand Total Tie-Out Mismatch (BT-112)',
        summary: `BT-109 (${bt109.toFixed(2)}) + BT-110 VAT (${bt110.toFixed(2)}) = ${expectedBt112.toFixed(2)}, but BT-112 reports ${bt112.toFixed(2)}.`,
        observed: bt112.toFixed(2),
        expected: expectedBt112.toFixed(2),
        drift: `${driftSign}${drift.toFixed(2)}`,
        formula: `${bt109.toFixed(2)} + ${bt110.toFixed(2)} = ${expectedBt112.toFixed(2)}`,
        erpHint,
      });
    }
  }

  return findings;
}

/**
 * Rule 6 [FR-SILENT-BT8-VAT] (SILENT_SEMANTIC)
 * Strictly enforces EN 16931 BR-CL-06 syntax-specific code lists:
 *  - CII D16B (`ram:ApplicableTradeTax/ram:DueDateTypeCode`, UNTDID 2475):
 *      ONLY accepts "72" (Paid to date); flags "5", "29", "432", or missing.
 *  - UBL 2.1 (`cac:InvoicePeriod/cbc:DescriptionCode`, UNTDID 2005):
 *      ONLY accepts "432" (Paid to date); flags "3", "35", "72", or missing.
 */
export function evaluateFrSilentBt8Vat(
  inv: ParsedInvoice,
  effectiveVatRegime: VatRegime
): DiagnosticFinding[] {
  if (effectiveVatRegime !== 'cash_basis') {
    return [];
  }

  const findings: DiagnosticFinding[] = [];
  const baseErpHint = {
    erpTarget: 'odoo' as const,
    erpLabel: 'Odoo 18 / 19 / 20 (account_edi_ubl_cii · l10n_fr_pdp)',
    reference: 'odoo/odoo #310964 · EN 16931 BR-CL-06 · TVA sur les encaissements',
  };

  if (inv.syntax === 'CII_D16B') {
    const ciiErpHint = {
      ...baseErpHint,
      rootCause:
        'Odoo 18/19/20 account_edi_ubl_cii / l10n_fr_pdp hardcodes CII BT-8=5 (UNTDID 2475 Invoice Date) and omits tax_exigibility from tax grouping keys when generating CII D16B XML.',
      action:
        'Include tax_exigibility in tax aggregation keys and emit UNTDID 2475 code "72" (Paid to date) in ram:ApplicableTradeTax/ram:DueDateTypeCode for CII D16B cash-basis VAT.',
    };

    if (inv.bg23VatBreakdowns.length === 0) {
      const loc = inv.settlementLoc ?? inv.rootLoc;
      findings.push({
        id: 'FR-SILENT-BT8-VAT-CII-NO-TAX',
        ruleId: 'FR-SILENT-BT8-VAT',
        severity: 'SILENT_SEMANTIC',
        standardRef: 'EN 16931 BT-8 / BR-CL-06 (UNTDID 2475) · French Cash-Basis VAT',
        xpath: `${loc.xpath}/ram:ApplicableTradeTax/ram:DueDateTypeCode`,
        lineNumber: loc.lineNumber,
        title: 'Silent Cash-Basis VAT Exigibility Defect (CII BT-8 Missing)',
        summary:
          'Passes standard Schematron with 0 errors, but creates legally invalid VAT filing. Under Cash-Basis (TVA sur les encaissements), CII D16B requires ram:ApplicableTradeTax/ram:DueDateTypeCode set to UNTDID 2475 code "72".',
        observed: 'ram:DueDateTypeCode=(missing)',
        expected: 'ram:DueDateTypeCode="72" (UNTDID 2475 — Paid to date)',
        erpHint: ciiErpHint,
      });
      return findings;
    }

    inv.bg23VatBreakdowns.forEach((block, idx) => {
      const code = block.dueDateTypeCode.trim();
      if (code !== CII_CASH_BASIS_BT8_CODE) {
        const targetLoc = block.dueDateTypeCodeLoc ?? block.loc;
        const codeLabel =
          code === '5'
            ? 'Invoice Date — Accrual (UNTDID 2475)'
            : code === '29'
              ? 'Delivery Date — Accrual (UNTDID 2475)'
              : code === '432'
                ? 'Invalid in CII — "432" belongs to UBL UNTDID 2005, not CII UNTDID 2475'
                : 'Non-Cash-Basis Code';
        const observedDesc = code
          ? `ram:DueDateTypeCode="${code}" (${codeLabel})`
          : 'ram:DueDateTypeCode=(missing)';

        findings.push({
          id: `FR-SILENT-BT8-VAT-CII-${idx + 1}`,
          ruleId: 'FR-SILENT-BT8-VAT',
          severity: 'SILENT_SEMANTIC',
          standardRef: 'EN 16931 BT-8 / BR-CL-06 (UNTDID 2475) · French Cash-Basis VAT',
          xpath: targetLoc.xpath,
          lineNumber: targetLoc.lineNumber,
          title: `Silent Cash-Basis VAT Defect in BG-23 #${idx + 1} (CII BT-8=${code || 'MISSING'})`,
          summary:
            'Passes standard Schematron with 0 errors, but creates legally invalid VAT filing. Under Cash-Basis (TVA sur les encaissements), CII D16B ram:ApplicableTradeTax/ram:DueDateTypeCode must strictly be UNTDID 2475 code "72" (never "5", "29", "432", or omitted).',
          observed: observedDesc,
          expected: 'ram:DueDateTypeCode="72" (UNTDID 2475 — Paid to date)',
          erpHint: ciiErpHint,
        });
      }
    });
  } else if (inv.syntax === 'UBL_2_1') {
    const ublErpHint = {
      ...baseErpHint,
      rootCause:
        'Odoo 18/19/20 account_edi_ubl_cii / l10n_fr_pdp omits tax_exigibility from tax grouping keys or emits accrual UNTDID 2005 codes ("3" / "35") instead of cash-basis code "432" in UBL 2.1 XML.',
      action:
        'Include tax_exigibility in tax aggregation keys and emit UNTDID 2005 code "432" (Paid to date) in cac:InvoicePeriod/cbc:DescriptionCode for UBL 2.1 cash-basis VAT.',
    };

    const code = inv.bt8TaxPointDateCode.trim();
    if (code !== UBL_CASH_BASIS_BT8_CODE) {
      const targetLoc = inv.bt8Loc ?? inv.bt7Loc ?? inv.rootLoc;
      const codeLabel =
        code === '3'
          ? 'Invoice Document Issue Date — Accrual (UNTDID 2005)'
          : code === '35'
            ? 'Delivery Date — Accrual (UNTDID 2005)'
            : code === '72'
              ? 'Invalid in UBL — "72" belongs to CII UNTDID 2475, not UBL UNTDID 2005'
              : 'Non-Cash-Basis Code';
      const observedDesc = code
        ? `cbc:DescriptionCode="${code}" (${codeLabel})`
        : inv.bt7TaxPointDate
          ? `cbc:TaxPointDate="${inv.bt7TaxPointDate}" (BT-8 DescriptionCode missing)`
          : 'cac:InvoicePeriod/cbc:DescriptionCode=(missing)';

      findings.push({
        id: 'FR-SILENT-BT8-VAT-UBL',
        ruleId: 'FR-SILENT-BT8-VAT',
        severity: 'SILENT_SEMANTIC',
        standardRef: 'EN 16931 BT-8 / BR-CL-06 (UNTDID 2005) · Cash-Basis VAT',
        xpath: targetLoc.xpath,
        lineNumber: targetLoc.lineNumber,
        title: `Silent Cash-Basis VAT Defect (UBL BT-8=${code || 'MISSING'})`,
        summary:
          'Passes standard Schematron with 0 errors, but creates legally invalid VAT filing. Under Cash-Basis (TVA sur les encaissements), UBL 2.1 cac:InvoicePeriod/cbc:DescriptionCode must strictly be UNTDID 2005 code "432" (never "3", "35", "72", or omitted).',
        observed: observedDesc,
        expected: 'cac:InvoicePeriod/cbc:DescriptionCode="432" (UNTDID 2005 — Paid to date)',
        erpHint: ublErpHint,
      });
    }
  }

  return findings;
}
