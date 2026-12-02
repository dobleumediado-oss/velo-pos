'use strict';
// Traslado inmediato entre sucursales (sin estado «en tránsito»). Es atómico,
// idempotente por operación y deja auditoría. Solo se llama tras autorizar al usuario.
const { applyBranchStockDelta } = require('./inventory-branch-stock');
const { unitBranch } = require('./inventory-branch-units');
const { branchModeActive } = require('./inventory-terminal-branch');

function ensureTransferTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS inventory_branch_transfer (
    id INTEGER PRIMARY KEY, operation_id TEXT NOT NULL UNIQUE,
    product_id INTEGER NOT NULL REFERENCES products(id), unit_id INTEGER REFERENCES product_units(id),
    quantity REAL NOT NULL CHECK(quantity>0),
    from_branch_id INTEGER NOT NULL REFERENCES branches(id), to_branch_id INTEGER NOT NULL REFERENCES branches(id),
    reason TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), CHECK(from_branch_id<>to_branch_id));`);
}

function transferStock(db, { operationId, productId, unitId = null, quantity = 1, fromBranchId, toBranchId, reason, userId }) {
  const op = typeof operationId === 'string' ? operationId.trim() : '';
  const why = typeof reason === 'string' ? reason.trim() : '';
  if (op.length < 8 || op.length > 128) throw new Error('Operación de traslado inválida');
  if (why.length < 3 || why.length > 300) throw new Error('Indica un motivo de 3 a 300 caracteres');
  if (![productId, fromBranchId, toBranchId, userId].every(v => Number.isInteger(v) && v > 0) || fromBranchId === toBranchId) throw new Error('Datos de traslado inválidos');
  return db.transaction(() => {
    if (!branchModeActive(db)) throw new Error('El inventario por sucursal no está activo');
    const actor = db.prepare('SELECT role,active FROM users WHERE id=?').get(userId);
    if (!actor || Number(actor.active) !== 1 || !['admin', 'superadmin'].includes(actor.role)) throw new Error('No tienes permiso para trasladar inventario');
    ensureTransferTable(db);
    const done = db.prepare('SELECT id,product_id,unit_id,quantity,from_branch_id,to_branch_id FROM inventory_branch_transfer WHERE operation_id=?').get(op);
    if (done) {
      if (done.product_id !== productId || done.from_branch_id !== fromBranchId || done.to_branch_id !== toBranchId || (done.unit_id || null) !== (unitId || null) || (!unitId && Number(done.quantity) !== Number(quantity))) throw new Error('La operación ya se usó con otros datos');
      return { id: done.id, repeated: true };
    }
    const product = db.prepare('SELECT COALESCE(serialized,0) serialized,name FROM products WHERE id=?').get(productId);
    if (!product) throw new Error('Producto no encontrado');
    if (!db.prepare('SELECT id FROM branches WHERE id=? AND active=1').get(toBranchId)) throw new Error('La sucursal de destino no está activa');
    let moved = quantity;
    if (product.serialized) {
      if (!Number.isInteger(unitId) || unitId <= 0) throw new Error('Selecciona el equipo a trasladar');
      const unit = db.prepare('SELECT product_id,status FROM product_units WHERE id=?').get(unitId);
      if (!unit || unit.product_id !== productId) throw new Error('Equipo no encontrado');
      if (unit.status !== 'en_stock') throw new Error('Solo se pueden trasladar equipos disponibles');
      if (db.prepare('SELECT 1 FROM inventory_unit_missing WHERE unit_id=? AND active=1').get(unitId)) throw new Error('El equipo figura como faltante');
      if (unitBranch(db, unitId) !== fromBranchId) throw new Error('El equipo no está en la sucursal de origen');
      db.prepare('UPDATE inventory_branch_opening_unit SET branch_id=? WHERE unit_id=? AND branch_id=?').run(toBranchId, unitId, fromBranchId);
      moved = 1;
    } else {
      if (unitId) throw new Error('Este producto se traslada por cantidad');
      if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Cantidad inválida');
      const label = `Traslado ${op.slice(0, 8)}: ${why}`;
      applyBranchStockDelta(db, { productId, branchId: fromBranchId, delta: -quantity, type: 'ajuste', reason: `${label} (salida)`, userId });
      applyBranchStockDelta(db, { productId, branchId: toBranchId, delta: quantity, type: 'ajuste', reason: `${label} (entrada)`, userId });
    }
    const id = Number(db.prepare('INSERT INTO inventory_branch_transfer(operation_id,product_id,unit_id,quantity,from_branch_id,to_branch_id,reason,user_id) VALUES(?,?,?,?,?,?,?,?)')
      .run(op, productId, unitId, moved, fromBranchId, toBranchId, why, userId).lastInsertRowid);
    return { id, repeated: false };
  }).immediate();
}
module.exports = { transferStock, ensureTransferTable };
