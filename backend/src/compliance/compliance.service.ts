/**
 * compliance.service.ts
 *
 * Fetches a user's portfolio, trade history, and retirement records from the
 * database, serialises them to CSV or JSON-LD, and records an audit log entry
 * containing the SHA-256 hash of the exported payload.
 *
 * Column mappings to MiFID II / TCFD fields are documented in
 * docs/compliance/export-schema.md.
 */

import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import type { DbInstance } from '../db';

// ─── Raw DB row types ────────────────────────────────────────────────────────

export interface HoldingRow {
  holding_id: string;
  user_id: string;
  project_id: string;
  project_name: string;
  registry_id: string;
  vintage_year: number;
  methodology: string;
  country: string;
  amount: number;
  acquired_at: string;
}

export interface TradeRow {
  trade_id: string;
  user_id: string;
  project_id: string;
  project_name: string;
  registry_id: string;
  vintage_year: number;
  trade_type: 'BUY' | 'SELL';
  quantity: number;
  price_usd_cents: number;
  counterparty_id: string | null;
  traded_at: string;
  settlement_date: string | null;
  instrument_id: string;
}

export interface RetirementRow {
  retirement_id: string;
  user_id: string;
  project_id: string;
  project_name: string;
  registry_id: string;
  vintage_year: number;
  quantity: number;
  beneficiary: string;
  retirement_reason: string;
  retired_at: string;
  serial_number: string;
}

export interface ExportData {
  holdings: HoldingRow[];
  trades: TradeRow[];
  retirements: RetirementRow[];
}

export type ExportFormat = 'csv' | 'jsonld';

export interface ExportResult {
  contentType: string;
  filename: string;
  body: string;
  hash: string;
}

// ─── Data access ─────────────────────────────────────────────────────────────

export function fetchExportData(db: DbInstance, userId: string): ExportData {
  const holdings = db.prepare<string, HoldingRow>(`
    SELECT
      h.id          AS holding_id,
      h.user_id,
      h.project_id,
      p.name        AS project_name,
      p.registry_id,
      p.vintage_year,
      p.methodology,
      p.country,
      h.amount,
      h.acquired_at
    FROM credit_holdings h
    JOIN carbon_projects p ON p.id = h.project_id
    WHERE h.user_id = ?
    ORDER BY h.acquired_at
  `).all(userId);

  const trades = db.prepare<string, TradeRow>(`
    SELECT
      t.id              AS trade_id,
      t.user_id,
      t.project_id,
      p.name            AS project_name,
      p.registry_id,
      p.vintage_year,
      t.trade_type,
      t.quantity,
      t.price_usd_cents,
      t.counterparty_id,
      t.traded_at,
      t.settlement_date,
      t.instrument_id
    FROM trades t
    JOIN carbon_projects p ON p.id = t.project_id
    WHERE t.user_id = ?
    ORDER BY t.traded_at
  `).all(userId);

  const retirements = db.prepare<string, RetirementRow>(`
    SELECT
      r.id                AS retirement_id,
      r.user_id,
      r.project_id,
      p.name              AS project_name,
      p.registry_id,
      p.vintage_year,
      r.quantity,
      r.beneficiary,
      r.retirement_reason,
      r.retired_at,
      r.serial_number
    FROM retirements r
    JOIN carbon_projects p ON p.id = r.project_id
    WHERE r.user_id = ?
    ORDER BY r.retired_at
  `).all(userId);

  return { holdings, trades, retirements };
}

// ─── CSV serialiser ───────────────────────────────────────────────────────────

/** Escape a single CSV cell value per RFC 4180. */
function csvCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  // Escape fields that contain comma, double-quote, or newline
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function csvRow(cells: (string | number | null | undefined)[]): string {
  return cells.map(csvCell).join(',');
}

/**
 * Produce a multi-section CSV with three named sections:
 *   ## PORTFOLIO_HOLDINGS
 *   ## TRADE_HISTORY
 *   ## RETIREMENT_RECORDS
 *
 * Column headers map to MiFID II / TCFD disclosure fields — see
 * docs/compliance/export-schema.md for the full rationale.
 */
export function serializeToCsv(data: ExportData, userId: string): string {
  const lines: string[] = [];
  const now = new Date().toISOString();

  lines.push(`# StellarKraal Compliance Export`);
  lines.push(`# User: ${userId}`);
  lines.push(`# Generated: ${now}`);
  lines.push(`# Framework: MiFID II transaction reporting / TCFD climate disclosure`);
  lines.push('');

  // ── Portfolio Holdings ────────────────────────────────────────────────────
  lines.push('## PORTFOLIO_HOLDINGS');
  lines.push(csvRow([
    'holding_id',
    'user_id',
    'project_id',          // internal reference
    'project_name',
    'registry_id',         // TCFD: registry identifier
    'vintage_year',        // TCFD: vintage
    'methodology',         // TCFD: verification standard
    'country',             // TCFD: project country
    'quantity_tco2e',      // TCFD: tonnes CO2e held
    'acquired_at_utc',     // acquisition timestamp
  ]));
  for (const h of data.holdings) {
    lines.push(csvRow([
      h.holding_id, h.user_id, h.project_id, h.project_name,
      h.registry_id, h.vintage_year, h.methodology, h.country,
      h.amount, h.acquired_at,
    ]));
  }
  lines.push('');

  // ── Trade History ─────────────────────────────────────────────────────────
  lines.push('## TRADE_HISTORY');
  lines.push(csvRow([
    'trade_id',
    'user_id',
    'instrument_id',        // MiFID II: ISIN / instrument identifier
    'project_id',
    'project_name',
    'registry_id',
    'vintage_year',
    'transaction_type',     // MiFID II: BUYI / SELL
    'quantity_tco2e',       // MiFID II: quantity
    'price_usd_cents',      // MiFID II: price (cents per tonne)
    'counterparty_id',      // MiFID II: counterparty LEI / identifier
    'trade_date_utc',       // MiFID II: trading date-time
    'settlement_date',      // MiFID II: settlement date
  ]));
  for (const t of data.trades) {
    lines.push(csvRow([
      t.trade_id, t.user_id, t.instrument_id, t.project_id,
      t.project_name, t.registry_id, t.vintage_year,
      t.trade_type, t.quantity, t.price_usd_cents,
      t.counterparty_id ?? '', t.traded_at, t.settlement_date ?? '',
    ]));
  }
  lines.push('');

  // ── Retirement Records ────────────────────────────────────────────────────
  lines.push('## RETIREMENT_RECORDS');
  lines.push(csvRow([
    'retirement_id',
    'user_id',
    'project_id',
    'project_name',
    'registry_id',
    'vintage_year',
    'quantity_tco2e',       // TCFD: tonnes retired
    'beneficiary',          // TCFD: entity claiming offset
    'retirement_reason',    // TCFD: purpose / scope
    'retired_at_utc',       // TCFD: retirement date
    'serial_number',        // TCFD: unique serial / issuance reference
  ]));
  for (const r of data.retirements) {
    lines.push(csvRow([
      r.retirement_id, r.user_id, r.project_id, r.project_name,
      r.registry_id, r.vintage_year, r.quantity, r.beneficiary,
      r.retirement_reason, r.retired_at, r.serial_number,
    ]));
  }

  return lines.join('\n');
}

// ─── JSON-LD serialiser ───────────────────────────────────────────────────────

/**
 * Produce a JSON-LD document using schema.org vocabulary, supplemented with
 * custom terms under the `skraal:` prefix for fields without a schema.org
 * equivalent (vintage year, serial numbers, etc.).
 *
 * Reference: https://schema.org/  |  TCFD recommendations 2021
 */
export function serializeToJsonLd(data: ExportData, userId: string): string {
  const doc = {
    '@context': {
      '@vocab': 'https://schema.org/',
      'skraal': 'https://stellarkraal.example.com/vocab#',
      'tcfd': 'https://www.fsb-tcfd.org/vocab#',
      'mifid': 'https://www.esma.europa.eu/vocab#',
    },
    '@type': 'Dataset',
    'name': 'StellarKraal Compliance Export',
    'description': 'Carbon credit portfolio, trade history, and retirement records for regulatory disclosure',
    'creator': {
      '@type': 'Person',
      'identifier': userId,
    },
    'dateCreated': new Date().toISOString(),
    'license': 'https://creativecommons.org/licenses/by/4.0/',
    'distribution': [
      {
        '@type': 'DataDownload',
        'encodingFormat': 'application/ld+json',
      },
    ],

    // ── Portfolio Holdings ──────────────────────────────────────────────────
    'skraal:portfolioHoldings': data.holdings.map((h) => ({
      '@type': ['skraal:CarbonHolding', 'tcfd:CarbonAsset'],
      '@id': `urn:stellarkraal:holding:${h.holding_id}`,
      'identifier': h.holding_id,
      'skraal:userId': h.user_id,
      'skraal:projectId': h.project_id,
      'name': h.project_name,
      'tcfd:registryId': h.registry_id,
      'tcfd:vintageYear': h.vintage_year,
      'tcfd:methodology': h.methodology,
      'addressCountry': h.country,
      'tcfd:quantityTco2e': h.amount,
      'dateCreated': h.acquired_at,
    })),

    // ── Trade History ───────────────────────────────────────────────────────
    'skraal:tradeHistory': data.trades.map((t) => ({
      '@type': ['skraal:CarbonTrade', 'mifid:TransactionReport'],
      '@id': `urn:stellarkraal:trade:${t.trade_id}`,
      'identifier': t.trade_id,
      'skraal:userId': t.user_id,
      'mifid:instrumentId': t.instrument_id,
      'skraal:projectId': t.project_id,
      'name': t.project_name,
      'tcfd:registryId': t.registry_id,
      'tcfd:vintageYear': t.vintage_year,
      'mifid:transactionType': t.trade_type,
      'mifid:quantity': t.quantity,
      'mifid:priceUsdCents': t.price_usd_cents,
      'mifid:counterpartyId': t.counterparty_id ?? null,
      'mifid:tradingDateTime': t.traded_at,
      'mifid:settlementDate': t.settlement_date ?? null,
    })),

    // ── Retirement Records ──────────────────────────────────────────────────
    'skraal:retirementRecords': data.retirements.map((r) => ({
      '@type': ['skraal:CarbonRetirement', 'tcfd:OffsetClaim'],
      '@id': `urn:stellarkraal:retirement:${r.retirement_id}`,
      'identifier': r.retirement_id,
      'skraal:userId': r.user_id,
      'skraal:projectId': r.project_id,
      'name': r.project_name,
      'tcfd:registryId': r.registry_id,
      'tcfd:vintageYear': r.vintage_year,
      'tcfd:quantityTco2e': r.quantity,
      'tcfd:beneficiary': r.beneficiary,
      'tcfd:retirementReason': r.retirement_reason,
      'tcfd:retiredAt': r.retired_at,
      'tcfd:serialNumber': r.serial_number,
    })),
  };

  return JSON.stringify(doc, null, 2);
}

// ─── Hash helper ──────────────────────────────────────────────────────────────

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

// ─── Audit log ────────────────────────────────────────────────────────────────

export function writeAuditLog(
  db: DbInstance,
  userId: string,
  format: ExportFormat,
  exportHash: string,
): string {
  const id = uuidv4();
  db.prepare(`
    INSERT INTO audit_log (id, user_id, action, resource, detail, export_hash, created_at)
    VALUES (?, ?, 'EXPORT', 'compliance', ?, ?, datetime('now'))
  `).run(
    id,
    userId,
    JSON.stringify({ format }),
    exportHash,
  );
  return id;
}

// ─── Orchestrator ─────────────────────────────────────────────────────────────

export function buildExport(
  db: DbInstance,
  userId: string,
  format: ExportFormat,
): ExportResult {
  const data = fetchExportData(db, userId);

  let body: string;
  let contentType: string;
  let filename: string;

  if (format === 'csv') {
    body = serializeToCsv(data, userId);
    contentType = 'text/csv; charset=utf-8';
    filename = `compliance-export-${userId}-${Date.now()}.csv`;
  } else {
    body = serializeToJsonLd(data, userId);
    contentType = 'application/ld+json; charset=utf-8';
    filename = `compliance-export-${userId}-${Date.now()}.jsonld`;
  }

  const hash = sha256Hex(body);
  writeAuditLog(db, userId, format, hash);

  return { contentType, filename, body, hash };
}
