'use strict';
// Procedimiento verificable para activar el inventario por sucursal. Solo se llama
// desde un manejador que ya autenticó al usuario; aquí se vuelve a exigir administrador.
const { ensureBranchSchema, reconcileOpening, openBranchStock } = require('./inventory-branch-opening');
const { assignTerminalBranch, branchModeActive } = require('./inventory-terminal-branch');

const CONFIRM_WORD = 'ACTIVAR';
const exists = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);

function assertAdmin(db, userId) {
  const actor = db.prepare('SELECT role,active FROM users WHERE id=?').get(userId);
  if (!actor || Number(actor.active) !== 1 || !['admin', 'superadmin'].includes(actor.role)) throw new Error('Solo un administrador puede activar el inventario por sucursal');
}

// Reservas vigentes que deben asignarse a una sucursal para poder abrir.
function pendingReservations(db) {
  const rows = [];
  if (exists(db, 'checkout_orders') && exists(db, 'checkout_order_items')) {
    for (const r of db.prepare(`SELECT i.id,i.product_id,p.name product_name,i.qty,o.number reference FROM checkout_order_items i
      JOIN checkout_orders o ON o.id=i.order_id JOIN products p ON p.id=i.product_id
      WHERE o.status='pending' AND o.expires_at>datetime('now','localtime') ORDER BY i.id`).all()) rows.push({ kind: 'checkout', ...r });
  }
  if (exists(db, 'service_order_items')) {
    for (const r of db.prepare(`SELECT i.id,i.product_id,p.name product_name,i.qty_reserved qty,o.number reference FROM service_order_items i
      JOIN service_orders o ON o.id=i.service_order_id JOIN products p ON p.id=i.product_id
      WHERE i.reservation_status='reserved' AND i.qty_reserved>0 ORDER BY i.id`).all()) rows.push({ kind: 'service', ...r });
  }
  return rows;
}

function knownTerminals(db, currentTerminalId) {
  const ids = new Set();
  if (currentTerminalId) ids.add(String(currentTerminalId));
  if (exists(db, 'cash_sessions')) for (const r of db.prepare("SELECT DISTINCT terminal_id FROM cash_sessions WHERE terminal_id IS NOT NULL AND TRIM(terminal_id)<>''").all()) ids.add(String(r.terminal_id));
  const assigned = exists(db, 'inventory_terminal_branch') ? new Map(db.prepare('SELECT terminal_id,branch_id FROM inventory_terminal_branch').all().map(r => [r.terminal_id, Number(r.branch_id)])) : new Map();
  for (const id of assigned.keys()) ids.add(id);
  return [...ids].filter(id => id.length >= 8 && id.length <= 128).sort().map(id => ({ terminalId: id, branchId: assigned.get(id) ?? null, current: id === String(currentTerminalId || '') }));
}

function getOpeningStatus(db, { currentTerminalId = null } = {}) {
  const active = branchModeActive(db);
  const branches = db.prepare('SELECT id,name,active FROM branches ORDER BY name COLLATE NOCASE').all().map(b => ({ id: b.id, name: b.name, active: Number(b.active) === 1 }));
  const state = active ? db.prepare('SELECT branch_id FROM inventory_branch_opening_state WHERE id=1').get() : null;
  const status = { active, openedBranchId: state ? Number(state.branch_id) : null, branches, terminals: knownTerminals(db, currentTerminalId) };
  if (!active) {
    const reconciliation = reconcileOpening(db);
    const reservations = pendingReservations(db);
    status.reconciliation = reconciliation;
    status.reservations = reservations;
    status.totals = {
      productsWithStock: db.prepare('SELECT COUNT(*) n FROM products WHERE COALESCE(serialized,0)=0 AND stock>0 AND active=1').get().n,
      unitsInStock: exists(db, 'product_units') ? db.prepare("SELECT COUNT(*) n FROM product_units WHERE status IN ('en_stock','reservado','servicio','devuelto')").get().n : 0,
    };
    status.canOpen = reconciliation.ok && branches.some(b => b.active);
  }
  return status;
}

// Activa el modelo: todo el inventario actual pasa a la sucursal principal elegida,
// las reservas vigentes se asignan a ella y las terminales conocidas quedan en ella.
// No inventa ubicaciones para facturas ni movimientos históricos. La verificación final
// recorre todos los saldos; si algo no cuadra, se revierte la apertura completa.
function activateInventoryBranches(db, { branchId, userId, confirm, currentTerminalId = null }) {
  if (confirm !== CONFIRM_WORD) throw new Error(`Escribe ${CONFIRM_WORD} para confirmar`);
  if (!Number.isInteger(branchId) || branchId <= 0 || !Number.isInteger(userId) || userId <= 0) throw new Error('Datos de apertura inválidos');
  return db.transaction(() => {
    assertAdmin(db, userId);
    ensureBranchSchema(db);
    const assignments = {};
    for (const r of pendingReservations(db)) assignments[`${r.kind}:${r.id}`] = branchId;
    const summary = openBranchStock(db, branchId, assignments);
    const terminals = knownTerminals(db, currentTerminalId);
    for (const t of terminals) assignTerminalBranch(db, { terminalId: t.terminalId, branchId, userId });
    // Verificación posterior: lo abierto debe coincidir con lo existente, producto por producto.
    const mismatched = db.prepare(`SELECT p.id FROM products p WHERE COALESCE(p.serialized,0)=0
      AND ABS(COALESCE((SELECT SUM(quantity) FROM inventory_branch_opening o WHERE o.product_id=p.id),0) - COALESCE(p.stock,0)) > 1e-9`).all();
    if (mismatched.length) throw new Error(`La verificación falló en ${mismatched.length} producto(s); la apertura se revirtió`);
    const unitGap = exists(db, 'product_units') ? db.prepare(`SELECT COUNT(*) n FROM product_units u WHERE u.status IN ('en_stock','reservado','servicio','devuelto')
      AND NOT EXISTS (SELECT 1 FROM inventory_branch_opening_unit b WHERE b.unit_id=u.id)
      AND NOT (EXISTS (SELECT 1 FROM inventory_unit_missing m WHERE m.unit_id=u.id AND m.active=1))`).get().n : 0;
    if (unitGap) throw new Error(`La verificación falló en ${unitGap} equipo(s); la apertura se revirtió`);
    db.prepare("INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail) SELECT id,name,'inventario_sucursal_activado','inventory_branch_opening_state',?,? FROM users WHERE id=?")
      .run(branchId, `Sucursal principal ${branchId}; productos ${summary.products}; equipos ${summary.units}; reservas ${Object.keys(assignments).length}; terminales ${terminals.length}`, userId);
    return { ...summary, reservations: Object.keys(assignments).length, terminals: terminals.length };
  }).immediate();
}

// Existencias de UN producto por sucursal (para trasladar): saldo, disponible tras reservas
// y, si es serializado, sus equipos disponibles con la sucursal donde están.
function getProductBranchStock(db, { productId }) {
  if (!branchModeActive(db)) throw new Error('El inventario por sucursal no está activo');
  const { branchAvailableQuantity } = require('./inventory-branch-stock');
  const product = db.prepare('SELECT id,name,code,COALESCE(serialized,0) serialized FROM products WHERE id=?').get(Number(productId));
  if (!product) throw new Error('Producto no encontrado');
  const branches = db.prepare('SELECT id,name FROM branches WHERE active=1 ORDER BY name COLLATE NOCASE').all().map(b => {
    if (product.serialized) {
      const n = db.prepare(`SELECT COUNT(*) n FROM product_units u JOIN inventory_branch_opening_unit b ON b.unit_id=u.id
        WHERE u.product_id=? AND b.branch_id=? AND u.status='en_stock'
        AND NOT EXISTS (SELECT 1 FROM inventory_unit_missing m WHERE m.unit_id=u.id AND m.active=1)`).get(product.id, b.id).n;
      return { id: b.id, name: b.name, quantity: n, available: n };
    }
    const row = db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=? AND branch_id=?').get(product.id, b.id);
    return { id: b.id, name: b.name, quantity: Number(row?.quantity || 0), available: branchAvailableQuantity(db, { productId: product.id, branchId: b.id }) };
  });
  const units = product.serialized ? db.prepare(`SELECT u.id,u.imei,u.serial,u.condition,b.branch_id branchId FROM product_units u
    JOIN inventory_branch_opening_unit b ON b.unit_id=u.id WHERE u.product_id=? AND u.status='en_stock'
    AND NOT EXISTS (SELECT 1 FROM inventory_unit_missing m WHERE m.unit_id=u.id AND m.active=1) ORDER BY u.id LIMIT 500`).all(product.id) : [];
  return { product: { id: product.id, name: product.name, code: product.code, serialized: !!product.serialized }, branches, units };
}

function listTransfers(db, { limit = 50 } = {}) {
  if (!branchModeActive(db) || !exists(db, 'inventory_branch_transfer')) return [];
  return db.prepare(`SELECT t.id,t.created_at,t.quantity,t.reason,p.name product_name,u.imei,u.serial,
      fb.name from_branch,tb.name to_branch,us.name user_name
    FROM inventory_branch_transfer t JOIN products p ON p.id=t.product_id
    LEFT JOIN product_units u ON u.id=t.unit_id JOIN branches fb ON fb.id=t.from_branch_id
    JOIN branches tb ON tb.id=t.to_branch_id LEFT JOIN users us ON us.id=t.user_id
    ORDER BY t.id DESC LIMIT ?`).all(Math.max(1, Math.min(200, Number(limit) || 50)));
}

// Reasignación posterior de una terminal conocida (por ejemplo, la de otra sucursal).
function assignKnownTerminal(db, { terminalId, branchId, userId }) {
  if (!branchModeActive(db)) throw new Error('El inventario por sucursal no está activo');
  return assignTerminalBranch(db, { terminalId, branchId, userId });
}

module.exports = { getProductBranchStock, listTransfers, getOpeningStatus, activateInventoryBranches, assignKnownTerminal, pendingReservations, CONFIRM_WORD };
