import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { query } from './db/index.js';
import { errorHandler, metricsState, requestContext } from './middleware/requestContext.js';
import { openApiSpec } from './openapi.js';
import authRoutes from './modules/auth/auth.routes.js';
import procurementRoutes from './modules/procurement/procurement.routes.js';
import inventoryRoutes from './modules/inventory/inventory.routes.js';
import productionRoutes from './modules/production/production.routes.js';
import qualityRoutes from './modules/quality/quality.routes.js';
import dispatchRoutes from './modules/dispatch/dispatch.routes.js';
import financeRoutes from './modules/finance/finance.routes.js';
import integrationsRoutes from './modules/integrations/integrations.routes.js';
import incidentsRoutes from './modules/incidents/incidents.routes.js';
import dashboardRoutes from './modules/dashboard/dashboard.routes.js';

export function createApp() {
  const app = express();

  const helmetFn =
    (helmet as unknown as { default?: (opts?: Record<string, unknown>) => express.RequestHandler }).default ??
    (helmet as unknown as (opts?: Record<string, unknown>) => express.RequestHandler);
  app.use(
    helmetFn({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  const corsOrigin =
    !process.env.CORS_ORIGIN || process.env.CORS_ORIGIN.trim() === '*'
      ? true
      : process.env.CORS_ORIGIN.split(',').map((s) => s.trim());
  app.use(
    cors({
      origin: corsOrigin,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(requestContext);

  // Health, Readiness & Metrics (Cross-cutting observability)
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'supplysphere-api', uptimeSec: Math.round(process.uptime()) });
  });

  app.get('/ready', async (_req, res) => {
    try {
      await query('SELECT 1');
      res.json({ status: 'ready', database: 'connected' });
    } catch {
      res.status(503).json({ status: 'not_ready', database: 'disconnected' });
    }
  });

  app.get('/metrics', (_req, res) => {
    res.json({
      ...metricsState,
      uptimeSec: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    });
  });

  // Swagger / OpenAPI Documentation (Assessment 13)
  app.get('/api/docs.json', (_req, res) => res.json(openApiSpec));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  const api = express.Router();
  api.use('/auth', authRoutes);
  api.use('/procurement', procurementRoutes);
  api.use('/inventory', inventoryRoutes);
  api.use('/production', productionRoutes);
  api.use('/quality', qualityRoutes);
  api.use('/dispatch', dispatchRoutes);
  api.use('/finance', financeRoutes);
  api.use('/integrations', integrationsRoutes);
  api.use('/incidents', incidentsRoutes);
  api.use('/dashboard', dashboardRoutes);

  app.use('/api/v1', api);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'ROUTE_NOT_FOUND', message: 'Endpoint not found' },
      requestId: res.locals.requestId || null,
    });
  });

  app.use(errorHandler);
  return app;
}
