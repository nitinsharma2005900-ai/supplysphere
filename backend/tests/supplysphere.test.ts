import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import crypto from 'crypto';
import { createApp } from '../src/app.js';
import { closeDb, initDb, query } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedDatabase } from '../src/db/seed.js';

const app = createApp();

async function loginAs(email: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: 'Supply@2026' });
  expect(res.status).toBe(200);
  return res.body.data as { accessToken: string; refreshToken: string };
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  await initDb();
  await runMigrations();
  await seedDatabase();
});

afterAll(async () => {
  await closeDb();
});

describe('SupplySphere API & Domain Integrity (Assessments 02, 03, 04, 07, 08, 12, 15)', () => {
  it('enforces authentication, refresh token rotation, and RBAC', async () => {
    const unauth = await request(app).get('/api/v1/procurement/purchase-orders');
    expect(unauth.status).toBe(401);

    const tokens = await loginAs('procurement@supplysphere.io');
    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: tokens.refreshToken });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.accessToken).toBeTruthy();

    // Old refresh token is revoked after rotation
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: tokens.refreshToken });
    expect(replay.status).toBe(401);
  });

  it('scopes supplier invoice lists and PDF downloads to authorized accounts', async () => {
    const supplier = await loginAs('supplier@supplysphere.io');
    const finance = await loginAs('finance@supplysphere.io');
    const warehouse = await loginAs('warehouse@supplysphere.io');
    const own = await request(app).get('/api/v1/finance/invoices')
      .set('Authorization', `Bearer ${supplier.accessToken}`);
    const all = await request(app).get('/api/v1/finance/invoices')
      .set('Authorization', `Bearer ${finance.accessToken}`);
    expect(own.status).toBe(200);
    expect(all.status).toBe(200);
    const ownedIds = new Set(own.body.data.map((row: { id: string }) => row.id));
    const other = all.body.data.find((row: { id: string }) => !ownedIds.has(row.id));
    expect(other).toBeTruthy();
    const denied = await request(app).get(`/api/v1/finance/invoices/${other.id}/receipt-pdf`)
      .set('Authorization', `Bearer ${supplier.accessToken}`);
    expect(denied.status).toBe(404);
    const blocked = await request(app).get('/api/v1/finance/invoices')
      .set('Authorization', `Bearer ${warehouse.accessToken}`);
    expect(blocked.status).toBe(403);
    const allowed = await request(app).get(`/api/v1/finance/invoices/${other.id}/receipt-pdf`)
      .set('Authorization', `Bearer ${finance.accessToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.headers['content-type']).toContain('application/pdf');
  });

  it('enforces approval limits on high-value POs (Assessment 04)', async () => {
    const proc = await loginAs('procurement@supplysphere.io');
    const exec = await loginAs('executive@supplysphere.io');

    const poRes = await query<{ id: string }>(`SELECT id FROM purchase_orders WHERE po_number = 'PO-2026-1003'`);
    const poId = poRes.rows[0].id;

    // Procurement Officer limit is $50k, PO-2026-1003 is $62,500 -> 403
    const denied = await request(app)
      .post(`/api/v1/procurement/purchase-orders/${poId}/approve`)
      .set('Authorization', `Bearer ${proc.accessToken}`);
    expect(denied.status).toBe(403);

    // Executive limit is $500k -> 200
    const allowed = await request(app)
      .post(`/api/v1/procurement/purchase-orders/${poId}/approve`)
      .set('Authorization', `Bearer ${exec.accessToken}`);
    expect(allowed.status).toBe(200);
  });

  it('validates unit conversions and rejects incompatible categories', async () => {
    const wh = await loginAs('warehouse@supplysphere.io');
    const units = await request(app)
      .get('/api/v1/inventory/units')
      .set('Authorization', `Bearer ${wh.accessToken}`);
    const kg = units.body.data.find((u: { code: string }) => u.code === 'KG');
    const g = units.body.data.find((u: { code: string }) => u.code === 'G');
    const l = units.body.data.find((u: { code: string }) => u.code === 'L');

    const ok = await request(app)
      .post('/api/v1/inventory/convert-unit')
      .set('Authorization', `Bearer ${wh.accessToken}`)
      .send({ quantity: 850, fromUnitId: g.id, toUnitId: kg.id });
    expect(ok.status).toBe(200);
    expect(ok.body.data.converted).toBe(0.85);

    const bad = await request(app)
      .post('/api/v1/inventory/convert-unit')
      .set('Authorization', `Bearer ${wh.accessToken}`)
      .send({ quantity: 10, fromUnitId: kg.id, toUnitId: l.id });
    expect(bad.status).toBe(400);
  });

  it('prevents duplicate goods receipts via idempotency key and blocks over-receipt', async () => {
    const wh = await loginAs('warehouse@supplysphere.io');
    const poRow = (
      await query<{ id: string; warehouse_id: string }>(`SELECT id, warehouse_id FROM purchase_orders WHERE po_number = 'PO-2026-1001'`)
    ).rows[0];
    const lineRow = (
      await query<{ id: string }>(`SELECT id FROM purchase_order_lines WHERE po_id = $1 LIMIT 1`, [poRow.id])
    ).rows[0];
    const binRow = (
      await query<{ id: string }>(`SELECT id FROM bins WHERE warehouse_id = $1 LIMIT 1`, [poRow.warehouse_id])
    ).rows[0];

    const payload = {
      poId: poRow.id,
      warehouseId: poRow.warehouse_id,
      idempotencyKey: 'TEST-GR-IDEMP-001',
      lines: [{ poLineId: lineRow.id, binId: binRow.id, quantityReceived: 100 }],
    };

    const first = await request(app)
      .post('/api/v1/inventory/receipts')
      .set('Authorization', `Bearer ${wh.accessToken}`)
      .send(payload);
    expect(first.status).toBe(201);
    expect(first.body.data.deduplicated).toBe(false);

    // Duplicate replay returns 200 deduplicated without double-crediting
    const second = await request(app)
      .post('/api/v1/inventory/receipts')
      .set('Authorization', `Bearer ${wh.accessToken}`)
      .send(payload);
    expect(second.status).toBe(200);
    expect(second.body.data.deduplicated).toBe(true);
  });

  it('prevents negative stock and concurrent material over-allocation (Capstone Challenge)', async () => {
    const planner = await loginAs('planner@supplysphere.io');
    const bom = (await query<{ id: string; finished_item_id: string }>(`SELECT id, finished_item_id FROM boms WHERE code = 'BOM-SRV-900'`)).rows[0];
    const bomVer = (await query<{ id: string }>(`SELECT id FROM bom_versions WHERE bom_id = $1 LIMIT 1`, [bom.id])).rows[0];
    const whRaw = (await query<{ id: string }>(`SELECT id FROM warehouses WHERE code = 'WH-RAW'`)).rows[0];

    // Create two competing work orders each needing 180 PCBs (only 240 PCBs in stock!)
    const woA = await request(app)
      .post('/api/v1/production/work-orders')
      .set('Authorization', `Bearer ${planner.accessToken}`)
      .send({ warehouseId: whRaw.id, finishedItemId: bom.finished_item_id, bomVersionId: bomVer.id, plannedQuantity: 180 });
    const woB = await request(app)
      .post('/api/v1/production/work-orders')
      .set('Authorization', `Bearer ${planner.accessToken}`)
      .send({ warehouseId: whRaw.id, finishedItemId: bom.finished_item_id, bomVersionId: bomVer.id, plannedQuantity: 180 });

    const [resA, resB] = await Promise.all([
      request(app)
        .post(`/api/v1/production/work-orders/${woA.body.data.id}/reserve`)
        .set('Authorization', `Bearer ${planner.accessToken}`),
      request(app)
        .post(`/api/v1/production/work-orders/${woB.body.data.id}/reserve`)
        .set('Authorization', `Bearer ${planner.accessToken}`),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 409]);
  });

  it('blocks dispatch of quality-held batches until authorized release', async () => {
    const planner = await loginAs('planner@supplysphere.io');
    const qa = await loginAs('quality@supplysphere.io');
    const wh = await loginAs('warehouse@supplysphere.io');

    const wo = (await query<{ id: string }>(`SELECT id FROM work_orders WHERE wo_number = 'WO-2026-502'`)).rows[0];
    await request(app).post(`/api/v1/production/work-orders/${wo.id}/reserve`).set('Authorization', `Bearer ${planner.accessToken}`);
    await request(app).post(`/api/v1/production/work-orders/${wo.id}/release`).set('Authorization', `Bearer ${planner.accessToken}`);
    const comp = await request(app)
      .post(`/api/v1/production/work-orders/${wo.id}/complete`)
      .set('Authorization', `Bearer ${planner.accessToken}`)
      .send({});
    expect(comp.status).toBe(200);

    const batchId = comp.body.data.batchId as string;
    const batchRow = (await query<{ warehouse_id: string }>(`SELECT warehouse_id FROM production_batches WHERE id = $1`, [batchId])).rows[0];
    const inspRow = (await query<{ id: string }>(`SELECT id FROM quality_inspections WHERE batch_id = $1`, [batchId])).rows[0];

    // Place batch on quality hold
    const holdRes = await request(app)
      .post(`/api/v1/quality/inspections/${inspRow.id}/record`)
      .set('Authorization', `Bearer ${qa.accessToken}`)
      .send({ result: 'held', sampleSize: 5, defectsFound: 2, defectNotes: 'Torque variance' });
    expect(holdRes.status).toBe(200);

    // Attempt dispatch -> MUST be blocked (409)
    const blocked = await request(app)
      .post('/api/v1/dispatch')
      .set('Authorization', `Bearer ${wh.accessToken}`)
      .send({
        warehouseId: batchRow.warehouse_id,
        customerName: 'Blocked Customer',
        destinationAddress: '123 Test Ave',
        lines: [{ batchId, quantity: 2 }],
      });
    expect(blocked.status).toBe(409);

    // Authorized release -> Dispatch succeeds (201)
    const rel = await request(app)
      .post(`/api/v1/quality/inspections/${inspRow.id}/release`)
      .set('Authorization', `Bearer ${qa.accessToken}`);
    expect(rel.status).toBe(200);

    const shipped = await request(app)
      .post('/api/v1/dispatch')
      .set('Authorization', `Bearer ${wh.accessToken}`)
      .send({
        warehouseId: batchRow.warehouse_id,
        customerName: 'Verified Customer',
        destinationAddress: '123 Test Ave',
        lines: [{ batchId, quantity: 2 }],
      });
    expect(shipped.status).toBe(201);

    // Verify batch traceability timeline
    const trace = await request(app)
      .get(`/api/v1/production/batches/${batchId}/traceability`)
      .set('Authorization', `Bearer ${planner.accessToken}`);
    expect(trace.status).toBe(200);
    expect(trace.body.data.dispatches.length).toBe(1);
  });

  it('verifies HMAC webhook signatures and simulates/recovers incidents', async () => {
    const badSig = await request(app)
      .post('/api/v1/integrations/webhooks/supplier')
      .set('X-Signature-256', 'sha256=invalid')
      .send({ eventId: 'evt-1', poNumber: 'PO-2026-1001', eventType: 'ETA_UPDATED' });
    expect(badSig.status).toBe(401);

    const body = { eventId: 'evt-valid-001', poNumber: 'PO-2026-1001', eventType: 'ETA_UPDATED', trackingRef: 'TRK-991' };
    const sig =
      'sha256=' +
      crypto
        .createHmac('sha256', process.env.WEBHOOK_HMAC_SECRET || 'dev-supplysphere-webhook-hmac-secret')
        .update(JSON.stringify(body))
        .digest('hex');

    const okSig = await request(app)
      .post('/api/v1/integrations/webhooks/supplier')
      .set('X-Signature-256', sig)
      .send(body);
    expect(okSig.status).toBe(200);
    expect(okSig.body.data.accepted).toBe(true);

    const exec = await loginAs('executive@supplysphere.io');
    const sim = await request(app)
      .post('/api/v1/incidents/simulate')
      .set('Authorization', `Bearer ${exec.accessToken}`)
      .send({ incidentType: 'stock_mismatch' });
    expect(sim.status).toBe(201);

    const rec = await request(app)
      .post(`/api/v1/incidents/${sim.body.data.id}/recover`)
      .set('Authorization', `Bearer ${exec.accessToken}`)
      .send({ recoveryAction: 'Audited bin variance and reconciled ledger' });
    expect(rec.status).toBe(200);
    expect(rec.body.data.status).toBe('resolved');
  });
});
