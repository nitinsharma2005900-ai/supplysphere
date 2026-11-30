import { Router } from 'express';
import { z } from 'zod';
import PDFDocument from 'pdfkit';
import { query, withTransaction } from '../../db/index.js';
import { authenticate, authorizeRoles } from '../../middleware/auth.js';
import { ConflictError, NotFoundError, sendSuccess } from '../../utils/errors.js';
import { applyStockMovement } from '../inventory/inventory.service.js';
import { recordAudit } from '../audit/audit.service.js';

const router = Router();
router.use(authenticate);

router.get('/', async (_req, res, next) => {
  try {
    const dispatches = await query(
      `SELECT d.*, w.code AS warehouse_code, u.full_name AS dispatched_by_name
       FROM dispatches d
       JOIN warehouses w ON w.id = d.warehouse_id
       JOIN users u ON u.id = d.dispatched_by
       ORDER BY d.created_at DESC`
    );
    const lines = await query(
      `SELECT dl.*, pb.batch_number, pb.quality_status, i.sku, i.name AS item_name, un.code AS unit_code
       FROM dispatch_lines dl
       JOIN production_batches pb ON pb.id = dl.batch_id
       JOIN items i ON i.id = dl.item_id
       JOIN units un ON un.id = dl.unit_id`
    );
    const lineMap = new Map<string, unknown[]>();
    for (const l of lines.rows as Array<{ dispatch_id: string }>) {
      const arr = lineMap.get(l.dispatch_id) || [];
      arr.push(l);
      lineMap.set(l.dispatch_id, arr);
    }
    const data = (dispatches.rows as Array<{ id: string }>).map((d) => ({
      ...d,
      lines: lineMap.get(d.id) || [],
    }));
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
});

const createDispatchSchema = z.object({
  warehouseId: z.string().uuid(),
  customerName: z.string().min(2).max(160),
  destinationAddress: z.string().min(5),
  carrier: z.string().default('SupplyFreight Sandbox'),
  lines: z
    .array(
      z.object({
        batchId: z.string().uuid(),
        quantity: z.number().positive(),
      })
    )
    .min(1),
});

router.post(
  '/',
  authorizeRoles('warehouse_operator', 'procurement_officer', 'executive'),
  async (req, res, next) => {
    try {
      const body = createDispatchSchema.parse(req.body);
      const result = await withTransaction(async (client) => {
        const dispatchNumber = `DSP-${Date.now().toString().slice(-6)}`;
        const trackingNumber = `TRK-SF-${Math.floor(10000000 + Math.random() * 90000000)}`;
        const labelUrl = `/api/v1/dispatch/placeholder/pdf`;

        const dispRes = await client.query<{ id: string }>(
          `INSERT INTO dispatches (
             dispatch_number, warehouse_id, customer_name, destination_address,
             carrier, tracking_number, shipping_label_url, status, dispatched_by, dispatched_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'shipped', $8, NOW()) RETURNING id`,
          [
            dispatchNumber,
            body.warehouseId,
            body.customerName,
            body.destinationAddress,
            body.carrier,
            trackingNumber,
            labelUrl,
            req.user!.id,
          ]
        );
        const dispatchId = dispRes.rows[0].id;

        for (const l of body.lines) {
          const batchRes = await client.query<{
            id: string;
            batch_number: string;
            item_id: string;
            warehouse_id: string;
            bin_id: string;
            unit_id: string;
            quality_status: string;
          }>(
            `SELECT id, batch_number, item_id, warehouse_id, bin_id, unit_id, quality_status
             FROM production_batches WHERE id = $1 FOR UPDATE`,
            [l.batchId]
          );
          const batch = batchRes.rows[0];
          if (!batch) throw new NotFoundError('Production batch not found');

          if (!['passed', 'released'].includes(batch.quality_status)) {
            throw new ConflictError(
              `Dispatch blocked: Batch ${batch.batch_number} has quality status '${batch.quality_status}'. Only 'passed' or 'released' batches can be dispatched.`
            );
          }

          await applyStockMovement(
            {
              itemId: batch.item_id,
              warehouseId: batch.warehouse_id,
              binId: batch.bin_id,
              batchId: batch.id,
              movementType: 'DISPATCH',
              quantityDelta: -l.quantity,
              unitId: batch.unit_id,
              referenceType: 'dispatch',
              referenceId: dispatchId,
              reason: `Dispatched to ${body.customerName} (${dispatchNumber})`,
              performedBy: req.user!.id,
            },
            client
          );

          await client.query(
            `INSERT INTO dispatch_lines (dispatch_id, batch_id, item_id, bin_id, quantity, unit_id)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [dispatchId, batch.id, batch.item_id, batch.bin_id, l.quantity, batch.unit_id]
          );
        }

        await client.query(
          `UPDATE dispatches SET shipping_label_url = $2 WHERE id = $1`,
          [dispatchId, `/api/v1/dispatch/${dispatchId}/pdf`]
        );

        await recordAudit(
          {
            correlationId: res.locals.requestId,
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'DISPATCH_SHIPPED',
            entityType: 'dispatch',
            entityId: dispatchId,
            newValues: { dispatchNumber, trackingNumber, customerName: body.customerName },
          },
          client
        );

        return { id: dispatchId, dispatch_number: dispatchNumber, tracking_number: trackingNumber, status: 'shipped' };
      });

      return sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id/deliver',
  authorizeRoles('warehouse_operator', 'procurement_officer', 'executive'),
  async (req, res, next) => {
    try {
      const updated = await query(
        `UPDATE dispatches SET status = 'delivered' WHERE id = $1 RETURNING *`,
        [req.params.id]
      );
      if (!updated.rows[0]) throw new NotFoundError('Dispatch not found');
      return sendSuccess(res, updated.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/:id/pdf', async (req, res, next) => {
  try {
    const dispRes = await query<{
      dispatch_number: string;
      customer_name: string;
      destination_address: string;
      carrier: string;
      tracking_number: string;
      status: string;
      created_at: string;
    }>(`SELECT * FROM dispatches WHERE id = $1`, [req.params.id]);
    const disp = dispRes.rows[0];
    if (!disp) throw new NotFoundError('Dispatch not found');

    const lines = await query<{ sku: string; item_name: string; batch_number: string; quantity: string }>(
      `SELECT i.sku, i.name AS item_name, pb.batch_number, dl.quantity::text
       FROM dispatch_lines dl
       JOIN items i ON i.id = dl.item_id
       JOIN production_batches pb ON pb.id = dl.batch_id
       WHERE dl.dispatch_id = $1`,
      [req.params.id]
    );

    const doc = new PDFDocument({ margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${disp.dispatch_number}.pdf"`);
    doc.pipe(res);

    doc.fontSize(20).fillColor('#0F766E').text('SupplySphere Dispatch Manifest');
    doc.moveDown(0.5);
    doc.fontSize(11).fillColor('#111827').text(`Dispatch #: ${disp.dispatch_number}`);
    doc.text(`Tracking #: ${disp.tracking_number}`);
    doc.text(`Carrier: ${disp.carrier}`);
    doc.text(`Customer: ${disp.customer_name}`);
    doc.text(`Destination: ${disp.destination_address}`);
    doc.moveDown();
    doc.fontSize(12).text('Shipped Batches:', { underline: true });
    for (const l of lines.rows) {
      doc.fontSize(10).text(`${l.sku} | ${l.item_name} — Batch ${l.batch_number} — Qty: ${l.quantity}`);
    }
    doc.end();
  } catch (err) {
    next(err);
  }
});

export default router;
