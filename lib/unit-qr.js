'use strict';
// QR interno de equipos. El código NO contiene IMEI, costos, clientes ni datos del negocio: solo un
// identificador de la unidad y una firma corta con un secreto propio de esta instalación. Quien lo
// escanea debe tener sesión y permiso para abrir el equipo; un código de otro negocio, alterado o
// inventado se rechaza con el mismo mensaje genérico (no revela si existe).
const crypto = require('crypto');
const PREFIX = 'VELO-U1';
const PATTERN = /^VELO-U1-(\d{1,9})-([0-9A-F]{8})$/i;

function secret(db) {
  db.exec('CREATE TABLE IF NOT EXISTS inventory_qr_secret (id INTEGER PRIMARY KEY CHECK(id=1), secret TEXT NOT NULL)');
  let row = db.prepare('SELECT secret FROM inventory_qr_secret WHERE id=1').get();
  if (!row) { db.prepare('INSERT OR IGNORE INTO inventory_qr_secret(id,secret) VALUES(1,?)').run(crypto.randomBytes(24).toString('hex')); row = db.prepare('SELECT secret FROM inventory_qr_secret WHERE id=1').get(); }
  return row.secret;
}
const sign = (db, id) => crypto.createHmac('sha256', secret(db)).update(`U1:${Number(id)}`).digest('hex').slice(0, 8).toUpperCase();
const encode = (db, unitId) => `${PREFIX}-${Number(unitId)}-${sign(db, unitId)}`;

// Devuelve { unitId } o null. Nunca explica por qué falló.
function resolve(db, code) {
  const match = PATTERN.exec(String(code || '').trim());
  if (!match) return null;
  const expected = Buffer.from(sign(db, match[1])); const given = Buffer.from(match[2].toUpperCase());
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  return db.prepare('SELECT id FROM product_units WHERE id=?').get(Number(match[1])) ? { unitId: Number(match[1]) } : null;
}

// Datos de etiqueta por equipo: nada de costos. El precio es el de lista y solo si se pide.
function labelData(db, unitIds, { showPrice = true } = {}) {
  const ids = [...new Set((Array.isArray(unitIds) ? unitIds : []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 200);
  const stmt = db.prepare(`SELECT u.id,u.imei,u.serial,u.condition,u.grade,u.color,u.capacity,u.battery_health,p.name,p.brand,p.model,p.code sku,p.price FROM product_units u JOIN products p ON p.id=u.product_id WHERE u.id=?`);
  return ids.map(id => stmt.get(id)).filter(Boolean).map(u => ({
    unitId: u.id, qr: encode(db, u.id), name: u.name, brand: (u.brand || '').trim(), model: (u.model || '').trim(), sku: u.sku || '',
    variant: [u.capacity, u.color].filter(Boolean).join(' · '), condition: [u.condition, u.grade && `Grado ${u.grade}`].filter(Boolean).join(' · '),
    battery: u.battery_health == null ? null : Number(u.battery_health), imei: u.imei || '', serial: u.serial || '', price: showPrice ? Number(u.price) || 0 : null }));
}

module.exports = { encode, resolve, labelData, PREFIX };
