import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { query, withTransaction } from '../../db/index.js';
import { authenticate, authorizeRoles } from '../../middleware/auth.js';
import { sendSuccess, UnauthorizedError, ValidationError } from '../../utils/errors.js';
import { enqueueJob } from '../jobs/jobQueue.js';
import { recordAudit } from '../audit/audit.service.js';

const router = Router();

function getWebhookSecret(): string {
  return process.env.WEBHOOK_HMAC_SECRET || 'dev-supplysphere-webhook-hmac-secret';
}

// HMAC-verified Supplier Webhook (Public endpoint authenticated via X-Signature-256)
router.post('/webhooks/supplier', async (req, res, next) => {
  try {
    const sig = req.headers['x-signature-256'] as string | undefined;
    const rawBody = JSON.stringify(req.body || {});
    const expected =
      'sha256=' + crypto.createHmac('sha256', getWebhookSecret()).update(rawBody).digest('hex');

    if (!sig || sig !== expected) {
      throw new UnauthorizedError('Invalid webhook HMAC signature');
    }

    const payload = z
      .object({
        eventId: z.string().min(4),
        poNumber: z.string(),
        eventType: z.enum(['SHIPMENT_DISPATCHED', 'ETA_UPDATED', 'ASN_CREATED']),
        eta: z.string().optional(),
        trackingRef: z.string().optional(),
      })
      .parse(req.body);

    const job = await enqueueJob('SUPPLIER_WEBHOOK', payload, `wh-${payload.eventId}`);
    if (!job.deduplicated && payload.poNumber) {
      await query(
        `UPDATE purchase_orders
         SET supplier_eta = COALESCE($2::date, supplier_eta),
             tracking_ref = COALESCE($3, tracking_ref),
             updated_at = NOW()
         WHERE po_number = $1`,
        [payload.poNumber, payload.eta || null, payload.trackingRef || null]
      );
    }

    return sendSuccess(res, {
      accepted: true,
      deduplicated: job.deduplicated,
      jobId: job.jobId,
    });
  } catch (err) {
    next(err);
  }
});

router.use(authenticate);

// Shipping Sandbox Rate Quote
router.post('/shipping-sandbox/quote', async (req, res, next) => {
  try {
    const body = z
      .object({
        destinationZip: z.string().min(3),
        weightKg: z.number().positive(),
        serviceLevel: z.enum(['standard', 'express', 'freight']).default('freight'),
      })
      .parse(req.body);

    const baseRate = body.serviceLevel === 'express' ? 4.8 : body.serviceLevel === 'freight' ? 2.1 : 1.4;
    const estimatedCost = Math.round((25 + body.weightKg * baseRate) * 100) / 100;
    const transitDays = body.serviceLevel === 'express' ? 1 : body.serviceLevel === 'freight' ? 3 : 5;

    return sendSuccess(res, {
      provider: 'SupplyFreight Sandbox v2',
      estimatedCostUsd: estimatedCost,
      transitDays,
      carrierCode: 'SFS-GROUND',
    });
  } catch (err) {
    next(err);
  }
});

// CSV / EDI-like Bulk Import with Strict Validation
router.post(
  '/import/items-csv',
  authorizeRoles('procurement_officer', 'warehouse_operator', 'executive'),
  async (req, res, next) => {
    try {
      const { csvText } = z.object({ csvText: z.string().min(5) }).parse(req.body);
      const lines = csvText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      if (lines.length < 2) {
        throw new ValidationError('CSV must include a header row and at least one data row');
      }

      const header = lines[0].toLowerCase().split(',').map((h) => h.trim());
      const requiredCols = ['sku', 'name', 'item_type', 'unit_code', 'standard_cost'];
      for (const col of requiredCols) {
        if (!header.includes(col)) {
          throw new ValidationError(`Missing required CSV column: ${col}`);
        }
      }

      const idx = (col: string) => header.indexOf(col);
      const errors: Array<{ row: number; message: string }> = [];
      const validRows: Array<{
        sku: string;
        name: string;
        itemType: string;
        unitCode: string;
        standardCost: number;
        reorderPoint: number;
      }> = [];

      const unitsRes = await query<{ id: string; code: string }>('SELECT id, code FROM units');
      const unitMap = new Map(unitsRes.rows.map((u) => [u.code.toUpperCase(), u.id]));

      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',').map((c) => c.trim());
        const sku = cols[idx('sku')];
        const name = cols[idx('name')];
        const itemType = cols[idx('item_type')];
        const unitCode = (cols[idx('unit_code')] || '').toUpperCase();
        const standardCost = Number(cols[idx('standard_cost')]);
        const reorderPoint = idx('reorder_point') >= 0 ? Number(cols[idx('reorder_point')] || 0) : 50;

        if (!sku || !name) {
          errors.push({ row: i + 1, message: 'SKU and name are required' });
          continue;
        }
        if (!['raw_material', 'component', 'finished_good', 'consumable'].includes(itemType)) {
          errors.push({ row: i + 1, message: `Invalid item_type '${itemType}'` });
          continue;
        }
        if (!unitMap.has(unitCode)) {
          errors.push({ row: i + 1, message: `Unknown unit_code '${unitCode}'` });
          continue;
        }
        if (Number.isNaN(standardCost) || standardCost < 0) {
          errors.push({ row: i + 1, message: 'standard_cost must be a non-negative number' });
          continue;
        }
        validRows.push({ sku, name, itemType, unitCode, standardCost, reorderPoint });
      }

      if (errors.length > 0) {
        throw new ValidationError('CSV validation failed; no rows were imported', { errors });
      }

      await withTransaction(async (client) => {
        for (const r of validRows) {
          await client.query(
            `INSERT INTO items (sku, name, item_type, base_unit_id, reorder_point, standard_cost, barcode)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (sku) DO UPDATE SET name = EXCLUDED.name, standard_cost = EXCLUDED.standard_cost`,
            [r.sku, r.name, r.itemType, unitMap.get(r.unitCode), r.reorderPoint, r.standardCost, `SS-${r.sku}`]
          );
        }
        await recordAudit(
          {
            correlationId: res.locals.requestId,
            actorId: req.user!.id,
            actorRole: req.user!.role,
            action: 'CSV_ITEMS_IMPORTED',
            entityType: 'item',
            newValues: { count: validRows.length },
          },
          client
        );
      });

      return sendSuccess(res, { importedCount: validRows.length });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
