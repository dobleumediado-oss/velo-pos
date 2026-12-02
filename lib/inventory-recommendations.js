'use strict';
// Motor determinista de recomendaciones. Cada una indica tipo, severidad, motivo, datos de origen,
// impacto (si es calculable), registros afectados, acción sugerida, fecha y estado. Nunca modifica
// precios, costos ni existencias: solo propone, y una persona la resuelve, pospone o descarta.
const finance = require('./inventory-finance');
const { getReplenishment } = require('./inventory-replenishment');

const exists = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const STATUSES = ['abierta', 'resuelta', 'descartada', 'pospuesta'];
const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 };
const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const luhn = digits => { let sum = 0; for (let i = 0; i < digits.length; i++) { let d = Number(digits[digits.length - 1 - i]); if (i % 2) { d *= 2; if (d > 9) d -= 9; } sum += d; } return sum % 10 === 0; };

function ensureSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS inventory_recommendations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, rec_key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, category TEXT NOT NULL,
    severity TEXT NOT NULL CHECK(severity IN ('high','medium','low')), title TEXT NOT NULL, reason TEXT NOT NULL,
    data TEXT NOT NULL DEFAULT '{}', impact REAL, impact_label TEXT, records TEXT NOT NULL DEFAULT '[]', action TEXT NOT NULL DEFAULT '',
    requires_costs INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'abierta' CHECK(status IN ('abierta','resuelta','descartada','pospuesta')),
    snoozed_until TEXT, note TEXT NOT NULL DEFAULT '', resolved_by INTEGER REFERENCES users(id), resolved_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    CREATE INDEX IF NOT EXISTS idx_inventory_recommendations_status ON inventory_recommendations(status,severity);`);
}

const setting = (db, key, fallback) => {
  const row = exists(db, 'settings') ? db.prepare('SELECT value FROM settings WHERE key=?').get(key) : null;
  const n = Number(row?.value); return Number.isFinite(n) && n > 0 ? n : fallback;
};

// Candidatas calculadas a partir de datos reales (sin escribir nada).
function buildCandidates(db, { days = 90 } = {}) {
  const out = [];
  const add = c => out.push({ requiresCosts: false, impact: null, impactLabel: '', action: '', ...c });
  const { lines } = finance.buildValuationLines(db, {});
  const rec = (p) => [{ type: 'product', id: p.id, name: p.name, code: p.code }];
  for (const l of lines) {
    if (l.negative) add({ key: `price_below_cost:${l.id}`, kind: 'price_below_cost', category: 'financiera', severity: 'high', requiresCosts: true,
      title: `Precio por debajo del costo: ${l.name}`, reason: `El precio neto de lista (${round2(l.unitNet)}) es menor que el costo registrado (${round2(l.avgCost)}).`,
      data: { netPrice: round2(l.unitNet), cost: round2(l.avgCost), qty: l.qty }, impact: round2((l.avgCost - l.unitNet) * l.qty), impactLabel: 'Pérdida potencial si se vende todo', records: rec(l),
      action: 'Revisar el precio o el costo del producto.' });
    if (l.costMissing) add({ key: `cost_incomplete:${l.id}`, kind: 'cost_incomplete', category: 'financiera', severity: 'medium', requiresCosts: true,
      title: `Costo incompleto: ${l.name}`, reason: 'Tiene existencias pero el costo registrado es cero; su margen no es confiable.', data: { qty: l.qty }, records: rec(l), action: 'Registrar el costo de adquisición.' });
    if (l.priceMissing) add({ key: `no_price:${l.id}`, kind: 'no_price', category: 'financiera', severity: 'medium',
      title: `Sin precio de venta: ${l.name}`, reason: 'Tiene existencias pero no tiene precio de venta.', data: { qty: l.qty }, records: rec(l), action: 'Definir el precio de venta.' });
    if (!l.costMissing && l.wholesale > 0 && l.wholesaleNet < l.avgCost) add({ key: `wholesale_below_cost:${l.id}`, kind: 'wholesale_below_cost', category: 'financiera', severity: 'high', requiresCosts: true,
      title: `Precio mayorista por debajo del costo: ${l.name}`, reason: `El precio mayorista neto (${round2(l.wholesaleNet)}) es menor que el costo (${round2(l.avgCost)}).`,
      data: { wholesaleNet: round2(l.wholesaleNet), cost: round2(l.avgCost) }, records: rec(l), action: 'Corregir el precio mayorista.' });
  }
  const val = finance.getValuation(db, { canViewCosts: true });
  const capital = val.financial.capitalInvested;
  // Concentración de capital por marca.
  const brandLimit = setting(db, 'inventory_brand_concentration_pct', 50);
  if (val.financial.byBrand.length >= 2) for (const b of val.financial.byBrand) if (b.capitalSharePct != null && b.capitalSharePct >= brandLimit)
    add({ key: `brand_concentration:${b.brand}`, kind: 'brand_concentration', category: 'oportunidad', severity: 'medium', requiresCosts: true,
      title: `Capital concentrado en ${b.brand}`, reason: `${b.capitalSharePct}% del capital invertido está en esta marca (límite ${brandLimit}%).`, data: { brand: b.brand, share: b.capitalSharePct, capital: b.capital },
      impact: b.capital, impactLabel: 'Capital en la marca', records: [{ type: 'brand', name: b.brand }], action: 'Revisar la diversificación de compras.' });
  // Capital inmovilizado: equipos con más de 180 días.
  const aging = finance.getAging(db, { canViewCosts: true });
  const oldBucket = aging.serialized.buckets[aging.serialized.buckets.length - 1]; const oldShare = capital > 0 ? (oldBucket.capital / capital) * 100 : 0;
  const agedLimit = setting(db, 'inventory_aged_capital_pct', 25);
  if (oldBucket.units > 0 && oldShare >= agedLimit) add({ key: 'capital_immobilized', kind: 'capital_immobilized', category: 'financiera', severity: 'high', requiresCosts: true,
    title: 'Capital inmovilizado elevado', reason: `${round2(oldShare)}% del capital está en equipos con más de 180 días en inventario (límite ${agedLimit}%).`,
    data: { units: oldBucket.units, capital: oldBucket.capital, share: round2(oldShare) }, impact: oldBucket.capital, impactLabel: 'Capital en equipos con más de 180 días', records: [], action: 'Valorar promoción o liquidación de esos equipos.' });
  // Reposición y exceso (desde el motor de reposición).
  const repl = getReplenishment(db, { days });
  for (const i of repl.items || []) {
    const r = [{ type: 'product', id: i.productId, name: i.name, code: i.code }];
    if (i.kind === 'agotado_con_demanda') add({ key: `restock:${i.productId}`, kind: 'restock', category: 'operativa', severity: 'high', title: `Agotado con demanda: ${i.name}`,
      reason: `Se vendieron ${i.qtySold} en el período y no quedan existencias.`, data: { qtySold: i.qtySold, suggested: i.suggestedQty, incoming: i.incoming }, records: r, action: i.suggestedQty ? `Considerar comprar ${i.suggestedQty}.` : 'Ya hay compras pendientes.' });
    else if (i.kind === 'demanda_comprobada') add({ key: `restock:${i.productId}`, kind: 'restock', category: 'operativa', severity: i.coverageDays != null && i.coverageDays <= 7 ? 'high' : 'medium',
      title: `Reposición sugerida: ${i.name}`, reason: `Cobertura de ${i.coverageDays} día(s) con ${i.qtySold} vendidos en el período.`, data: { suggested: i.suggestedQty, coverageDays: i.coverageDays, incoming: i.incoming }, records: r, action: `Considerar comprar ${i.suggestedQty}.` });
    else if (i.kind === 'sobreinventario') add({ key: `overstock:${i.productId}`, kind: 'overstock', category: 'oportunidad', severity: 'low', title: `Exceso de inventario: ${i.name}`,
      reason: i.coverageDays != null ? `Cobertura de ${i.coverageDays} días.` : `${i.stock} en existencia sin ventas en los últimos ${i.daysSinceLastSale ?? '—'} días.`, data: { stock: i.stock, coverageDays: i.coverageDays }, records: r, action: 'Evaluar promoción y evitar nuevas compras.' });
  }
  const restocked = new Set(out.filter(c => c.kind === 'restock').map(c => c.records[0].id));
  for (const l of lines) { const min = l.stockMin || 5; if (!l.serialized && l.qty <= min && !restocked.has(l.id)) add({ key: `low_stock:${l.id}`, kind: 'low_stock', category: 'operativa', severity: 'medium',
    title: `Stock bajo: ${l.name}`, reason: `Quedan ${l.qty} y el mínimo es ${min}.`, data: { qty: l.qty, minimum: min }, records: rec(l), action: 'Revisar si conviene reponer (no tiene ventas recientes que lo justifiquen).' }); }
  // Equipos: diagnóstico pendiente e IMEI con formato inconsistente.
  if (exists(db, 'product_units') && db.prepare("SELECT 1 FROM pragma_table_info('product_units') WHERE name='lifecycle_state'").get()) {
    for (const u of db.prepare(`SELECT u.id,u.imei,p.name,u.lifecycle_state,
        CAST(julianday('now','localtime') - julianday(COALESCE((SELECT MAX(created_at) FROM product_unit_events e WHERE e.unit_id=u.id),u.received_at)) AS INTEGER) days
      FROM product_units u JOIN products p ON p.id=u.product_id WHERE u.status='servicio' AND u.lifecycle_state IN ('recibido','pendiente_inspeccion','en_diagnostico')`).all())
      if (u.days >= 3) add({ key: `diagnosis_pending:${u.id}`, kind: 'diagnosis_pending', category: 'operativa', severity: u.days >= 10 ? 'high' : 'medium', title: `Diagnóstico pendiente: ${u.name}`,
        reason: `El equipo ${u.imei || '#' + u.id} lleva ${u.days} día(s) sin salir de «${u.lifecycle_state.replace(/_/g, ' ')}».`, data: { days: u.days, state: u.lifecycle_state }, records: [{ type: 'unit', id: u.id, name: u.imei || '#' + u.id }], action: 'Completar la inspección o el diagnóstico.' });
    for (const u of db.prepare("SELECT u.id,u.imei,p.name FROM product_units u JOIN products p ON p.id=u.product_id WHERE u.imei IS NOT NULL AND TRIM(u.imei)<>'' AND u.status!='vendido'").all()) {
      const digits = String(u.imei).trim();
      if (!/^\d{15}$/.test(digits) || !luhn(digits)) add({ key: `imei_invalid:${u.id}`, kind: 'imei_invalid', category: 'operativa', severity: 'low', title: `IMEI con formato inconsistente: ${u.name}`,
        reason: `«${digits}» no es un IMEI de 15 dígitos válido (puede ser un serial; verifica el dato).`, data: { imei: digits }, records: [{ type: 'unit', id: u.id, name: digits }], action: 'Verificar el IMEI o registrarlo como serial.' });
    }
    // Liquidación: modelos con equipos de más de 180 días.
    for (const r of db.prepare(`SELECT p.id,p.name,COUNT(*) n,SUM(u.unit_cost) capital FROM product_units u JOIN products p ON p.id=u.product_id
      WHERE u.status='en_stock' AND u.received_at IS NOT NULL AND julianday('now','localtime') - julianday(u.received_at) > 180 GROUP BY p.id`).all())
      add({ key: `liquidation:${r.id}`, kind: 'liquidation', category: 'oportunidad', severity: 'medium', requiresCosts: true, title: `Candidato a liquidación: ${r.name}`,
        reason: `${r.n} equipo(s) llevan más de 180 días en inventario.`, data: { units: r.n, capital: round2(r.capital) }, impact: round2(r.capital), impactLabel: 'Capital en esos equipos', records: [{ type: 'product', id: r.id, name: r.name }], action: 'Valorar promoción o liquidación (no se cambian precios automáticamente).' });
  }
  // Reservas de equipos que vencen en las próximas 24 horas.
  if (exists(db, 'unit_reservations')) for (const r of require('./unit-reservations').expiringSoon(db, { hours: 24 }))
    add({ key: `reservation_expiring:${r.id}`, kind: 'reservation_expiring', category: 'operativa', severity: r.hoursLeft <= 6 ? 'high' : 'medium', title: `Reserva por vencer: ${r.product}`,
      reason: `El equipo ${r.imei || '#' + r.unitId} está reservado para ${r.customer} y la reserva vence en ${Math.max(0, r.hoursLeft)} hora(s).`, data: { hoursLeft: r.hoursLeft, expiresAt: r.expiresAt }, records: [{ type: 'unit', id: r.unitId, name: r.imei || '#' + r.unitId }], action: 'Confirmar con el cliente o dejar que se libere.' });
  // Conteo físico en borrador abandonado.
  if (exists(db, 'inventory_counts')) for (const c of db.prepare("SELECT id,CAST(julianday('now','localtime')-julianday(created_at) AS INTEGER) days FROM inventory_counts WHERE status='borrador'").all())
    if (c.days >= 7) add({ key: `count_stale:${c.id}`, kind: 'count_stale', category: 'operativa', severity: 'medium', title: `Conteo físico #${c.id} sin terminar`, reason: `Lleva ${c.days} días en borrador; sus cifras pueden estar desactualizadas.`,
      data: { days: c.days }, records: [], action: 'Terminar, actualizar o descartar el conteo.' });
  return out;
}

// Sincroniza las recomendaciones con la situación actual sin duplicar ni reabrir lo descartado.
function refresh(db, { days = 90 } = {}) {
  ensureSchema(db);
  const candidates = buildCandidates(db, { days });
  return db.transaction(() => {
    const byKey = new Map(candidates.map(c => [c.key, c]));
    const existing = new Map(db.prepare('SELECT id,rec_key,status,snoozed_until FROM inventory_recommendations').all().map(r => [r.rec_key, r]));
    const now = db.prepare("SELECT datetime('now','localtime') d").get().d;
    let created = 0, reopened = 0, closed = 0;
    const upsert = db.prepare(`UPDATE inventory_recommendations SET severity=?,title=?,reason=?,data=?,impact=?,impact_label=?,records=?,action=?,requires_costs=?,updated_at=datetime('now','localtime') WHERE id=?`);
    for (const c of candidates) {
      const row = existing.get(c.key); const fields = [c.severity, c.title, c.reason, JSON.stringify(c.data || {}), c.impact, c.impactLabel, JSON.stringify(c.records || []), c.action, c.requiresCosts ? 1 : 0];
      if (!row) {
        db.prepare(`INSERT INTO inventory_recommendations(rec_key,kind,category,severity,title,reason,data,impact,impact_label,records,action,requires_costs) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(c.key, c.kind, c.category, c.severity, c.title, c.reason, JSON.stringify(c.data || {}), c.impact, c.impactLabel, JSON.stringify(c.records || []), c.action, c.requiresCosts ? 1 : 0); created++;
      } else if (row.status === 'abierta') upsert.run(...fields, row.id);
      else if (row.status === 'pospuesta' && row.snoozed_until && row.snoozed_until <= now) { upsert.run(...fields, row.id); db.prepare("UPDATE inventory_recommendations SET status='abierta',snoozed_until=NULL WHERE id=?").run(row.id); reopened++; }
      else if (row.status === 'resuelta') { upsert.run(...fields, row.id); db.prepare("UPDATE inventory_recommendations SET status='abierta',note='Reabierta: la condición persiste',resolved_at=NULL,resolved_by=NULL WHERE id=?").run(row.id); reopened++; }
      // descartada: se respeta la decisión; pospuesta vigente: se respeta el aplazamiento.
    }
    for (const row of existing.values()) if (['abierta', 'pospuesta'].includes(row.status) && !byKey.has(row.rec_key)) {
      db.prepare("UPDATE inventory_recommendations SET status='resuelta',note='La condición ya no se cumple',resolved_at=datetime('now','localtime'),updated_at=datetime('now','localtime') WHERE id=?").run(row.id); closed++;
    }
    return { created, reopened, closed, total: candidates.length };
  }).immediate();
}

function list(db, { status = 'abierta', canViewCosts = false, limit = 200 } = {}) {
  ensureSchema(db);
  const where = STATUSES.includes(status) ? 'WHERE status=?' : 'WHERE 1=1'; const params = STATUSES.includes(status) ? [status] : [];
  const rows = db.prepare(`SELECT * FROM inventory_recommendations ${where} ${canViewCosts ? '' : 'AND requires_costs=0'} ORDER BY created_at DESC LIMIT ?`).all(...params, Math.min(500, limit));
  return rows.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || (b.impact || 0) - (a.impact || 0)).map(r => ({
    id: r.id, kind: r.kind, category: r.category, severity: r.severity, title: r.title, reason: r.reason, data: JSON.parse(r.data), records: JSON.parse(r.records),
    action: r.action, status: r.status, snoozedUntil: r.snoozed_until, note: r.note, date: r.created_at, updatedAt: r.updated_at, resolvedAt: r.resolved_at,
    ...(canViewCosts ? { impact: r.impact, impactLabel: r.impact_label } : {}) }));
}

function counts(db, { canViewCosts = false } = {}) {
  ensureSchema(db);
  const rows = db.prepare(`SELECT severity,COUNT(*) n FROM inventory_recommendations WHERE status='abierta' ${canViewCosts ? '' : 'AND requires_costs=0'} GROUP BY severity`).all();
  return Object.fromEntries(['high', 'medium', 'low'].map(k => [k, rows.find(r => r.severity === k)?.n || 0]));
}

// Resolver, descartar o posponer: requiere usuario y, para descartar, un motivo.
function setStatus(db, { id, status, note = '', snoozeDays = 7, userId, canViewCosts = false }) {
  if (!['resuelta', 'descartada', 'pospuesta', 'abierta'].includes(status)) throw new Error('Estado no válido');
  const text = String(note || '').trim().slice(0, 300);
  if (status === 'descartada' && text.length < 3) throw new Error('Indica por qué se descarta (mínimo 3 letras)');
  return db.transaction(() => {
    const row = db.prepare('SELECT id,requires_costs FROM inventory_recommendations WHERE id=?').get(Number(id));
    if (!row || (row.requires_costs && !canViewCosts)) throw new Error('Recomendación no encontrada');
    const days = Math.max(1, Math.min(90, Number(snoozeDays) || 7));
    db.prepare(`UPDATE inventory_recommendations SET status=?,note=?,snoozed_until=${status === 'pospuesta' ? "datetime('now','localtime','+" + days + " days')" : 'NULL'},
      resolved_by=?,resolved_at=${status === 'abierta' ? 'NULL' : "datetime('now','localtime')"},updated_at=datetime('now','localtime') WHERE id=?`).run(status, text, status === 'abierta' ? null : Number(userId), row.id);
    return list(db, { status: 'all', canViewCosts, limit: 500 }).find(r => r.id === row.id);
  }).immediate();
}

module.exports = { ensureSchema, buildCandidates, refresh, list, counts, setStatus, STATUSES };
