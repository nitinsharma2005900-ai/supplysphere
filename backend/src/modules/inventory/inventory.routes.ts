import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db/index.js';
import { assertWarehousePermission, authenticate, authorizeRoles } from '../../middleware/auth.js';
import { ConflictError, NotFoundError, sendSuccess, ValidationError } from '../../utils/errors.js';
import { applyStockMovement, convertQuantity } from './inventory.service.js';
import { createNotification, recordAudit } from '../audit/audit.service.js';

const router = Router();
router.use(authenticate);

router.get('/items', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const type = String(req.query.type || '').trim();
    const params: unknown[] = [];
    const where: string[] = [];

    if (search) {
      params.push(`%${search}%`);
      where.push(`(i.sku ILIKE $${params.length} OR i.name ILIKE $${params.length} OR i.barcode ILIKE $${params.length})`);
    }
    if (type) {
      params.push(type);
      where.push(`i.item_type = $${params.length}`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const result = await query(
      `SELECT i.*, u.code AS unit_code, u.name AS unit_name,
              COALESCE(SUM(ib.quantity_on_hand), 0)::float AS total_on_hand,
              COALESCE(SUM(ib.quantity_reserved), 0)::float AS total_reserved
       FROM items i
       JOIN units u ON u.id = i.base_unit_id
       LEFT JOIN inventory_balances ib ON ib.item_id = i.id
       ${whereSql}
       GROUP BY i.id, u.code, u.name
       ORDER BY i.sku ASC`,
      params
    );
    return sendSuccess(res, result.rows);
  } catch (err) {
    next(err);
  }
});

router.get('/units', async (_req, res, next) => {
  try {
    const result = await query(`SELECT * FROM units ORDER BY category, code`);
    return sendSuccess(res, result.rows);
  } catch (err) {
    next(err);
  }
});

router.get('/warehouses', async (_req, res, next) => {
  try {
    const warehouses = await query(
      `SELECT w.*, p.name AS plant_name, p.code AS plant_code,
              COALESCE(SUM(ib.quantity_on_hand), 0)::float AS used_units
       FROM warehouses w
       JOIN plants p ON p.id = w.plant_id
       LEFT JOIN inventory_balances ib ON ib.warehouse_id = w.id
       GROUP BY w.id, p.name, p.code
       ORDER BY w.code`
    );
    const bins = await query(`SELECT * FROM bins ORDER BY code`);
    return sendSuccess(res, { warehouses: warehouses.rows, bins: bins.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/balances', async (req, res, next) => {
  try {
    const warehouseId = String(req.query.warehouseId || '').trim();
    const itemId = String(req.query.itemId || '').trim();
    const params: unknown[] = [];
    const where: string[] = [];

    if (warehouseId) {
      params.push(warehouseId);
      where.push(`ib.warehouse_id = $${params.length}`);
    }
    if (itemId) {
      params.push(itemId);
      where.push(`ib.item_id = $${params.length}`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const result = await query(
      `SELECT ib.id, ib.item_id, i.sku, i.name AS item_name, i.item_type, i.reorder_point::float,
              u.code AS unit_code, ib.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
              ib.bin_id, b.code AS bin_code, ib.batch_id, pb.batch_number, pb.quality_status,
              ib.quantity_on_hand::float, ib.quantity_reserved::float,
              (ib.quantity_on_hand - ib.quantity_reserved)::float AS quantity_available,
              ib.updated_at
       FROM inventory_balances ib
       JOIN items i ON i.id = ib.item_id
       JOIN units u ON u.id = i.base_unit_id
       JOIN warehouses w ON w.id = ib.warehouse_id
       JOIN bins b ON b.id = ib.bin_id
       LEFT JOIN production_batches pb ON pb.id = ib.batch_id
       ${whereSql}
       ORDER BY i.sku, w.code, b.code`,
      params
    );
    return sendSuccess(res, result.rows);
  } catch (err) {
    next(err);
  }
});

router.get('/ledger', async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit || 50), 200);
    const offset = Math.max(Number(req.query.offset || 0), 0);
    const movementType = String(req.query.movementType || '').trim();
    const params: unknown[] = [];
    const where: string[] = [];

    if (movementType) {
      params.push(movementType);
      where.push(`sl.movement_type = $${params.length}`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    params.push(limit, offset);

    const rows = await query(
      `SELECT sl.*, i.sku, i.name AS item_name, w.code AS warehouse_code, b.code AS bin_code,
              u.code AS unit_code, usr.full_name AS performed_by_name
       FROM stock_ledger sl
       JOIN items i ON i.id = sl.item_id
       JOIN warehouses w ON w.id = sl.warehouse_id
       JOIN bins b ON b.id = sl.bin_id
       JOIN units u ON u.id = sl.unit_id
       JOIN users usr ON usr.id = sl.performed_by
       ${whereSql}
       ORDER BY sl.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    return sendSuccess(res, rows.rows, 200, { limit, offset });
  } catch (err) {
    next(err);
  }
});

router.get('/receipts', async (_req, res, next) => {
  try {
    const receipts = await query(
      `SELECT gr.*, po.po_number, w.code AS warehouse_code, u.full_name AS received_by_name
       FROM goods_receipts gr
       JOIN purchase_orders po ON po.id = gr.po_id
       JOIN warehouses w ON w.id = gr.warehouse_id
       JOIN users u ON u.id = gr.received_by
       ORDER BY gr.received_at DESC`
    );
    return sendSuccess(res, receipts.rows);
  } catch (err) {
    next(err);
  }
});

const receiptSchema = z.object({
  poId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  idempotencyKey: z.string().min(4).max(128),
  notes: z.string().optional(),
  lines: z
    .array(
      z.object({
        poLineId: z.string().uuid(),
        binId: z.string().uuid(),
        quantityReceived: z.number().positive(),
      })
    )
    .min(1),
});

router.post(
  '/receipts',
  authorizeRoles('warehouse_operator', 'procurement_officer', 'executive'),
  async (req, res, next) => {
    try {
      const body = receiptSchema.parse(req.body);
      await assertWarehousePermission(req.user!, body.warehouseId, 'write');

      const result = await withTransaction(async (client) => {
        const existingGr = await client.query<{ id: string; gr_number: string }>(
          `SELECT id, gr_number FROM goods_receipts WHERE idempotency_key = $1`,
          [body.idempotencyKey]
        );
        if (existingGr.rows[0]) {
          return { ...existingGr.rows[0], deduplicated: true };
        }

        const poRes = await client.query<{ id: string; po_number: string; status: string }>(
          `SELECT id, po_number, status FROM purchase_orders WHERE id = $1 FOR UPDATE`,
          [body.poId]
        );
        const po = poRes.rows[0];
        if (!po) throw new NotFoundError('Purchase order not found');
        if (!['approved', 'sent', 'accepted', 'partially_received'].includes(po.status)) {
          throw new ConflictError(`Purchase order ${po.po_number} is in status '${po.status}' and cannot receive goods`);
        }

        const grNumber = `GR-${Date.now().toString().slice(-6)}`;
        const grRes = await client.query<{ id: string }>(
          `INSERT INTO goods_receipts (gr_number, po_id, warehouse_id, received_by, idempotency_key, notes)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [grNumber, body.poId, body.warehouseId, req.user!.id, body.idempotencyKey, body.notes || null]
        );
        const grId = grRes.rows[0].id;

        for (const line of body.lines) {
          const poLineRes = await client.query<{
            id: string;
            item_id: string;
            quantity: string;
            received_quantity: string;
            unit_id: string;
          }>(
            `SELECT id, item_id, quantity::text, received_quantity::text, unit_id
             FROM purchase_order_lines WHERE id = $1 AND po_id = $2 FOR UPDATE`,
            [line.poLineId, body.poId]
          );
          const poLine = poLineRes.rows[0];
          if (!poLine) throw new NotFoundError(`PO line ${line.poLineId} not found`);

          const remaining = Number(poLine.quantity) - Number(poLine.received_quantity);
          if (line.quantityReceived > remaining) {
            throw new ConflictError(
              `Over-receipt prevented: trying to receive ${line.quantityReceived}, remaining is ${remaining}`
            );
          }

          await client.query(
            `UPDATE purchase_order_lines SET received_quantity = received_quantity + $2 WHERE id = $1`,
            [poLine.id, line.quantityReceived]
          );

          await client.query(
            `INSERT INTO goods_receipt_lines (gr_id, po_line_id, item_id, bin_id, quantity_received, unit_id)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [grId, poLine.id, poLine.item_id, line.binId, line.quantityReceived, poLine.unit_id]
          );

          await applyStockMovement(
            {
              itemId: poLine.item_id,
              warehouseId: body.warehouseId,
              binId: line.binId,
              movementType: 'RECEIPT',
              quantityDelta: line.quantityReceived,
              unitId: poLine.unit_id,
              referenceType: 'goods_receipt',
              referenceId: grId,
              reason: `Goods receipt ${grNumber} against ${po.po_number}`,
              performedBy: req.user!.id,
              idempotencyKey: `${body.idempotencyKey}-${poLine.id}`,
            },
            client
          );
        }

        const allLines = await client.query<{ quantity: string; received_quantity: string }>(
          `SELECT quantity::text, received_quantity::text FROM purchase_order_lines WHERE po_id = $1`,
          [body.poId]
        );
        const fullyReceived = allLines.rows.every(
          (l) => Number(l.received_quantity) >= Number(l.quantity)
        );
        const nextPoStatus = fullyReceived ? 'received' : 'partially_received';

        await client.query(
          `UPDATE purchase_orders SET status = $2, updated_at = NOW() WHERE id = $1`,
          [body.poId, nextPoStatus]
        );

        await recordAudit(
          {
            correlationId: res.locals.requestId,
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'GOODS_RECEIPT_POSTED',
            entityType: 'goods_receipt',
            entityId: grId,
            newValues: { grNumber, poNumber: po.po_number, nextPoStatus },
          },
          client
        );

        await createNotification(
          {
            targetRole: 'procurement_officer',
            title: `Goods Received: ${grNumber}`,
            message: `${po.po_number} updated to ${nextPoStatus}.`,
            severity: 'success',
            link: '/procurement',
          },
          client
        );

        return { id: grId, gr_number: grNumber, poStatus: nextPoStatus, deduplicated: false };
      });

      return sendSuccess(res, result, result.deduplicated ? 200 : 201);
    } catch (err) {
      next(err);
    }
  }
);

const transferSchema = z.object({
  itemId: z.string().uuid(),
  fromWarehouseId: z.string().uuid(),
  fromBinId: z.string().uuid(),
  toWarehouseId: z.string().uuid(),
  toBinId: z.string().uuid(),
  quantity: z.number().positive(),
  unitId: z.string().uuid(),
  reason: z.string().min(3),
});

router.post(
  '/transfers',
  authorizeRoles('warehouse_operator', 'executive'),
  async (req, res, next) => {
    try {
      const body = transferSchema.parse(req.body);
      await assertWarehousePermission(req.user!, body.fromWarehouseId, 'write');
      await assertWarehousePermission(req.user!, body.toWarehouseId, 'write');

      const result = await withTransaction(async (client) => {
        const outRes = await applyStockMovement(
          {
            itemId: body.itemId,
            warehouseId: body.fromWarehouseId,
            binId: body.fromBinId,
            movementType: 'TRANSFER_OUT',
            quantityDelta: -body.quantity,
            unitId: body.unitId,
            referenceType: 'stock_transfer',
            reason: body.reason,
            performedBy: req.user!.id,
          },
          client
        );

        const inRes = await applyStockMovement(
          {
            itemId: body.itemId,
            warehouseId: body.toWarehouseId,
            binId: body.toBinId,
            movementType: 'TRANSFER_IN',
            quantityDelta: body.quantity,
            unitId: body.unitId,
            referenceType: 'stock_transfer',
            reason: body.reason,
            performedBy: req.user!.id,
          },
          client
        );

        await recordAudit(
          {
            correlationId: res.locals.requestId,
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'STOCK_TRANSFER',
            entityType: 'inventory',
            entityId: body.itemId,
            newValues: body,
          },
          client
        );

        return { outLedger: outRes.ledgerNumber, inLedger: inRes.ledgerNumber };
      });

      return sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

const adjustmentSchema = z.object({
  itemId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  binId: z.string().uuid(),
  quantityDelta: z.number().refine((n) => n !== 0, 'Adjustment delta cannot be zero'),
  unitId: z.string().uuid(),
  reason: z.string().min(5, 'Audit reason required for stock adjustment'),
});

router.post(
  '/adjustments',
  authorizeRoles('warehouse_operator', 'executive'),
  async (req, res, next) => {
    try {
      const body = adjustmentSchema.parse(req.body);
      await assertWarehousePermission(req.user!, body.warehouseId, 'adjust');

      const result = await withTransaction(async (client) => {
        const resMove = await applyStockMovement(
          {
            itemId: body.itemId,
            warehouseId: body.warehouseId,
            binId: body.binId,
            movementType: 'ADJUSTMENT',
            quantityDelta: body.quantityDelta,
            unitId: body.unitId,
            referenceType: 'manual_adjustment',
            reason: body.reason,
            performedBy: req.user!.id,
          },
          client
        );

        await recordAudit(
          {
            correlationId: res.locals.requestId,
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'AUDITABLE_STOCK_ADJUSTMENT',
            entityType: 'inventory',
            entityId: body.itemId,
            newValues: { ...body, balanceAfter: resMove.balanceAfter },
          },
          client
        );

        return resMove;
      });

      return sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/scan/:code', async (req, res, next) => {
  try {
    const code = decodeURIComponent(req.params.code).trim();
    const itemRes = await query(
      `SELECT i.*, u.code AS unit_code,
              COALESCE(SUM(ib.quantity_on_hand), 0)::float AS total_on_hand,
              COALESCE(SUM(ib.quantity_reserved), 0)::float AS total_reserved
       FROM items i
       JOIN units u ON u.id = i.base_unit_id
       LEFT JOIN inventory_balances ib ON ib.item_id = i.id
       WHERE i.barcode = $1 OR i.sku = $1
       GROUP BY i.id, u.code`,
      [code]
    );
    if (itemRes.rows[0]) {
      return sendSuccess(res, { kind: 'item', record: itemRes.rows[0] });
    }

    const batchRes = await query(
      `SELECT pb.*, i.sku, i.name AS item_name, w.code AS warehouse_code, b.code AS bin_code
       FROM production_batches pb
       JOIN items i ON i.id = pb.item_id
       JOIN warehouses w ON w.id = pb.warehouse_id
       JOIN bins b ON b.id = pb.bin_id
       WHERE pb.batch_number = $1`,
      [code]
    );
    if (batchRes.rows[0]) {
      return sendSuccess(res, { kind: 'batch', record: batchRes.rows[0] });
    }

    throw new NotFoundError(`No item or batch matched barcode/QR '${code}'`);
  } catch (err) {
    next(err);
  }
});

router.post('/convert-unit', async (req, res, next) => {
  try {
    const body = z
      .object({
        quantity: z.number(),
        fromUnitId: z.string().uuid(),
        toUnitId: z.string().uuid(),
      })
      .parse(req.body);

    const converted = await withTransaction((client) =>
      convertQuantity(body.quantity, body.fromUnitId, body.toUnitId, client)
    );
    return sendSuccess(res, { quantity: body.quantity, converted });
  } catch (err) {
    next(err);
  }
});

router.get('/export.csv', async (_req, res, next) => {
  try {
    const rows = await query<{
      sku: string;
      item_name: string;
      warehouse_code: string;
      bin_code: string;
      quantity_on_hand: string;
      quantity_reserved: string;
      unit_code: string;
    }>(
      `SELECT i.sku, i.name AS item_name, w.code AS warehouse_code, b.code AS bin_code,
              ib.quantity_on_hand::text, ib.quantity_reserved::text, u.code AS unit_code
       FROM inventory_balances ib
       JOIN items i ON i.id = ib.item_id
       JOIN warehouses w ON w.id = ib.warehouse_id
       JOIN bins b ON b.id = ib.bin_id
       JOIN units u ON u.id = i.base_unit_id
       ORDER BY i.sku, w.code`
    );

    const header = 'SKU,ItemName,Warehouse,Bin,OnHand,Reserved,Unit\n';
    const csv =
      header +
      rows.rows
        .map(
          (r) =>
            `"${r.sku}","${r.item_name.replace(/"/g, '""')}","${r.warehouse_code}","${r.bin_code}",${r.quantity_on_hand},${r.quantity_reserved},"${r.unit_code}"`
        )
        .join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="supplysphere-inventory.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

export default router;
