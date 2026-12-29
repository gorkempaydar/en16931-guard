import type {
  DocumentKind,
  ElementSourceLoc,
  InvoiceSyntax,
  ParsedAllowanceCharge,
  ParsedInvoice,
  ParsedInvoiceLine,
  ParsedSettlementChild,
  ParsedVatBreakdown,
} from '../types/diagnostic';

interface ScannedOpenTag {
  lineNumber: number;
  tagName: string;
  localName: string;
  xpath: string;
}

/**
 * Hardened XML source scanner that indexes the 1-based line number and deterministic
 * indexed XPath of every element start-tag in document order.
 *
 * Explicitly skips:
 *  - XML comments: <!-- ... -->
 *  - CDATA sections: <![CDATA[ ... ]]>
 *  - Processing instructions: <? ... ?>
 *  - DOCTYPE / entity declarations: <!DOCTYPE ... [ ... ]> or <! ... >
 *
 * Properly handles:
 *  - Quoted attribute values containing '>' or '/' (single and double quotes)
 *  - Multiline attributes
 *  - Self-closing tags (<tag ... />)
 */
export function scanXmlElementLocations(rawXml: string): ScannedOpenTag[] {
  const results: ScannedOpenTag[] = [];
  const stack: Array<{ tagName: string; childCounts: Map<string, number> }> = [];
  const rootCounts = new Map<string, number>();

  let i = 0;
  let line = 1;
  const len = rawXml.length;

  const advance = (count: number = 1) => {
    for (let k = 0; k < count && i < len; k++) {
      if (rawXml[i] === '\n') {
        line++;
      }
      i++;
    }
  };

  while (i < len) {
    if (rawXml[i] !== '<') {
      advance(1);
      continue;
    }

    // 1. Skip XML comment <!-- ... -->
    if (rawXml.startsWith('<!--', i)) {
      advance(4);
      while (i < len && !rawXml.startsWith('-->', i)) {
        advance(1);
      }
      if (rawXml.startsWith('-->', i)) advance(3);
      continue;
    }

    // 2. Skip CDATA <![CDATA[ ... ]]>
    if (rawXml.startsWith('<![CDATA[', i)) {
      advance(9);
      while (i < len && !rawXml.startsWith(']]>', i)) {
        advance(1);
      }
      if (rawXml.startsWith(']]>', i)) advance(3);
      continue;
    }

    // 3. Skip processing instruction <? ... ?>
    if (rawXml.startsWith('<?', i)) {
      advance(2);
      while (i < len && !rawXml.startsWith('?>', i)) {
        advance(1);
      }
      if (rawXml.startsWith('?>', i)) advance(2);
      continue;
    }

    // 4. Skip DOCTYPE / markup declarations <! ... >
    if (rawXml.startsWith('<!', i)) {
      advance(2);
      let bracketDepth = 0;
      let quote: string | null = null;
      while (i < len) {
        const ch = rawXml[i];
        if (quote) {
          if (ch === quote) quote = null;
        } else {
          if (ch === '"' || ch === "'") {
            quote = ch;
          } else if (ch === '[') {
            bracketDepth++;
          } else if (ch === ']' && bracketDepth > 0) {
            bracketDepth--;
          } else if (ch === '>' && bracketDepth === 0) {
            advance(1);
            break;
          }
        }
        advance(1);
      }
      continue;
    }

    // 5. Closing tag </tagName>
    if (rawXml.startsWith('</', i)) {
      advance(2);
      while (i < len && rawXml[i] !== '>') {
        advance(1);
      }
      if (i < len && rawXml[i] === '>') advance(1);
      if (stack.length > 0) {
        stack.pop();
      }
      continue;
    }

    // 6. Opening (or self-closing) element tag
    const startLine = line;
    advance(1); // consume '<'

    // Read tag name
    const nameStart = i;
    while (
      i < len &&
      rawXml[i] !== '>' &&
      rawXml[i] !== '/' &&
      rawXml[i] !== ' ' &&
      rawXml[i] !== '\t' &&
      rawXml[i] !== '\n' &&
      rawXml[i] !== '\r'
    ) {
      advance(1);
    }
    const tagName = rawXml.slice(nameStart, i);

    // Scan attributes safely until closing '>' or '/>'
    let selfClosing = false;
    let quote: string | null = null;
    let prevNonWs = '';
    while (i < len) {
      const ch = rawXml[i];
      if (quote) {
        if (ch === quote) {
          quote = null;
        }
        advance(1);
      } else {
        if (ch === '"' || ch === "'") {
          quote = ch;
          prevNonWs = ch;
          advance(1);
        } else if (ch === '>') {
          selfClosing = prevNonWs === '/';
          advance(1);
          break;
        } else {
          if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r') {
            prevNonWs = ch;
          }
          advance(1);
        }
      }
    }

    if (!tagName) continue;

    const localName = tagName.includes(':') ? tagName.slice(tagName.indexOf(':') + 1) : tagName;
    const siblingMap = stack.length === 0 ? rootCounts : stack[stack.length - 1].childCounts;
    const occurrence = (siblingMap.get(tagName) ?? 0) + 1;
    siblingMap.set(tagName, occurrence);

    const parentPath =
      stack.length === 0
        ? ''
        : results.length > 0
          ? buildXPathPrefix(stack)
          : '';
    const segment = `${tagName}[${occurrence}]`;
    const xpath = `${parentPath}/${segment}`;

    results.push({
      lineNumber: startLine,
      tagName,
      localName,
      xpath,
    });

    if (!selfClosing) {
      stack.push({ tagName: segment, childCounts: new Map<string, number>() });
    }
  }

  return results;
}

function buildXPathPrefix(stack: Array<{ tagName: string }>): string {
  return stack.map((item) => `/${item.tagName}`).join('');
}

function buildElementLocationMap(root: Element, scanned: ScannedOpenTag[]): WeakMap<Element, ElementSourceLoc> {
  const map = new WeakMap<Element, ElementSourceLoc>();
  let cursor = 0;

  const walk = (el: Element) => {
    // Match against scanned open tags in document order (tolerant fallback search window)
    let matched: ScannedOpenTag | undefined;
    if (cursor < scanned.length && scanned[cursor].localName === el.localName) {
      matched = scanned[cursor];
      cursor++;
    } else {
      for (let lookahead = cursor; lookahead < Math.min(scanned.length, cursor + 12); lookahead++) {
        if (scanned[lookahead].localName === el.localName) {
          matched = scanned[lookahead];
          cursor = lookahead + 1;
          break;
        }
      }
    }

    if (matched) {
      map.set(el, {
        lineNumber: matched.lineNumber,
        xpath: matched.xpath,
        tagName: matched.tagName,
        localName: matched.localName,
      });
    } else {
      map.set(el, {
        lineNumber: 1,
        xpath: `/${el.tagName}`,
        tagName: el.tagName,
        localName: el.localName,
      });
    }

    const children = el.children;
    for (let idx = 0; idx < children.length; idx++) {
      walk(children[idx]);
    }
  };

  walk(root);
  return map;
}

// Namespace-agnostic DOM helpers
function directChildren(parent: Element | null | undefined, localName?: string): Element[] {
  if (!parent) return [];
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (!localName || child.localName === localName) {
      out.push(child);
    }
  }
  return out;
}

function firstChild(parent: Element | null | undefined, localName: string): Element | null {
  if (!parent) return null;
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.localName === localName) return child;
  }
  return null;
}

function firstByPath(root: Element | null | undefined, path: string[]): Element | null {
  let curr: Element | null | undefined = root;
  for (const segment of path) {
    curr = firstChild(curr, segment);
    if (!curr) return null;
  }
  return curr ?? null;
}

function allByPath(root: Element | null | undefined, path: string[]): Element[] {
  if (!root || path.length === 0) return [];
  let level: Element[] = [root];
  for (const segment of path) {
    const next: Element[] = [];
    for (const node of level) {
      next.push(...directChildren(node, segment));
    }
    level = next;
    if (level.length === 0) break;
  }
  return level;
}

function trimmedText(el: Element | null | undefined): string {
  return (el?.textContent ?? '').trim();
}

export interface XmlParseOutcome {
  ok: boolean;
  parseError?: string;
  parseErrorLine?: number;
  invoice?: ParsedInvoice;
}

function detectParserError(doc: Document): { message: string; line?: number } | null {
  const root = doc.documentElement;
  if (!root) {
    return { message: 'Empty XML document (no root element found).', line: 1 };
  }

  const errNodes = [
    ...Array.from(doc.getElementsByTagName('parsererror')),
    ...Array.from(doc.getElementsByTagNameNS('*', 'parsererror')),
  ];

  if (root.localName === 'parsererror' || errNodes.length > 0) {
    const errEl = errNodes[0] ?? root;
    const rawMsg = (errEl.textContent ?? 'XML syntax error').replace(/\s+/g, ' ').trim();
    const lineMatch = /line\s+(\d+)/i.exec(rawMsg);
    const lineNum = lineMatch ? parseInt(lineMatch[1], 10) : undefined;
    return {
      message: rawMsg.slice(0, 260),
      line: Number.isFinite(lineNum) && (lineNum ?? 0) > 0 ? lineNum : 1,
    };
  }

  return null;
}

export function parseInvoiceXml(rawXml: string): XmlParseOutcome {
  const trimmedRaw = rawXml.trim();
  if (!trimmedRaw) {
    return {
      ok: false,
      parseError: 'Document is empty. Provide valid UBL 2.1 or CII D16B XML content.',
      parseErrorLine: 1,
    };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(rawXml, 'application/xml');
  const parserErr = detectParserError(doc);
  if (parserErr) {
    return {
      ok: false,
      parseError: parserErr.message,
      parseErrorLine: parserErr.line ?? 1,
    };
  }

  const root = doc.documentElement;
  const scanned = scanXmlElementLocations(rawXml);
  const locMap = buildElementLocationMap(root, scanned);
  const getLoc = (el: Element | null | undefined, fallback: ElementSourceLoc): ElementSourceLoc =>
    el ? locMap.get(el) ?? fallback : fallback;

  const rootLoc: ElementSourceLoc = locMap.get(root) ?? {
    lineNumber: 1,
    xpath: `/${root.tagName}`,
    tagName: root.tagName,
    localName: root.localName,
  };

  const rootLocal = root.localName;
  const rootNs = root.namespaceURI ?? '';

  const isUblInvoice =
    rootLocal === 'Invoice' || rootNs.includes('urn:oasis:names:specification:ubl:schema:xsd:Invoice');
  const isUblCreditNote =
    rootLocal === 'CreditNote' || rootNs.includes('urn:oasis:names:specification:ubl:schema:xsd:CreditNote');
  const isCii =
    rootLocal === 'CrossIndustryInvoice' ||
    rootNs.includes('urn:un:unece:uncefact:data:standard:CrossIndustryInvoice');

  if (isUblInvoice || isUblCreditNote) {
    return {
      ok: true,
      invoice: extractUblInvoice(root, rootLoc, getLoc, isUblCreditNote ? 'CreditNote' : 'Invoice'),
    };
  }

  if (isCii) {
    return {
      ok: true,
      invoice: extractCiiInvoice(root, rootLoc, getLoc),
    };
  }

  return {
    ok: true,
    invoice: {
      syntax: 'UNKNOWN' as InvoiceSyntax,
      documentKind: 'Unknown' as DocumentKind,
      rootLoc,
      bt1InvoiceId: '',
      bt2IssueDate: '',
      bt3TypeCode: '',
      bt5Currency: '',
      bt7TaxPointDate: '',
      bt8TaxPointDateCode: '',
      bt10BuyerReference: '',
      profileId: '',
      customizationId: '',
      sellerName: '',
      sellerCountry: '',
      bt41SellerContactName: '',
      bt42SellerContactPhone: '',
      bt43SellerContactEmail: '',
      buyerName: '',
      buyerCountry: '',
      bg23VatBreakdowns: [],
      lines: [],
      docAllowancesCharges: [],
      bt106SumLineNet: '',
      bt107SumAllowances: '',
      bt108SumCharges: '',
      bt109TaxExclusiveAmount: '',
      bt110TotalVatAmount: '',
      bt112TaxInclusiveAmount: '',
      bt115DuePayableAmount: '',
      settlementChildren: [],
      invoiceReferencedDocs: [],
    },
  };
}

function extractUblInvoice(
  root: Element,
  rootLoc: ElementSourceLoc,
  getLoc: (el: Element | null | undefined, fallback: ElementSourceLoc) => ElementSourceLoc,
  documentKind: DocumentKind
): ParsedInvoice {
  const bt1El = firstChild(root, 'ID');
  const bt2El = firstChild(root, 'IssueDate');
  const bt3El = firstChild(root, documentKind === 'CreditNote' ? 'CreditNoteTypeCode' : 'InvoiceTypeCode');
  const bt5El = firstChild(root, 'DocumentCurrencyCode');
  const bt7El = firstChild(root, 'TaxPointDate');
  const bt8El = firstByPath(root, ['InvoicePeriod', 'DescriptionCode']);
  const bt10El = firstChild(root, 'BuyerReference');
  const customizationEl = firstChild(root, 'CustomizationID');
  const profileEl = firstChild(root, 'ProfileID');

  const sellerParty = firstByPath(root, ['AccountingSupplierParty', 'Party']);
  const sellerNameEl =
    firstByPath(sellerParty, ['PartyLegalEntity', 'RegistrationName']) ??
    firstByPath(sellerParty, ['PartyName', 'Name']);
  const sellerCountryEl = firstByPath(sellerParty, ['PostalAddress', 'Country', 'IdentificationCode']);
  const sellerContact = firstChild(sellerParty, 'Contact');

  const buyerParty = firstByPath(root, ['AccountingCustomerParty', 'Party']);
  const buyerNameEl =
    firstByPath(buyerParty, ['PartyLegalEntity', 'RegistrationName']) ??
    firstByPath(buyerParty, ['PartyName', 'Name']);
  const buyerCountryEl = firstByPath(buyerParty, ['PostalAddress', 'Country', 'IdentificationCode']);

  // BG-23 VAT Breakdowns (cac:TaxTotal / cac:TaxSubtotal)
  const bg23VatBreakdowns: ParsedVatBreakdown[] = [];
  const taxTotals = directChildren(root, 'TaxTotal');
  for (const taxTotal of taxTotals) {
    const subtotals = directChildren(taxTotal, 'TaxSubtotal');
    for (const sub of subtotals) {
      const taxCat = firstChild(sub, 'TaxCategory');
      const catIdEl = firstChild(taxCat, 'ID');
      const rateEl = firstChild(taxCat, 'Percent');
      const exCodeEl = firstChild(taxCat, 'TaxExemptionReasonCode');
      const exReasonEl = firstChild(taxCat, 'TaxExemptionReason');
      const taxableEl = firstChild(sub, 'TaxableAmount');
      const taxAmtEl = firstChild(sub, 'TaxAmount');

      bg23VatBreakdowns.push({
        categoryCode: trimmedText(catIdEl),
        rate: trimmedText(rateEl),
        taxableAmount: trimmedText(taxableEl),
        taxAmount: trimmedText(taxAmtEl),
        exemptionReasonCode: trimmedText(exCodeEl),
        exemptionReason: trimmedText(exReasonEl),
        dueDateTypeCode: '',
        loc: getLoc(sub, rootLoc),
        categoryLoc: catIdEl ? getLoc(catIdEl, rootLoc) : undefined,
        rateLoc: rateEl ? getLoc(rateEl, rootLoc) : undefined,
        exemptionCodeLoc: exCodeEl ? getLoc(exCodeEl, rootLoc) : undefined,
      });
    }
  }

  // Document-level Allowances / Charges
  const docAllowancesCharges: ParsedAllowanceCharge[] = directChildren(root, 'AllowanceCharge').map((ac) => {
    const indicator = trimmedText(firstChild(ac, 'ChargeIndicator')).toLowerCase();
    const amtEl = firstChild(ac, 'Amount');
    return {
      isCharge: indicator === 'true',
      amount: trimmedText(amtEl),
      loc: getLoc(amtEl ?? ac, rootLoc),
    };
  });

  // Lines (cac:InvoiceLine or cac:CreditNoteLine)
  const lineTag = documentKind === 'CreditNote' ? 'CreditNoteLine' : 'InvoiceLine';
  const qtyTag = documentKind === 'CreditNote' ? 'CreditedQuantity' : 'InvoicedQuantity';
  const lines: ParsedInvoiceLine[] = directChildren(root, lineTag).map((lineEl) => {
    const lineIdEl = firstChild(lineEl, 'ID');
    const qtyEl = firstChild(lineEl, qtyTag);
    const netEl = firstChild(lineEl, 'LineExtensionAmount');
    const priceEl = firstChild(lineEl, 'Price');
    const priceAmtEl = firstChild(priceEl, 'PriceAmount');
    const baseQtyEl = firstChild(priceEl, 'BaseQuantity');
    const lineAcs: ParsedAllowanceCharge[] = directChildren(lineEl, 'AllowanceCharge').map((ac) => {
      const ind = trimmedText(firstChild(ac, 'ChargeIndicator')).toLowerCase();
      const amtEl = firstChild(ac, 'Amount');
      return {
        isCharge: ind === 'true',
        amount: trimmedText(amtEl),
        loc: getLoc(amtEl ?? ac, rootLoc),
      };
    });

    const itemTaxCat = firstByPath(lineEl, ['Item', 'ClassifiedTaxCategory']);
    const lineExCodeEl = firstChild(itemTaxCat, 'TaxExemptionReasonCode');
    return {
      lineId: trimmedText(lineIdEl),
      quantity: trimmedText(qtyEl),
      unitPrice: trimmedText(priceAmtEl),
      baseQuantity: trimmedText(baseQtyEl) || '1',
      lineNetAmount: trimmedText(netEl),
      allowancesCharges: lineAcs,
      taxCategoryCode: trimmedText(firstChild(itemTaxCat, 'ID')),
      taxRate: trimmedText(firstChild(itemTaxCat, 'Percent')),
      taxExemptionReasonCode: trimmedText(lineExCodeEl),
      loc: getLoc(lineEl, rootLoc),
      lineNetLoc: netEl ? getLoc(netEl, rootLoc) : undefined,
      baseQtyLoc: baseQtyEl ? getLoc(baseQtyEl, rootLoc) : undefined,
      taxBlockLoc: itemTaxCat ? getLoc(itemTaxCat, rootLoc) : undefined,
      taxExemptionCodeLoc: lineExCodeEl ? getLoc(lineExCodeEl, rootLoc) : undefined,
    };
  });

  // LegalMonetaryTotal
  const lmt = firstChild(root, 'LegalMonetaryTotal');
  const bt106El = firstChild(lmt, 'LineExtensionAmount');
  const bt107El = firstChild(lmt, 'AllowanceTotalAmount');
  const bt108El = firstChild(lmt, 'ChargeTotalAmount');
  const bt109El = firstChild(lmt, 'TaxExclusiveAmount');
  const bt112El = firstChild(lmt, 'TaxInclusiveAmount');
  const bt115El = firstChild(lmt, 'PayableAmount');

  // Primary BT-110 total VAT in document currency
  const docCurrency = trimmedText(bt5El);
  let bt110El: Element | null = null;
  for (const tt of taxTotals) {
    const amt = firstChild(tt, 'TaxAmount');
    if (amt) {
      const curr = (amt.getAttribute('currencyID') ?? '').trim();
      if (!docCurrency || !curr || curr === docCurrency) {
        bt110El = amt;
        break;
      }
    }
  }
  if (!bt110El && taxTotals.length > 0) {
    bt110El = firstChild(taxTotals[0], 'TaxAmount');
  }

  return {
    syntax: 'UBL_2_1',
    documentKind,
    rootLoc,
    bt1InvoiceId: trimmedText(bt1El),
    bt1Loc: bt1El ? getLoc(bt1El, rootLoc) : undefined,
    bt2IssueDate: trimmedText(bt2El),
    bt2Loc: bt2El ? getLoc(bt2El, rootLoc) : undefined,
    bt3TypeCode: trimmedText(bt3El),
    bt3Loc: bt3El ? getLoc(bt3El, rootLoc) : undefined,
    bt5Currency: docCurrency,
    bt7TaxPointDate: trimmedText(bt7El),
    bt7Loc: bt7El ? getLoc(bt7El, rootLoc) : undefined,
    bt8TaxPointDateCode: trimmedText(bt8El),
    bt8Loc: bt8El ? getLoc(bt8El, rootLoc) : undefined,
    bt10BuyerReference: trimmedText(bt10El),
    bt10Loc: bt10El ? getLoc(bt10El, rootLoc) : undefined,
    profileId: trimmedText(profileEl),
    customizationId: trimmedText(customizationEl),
    sellerName: trimmedText(sellerNameEl),
    sellerCountry: trimmedText(sellerCountryEl).toUpperCase(),
    sellerLoc: sellerParty ? getLoc(sellerParty, rootLoc) : undefined,
    sellerContactLoc: sellerContact ? getLoc(sellerContact, rootLoc) : undefined,
    bt41SellerContactName: trimmedText(firstChild(sellerContact, 'Name')),
    bt42SellerContactPhone: trimmedText(firstChild(sellerContact, 'Telephone')),
    bt43SellerContactEmail: trimmedText(firstChild(sellerContact, 'ElectronicMail')),
    buyerName: trimmedText(buyerNameEl),
    buyerCountry: trimmedText(buyerCountryEl).toUpperCase(),
    bg23VatBreakdowns,
    lines,
    docAllowancesCharges,
    bt106SumLineNet: trimmedText(bt106El),
    bt106Loc: bt106El ? getLoc(bt106El, rootLoc) : undefined,
    bt107SumAllowances: trimmedText(bt107El),
    bt107Loc: bt107El ? getLoc(bt107El, rootLoc) : undefined,
    bt108SumCharges: trimmedText(bt108El),
    bt108Loc: bt108El ? getLoc(bt108El, rootLoc) : undefined,
    bt109TaxExclusiveAmount: trimmedText(bt109El),
    bt109Loc: bt109El ? getLoc(bt109El, rootLoc) : undefined,
    bt110TotalVatAmount: trimmedText(bt110El),
    bt110Loc: bt110El ? getLoc(bt110El, rootLoc) : undefined,
    bt112TaxInclusiveAmount: trimmedText(bt112El),
    bt112Loc: bt112El ? getLoc(bt112El, rootLoc) : undefined,
    bt115DuePayableAmount: trimmedText(bt115El),
    bt115Loc: bt115El ? getLoc(bt115El, rootLoc) : undefined,
    monetaryTotalLoc: lmt ? getLoc(lmt, rootLoc) : undefined,
    settlementChildren: [],
    invoiceReferencedDocs: [],
  };
}

function extractCiiInvoice(
  root: Element,
  rootLoc: ElementSourceLoc,
  getLoc: (el: Element | null | undefined, fallback: ElementSourceLoc) => ElementSourceLoc
): ParsedInvoice {
  const contextEl = firstChild(root, 'ExchangedDocumentContext');
  const guidelineIdEl = firstByPath(contextEl, ['GuidelineSpecifiedDocumentContextParameter', 'ID']);
  const businessProcIdEl = firstByPath(contextEl, ['BusinessProcessSpecifiedDocumentContextParameter', 'ID']);

  const docHeader = firstChild(root, 'ExchangedDocument');
  const bt1El = firstChild(docHeader, 'ID');
  const bt3El = firstChild(docHeader, 'TypeCode');
  const bt2El = firstByPath(docHeader, ['IssueDateTime', 'DateTimeString']);

  const typeCode = trimmedText(bt3El);
  const documentKind: DocumentKind = typeCode === '381' ? 'CreditNote' : 'Invoice';

  const tx = firstChild(root, 'SupplyChainTradeTransaction');
  const agreement = firstChild(tx, 'ApplicableHeaderTradeAgreement');
  const settlement = firstChild(tx, 'ApplicableHeaderTradeSettlement');

  const bt10El = firstChild(agreement, 'BuyerReference');
  const sellerParty = firstChild(agreement, 'SellerTradeParty');
  const sellerNameEl = firstChild(sellerParty, 'Name');
  const sellerCountryEl = firstByPath(sellerParty, ['PostalTradeAddress', 'CountryID']);
  const sellerContact = firstChild(sellerParty, 'DefinedTradeContact');
  const sellerContactNameEl =
    firstChild(sellerContact, 'PersonName') ?? firstChild(sellerContact, 'DepartmentName');
  const sellerContactPhoneEl = firstByPath(sellerContact, ['TelephoneUniversalCommunication', 'CompleteNumber']);
  const sellerContactEmailEl = firstByPath(sellerContact, ['EmailURIUniversalCommunication', 'URIID']);

  const buyerParty = firstChild(agreement, 'BuyerTradeParty');
  const buyerNameEl = firstChild(buyerParty, 'Name');
  const buyerCountryEl = firstByPath(buyerParty, ['PostalTradeAddress', 'CountryID']);

  const bt5El = firstChild(settlement, 'InvoiceCurrencyCode');

  // Direct children of ApplicableHeaderTradeSettlement (for strict D16B XSD order validation)
  const settlementChildren: ParsedSettlementChild[] = directChildren(settlement).map((child, index) => ({
    localName: child.localName,
    tagName: child.tagName,
    index,
    loc: getLoc(child, rootLoc),
  }));

  // BG-23 VAT Breakdowns (ram:ApplicableTradeTax inside ApplicableHeaderTradeSettlement)
  // CII BT-8 maps strictly to ram:DueDateTypeCode inside ram:ApplicableTradeTax
  const bg23VatBreakdowns: ParsedVatBreakdown[] = directChildren(settlement, 'ApplicableTradeTax').map((taxEl) => {
    const catEl = firstChild(taxEl, 'CategoryCode');
    const rateEl = firstChild(taxEl, 'RateApplicablePercent');
    const basisEl = firstChild(taxEl, 'BasisAmount');
    const calcEl = firstChild(taxEl, 'CalculatedAmount');
    const exCodeEl = firstChild(taxEl, 'ExemptionReasonCode');
    const exReasonEl = firstChild(taxEl, 'ExemptionReason');
    const dueDateTypeCodeEl = firstChild(taxEl, 'DueDateTypeCode');

    return {
      categoryCode: trimmedText(catEl),
      rate: trimmedText(rateEl),
      taxableAmount: trimmedText(basisEl),
      taxAmount: trimmedText(calcEl),
      exemptionReasonCode: trimmedText(exCodeEl),
      exemptionReason: trimmedText(exReasonEl),
      dueDateTypeCode: trimmedText(dueDateTypeCodeEl),
      loc: getLoc(taxEl, rootLoc),
      dueDateTypeCodeLoc: dueDateTypeCodeEl ? getLoc(dueDateTypeCodeEl, rootLoc) : undefined,
      categoryLoc: catEl ? getLoc(catEl, rootLoc) : undefined,
      rateLoc: rateEl ? getLoc(rateEl, rootLoc) : undefined,
      exemptionCodeLoc: exCodeEl ? getLoc(exCodeEl, rootLoc) : undefined,
    };
  });

  // Document-level Allowances / Charges
  const docAllowancesCharges: ParsedAllowanceCharge[] = directChildren(
    settlement,
    'SpecifiedTradeAllowanceCharge'
  ).map((ac) => {
    const indText = trimmedText(firstByPath(ac, ['ChargeIndicator', 'Indicator'])).toLowerCase();
    const amtEl = firstChild(ac, 'ActualAmount');
    return {
      isCharge: indText === 'true',
      amount: trimmedText(amtEl),
      loc: getLoc(amtEl ?? ac, rootLoc),
    };
  });

  // Preceding Invoice References (ram:InvoiceReferencedDocument — BT-25 / BT-26)
  const invoiceReferencedDocs = directChildren(settlement, 'InvoiceReferencedDocument').map((refEl) => ({
    bt25Id: trimmedText(firstChild(refEl, 'IssuerAssignedID')),
    bt26IssueDate: trimmedText(firstByPath(refEl, ['FormattedIssueDateTime', 'DateTimeString'])),
    loc: getLoc(refEl, rootLoc),
  }));

  // Lines (ram:IncludedSupplyChainTradeLineItem)
  const lines: ParsedInvoiceLine[] = directChildren(tx, 'IncludedSupplyChainTradeLineItem').map((lineEl) => {
    const lineIdEl = firstByPath(lineEl, ['AssociatedDocumentLineDocument', 'LineID']);
    const lineAgreement = firstChild(lineEl, 'SpecifiedLineTradeAgreement');
    const netPriceNode = firstChild(lineAgreement, 'NetPriceProductTradePrice');
    const unitPriceEl = firstChild(netPriceNode, 'ChargeAmount');
    const baseQtyEl = firstChild(netPriceNode, 'BasisQuantity');

    const qtyEl = firstByPath(lineEl, ['SpecifiedLineTradeDelivery', 'BilledQuantity']);
    const lineSettlement = firstChild(lineEl, 'SpecifiedLineTradeSettlement');
    const lineNetEl = firstByPath(lineSettlement, [
      'SpecifiedTradeSettlementLineMonetarySummation',
      'LineTotalAmount',
    ]);
    const lineTaxEl = firstChild(lineSettlement, 'ApplicableTradeTax');

    const lineAcs: ParsedAllowanceCharge[] = directChildren(
      lineSettlement,
      'SpecifiedTradeAllowanceCharge'
    ).map((ac) => {
      const indText = trimmedText(firstByPath(ac, ['ChargeIndicator', 'Indicator'])).toLowerCase();
      const amtEl = firstChild(ac, 'ActualAmount');
      return {
        isCharge: indText === 'true',
        amount: trimmedText(amtEl),
        loc: getLoc(amtEl ?? ac, rootLoc),
      };
    });

    return {
      lineId: trimmedText(lineIdEl),
      quantity: trimmedText(qtyEl),
      unitPrice: trimmedText(unitPriceEl),
      baseQuantity: trimmedText(baseQtyEl) || '1',
      lineNetAmount: trimmedText(lineNetEl),
      allowancesCharges: lineAcs,
      taxCategoryCode: trimmedText(firstChild(lineTaxEl, 'CategoryCode')),
      taxRate: trimmedText(firstChild(lineTaxEl, 'RateApplicablePercent')),
      taxExemptionReasonCode: trimmedText(firstChild(lineTaxEl, 'ExemptionReasonCode')),
      loc: getLoc(lineEl, rootLoc),
      lineNetLoc: lineNetEl ? getLoc(lineNetEl, rootLoc) : undefined,
      baseQtyLoc: baseQtyEl ? getLoc(baseQtyEl, rootLoc) : undefined,
      taxBlockLoc: lineTaxEl ? getLoc(lineTaxEl, rootLoc) : undefined,
    };
  });

  // Monetary Summation
  const summation = firstChild(settlement, 'SpecifiedTradeSettlementHeaderMonetarySummation');
  const bt106El = firstChild(summation, 'LineTotalAmount');
  const bt107El = firstChild(summation, 'AllowanceTotalAmount');
  const bt108El = firstChild(summation, 'ChargeTotalAmount');
  const bt109El = firstChild(summation, 'TaxBasisTotalAmount');
  const bt112El = firstChild(summation, 'GrandTotalAmount');
  const bt115El = firstChild(summation, 'DuePayableAmount');

  const docCurrency = trimmedText(bt5El);
  const taxTotalNodes = allByPath(summation, ['TaxTotalAmount']);
  let bt110El: Element | null = null;
  for (const node of taxTotalNodes) {
    const curr = (node.getAttribute('currencyID') ?? '').trim();
    if (!docCurrency || !curr || curr === docCurrency) {
      bt110El = node;
      break;
    }
  }
  if (!bt110El && taxTotalNodes.length > 0) {
    bt110El = taxTotalNodes[0];
  }

  // First ApplicableTradeTax BT-8 code for top-level metadata summary
  const firstBt8Block = bg23VatBreakdowns.find((b) => b.dueDateTypeCode);

  return {
    syntax: 'CII_D16B',
    documentKind,
    rootLoc,
    bt1InvoiceId: trimmedText(bt1El),
    bt1Loc: bt1El ? getLoc(bt1El, rootLoc) : undefined,
    bt2IssueDate: trimmedText(bt2El),
    bt2Loc: bt2El ? getLoc(bt2El, rootLoc) : undefined,
    bt3TypeCode: typeCode,
    bt3Loc: bt3El ? getLoc(bt3El, rootLoc) : undefined,
    bt5Currency: docCurrency,
    bt7TaxPointDate: '',
    bt8TaxPointDateCode: firstBt8Block?.dueDateTypeCode ?? '',
    bt8Loc: firstBt8Block?.dueDateTypeCodeLoc,
    bt10BuyerReference: trimmedText(bt10El),
    bt10Loc: bt10El ? getLoc(bt10El, rootLoc) : undefined,
    profileId: trimmedText(businessProcIdEl),
    customizationId: trimmedText(guidelineIdEl),
    sellerName: trimmedText(sellerNameEl),
    sellerCountry: trimmedText(sellerCountryEl).toUpperCase(),
    sellerLoc: sellerParty ? getLoc(sellerParty, rootLoc) : undefined,
    sellerContactLoc: sellerContact ? getLoc(sellerContact, rootLoc) : undefined,
    bt41SellerContactName: trimmedText(sellerContactNameEl),
    bt42SellerContactPhone: trimmedText(sellerContactPhoneEl),
    bt43SellerContactEmail: trimmedText(sellerContactEmailEl),
    buyerName: trimmedText(buyerNameEl),
    buyerCountry: trimmedText(buyerCountryEl).toUpperCase(),
    bg23VatBreakdowns,
    lines,
    docAllowancesCharges,
    bt106SumLineNet: trimmedText(bt106El),
    bt106Loc: bt106El ? getLoc(bt106El, rootLoc) : undefined,
    bt107SumAllowances: trimmedText(bt107El),
    bt107Loc: bt107El ? getLoc(bt107El, rootLoc) : undefined,
    bt108SumCharges: trimmedText(bt108El),
    bt108Loc: bt108El ? getLoc(bt108El, rootLoc) : undefined,
    bt109TaxExclusiveAmount: trimmedText(bt109El),
    bt109Loc: bt109El ? getLoc(bt109El, rootLoc) : undefined,
    bt110TotalVatAmount: trimmedText(bt110El),
    bt110Loc: bt110El ? getLoc(bt110El, rootLoc) : undefined,
    bt112TaxInclusiveAmount: trimmedText(bt112El),
    bt112Loc: bt112El ? getLoc(bt112El, rootLoc) : undefined,
    bt115DuePayableAmount: trimmedText(bt115El),
    bt115Loc: bt115El ? getLoc(bt115El, rootLoc) : undefined,
    monetaryTotalLoc: summation ? getLoc(summation, rootLoc) : undefined,
    settlementLoc: settlement ? getLoc(settlement, rootLoc) : undefined,
    settlementChildren,
    invoiceReferencedDocs,
  };
}
