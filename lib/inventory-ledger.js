'use strict';
// Libro de movimientos y auditoría del inventario (solo lectura). «Movimientos» une los movimientos de
// existencias con los cambios de estado de equipos, y «Auditoría» lista las acciones registradas sobre
// el inventario. El texto de auditoría que menciona costos o importes se oculta a quien no puede verlos.
const lifecycle = require('./unit-lifecycle');

const exists = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const norm = v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const PAGE_SIZES = [25, 50, 100, 200];
const MOVEMENT_TYPES = { entrada: 'Entrada', salida: 'Salida', ajuste: 'Ajuste', devolucion: 'Devolución', dano: 'Daño', perdida: 'Pérdida', estado: 'Cambio de estado de equipo' };
const AUDIT_ACTIONS = {
  ajuste_inventario: 'Ajuste de inventario', conteo_inventario_aplicado: 'Conteo físico aplicado', traslado_inventario: 'Traslado entre sucursales', equipo_cambio_estado: 'Cambio de estado de equipo',
  equipos_registrados: 'Equipos registrados', producto_creado: 'Producto creado', producto_actualizado: 'Producto actualizado', producto_eliminado: 'Producto eliminado', recomendacion_inventario: 'Recomendación de inventario',
  inventario_exportado: 'Inventario exportado', inventario_importado: 'Equipos importados', equipo_reservado: 'Equipo reservado', reserva_equipo_cancelada: 'Reserva de equipo cancelada', inventario_por_sucursal_activado: 'Inventario por sucursal activado', inventario_sucursal_activado: 'Inventario por sucursal activado', terminal_sucursal_asignada: 'Terminal asignada a sucursal',
};
const SENSITIVE = /costo|cost|rd\$|capital|margen|beneficio|aumento|disminuci/i;

function params(raw = {}) {
  const f = raw.filters && typeof raw.filters === 'object' ? raw.filters : {};
  const date = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
  const list = v => (Array.isArray(v) ? v.map(x => String(x).slice(0, 60)).slice(0, 20) : []);
  return { kind: raw.kind === 'auditoria' ? 'auditoria' : 'movimientos', search: String(raw.search || '').slice(0, 120),
    filters: { types: list(f.types), actions: list(f.actions), from: date(f.from), to: date(f.to) },
    sort: { key: ['date', 'product', 'type', 'qty', 'user', 'action'].includes(raw.sort?.key) ? raw.sort.key : 'date', dir: raw.sort?.dir === 'asc' ? 'asc' : 'desc' },
    page: Math.max(1, Math.floor(Number(raw.page) || 1)), pageSize: PAGE_SIZES.includes(Number(raw.pageSize)) ? Number(raw.pageSize) : 50 };
}

function movementRows(db, f) {
  const rows = [];
  const branchJoin = exists(db, 'inventory_branch_movement') ? 'LEFT JOIN inventory_branch_movement bm ON bm.movement_id=m.id LEFT JOIN branches b ON b.id=bm.branch_id' : '';
  if (!f.types.length || f.types.some(t => t !== 'estado')) {
    for (const r of db.prepare(`SELECT m.id,m.created_at date,m.type,m.qty,m.qty_before before,m.qty_after after,m.reason,m.sale_id,p.name product,p.code,u.name user${branchJoin ? ',b.name branch' : ",NULL branch"}
      FROM inventory_movements m JOIN products p ON p.id=m.product_id LEFT JOIN users u ON u.id=m.user_id ${branchJoin}`).all()) {
      if (f.types.length && !f.types.includes(r.type)) continue;
      rows.push({ id: `m${r.id}`, date: r.date, kind: 'stock', type: r.type, typeLabel: MOVEMENT_TYPES[r.type] || r.type, product: r.product, code: r.code, qty: r.qty, before: r.before, after: r.after,
        reason: r.reason || '', user: r.user || null, branch: r.branch || null, saleId: r.sale_id || null, imei: null });
    }
  }
  if ((!f.types.length || f.types.includes('estado')) && exists(db, 'product_unit_events')) {
    for (const r of db.prepare(`SELECT e.id,e.created_at date,e.from_state,e.to_state,e.reason,e.sale_id,p.name product,p.code,un.imei,un.serial,u.name user
      FROM product_unit_events e JOIN product_units un ON un.id=e.unit_id JOIN products p ON p.id=un.product_id LEFT JOIN users u ON u.id=e.user_id`).all())
      rows.push({ id: `e${r.id}`, date: r.date, kind: 'equipo', type: 'estado', typeLabel: `${lifecycle.STATES[r.from_state] ? lifecycle.STATES[r.from_state] + ' → ' : ''}${lifecycle.STATES[r.to_state] || r.to_state}`,
        product: r.product, code: r.code, qty: null, before: null, after: null, reason: r.reason || '', user: r.user || null, branch: null, saleId: r.sale_id || null, imei: r.imei || r.serial || null });
  }
  return rows;
}

function auditRows(db, f, canViewCosts) {
  const keys = Object.keys(AUDIT_ACTIONS); const marks = keys.map(() => '?').join(',');
  return db.prepare(`SELECT id,created_at date,user_name user,action,entity,entity_id,detail FROM audit_logs WHERE action IN (${marks})`).all(...keys)
    .filter(r => !f.actions.length || f.actions.includes(r.action))
    .map(r => ({ id: `a${r.id}`, date: r.date, user: r.user || null, action: r.action, actionLabel: AUDIT_ACTIONS[r.action], entity: r.entity || '', entityId: r.entity_id || null,
      detail: !canViewCosts && SENSITIVE.test(r.detail || '') ? '(oculto: incluye costos o importes)' : (r.detail || '') }));
}

function runLedger(db, raw, { canViewCosts = false } = {}) {
  const q = params(raw);
  let rows = q.kind === 'movimientos' ? movementRows(db, q.filters) : auditRows(db, q.filters, canViewCosts);
  rows = rows.filter(r => (!q.filters.from || String(r.date).slice(0, 10) >= q.filters.from) && (!q.filters.to || String(r.date).slice(0, 10) <= q.filters.to));
  const tokens = norm(q.search).split(/\s+/).filter(Boolean);
  if (tokens.length) rows = rows.filter(r => { const hay = norm([r.product, r.code, r.imei, r.reason, r.user, r.branch, r.typeLabel, r.actionLabel, r.detail, r.entity].join(' ')); return tokens.every(t => hay.includes(t)); });
  const key = { date: 'date', product: 'product', type: q.kind === 'movimientos' ? 'typeLabel' : 'actionLabel', qty: 'qty', user: 'user', action: 'actionLabel' }[q.sort.key];
  rows.sort((a, b) => { const av = a[key], bv = b[key]; if (av == null && bv == null) return 0; if (av == null) return 1; if (bv == null) return -1;
    const r = typeof av === 'number' ? av - bv : String(av).localeCompare(String(bv), 'es', { numeric: true }); return (q.sort.dir === 'desc' ? -r : r) || String(b.id).localeCompare(String(a.id)); });
  const total = rows.length; const pages = Math.max(1, Math.ceil(total / q.pageSize)); const page = Math.min(q.page, pages);
  return { query: q, total, page, pages, pageSize: q.pageSize, rows: rows.slice((page - 1) * q.pageSize, page * q.pageSize),
    meta: { types: Object.entries(MOVEMENT_TYPES).map(([key, label]) => ({ key, label })), actions: Object.entries(AUDIT_ACTIONS).map(([key, label]) => ({ key, label })), pageSizes: PAGE_SIZES } };
}

module.exports = { runLedger, MOVEMENT_TYPES, AUDIT_ACTIONS };
