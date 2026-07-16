/**
 * compliance.router.test.ts
 *
 * Integration tests for GET /compliance/export.
 * Each test spins up the full Express app with an in-memory SQLite DB seeded
 * with the canonical fixture dataset, then fires real HTTP requests via
 * supertest and asserts on response headers, body content, and audit log state.
 */

import request from 'supertest';
import { openDb } from '../../db';
import { createApp } from '../../app';
import { signToken } from '../../middleware/auth';
import { sha256Hex } from '../compliance.service';
import { seedFixtures, FIXTURE } from './fixtures';

// ── Test harness ──────────────────────────────────────────────────────────────

function makeApp() {
  const db = openDb(':memory:');
  seedFixtures(db);
  const app = createApp(db);
  return { app, db };
}

function authHeader(userId: string = FIXTURE.user.id): string {
  return `Bearer ${signToken({ sub: userId, wallet: FIXTURE.user.wallet })}`;
}

// ─── Authentication guard ─────────────────────────────────────────────────────

describe('GET /compliance/export – authentication', () => {
  it('returns 401 with no Authorization header', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/compliance/export?format=csv');
    expect(res.status).toBe(401);
  });

  it('returns 401 with a malformed token', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=csv')
      .set('Authorization', 'Bearer not.a.valid.jwt');
    expect(res.status).toBe(401);
  });
});

// ─── Input validation ─────────────────────────────────────────────────────────

describe('GET /compliance/export – input validation', () => {
  it('returns 400 when format is missing', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export')
      .set('Authorization', authHeader());
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/format/i);
  });

  it('returns 400 when format is unsupported', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=xml')
      .set('Authorization', authHeader());
    expect(res.status).toBe(400);
  });
});

// ─── CSV export ───────────────────────────────────────────────────────────────

describe('GET /compliance/export?format=csv', () => {
  it('returns 200', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=csv')
      .set('Authorization', authHeader());
    expect(res.status).toBe(200);
  });

  it('returns text/csv content type', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=csv')
      .set('Authorization', authHeader());
    expect(res.headers['content-type']).toMatch(/text\/csv/i);
  });

  it('returns Content-Disposition attachment', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=csv')
      .set('Authorization', authHeader());
    expect(res.headers['content-disposition']).toMatch(/attachment/i);
    expect(res.headers['content-disposition']).toMatch(/\.csv/i);
  });

  it('returns X-Export-Hash header that matches body SHA-256', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=csv')
      .set('Authorization', authHeader());
    const hash = res.headers['x-export-hash'] as string;
    expect(hash).toHaveLength(64);
    expect(hash).toBe(sha256Hex(res.text));
  });

  it('body contains all three section headers', () => {
    // This test is a direct body assertion to verify completeness
    const { app } = makeApp();
    return request(app)
      .get('/compliance/export?format=csv')
      .set('Authorization', authHeader())
      .expect(200)
      .then((res) => {
        expect(res.text).toContain('## PORTFOLIO_HOLDINGS');
        expect(res.text).toContain('## TRADE_HISTORY');
        expect(res.text).toContain('## RETIREMENT_RECORDS');
      });
  });

  it('body contains all fixture holding IDs', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=csv')
      .set('Authorization', authHeader());
    expect(res.text).toContain('hold-001');
    expect(res.text).toContain('hold-002');
  });

  it('body contains all fixture trade IDs', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=csv')
      .set('Authorization', authHeader());
    expect(res.text).toContain('trade-001');
    expect(res.text).toContain('trade-002');
    expect(res.text).toContain('trade-003');
  });

  it('body contains all fixture retirement serial numbers', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=csv')
      .set('Authorization', authHeader());
    expect(res.text).toContain('VCS-1234-2022-RET-0001');
    expect(res.text).toContain('GS-5678-2023-RET-0001');
  });

  it('MiFID II headers present in trade section', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=csv')
      .set('Authorization', authHeader());
    expect(res.text).toContain('instrument_id');
    expect(res.text).toContain('transaction_type');
    expect(res.text).toContain('counterparty_id');
    expect(res.text).toContain('settlement_date');
  });

  it('creates an audit log entry with matching hash', async () => {
    const { app, db } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=csv')
      .set('Authorization', authHeader());
    const hash = res.headers['x-export-hash'] as string;
    const row = db
      .prepare('SELECT * FROM audit_log WHERE export_hash = ?')
      .get(hash) as Record<string, unknown> | undefined;
    expect(row).toBeDefined();
    expect(row!['user_id']).toBe(FIXTURE.user.id);
    expect(row!['action']).toBe('EXPORT');
    const detail = JSON.parse(row!['detail'] as string) as { format: string };
    expect(detail.format).toBe('csv');
  });

  it('empty-dataset user receives CSV with headers but no data rows', async () => {
    const { app, db } = makeApp();
    // insert a second user with no data
    db.prepare(`INSERT INTO users (id, wallet) VALUES (?, ?)`).run('user-empty', 'GDUMMYWALLET999');
    const token = `Bearer ${signToken({ sub: 'user-empty', wallet: 'GDUMMYWALLET999' })}`;
    const res = await request(app)
      .get('/compliance/export?format=csv')
      .set('Authorization', token);
    expect(res.status).toBe(200);
    expect(res.text).toContain('## PORTFOLIO_HOLDINGS');
    expect(res.text).not.toContain('hold-');
  });
});

// ─── JSON-LD export ───────────────────────────────────────────────────────────

describe('GET /compliance/export?format=jsonld', () => {
  it('returns 200', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=jsonld')
      .set('Authorization', authHeader());
    expect(res.status).toBe(200);
  });

  it('returns application/ld+json content type', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=jsonld')
      .set('Authorization', authHeader());
    expect(res.headers['content-type']).toMatch(/application\/ld\+json/i);
  });

  it('returns X-Export-Hash header that matches body SHA-256', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=jsonld')
      .set('Authorization', authHeader());
    const hash = res.headers['x-export-hash'] as string;
    expect(hash).toHaveLength(64);
    expect(hash).toBe(sha256Hex(res.text));
  });

  it('body is valid JSON', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=jsonld')
      .set('Authorization', authHeader());
    expect(() => JSON.parse(res.text)).not.toThrow();
  });

  it('body has @context with schema.org @vocab', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=jsonld')
      .set('Authorization', authHeader());
    const doc = JSON.parse(res.text) as Record<string, unknown>;
    const ctx = doc['@context'] as Record<string, string>;
    expect(ctx['@vocab']).toBe('https://schema.org/');
  });

  it('body @type is Dataset', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=jsonld')
      .set('Authorization', authHeader());
    const doc = JSON.parse(res.text) as Record<string, unknown>;
    expect(doc['@type']).toBe('Dataset');
  });

  it('portfolioHoldings length matches fixture', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=jsonld')
      .set('Authorization', authHeader());
    const doc = JSON.parse(res.text) as Record<string, unknown>;
    const holdings = doc['skraal:portfolioHoldings'] as unknown[];
    expect(holdings).toHaveLength(FIXTURE.holdings.length);
  });

  it('tradeHistory length matches fixture', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=jsonld')
      .set('Authorization', authHeader());
    const doc = JSON.parse(res.text) as Record<string, unknown>;
    const trades = doc['skraal:tradeHistory'] as unknown[];
    expect(trades).toHaveLength(FIXTURE.trades.length);
  });

  it('retirementRecords length matches fixture', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=jsonld')
      .set('Authorization', authHeader());
    const doc = JSON.parse(res.text) as Record<string, unknown>;
    const rets = doc['skraal:retirementRecords'] as unknown[];
    expect(rets).toHaveLength(FIXTURE.retirements.length);
  });

  it('creates an audit log entry for jsonld format', async () => {
    const { app, db } = makeApp();
    const res = await request(app)
      .get('/compliance/export?format=jsonld')
      .set('Authorization', authHeader());
    const hash = res.headers['x-export-hash'] as string;
    const row = db
      .prepare('SELECT * FROM audit_log WHERE export_hash = ?')
      .get(hash) as Record<string, unknown> | undefined;
    expect(row).toBeDefined();
    const detail = JSON.parse(row!['detail'] as string) as { format: string };
    expect(detail.format).toBe('jsonld');
  });

  it('two successive exports produce two audit log entries', async () => {
    const { app, db } = makeApp();
    await request(app)
      .get('/compliance/export?format=jsonld')
      .set('Authorization', authHeader());
    await request(app)
      .get('/compliance/export?format=jsonld')
      .set('Authorization', authHeader());
    const count = db
      .prepare("SELECT COUNT(*) as n FROM audit_log WHERE action = 'EXPORT'")
      .get() as { n: number };
    expect(count.n).toBe(2);
  });
});

// ─── Health check ─────────────────────────────────────────────────────────────

describe('GET /health', () => {
  it('returns 200 ok', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});
