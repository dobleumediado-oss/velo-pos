'use strict';
// Ciclo de vida de equipos con IMEI/serial. `product_units.status` (5 valores, con CHECK) sigue
// siendo la verdad de disponibilidad comercial para venta, conteo y POS; `lifecycle_state` solo
// añade el detalle de los estados internos y no se rellena en equipos existentes. El estado
// efectivo sale de ambos: si el estado antiguo y el nuevo discrepan, manda el antiguo.

const STATES = {
  recibido: 'Recibido',
  pendiente_inspeccion: 'Pendiente de inspección',
  en_diagnostico: 'En diagnóstico',
  en_acondicionamiento: 'En acondicionamiento',
  disponible: 'Disponible',
  reservado: 'Reservado',
  en_transferencia: 'En transferencia',
  en_reparacion: 'En reparación',
  vendido: 'Vendido',
  devuelto: 'Devuelto',
  en_garantia: 'En garantía',
  no_comercializable: 'No comercializable',
  dado_de_baja: 'Dado de baja',
};

// Estados internos: no vendibles. Se proyectan en el estado antiguo como `servicio`.
const HOLD = new Set(['recibido', 'pendiente_inspeccion', 'en_diagnostico', 'en_acondicionamiento',
  'en_transferencia', 'en_reparacion', 'no_comercializable', 'dado_de_baja']);

// Transiciones MANUALES permitidas. `vendido`, `reservado`, `devuelto` y `en_transferencia`
// los producen la venta, la preventa, la devolución y el traslado; nunca se eligen a mano.
const TRANSITIONS = {
  recibido: ['pendiente_inspeccion', 'disponible', 'no_comercializable', 'dado_de_baja'],
  pendiente_inspeccion: ['en_diagnostico', 'disponible', 'no_comercializable', 'dado_de_baja'],
  en_diagnostico: ['en_acondicionamiento', 'en_reparacion', 'disponible', 'no_comercializable', 'dado_de_baja'],
  en_acondicionamiento: ['en_diagnostico', 'disponible', 'no_comercializable'],
  disponible: ['pendiente_inspeccion', 'en_diagnostico', 'en_acondicionamiento', 'en_reparacion', 'no_comercializable', 'dado_de_baja'],
  reservado: [],
  en_transferencia: [],
  en_reparacion: ['en_diagnostico', 'disponible', 'no_comercializable', 'dado_de_baja'],
  vendido: ['en_garantia'],
  devuelto: ['pendiente_inspeccion', 'en_diagnostico', 'disponible', 'no_comercializable', 'dado_de_baja'],
  en_garantia: ['vendido', 'en_diagnostico', 'en_reparacion', 'no_comercializable', 'dado_de_baja'],
  no_comercializable: ['en_diagnostico', 'en_acondicionamiento', 'dado_de_baja'],
  dado_de_baja: [],
};
const ADMIN_ONLY_TARGETS = new Set(['dado_de_baja']);

function ensureSchema(db) {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('product_units') WHERE name='lifecycle_state'").get()) {
    db.exec('ALTER TABLE product_units ADD COLUMN lifecycle_state TEXT');
  }
  db.exec(`CREATE TABLE IF NOT EXISTS product_unit_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    unit_id INTEGER NOT NULL REFERENCES product_units(id),
    from_state TEXT, to_state TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
    sale_id INTEGER, user_id INTEGER REFERENCES users(id), details TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    CREATE INDEX IF NOT EXISTS idx_product_unit_events_unit ON product_unit_events(unit_id,id);`);
}

function effectiveState(unit) {
  const lifecycle = unit?.lifecycle_state || null;
  switch (unit?.status) {
    case 'en_stock': return 'disponible';
    case 'reservado': return 'reservado';
    case 'vendido': return lifecycle === 'en_garantia' ? 'en_garantia' : 'vendido';
    case 'devuelto': return 'devuelto';
    case 'servicio': return HOLD.has(lifecycle) ? lifecycle : 'en_reparacion';
    default: return 'disponible';
  }
}

// Estado antiguo que corresponde a cada estado nuevo (disponibilidad comercial).
function legacyStatus(state) {
  if (state === 'disponible') return 'en_stock';
  if (state === 'reservado') return 'reservado';
  if (state === 'vendido' || state === 'en_garantia') return 'vendido';
  if (state === 'devuelto') return 'devuelto';
  return 'servicio';
}

function recordEvent(db, { unitId, from = null, to, reason = '', saleId = null, userId = null, details = '' }) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_unit_events'").get()) return null;
  return Number(db.prepare('INSERT INTO product_unit_events(unit_id,from_state,to_state,reason,sale_id,user_id,details) VALUES(?,?,?,?,?,?,?)')
    .run(Number(unitId), from, to, String(reason || ''), saleId, userId, typeof details === 'string' ? details : JSON.stringify(details)).lastInsertRowid);
}

function activeServiceOrder(db, unitId) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='service_orders'").get()) return null;
  return db.prepare(`SELECT number FROM service_orders WHERE product_unit_id=?
    AND workflow_status NOT IN ('entregado','cancelado','rechazado','no_reparable','devuelto_sin_reparar') LIMIT 1`).get(Number(unitId)) || null;
}

function describe(db, unitId) {
  const unit = db.prepare('SELECT id,status,lifecycle_state,sale_id FROM product_units WHERE id=?').get(Number(unitId));
  if (!unit) throw new Error('Equipo no encontrado');
  const state = effectiveState(unit);
  const busy = activeServiceOrder(db, unit.id);
  const missing = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='inventory_unit_missing'").get()
    && db.prepare('SELECT 1 FROM inventory_unit_missing WHERE unit_id=? AND active=1').get(unit.id);
  const next = busy || missing ? [] : TRANSITIONS[state];
  return { unitId: unit.id, state, label: STATES[state], allowed: next.map(key => ({ key, label: STATES[key], adminOnly: ADMIN_ONLY_TARGETS.has(key) })),
    blockedBy: busy ? `La orden de servicio ${busy.number} sigue abierta` : missing ? 'El equipo figura como faltante en un conteo' : null };
}

// Cambio manual de estado: validado, atómico y con compare-and-swap sobre el estado leído.
function transition(db, { unitId, toState, reason, userId }) {
  const why = String(reason || '').trim();
  if (!STATES[toState]) throw new Error('Estado no válido');
  if (why.length < 3 || why.length > 300) throw new Error('Indica un motivo de 3 a 300 caracteres');
  return db.transaction(() => {
    const actor = db.prepare('SELECT role,active FROM users WHERE id=?').get(Number(userId));
    if (!actor || Number(actor.active) !== 1) throw new Error('Usuario no válido');
    const unit = db.prepare('SELECT id,status,lifecycle_state,sale_id,product_id FROM product_units WHERE id=?').get(Number(unitId));
    if (!unit) throw new Error('Equipo no encontrado');
    const info = describe(db, unit.id);
    if (info.blockedBy) throw new Error(info.blockedBy);
    if (!TRANSITIONS[info.state].includes(toState)) throw new Error(`No se puede pasar de «${STATES[info.state]}» a «${STATES[toState]}»`);
    const isAdmin = ['admin', 'superadmin'].includes(actor.role);
    // Volver a vender un equipo que ya salió en una factura, o darlo de baja, exige administrador.
    if ((ADMIN_ONLY_TARGETS.has(toState) || (toState === 'disponible' && unit.sale_id)) && !isAdmin) throw new Error('Solo un administrador puede hacer este cambio');
    if (toState === 'disponible' && unit.sale_id && why.length < 10) throw new Error('Explica con más detalle (mínimo 10 letras) por qué vuelve a estar disponible');
    const clearsSale = toState === 'disponible' && unit.sale_id;
    const changed = db.prepare(`UPDATE product_units SET status=?,lifecycle_state=?${clearsSale ? ',sale_id=NULL,sold_at=NULL' : ''}
      WHERE id=? AND status=? AND COALESCE(lifecycle_state,'')=COALESCE(?,'')`)
      .run(legacyStatus(toState), toState, unit.id, unit.status, unit.lifecycle_state).changes;
    if (changed !== 1) throw new Error('El equipo cambió mientras lo editabas; actualiza e inténtalo de nuevo');
    recordEvent(db, { unitId: unit.id, from: info.state, to: toState, reason: why, saleId: unit.sale_id || null, userId: Number(userId),
      details: clearsSale ? { clearedSaleId: unit.sale_id } : '' });
    return describe(db, unit.id);
  }).immediate();
}

function getTimeline(db, unitId) {
  return db.prepare(`SELECT e.id,e.created_at,e.from_state,e.to_state,e.reason,e.sale_id,e.details,u.name user_name
    FROM product_unit_events e LEFT JOIN users u ON u.id=e.user_id WHERE e.unit_id=? ORDER BY e.id DESC LIMIT 200`).all(Number(unitId))
    .map(r => ({ ...r, from_label: STATES[r.from_state] || null, to_label: STATES[r.to_state] || r.to_state }));
}

module.exports = { STATES, HOLD, TRANSITIONS, ensureSchema, effectiveState, legacyStatus, recordEvent, describe, transition, getTimeline };
