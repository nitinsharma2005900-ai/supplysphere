import { Queue } from 'bullmq';
import { query } from '../../db/index.js';
import { logger } from '../../utils/logger.js';

let bullQueue: Queue | null = null;

function getRedisConnection() {
  if (process.env.REDIS_ENABLED !== 'true' || !process.env.REDIS_URL) {
    return null;
  }
  const url = new URL(process.env.REDIS_URL);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password || undefined,
  };
}

export function initJobQueue() {
  const conn = getRedisConnection();
  if (conn && !bullQueue) {
    bullQueue = new Queue('supplysphere-jobs', { connection: conn });
    logger.info('BullMQ queue initialized with Redis');
  }
}

export async function enqueueJob(
  jobType: string,
  payload: Record<string, unknown>,
  idempotencyKey?: string
): Promise<{ jobId: string; deduplicated: boolean }> {
  if (idempotencyKey) {
    const existing = await query<{ id: string }>(
      'SELECT id FROM background_jobs WHERE idempotency_key = $1',
      [idempotencyKey]
    );
    if (existing.rows[0]) {
      return { jobId: existing.rows[0].id, deduplicated: true };
    }
  }

  const inserted = await query<{ id: string }>(
    `INSERT INTO background_jobs (job_type, idempotency_key, payload, status)
     VALUES ($1, $2, $3::jsonb, 'queued') RETURNING id`,
    [jobType, idempotencyKey || null, JSON.stringify(payload)]
  );
  const jobId = inserted.rows[0].id;

  if (bullQueue) {
    await bullQueue.add(
      jobType,
      { jobId, ...payload },
      {
        jobId: idempotencyKey || jobId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
      }
    );
  } else {
    // Process asynchronously in-process for local/PGlite mode
    setImmediate(() => {
      processJobById(jobId).catch((err) => {
        logger.error('in_process_job_failed', { jobId, error: String(err) });
      });
    });
  }

  return { jobId, deduplicated: false };
}

export async function processJobById(jobId: string): Promise<void> {
  const jobRes = await query<{
    id: string;
    job_type: string;
    payload: Record<string, unknown>;
    status: string;
    attempts: number;
    max_attempts: number;
  }>('SELECT * FROM background_jobs WHERE id = $1', [jobId]);

  const job = jobRes.rows[0];
  if (!job || job.status === 'completed') return;

  const nextAttempt = job.attempts + 1;
  await query(
    `UPDATE background_jobs SET status = 'processing', attempts = $2, updated_at = NOW() WHERE id = $1`,
    [jobId, nextAttempt]
  );

  try {
    if (job.payload?.simulateFailure && nextAttempt <= 2) {
      throw new Error('Simulated transient worker outage');
    }
    await query(
      `UPDATE background_jobs SET status = 'completed', last_error = NULL, updated_at = NOW() WHERE id = $1`,
      [jobId]
    );
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const nextStatus = nextAttempt >= job.max_attempts ? 'dead_letter' : 'failed';
    await query(
      `UPDATE background_jobs SET status = $2, last_error = $3, updated_at = NOW() WHERE id = $1`,
      [jobId, nextStatus, errMsg]
    );
  }
}

export async function retryDeadLetterJob(jobId: string): Promise<void> {
  await query(
    `UPDATE background_jobs
     SET status = 'queued', attempts = 0, payload = payload - 'simulateFailure', last_error = NULL, updated_at = NOW()
     WHERE id = $1`,
    [jobId]
  );
  await processJobById(jobId);
}
