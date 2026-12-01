'use strict';
// Preparación para integración: el llamador debe estar dentro de la transacción
// de la operación que origina el movimiento y suministrar la sucursal confiable.
function applyBranchStockDelta(db, { productId, branchId, delta, type, reason, saleId = null, userId = null }) {
  if (!db.inTransaction) throw new Error('El movimiento requiere una transacción activa');
  if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(branchId) || branchId <= 0 || !Number.isFinite(delta) || delta === 0) throw new Error('Movimiento de inventario inválido');
  if (!['entrada','salida','ajuste','devolucion','dano','perdida'].includes(type)) throw new Error('Tipo de movimiento inválido');
  if (typeof reason !== 'string' || !reason.trim()) throw new Error('Indica el motivo del movimiento');
  const product = db.prepare('SELECT stock,COALESCE(serialized,0) serialized FROM products WHERE id=?').get(productId);
  if (!product || product.serialized || product.stock == null || !Number.isFinite(Number(product.stock))) throw new Error('Producto fungible no disponible');
  if (!db.prepare('SELECT id FROM branches WHERE id=? AND active=1').get(branchId)) throw new Error('Sucursal no disponible');
  const current = db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=? AND branch_id=?').get(productId,branchId);
  const total = db.prepare('SELECT COALESCE(SUM(quantity),0) n FROM inventory_branch_opening WHERE product_id=?').get(productId).n;
  if (Math.abs(Number(total) - Number(product.stock)) > 1e-9) throw new Error('El saldo de sucursales no coincide con el stock global');
  const before = Number(current?.quantity || 0), after = before + delta, globalAfter = Number(product.stock) + delta;
  if (after < 0 || globalAfter < 0) throw new Error('Stock insuficiente en la sucursal');
  if (delta < 0) {
    const unmappedCheckout = db.prepare(`SELECT 1 FROM checkout_order_items i JOIN checkout_orders o ON o.id=i.order_id
      LEFT JOIN inventory_branch_reservation r ON r.kind='checkout' AND r.source_id=i.id
      WHERE i.product_id=? AND o.status='pending' AND o.expires_at>datetime('now','localtime') AND r.source_id IS NULL LIMIT 1`).get(productId);
    const unmappedService = db.prepare(`SELECT 1 FROM service_order_items i
      LEFT JOIN inventory_branch_reservation r ON r.kind='service' AND r.source_id=i.id
      WHERE i.product_id=? AND i.reservation_status='reserved' AND i.qty_reserved>0 AND r.source_id IS NULL LIMIT 1`).get(productId);
    if (unmappedCheckout || unmappedService) throw new Error('Hay reservas sin sucursal asignada');
    const checkoutReserved = db.prepare(`SELECT COALESCE(SUM(i.qty-r.consumed_quantity),0) n FROM inventory_branch_reservation r
      JOIN checkout_order_items i ON r.kind='checkout' AND r.source_id=i.id
      JOIN checkout_orders o ON o.id=i.order_id
      WHERE r.branch_id=? AND i.product_id=? AND o.status='pending' AND o.expires_at>datetime('now','localtime')`).get(branchId,productId).n;
    const serviceReserved = db.prepare(`SELECT COALESCE(SUM(i.qty_reserved-r.consumed_quantity),0) n FROM inventory_branch_reservation r
      JOIN service_order_items i ON r.kind='service' AND r.source_id=i.id
      WHERE r.branch_id=? AND i.product_id=? AND i.reservation_status='reserved'`).get(branchId,productId).n;
    if (after < Number(checkoutReserved) + Number(serviceReserved)) throw new Error('La existencia está reservada');
  }
  db.prepare('INSERT INTO inventory_branch_opening(product_id,branch_id,quantity) VALUES(?,?,?) ON CONFLICT(product_id,branch_id) DO UPDATE SET quantity=excluded.quantity').run(productId,branchId,after);
  db.prepare("UPDATE products SET stock=?,updated_at=datetime('now') WHERE id=?").run(globalAfter,productId);
  const movement = db.prepare('INSERT INTO inventory_movements(product_id,type,qty,qty_before,qty_after,reason,sale_id,user_id) VALUES(?,?,?,?,?,?,?,?)').run(productId,type,delta,Number(product.stock),globalAfter,reason.trim(),saleId,userId);
  db.prepare('INSERT INTO inventory_branch_movement(movement_id,branch_id,quantity_before,quantity_after) VALUES(?,?,?,?)').run(movement.lastInsertRowid,branchId,before,after);
  return { before, after, globalBefore:Number(product.stock), globalAfter, movementId:Number(movement.lastInsertRowid) };
}
// Se llama únicamente desde el cobro autenticado de esa orden, en la misma
// transacción que descuenta stock y confirma el pago.
function consumeCheckoutReservation(db, { orderId, productId, branchId, quantity }) {
  if (!db.inTransaction) throw new Error('El consumo requiere una transacción activa');
  if (![orderId,productId,branchId].every(value => Number.isInteger(value) && value > 0) || !Number.isFinite(quantity) || quantity <= 0) throw new Error('Reserva inválida');
  const rows = db.prepare(`SELECT i.id,i.qty,r.branch_id,r.consumed_quantity
    FROM checkout_order_items i JOIN checkout_orders o ON o.id=i.order_id
    LEFT JOIN inventory_branch_reservation r ON r.kind='checkout' AND r.source_id=i.id
    WHERE o.id=? AND i.product_id=? AND o.status='pending' AND o.expires_at>datetime('now','localtime') ORDER BY i.id`).all(orderId,productId);
  if (!rows.length || rows.some(row => Number(row.branch_id) !== branchId || row.consumed_quantity == null || row.consumed_quantity > row.qty)) throw new Error('Reserva sin sucursal válida');
  if (rows.reduce((sum,row) => sum + row.qty - row.consumed_quantity,0) < quantity) throw new Error('Cantidad mayor que la reserva disponible');
  let remaining = quantity;
  for (const row of rows) {
    const used = Math.min(remaining, row.qty - row.consumed_quantity);
    if (used > 0) db.prepare("UPDATE inventory_branch_reservation SET consumed_quantity=consumed_quantity+? WHERE kind='checkout' AND source_id=?").run(used,row.id);
    remaining -= used;
    if (remaining <= 0) break;
  }
}
// La sucursal de un documento histórico no se puede adivinar. Para un producto
// solo se devuelve una sucursal si su salida original tiene trazabilidad única.
function saleStockBranch(db, saleId, productId) {
  if (!Number.isInteger(saleId) || saleId <= 0 || !Number.isInteger(productId) || productId <= 0) throw new Error('Documento o producto inválido');
  const rows = db.prepare(`SELECT m.id, b.branch_id FROM inventory_movements m
    LEFT JOIN inventory_branch_movement b ON b.movement_id=m.id
    WHERE m.sale_id=? AND m.product_id=? AND m.type='salida'`).all(saleId,productId);
  if (!rows.length || rows.some(row => !row.branch_id)) throw new Error('La salida original no tiene sucursal de inventario verificable');
  const branches = new Set(rows.map(row => Number(row.branch_id)));
  if (branches.size !== 1) throw new Error('La salida original tiene más de una sucursal de inventario');
  return [...branches][0];
}
// Existencia libre de una sucursal: saldo menos reservas vigentes de esa sucursal.
function branchAvailableQuantity(db, { productId, branchId, excludeServiceOrderId = 0 }) {
  const current = db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=? AND branch_id=?').get(productId,branchId);
  const checkout = db.prepare(`SELECT COALESCE(SUM(i.qty-r.consumed_quantity),0) n FROM inventory_branch_reservation r
    JOIN checkout_order_items i ON r.kind='checkout' AND r.source_id=i.id JOIN checkout_orders o ON o.id=i.order_id
    WHERE r.branch_id=? AND i.product_id=? AND o.status='pending' AND o.expires_at>datetime('now','localtime')`).get(branchId,productId).n;
  const service = db.prepare(`SELECT COALESCE(SUM(i.qty_reserved-r.consumed_quantity),0) n FROM inventory_branch_reservation r
    JOIN service_order_items i ON r.kind='service' AND r.source_id=i.id
    WHERE r.branch_id=? AND i.product_id=? AND i.reservation_status='reserved' AND i.service_order_id<>?`).get(branchId,productId,Number(excludeServiceOrderId)||0).n;
  return Number(current?.quantity || 0) - Number(checkout) - Number(service);
}
// Registra la sucursal de una línea de orden de cobro recién creada, en su misma transacción.
function registerCheckoutReservation(db, { itemId, branchId }) {
  if (!db.inTransaction) throw new Error('La reserva requiere una transacción activa');
  if (!Number.isInteger(itemId) || itemId <= 0 || !Number.isInteger(branchId) || branchId <= 0) throw new Error('Reserva inválida');
  db.prepare("INSERT INTO inventory_branch_reservation(kind,source_id,branch_id) VALUES('checkout',?,?)").run(itemId,branchId);
}
// Registra la sucursal de las piezas que acaban de reservarse para una orden de taller.
function registerServiceReservations(db, { orderId, branchId }) {
  if (!db.inTransaction) throw new Error('La reserva requiere una transacción activa');
  if (!Number.isInteger(orderId) || orderId <= 0 || !Number.isInteger(branchId) || branchId <= 0) throw new Error('Reserva inválida');
  const rows = db.prepare("SELECT id FROM service_order_items WHERE service_order_id=? AND kind='parte' AND reservation_status='reserved' AND qty_reserved>0").all(orderId);
  const upsert = db.prepare("INSERT INTO inventory_branch_reservation(kind,source_id,branch_id) VALUES('service',?,?) ON CONFLICT(kind,source_id) DO UPDATE SET branch_id=excluded.branch_id,consumed_quantity=0");
  for (const row of rows) upsert.run(row.id, branchId);
}
// Se llama desde la entrega/cobro de la orden, antes de descontar la pieza.
function consumeServiceReservation(db, { orderId, productId, branchId, quantity }) {
  if (!db.inTransaction) throw new Error('El consumo requiere una transacción activa');
  if (![orderId,productId,branchId].every(value => Number.isInteger(value) && value > 0) || !Number.isFinite(quantity) || quantity <= 0) throw new Error('Reserva inválida');
  const rows = db.prepare(`SELECT i.id,i.qty_reserved,r.branch_id,r.consumed_quantity FROM service_order_items i
    LEFT JOIN inventory_branch_reservation r ON r.kind='service' AND r.source_id=i.id
    WHERE i.service_order_id=? AND i.product_id=? AND i.kind='parte' AND i.reservation_status='reserved' AND i.qty_reserved>0 ORDER BY i.id`).all(orderId,productId);
  if (!rows.length || rows.some(row => Number(row.branch_id) !== branchId || row.consumed_quantity == null)) throw new Error('Reserva de taller sin sucursal válida');
  if (rows.reduce((sum,row) => sum + row.qty_reserved - row.consumed_quantity,0) < quantity) throw new Error('Cantidad mayor que la reserva de taller');
  let remaining = quantity;
  for (const row of rows) {
    const used = Math.min(remaining, row.qty_reserved - row.consumed_quantity);
    if (used > 0) db.prepare("UPDATE inventory_branch_reservation SET consumed_quantity=consumed_quantity+? WHERE kind='service' AND source_id=?").run(used,row.id);
    remaining -= used;
    if (remaining <= 0) break;
  }
}
module.exports = { registerServiceReservations, consumeServiceReservation, applyBranchStockDelta, consumeCheckoutReservation, saleStockBranch, branchAvailableQuantity, registerCheckoutReservation };
