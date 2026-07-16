import express, { Application } from 'express';
import type { DbInstance } from './db';
import { createComplianceRouter } from './compliance/compliance.router';

export function createApp(db: DbInstance): Application {
  const app = express();

  app.use(express.json());

  // ── Routes ─────────────────────────────────────────────────────────────────
  app.use('/compliance', createComplianceRouter(db));

  // ── Health check ───────────────────────────────────────────────────────────
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  return app;
}
