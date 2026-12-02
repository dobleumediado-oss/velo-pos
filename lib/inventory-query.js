'use strict';
// Consulta del inventario TECH en el servidor: busca por varios atributos (sin importar acentos ni
// mayúsculas), filtra, ordena y pagina ANTES de enviar nada a la pantalla. Los costos, márgenes y
// beneficios solo existen en la respuesta si el usuario puede verlos; los filtros y ordenamientos por
// costo se ignoran sin ese permiso (nunca se puede deducir un costo ordenando o filtrando).
const lifecycle = require('./unit-lifecycle');
const { branchModeActive } = require('./inventory-terminal-branch');

const exists = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const norm = v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const netOf = (price, taxable, taxPct) => { const g = Number(price) || 0; return Number(taxable) !== 0 && Number(taxPct) > 0 ? g / (1 + Number(taxPct) / 100) : g; };
const PAGE_SIZES = [25, 50, 100, 200];

// Catálogo de columnas por vista (la pantalla muestra solo las que se eligen).
const COLUMNS = {
  productos: [
    { id: 'producto', label: 'Producto', sort: 'name', default: true }, { id: 'marca', label: 'Marca', sort: 'brand', default: true }, { id: 'modelo', label: 'Modelo', sort: 'model' },
    { id: 'categoria', label: 'Categoría', sort: 'category' }, { id: 'condicion', label: 'Condición', sort: 'condition' }, { id: 'tipo', label: 'Tipo' },
    { id: 'codigo', label: 'SKU / código', sort: 'code' }, { id: 'barcode', label: 'Código de barras' },
    { id: 'fisico', label: 'Stock físico', sort: 'physical', default: true }, { id: 'reservado', label: 'Reservado', sort: 'reserved' }, { id: 'disponible', label: 'Disponible', sort: 'available', default: true },
    { id: 'minimo', label: 'Mínimo', sort: 'minimum' }, { id: 'costo', label: 'Costo', sort: 'cost', costs: true }, { id: 'precio', label: 'Precio de venta', sort: 'price', default: true },
    { id: 'mayorista', label: 'Precio mayorista', sort: 'wholesale' }, { id: 'beneficio', label: 'Beneficio potencial', sort: 'profit', costs: true }, { id: 'margen', label: 'Margen', sort: 'margin', costs: true },
    { id: 'ultima_venta', label: 'Última venta', sort: 'lastSale' }, { id: 'ultimo_movimiento', label: 'Último movimiento', sort: 'lastMovement' },
    { id: 'proveedor', label: 'Proveedor', sort: 'supplier' }, { id: 'ubicacion', label: 'Ubicación' }, { id: 'estado', label: 'Estado', sort: 'status', default: true },
  ],
  equipos: [
    { id: 'equipo', label: 'Equipo', sort: 'name', default: true }, { id: 'imei', label: 'IMEI', sort: 'imei', default: true }, { id: 'serial', label: 'Serial', sort: 'serial' },
    { id: 'marca', label: 'Marca', sort: 'brand' }, { id: 'modelo', label: 'Modelo', sort: 'model' }, { id: 'variante', label: 'Variante', sort: 'variant', default: true },
    { id: 'condicion', label: 'Condición', sort: 'condition', default: true }, { id: 'bateria', label: 'Batería', sort: 'battery' }, { id: 'estado', label: 'Estado', sort: 'state', default: true },
    { id: 'sucursal', label: 'Sucursal', sort: 'branch' }, { id: 'proveedor', label: 'Proveedor', sort: 'supplier' }, { id: 'ingreso', label: 'Ingreso', sort: 'receivedAt' },
    { id: 'antiguedad', label: 'Antigüedad', sort: 'age', default: true }, { id: 'garantia', label: 'Garantía', sort: 'warrantyUntil' },
    { id: 'costo', label: 'Costo', sort: 'cost', costs: true }, { id: 'precio', label: 'Precio de venta', sort: 'price', default: true },
    { id: 'beneficio', label: 'Beneficio potencial', sort: 'profit', costs: true }, { id: 'margen', label: 'Margen', sort: 'margin', costs: true },
  ],
};
COLUMNS.agrupada = [
  { id: 'modelo', label: 'Marca / modelo', sort: 'name', default: true }, { id: 'referencias', label: 'Referencias', sort: 'references', default: true },
  { id: 'fisico', label: 'Unidades', sort: 'physical', default: true }, { id: 'disponible', label: 'Disponible', sort: 'available', default: true },
  { id: 'costo', label: 'Capital', sort: 'capital', costs: true, default: true }, { id: 'valor', label: 'Valor comercial', sort: 'value', costs: true }, { id: 'margen', label: 'Margen', sort: 'margin', costs: true },
];
const VIEWS = Object.keys(COLUMNS);
const COST_FILTERS = ['costMin', 'costMax', 'marginMin', 'marginMax', 'negativeMargin'];

function allowedColumns(view, canViewCosts) { return (COLUMNS[view] || []).filter(c => canViewCosts || !c.costs); }

function sanitizeParams(p = {}, canViewCosts = false) {
  const view = VIEWS.includes(p.view) ? p.view : 'productos';
  const cols = COLUMNS[view]; const sortCol = cols.find(c => c.sort && c.sort === p.sort?.key && (canViewCosts || !c.costs));
  const filters = {}; const f = p.filters && typeof p.filters === 'object' ? p.filters : {};
  const list = v => (Array.isArray(v) ? v.map(x => String(x).slice(0, 80)).slice(0, 50) : []);
  const numv = v => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  for (const k of ['statuses', 'brands', 'categories', 'conditions', 'states']) if (list(f[k]).length) filters[k] = list(f[k]);
  for (const k of ['priceMin', 'priceMax', 'costMin', 'costMax', 'marginMin', 'marginMax', 'batteryMin', 'batteryMax', 'ageMin', 'ageMax', 'noRotationDays', 'branchId']) { const n = numv(f[k]); if (n != null) filters[k] = n; }
  for (const k of ['negativeMargin', 'lowStock']) if (f[k] === true) filters[k] = true;
  if (['serializado', 'cantidad'].includes(f.type)) filters.type = f.type;
  if (['vigente', 'vencida', 'sin'].includes(f.warranty)) filters.warranty = f.warranty;
  if (!canViewCosts) for (const k of COST_FILTERS) delete filters[k];
  return { view, search: String(p.search || '').slice(0, 120), filters, sort: { key: sortCol ? sortCol.sort : cols[0].sort, dir: p.sort?.dir === 'desc' ? 'desc' : 'asc' },
    page: Math.max(1, Math.floor(Number(p.page) || 1)), pageSize: PAGE_SIZES.includes(Number(p.pageSize)) ? Number(p.pageSize) : 50 };
}

function loadProductRows(db, { branchId, periodDays }) {
  const products = db.prepare(`SELECT id,code,barcode,name,brand,model,category,condition,cost,price,wholesale,taxable,tax_pct,stock,stock_min,COALESCE(serialized,0) serialized FROM products WHERE active=1`).all();
  const scoped = branchModeActive(db) && Number.isInteger(branchId) && branchId > 0;
  const missingJoin = exists(db, 'inventory_unit_missing') ? 'AND NOT EXISTS (SELECT 1 FROM inventory_unit_missing m WHERE m.unit_id=u.id AND m.active=1)' : '';
  const unitsBy = new Map();
  for (const u of db.prepare(`SELECT u.id,u.product_id,u.imei,u.serial,u.unit_cost FROM product_units u ${scoped ? 'JOIN inventory_branch_opening_unit b ON b.unit_id=u.id AND b.branch_id=' + Number(branchId) : ''} WHERE u.status='en_stock' ${missingJoin}`).all()) {
    if (!unitsBy.has(u.product_id)) unitsBy.set(u.product_id, []); unitsBy.get(u.product_id).push(u);
  }
  const allUnitIds = new Map(); // IMEI/serial de TODAS las unidades del producto, para que la búsqueda por IMEI lo encuentre aunque esté vendido
  const hasImei2 = !!db.prepare("SELECT 1 FROM pragma_table_info('product_units') WHERE name='imei2'").get();
  for (const u of db.prepare(`SELECT product_id,imei,serial${hasImei2 ? ',imei2' : ''} FROM product_units`).all()) { const a = allUnitIds.get(u.product_id) || []; a.push(u.imei || '', u.serial || '', u.imei2 || ''); allUnitIds.set(u.product_id, a); }
  const branchQty = scoped ? new Map(db.prepare('SELECT product_id,quantity FROM inventory_branch_opening WHERE branch_id=?').all(branchId).map(r => [r.product_id, Number(r.quantity)])) : null;
  const reserved = new Map(); const addRes = (id, n) => reserved.set(id, (reserved.get(id) || 0) + Number(n));
  if (exists(db, 'checkout_order_items')) for (const r of db.prepare("SELECT i.product_id,SUM(i.qty) n FROM checkout_order_items i JOIN checkout_orders o ON o.id=i.order_id WHERE o.status='pending' AND o.expires_at>datetime('now','localtime') GROUP BY i.product_id").all()) addRes(r.product_id, r.n);
  if (exists(db, 'service_order_items')) for (const r of db.prepare("SELECT product_id,SUM(qty_reserved) n FROM service_order_items WHERE reservation_status='reserved' AND product_id IS NOT NULL GROUP BY product_id").all()) addRes(r.product_id, r.n);
  const lastSale = new Map(db.prepare("SELECT i.product_id,MAX(s.created_at) d FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.type='factura' AND s.status IN ('completed','returned') GROUP BY i.product_id").all().map(r => [r.product_id, r.d]));
  const lastMove = new Map(db.prepare('SELECT product_id,MAX(created_at) d FROM inventory_movements GROUP BY product_id').all().map(r => [r.product_id, r.d]));
  const supplier = new Map(); if (exists(db, 'purchase_items')) for (const r of db.prepare('SELECT i.product_id,o.supplier_name,o.id FROM purchase_items i JOIN purchase_orders o ON o.id=i.purchase_order_id WHERE i.product_id IS NOT NULL ORDER BY o.id').all()) if (r.supplier_name) supplier.set(r.product_id, r.supplier_name);
  const today = db.prepare("SELECT julianday('now','localtime') d").get().d; const dayOf = db.prepare('SELECT julianday(?) d');
  const branchName = scoped ? db.prepare('SELECT name FROM branches WHERE id=?').get(branchId)?.name || null : null;
  return products.map(p => {
    const owned = p.serialized ? unitsBy.get(p.id) || [] : null;
    const physical = p.serialized ? owned.length : (branchQty ? branchQty.get(p.id) || 0 : Number(p.stock) || 0);
    const res = reserved.get(p.id) || 0; const available = Math.max(0, physical - res);
    const cost = p.serialized ? (owned.length ? owned.reduce((s, u) => s + (Number(u.unit_cost) || 0), 0) / owned.length : 0) : Number(p.cost) || 0;
    const net = netOf(p.price, p.taxable, p.tax_pct); const profit = net - cost; const min = Number(p.stock_min) || 5;
    const sale = lastSale.get(p.id) || null; const status = physical <= 0 ? 'agotado' : physical <= min ? 'bajo' : 'ok';
    return { id: p.id, name: p.name, code: p.code || '', barcode: p.barcode || '', brand: (p.brand || '').trim(), model: (p.model || '').trim(), category: p.category || '', condition: p.condition || 'nuevo',
      type: p.serialized ? 'serializado' : 'cantidad', serialized: !!p.serialized, physical, reserved: res, available, minimum: min, price: Number(p.price) || 0, wholesale: Number(p.wholesale) || 0,
      cost: round2(cost), netPrice: round2(net), profit: round2(profit), margin: net > 0 ? round2((profit / net) * 100) : null, lastSale: sale, lastMovement: lastMove.get(p.id) || null, supplier: supplier.get(p.id) || null,
      location: branchName, status, daysSinceSale: sale ? Math.max(0, Math.floor(today - dayOf.get(sale).d)) : null,
      _search: norm([p.name, p.code, p.barcode, p.brand, p.model, p.category, supplier.get(p.id), ...(allUnitIds.get(p.id) || [])].join(' ')) };
  });
}

function loadUnitRows(db, { branchId }) {
  const hasLife = !!db.prepare("SELECT 1 FROM pragma_table_info('product_units') WHERE name='lifecycle_state'").get();
  const hasAdv = !!db.prepare("SELECT 1 FROM pragma_table_info('product_units') WHERE name='imei2'").get();
  const scoped = branchModeActive(db) ? true : false;
  const rows = db.prepare(`SELECT u.id,u.product_id,u.imei,u.serial,u.condition,u.grade,u.color,u.capacity,u.battery_health,u.unit_cost,u.status,${hasLife ? 'u.lifecycle_state' : 'NULL AS lifecycle_state'},${hasAdv ? 'u.imei2,u.extra_json,' : ''}
      u.received_at,u.warranty_until,u.supplier_id,u.purchase_order_id,p.name,p.brand,p.model,p.price,p.taxable,p.tax_pct${scoped ? ',b.branch_id,br.name AS branch_name' : ''}
    FROM product_units u JOIN products p ON p.id=u.product_id ${scoped ? 'LEFT JOIN inventory_branch_opening_unit b ON b.unit_id=u.id LEFT JOIN branches br ON br.id=b.branch_id' : ''} WHERE p.active=1`).all();
  const sup = new Map(); if (exists(db, 'suppliers')) for (const r of db.prepare('SELECT id,name FROM suppliers').all()) sup.set(r.id, r.name);
  const po = new Map(); if (exists(db, 'purchase_orders')) for (const r of db.prepare('SELECT id,supplier_name FROM purchase_orders').all()) po.set(r.id, r.supplier_name);
  const today = db.prepare("SELECT julianday('now','localtime') d").get().d; const dayOf = db.prepare('SELECT julianday(?) d'); const todayStr = db.prepare("SELECT date('now','localtime') d").get().d;
  return rows.filter(u => !(Number.isInteger(branchId) && branchId > 0 && scoped) || Number(u.branch_id) === branchId).map(u => {
    const state = lifecycle.effectiveState(u); const net = netOf(u.price, u.taxable, u.tax_pct); const cost = Number(u.unit_cost) || 0; const profit = net - cost;
    const age = u.received_at ? Math.max(0, Math.floor(today - dayOf.get(u.received_at).d)) : null;
    const supplier = (u.supplier_id && sup.get(u.supplier_id)) || (u.purchase_order_id && po.get(u.purchase_order_id)) || null;
    const warranty = !u.warranty_until ? 'sin' : String(u.warranty_until) >= todayStr ? 'vigente' : 'vencida';
    return { id: u.id, productId: u.product_id, name: u.name, imei: u.imei || '', serial: u.serial || '', brand: (u.brand || '').trim(), model: (u.model || '').trim(),
      variant: [u.capacity, u.color].filter(Boolean).join(' · '), condition: u.condition || '', grade: u.grade || '', battery: u.battery_health == null ? null : Number(u.battery_health),
      state, stateLabel: lifecycle.STATES[state], branch: u.branch_name || null, supplier, receivedAt: u.received_at || null, age, warrantyUntil: u.warranty_until || null, warranty,
      price: Number(u.price) || 0, cost: round2(cost), profit: round2(profit), margin: net > 0 ? round2((profit / net) * 100) : null,
      _search: norm([u.imei, u.imei2, u.serial, u.name, u.brand, u.model, u.color, u.capacity, u.condition, u.grade, supplier, u.branch_name, lifecycle.STATES[state], ...Object.values(require('./unit-attributes').parse(u.extra_json))].join(' ')) };
  });
}

const SORTERS = { name: 'name', brand: 'brand', model: 'model', category: 'category', condition: 'condition', code: 'code', physical: 'physical', reserved: 'reserved', available: 'available', minimum: 'minimum', cost: 'cost',
  price: 'price', wholesale: 'wholesale', profit: 'profit', margin: 'margin', lastSale: 'lastSale', lastMovement: 'lastMovement', supplier: 'supplier', status: 'status', imei: 'imei', serial: 'serial', variant: 'variant',
  battery: 'battery', state: 'stateLabel', branch: 'branch', receivedAt: 'receivedAt', age: 'age', warrantyUntil: 'warrantyUntil', references: 'references', capital: 'capital', value: 'value' };

function applyFilters(rows, view, f, tokens) {
  const inList = (v, list) => !list || list.some(x => norm(x) === norm(v));
  return rows.filter(r => {
    if (tokens.length && !tokens.every(t => r._search.includes(t))) return false;
    if (!inList(r.brand, f.brands) || !inList(r.condition, f.conditions)) return false;
    if (f.priceMin != null && r.price < f.priceMin) return false; if (f.priceMax != null && r.price > f.priceMax) return false;
    if (f.costMin != null && r.cost < f.costMin) return false; if (f.costMax != null && r.cost > f.costMax) return false;
    if (f.marginMin != null && (r.margin == null || r.margin < f.marginMin)) return false; if (f.marginMax != null && (r.margin == null || r.margin > f.marginMax)) return false;
    if (f.negativeMargin && !(r.margin != null && r.margin < 0)) return false;
    if (view === 'productos') {
      if (f.statuses && !f.statuses.includes(r.status)) return false; if (f.categories && !inList(r.category, f.categories)) return false;
      if (f.type && r.type !== f.type) return false; if (f.lowStock && r.status !== 'bajo') return false;
      if (f.noRotationDays != null && !(r.physical > 0 && (r.daysSinceSale == null || r.daysSinceSale > f.noRotationDays))) return false;
    } else {
      if (f.states && !f.states.includes(r.state)) return false; if (f.warranty && r.warranty !== f.warranty) return false;
      if (f.batteryMin != null && (r.battery == null || r.battery < f.batteryMin)) return false; if (f.batteryMax != null && (r.battery == null || r.battery > f.batteryMax)) return false;
      if (f.ageMin != null && (r.age == null || r.age < f.ageMin)) return false; if (f.ageMax != null && (r.age == null || r.age > f.ageMax)) return false;
    }
    return true;
  });
}

function groupRows(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = `${r.brand}|${r.model}`; const g = map.get(key) || { id: key, name: [r.brand || 'Sin marca', r.model || 'Sin modelo'].join(' · '), brand: r.brand, model: r.model, references: 0, physical: 0, available: 0, capital: 0, value: 0, _search: '' };
    g.references++; g.physical += r.physical; g.available += r.available; g.capital += r.cost * r.physical; g.value += (r.netPrice || 0) * r.physical; g._search += ' ' + r._search; map.set(key, g);
  }
  return [...map.values()].map(g => ({ ...g, cost: round2(g.capital), capital: round2(g.capital), value: round2(g.value), margin: g.value > 0 ? round2(((g.value - g.capital) / g.value) * 100) : null, physical: g.physical, price: 0, condition: '' }));
}

function compare(a, b, key, dir) {
  const k = SORTERS[key] || 'name'; const av = a[k], bv = b[k]; let r;
  if (av == null && bv == null) r = 0; else if (av == null) r = 1; else if (bv == null) r = -1; // vacíos siempre al final
  else if (typeof av === 'number' && typeof bv === 'number') r = av - bv; else r = String(av).localeCompare(String(bv), 'es', { numeric: true, sensitivity: 'base' });
  if ((av == null) !== (bv == null)) return r; // los vacíos no se invierten
  return (dir === 'desc' ? -r : r) || (Number(a.id) || 0) - (Number(b.id) || 0);
}

function stripPrivate(row, canViewCosts) {
  const { _search, ...rest } = row;
  if (!canViewCosts) { delete rest.cost; delete rest.profit; delete rest.margin; delete rest.capital; delete rest.value; }
  return rest;
}

function runQuery(db, raw, { canViewCosts = false, all = false } = {}) {
  const q = sanitizeParams(raw, canViewCosts);
  const baseView = q.view === 'agrupada' ? 'productos' : q.view;
  const branchId = q.filters.branchId || null;
  let rows = baseView === 'productos' ? loadProductRows(db, { branchId }) : loadUnitRows(db, { branchId });
  const tokens = norm(q.search).split(/\s+/).filter(Boolean);
  rows = applyFilters(rows, baseView, q.filters, tokens);
  if (q.view === 'agrupada') rows = groupRows(rows);
  rows.sort((a, b) => compare(a, b, q.sort.key, q.sort.dir));
  const total = rows.length; const pages = Math.max(1, Math.ceil(total / q.pageSize)); const page = Math.min(q.page, pages);
  const slice = all ? rows.slice(0, 50000) : rows.slice((page - 1) * q.pageSize, page * q.pageSize);
  return { query: q, total, page, pages, pageSize: q.pageSize, rows: slice.map(r => stripPrivate(r, canViewCosts)), columns: allowedColumns(q.view, canViewCosts).map(({ id, label, sort }) => ({ id, label, sort: sort || null })) };
}

// Valores para los filtros (solo los que existen) y catálogo de columnas permitidas.
function getMeta(db, { canViewCosts = false } = {}) {
  const distinct = col => db.prepare(`SELECT DISTINCT TRIM(${col}) v FROM products WHERE active=1 AND TRIM(COALESCE(${col},''))<>'' ORDER BY v COLLATE NOCASE`).all().map(r => r.v);
  return { views: VIEWS, pageSizes: PAGE_SIZES, columns: Object.fromEntries(VIEWS.map(v => [v, allowedColumns(v, canViewCosts).map(({ id, label, sort, default: d }) => ({ id, label, sort: sort || null, default: !!d }))])),
    brands: distinct('brand'), categories: distinct('category'), conditions: distinct('condition'), states: Object.entries(lifecycle.STATES).map(([key, label]) => ({ key, label })),
    branches: branchModeActive(db) ? db.prepare('SELECT id,name FROM branches WHERE active=1 ORDER BY name COLLATE NOCASE').all() : [], canViewCosts };
}

// Hoja de Excel con TODAS las filas del filtro y solo las columnas permitidas y elegidas.
function buildExportSheet(db, raw, { canViewCosts = false, columns = null } = {}) {
  const result = runQuery(db, raw, { canViewCosts, all: true });
  const allowed = allowedColumns(result.query.view, canViewCosts); const chosen = (Array.isArray(columns) && columns.length ? allowed.filter(c => columns.includes(c.id)) : allowed);
  const value = (row, id) => {
    const map = { producto: row.name, equipo: row.name, marca: row.brand, modelo: row.model, categoria: row.category, condicion: row.condition, tipo: row.type, codigo: row.code, barcode: row.barcode, fisico: row.physical, reservado: row.reserved,
      disponible: row.available, minimo: row.minimum, costo: row.cost ?? row.capital, precio: row.price, mayorista: row.wholesale, beneficio: row.profit, margen: row.margin == null ? null : row.margin / 100,
      ultima_venta: row.lastSale, ultimo_movimiento: row.lastMovement, proveedor: row.supplier, ubicacion: row.location, estado: row.stateLabel || row.status, imei: row.imei, serial: row.serial, variante: row.variant,
      bateria: row.battery == null ? null : row.battery / 100, sucursal: row.branch, ingreso: row.receivedAt, antiguedad: row.age, garantia: row.warrantyUntil, referencias: row.references, valor: row.value };
    const v = map[id]; const money = ['costo', 'precio', 'mayorista', 'beneficio', 'valor'].includes(id) ? 'currency' : ['margen', 'bateria'].includes(id) ? 'percent' : ['fisico', 'reservado', 'disponible', 'minimo', 'antiguedad', 'referencias'].includes(id) ? 'integer' : 'text';
    return v == null ? '' : { value: v, type: money }; // el texto se guarda como texto de celda, nunca como fórmula
  };
  return { name: result.query.view === 'equipos' ? 'Equipos' : result.query.view === 'agrupada' ? 'Por modelo' : 'Productos', title: 'Inventario',
    columns: chosen.map(c => ({ header: c.label, width: 14 })), rows: result.rows.map(r => chosen.map(c => value(r, c.id))), total: result.total };
}

module.exports = { COLUMNS, PAGE_SIZES, sanitizeParams, runQuery, getMeta, buildExportSheet, allowedColumns, norm };
