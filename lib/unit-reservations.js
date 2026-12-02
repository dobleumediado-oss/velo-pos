'use strict';
// Reservas de equipos con IMEI/serial para un cliente, con vencimiento. El equipo pasa a «reservado»
// (estado antiguo `reservado`, que ya impide venderlo desde el POS a cualquiera) y solo el cliente que
// lo reservó puede facturarlo. No registra depósitos ni movimientos de caja: eso requiere una operación
// financiera real y por ahora no existe para equipos. Vencimiento y doble reserva se resuelven en el servidor.
const lifecycle = require('./unit-lifecycle');

const exists = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const DEFAULT_DAYS = 3; const MAX_DAYS = 30;

function ensureSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS unit_reservations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, unit_id INTEGER NOT NULL REFERENCES product_units(id), customer_id INTEGER NOT NULL REFERENCES customers(id), customer_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'activa' CHECK(status IN ('activa','vencida','cancelada','convertida')), expires_at TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
    cancel_reason TEXT NOT NULL DEFAULT '', created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    closed_by INTEGER REFERENCES users(id), closed_at TEXT, sale_id INTEGER);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_unit_reservations_active ON unit_reservations(unit_id) WHERE status='activa';
    CREATE INDEX IF NOT EXISTS idx_unit_reservations_customer ON unit_reservations(customer_id,status);`);
}

const settingDays = db => { const row = exists(db, 'settings') ? db.prepare("SELECT value FROM settings WHERE key='inventory_reservation_days'").get() : null; const n = Math.floor(Number(row?.value)); return n >= 1 && n <= MAX_DAYS ? n : DEFAULT_DAYS; };

// Libera las reservas vencidas (una por una, con su evento) y devuelve cuántas cerró.
function expireDue(db, { unitId = null } = {}) {
  if (!exists(db, 'unit_reservations')) return 0;
  const due = db.prepare(`SELECT id,unit_id FROM unit_reservations WHERE status='activa' AND expires_at<=datetime('now','localtime')${unitId ? ' AND unit_id=?' : ''}`).all(...(unitId ? [Number(unitId)] : []));
  for (const r of due) {
    db.prepare("UPDATE unit_reservations SET status='vencida',closed_at=datetime('now','localtime') WHERE id=? AND status='activa'").run(r.id);
    if (db.prepare("UPDATE product_units SET status='en_stock' WHERE id=? AND status='reservado'").run(r.unit_id).changes)
      lifecycle.recordEvent(db, { unitId: r.unit_id, from: 'reservado', to: 'disponible', reason: 'Reserva vencida' });
  }
  return due.length;
}

function reserve(db, { unitId, customerId, days, notes = '', userId }) {
  const note = String(notes || '').trim().slice(0, 200);
  const span = days == null || days === '' ? settingDays(db) : Math.floor(Number(days));
  if (!Number.isInteger(span) || span < 1 || span > MAX_DAYS) throw new Error(`La reserva dura de 1 a ${MAX_DAYS} días`);
  return db.transaction(() => {
    expireDue(db, { unitId });
    const actor = db.prepare('SELECT active FROM users WHERE id=?').get(Number(userId)); if (!actor || Number(actor.active) !== 1) throw new Error('Usuario no válido');
    const unit = db.prepare('SELECT id,status,lifecycle_state FROM product_units WHERE id=?').get(Number(unitId)); if (!unit) throw new Error('Equipo no encontrado');
    if (lifecycle.effectiveState(unit) !== 'disponible') throw new Error('Solo se puede reservar un equipo disponible');
    if (exists(db, 'inventory_unit_missing') && db.prepare('SELECT 1 FROM inventory_unit_missing WHERE unit_id=? AND active=1').get(unit.id)) throw new Error('El equipo figura como faltante en un conteo');
    const customer = db.prepare('SELECT id,name,active,COALESCE(is_walk_in,0) walk FROM customers WHERE id=?').get(Number(customerId));
    if (!customer || Number(customer.active) !== 1 || Number(customer.walk) === 1 || Number(customer.id) === 1) throw new Error('Elige un cliente registrado y activo para la reserva');
    if (db.prepare("SELECT 1 FROM unit_reservations WHERE unit_id=? AND status='activa'").get(unit.id)) throw new Error('El equipo ya tiene una reserva activa');
    if (db.prepare("UPDATE product_units SET status='reservado' WHERE id=? AND status='en_stock'").run(unit.id).changes !== 1) throw new Error('El equipo cambió mientras lo reservabas; actualiza e inténtalo de nuevo');
    const id = Number(db.prepare(`INSERT INTO unit_reservations(unit_id,customer_id,customer_name,expires_at,notes,created_by) VALUES(?,?,?,datetime('now','localtime','+${span} days'),?,?)`)
      .run(unit.id, customer.id, customer.name || '', note, Number(userId)).lastInsertRowid);
    lifecycle.recordEvent(db, { unitId: unit.id, from: 'disponible', to: 'reservado', reason: `Reservado para ${customer.name}${note ? ' · ' + note : ''}`, userId: Number(userId), details: { reservationId: id, days: span } });
    return get(db, id);
  }).immediate();
}

function cancel(db, { id, reason, userId, canManageAll = false }) {
  const why = String(reason || '').trim();
  if (why.length < 3 || why.length > 300) throw new Error('Indica un motivo de 3 a 300 caracteres');
  return db.transaction(() => {
    const r = db.prepare('SELECT id,unit_id,status,created_by,customer_name FROM unit_reservations WHERE id=?').get(Number(id));
    if (!r) throw new Error('Reserva no encontrada');
    if (r.status !== 'activa') throw new Error('Esta reserva ya no está activa');
    if (!canManageAll && Number(r.created_by) !== Number(userId)) throw new Error('Solo quien la creó o un administrador puede cancelarla');
    db.prepare("UPDATE unit_reservations SET status='cancelada',cancel_reason=?,closed_by=?,closed_at=datetime('now','localtime') WHERE id=? AND status='activa'").run(why, Number(userId), r.id);
    if (db.prepare("UPDATE product_units SET status='en_stock' WHERE id=? AND status='reservado'").run(r.unit_id).changes)
      lifecycle.recordEvent(db, { unitId: r.unit_id, from: 'reservado', to: 'disponible', reason: `Reserva cancelada: ${why}`, userId: Number(userId), details: { reservationId: r.id } });
    return get(db, r.id);
  }).immediate();
}

const SELECT = `SELECT r.id,r.unit_id,r.customer_id,r.customer_name,r.status,r.expires_at,r.notes,r.cancel_reason,r.created_at,r.closed_at,r.sale_id,u.imei,u.serial,p.name product,us.name created_by_name,
  CAST((julianday(r.expires_at)-julianday('now','localtime'))*24 AS INTEGER) hours_left
  FROM unit_reservations r JOIN product_units u ON u.id=r.unit_id JOIN products p ON p.id=u.product_id LEFT JOIN users us ON us.id=r.created_by`;
const shape = r => ({ id: r.id, unitId: r.unit_id, customerId: r.customer_id, customer: r.customer_name, status: r.status, expiresAt: r.expires_at, notes: r.notes, cancelReason: r.cancel_reason, createdAt: r.created_at,
  closedAt: r.closed_at, saleId: r.sale_id, imei: r.imei || r.serial || null, product: r.product, createdBy: r.created_by_name || null, hoursLeft: r.status === 'activa' ? r.hours_left : null });
function get(db, id) { const r = db.prepare(`${SELECT} WHERE r.id=?`).get(Number(id)); return r ? shape(r) : null; }
function list(db, { status = 'activa', limit = 200 } = {}) {
  expireDue(db);
  const where = ['activa', 'vencida', 'cancelada', 'convertida'].includes(status) ? 'WHERE r.status=?' : 'WHERE 1=1';
  return db.prepare(`${SELECT} ${where} ORDER BY r.expires_at ASC LIMIT ?`).all(...(where.includes('?') ? [status] : []), Math.min(500, limit)).map(shape);
}
function forUnit(db, unitId) { expireDue(db, { unitId }); return db.prepare(`${SELECT} WHERE r.unit_id=? ORDER BY r.id DESC LIMIT 20`).all(Number(unitId)).map(shape); }

// Regla de venta: un equipo con reserva activa solo se factura al cliente que lo reservó.
function assertSellable(db, { unitId, customerId }) {
  if (!exists(db, 'unit_reservations')) return null;
  expireDue(db, { unitId });
  const r = db.prepare("SELECT id,customer_id,customer_name FROM unit_reservations WHERE unit_id=? AND status='activa'").get(Number(unitId));
  if (!r) return null;
  if (Number(r.customer_id) !== Number(customerId)) throw new Error(`El equipo está reservado para ${r.customer_name || 'otro cliente'}. Cancela la reserva (con motivo) para venderlo a otro.`);
  return r;
}
function markConverted(db, { unitId, saleId }) {
  if (!exists(db, 'unit_reservations')) return;
  db.prepare("UPDATE unit_reservations SET status='convertida',sale_id=?,closed_at=datetime('now','localtime') WHERE unit_id=? AND status='activa'").run(Number(saleId), Number(unitId));
}
// Equipos reservados por este cliente (el POS se los ofrece junto a los disponibles).
function reservedForCustomer(db, { productId, customerId }) {
  if (!exists(db, 'unit_reservations') || !customerId || Number(customerId) === 1) return [];
  expireDue(db);
  return db.prepare(`SELECT u.* FROM product_units u JOIN unit_reservations r ON r.unit_id=u.id AND r.status='activa' WHERE u.product_id=? AND r.customer_id=? AND u.status='reservado' ORDER BY u.id`).all(Number(productId), Number(customerId));
}
function expiringSoon(db, { hours = 24 } = {}) {
  expireDue(db);
  return db.prepare(`${SELECT} WHERE r.status='activa' AND julianday(r.expires_at)-julianday('now','localtime') <= ?/24.0 ORDER BY r.expires_at`).all(Number(hours)).map(shape);
}

module.exports = { ensureSchema, expireDue, reserve, cancel, get, list, forUnit, assertSellable, markConverted, reservedForCustomer, expiringSoon, DEFAULT_DAYS, MAX_DAYS };
