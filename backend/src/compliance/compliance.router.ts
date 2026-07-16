/**
 * compliance.router.ts
 *
 * Mounts the compliance export endpoint under /compliance.
 * The router factory accepts the DB instance so it can be injected in tests.
 */

import { Router, Request, Response } from 'express';
import type { DbInstance } from '../db';
import { requireAuth } from '../middleware/auth';
import { buildExport, ExportFormat } from './compliance.service';

const ALLOWED_FORMATS: ExportFormat[] = ['csv', 'jsonld'];

export function createComplianceRouter(db: DbInstance): Router {
  const router = Router();

  /**
   * GET /compliance/export?format=csv
   * GET /compliance/export?format=jsonld
   *
   * Returns the authenticated user's full compliance export.
   * Creates an audit log entry with the SHA-256 hash of the payload.
   *
   * Query parameters:
   *   format  (required) – "csv" or "jsonld"
   *
   * Response headers:
   *   Content-Type        – text/csv or application/ld+json
   *   Content-Disposition – attachment; filename="..."
   *   X-Export-Hash       – SHA-256 hex of the response body
   */
  router.get('/export', requireAuth, (req: Request, res: Response) => {
    const format = req.query['format'] as string | undefined;

    if (!format || !ALLOWED_FORMATS.includes(format as ExportFormat)) {
      res.status(400).json({
        error: `Query parameter 'format' must be one of: ${ALLOWED_FORMATS.join(', ')}`,
      });
      return;
    }

    const userId = req.user!.sub;

    try {
      const result = buildExport(db, userId, format as ExportFormat);

      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.setHeader('X-Export-Hash', result.hash);
      res.status(200).send(result.body);
    } catch (err) {
      console.error('[compliance/export] error:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  return router;
}
