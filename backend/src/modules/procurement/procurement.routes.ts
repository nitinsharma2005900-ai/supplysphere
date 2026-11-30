import { Router } from 'express';
import { z } from 'zod';
import PDFDocument from 'pdfkit';
import { query, withTransaction } from '../../db/index.js';
import { authenticate, authorizeRoles } from '../../middleware/auth.js';
import { ConflictError, ForbiddenError, NotFoundError, sendSuccess } from '../../utils/errors.js';
import { createNotification, recordAudit } from '../audit/audit.service.js';

const router = Router();
router.use(authenticate);

// Suppliers
router.get('/suppliers', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const params: unknown[] = [];
    let whereSql = '';

    if (req.user!.role === 'supplier' && req.user!.supplierId) {
      params.push(req.user!.supplierId);
      whereSql = `WHERE s.id = $1`;
    } else if (search) {
      params.push(`%${search}%`);
      whereSql = `WHERE (s.name ILIKE $1 OR s.code ILIKE $1 OR s.category ILIKE $1)`;
    }

    const result = await query(
      `SELECT s.*,
              COUNT(DISTINCT po.id)::int AS total_orders,
              COALESCE(SUM(po.total_amount), 0)::float AS total_spend
       FROM suppliers s
       LEFT JOIN purchase_orders po ON po.supplier_id = s.id
       ${whereSql}
       GROUP BY s.id
       ORDER BY s.rating DESC, s.name ASC`,
      params
    );
    return sendSuccess(res, result.rows);
  } catch (err) {
    next(err);
  }
});

const createSupplierSchema = z.object({
  name: z.string().min(2).max(160),
  contactName: z.string().min(2).max(120),
  contactEmail: z.string().email(),
  phone: z.string().optional(),
  address: z.string().optional(),
  category: z.string().default('Raw Materials'),
  leadTimeDays: z.number().int().min(1).default(7),
});

router.post(
  '/suppliers',
  authorizeRoles('procurement_officer', 'executive'),
  async (req, res, next) => {
    try {
      const body = createSupplierSchema.parse(req.body);
      const code = `SUP-${Math.floor(100 + Math.random() * 900)}`;
      const resSup = await query(
        `INSERT INTO suppliers (code, name, contact_name, contact_email, phone, address, category, lead_time_days, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active') RETURNING *`,
        [
          code,
          body.name,
          body.contactName,
          body.contactEmail,
          body.phone || null,
          body.address || null,
          body.category,
          body.leadTimeDays,
        ]
      );
      await recordAudit({
        correlationId: res.locals.requestId,
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'SUPPLIER_CREATED',
        entityType: 'supplier',
        entityId: (resSup.rows[0] as { id: string }).id,
        newValues: body,
      });
      return sendSuccess(res, resSup.rows[0], 201);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/suppliers/:id/status',
  authorizeRoles('procurement_officer', 'executive'),
  async (req, res, next) => {
    try {
      const { status } = z.object({ status: z.enum(['active', 'pending', 'suspended']) }).parse(req.body);
      const updated = await query(
        `UPDATE suppliers SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
        [req.params.id, status]
      );
      if (!updated.rows[0]) throw new NotFoundError('Supplier not found');
      return sendSuccess(res, updated.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

// Purchase Requisitions
router.get('/requisitions', async (_req, res, next) => {
  try {
    const reqs = await query(
      `SELECT pr.*, u.full_name AS requested_by_name, p.code AS plant_code
       FROM purchase_requisitions pr
       JOIN users u ON u.id = pr.requested_by
       JOIN plants p ON p.id = pr.plant_id
       ORDER BY pr.created_at DESC`
    );
    const lines = await query(
      `SELECT prl.*, i.sku, i.name AS item_name, un.code AS unit_code
       FROM purchase_requisition_lines prl
       JOIN items i ON i.id = prl.item_id
       JOIN units un ON un.id = prl.unit_id`
    );
    const lineMap = new Map<string, unknown[]>();
    for (const l of lines.rows as Array<{ requisition_id: string }>) {
      const arr = lineMap.get(l.requisition_id) || [];
      arr.push(l);
      lineMap.set(l.requisition_id, arr);
    }
    const data = (reqs.rows as Array<{ id: string }>).map((r) => ({
      ...r,
      lines: lineMap.get(r.id) || [],
    }));
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
});

const createReqSchema = z.object({
  plantId: z.string().uuid().optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  neededBy: z.string().min(8),
  notes: z.string().optional(),
  lines: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        quantity: z.number().positive(),
        unitId: z.string().uuid(),
        estimatedUnitCost: z.number().nonnegative().default(0),
      })
    )
    .min(1),
});

router.post(
  '/requisitions',
  authorizeRoles('procurement_officer', 'production_planner', 'warehouse_operator', 'executive'),
  async (req, res, next) => {
    try {
      const body = createReqSchema.parse(req.body);
      const plantId =
        body.plantId ||
        req.user!.plantId ||
        ((await query<{ id: string }>('SELECT id FROM plants LIMIT 1')).rows[0]?.id);
      if (!plantId) throw new NotFoundError('No plant found');

      const result = await withTransaction(async (client) => {
        const reqNumber = `PR-${Date.now().toString().slice(-6)}`;
        const prRes = await client.query<{ id: string }>(
          `INSERT INTO purchase_requisitions (req_number, plant_id, requested_by, status, priority, needed_by, notes)
           VALUES ($1, $2, $3, 'pending', $4, $5, $6) RETURNING id`,
          [reqNumber, plantId, req.user!.id, body.priority, body.neededBy, body.notes || null]
        );
        const prId = prRes.rows[0].id;

        for (const l of body.lines) {
          await client.query(
            `INSERT INTO purchase_requisition_lines (requisition_id, item_id, quantity, unit_id, estimated_unit_cost)
             VALUES ($1, $2, $3, $4, $5)`,
            [prId, l.itemId, l.quantity, l.unitId, l.estimatedUnitCost]
          );
        }
        return { id: prId, req_number: reqNumber };
      });
      return sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/quotations', async (_req, res, next) => {
  try {
    const quotes = await query(
      `SELECT sq.*, s.name AS supplier_name, s.code AS supplier_code, pr.req_number
       FROM supplier_quotations sq
       JOIN suppliers s ON s.id = sq.supplier_id
       LEFT JOIN purchase_requisitions pr ON pr.id = sq.requisition_id
       ORDER BY sq.created_at DESC`
    );
    return sendSuccess(res, quotes.rows);
  } catch (err) {
    next(err);
  }
});

// Purchase Orders
router.get('/purchase-orders', async (req, res, next) => {
  try {
    const status = String(req.query.status || '').trim();
    const params: unknown[] = [];
    const where: string[] = [];

    if (req.user!.role === 'supplier') {
      if (!req.user!.supplierId) throw new ForbiddenError('Supplier profile not linked');
      params.push(req.user!.supplierId);
      where.push(`po.supplier_id = $${params.length}`);
      where.push(`po.status IN ('sent', 'accepted', 'partially_received', 'received')`);
    }
    if (status) {
      params.push(status);
      where.push(`po.status = $${params.length}`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const pos = await query(
      `SELECT po.*, s.name AS supplier_name, s.code AS supplier_code,
              w.code AS warehouse_code, w.name AS warehouse_name,
              u.full_name AS created_by_name, app.full_name AS approved_by_name
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       JOIN warehouses w ON w.id = po.warehouse_id
       JOIN users u ON u.id = po.created_by
       LEFT JOIN users app ON app.id = po.approved_by
       ${whereSql}
       ORDER BY po.created_at DESC`,
      params
    );

    const lines = await query(
      `SELECT pol.*, i.sku, i.name AS item_name, un.code AS unit_code
       FROM purchase_order_lines pol
       JOIN items i ON i.id = pol.item_id
       JOIN units un ON un.id = pol.unit_id`
    );
    const lineMap = new Map<string, unknown[]>();
    for (const l of lines.rows as Array<{ po_id: string }>) {
      const arr = lineMap.get(l.po_id) || [];
      arr.push(l);
      lineMap.set(l.po_id, arr);
    }

    const data = (pos.rows as Array<{ id: string }>).map((p) => ({
      ...p,
      lines: lineMap.get(p.id) || [],
    }));
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
});

const createPoSchema = z.object({
  supplierId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  requisitionId: z.string().uuid().optional(),
  expectedDelivery: z.string().optional(),
  notes: z.string().optional(),
  lines: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        quantity: z.number().positive(),
        unitId: z.string().uuid(),
        unitPrice: z.number().nonnegative(),
      })
    )
    .min(1),
});

router.post(
  '/purchase-orders',
  authorizeRoles('procurement_officer', 'executive'),
  async (req, res, next) => {
    try {
      const body = createPoSchema.parse(req.body);
      const totalAmount = body.lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);

      const result = await withTransaction(async (client) => {
        const whRes = await client.query<{ plant_id: string }>(
          `SELECT plant_id FROM warehouses WHERE id = $1`,
          [body.warehouseId]
        );
        const wh = whRes.rows[0];
        if (!wh) throw new NotFoundError('Warehouse not found');

        const poNumber = `PO-${Date.now().toString().slice(-6)}`;
        const initialStatus = totalAmount <= req.user!.approvalLimit ? 'approved' : 'pending_approval';
        const approvedBy = initialStatus === 'approved' ? req.user!.id : null;

        const poRes = await client.query<{ id: string }>(
          `INSERT INTO purchase_orders (
             po_number, supplier_id, plant_id, warehouse_id, requisition_id,
             created_by, approved_by, status, total_amount, expected_delivery, notes
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
          [
            poNumber,
            body.supplierId,
            wh.plant_id,
            body.warehouseId,
            body.requisitionId || null,
            req.user!.id,
            approvedBy,
            initialStatus,
            totalAmount,
            body.expectedDelivery || null,
            body.notes || null,
          ]
        );
        const poId = poRes.rows[0].id;

        for (const l of body.lines) {
          await client.query(
            `INSERT INTO purchase_order_lines (po_id, item_id, quantity, unit_id, unit_price, line_total)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [poId, l.itemId, l.quantity, l.unitId, l.unitPrice, l.quantity * l.unitPrice]
          );
        }

        if (initialStatus === 'pending_approval') {
          await createNotification(
            {
              targetRole: 'finance_officer',
              title: `PO Approval Required: ${poNumber}`,
              message: `PO ${poNumber} ($${totalAmount.toLocaleString()}) exceeds creator approval limit and needs Finance/Executive sign-off.`,
              severity: 'warning',
              link: '/finance',
            },
            client
          );
        }

        await recordAudit(
          {
            correlationId: res.locals.requestId,
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'PURCHASE_ORDER_CREATED',
            entityType: 'purchase_order',
            entityId: poId,
            newValues: { poNumber, totalAmount, status: initialStatus },
          },
          client
        );

        return { id: poId, po_number: poNumber, status: initialStatus, total_amount: totalAmount };
      });

      return sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/purchase-orders/:id/approve',
  authorizeRoles('procurement_officer', 'finance_officer', 'executive'),
  async (req, res, next) => {
    try {
      const poRes = await query<{ id: string; po_number: string; total_amount: string; status: string }>(
        `SELECT id, po_number, total_amount::text, status FROM purchase_orders WHERE id = $1`,
        [req.params.id]
      );
      const po = poRes.rows[0];
      if (!po) throw new NotFoundError('Purchase order not found');
      if (!['draft', 'pending_approval'].includes(po.status)) {
        throw new ConflictError(`PO ${po.po_number} is already '${po.status}'`);
      }

      const amount = Number(po.total_amount);
      if (amount > req.user!.approvalLimit) {
        throw new ForbiddenError(
          `Approval limit exceeded: PO amount ($${amount.toLocaleString()}) exceeds your authorized limit ($${req.user!.approvalLimit.toLocaleString()})`
        );
      }

      await query(
        `UPDATE purchase_orders SET status = 'approved', approved_by = $2, updated_at = NOW() WHERE id = $1`,
        [po.id, req.user!.id]
      );

      await recordAudit({
        correlationId: res.locals.requestId,
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'PURCHASE_ORDER_APPROVED',
        entityType: 'purchase_order',
        entityId: po.id,
        newValues: { poNumber: po.po_number, amount },
      });

      return sendSuccess(res, { id: po.id, status: 'approved' });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/purchase-orders/:id/send',
  authorizeRoles('procurement_officer', 'executive'),
  async (req, res, next) => {
    try {
      const poRes = await query<{ id: string; po_number: string; status: string }>(
        `SELECT id, po_number, status FROM purchase_orders WHERE id = $1`,
        [req.params.id]
      );
      const po = poRes.rows[0];
      if (!po) throw new NotFoundError('Purchase order not found');
      if (po.status !== 'approved') {
        throw new ConflictError('Only approved purchase orders can be sent to supplier');
      }

      await query(`UPDATE purchase_orders SET status = 'sent', updated_at = NOW() WHERE id = $1`, [po.id]);
      await createNotification({
        targetRole: 'supplier',
        title: `New Purchase Order: ${po.po_number}`,
        message: `Purchase order ${po.po_number} has been dispatched to your supplier portal.`,
        severity: 'info',
        link: '/supplier',
      });
      return sendSuccess(res, { id: po.id, status: 'sent' });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/purchase-orders/:id/supplier-accept',
  authorizeRoles('supplier', 'executive'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          supplierEta: z.string().optional(),
          trackingRef: z.string().optional(),
        })
        .parse(req.body || {});

      const poRes = await query<{ id: string; po_number: string; supplier_id: string; status: string }>(
        `SELECT id, po_number, supplier_id, status FROM purchase_orders WHERE id = $1`,
        [req.params.id]
      );
      const po = poRes.rows[0];
      if (!po) throw new NotFoundError('Purchase order not found');
      if (req.user!.role === 'supplier' && po.supplier_id !== req.user!.supplierId) {
        throw new ForbiddenError('Cannot accept a purchase order assigned to another supplier');
      }
      if (po.status !== 'sent') {
        throw new ConflictError(`PO ${po.po_number} must be in 'sent' status to accept`);
      }

      await query(
        `UPDATE purchase_orders
         SET status = 'accepted', supplier_accepted_at = NOW(), supplier_eta = $2, tracking_ref = $3, updated_at = NOW()
         WHERE id = $1`,
        [po.id, body.supplierEta || null, body.trackingRef || null]
      );

      await createNotification({
        targetRole: 'warehouse_operator',
        title: `Inbound Delivery Scheduled: ${po.po_number}`,
        message: `Supplier accepted ${po.po_number}${body.supplierEta ? ` (ETA: ${body.supplierEta})` : ''}.`,
        severity: 'info',
        link: '/warehouse',
      });

      return sendSuccess(res, { id: po.id, status: 'accepted' });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/purchase-orders/:id/pdf', async (req, res, next) => {
  try {
    const poRes = await query<{
      po_number: string;
      status: string;
      total_amount: string;
      currency: string;
      supplier_name: string;
      warehouse_name: string;
      created_at: string;
    }>(
      `SELECT po.po_number, po.status, po.total_amount::text, po.currency,
              s.name AS supplier_name, w.name AS warehouse_name, po.created_at
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       JOIN warehouses w ON w.id = po.warehouse_id
       WHERE po.id = $1`,
      [req.params.id]
    );
    const po = poRes.rows[0];
    if (!po) throw new NotFoundError('Purchase order not found');

    const linesRes = await query<{
      sku: string;
      item_name: string;
      quantity: string;
      unit_code: string;
      unit_price: string;
      line_total: string;
    }>(
      `SELECT i.sku, i.name AS item_name, pol.quantity::text, u.code AS unit_code,
              pol.unit_price::text, pol.line_total::text
       FROM purchase_order_lines pol
       JOIN items i ON i.id = pol.item_id
       JOIN units u ON u.id = pol.unit_id
       WHERE pol.po_id = $1`,
      [req.params.id]
    );

    const doc = new PDFDocument({ margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${po.po_number}.pdf"`);
    doc.pipe(res);

    doc.fontSize(20).fillColor('#0F766E').text('SupplySphere Enterprise ERP', { align: 'left' });
    doc.fontSize(12).fillColor('#1F2937').text(`Purchase Order: ${po.po_number}`, { align: 'right' });
    doc.moveDown();
    doc.fontSize(10).text(`Supplier: ${po.supplier_name}`);
    doc.text(`Destination Warehouse: ${po.warehouse_name}`);
    doc.text(`Status: ${po.status.toUpperCase()}`);
    doc.text(`Issued: ${new Date(po.created_at).toISOString().slice(0, 10)}`);
    doc.moveDown();

    doc.fontSize(11).text('Order Lines:', { underline: true });
    doc.moveDown(0.5);
    for (const line of linesRes.rows) {
      doc
        .fontSize(10)
        .text(
          `${line.sku} | ${line.item_name} — ${line.quantity} ${line.unit_code} @ $${line.unit_price} = $${line.line_total}`
        );
    }
    doc.moveDown();
    doc.fontSize(12).text(`Total Amount: ${po.currency} $${Number(po.total_amount).toLocaleString()}`, {
      align: 'right',
    });
    doc.end();
  } catch (err) {
    next(err);
  }
});

export default router;
