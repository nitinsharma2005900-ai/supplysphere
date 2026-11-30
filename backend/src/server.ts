import dotenv from 'dotenv';
import path from 'path';
import { createApp } from './app.js';
import { closeDb, initDb } from './db/index.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { initJobQueue } from './modules/jobs/jobQueue.js';
import { logger } from './utils/logger.js';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();

const PORT = Number(process.env.PORT || 4000);

async function bootstrap() {
  await initDb();
  await runMigrations();
  const seedRes = await seedDatabase();
  if (seedRes.seeded) {
    logger.info('Database seeded with initial SupplySphere enterprise dataset');
  }
  initJobQueue();

  const app = createApp();
  const server = app.listen(PORT, () => {
    logger.info(`SupplySphere API listening on http://localhost:${PORT}`);
    logger.info(`Swagger UI available at http://localhost:${PORT}/api/docs`);
  });

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  logger.error('Fatal bootstrap error', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
