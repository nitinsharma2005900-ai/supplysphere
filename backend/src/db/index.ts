import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();

export interface DbClient {
  query<T extends QueryResultRow = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

let pgPool: Pool | null = null;
let pgliteInstance: PGlite | null = null;
let initPromise: Promise<void> | null = null;

// Simple mutex for PGlite transactions since PGlite is single-connection WASM
let pgliteTxLock: Promise<void> = Promise.resolve();

export function isUsingPglite(): boolean {
  if (process.env.NODE_ENV === 'test' && process.env.TEST_USE_PGLITE !== 'false') {
    return true;
  }
  return process.env.USE_PGLITE === 'true' || !process.env.DATABASE_URL;
}

export async function initDb(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (isUsingPglite()) {
      const dataDir =
        process.env.NODE_ENV === 'test'
          ? undefined // in-memory for fast isolated tests
          : path.resolve(process.cwd(), process.env.PGLITE_DATA_DIR || '../.data/supplysphere-pg');

      if (dataDir) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      pgliteInstance = new PGlite(dataDir);
      await pgliteInstance.waitReady;
    } else {
      pgPool = new Pool({
        connectionString: process.env.DATABASE_URL,
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 5000,
      });
      await pgPool.query('SELECT 1');
    }
  })();

  return initPromise;
}

export async function query<T extends QueryResultRow = Record<string, unknown>>(
  text: string,
  params?: unknown[]
): Promise<{ rows: T[]; rowCount: number | null }> {
  await initDb();
  if (pgliteInstance) {
    const res = await pgliteInstance.query<T>(text, params);
    return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
  }
  if (!pgPool) throw new Error('Database pool not initialized');
  const res: QueryResult<T> = await pgPool.query<T>(text, params);
  return { rows: res.rows, rowCount: res.rowCount };
}

export async function execSql(sql: string): Promise<void> {
  await initDb();
  if (pgliteInstance) {
    await pgliteInstance.exec(sql);
    return;
  }
  if (!pgPool) throw new Error('Database pool not initialized');
  await pgPool.query(sql);
}

export async function withTransaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
  await initDb();

  if (pgliteInstance) {
    const prev = pgliteTxLock;
    let release!: () => void;
    pgliteTxLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      await pgliteInstance.query('BEGIN');
      const client: DbClient = {
        query: async <R extends QueryResultRow = Record<string, unknown>>(
          text: string,
          params?: unknown[]
        ) => {
          const res = await pgliteInstance!.query<R>(text, params);
          return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
        },
      };
      const result = await fn(client);
      await pgliteInstance.query('COMMIT');
      return result;
    } catch (err) {
      await pgliteInstance.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      release();
    }
  }

  if (!pgPool) throw new Error('Database pool not initialized');
  const client: PoolClient = await pgPool.connect();
  try {
    await client.query('BEGIN');
    const dbClient: DbClient = {
      query: async <R extends QueryResultRow = Record<string, unknown>>(
        text: string,
        params?: unknown[]
      ) => {
        const res = await client.query<R>(text, params);
        return { rows: res.rows, rowCount: res.rowCount };
      },
    };
    const result = await fn(dbClient);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function closeDb(): Promise<void> {
  if (pgliteInstance) {
    await pgliteInstance.close();
    pgliteInstance = null;
  }
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  initPromise = null;
}
