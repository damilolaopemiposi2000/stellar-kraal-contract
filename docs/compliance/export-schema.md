# Compliance Export Schema

**Endpoint:** `GET /compliance/export?format=<csv|jsonld>`  
**Auth:** Bearer JWT required  
**Response headers:**

| Header | Value |
|---|---|
| `Content-Type` | `text/csv; charset=utf-8` or `application/ld+json; charset=utf-8` |
| `Content-Disposition` | `attachment; filename="compliance-export-<userId>-<ts>.csv|.jsonld"` |
| `X-Export-Hash` | SHA-256 hex digest of the response body |

Every call produces an audit log row in `audit_log` (see [Audit Log](#audit-log)).

---

## 1. CSV Format

The CSV export is divided into three named sections separated by blank lines.  
Each section begins with a `## SECTION_NAME` comment line, followed by a header row and data rows.

### 1.1 `PORTFOLIO_HOLDINGS`

Records the authenticated user's current carbon credit holdings.

| CSV Column | Internal Field | Disclosure Framework Field | Rationale |
|---|---|---|---|
| `holding_id` | `credit_holdings.id` | — | Internal unique identifier for reconciliation |
| `user_id` | `credit_holdings.user_id` | — | Portfolio owner identifier |
| `project_id` | `credit_holdings.project_id` | — | Internal project reference |
| `project_name` | `carbon_projects.name` | TCFD Metrics & Targets – project name | Human-readable project label |
| `registry_id` | `carbon_projects.registry_id` | TCFD: Registry Serial (e.g. VCS, Gold Standard) | Ties the holding to an external registry record |
| `vintage_year` | `carbon_projects.vintage_year` | TCFD: Vintage year of credit | Required for vintage-specific disclosure |
| `methodology` | `carbon_projects.methodology` | TCFD: Verification standard (VM0007, AMS-II.G…) | Documents the emission reduction methodology |
| `country` | `carbon_projects.country` | TCFD: Project host country (ISO 3166-1 alpha-2) | Geography disclosure required by TCFD |
| `quantity_tco2e` | `credit_holdings.amount` | TCFD: Quantity in tonnes CO₂ equivalent | Core unit of measure for TCFD Scope reporting |
| `acquired_at_utc` | `credit_holdings.acquired_at` | TCFD: Acquisition date | Timestamps the holding for period-based disclosure |

### 1.2 `TRADE_HISTORY`

Records all buy and sell transactions executed by the user.

| CSV Column | Internal Field | Disclosure Framework Field | Rationale |
|---|---|---|---|
| `trade_id` | `trades.id` | MiFID II: Transaction Reference Number (TRN) | Unique reference for regulatory reconciliation |
| `user_id` | `trades.user_id` | MiFID II: Client identifier | Identifies the reporting firm's client |
| `instrument_id` | `trades.instrument_id` | MiFID II: Instrument identification code (ISIN/UPI) | Required for instrument identification under RTS 22 Art. 2 |
| `project_id` | `trades.project_id` | — | Internal cross-reference |
| `project_name` | `carbon_projects.name` | — | Human-readable label |
| `registry_id` | `carbon_projects.registry_id` | TCFD: Registry reference | Enables cross-referencing with public registry data |
| `vintage_year` | `carbon_projects.vintage_year` | TCFD: Vintage | Vintage disclosure for traded credit |
| `transaction_type` | `trades.trade_type` | MiFID II: Transaction type (BUYI / SELL) | RTS 22 Art. 2(3) – Buy or Sell indicator |
| `quantity_tco2e` | `trades.quantity` | MiFID II: Quantity | RTS 22 Art. 2(12) – quantity in units |
| `price_usd_cents` | `trades.price_usd_cents` | MiFID II: Price | RTS 22 Art. 2(13) – price expressed as USD cents per tonne |
| `counterparty_id` | `trades.counterparty_id` | MiFID II: Counterparty identification (LEI) | RTS 22 Art. 2(6) – counterparty LEI or internal ID |
| `trade_date_utc` | `trades.traded_at` | MiFID II: Trading date and time (UTC) | RTS 22 Art. 2(9) – ISO 8601 timestamp |
| `settlement_date` | `trades.settlement_date` | MiFID II: Settlement date | RTS 22 Art. 2(29) – YYYY-MM-DD |

### 1.3 `RETIREMENT_RECORDS`

Records all carbon credit retirements (permanent cancellations of credits against a beneficiary entity's emissions).

| CSV Column | Internal Field | Disclosure Framework Field | Rationale |
|---|---|---|---|
| `retirement_id` | `retirements.id` | TCFD: Retirement reference | Internal unique reference |
| `user_id` | `retirements.user_id` | TCFD: Retiring entity identifier | Party claiming the offset |
| `project_id` | `retirements.project_id` | — | Internal cross-reference |
| `project_name` | `carbon_projects.name` | TCFD: Project name | Identifies the underlying project |
| `registry_id` | `carbon_projects.registry_id` | TCFD: Registry serial | Required for public registry verification |
| `vintage_year` | `carbon_projects.vintage_year` | TCFD: Vintage year | Vintage of retired credit |
| `quantity_tco2e` | `retirements.quantity` | TCFD: Retired quantity (tCO₂e) | Net offset volume claimed |
| `beneficiary` | `retirements.beneficiary` | TCFD: Beneficiary entity | Legal name of entity claiming the offset |
| `retirement_reason` | `retirements.retirement_reason` | TCFD: Purpose / GHG scope | e.g. "Scope 1 emissions offset FY2024" |
| `retired_at_utc` | `retirements.retired_at` | TCFD: Retirement date | ISO 8601 timestamp of the retirement event |
| `serial_number` | `retirements.serial_number` | TCFD: Unique serial / issuance block reference | Enables third-party verification against registry records |

---

## 2. JSON-LD Format

The JSON-LD export uses three vocabulary prefixes:

| Prefix | URI | Usage |
|---|---|---|
| `@vocab` | `https://schema.org/` | Standard schema.org terms (name, identifier, dateCreated, addressCountry…) |
| `skraal:` | `https://stellarkraal.example.com/vocab#` | StellarKraal-specific terms with no schema.org equivalent |
| `tcfd:` | `https://www.fsb-tcfd.org/vocab#` | TCFD Recommendations 2021 disclosure fields |
| `mifid:` | `https://www.esma.europa.eu/vocab#` | MiFID II RTS 22 transaction reporting fields |

### 2.1 Top-level Document

```json
{
  "@context": { ... },
  "@type": "Dataset",
  "name": "StellarKraal Compliance Export",
  "description": "...",
  "creator": { "@type": "Person", "identifier": "<userId>" },
  "dateCreated": "<ISO 8601>",
  "skraal:portfolioHoldings": [ ... ],
  "skraal:tradeHistory": [ ... ],
  "skraal:retirementRecords": [ ... ]
}
```

### 2.2 `skraal:portfolioHoldings` items

| JSON-LD Property | Vocabulary | Maps to CSV Column | Notes |
|---|---|---|---|
| `@type` | — | — | `["skraal:CarbonHolding", "tcfd:CarbonAsset"]` |
| `@id` | — | — | `urn:stellarkraal:holding:<id>` |
| `identifier` | schema.org | `holding_id` | |
| `skraal:userId` | skraal | `user_id` | |
| `skraal:projectId` | skraal | `project_id` | |
| `name` | schema.org | `project_name` | |
| `tcfd:registryId` | tcfd | `registry_id` | |
| `tcfd:vintageYear` | tcfd | `vintage_year` | |
| `tcfd:methodology` | tcfd | `methodology` | |
| `addressCountry` | schema.org | `country` | ISO 3166-1 alpha-2 |
| `tcfd:quantityTco2e` | tcfd | `quantity_tco2e` | integer, tonnes CO₂e |
| `dateCreated` | schema.org | `acquired_at_utc` | ISO 8601 |

### 2.3 `skraal:tradeHistory` items

| JSON-LD Property | Vocabulary | Maps to CSV Column | Notes |
|---|---|---|---|
| `@type` | — | — | `["skraal:CarbonTrade", "mifid:TransactionReport"]` |
| `@id` | — | — | `urn:stellarkraal:trade:<id>` |
| `identifier` | schema.org | `trade_id` | |
| `skraal:userId` | skraal | `user_id` | |
| `mifid:instrumentId` | mifid | `instrument_id` | |
| `skraal:projectId` | skraal | `project_id` | |
| `name` | schema.org | `project_name` | |
| `tcfd:registryId` | tcfd | `registry_id` | |
| `tcfd:vintageYear` | tcfd | `vintage_year` | |
| `mifid:transactionType` | mifid | `transaction_type` | `BUY` or `SELL` |
| `mifid:quantity` | mifid | `quantity_tco2e` | |
| `mifid:priceUsdCents` | mifid | `price_usd_cents` | USD cents per tonne |
| `mifid:counterpartyId` | mifid | `counterparty_id` | nullable |
| `mifid:tradingDateTime` | mifid | `trade_date_utc` | ISO 8601 |
| `mifid:settlementDate` | mifid | `settlement_date` | YYYY-MM-DD, nullable |

### 2.4 `skraal:retirementRecords` items

| JSON-LD Property | Vocabulary | Maps to CSV Column | Notes |
|---|---|---|---|
| `@type` | — | — | `["skraal:CarbonRetirement", "tcfd:OffsetClaim"]` |
| `@id` | — | — | `urn:stellarkraal:retirement:<id>` |
| `identifier` | schema.org | `retirement_id` | |
| `skraal:userId` | skraal | `user_id` | |
| `skraal:projectId` | skraal | `project_id` | |
| `name` | schema.org | `project_name` | |
| `tcfd:registryId` | tcfd | `registry_id` | |
| `tcfd:vintageYear` | tcfd | `vintage_year` | |
| `tcfd:quantityTco2e` | tcfd | `quantity_tco2e` | integer, tonnes CO₂e |
| `tcfd:beneficiary` | tcfd | `beneficiary` | |
| `tcfd:retirementReason` | tcfd | `retirement_reason` | |
| `tcfd:retiredAt` | tcfd | `retired_at_utc` | ISO 8601 |
| `tcfd:serialNumber` | tcfd | `serial_number` | Registry-issued serial |

---

## 3. Audit Log

Every call to `GET /compliance/export` inserts a row into the `audit_log` table:

| Column | Value |
|---|---|
| `id` | UUID v4 |
| `user_id` | Authenticated user's ID (`sub` claim from JWT) |
| `action` | `'EXPORT'` |
| `resource` | `'compliance'` |
| `detail` | JSON: `{"format":"csv"}` or `{"format":"jsonld"}` |
| `export_hash` | SHA-256 hex digest of the full response body |
| `created_at` | UTC timestamp at time of export |

The `export_hash` is also returned in the `X-Export-Hash` response header, allowing recipients to verify the integrity of the downloaded file independently.

---

## 4. Design Decisions

**Why SHA-256 of the full body?**  
The hash covers the complete serialised payload (all three sections). This lets an auditor re-run the export later and compare hashes, or verify a downloaded file against the audit log entry without needing to re-execute the export.

**Why multi-section CSV rather than separate files?**  
A single file is simpler to attach to a compliance submission, easier to hash atomically, and self-describing via section headers. Tooling that needs individual sections can split on `## ` markers.

**Why JSON-LD over plain JSON?**  
JSON-LD allows disclosure frameworks to consume the data with machine-readable semantics using existing schema.org parsers. The `tcfd:` and `mifid:` prefixes make field provenance explicit without requiring the consumer to read this documentation.

**Why custom `tcfd:` and `mifid:` prefixes?**  
Neither TCFD nor MiFID II publish a formal JSON-LD vocabulary URI. The prefixes used here are placeholders that document the *intent* of each field. They can be updated to official URIs if/when regulators publish them.
