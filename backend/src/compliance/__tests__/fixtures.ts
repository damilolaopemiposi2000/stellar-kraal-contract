/**
 * fixtures.ts
 *
 * Canonical fixture dataset used by integration tests.
 * Seeding this dataset into a fresh in-memory DB produces a deterministic
 * export against which output correctness and completeness are verified.
 */

import type { DbInstance } from '../../db';

export const FIXTURE = {
  user: {
    id: 'user-001',
    wallet: 'GDUMMYWALLET001',
  },

  projects: [
    {
      id: 'proj-001',
      name: 'Amazon Reforestation Alpha',
      registry_id: 'VCS-1234',
      vintage_year: 2022,
      methodology: 'VM0007',
      country: 'BR',
    },
    {
      id: 'proj-002',
      name: 'Kenyan Cookstoves Initiative',
      registry_id: 'GS-5678',
      vintage_year: 2023,
      methodology: 'AMS-II.G',
      country: 'KE',
    },
  ],

  holdings: [
    {
      id: 'hold-001',
      user_id: 'user-001',
      project_id: 'proj-001',
      amount: 500,
      acquired_at: '2024-01-15T10:00:00Z',
    },
    {
      id: 'hold-002',
      user_id: 'user-001',
      project_id: 'proj-002',
      amount: 250,
      acquired_at: '2024-03-20T14:30:00Z',
    },
  ],

  trades: [
    {
      id: 'trade-001',
      user_id: 'user-001',
      project_id: 'proj-001',
      trade_type: 'BUY' as const,
      quantity: 500,
      price_usd_cents: 1500,   // $15.00 per tonne
      counterparty_id: 'broker-xtz',
      traded_at: '2024-01-15T10:00:00Z',
      settlement_date: '2024-01-17',
      instrument_id: 'VCU-VCS-1234-2022',
    },
    {
      id: 'trade-002',
      user_id: 'user-001',
      project_id: 'proj-002',
      trade_type: 'BUY' as const,
      quantity: 350,
      price_usd_cents: 2000,   // $20.00 per tonne
      counterparty_id: null,
      traded_at: '2024-03-20T14:30:00Z',
      settlement_date: null,
      instrument_id: 'GS-5678-2023',
    },
    {
      id: 'trade-003',
      user_id: 'user-001',
      project_id: 'proj-002',
      trade_type: 'SELL' as const,
      quantity: 100,
      price_usd_cents: 2100,
      counterparty_id: 'corp-acme',
      traded_at: '2024-06-01T09:15:00Z',
      settlement_date: '2024-06-03',
      instrument_id: 'GS-5678-2023',
    },
  ],

  retirements: [
    {
      id: 'ret-001',
      user_id: 'user-001',
      project_id: 'proj-001',
      quantity: 100,
      beneficiary: 'Acme Corp',
      retirement_reason: 'Scope 1 emissions offset FY2024',
      retired_at: '2024-07-01T08:00:00Z',
      serial_number: 'VCS-1234-2022-RET-0001',
    },
    {
      id: 'ret-002',
      user_id: 'user-001',
      project_id: 'proj-002',
      quantity: 50,
      beneficiary: 'Acme Corp',
      retirement_reason: 'Business travel Scope 3 FY2024',
      retired_at: '2024-07-15T12:00:00Z',
      serial_number: 'GS-5678-2023-RET-0001',
    },
  ],
} as const;

export function seedFixtures(db: DbInstance): void {
  // users
  db.prepare(`INSERT OR REPLACE INTO users (id, wallet) VALUES (?, ?)`)
    .run(FIXTURE.user.id, FIXTURE.user.wallet);

  // projects
  for (const p of FIXTURE.projects) {
    db.prepare(`
      INSERT OR REPLACE INTO carbon_projects
        (id, name, registry_id, vintage_year, methodology, country)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(p.id, p.name, p.registry_id, p.vintage_year, p.methodology, p.country);
  }

  // holdings
  for (const h of FIXTURE.holdings) {
    db.prepare(`
      INSERT OR REPLACE INTO credit_holdings
        (id, user_id, project_id, amount, acquired_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(h.id, h.user_id, h.project_id, h.amount, h.acquired_at);
  }

  // trades
  for (const t of FIXTURE.trades) {
    db.prepare(`
      INSERT OR REPLACE INTO trades
        (id, user_id, project_id, trade_type, quantity, price_usd_cents,
         counterparty_id, traded_at, settlement_date, instrument_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      t.id, t.user_id, t.project_id, t.trade_type, t.quantity,
      t.price_usd_cents, t.counterparty_id ?? null, t.traded_at,
      t.settlement_date ?? null, t.instrument_id,
    );
  }

  // retirements
  for (const r of FIXTURE.retirements) {
    db.prepare(`
      INSERT OR REPLACE INTO retirements
        (id, user_id, project_id, quantity, beneficiary,
         retirement_reason, retired_at, serial_number)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      r.id, r.user_id, r.project_id, r.quantity, r.beneficiary,
      r.retirement_reason, r.retired_at, r.serial_number,
    );
  }
}
