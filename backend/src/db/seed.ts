import bcrypt from 'bcryptjs';
import { query, initDb } from './index.js';
import { runMigrations } from './migrate.js';

export async function seedDatabase(): Promise<{ seeded: boolean }> {
  await initDb();
  await runMigrations();

  const existingUsers = await query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
  if (Number(existingUsers.rows[0]?.count || 0) > 0) {
    // Ensure procurement_officer has read+write (but not adjust) warehouse permissions on existing DBs
    const procUser = await query<{ id: string }>(`SELECT id FROM users WHERE role = 'procurement_officer' LIMIT 1`);
    const whs = await query<{ id: string }>(`SELECT id FROM warehouses WHERE code IN ('WH-RAW', 'WH-FG', 'WH-QUAR')`);
    if (procUser.rows[0]) {
      for (const w of whs.rows) {
        await query(
          `INSERT INTO user_warehouse_permissions (user_id, warehouse_id, can_read, can_write, can_adjust)
           VALUES ($1, $2, true, true, false) ON CONFLICT (user_id, warehouse_id) DO NOTHING`,
          [procUser.rows[0].id, w.id]
        );
      }
    }
    return { seeded: false };
  }

  const passwordHash = await bcrypt.hash('Supply@2026', 10);

  // 1. Plants
  const plantWest = (
    await query<{ id: string }>(
      `INSERT INTO plants (code, name, location, timezone)
       VALUES ('PLT-WEST', 'Austin Precision Manufacturing', 'Austin, TX', 'America/Chicago')
       RETURNING id`
    )
  ).rows[0].id;

  const plantEast = (
    await query<{ id: string }>(
      `INSERT INTO plants (code, name, location, timezone)
       VALUES ('PLT-EAST', 'Columbus Assembly Hub', 'Columbus, OH', 'America/New_York')
       RETURNING id`
    )
  ).rows[0].id;

  // 2. Departments
  const deptProc = (
    await query<{ id: string }>(
      `INSERT INTO departments (plant_id, code, name) VALUES ($1, 'PROC', 'Global Procurement') RETURNING id`,
      [plantWest]
    )
  ).rows[0].id;
  const deptWhse = (
    await query<{ id: string }>(
      `INSERT INTO departments (plant_id, code, name) VALUES ($1, 'WHSE', 'Warehouse & Logistics') RETURNING id`,
      [plantWest]
    )
  ).rows[0].id;
  const deptProd = (
    await query<{ id: string }>(
      `INSERT INTO departments (plant_id, code, name) VALUES ($1, 'PROD', 'Production Planning') RETURNING id`,
      [plantWest]
    )
  ).rows[0].id;
  const deptQual = (
    await query<{ id: string }>(
      `INSERT INTO departments (plant_id, code, name) VALUES ($1, 'QUAL', 'Quality Assurance') RETURNING id`,
      [plantWest]
    )
  ).rows[0].id;

  // 3. Suppliers
  const supApex = (
    await query<{ id: string }>(
      `INSERT INTO suppliers (code, name, contact_name, contact_email, phone, address, category, rating, on_time_rate, defect_rate, lead_time_days, status)
       VALUES ('SUP-001', 'Apex Alloys Corp', 'Elena Vance', 'supplier@supplysphere.io', '+1-512-555-0142', '480 Industrial Pkwy, Houston, TX', 'Metals & Alloys', 4.80, 96.40, 0.85, 5, 'active')
       RETURNING id`
    )
  ).rows[0].id;

  const supNova = (
    await query<{ id: string }>(
      `INSERT INTO suppliers (code, name, contact_name, contact_email, phone, address, category, rating, on_time_rate, defect_rate, lead_time_days, status)
       VALUES ('SUP-002', 'NovaTech Semiconductors', 'Marcus Chen', 'orders@novatech-semi.example', '+1-408-555-0199', '1200 Silicon Way, San Jose, CA', 'Electronics', 4.65, 92.10, 1.35, 8, 'active')
       RETURNING id`
    )
  ).rows[0].id;

  const supMeridian = (
    await query<{ id: string }>(
      `INSERT INTO suppliers (code, name, contact_name, contact_email, phone, address, category, rating, on_time_rate, defect_rate, lead_time_days, status)
       VALUES ('SUP-003', 'Meridian Polymers Ltd', 'Sofia Patel', 'sales@meridian-poly.example', '+1-614-555-0177', '90 Resin Blvd, Cleveland, OH', 'Polymers & Packaging', 4.30, 88.50, 2.10, 6, 'active')
       RETURNING id`
    )
  ).rows[0].id;

  // 4. Users (All 6 mandatory roles + Executive)
  const userProc = (
    await query<{ id: string }>(
      `INSERT INTO users (email, password_hash, full_name, role, plant_id, department_id, approval_limit)
       VALUES ('procurement@supplysphere.io', $1, 'Aria Montgomery', 'procurement_officer', $2, $3, 50000) RETURNING id`,
      [passwordHash, plantWest, deptProc]
    )
  ).rows[0].id;

  await query(
    `INSERT INTO users (email, password_hash, full_name, role, supplier_id, approval_limit)
     VALUES ('supplier@supplysphere.io', $1, 'Elena Vance (Apex Alloys)', 'supplier', $2, 0)`,
    [passwordHash, supApex]
  );

  const userWhse = (
    await query<{ id: string }>(
      `INSERT INTO users (email, password_hash, full_name, role, plant_id, department_id, approval_limit)
       VALUES ('warehouse@supplysphere.io', $1, 'Devon Brooks', 'warehouse_operator', $2, $3, 5000) RETURNING id`,
      [passwordHash, plantWest, deptWhse]
    )
  ).rows[0].id;

  const userPlan = (
    await query<{ id: string }>(
      `INSERT INTO users (email, password_hash, full_name, role, plant_id, department_id, approval_limit)
       VALUES ('planner@supplysphere.io', $1, 'Nadia Kowalski', 'production_planner', $2, $3, 25000) RETURNING id`,
      [passwordHash, plantWest, deptProd]
    )
  ).rows[0].id;

  const userQual = (
    await query<{ id: string }>(
      `INSERT INTO users (email, password_hash, full_name, role, plant_id, department_id, approval_limit)
       VALUES ('quality@supplysphere.io', $1, 'Dr. Julian Mercer', 'quality_inspector', $2, $3, 10000) RETURNING id`,
      [passwordHash, plantWest, deptQual]
    )
  ).rows[0].id;

  const userFin = (
    await query<{ id: string }>(
      `INSERT INTO users (email, password_hash, full_name, role, plant_id, approval_limit)
       VALUES ('finance@supplysphere.io', $1, 'Claire Sterling', 'finance_officer', $2, 150000) RETURNING id`,
      [passwordHash, plantWest]
    )
  ).rows[0].id;

  const userExec = (
    await query<{ id: string }>(
      `INSERT INTO users (email, password_hash, full_name, role, plant_id, approval_limit)
       VALUES ('executive@supplysphere.io', $1, 'Victor Thorne', 'executive', $2, 500000) RETURNING id`,
      [passwordHash, plantWest]
    )
  ).rows[0].id;

  // 5. Units
  const unitKg = (await query<{ id: string }>(`INSERT INTO units (code, name, category, base_unit_code, conversion_factor) VALUES ('KG', 'Kilogram', 'weight', 'KG', 1) RETURNING id`)).rows[0].id;
  const unitG = (await query<{ id: string }>(`INSERT INTO units (code, name, category, base_unit_code, conversion_factor) VALUES ('G', 'Gram', 'weight', 'KG', 0.001) RETURNING id`)).rows[0].id;
  const unitEa = (await query<{ id: string }>(`INSERT INTO units (code, name, category, base_unit_code, conversion_factor) VALUES ('EA', 'Each', 'count', 'EA', 1) RETURNING id`)).rows[0].id;
  await query(`INSERT INTO units (code, name, category, base_unit_code, conversion_factor) VALUES ('BOX', 'Box of 12', 'count', 'EA', 12)`);
  const unitL = (await query<{ id: string }>(`INSERT INTO units (code, name, category, base_unit_code, conversion_factor) VALUES ('L', 'Liter', 'volume', 'L', 1) RETURNING id`)).rows[0].id;

  // 6. Warehouses & Bins
  const whRaw = (
    await query<{ id: string }>(
      `INSERT INTO warehouses (plant_id, code, name, warehouse_type, capacity_units, address)
       VALUES ($1, 'WH-RAW', 'Austin Raw Materials Hub', 'raw_material', 25000, 'Bay 1-4, Austin TX') RETURNING id`,
      [plantWest]
    )
  ).rows[0].id;

  const whFg = (
    await query<{ id: string }>(
      `INSERT INTO warehouses (plant_id, code, name, warehouse_type, capacity_units, address)
       VALUES ($1, 'WH-FG', 'Austin Finished Goods Vault', 'finished_goods', 15000, 'Bay 5-8, Austin TX') RETURNING id`,
      [plantWest]
    )
  ).rows[0].id;

  const whQuar = (
    await query<{ id: string }>(
      `INSERT INTO warehouses (plant_id, code, name, warehouse_type, capacity_units, address)
       VALUES ($1, 'WH-QUAR', 'QA Quarantine & Hold Zone', 'quarantine', 5000, 'Isolation Wing B, Austin TX') RETURNING id`,
      [plantWest]
    )
  ).rows[0].id;

  await query(
    `INSERT INTO warehouses (plant_id, code, name, warehouse_type, capacity_units, address)
     VALUES ($1, 'WH-COL', 'Columbus Distribution Center', 'general', 20000, 'Columbus OH')`,
    [plantEast]
  );

  // Warehouse permissions
  for (const whId of [whRaw, whFg, whQuar]) {
    await query(
      `INSERT INTO user_warehouse_permissions (user_id, warehouse_id, can_read, can_write, can_adjust)
       VALUES ($1, $2, true, true, true)`,
      [userWhse, whId]
    );
    await query(
      `INSERT INTO user_warehouse_permissions (user_id, warehouse_id, can_read, can_write, can_adjust)
       VALUES ($1, $2, true, true, false)`,
      [userPlan, whId]
    );
    await query(
      `INSERT INTO user_warehouse_permissions (user_id, warehouse_id, can_read, can_write, can_adjust)
       VALUES ($1, $2, true, true, false)`,
      [userProc, whId]
    );
  }

  const binR1 = (await query<{ id: string }>(`INSERT INTO bins (warehouse_id, code, zone, aisle, capacity_units) VALUES ($1, 'R-A01', 'Zone-A', 'Aisle-1', 5000) RETURNING id`, [whRaw])).rows[0].id;
  const binR2 = (await query<{ id: string }>(`INSERT INTO bins (warehouse_id, code, zone, aisle, capacity_units) VALUES ($1, 'R-B02', 'Zone-B', 'Aisle-2', 5000) RETURNING id`, [whRaw])).rows[0].id;
  const binFg1 = (await query<{ id: string }>(`INSERT INTO bins (warehouse_id, code, zone, aisle, capacity_units) VALUES ($1, 'FG-01', 'Zone-F', 'Aisle-1', 4000) RETURNING id`, [whFg])).rows[0].id;
  await query(`INSERT INTO bins (warehouse_id, code, zone, aisle, capacity_units, is_quarantine) VALUES ($1, 'Q-01', 'Quarantine', 'Q-Aisle', 2000, true)`, [whQuar]);

  // 7. Items
  const itemSteel = (
    await query<{ id: string }>(
      `INSERT INTO items (sku, name, description, item_type, base_unit_id, reorder_point, safety_stock, standard_cost, lead_time_days, barcode)
       VALUES ('RM-STL-316', 'Stainless Steel 316L Sheet', 'Marine-grade 316L rolled alloy sheet', 'raw_material', $1, 500, 200, 14.50, 5, 'SS-8901001') RETURNING id`,
      [unitKg]
    )
  ).rows[0].id;

  const itemCopper = (
    await query<{ id: string }>(
      `INSERT INTO items (sku, name, description, item_type, base_unit_id, reorder_point, safety_stock, standard_cost, lead_time_days, barcode)
       VALUES ('RM-COP-99', 'Electrolytic Copper Coil', 'High-conductivity copper winding stock', 'raw_material', $1, 300, 120, 22.00, 6, 'SS-8901002') RETURNING id`,
      [unitKg]
    )
  ).rows[0].id;

  const itemPcb = (
    await query<{ id: string }>(
      `INSERT INTO items (sku, name, description, item_type, base_unit_id, reorder_point, safety_stock, standard_cost, lead_time_days, barcode)
       VALUES ('CMP-PCB-V4', 'Industrial Controller PCB v4', '4-layer thermal-rated logic board', 'component', $1, 150, 60, 48.00, 8, 'SS-8902001') RETURNING id`,
      [unitEa]
    )
  ).rows[0].id;

  const itemResin = (
    await query<{ id: string }>(
      `INSERT INTO items (sku, name, description, item_type, base_unit_id, reorder_point, safety_stock, standard_cost, lead_time_days, barcode)
       VALUES ('RM-POLY-HD', 'Thermal Shield Polymer Resin', 'High-temp insulating polymer compound', 'raw_material', $1, 200, 80, 9.75, 4, 'SS-8901003') RETURNING id`,
      [unitL]
    )
  ).rows[0].id;

  const itemServo = (
    await query<{ id: string }>(
      `INSERT INTO items (sku, name, description, item_type, base_unit_id, reorder_point, safety_stock, standard_cost, lead_time_days, barcode)
       VALUES ('FG-SRV-900', 'ApexDrive Servo Actuator S900', 'Precision industrial servo actuator assembly', 'finished_good', $1, 40, 15, 340.00, 3, 'SS-8909001') RETURNING id`,
      [unitEa]
    )
  ).rows[0].id;

  const itemValve = (
    await query<{ id: string }>(
      `INSERT INTO items (sku, name, description, item_type, base_unit_id, reorder_point, safety_stock, standard_cost, lead_time_days, barcode)
       VALUES ('FG-VLV-450', 'CryoFlow Precision Valve V450', 'Automated stainless cryo control valve', 'finished_good', $1, 25, 10, 520.00, 4, 'SS-8909002') RETURNING id`,
      [unitEa]
    )
  ).rows[0].id;

  // 8. Initial Inventory & Stock Ledger
  const seedBalances = [
    { item: itemSteel, wh: whRaw, bin: binR1, qty: 1850, unit: unitKg, num: 'LED-2026-0001' },
    { item: itemCopper, wh: whRaw, bin: binR1, qty: 420, unit: unitKg, num: 'LED-2026-0002' },
    { item: itemPcb, wh: whRaw, bin: binR2, qty: 240, unit: unitEa, num: 'LED-2026-0003' },
    { item: itemResin, wh: whRaw, bin: binR2, qty: 165, unit: unitL, num: 'LED-2026-0004' }, // intentionally below reorder point (200) for MRP shortage/reorder demo
    { item: itemServo, wh: whFg, bin: binFg1, qty: 65, unit: unitEa, num: 'LED-2026-0005' },
  ];

  for (const b of seedBalances) {
    await query(
      `INSERT INTO inventory_balances (item_id, warehouse_id, bin_id, quantity_on_hand, quantity_reserved)
       VALUES ($1, $2, $3, $4, 0)`,
      [b.item, b.wh, b.bin, b.qty]
    );
    await query(
      `INSERT INTO stock_ledger (ledger_number, item_id, warehouse_id, bin_id, movement_type, quantity_delta, balance_after, unit_id, reference_type, reason, performed_by, idempotency_key)
       VALUES ($1, $2, $3, $4, 'RECEIPT', $5, $5, $6, 'opening_balance', 'Initial warehouse opening balance', $7, $8)`,
      [b.num, b.item, b.wh, b.bin, b.qty, b.unit, userWhse, `seed-${b.num}`]
    );
  }

  // 9. BOMs & BOM Versions
  const bomServo = (
    await query<{ id: string }>(
      `INSERT INTO boms (code, finished_item_id, name, created_by)
       VALUES ('BOM-SRV-900', $1, 'ApexDrive S900 Standard Assembly', $2) RETURNING id`,
      [itemServo, userPlan]
    )
  ).rows[0].id;

  const bomVerServo = (
    await query<{ id: string }>(
      `INSERT INTO bom_versions (bom_id, version_number, status, yield_quantity, yield_unit_id, notes, approved_by)
       VALUES ($1, 1, 'active', 1, $2, 'Production release v1.0', $3) RETURNING id`,
      [bomServo, unitEa, userPlan]
    )
  ).rows[0].id;

  await query(
    `INSERT INTO bom_lines (bom_version_id, component_item_id, quantity_required, unit_id, scrap_factor_pct)
     VALUES
       ($1, $2, 4.5, $5, 2.0),
       ($1, $3, 850, $6, 1.5),
       ($1, $4, 1, $7, 0.0)`,
    [bomVerServo, itemSteel, itemCopper, itemPcb, unitKg, unitG, unitEa]
  );

  const bomValve = (
    await query<{ id: string }>(
      `INSERT INTO boms (code, finished_item_id, name, created_by)
       VALUES ('BOM-VLV-450', $1, 'CryoFlow V450 Valve Assembly', $2) RETURNING id`,
      [itemValve, userPlan]
    )
  ).rows[0].id;

  const bomVerValve = (
    await query<{ id: string }>(
      `INSERT INTO bom_versions (bom_id, version_number, status, yield_quantity, yield_unit_id, notes, approved_by)
       VALUES ($1, 1, 'active', 1, $2, 'Cryo-rated assembly v1.0', $3) RETURNING id`,
      [bomValve, unitEa, userPlan]
    )
  ).rows[0].id;

  await query(
    `INSERT INTO bom_lines (bom_version_id, component_item_id, quantity_required, unit_id, scrap_factor_pct)
     VALUES
       ($1, $2, 6.0, $4, 3.0),
       ($1, $3, 1.5, $5, 1.0)`,
    [bomVerValve, itemSteel, itemResin, unitKg, unitL]
  );

  // 10. Purchase Requisitions, Quotations & Purchase Orders
  const req1 = (
    await query<{ id: string }>(
      `INSERT INTO purchase_requisitions (req_number, plant_id, department_id, requested_by, status, priority, needed_by, notes)
       VALUES ('PR-2026-001', $1, $2, $3, 'approved', 'high', CURRENT_DATE + INTERVAL '7 days', 'Replenish copper & polymer resin before Q4 run')
       RETURNING id`,
      [plantWest, deptProd, userPlan]
    )
  ).rows[0].id;

  await query(
    `INSERT INTO purchase_requisition_lines (requisition_id, item_id, quantity, unit_id, estimated_unit_cost)
     VALUES ($1, $2, 500, $4, 22.00), ($1, $3, 300, $5, 9.75)`,
    [req1, itemCopper, itemResin, unitKg, unitL]
  );

  await query(
    `INSERT INTO supplier_quotations (quote_number, requisition_id, supplier_id, total_amount, valid_until, lead_time_days, status, notes)
     VALUES
       ('QT-2026-101', $1, $2, 13850.00, CURRENT_DATE + INTERVAL '14 days', 5, 'selected', 'Volume discount applied for 500kg+'),
       ('QT-2026-102', $1, $3, 14400.00, CURRENT_DATE + INTERVAL '14 days', 7, 'submitted', 'Standard lead time quote')`,
    [req1, supApex, supMeridian]
  );

  const po1 = (
    await query<{ id: string }>(
      `INSERT INTO purchase_orders (po_number, supplier_id, plant_id, warehouse_id, requisition_id, created_by, approved_by, status, total_amount, expected_delivery, supplier_accepted_at, supplier_eta, notes)
       VALUES ('PO-2026-1001', $1, $2, $3, $4, $5, $6, 'accepted', 11000.00, CURRENT_DATE + INTERVAL '5 days', NOW() - INTERVAL '1 day', CURRENT_DATE + INTERVAL '4 days', 'Priority alloy & copper shipment')
       RETURNING id`,
      [supApex, plantWest, whRaw, req1, userProc, userExec]
    )
  ).rows[0].id;

  await query(
    `INSERT INTO purchase_order_lines (po_id, item_id, quantity, received_quantity, unit_id, unit_price, line_total)
     VALUES ($1, $2, 500, 0, $3, 22.00, 11000.00)`,
    [po1, itemCopper, unitKg]
  );

  const po2 = (
    await query<{ id: string }>(
      `INSERT INTO purchase_orders (po_number, supplier_id, plant_id, warehouse_id, created_by, approved_by, status, total_amount, expected_delivery, notes)
       VALUES ('PO-2026-1002', $1, $2, $3, $4, $5, 'sent', 7200.00, CURRENT_DATE + INTERVAL '8 days', 'Controller PCB batch replenishment')
       RETURNING id`,
      [supNova, plantWest, whRaw, userProc, userProc]
    )
  ).rows[0].id;

  await query(
    `INSERT INTO purchase_order_lines (po_id, item_id, quantity, received_quantity, unit_id, unit_price, line_total)
     VALUES ($1, $2, 150, 0, $3, 48.00, 7200.00)`,
    [po2, itemPcb, unitEa]
  );

  const po3 = (
    await query<{ id: string }>(
      `INSERT INTO purchase_orders (po_number, supplier_id, plant_id, warehouse_id, created_by, status, total_amount, expected_delivery, notes)
       VALUES ('PO-2026-1003', $1, $2, $3, $4, 'pending_approval', 62500.00, CURRENT_DATE + INTERVAL '10 days', 'High-value Q4 steel reserve requiring Finance/Executive approval')
       RETURNING id`,
      [supApex, plantWest, whRaw, userProc]
    )
  ).rows[0].id;

  await query(
    `INSERT INTO purchase_order_lines (po_id, item_id, quantity, received_quantity, unit_id, unit_price, line_total)
     VALUES ($1, $2, 4310, 0, $3, 14.50, 62495.00)`,
    [po3, itemSteel, unitKg]
  );

  // 11. Work Orders, Production Batches & Quality Inspections
  const wo1 = (
    await query<{ id: string }>(
      `INSERT INTO work_orders (wo_number, plant_id, warehouse_id, finished_item_id, bom_version_id, planned_quantity, produced_quantity, unit_id, status, priority, scheduled_start, scheduled_end, created_by, released_by)
       VALUES ('WO-2026-501', $1, $2, $3, $4, 30, 30, $5, 'completed', 'high', NOW() - INTERVAL '3 days', NOW() - INTERVAL '1 day', $6, $6)
       RETURNING id`,
      [plantWest, whRaw, itemServo, bomVerServo, unitEa, userPlan]
    )
  ).rows[0].id;

  await query(
    `INSERT INTO work_orders (wo_number, plant_id, warehouse_id, finished_item_id, bom_version_id, planned_quantity, produced_quantity, unit_id, status, priority, scheduled_start, scheduled_end, created_by)
     VALUES ('WO-2026-502', $1, $2, $3, $4, 40, 0, $5, 'planned', 'normal', NOW() + INTERVAL '1 day', NOW() + INTERVAL '4 days', $6)`,
    [plantWest, whRaw, itemServo, bomVerServo, unitEa, userPlan]
  );

  const batch1 = (
    await query<{ id: string }>(
      `INSERT INTO production_batches (batch_number, source_type, work_order_id, item_id, warehouse_id, bin_id, quantity_produced, unit_id, quality_status, manufactured_at, created_by)
       VALUES ('BATCH-2026-9001', 'production', $1, $2, $3, $4, 30, $5, 'released', NOW() - INTERVAL '1 day', $6)
       RETURNING id`,
      [wo1, itemServo, whFg, binFg1, unitEa, userPlan]
    )
  ).rows[0].id;

  const batch2 = (
    await query<{ id: string }>(
      `INSERT INTO production_batches (batch_number, source_type, work_order_id, item_id, warehouse_id, bin_id, quantity_produced, unit_id, quality_status, manufactured_at, created_by)
       VALUES ('BATCH-2026-9002', 'production', $1, $2, $3, $4, 15, $5, 'pending_inspection', NOW() - INTERVAL '4 hours', $6)
       RETURNING id`,
      [wo1, itemServo, whFg, binFg1, unitEa, userPlan]
    )
  ).rows[0].id;

  const checklist1 = (
    await query<{ id: string }>(
      `INSERT INTO quality_checklists (name, item_type, criteria_json)
       VALUES ('Servo Actuator Final QA Checklist', 'finished_good', $1::jsonb) RETURNING id`,
      [JSON.stringify(['Torque calibration within +/- 0.5 Nm', 'Thermal soak 30 min pass', 'Controller firmware checksum verified', 'Housing seal IP67 pressure test'])]
    )
  ).rows[0].id;

  await query(
    `INSERT INTO quality_inspections (inspection_number, batch_id, work_order_id, checklist_id, inspector_id, status, sample_size, defects_found, defect_notes, inspected_at, released_by, released_at)
     VALUES
       ('QA-2026-001', $1, $3, $4, $5, 'released', 10, 0, 'All 10 sampled units passed ISO-9001 tolerances', NOW() - INTERVAL '20 hours', $5, NOW() - INTERVAL '19 hours'),
       ('QA-2026-002', $2, $3, $4, $5, 'pending', 5, 0, NULL, NULL, NULL, NULL)`,
    [batch1, batch2, wo1, checklist1, userQual]
  );

  // 12. Finance Invoices
  await query(
    `INSERT INTO invoices (invoice_number, po_id, supplier_id, amount, status, due_date, notes)
     VALUES ('INV-APX-8801', $1, $2, 11000.00, 'verified', CURRENT_DATE + INTERVAL '25 days', 'Matched to PO-2026-1001')`,
    [po1, supApex]
  );
  await query(
    `INSERT INTO invoices (invoice_number, po_id, supplier_id, amount, status, due_date, verified_by, paid_by, paid_at, transaction_ref, notes)
     VALUES ('INV-NOV-7740', $1, $2, 7200.00, 'paid', CURRENT_DATE - INTERVAL '2 days', $3, $3, NOW() - INTERVAL '3 days', 'TXN-ACH-20260041', 'Settled via simulated ACH')`,
    [po2, supNova, userFin]
  );

  // 13. Downtime, Notifications & Sample Incident
  await query(
    `INSERT INTO machine_downtime_logs (plant_id, line_name, reason, duration_minutes, started_at, resolved_at, reported_by)
     VALUES
       ($1, 'CNC-Line-A', 'Spindle bearing thermal alert', 42, NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days' + INTERVAL '42 minutes', $2),
       ($1, 'Assembly-Cell-2', 'Pneumatic feeder recalibration', 18, NOW() - INTERVAL '12 hours', NOW() - INTERVAL '12 hours' + INTERVAL '18 minutes', $2)`,
    [plantWest, userPlan]
  );

  await query(
    `INSERT INTO notifications (target_role, title, message, severity, link)
     VALUES
       ('procurement_officer', 'PO-2026-1003 Pending Approval', 'PO-2026-1003 ($62,495) exceeds standard procurement limit and requires Finance/Executive approval.', 'warning', '/procurement'),
       ('production_planner', 'Low Stock Alert: RM-POLY-HD', 'Thermal Shield Polymer Resin is at 165 L (below reorder point 200 L).', 'warning', '/planning'),
       ('quality_inspector', 'QA-2026-002 Awaiting Inspection', 'Batch BATCH-2026-9002 (15 units) is queued for quality inspection.', 'info', '/quality'),
       ('supplier', 'PO-2026-1002 Received', 'New purchase order PO-2026-1002 ($7,200) is awaiting supplier acceptance.', 'info', '/supplier')`
  );

  await query(
    `INSERT INTO audit_logs (correlation_id, actor_id, actor_role, action, entity_type, entity_id, new_values)
     VALUES ('seed-init', $1, 'executive', 'SYSTEM_SEEDED', 'system', 'supplysphere', '{"status":"initialized"}'::jsonb)`,
    [userExec]
  );

  await query(
    `INSERT INTO incident_records (incident_code, incident_type, severity, title, description, status, root_cause, recovery_action, triggered_by)
     VALUES ('INC-2026-001', 'supplier_delay', 'medium', 'NovaTech PCB Shipment Customs Hold', 'Initial PCB lot delayed 48h at port; safety stock buffer absorbed demand.', 'resolved', 'Carrier customs manifest mismatch', 'Activated secondary buffer and updated ETA on PO-2026-1002', $1)`,
    [userProc]
  );

  return { seeded: true };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('seed.ts')) {
  seedDatabase()
    .then((res) => {
      console.log('Seed complete:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
