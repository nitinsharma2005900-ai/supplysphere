import { Router } from 'express';
import { query } from '../../db/index.js';
import { authenticate } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/errors.js';

const router = Router();
router.use(authenticate);

router.get('/kpis', async (_req, res, next) => {
  try {
    const [poStats, woStats, invStats, qaStats, dispStats, lowStock] = await Promise.all([
      query<{ total_pos: number; open_pos: number; total_spend: number }>(
        `SELECT COUNT(*)::int AS total_pos,
                COUNT(*) FILTER (WHERE status IN ('pending_approval','approved','sent','accepted','partially_received'))::int AS open_pos,
                COALESCE(SUM(total_amount), 0)::float AS total_spend
         FROM purchase_orders WHERE status != 'cancelled'`
      ),
      query<{ total_wos: number; active_wos: number; completed_wos: number }>(
        `SELECT COUNT(*)::int AS total_wos,
                COUNT(*) FILTER (WHERE status IN ('planned','materials_reserved','released','in_progress'))::int AS active_wos,
                COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_wos
         FROM work_orders`
      ),
      query<{ total_sku: number; total_units: number; inventory_value: number }>(
        `SELECT COUNT(DISTINCT i.id)::int AS total_sku,
                COALESCE(SUM(ib.quantity_on_hand), 0)::float AS total_units,
                COALESCE(SUM(ib.quantity_on_hand * i.standard_cost), 0)::float AS inventory_value
         FROM items i
         LEFT JOIN inventory_balances ib ON ib.item_id = i.id`
      ),
      query<{ pending_qa: number; held_batches: number; released_batches: number }>(
        `SELECT COUNT(*) FILTER (WHERE quality_status = 'pending_inspection')::int AS pending_qa,
                COUNT(*) FILTER (WHERE quality_status IN ('held','rejected'))::int AS held_batches,
                COUNT(*) FILTER (WHERE quality_status IN ('passed','released'))::int AS released_batches
         FROM production_batches`
      ),
      query<{ total_dispatches: number }>(
        `SELECT COUNT(*)::int AS total_dispatches FROM dispatches`
      ),
      query(
        `SELECT i.id, i.sku, i.name, i.reorder_point::float, i.safety_stock::float,
                COALESCE(SUM(ib.quantity_on_hand - ib.quantity_reserved), 0)::float AS available_qty,
                u.code AS unit_code
         FROM items i
         JOIN units u ON u.id = i.base_unit_id
         LEFT JOIN inventory_balances ib ON ib.item_id = i.id
         GROUP BY i.id, u.code
         HAVING COALESCE(SUM(ib.quantity_on_hand - ib.quantity_reserved), 0) <= i.reorder_point
         ORDER BY available_qty ASC`
      ),
    ]);

    return sendSuccess(res, {
      procurement: poStats.rows[0],
      production: woStats.rows[0],
      inventory: invStats.rows[0],
      quality: qaStats.rows[0],
      dispatch: dispStats.rows[0],
      lowStockAlerts: lowStock.rows,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/notifications', async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT * FROM notifications
       WHERE user_id = $1 OR target_role = $2 OR (user_id IS NULL AND target_role IS NULL)
       ORDER BY created_at DESC LIMIT 30`,
      [req.user!.id, req.user!.role]
    );
    return sendSuccess(res, rows.rows);
  } catch (err) {
    next(err);
  }
});

router.patch('/notifications/:id/read', async (req, res, next) => {
  try {
    await query(`UPDATE notifications SET is_read = TRUE WHERE id = $1`, [req.params.id]);
    return sendSuccess(res, { read: true });
  } catch (err) {
    next(err);
  }
});

router.get('/audit-logs', async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit || 40), 200);
    const rows = await query(
      `SELECT al.*, u.full_name AS actor_name
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_id
       ORDER BY al.created_at DESC LIMIT $1`,
      [limit]
    );
    return sendSuccess(res, rows.rows);
  } catch (err) {
    next(err);
  }
});

router.get('/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return sendSuccess(res, { items: [], purchaseOrders: [], workOrders: [], batches: [] });
    const like = `%${q}%`;

    const [items, pos, wos, batches] = await Promise.all([
      query(`SELECT id, sku, name, item_type FROM items WHERE sku ILIKE $1 OR name ILIKE $1 LIMIT 5`, [like]),
      query(`SELECT id, po_number, status, total_amount::float FROM purchase_orders WHERE po_number ILIKE $1 LIMIT 5`, [like]),
      query(`SELECT id, wo_number, status, planned_quantity::float FROM work_orders WHERE wo_number ILIKE $1 LIMIT 5`, [like]),
      query(`SELECT id, batch_number, quality_status FROM production_batches WHERE batch_number ILIKE $1 LIMIT 5`, [like]),
    ]);

    return sendSuccess(res, {
      items: items.rows,
      purchaseOrders: pos.rows,
      workOrders: wos.rows,
      batches: batches.rows,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
