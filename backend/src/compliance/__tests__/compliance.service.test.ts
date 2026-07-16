/**
 * compliance.service.test.ts
 *
 * Unit tests for the compliance service serialisers and audit log logic.
 * Uses an in-memory SQLite database seeded with the canonical fixture dataset.
 */

import { openDb } from '../../db';
import {
  fetchExportData,
  serializeToCsv,
  serializeToJsonLd,
  sha256Hex,
  writeAuditLog,
  buildExport,
} from '../compliance.service';
import { seedFixtures, FIXTURE } from './fixtures';

// ── Test setup ────────────────────────────────────────────────────────────────

function makeDb() {
  const db = openDb(':memory:');
  seedFixtures(db);
  return db;
}

// ─── fetchExportData ──────────────────────────────────────────────────────────

describe('fetchExportData', () => {
  it('returns all holdings for the seeded user', () => {
    const db = makeDb();
    const data = fetchExportData(db, FIXTURE.user.id);
    expect(data.holdings).toHaveLength(FIXTURE.holdings.length);
  });

  it('returns all trades ordered by traded_at', () => {
    const db = makeDb();
    const data = fetchExportData(db, FIXTURE.user.id);
    expect(data.trades).toHaveLength(FIXTURE.trades.length);
    // verify ascending order
    for (let i = 1; i < data.trades.length; i++) {
      expect(data.trades[i]!.traded_at >= data.trades[i - 1]!.traded_at).toBe(true);
    }
  });

  it('returns all retirements', () => {
    const db = makeDb();
    const data = fetchExportData(db, FIXTURE.user.id);
    expect(data.retirements).toHaveLength(FIXTURE.retirements.length);
  });

  it('returns empty arrays for an unknown user', () => {
    const db = makeDb();
    const data = fetchExportData(db, 'no-such-user');
    expect(data.holdings).toHaveLength(0);
    expect(data.trades).toHaveLength(0);
    expect(data.retirements).toHaveLength(0);
  });

  it('joins project name and metadata onto each holding', () => {
    const db = makeDb();
    const data = fetchExportData(db, FIXTURE.user.id);
    const h = data.holdings.find((x) => x.holding_id === 'hold-001')!;
    expect(h.project_name).toBe('Amazon Reforestation Alpha');
    expect(h.registry_id).toBe('VCS-1234');
    expect(h.vintage_year).toBe(2022);
    expect(h.country).toBe('BR');
  });

  it('joins project metadata onto each trade', () => {
    const db = makeDb();
    const data = fetchExportData(db, FIXTURE.user.id);
    const t = data.trades.find((x) => x.trade_id === 'trade-001')!;
    expect(t.instrument_id).toBe('VCU-VCS-1234-2022');
    expect(t.trade_type).toBe('BUY');
    expect(t.quantity).toBe(500);
    expect(t.price_usd_cents).toBe(1500);
  });

  it('joins project metadata onto each retirement', () => {
    const db = makeDb();
    const data = fetchExportData(db, FIXTURE.user.id);
    const r = data.retirements.find((x) => x.retirement_id === 'ret-001')!;
    expect(r.serial_number).toBe('VCS-1234-2022-RET-0001');
    expect(r.beneficiary).toBe('Acme Corp');
  });
});

// ─── serializeToCsv ───────────────────────────────────────────────────────────

describe('serializeToCsv', () => {
  let csv: string;

  beforeAll(() => {
    const db = makeDb();
    const data = fetchExportData(db, FIXTURE.user.id);
    csv = serializeToCsv(data, FIXTURE.user.id);
  });

  it('contains the PORTFOLIO_HOLDINGS section header', () => {
    expect(csv).toContain('## PORTFOLIO_HOLDINGS');
  });

  it('contains the TRADE_HISTORY section header', () => {
    expect(csv).toContain('## TRADE_HISTORY');
  });

  it('contains the RETIREMENT_RECORDS section header', () => {
    expect(csv).toContain('## RETIREMENT_RECORDS');
  });

  it('includes MiFID II column headers in trade section', () => {
    expect(csv).toContain('instrument_id');
    expect(csv).toContain('transaction_type');
    expect(csv).toContain('quantity_tco2e');
    expect(csv).toContain('price_usd_cents');
    expect(csv).toContain('counterparty_id');
    expect(csv).toContain('trade_date_utc');
    expect(csv).toContain('settlement_date');
  });

  it('includes TCFD column headers in holdings section', () => {
    expect(csv).toContain('registry_id');
    expect(csv).toContain('vintage_year');
    expect(csv).toContain('methodology');
    expect(csv).toContain('country');
    expect(csv).toContain('quantity_tco2e');
  });

  it('includes all fixture holdings', () => {
    expect(csv).toContain('hold-001');
    expect(csv).toContain('hold-002');
    expect(csv).toContain('Amazon Reforestation Alpha');
    expect(csv).toContain('Kenyan Cookstoves Initiative');
  });

  it('includes all fixture trades', () => {
    expect(csv).toContain('trade-001');
    expect(csv).toContain('trade-002');
    expect(csv).toContain('trade-003');
    expect(csv).toContain('VCU-VCS-1234-2022');
    expect(csv).toContain('BUY');
    expect(csv).toContain('SELL');
  });

  it('includes all fixture retirements with serial numbers', () => {
    expect(csv).toContain('ret-001');
    expect(csv).toContain('ret-002');
    expect(csv).toContain('VCS-1234-2022-RET-0001');
    expect(csv).toContain('GS-5678-2023-RET-0001');
    expect(csv).toContain('Acme Corp');
  });

  it('does not double-quote simple values', () => {
    // user_id appears surrounded by commas in every data row — should be unquoted
    expect(csv).toContain(',user-001,');
  });

  it('CSV rows for holdings match fixture count (header + data rows)', () => {
    const holdingsSection = csv.split('## TRADE_HISTORY')[0]!.split('## PORTFOLIO_HOLDINGS')[1]!;
    const dataRows = holdingsSection
      .split('\n')
      .filter((l) => l.trim() && !l.startsWith('#') && !l.startsWith('holding_id'));
    expect(dataRows).toHaveLength(FIXTURE.holdings.length);
  });

  it('CSV rows for trades match fixture count', () => {
    const tradeSection = csv.split('## RETIREMENT_RECORDS')[0]!.split('## TRADE_HISTORY')[1]!;
    const dataRows = tradeSection
      .split('\n')
      .filter((l) => l.trim() && !l.startsWith('#') && !l.startsWith('trade_id'));
    expect(dataRows).toHaveLength(FIXTURE.trades.length);
  });

  it('CSV rows for retirements match fixture count', () => {
    const retSection = csv.split('## RETIREMENT_RECORDS')[1]!;
    const dataRows = retSection
      .split('\n')
      .filter((l) => l.trim() && !l.startsWith('#') && !l.startsWith('retirement_id'));
    expect(dataRows).toHaveLength(FIXTURE.retirements.length);
  });
});

// ─── serializeToJsonLd ────────────────────────────────────────────────────────

describe('serializeToJsonLd', () => {
  let doc: Record<string, unknown>;

  beforeAll(() => {
    const db = makeDb();
    const data = fetchExportData(db, FIXTURE.user.id);
    const raw = serializeToJsonLd(data, FIXTURE.user.id);
    doc = JSON.parse(raw) as Record<string, unknown>;
  });

  it('is valid JSON', () => {
    expect(doc).toBeDefined();
  });

  it('has @context with schema.org vocab', () => {
    const ctx = doc['@context'] as Record<string, string>;
    expect(ctx['@vocab']).toBe('https://schema.org/');
  });

  it('has @type Dataset', () => {
    expect(doc['@type']).toBe('Dataset');
  });

  it('includes creator with user identifier', () => {
    const creator = doc['creator'] as Record<string, unknown>;
    expect(creator['identifier']).toBe(FIXTURE.user.id);
  });

  it('has portfolioHoldings array with correct length', () => {
    const holdings = doc['skraal:portfolioHoldings'] as unknown[];
    expect(holdings).toHaveLength(FIXTURE.holdings.length);
  });

  it('has tradeHistory array with correct length', () => {
    const trades = doc['skraal:tradeHistory'] as unknown[];
    expect(trades).toHaveLength(FIXTURE.trades.length);
  });

  it('has retirementRecords array with correct length', () => {
    const retirements = doc['skraal:retirementRecords'] as unknown[];
    expect(retirements).toHaveLength(FIXTURE.retirements.length);
  });

  it('each holding has required TCFD fields', () => {
    const holdings = doc['skraal:portfolioHoldings'] as Record<string, unknown>[];
    for (const h of holdings) {
      expect(h['tcfd:registryId']).toBeDefined();
      expect(h['tcfd:vintageYear']).toBeDefined();
      expect(h['tcfd:methodology']).toBeDefined();
      expect(h['tcfd:quantityTco2e']).toBeDefined();
      expect(h['addressCountry']).toBeDefined();
    }
  });

  it('each trade has required MiFID II fields', () => {
    const trades = doc['skraal:tradeHistory'] as Record<string, unknown>[];
    for (const t of trades) {
      expect(t['mifid:instrumentId']).toBeDefined();
      expect(t['mifid:transactionType']).toBeDefined();
      expect(t['mifid:quantity']).toBeDefined();
      expect(t['mifid:priceUsdCents']).toBeDefined();
      expect(t['mifid:tradingDateTime']).toBeDefined();
    }
  });

  it('each retirement has required TCFD fields', () => {
    const retirements = doc['skraal:retirementRecords'] as Record<string, unknown>[];
    for (const r of retirements) {
      expect(r['tcfd:quantityTco2e']).toBeDefined();
      expect(r['tcfd:beneficiary']).toBeDefined();
      expect(r['tcfd:retirementReason']).toBeDefined();
      expect(r['tcfd:serialNumber']).toBeDefined();
      expect(r['tcfd:retiredAt']).toBeDefined();
    }
  });

  it('each holding has a JSON-LD @id URI', () => {
    const holdings = doc['skraal:portfolioHoldings'] as Record<string, unknown>[];
    for (const h of holdings) {
      expect(String(h['@id'])).toMatch(/^urn:stellarkraal:holding:/);
    }
  });

  it('first holding matches fixture hold-001', () => {
    const holdings = doc['skraal:portfolioHoldings'] as Record<string, unknown>[];
    const h = holdings.find((x) => x['identifier'] === 'hold-001')!;
    expect(h['tcfd:quantityTco2e']).toBe(500);
    expect(h['tcfd:registryId']).toBe('VCS-1234');
    expect(h['name']).toBe('Amazon Reforestation Alpha');
  });

  it('trade-003 is a SELL with correct price', () => {
    const trades = doc['skraal:tradeHistory'] as Record<string, unknown>[];
    const t = trades.find((x) => x['identifier'] === 'trade-003')!;
    expect(t['mifid:transactionType']).toBe('SELL');
    expect(t['mifid:priceUsdCents']).toBe(2100);
  });

  it('retirement ret-001 has correct serial number', () => {
    const rets = doc['skraal:retirementRecords'] as Record<string, unknown>[];
    const r = rets.find((x) => x['identifier'] === 'ret-001')!;
    expect(r['tcfd:serialNumber']).toBe('VCS-1234-2022-RET-0001');
  });
});

// ─── sha256Hex ────────────────────────────────────────────────────────────────

describe('sha256Hex', () => {
  it('produces a 64-char hex string', () => {
    expect(sha256Hex('hello')).toHaveLength(64);
  });

  it('is deterministic', () => {
    expect(sha256Hex('test')).toBe(sha256Hex('test'));
  });

  it('different input produces different hash', () => {
    expect(sha256Hex('a')).not.toBe(sha256Hex('b'));
  });
});

// ─── writeAuditLog ────────────────────────────────────────────────────────────

describe('writeAuditLog', () => {
  it('inserts a row into audit_log and returns an id', () => {
    const db = makeDb();
    const id = writeAuditLog(db, FIXTURE.user.id, 'csv', 'deadbeef');
    const row = db.prepare('SELECT * FROM audit_log WHERE id = ?').get(id) as Record<string, unknown>;
    expect(row).toBeDefined();
    expect(row['user_id']).toBe(FIXTURE.user.id);
    expect(row['action']).toBe('EXPORT');
    expect(row['resource']).toBe('compliance');
    expect(row['export_hash']).toBe('deadbeef');
    const detail = JSON.parse(row['detail'] as string) as { format: string };
    expect(detail.format).toBe('csv');
  });
});

// ─── buildExport ─────────────────────────────────────────────────────────────

describe('buildExport', () => {
  it('CSV export sets correct contentType', () => {
    const db = makeDb();
    const result = buildExport(db, FIXTURE.user.id, 'csv');
    expect(result.contentType).toContain('text/csv');
  });

  it('JSON-LD export sets correct contentType', () => {
    const db = makeDb();
    const result = buildExport(db, FIXTURE.user.id, 'jsonld');
    expect(result.contentType).toContain('application/ld+json');
  });

  it('hash in result matches sha256 of body', () => {
    const db = makeDb();
    const result = buildExport(db, FIXTURE.user.id, 'csv');
    expect(result.hash).toBe(sha256Hex(result.body));
  });

  it('creates audit log entry with matching hash', () => {
    const db = makeDb();
    const result = buildExport(db, FIXTURE.user.id, 'jsonld');
    const row = db
      .prepare('SELECT * FROM audit_log WHERE export_hash = ?')
      .get(result.hash) as Record<string, unknown>;
    expect(row).toBeDefined();
    expect(row['user_id']).toBe(FIXTURE.user.id);
  });

  it('each call creates a distinct audit log entry', () => {
    const db = makeDb();
    buildExport(db, FIXTURE.user.id, 'csv');
    buildExport(db, FIXTURE.user.id, 'csv');
    const count = db
      .prepare("SELECT COUNT(*) as n FROM audit_log WHERE action = 'EXPORT'")
      .get() as { n: number };
    expect(count.n).toBe(2);
  });
});
