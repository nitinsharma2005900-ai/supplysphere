import { DbClient } from '../../db/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors.js';

export interface UnitRow {
  id: string;
  code: string;
  category: string;
  base_unit_code: string;
  conversion_factor: string;
}

export async function convertQuantity(
  quantity: number,
  fromUnitId: string,
  toUnitId: string,
  client: DbClient
): Promise<number> {
  if (fromUnitId === toUnitId) return quantity;

  const res = await client.query<UnitRow>(
    `SELECT id, code, category, base_unit_code, conversion_factor::text
     FROM units WHERE id = ANY($1::uuid[])`,
    [[fromUnitId, toUnitId]]
  );
  const fromUnit = res.rows.find((u) => u.id === fromUnitId);
  const toUnit = res.rows.find((u) => u.id === toUnitId);

  if (!fromUnit || !toUnit) {
    throw new NotFoundError('Unit of measure not found');
  }
  if (fromUnit.category !== toUnit.category || fromUnit.base_unit_code !== toUnit.base_unit_code) {
    throw new ValidationError(
      `Incompatible unit conversion from ${fromUnit.code} (${fromUnit.category}) to ${toUnit.code} (${toUnit.category})`
    );
  }

  const inBase = quantity * Number(fromUnit.conversion_factor);
  const converted = inBase / Number(toUnit.conversion_factor);
  return Math.round(converted * 1_000_000) / 1_000_000;
}

export interface StockMovementInput {
  itemId: string;
  warehouseId: string;
  binId: string;
  batchId?: string | null;
  movementType:
    | 'RECEIPT'
    | 'ISSUE'
    | 'RESERVE'
    | 'RELEASE_RESERVATION'
    | 'CONSUME'
    | 'PRODUCTION_OUTPUT'
    | 'TRANSFER_OUT'
    | 'TRANSFER_IN'
    | 'ADJUSTMENT'
    | 'DISPATCH'
    | 'QUALITY_HOLD'
    | 'QUALITY_RELEASE';
  quantityDelta: number;
  unitId: string;
  referenceType?: string;
  referenceId?: string;
  reason?: string;
  performedBy: string;
  idempotencyKey?: string;
}

export async function applyStockMovement(
  input: StockMovementInput,
  client: DbClient
): Promise<{ balanceAfter: number; ledgerNumber: string }> {
  if (input.idempotencyKey) {
    const existing = await client.query<{ balance_after: string; ledger_number: string }>(
      `SELECT balance_after::text, ledger_number FROM stock_ledger WHERE idempotency_key = $1`,
      [input.idempotencyKey]
    );
    if (existing.rows[0]) {
      return {
        balanceAfter: Number(existing.rows[0].balance_after),
        ledgerNumber: existing.rows[0].ledger_number,
      };
    }
  }

  const itemRes = await client.query<{ base_unit_id: string; sku: string }>(
    `SELECT base_unit_id, sku FROM items WHERE id = $1`,
    [input.itemId]
  );
  const item = itemRes.rows[0];
  if (!item) throw new NotFoundError('Item not found');

  const baseDelta = await convertQuantity(input.quantityDelta, input.unitId, item.base_unit_id, client);

  // Lock existing balance row using FOR UPDATE to prevent race conditions
  const balQuery = input.batchId
    ? `SELECT id, quantity_on_hand::text, quantity_reserved::text
       FROM inventory_balances
       WHERE item_id = $1 AND warehouse_id = $2 AND bin_id = $3 AND batch_id = $4
       FOR UPDATE`
    : `SELECT id, quantity_on_hand::text, quantity_reserved::text
       FROM inventory_balances
       WHERE item_id = $1 AND warehouse_id = $2 AND bin_id = $3 AND batch_id IS NULL
       FOR UPDATE`;

  const balParams = input.batchId
    ? [input.itemId, input.warehouseId, input.binId, input.batchId]
    : [input.itemId, input.warehouseId, input.binId];

  const balRes = await client.query<{
    id: string;
    quantity_on_hand: string;
    quantity_reserved: string;
  }>(balQuery, balParams);

  let currentOnHand = balRes.rows[0] ? Number(balRes.rows[0].quantity_on_hand) : 0;
  let currentReserved = balRes.rows[0] ? Number(balRes.rows[0].quantity_reserved) : 0;

  let nextOnHand = currentOnHand;
  let nextReserved = currentReserved;

  if (input.movementType === 'RESERVE') {
    const available = currentOnHand - currentReserved;
    if (baseDelta <= 0) throw new ValidationError('Reservation quantity must be positive');
    if (available < baseDelta) {
      throw new ConflictError(
        `Insufficient available stock for ${item.sku}. Available: ${available}, Requested: ${baseDelta}`
      );
    }
    nextReserved += baseDelta;
  } else if (input.movementType === 'RELEASE_RESERVATION') {
    nextReserved = Math.max(0, currentReserved - Math.abs(baseDelta));
  } else if (input.movementType === 'CONSUME') {
    const consumeQty = Math.abs(baseDelta);
    if (currentOnHand < consumeQty) {
      throw new ConflictError(`Insufficient on-hand stock for ${item.sku}`);
    }
    nextOnHand -= consumeQty;
    nextReserved = Math.max(0, currentReserved - consumeQty);
  } else {
    nextOnHand = currentOnHand + baseDelta;
    if (nextOnHand < 0) {
      throw new ConflictError(
        `Negative stock prevented for ${item.sku}. Current: ${currentOnHand}, Delta: ${baseDelta}`
      );
    }
    if (nextOnHand < nextReserved) {
      throw new ConflictError(
        `Cannot reduce stock below reserved quantity (${nextReserved}) for ${item.sku}`
      );
    }
  }

  if (balRes.rows[0]) {
    await client.query(
      `UPDATE inventory_balances
       SET quantity_on_hand = $2, quantity_reserved = $3, updated_at = NOW()
       WHERE id = $1`,
      [balRes.rows[0].id, nextOnHand, nextReserved]
    );
  } else {
    await client.query(
      `INSERT INTO inventory_balances (item_id, warehouse_id, bin_id, batch_id, quantity_on_hand, quantity_reserved)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [input.itemId, input.warehouseId, input.binId, input.batchId || null, nextOnHand, nextReserved]
    );
  }

  const ledgerNumber = `LED-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
  await client.query(
    `INSERT INTO stock_ledger (
       ledger_number, item_id, warehouse_id, bin_id, batch_id, movement_type,
       quantity_delta, balance_after, unit_id, reference_type, reference_id,
       reason, performed_by, idempotency_key
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      ledgerNumber,
      input.itemId,
      input.warehouseId,
      input.binId,
      input.batchId || null,
      input.movementType,
      baseDelta,
      nextOnHand,
      item.base_unit_id,
      input.referenceType || null,
      input.referenceId || null,
      input.reason || null,
      input.performedBy,
      input.idempotencyKey || null,
    ]
  );

  return { balanceAfter: nextOnHand, ledgerNumber };
}
