import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db/index.js';
import { authenticate, authorizeRoles } from '../../middleware/auth.js';
import { ConflictError, NotFoundError, sendSuccess } from '../../utils/errors.js';
import { createNotification, recordAudit } from '../audit/audit.service.js';

const router = Router();
router.use(authenticate);

router.get('/checklists', async (_req, res, next) => {
  try {
    const resList = await query(`SELECT * FROM quality_checklists ORDER BY name`);
    return sendSuccess(res, resList.rows);
  } catch (err) {
    next(err);
  }
});

router.get('/inspections', async (req, res, next) => {
  try {
    const status = String(req.query.status || '').trim();
    const params: unknown[] = [];
    const whereSql = status ? (params.push(status), `WHERE qi.status = $1`) : '';

    const rows = await query(
      `SELECT qi.*, pb.batch_number, pb.quality_status AS batch_quality_status, pb.quantity_produced::float,
              i.sku, i.name AS item_name, wo.wo_number, usr.full_name AS inspector_name,
              rel.full_name AS released_by_name
       FROM quality_inspections qi
       JOIN production_batches pb ON pb.id = qi.batch_id
       JOIN items i ON i.id = pb.item_id
       LEFT JOIN work_orders wo ON wo.id = qi.work_order_id
       LEFT JOIN users usr ON usr.id = qi.inspector_id
       LEFT JOIN users rel ON rel.id = qi.released_by
       ${whereSql}
       ORDER BY qi.created_at DESC`,
      params
    );
    return sendSuccess(res, rows.rows);
  } catch (err) {
    next(err);
  }
});

const inspectSchema = z.object({
  result: z.enum(['passed', 'failed', 'held']),
  sampleSize: z.number().int().positive().default(10),
  defectsFound: z.number().int().min(0).default(0),
  defectNotes: z.string().optional(),
  findings: z.array(z.object({ criterion: z.string(), passed: z.boolean() })).optional(),
});

router.post(
  '/inspections/:id/record',
  authorizeRoles('quality_inspector', 'executive'),
  async (req, res, next) => {
    try {
      const body = inspectSchema.parse(req.body);
      const result = await withTransaction(async (client) => {
        const qaRes = await client.query<{ id: string; inspection_number: string; batch_id: string; status: string }>(
          `SELECT id, inspection_number, batch_id, status FROM quality_inspections WHERE id = $1 FOR UPDATE`,
          [req.params.id]
        );
        const qa = qaRes.rows[0];
        if (!qa) throw new NotFoundError('Inspection not found');

        await client.query(
          `UPDATE quality_inspections
           SET status = $2, inspector_id = $3, sample_size = $4, defects_found = $5,
               defect_notes = $6, findings_json = $7::jsonb, inspected_at = NOW()
           WHERE id = $1`,
          [
            qa.id,
            body.result,
            req.user!.id,
            body.sampleSize,
            body.defectsFound,
            body.defectNotes || null,
            JSON.stringify(body.findings || []),
          ]
        );

        const batchStatus = body.result === 'passed' ? 'passed' : body.result === 'held' ? 'held' : 'rejected';
        await client.query(
          `UPDATE production_batches SET quality_status = $2 WHERE id = $1`,
          [qa.batch_id, batchStatus]
        );

        await createNotification(
          {
            targetRole: 'warehouse_operator',
            title: `QA ${body.result.toUpperCase()}: ${qa.inspection_number}`,
            message:
              body.result === 'passed'
                ? `Inspection ${qa.inspection_number} passed. Ready for authorized release.`
                : `Batch placed on quality ${batchStatus} due to ${body.defectsFound} defect(s). Dispatch blocked.`,
            severity: body.result === 'passed' ? 'success' : 'error',
            link: '/quality',
          },
          client
        );

        await recordAudit(
          {
            correlationId: res.locals.requestId,
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'QUALITY_INSPECTION_RECORDED',
            entityType: 'quality_inspection',
            entityId: qa.id,
            newValues: { result: body.result, defectsFound: body.defectsFound, batchStatus },
          },
          client
        );

        return { id: qa.id, status: body.result, batchStatus };
      });

      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/inspections/:id/release',
  authorizeRoles('quality_inspector', 'executive'),
  async (req, res, next) => {
    try {
      const result = await withTransaction(async (client) => {
        const qaRes = await client.query<{ id: string; inspection_number: string; batch_id: string; status: string }>(
          `SELECT id, inspection_number, batch_id, status FROM quality_inspections WHERE id = $1 FOR UPDATE`,
          [req.params.id]
        );
        const qa = qaRes.rows[0];
        if (!qa) throw new NotFoundError('Inspection not found');
        if (!['passed', 'held'].includes(qa.status)) {
          throw new ConflictError(`Cannot release inspection in status '${qa.status}'`);
        }

        await client.query(
          `UPDATE quality_inspections SET status = 'released', released_by = $2, released_at = NOW() WHERE id = $1`,
          [qa.id, req.user!.id]
        );
        await client.query(`UPDATE production_batches SET quality_status = 'released' WHERE id = $1`, [
          qa.batch_id,
        ]);

        await recordAudit(
          {
            correlationId: res.locals.requestId,
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'QUALITY_BATCH_RELEASED',
            entityType: 'production_batch',
            entityId: qa.batch_id,
            newValues: { inspectionNumber: qa.inspection_number },
          },
          client
        );

        return { id: qa.id, batchId: qa.batch_id, status: 'released' };
      });
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
