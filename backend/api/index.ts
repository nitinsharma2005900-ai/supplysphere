import type { Request, Response } from 'express';
import { createApp } from '../src/app.js';
import { initDb } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedDatabase } from '../src/db/seed.js';

let bootPromise: Promise<void> | null = null;
const app = createApp();

async function ensureBooted() {
  if (!bootPromise) {
    bootPromise = (async () => {
      await initDb();
      await runMigrations();
      await seedDatabase();
    })();
  }
  return bootPromise;
}

export default async function handler(req: Request, res: Response) {
  await ensureBooted();
  return app(req, res);
}
