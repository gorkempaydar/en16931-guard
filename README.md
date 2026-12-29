# en16931-guard
**Live browser tool (0B egress):** https://gorkempaydar.github.io/en16931-guard/

Deterministic, zero-egress pre-flight diagnostic utility for European electronic invoices (**UBL 2.1** and **UN/CEFACT CII D16B**).

Runs 100% locally in browser RAM using native `BigInt` exact rational arithmetic (zero floating-point math, zero external network requests, zero server uploads).

## What It Checks

| Rule ID | Severity | Scope & Standard Reference |
|---|---|---|
| `DE-INBOUND-CORE` | `FATAL` | § 14 UStG mandatory inbound fields (`BT-1`, `BT-2`, `BT-3`, `BG-23`, `BT-112`) |
| `DE-CIUS-MASTERDATA` | `FATAL` | German XRechnung CIUS master data (`BR-DE-15` Leitweg-ID `BT-10`, `BR-DE-2/5/6/7` seller contact `BG-6`) |
| `FR-CN-BT25-ORDER` | `FATAL` | Strict UN/CEFACT CII D16B `HeaderTradeSettlementType` XSD child sequence & French Credit Note `BR-FR-CO-05` (`BT-25`/`BT-26`) |
| `BE-PEPPOL-P0107` | `FATAL` | Document-level `BG-23` reverse-charge consistency (`VATEX-EU-AE` requires category `AE` and `0%` VAT) |
| `UBL-CR-600` | `SILENT_SEMANTIC` | Flags disallowed `cbc:TaxExemptionReasonCode` inside UBL line-level `cac:ClassifiedTaxCategory` |
| `PEPPOL-R120-ARITHMETIC` | `FATAL` / `SILENT_SEMANTIC` | Exact `BigInt` rational `(BT-129 * BT-146) / BT-149 + Charges - Allowances` against official `±0.02` Peppol R120 slack, plus `BR-CO-10` (`BT-106`), `BR-CO-13` (`BT-109`), `BR-CO-15` (`BT-112`) tie-outs |
| `FR-SILENT-BT8-VAT` | `SILENT_SEMANTIC` | Cash-basis VAT exigibility (`EN 16931 BR-CL-06`): requires UNTDID 2475 `72` (CII) or UNTDID 2005 `432` (UBL) |

## Exit Code Contract

- `0` (`PASS`) — Zero fatal or silent semantic findings
- `1` (`FAIL`) — One or more `FATAL` or `SILENT_SEMANTIC` findings
- `2` (`MALFORMED XML`) — W3C XML 1.0 well-formedness error

## Privacy & Zero-Egress Verification

No invoice bytes leave the browser. There is no backend, no analytics, no external font CDN, and no telemetry. Open DevTools (`F12` → Network → Clear) before dropping an `.xml` file to verify `0` outbound requests.

## Run Locally

Requires Node.js 20+:

```bash
npm install
npm run dev
```

Build static production bundle (`dist/`):

```bash
npm run build
```
