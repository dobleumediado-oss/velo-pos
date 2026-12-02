'use strict';
// Apertura por sucursal: el esquema lo crea la migración 1.67.1; solo la apertura verificada activa el modelo.
// Crear las tablas NO activa el modelo: solo la fila de inventory_branch_opening_state lo enciende.
function ensureBranchSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS inventory_branch_opening (product_id INTEGER NOT NULL REFERENCES products(id), branch_id INTEGER NOT NULL REFERENCES branches(id), quantity REAL NOT NULL CHECK(quantity>=0), PRIMARY KEY(product_id,branch_id));
      CREATE TABLE IF NOT EXISTS inventory_branch_opening_unit (unit_id INTEGER PRIMARY KEY REFERENCES product_units(id), branch_id INTEGER NOT NULL REFERENCES branches(id));
      CREATE TABLE IF NOT EXISTS inventory_branch_reservation (kind TEXT NOT NULL CHECK(kind IN ('checkout','service')), source_id INTEGER NOT NULL, branch_id INTEGER NOT NULL REFERENCES branches(id), consumed_quantity REAL NOT NULL DEFAULT 0 CHECK(consumed_quantity>=0), PRIMARY KEY(kind,source_id));
      CREATE TABLE IF NOT EXISTS inventory_branch_movement (movement_id INTEGER PRIMARY KEY REFERENCES inventory_movements(id), branch_id INTEGER NOT NULL REFERENCES branches(id), quantity_before REAL NOT NULL, quantity_after REAL NOT NULL);
      CREATE TABLE IF NOT EXISTS inventory_terminal_branch (terminal_id TEXT PRIMARY KEY, branch_id INTEGER NOT NULL REFERENCES branches(id), assigned_by INTEGER NOT NULL REFERENCES users(id), assigned_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
      CREATE TABLE IF NOT EXISTS inventory_terminal_branch_audit (id INTEGER PRIMARY KEY, terminal_id TEXT NOT NULL, previous_branch_id INTEGER REFERENCES branches(id), branch_id INTEGER NOT NULL REFERENCES branches(id), assigned_by INTEGER NOT NULL REFERENCES users(id), assigned_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
      CREATE TABLE IF NOT EXISTS inventory_branch_opening_state (id INTEGER PRIMARY KEY CHECK(id=1), branch_id INTEGER NOT NULL REFERENCES branches(id));`);
}
function reconcileOpening(db) {
  const exists = name => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
  const issues = [];
  const missing = exists('inventory_unit_missing') ? 'AND NOT EXISTS(SELECT 1 FROM inventory_unit_missing m WHERE m.unit_id=u.id AND m.active=1)' : '';
  const units = db.prepare(`SELECT COUNT(*) n FROM product_units u WHERE u.product_id=? AND u.status='en_stock' ${missing}`);
  const checkout = exists('checkout_orders') && exists('checkout_order_items') ? db.prepare(`SELECT COALESCE(SUM(i.qty),0) n FROM checkout_order_items i JOIN checkout_orders o ON o.id=i.order_id WHERE i.product_id=? AND o.status='pending' AND o.expires_at>datetime('now','localtime')`) : null;
  const service = exists('service_order_items') ? db.prepare("SELECT COALESCE(SUM(qty_reserved),0) n FROM service_order_items WHERE product_id=? AND reservation_status='reserved'") : null;
  for (const product of db.prepare('SELECT id,stock,COALESCE(serialized,0) serialized FROM products').all()) {
    const physical = product.serialized ? Number(units.get(product.id).n) : Number(product.stock);
    const checkoutReserved = checkout ? Number(checkout.get(product.id).n) : 0;
    const serviceReserved = service ? Number(service.get(product.id).n) : 0;
    if ((!product.serialized && product.stock == null) || !Number.isFinite(physical) || physical < 0) issues.push({ productId: product.id, reason: 'stock_invalid' });
    if (checkoutReserved < 0 || serviceReserved < 0 || !Number.isFinite(checkoutReserved + serviceReserved)) issues.push({ productId: product.id, reason: 'reservation_invalid' });
    if (checkoutReserved + serviceReserved > physical) issues.push({ productId: product.id, reason: 'reservations_exceed_stock', physical, checkoutReserved, serviceReserved });
  }
  return { ok: issues.length === 0, issues };
}
function openBranchStock(db, branchId, reservationAssignments = {}) {
  return db.transaction(() => {
    if (!db.prepare('SELECT id FROM branches WHERE id=? AND active=1').get(branchId)) throw new Error('La sucursal principal debe estar activa');
    ensureBranchSchema(db);
    if (db.prepare('SELECT 1 FROM inventory_branch_opening_state WHERE id=1').get()) throw new Error('La apertura ya fue realizada');
    const reconciliation = reconcileOpening(db);
    if (!reconciliation.ok) { const error = new Error('La apertura requiere revisar existencias o reservas'); error.reconciliation = reconciliation; throw error; }
    const exists = name => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
    const checkoutRows = exists('checkout_orders') && exists('checkout_order_items') ? db.prepare("SELECT i.id FROM checkout_order_items i JOIN checkout_orders o ON o.id=i.order_id WHERE o.status='pending' AND o.expires_at>datetime('now','localtime')").all() : [];
    const serviceRows = exists('service_order_items') ? db.prepare("SELECT id FROM service_order_items WHERE reservation_status='reserved' AND qty_reserved>0").all() : [];
    const insert = db.prepare('INSERT INTO inventory_branch_reservation(kind,source_id,branch_id) VALUES(?,?,?)');
    for (const [kind, rows] of [['checkout', checkoutRows], ['service', serviceRows]]) for (const row of rows) {
      if (Number(reservationAssignments[`${kind}:${row.id}`]) !== Number(branchId)) throw new Error('Asigna cada reserva vigente a la sucursal con existencias antes de continuar');
      insert.run(kind, row.id, branchId);
    }
    db.prepare('INSERT INTO inventory_branch_opening(product_id,branch_id,quantity) SELECT id,?,stock FROM products WHERE COALESCE(serialized,0)=0 AND stock>0').run(branchId);
    const missing = exists('inventory_unit_missing') ? 'AND NOT EXISTS(SELECT 1 FROM inventory_unit_missing m WHERE m.unit_id=u.id AND m.active=1)' : '';
    db.prepare(`INSERT INTO inventory_branch_opening_unit(unit_id,branch_id) SELECT u.id,? FROM product_units u WHERE u.status IN ('en_stock','reservado','servicio','devuelto') ${missing}`).run(branchId);
    db.prepare('INSERT INTO inventory_branch_opening_state(id,branch_id) VALUES(1,?)').run(branchId);
    return { products: db.prepare('SELECT COUNT(*) n FROM inventory_branch_opening').get().n, units: db.prepare('SELECT COUNT(*) n FROM inventory_branch_opening_unit').get().n };
  }).immediate();
}
module.exports = { openBranchStock, reconcileOpening, ensureBranchSchema };
