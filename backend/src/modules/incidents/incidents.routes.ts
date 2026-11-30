import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/index.js';
import { authenticate, authorizeRoles } from '../../middleware/auth.js';
import { NotFoundError, sendSuccess } from '../../utils/errors.js';
import { enqueueJob, retryDeadLetterJob } from '../jobs/jobQueue.js';
import { recordAudit } from '../audit/audit.service.js';

const router = Router();
router.use(authenticate);

router.get('/', async (_req, res, next) => {
  try {
    const rows = await query(`SELECT * FROM incident_records ORDER BY created_at DESC`);
    return sendSuccess(res, rows.rows);
  } catch (err) {
    next(err);
  }
});

router.get('/jobs', async (_req, res, next) => {
  try {
    const jobs = await query(`SELECT * FROM background_jobs ORDER BY created_at DESC LIMIT 50`);
    return sendSuccess(res, jobs.rows);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/jobs/:id/retry',
  authorizeRoles('executive', 'production_planner', 'warehouse_operator'),
  async (req, res, next) => {
    try {
      const jobId = String(req.params.id);
      await retryDeadLetterJob(jobId);
      return sendSuccess(res, { retried: true, jobId });
    } catch (err) {
      next(err);
    }
  }
);

const simulateSchema = z.object({
  incidentType: z.enum([
    'stock_mismatch',
    'failed_work_order',
    'incorrect_bom',
    'supplier_delay',
    'duplicate_receipt',
    'production_queue_backlog',
  ]),
});

const INCIDENT_TEMPLATES: Record<
  string,
  { title: string; severity: 'medium' | 'high' | 'critical'; description: string; rootCause: string }
> = {
  stock_mismatch: {
    title: 'Physical Bin vs Ledger Variance Detected (WH-RAW / R-A01)',
    severity: 'high',
    description: 'Cycle count reported -12 KG variance on RM-STL-316 against ledger balance.',
    rootCause: 'Unlogged emergency floor issue during night shift; ledger requires auditable adjustment.',
  },
  failed_work_order: {
    title: 'Work Order Spindle Failure & Scrap Event',
    severity: 'critical',
    description: 'Assembly line halted mid-run; partial output requires quarantine and reservation release.',
    rootCause: 'CNC thermal sensor fault triggered automatic safety stop.',
  },
  incorrect_bom: {
    title: 'BOM Version Mismatch Detected on CryoFlow V450',
    severity: 'high',
    description: 'Draft BOM revision specified incorrect polymer seal ratio prior to release.',
    rootCause: 'Unapproved engineering change order referenced in staging.',
  },
  supplier_delay: {
    title: 'Inbound Copper Coil Shipment Delayed 72 Hours',
    severity: 'medium',
    description: 'Carrier reported port congestion affecting PO-2026-1001 ETA.',
    rootCause: 'Regional freight carrier weather backlog.',
  },
  duplicate_receipt: {
    title: 'Duplicate Goods Receipt Webhook Replay Intercepted',
    severity: 'medium',
    description: 'Receiving terminal submitted identical idempotency key twice during network retry.',
    rootCause: 'Handset Wi-Fi drop caused client retry; idempotency guard prevented double-credit.',
  },
  production_queue_backlog: {
    title: 'BullMQ Production Analytics Queue Backlog & Dead-Letter Alert',
    severity: 'high',
    description: '3 background MRP sync jobs failed due to transient worker outage.',
    rootCause: 'Simulated worker timeout exceeded max_attempts=3.',
  },
};

router.post(
  '/simulate',
  authorizeRoles('executive', 'production_planner', 'warehouse_operator', 'procurement_officer'),
  async (req, res, next) => {
    try {
      const { incidentType } = simulateSchema.parse(req.body);
      const tpl = INCIDENT_TEMPLATES[incidentType];
      const code = `INC-${Date.now().toString().slice(-6)}`;

      if (incidentType === 'production_queue_backlog') {
        await enqueueJob('MRP_SYNC_SIMULATION', { simulateFailure: true, incidentCode: code });
      }

      const inserted = await query(
        `INSERT INTO incident_records (incident_code, incident_type, severity, title, description, status, root_cause, triggered_by)
         VALUES ($1, $2, $3, $4, $5, 'open', $6, $7) RETURNING *`,
        [code, incidentType, tpl.severity, tpl.title, tpl.description, tpl.rootCause, req.user!.id]
      );

      await recordAudit({
        correlationId: res.locals.requestId,
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'INCIDENT_SIMULATED',
        entityType: 'incident',
        entityId: (inserted.rows[0] as { id: string }).id,
        newValues: { incidentType, code },
      });

      return sendSuccess(res, inserted.rows[0], 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/recover',
  authorizeRoles('executive', 'production_planner', 'warehouse_operator', 'procurement_officer'),
  async (req, res, next) => {
    try {
      const { recoveryAction } = z
        .object({ recoveryAction: z.string().min(5) })
        .parse(req.body);

      const updated = await query(
        `UPDATE incident_records
         SET status = 'resolved', recovery_action = $2, resolved_by = $3, resolved_at = NOW()
         WHERE id = $1 RETURNING *`,
        [req.params.id, recoveryAction, req.user!.id]
      );
      if (!updated.rows[0]) throw new NotFoundError('Incident not found');

      await recordAudit({
        correlationId: res.locals.requestId,
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'INCIDENT_RESOLVED',
        entityType: 'incident',
        entityId: String(req.params.id),
        newValues: { recoveryAction },
      });

      return sendSuccess(res, updated.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
