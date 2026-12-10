import { Hono } from 'hono';
import { authMiddleware } from '../../middleware/auth';
import type { AppEnv } from '../../shared/types/env';
import { createScanHandler, getScanHandler } from './scans.controller';

/** PRD Bagian 29: POST /api/scans, GET /api/scans/:id. */
export const scansRoutes = new Hono<AppEnv>();

scansRoutes.use('*', authMiddleware);
scansRoutes.post('/', createScanHandler);
scansRoutes.get('/:id', getScanHandler);
