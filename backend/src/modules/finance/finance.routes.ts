import { Router } from 'express';
import { z } from 'zod';
import PDFDocument from 'pdfkit';
import { query, withTransaction } from '../../db/index.js';
import { authenticate, authorizeRoles } from '../../middleware/auth.js';
import { ConflictError, ForbiddenError, NotFoundError, sendSuccess } from '../../utils/errors.js';
import { recordAudit } from '../audit/audit.service.js';

const router = Router();
router.use(authenticate);

router.get('/invoices', authorizeRoles('supplier', 'finance_officer', 'procurement_officer', 'executive'), async (req, res, next) => {
  try {
    const params: unknown[] = [];
    let whereSql = '';
    if (req.user!.role === 'supplier') {
      if (!req.user!.supplierId) throw new ForbiddenError('Supplier account is not linked to a supplier');
      params.push(req.user!.supplierId);
      whereSql = `WHERE inv.supplier_id = $1`;
    }

    const invoices = await query(
      `SELECT inv.*, po.po_number, s.name AS supplier_name, s.code AS supplier_code
       FROM invoices inv
       JOIN purchase_orders po ON po.id = inv.po_id
       JOIN suppliers s ON s.id = inv.supplier_id
       ${whereSql}
       ORDER BY inv.created_at DESC`,
      params
    );
    return sendSuccess(res, invoices.rows);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/invoices',
  authorizeRoles('supplier', 'finance_officer', 'procurement_officer', 'executive'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          poId: z.string().uuid(),
          amount: z.number().positive(),
          dueDate: z.string().min(8),
          notes: z.string().optional(),
        })
        .parse(req.body);

      const poRes = await query<{ id: string; supplier_id: string }>(
        `SELECT id, supplier_id FROM purchase_orders WHERE id = $1`,
        [body.poId]
      );
      const po = poRes.rows[0];
      if (!po) throw new NotFoundError('Purchase order not found');
      if (req.user!.role === 'supplier' && po.supplier_id !== req.user!.supplierId) {
        throw new ForbiddenError('Cannot submit invoice for another supplier PO');
      }

      const invNumber = `INV-${Date.now().toString().slice(-6)}`;
      const inserted = await query(
        `INSERT INTO invoices (invoice_number, po_id, supplier_id, amount, due_date, notes)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [invNumber, po.id, po.supplier_id, body.amount, body.dueDate, body.notes || null]
      );
      return sendSuccess(res, inserted.rows[0], 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/invoices/:id/verify',
  authorizeRoles('finance_officer', 'executive'),
  async (req, res, next) => {
    try {
      const invRes = await query<{ id: string; status: string }>(
        `SELECT id, status FROM invoices WHERE id = $1`,
        [req.params.id]
      );
      const inv = invRes.rows[0];
      if (!inv) throw new NotFoundError('Invoice not found');
      if (inv.status !== 'submitted') {
        throw new ConflictError(`Invoice is already '${inv.status}'`);
      }

      await query(`UPDATE invoices SET status = 'verified', verified_by = $2 WHERE id = $1`, [
        inv.id,
        req.user!.id,
      ]);
      return sendSuccess(res, { id: inv.id, status: 'verified' });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/invoices/:id/pay',
  authorizeRoles('finance_officer', 'executive'),
  async (req, res, next) => {
    try {
      const result = await withTransaction(async (client) => {
        const invRes = await client.query<{
          id: string;
          invoice_number: string;
          amount: string;
          status: string;
        }>(`SELECT id, invoice_number, amount::text, status FROM invoices WHERE id = $1 FOR UPDATE`, [
          req.params.id,
        ]);
        const inv = invRes.rows[0];
        if (!inv) throw new NotFoundError('Invoice not found');
        if (!['verified', 'approved'].includes(inv.status)) {
          throw new ConflictError('Invoice must be verified before payment');
        }
        const amount = Number(inv.amount);
        if (amount > req.user!.approvalLimit) {
          throw new ForbiddenError(
            `Payment amount ($${amount.toLocaleString()}) exceeds your approval limit ($${req.user!.approvalLimit.toLocaleString()})`
          );
        }

        const txRef = `TXN-ACH-${Date.now().toString().slice(-8)}`;
        await client.query(
          `INSERT INTO payment_transactions (transaction_ref, invoice_id, amount, method, status, processed_by)
           VALUES ($1, $2, $3, 'ACH_SIMULATED', 'completed', $4)`,
          [txRef, inv.id, amount, req.user!.id]
        );
        await client.query(
          `UPDATE invoices SET status = 'paid', paid_by = $2, paid_at = NOW(), transaction_ref = $3 WHERE id = $1`,
          [inv.id, req.user!.id, txRef]
        );

        await recordAudit(
          {
            correlationId: res.locals.requestId,
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'INVOICE_PAID_SIMULATED',
            entityType: 'invoice',
            entityId: inv.id,
            newValues: { invoiceNumber: inv.invoice_number, amount, txRef },
          },
          client
        );

        return { id: inv.id, status: 'paid', transactionRef: txRef };
      });

      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/summary', authorizeRoles('finance_officer', 'executive', 'procurement_officer'), async (_req, res, next) => {
  try {
    const invSummary = await query(
      `SELECT status, COUNT(*)::int AS count, COALESCE(SUM(amount), 0)::float AS total
       FROM invoices GROUP BY status`
    );
    const payments = await query(
      `SELECT pt.*, inv.invoice_number, s.name AS supplier_name
       FROM payment_transactions pt
       JOIN invoices inv ON inv.id = pt.invoice_id
       JOIN suppliers s ON s.id = inv.supplier_id
       ORDER BY pt.processed_at DESC LIMIT 20`
    );
    const spendBySupplier = await query(
      `SELECT s.name, COALESCE(SUM(po.total_amount), 0)::float AS spend
       FROM suppliers s
       LEFT JOIN purchase_orders po ON po.supplier_id = s.id AND po.status != 'cancelled'
       GROUP BY s.id, s.name ORDER BY spend DESC`
    );
    return sendSuccess(res, {
      invoiceSummary: invSummary.rows,
      recentPayments: payments.rows,
      spendBySupplier: spendBySupplier.rows,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/invoices/:id/receipt-pdf', authorizeRoles('supplier', 'finance_officer', 'procurement_officer', 'executive'), async (req, res, next) => {
  try {
    const invRes = await query<{
      invoice_number: string;
      po_number: string;
      supplier_id: string;
      supplier_name: string;
      amount: string;
      currency: string;
      status: string;
      due_date: string;
      paid_at: string | null;
      transaction_ref: string | null;
    }>(
      `SELECT inv.invoice_number, po.po_number, inv.supplier_id, s.name AS supplier_name, inv.amount::text,
              inv.currency, inv.status, inv.due_date::text, inv.paid_at::text, inv.transaction_ref
       FROM invoices inv
       JOIN purchase_orders po ON po.id = inv.po_id
       JOIN suppliers s ON s.id = inv.supplier_id
       WHERE inv.id = $1`,
      [req.params.id]
    );
    const inv = invRes.rows[0];
    if (!inv) throw new NotFoundError('Invoice not found');
    if (req.user!.role === 'supplier' && (!req.user!.supplierId || req.user!.supplierId !== inv.supplier_id)) {
      throw new NotFoundError('Invoice not found');
    }

    const doc = new PDFDocument({ margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${inv.invoice_number}-receipt.pdf"`);
    doc.pipe(res);

    doc.fontSize(20).fillColor('#0F766E').text(inv.status === 'paid' ? 'SupplySphere Finance — Simulated Payment Receipt' : 'SupplySphere Finance — Invoice Statement (Unpaid)');
    doc.moveDown(0.5);
    doc.fontSize(11).fillColor('#111827').text(`Invoice #: ${inv.invoice_number}`);
    doc.text(`Purchase Order #: ${inv.po_number}`);
    doc.text(`Supplier: ${inv.supplier_name}`);
    doc.text(`Amount: ${inv.currency} $${Number(inv.amount).toLocaleString()}`);
    doc.text(`Status: ${inv.status.toUpperCase()}`);
    doc.text(`Due Date: ${String(inv.due_date).slice(0, 10)}`);
    if (inv.transaction_ref) doc.text(`Transaction Ref: ${inv.transaction_ref}`);
    if (inv.paid_at) doc.text(`Settled At: ${new Date(inv.paid_at).toISOString()}`);
    doc.end();
  } catch (err) {
    next(err);
  }
});

export default router;
