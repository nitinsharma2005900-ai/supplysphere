-- =============================================================================
-- SupplySphere PostgreSQL Schema - Migration 001
-- Covers: Identity/RBAC, Suppliers, Procurement, Warehouses/Bins, Stock Ledger,
--         Goods Receipts, BOM & Versions, Work Orders, Reservations, Batches,
--         Quality Inspections, Dispatch, Finance, Audit, Jobs & Incidents.
-- =============================================================================

-- Using built-in PostgreSQL 13+ gen_random_uuid() (no extension required)

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(64) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 1. Organization & Industrial Authorization (Assessment 04)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS plants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  location VARCHAR(180) NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_id UUID NOT NULL REFERENCES plants(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  UNIQUE(plant_id, code)
);

CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  contact_name VARCHAR(120),
  contact_email VARCHAR(160) NOT NULL UNIQUE,
  phone VARCHAR(40),
  address TEXT,
  category VARCHAR(80) NOT NULL DEFAULT 'Raw Materials',
  rating NUMERIC(3,2) NOT NULL DEFAULT 4.50 CHECK (rating >= 0 AND rating <= 5),
  on_time_rate NUMERIC(5,2) NOT NULL DEFAULT 95.00 CHECK (on_time_rate >= 0 AND on_time_rate <= 100),
  defect_rate NUMERIC(5,2) NOT NULL DEFAULT 1.20 CHECK (defect_rate >= 0 AND defect_rate <= 100),
  lead_time_days INTEGER NOT NULL DEFAULT 7 CHECK (lead_time_days >= 0),
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'suspended')),
  webhook_url VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(160) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  role VARCHAR(40) NOT NULL CHECK (
    role IN (
      'procurement_officer',
      'supplier',
      'warehouse_operator',
      'production_planner',
      'quality_inspector',
      'finance_officer',
      'executive'
    )
  ),
  plant_id UUID REFERENCES plants(id) ON DELETE SET NULL,
  department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  approval_limit NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (approval_limit >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(255) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 2. Units, Items, Warehouses & Bins
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(16) NOT NULL UNIQUE,
  name VARCHAR(64) NOT NULL,
  category VARCHAR(32) NOT NULL CHECK (category IN ('weight', 'volume', 'count', 'length')),
  base_unit_code VARCHAR(16) NOT NULL,
  conversion_factor NUMERIC(18,6) NOT NULL CHECK (conversion_factor > 0)
);

CREATE TABLE IF NOT EXISTS items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  description TEXT,
  item_type VARCHAR(32) NOT NULL CHECK (item_type IN ('raw_material', 'component', 'finished_good', 'consumable')),
  base_unit_id UUID NOT NULL REFERENCES units(id),
  reorder_point NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (reorder_point >= 0),
  safety_stock NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (safety_stock >= 0),
  standard_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (standard_cost >= 0),
  lead_time_days INTEGER NOT NULL DEFAULT 5 CHECK (lead_time_days >= 0),
  barcode VARCHAR(120) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_id UUID NOT NULL REFERENCES plants(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  warehouse_type VARCHAR(32) NOT NULL DEFAULT 'general' CHECK (warehouse_type IN ('raw_material', 'finished_goods', 'general', 'quarantine')),
  capacity_units NUMERIC(14,2) NOT NULL DEFAULT 10000 CHECK (capacity_units > 0),
  address VARCHAR(200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  zone VARCHAR(32) NOT NULL,
  aisle VARCHAR(32) NOT NULL,
  capacity_units NUMERIC(14,2) NOT NULL DEFAULT 1000 CHECK (capacity_units > 0),
  is_quarantine BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE(warehouse_id, code)
);

CREATE TABLE IF NOT EXISTS user_warehouse_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  can_read BOOLEAN NOT NULL DEFAULT TRUE,
  can_write BOOLEAN NOT NULL DEFAULT FALSE,
  can_adjust BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE(user_id, warehouse_id)
);

-- -----------------------------------------------------------------------------
-- 3. Procurement: Requisitions, Quotations & Purchase Orders
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS purchase_requisitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  req_number VARCHAR(40) NOT NULL UNIQUE,
  plant_id UUID NOT NULL REFERENCES plants(id),
  department_id UUID REFERENCES departments(id),
  requested_by UUID NOT NULL REFERENCES users(id),
  status VARCHAR(32) NOT NULL DEFAULT 'pending' CHECK (status IN ('draft', 'pending', 'approved', 'rejected', 'converted')),
  priority VARCHAR(16) NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  needed_by DATE NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_requisition_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requisition_id UUID NOT NULL REFERENCES purchase_requisitions(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES items(id),
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  unit_id UUID NOT NULL REFERENCES units(id),
  estimated_unit_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (estimated_unit_cost >= 0)
);

CREATE TABLE IF NOT EXISTS supplier_quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_number VARCHAR(40) NOT NULL UNIQUE,
  requisition_id UUID REFERENCES purchase_requisitions(id) ON DELETE SET NULL,
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  total_amount NUMERIC(14,2) NOT NULL CHECK (total_amount >= 0),
  valid_until DATE NOT NULL,
  lead_time_days INTEGER NOT NULL DEFAULT 7 CHECK (lead_time_days >= 0),
  status VARCHAR(24) NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'selected', 'rejected', 'expired')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_number VARCHAR(40) NOT NULL UNIQUE,
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  plant_id UUID NOT NULL REFERENCES plants(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  requisition_id UUID REFERENCES purchase_requisitions(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  status VARCHAR(32) NOT NULL DEFAULT 'draft' CHECK (
    status IN (
      'draft',
      'pending_approval',
      'approved',
      'sent',
      'accepted',
      'partially_received',
      'received',
      'rejected',
      'cancelled'
    )
  ),
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'USD',
  expected_delivery DATE,
  supplier_accepted_at TIMESTAMPTZ,
  supplier_eta DATE,
  tracking_ref VARCHAR(120),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_order_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES items(id),
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  received_quantity NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (received_quantity >= 0),
  unit_id UUID NOT NULL REFERENCES units(id),
  unit_price NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
  line_total NUMERIC(14,2) NOT NULL CHECK (line_total >= 0)
);

-- -----------------------------------------------------------------------------
-- 4. BOM, Work Orders & Production Batches (Needed before inventory_balances FK)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS boms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  finished_item_id UUID NOT NULL REFERENCES items(id),
  name VARCHAR(160) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bom_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bom_id UUID NOT NULL REFERENCES boms(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number > 0),
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'archived')),
  yield_quantity NUMERIC(14,3) NOT NULL DEFAULT 1 CHECK (yield_quantity > 0),
  yield_unit_id UUID NOT NULL REFERENCES units(id),
  notes TEXT,
  approved_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(bom_id, version_number)
);

CREATE TABLE IF NOT EXISTS bom_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bom_version_id UUID NOT NULL REFERENCES bom_versions(id) ON DELETE CASCADE,
  component_item_id UUID NOT NULL REFERENCES items(id),
  quantity_required NUMERIC(14,4) NOT NULL CHECK (quantity_required > 0),
  unit_id UUID NOT NULL REFERENCES units(id),
  scrap_factor_pct NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (scrap_factor_pct >= 0 AND scrap_factor_pct < 100)
);

CREATE TABLE IF NOT EXISTS work_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wo_number VARCHAR(40) NOT NULL UNIQUE,
  plant_id UUID NOT NULL REFERENCES plants(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  finished_item_id UUID NOT NULL REFERENCES items(id),
  bom_version_id UUID NOT NULL REFERENCES bom_versions(id),
  planned_quantity NUMERIC(14,3) NOT NULL CHECK (planned_quantity > 0),
  produced_quantity NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (produced_quantity >= 0),
  unit_id UUID NOT NULL REFERENCES units(id),
  status VARCHAR(32) NOT NULL DEFAULT 'planned' CHECK (
    status IN (
      'draft',
      'planned',
      'materials_reserved',
      'released',
      'in_progress',
      'completed',
      'failed',
      'cancelled'
    )
  ),
  priority VARCHAR(16) NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  scheduled_start TIMESTAMPTZ,
  scheduled_end TIMESTAMPTZ,
  failure_reason TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  released_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS production_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_number VARCHAR(64) NOT NULL UNIQUE,
  source_type VARCHAR(24) NOT NULL DEFAULT 'production' CHECK (source_type IN ('production', 'purchase')),
  work_order_id UUID REFERENCES work_orders(id) ON DELETE SET NULL,
  item_id UUID NOT NULL REFERENCES items(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  bin_id UUID NOT NULL REFERENCES bins(id),
  quantity_produced NUMERIC(14,3) NOT NULL CHECK (quantity_produced >= 0),
  unit_id UUID NOT NULL REFERENCES units(id),
  quality_status VARCHAR(32) NOT NULL DEFAULT 'pending_inspection' CHECK (
    quality_status IN ('pending_inspection', 'passed', 'held', 'rejected', 'released')
  ),
  manufactured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expiry_date DATE,
  created_by UUID REFERENCES users(id)
);

-- -----------------------------------------------------------------------------
-- 5. Inventory Balances & Immutable Stock Ledger
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES items(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  bin_id UUID NOT NULL REFERENCES bins(id),
  batch_id UUID REFERENCES production_batches(id) ON DELETE SET NULL,
  quantity_on_hand NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  quantity_reserved NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (quantity_reserved <= quantity_on_hand)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_bal_unique_null_batch
  ON inventory_balances(item_id, warehouse_id, bin_id)
  WHERE batch_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_bal_unique_with_batch
  ON inventory_balances(item_id, warehouse_id, bin_id, batch_id)
  WHERE batch_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS stock_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ledger_number VARCHAR(48) NOT NULL UNIQUE,
  item_id UUID NOT NULL REFERENCES items(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  bin_id UUID NOT NULL REFERENCES bins(id),
  batch_id UUID REFERENCES production_batches(id) ON DELETE SET NULL,
  movement_type VARCHAR(32) NOT NULL CHECK (
    movement_type IN (
      'RECEIPT',
      'ISSUE',
      'RESERVE',
      'RELEASE_RESERVATION',
      'CONSUME',
      'PRODUCTION_OUTPUT',
      'TRANSFER_OUT',
      'TRANSFER_IN',
      'ADJUSTMENT',
      'DISPATCH',
      'QUALITY_HOLD',
      'QUALITY_RELEASE'
    )
  ),
  quantity_delta NUMERIC(14,3) NOT NULL,
  balance_after NUMERIC(14,3) NOT NULL CHECK (balance_after >= 0),
  unit_id UUID NOT NULL REFERENCES units(id),
  reference_type VARCHAR(40),
  reference_id UUID,
  reason TEXT,
  performed_by UUID NOT NULL REFERENCES users(id),
  idempotency_key VARCHAR(128) UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 6. Goods Receipts & Material Reservations
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS goods_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gr_number VARCHAR(40) NOT NULL UNIQUE,
  po_id UUID NOT NULL REFERENCES purchase_orders(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  received_by UUID NOT NULL REFERENCES users(id),
  idempotency_key VARCHAR(128) NOT NULL UNIQUE,
  status VARCHAR(24) NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'reversed')),
  notes TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS goods_receipt_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gr_id UUID NOT NULL REFERENCES goods_receipts(id) ON DELETE CASCADE,
  po_line_id UUID NOT NULL REFERENCES purchase_order_lines(id),
  item_id UUID NOT NULL REFERENCES items(id),
  bin_id UUID NOT NULL REFERENCES bins(id),
  batch_id UUID REFERENCES production_batches(id),
  quantity_received NUMERIC(14,3) NOT NULL CHECK (quantity_received > 0),
  unit_id UUID NOT NULL REFERENCES units(id)
);

CREATE TABLE IF NOT EXISTS material_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id UUID NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES items(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  bin_id UUID NOT NULL REFERENCES bins(id),
  batch_id UUID REFERENCES production_batches(id),
  quantity_reserved NUMERIC(14,3) NOT NULL CHECK (quantity_reserved > 0),
  quantity_consumed NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (quantity_consumed >= 0),
  unit_id UUID NOT NULL REFERENCES units(id),
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'partially_consumed', 'consumed', 'released')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (quantity_consumed <= quantity_reserved)
);

-- -----------------------------------------------------------------------------
-- 7. Quality Inspections & Dispatch
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quality_checklists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL UNIQUE,
  item_type VARCHAR(32) NOT NULL,
  criteria_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS quality_inspections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inspection_number VARCHAR(40) NOT NULL UNIQUE,
  batch_id UUID NOT NULL REFERENCES production_batches(id) ON DELETE CASCADE,
  work_order_id UUID REFERENCES work_orders(id) ON DELETE SET NULL,
  checklist_id UUID REFERENCES quality_checklists(id) ON DELETE SET NULL,
  inspector_id UUID REFERENCES users(id),
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'passed', 'failed', 'held', 'released')),
  sample_size INTEGER NOT NULL DEFAULT 10 CHECK (sample_size > 0),
  defects_found INTEGER NOT NULL DEFAULT 0 CHECK (defects_found >= 0),
  defect_notes TEXT,
  findings_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  inspected_at TIMESTAMPTZ,
  released_by UUID REFERENCES users(id),
  released_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dispatches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispatch_number VARCHAR(40) NOT NULL UNIQUE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  customer_name VARCHAR(160) NOT NULL,
  destination_address TEXT NOT NULL,
  carrier VARCHAR(80) NOT NULL DEFAULT 'SupplyFreight Sandbox',
  tracking_number VARCHAR(80),
  shipping_label_url VARCHAR(255),
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'packed', 'shipped', 'delivered', 'cancelled')),
  dispatched_by UUID NOT NULL REFERENCES users(id),
  dispatched_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dispatch_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispatch_id UUID NOT NULL REFERENCES dispatches(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES production_batches(id),
  item_id UUID NOT NULL REFERENCES items(id),
  bin_id UUID NOT NULL REFERENCES bins(id),
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  unit_id UUID NOT NULL REFERENCES units(id)
);

-- -----------------------------------------------------------------------------
-- 8. Finance, Audit Logs, Notifications, Background Jobs & Incidents
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number VARCHAR(40) NOT NULL UNIQUE,
  po_id UUID NOT NULL REFERENCES purchase_orders(id),
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  amount NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'USD',
  status VARCHAR(24) NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'verified', 'approved', 'paid', 'disputed')),
  due_date DATE NOT NULL,
  verified_by UUID REFERENCES users(id),
  paid_by UUID REFERENCES users(id),
  paid_at TIMESTAMPTZ,
  transaction_ref VARCHAR(80),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_ref VARCHAR(80) NOT NULL UNIQUE,
  invoice_id UUID NOT NULL REFERENCES invoices(id),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  method VARCHAR(40) NOT NULL DEFAULT 'ACH_SIMULATED',
  status VARCHAR(24) NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'failed')),
  processed_by UUID NOT NULL REFERENCES users(id),
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  correlation_id VARCHAR(64),
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_role VARCHAR(40),
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(64) NOT NULL,
  entity_id VARCHAR(64),
  old_values JSONB,
  new_values JSONB,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  target_role VARCHAR(40),
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  severity VARCHAR(16) NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'success', 'warning', 'error')),
  link VARCHAR(255),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS background_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type VARCHAR(64) NOT NULL,
  idempotency_key VARCHAR(128) UNIQUE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(24) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed', 'dead_letter')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS machine_downtime_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_id UUID NOT NULL REFERENCES plants(id),
  line_name VARCHAR(80) NOT NULL,
  reason VARCHAR(160) NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes >= 0),
  started_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ,
  reported_by UUID REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS incident_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_code VARCHAR(40) NOT NULL UNIQUE,
  incident_type VARCHAR(48) NOT NULL CHECK (
    incident_type IN (
      'stock_mismatch',
      'failed_work_order',
      'incorrect_bom',
      'supplier_delay',
      'duplicate_receipt',
      'production_queue_backlog'
    )
  ),
  severity VARCHAR(16) NOT NULL DEFAULT 'high' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  title VARCHAR(180) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'mitigated', 'resolved')),
  root_cause TEXT,
  recovery_action TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  triggered_by UUID REFERENCES users(id),
  resolved_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

-- -----------------------------------------------------------------------------
-- 9. Performance Indexes
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_stock_ledger_item_wh_date ON stock_ledger(item_id, warehouse_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inv_balances_item_wh ON inventory_balances(item_id, warehouse_id);
CREATE INDEX IF NOT EXISTS idx_po_status_supplier ON purchase_orders(status, supplier_id);
CREATE INDEX IF NOT EXISTS idx_wo_status_plant ON work_orders(status, plant_id);
CREATE INDEX IF NOT EXISTS idx_batches_quality ON production_batches(quality_status, item_id);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_role_read ON notifications(target_role, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, created_at DESC);
