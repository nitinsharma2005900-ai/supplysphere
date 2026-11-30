import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db/index.js';
import { authenticate, authorizeRoles } from '../../middleware/auth.js';
import { ConflictError, NotFoundError, sendSuccess } from '../../utils/errors.js';
import { applyStockMovement, convertQuantity } from '../inventory/inventory.service.js';
import { createNotification, recordAudit } from '../audit/audit.service.js';

const router = Router();
router.use(authenticate);

// BOMs & Versions
router.get('/boms', async (_req, res, next) => {
  try {
    const boms = await query(
      `SELECT b.*, i.sku AS finished_sku, i.name AS finished_item_name,
              bv.id AS active_version_id, bv.version_number, bv.yield_quantity::float, bv.status AS version_status
       FROM boms b
       JOIN items i ON i.id = b.finished_item_id
       LEFT JOIN bom_versions bv ON bv.bom_id = b.id AND bv.status = 'active'
       ORDER BY b.code`
    );

    const lines = await query(
      `SELECT bl.*, i.sku AS component_sku, i.name AS component_name, u.code AS unit_code
       FROM bom_lines bl
       JOIN items i ON i.id = bl.component_item_id
       JOIN units u ON u.id = bl.unit_id`
    );

    const lineMap = new Map<string, unknown[]>();
    for (const l of lines.rows as Array<{ bom_version_id: string }>) {
      const arr = lineMap.get(l.bom_version_id) || [];
      arr.push(l);
      lineMap.set(l.bom_version_id, arr);
    }

    const data = (boms.rows as Array<{ active_version_id?: string }>).map((b) => ({
      ...b,
      lines: b.active_version_id ? lineMap.get(b.active_version_id) || [] : [],
    }));
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
});

const createBomSchema = z.object({
  code: z.string().min(3).max(40),
  finishedItemId: z.string().uuid(),
  name: z.string().min(3).max(160),
  yieldQuantity: z.number().positive().default(1),
  yieldUnitId: z.string().uuid(),
  lines: z
    .array(
      z.object({
        componentItemId: z.string().uuid(),
        quantityRequired: z.number().positive(),
        unitId: z.string().uuid(),
        scrapFactorPct: z.number().min(0).max(50).default(0),
      })
    )
    .min(1),
});

router.post(
  '/boms',
  authorizeRoles('production_planner', 'executive'),
  async (req, res, next) => {
    try {
      const body = createBomSchema.parse(req.body);
      const result = await withTransaction(async (client) => {
        const bomRes = await client.query<{ id: string }>(
          `INSERT INTO boms (code, finished_item_id, name, created_by)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [body.code, body.finishedItemId, body.name, req.user!.id]
        );
        const bomId = bomRes.rows[0].id;

        const verRes = await client.query<{ id: string }>(
          `INSERT INTO bom_versions (bom_id, version_number, status, yield_quantity, yield_unit_id, approved_by)
           VALUES ($1, 1, 'active', $2, $3, $4) RETURNING id`,
          [bomId, body.yieldQuantity, body.yieldUnitId, req.user!.id]
        );
        const versionId = verRes.rows[0].id;

        for (const l of body.lines) {
          await client.query(
            `INSERT INTO bom_lines (bom_version_id, component_item_id, quantity_required, unit_id, scrap_factor_pct)
             VALUES ($1, $2, $3, $4, $5)`,
            [versionId, l.componentItemId, l.quantityRequired, l.unitId, l.scrapFactorPct]
          );
        }
        return { bomId, versionId, code: body.code };
      });
      return sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

// Work Orders
router.get('/work-orders', async (_req, res, next) => {
  try {
    const wos = await query(
      `SELECT wo.*, i.sku AS finished_sku, i.name AS finished_item_name,
              w.code AS warehouse_code, p.code AS plant_code, u.code AS unit_code,
              bv.version_number AS bom_version
       FROM work_orders wo
       JOIN items i ON i.id = wo.finished_item_id
       JOIN warehouses w ON w.id = wo.warehouse_id
       JOIN plants p ON p.id = wo.plant_id
       JOIN units u ON u.id = wo.unit_id
       JOIN bom_versions bv ON bv.id = wo.bom_version_id
       ORDER BY wo.created_at DESC`
    );

    const reservations = await query(
      `SELECT mr.*, i.sku, i.name AS item_name, un.code AS unit_code, b.code AS bin_code
       FROM material_reservations mr
       JOIN items i ON i.id = mr.item_id
       JOIN units un ON un.id = mr.unit_id
       JOIN bins b ON b.id = mr.bin_id`
    );
    const resMap = new Map<string, unknown[]>();
    for (const r of reservations.rows as Array<{ work_order_id: string }>) {
      const arr = resMap.get(r.work_order_id) || [];
      arr.push(r);
      resMap.set(r.work_order_id, arr);
    }

    const data = (wos.rows as Array<{ id: string }>).map((wo) => ({
      ...wo,
      reservations: resMap.get(wo.id) || [],
    }));
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
});

const createWoSchema = z.object({
  warehouseId: z.string().uuid(),
  finishedItemId: z.string().uuid(),
  bomVersionId: z.string().uuid(),
  plannedQuantity: z.number().positive(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  scheduledStart: z.string().optional(),
  scheduledEnd: z.string().optional(),
});

router.post(
  '/work-orders',
  authorizeRoles('production_planner', 'executive'),
  async (req, res, next) => {
    try {
      const body = createWoSchema.parse(req.body);
      const whRes = await query<{ plant_id: string }>(`SELECT plant_id FROM warehouses WHERE id = $1`, [
        body.warehouseId,
      ]);
      const wh = whRes.rows[0];
      if (!wh) throw new NotFoundError('Warehouse not found');

      const itemRes = await query<{ base_unit_id: string }>(`SELECT base_unit_id FROM items WHERE id = $1`, [
        body.finishedItemId,
      ]);
      const item = itemRes.rows[0];
      if (!item) throw new NotFoundError('Finished item not found');

      const woNumber = `WO-${Date.now().toString().slice(-6)}`;
      const inserted = await query(
        `INSERT INTO work_orders (
           wo_number, plant_id, warehouse_id, finished_item_id, bom_version_id,
           planned_quantity, unit_id, status, priority, scheduled_start, scheduled_end, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'planned', $8, $9, $10, $11) RETURNING *`,
        [
          woNumber,
          wh.plant_id,
          body.warehouseId,
          body.finishedItemId,
          body.bomVersionId,
          body.plannedQuantity,
          item.base_unit_id,
          body.priority,
          body.scheduledStart || new Date().toISOString(),
          body.scheduledEnd || new Date(Date.now() + 3 * 86400000).toISOString(),
          req.user!.id,
        ]
      );

      await recordAudit({
        correlationId: res.locals.requestId,
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'WORK_ORDER_CREATED',
        entityType: 'work_order',
        entityId: (inserted.rows[0] as { id: string }).id,
        newValues: { woNumber, plannedQuantity: body.plannedQuantity },
      });

      return sendSuccess(res, inserted.rows[0], 201);
    } catch (err) {
      next(err);
    }
  }
);

// Step 1 of Production Workflow Engine (Assessment 07): Validate BOM & Reserve Materials Atomically
router.post(
  '/work-orders/:id/reserve',
  authorizeRoles('production_planner', 'warehouse_operator', 'executive'),
  async (req, res, next) => {
    try {
      const result = await withTransaction(async (client) => {
        const woRes = await client.query<{
          id: string;
          wo_number: string;
          warehouse_id: string;
          bom_version_id: string;
          planned_quantity: string;
          status: string;
        }>(
          `SELECT id, wo_number, warehouse_id, bom_version_id, planned_quantity::text, status
           FROM work_orders WHERE id = $1 FOR UPDATE`,
          [req.params.id]
        );
        const wo = woRes.rows[0];
        if (!wo) throw new NotFoundError('Work order not found');
        if (wo.status !== 'planned') {
          throw new ConflictError(`Work order ${wo.wo_number} is in status '${wo.status}', cannot reserve`);
        }

        const bomVerRes = await client.query<{ yield_quantity: string }>(
          `SELECT yield_quantity::text FROM bom_versions WHERE id = $1`,
          [wo.bom_version_id]
        );
        const yieldQty = Number(bomVerRes.rows[0]?.yield_quantity || 1);
        const multiplier = Number(wo.planned_quantity) / yieldQty;

        const bomLines = await client.query<{
          component_item_id: string;
          quantity_required: string;
          unit_id: string;
          scrap_factor_pct: string;
          sku: string;
          base_unit_id: string;
        }>(
          `SELECT bl.component_item_id, bl.quantity_required::text, bl.unit_id, bl.scrap_factor_pct::text,
                  i.sku, i.base_unit_id
           FROM bom_lines bl
           JOIN items i ON i.id = bl.component_item_id
           WHERE bl.bom_version_id = $1`,
          [wo.bom_version_id]
        );

        const reservedItems: Array<{ sku: string; quantityBase: number }> = [];

        for (const line of bomLines.rows) {
          const rawQty =
            Number(line.quantity_required) *
            multiplier *
            (1 + Number(line.scrap_factor_pct) / 100);
          const requiredBase = await convertQuantity(rawQty, line.unit_id, line.base_unit_id, client);

          // Lock available balances in warehouse for this component
          const balRes = await client.query<{
            id: string;
            bin_id: string;
            batch_id: string | null;
            quantity_on_hand: string;
            quantity_reserved: string;
          }>(
            `SELECT id, bin_id, batch_id, quantity_on_hand::text, quantity_reserved::text
             FROM inventory_balances
             WHERE item_id = $1 AND warehouse_id = $2 AND (quantity_on_hand - quantity_reserved) > 0
             ORDER BY (quantity_on_hand - quantity_reserved) DESC
             FOR UPDATE`,
            [line.component_item_id, wo.warehouse_id]
          );

          let remainingToReserve = Math.round(requiredBase * 1000) / 1000;
          const totalAvail = balRes.rows.reduce(
            (s, b) => s + (Number(b.quantity_on_hand) - Number(b.quantity_reserved)),
            0
          );

          if (totalAvail < remainingToReserve) {
            throw new ConflictError(
              `Material shortage for ${line.sku}: required ${remainingToReserve}, available ${totalAvail.toFixed(3)}`
            );
          }

          for (const bal of balRes.rows) {
            if (remainingToReserve <= 0) break;
            const avail = Number(bal.quantity_on_hand) - Number(bal.quantity_reserved);
            const take = Math.min(avail, remainingToReserve);

            await applyStockMovement(
              {
                itemId: line.component_item_id,
                warehouseId: wo.warehouse_id,
                binId: bal.bin_id,
                batchId: bal.batch_id,
                movementType: 'RESERVE',
                quantityDelta: take,
                unitId: line.base_unit_id,
                referenceType: 'work_order',
                referenceId: wo.id,
                reason: `Reserved for ${wo.wo_number}`,
                performedBy: req.user!.id,
              },
              client
            );

            await client.query(
              `INSERT INTO material_reservations (work_order_id, item_id, warehouse_id, bin_id, batch_id, quantity_reserved, unit_id, status)
               VALUES ($1, $2, $3, $4, $5, $6, $7, 'active')`,
              [wo.id, line.component_item_id, wo.warehouse_id, bal.bin_id, bal.batch_id, take, line.base_unit_id]
            );

            remainingToReserve = Math.round((remainingToReserve - take) * 1000) / 1000;
          }

          reservedItems.push({ sku: line.sku, quantityBase: requiredBase });
        }

        await client.query(
          `UPDATE work_orders SET status = 'materials_reserved', updated_at = NOW() WHERE id = $1`,
          [wo.id]
        );

        await recordAudit(
          {
            correlationId: res.locals.requestId,
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'WORK_ORDER_MATERIALS_RESERVED',
            entityType: 'work_order',
            entityId: wo.id,
            newValues: { woNumber: wo.wo_number, reservedItems },
          },
          client
        );

        return { id: wo.id, status: 'materials_reserved', reservedItems };
      });

      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

// Step 2: Release Work Order
router.post(
  '/work-orders/:id/release',
  authorizeRoles('production_planner', 'executive'),
  async (req, res, next) => {
    try {
      const woRes = await query<{ id: string; wo_number: string; status: string }>(
        `SELECT id, wo_number, status FROM work_orders WHERE id = $1`,
        [req.params.id]
      );
      const wo = woRes.rows[0];
      if (!wo) throw new NotFoundError('Work order not found');
      if (wo.status !== 'materials_reserved') {
        throw new ConflictError('Materials must be reserved before releasing a work order');
      }

      await query(
        `UPDATE work_orders SET status = 'released', released_by = $2, updated_at = NOW() WHERE id = $1`,
        [wo.id, req.user!.id]
      );
      return sendSuccess(res, { id: wo.id, status: 'released' });
    } catch (err) {
      next(err);
    }
  }
);

// Step 3: Consume Materials & Complete Production Output (creates Production Batch + Pending Quality Inspection)
router.post(
  '/work-orders/:id/complete',
  authorizeRoles('production_planner', 'warehouse_operator', 'executive'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          producedQuantity: z.number().positive().optional(),
          outputWarehouseId: z.string().uuid().optional(),
          outputBinId: z.string().uuid().optional(),
        })
        .parse(req.body || {});

      const result = await withTransaction(async (client) => {
        const woRes = await client.query<{
          id: string;
          wo_number: string;
          warehouse_id: string;
          finished_item_id: string;
          planned_quantity: string;
          unit_id: string;
          status: string;
        }>(
          `SELECT id, wo_number, warehouse_id, finished_item_id, planned_quantity::text, unit_id, status
           FROM work_orders WHERE id = $1 FOR UPDATE`,
          [req.params.id]
        );
        const wo = woRes.rows[0];
        if (!wo) throw new NotFoundError('Work order not found');
        if (!['released', 'in_progress'].includes(wo.status)) {
          throw new ConflictError(`Work order ${wo.wo_number} must be 'released' or 'in_progress' to complete`);
        }

        // Consume all active reservations
        const reservations = await client.query<{
          id: string;
          item_id: string;
          warehouse_id: string;
          bin_id: string;
          batch_id: string | null;
          quantity_reserved: string;
          quantity_consumed: string;
          unit_id: string;
        }>(
          `SELECT * FROM material_reservations WHERE work_order_id = $1 AND status IN ('active', 'partially_consumed') FOR UPDATE`,
          [wo.id]
        );

        for (const r of reservations.rows) {
          const toConsume = Number(r.quantity_reserved) - Number(r.quantity_consumed);
          if (toConsume > 0) {
            await applyStockMovement(
              {
                itemId: r.item_id,
                warehouseId: r.warehouse_id,
                binId: r.bin_id,
                batchId: r.batch_id,
                movementType: 'CONSUME',
                quantityDelta: -toConsume,
                unitId: r.unit_id,
                referenceType: 'work_order',
                referenceId: wo.id,
                reason: `Material consumed for ${wo.wo_number}`,
                performedBy: req.user!.id,
              },
              client
            );
            await client.query(
              `UPDATE material_reservations SET quantity_consumed = quantity_reserved, status = 'consumed' WHERE id = $1`,
              [r.id]
            );
          }
        }

        // Determine finished goods warehouse & bin
        let outWhId = body.outputWarehouseId;
        let outBinId = body.outputBinId;
        if (!outWhId || !outBinId) {
          const fgBin = await client.query<{ id: string; warehouse_id: string }>(
            `SELECT b.id, b.warehouse_id FROM bins b
             JOIN warehouses w ON w.id = b.warehouse_id
             WHERE w.warehouse_type = 'finished_goods' LIMIT 1`
          );
          if (fgBin.rows[0]) {
            outWhId = fgBin.rows[0].warehouse_id;
            outBinId = fgBin.rows[0].id;
          } else {
            const anyBin = await client.query<{ id: string; warehouse_id: string }>(
              `SELECT id, warehouse_id FROM bins WHERE warehouse_id = $1 LIMIT 1`,
              [wo.warehouse_id]
            );
            outWhId = anyBin.rows[0].warehouse_id;
            outBinId = anyBin.rows[0].id;
          }
        }

        const qtyProduced = body.producedQuantity || Number(wo.planned_quantity);
        const batchNumber = `BATCH-${Date.now().toString().slice(-6)}`;

        const batchRes = await client.query<{ id: string }>(
          `INSERT INTO production_batches (
             batch_number, source_type, work_order_id, item_id, warehouse_id, bin_id,
             quantity_produced, unit_id, quality_status, created_by
           ) VALUES ($1, 'production', $2, $3, $4, $5, $6, $7, 'pending_inspection', $8) RETURNING id`,
          [batchNumber, wo.id, wo.finished_item_id, outWhId, outBinId, qtyProduced, wo.unit_id, req.user!.id]
        );
        const batchId = batchRes.rows[0].id;

        await applyStockMovement(
          {
            itemId: wo.finished_item_id,
            warehouseId: outWhId,
            binId: outBinId,
            batchId,
            movementType: 'PRODUCTION_OUTPUT',
            quantityDelta: qtyProduced,
            unitId: wo.unit_id,
            referenceType: 'production_batch',
            referenceId: batchId,
            reason: `Production output from ${wo.wo_number}`,
            performedBy: req.user!.id,
          },
          client
        );

        const qaNumber = `QA-${Date.now().toString().slice(-6)}`;
        await client.query(
          `INSERT INTO quality_inspections (inspection_number, batch_id, work_order_id, status, sample_size)
           VALUES ($1, $2, $3, 'pending', $4)`,
          [qaNumber, batchId, wo.id, Math.min(10, Math.max(1, Math.ceil(qtyProduced * 0.2)))]
        );

        await client.query(
          `UPDATE work_orders SET status = 'completed', produced_quantity = $2, updated_at = NOW() WHERE id = $1`,
          [wo.id, qtyProduced]
        );

        await createNotification(
          {
            targetRole: 'quality_inspector',
            title: `Inspection Queued: ${batchNumber}`,
            message: `Work order ${wo.wo_number} produced ${qtyProduced} units. Inspection ${qaNumber} awaits QA.`,
            severity: 'info',
            link: '/quality',
          },
          client
        );

        await recordAudit(
          {
            correlationId: res.locals.requestId,
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'WORK_ORDER_COMPLETED',
            entityType: 'work_order',
            entityId: wo.id,
            newValues: { woNumber: wo.wo_number, batchNumber, qtyProduced, qaNumber },
          },
          client
        );

        return { workOrderId: wo.id, status: 'completed', batchId, batchNumber, qaNumber };
      });

      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

// Production Batches & Traceability Timeline
router.get('/batches', async (_req, res, next) => {
  try {
    const batches = await query(
      `SELECT pb.*, i.sku, i.name AS item_name, w.code AS warehouse_code, b.code AS bin_code,
              wo.wo_number, u.code AS unit_code
       FROM production_batches pb
       JOIN items i ON i.id = pb.item_id
       JOIN warehouses w ON w.id = pb.warehouse_id
       JOIN bins b ON b.id = pb.bin_id
       JOIN units u ON u.id = pb.unit_id
       LEFT JOIN work_orders wo ON wo.id = pb.work_order_id
       ORDER BY pb.manufactured_at DESC`
    );
    return sendSuccess(res, batches.rows);
  } catch (err) {
    next(err);
  }
});

router.get('/batches/:id/traceability', async (req, res, next) => {
  try {
    const batchRes = await query(
      `SELECT pb.*, i.sku, i.name AS item_name, wo.wo_number, w.code AS warehouse_code, b.code AS bin_code
       FROM production_batches pb
       JOIN items i ON i.id = pb.item_id
       JOIN warehouses w ON w.id = pb.warehouse_id
       JOIN bins b ON b.id = pb.bin_id
       LEFT JOIN work_orders wo ON wo.id = pb.work_order_id
       WHERE pb.id = $1`,
      [req.params.id]
    );
    const batch = batchRes.rows[0] as { id: string; work_order_id?: string } | undefined;
    if (!batch) throw new NotFoundError('Batch not found');

    const ledger = await query(
      `SELECT sl.*, i.sku, i.name AS item_name, u.code AS unit_code
       FROM stock_ledger sl
       JOIN items i ON i.id = sl.item_id
       JOIN units u ON u.id = sl.unit_id
       WHERE sl.batch_id = $1 OR (sl.reference_type = 'work_order' AND sl.reference_id = $2)
       ORDER BY sl.created_at ASC`,
      [batch.id, batch.work_order_id || null]
    );

    const inspections = await query(
      `SELECT qi.*, usr.full_name AS inspector_name
       FROM quality_inspections qi
       LEFT JOIN users usr ON usr.id = qi.inspector_id
       WHERE qi.batch_id = $1
       ORDER BY qi.created_at ASC`,
      [batch.id]
    );

    const dispatches = await query(
      `SELECT d.*, dl.quantity::float
       FROM dispatch_lines dl
       JOIN dispatches d ON d.id = dl.dispatch_id
       WHERE dl.batch_id = $1`,
      [batch.id]
    );

    return sendSuccess(res, {
      batch,
      ledgerEvents: ledger.rows,
      inspections: inspections.rows,
      dispatches: dispatches.rows,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
