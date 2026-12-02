'use strict';
// Motor determinista de valoración, antigüedad y rotación del inventario. Solo lee; no cambia
// precios, costos, existencias ni contabilidad. Todo se calcula con datos registrados:
//  · costo = costo registrado (adquisición); aún no incluye reparaciones ni gastos atribuibles;
//  · precio de lista neto = precio sin impuestos; el beneficio es POTENCIAL, nunca realizado;
//  · margen = beneficio / precio neto; markup = beneficio / costo (son cosas distintas);
//  · si faltan datos para una métrica, se devuelve un estado explícito de información insuficiente.
const { branchModeActive } = require('./inventory-terminal-branch');

const exists = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const pct = (num, den) => (den > 0 ? round2((num / den) * 100) : null);
const netOf = (price, taxable, taxPct) => {
  const gross = Number(price) || 0;
  return Number(taxable) !== 0 && Number(taxPct) > 0 ? gross / (1 + Number(taxPct) / 100) : gross;
};
const INSUFFICIENT = reason => ({ status: 'insufficient', reason });

// Existencias vigentes por producto: fungibles por cantidad, serializados por unidad disponible.
function currentStock(db, { branchId = null } = {}) {
  const scoped = branchModeActive(db) && Number.isInteger(branchId) && branchId > 0;
  const missing = exists(db, 'inventory_unit_missing') ? 'AND NOT EXISTS (SELECT 1 FROM inventory_unit_missing m WHERE m.unit_id=u.id AND m.active=1)' : '';
  const products = db.prepare(`SELECT id,name,code,brand,model,category,cost,price,wholesale,stock_min,taxable,tax_pct,stock,COALESCE(serialized,0) serialized
    FROM products WHERE active=1`).all();
  const fungibleQty = scoped ? db.prepare('SELECT product_id,quantity FROM inventory_branch_opening WHERE branch_id=?').all(branchId) : null;
  const qtyByProduct = fungibleQty ? new Map(fungibleQty.map(r => [r.product_id, Number(r.quantity)])) : null;
  const units = db.prepare(`SELECT u.id,u.product_id,u.unit_cost,u.received_at FROM product_units u
    ${scoped ? 'JOIN inventory_branch_opening_unit b ON b.unit_id=u.id AND b.branch_id=' + Number(branchId) : ''}
    WHERE u.status='en_stock' ${missing}`).all();
  const unitsByProduct = new Map();
  for (const u of units) { if (!unitsByProduct.has(u.product_id)) unitsByProduct.set(u.product_id, []); unitsByProduct.get(u.product_id).push(u); }
  return { products, qtyByProduct, unitsByProduct, units, scoped };
}

// Líneas de valoración por producto con existencias (reutilizadas por las recomendaciones).
function buildValuationLines(db, { branchId = null } = {}) {
  const { products, qtyByProduct, unitsByProduct } = currentStock(db, { branchId });
  let references = 0, physicalUnits = 0, referencesOut = 0;
  const T = { capital: 0, net: 0 }; const byBrand = new Map(); const lines = [];
  for (const p of products) {
    const owned = p.serialized ? unitsByProduct.get(p.id) || [] : null;
    const qty = p.serialized ? owned.length : (qtyByProduct ? qtyByProduct.get(p.id) || 0 : Number(p.stock) || 0);
    if (!(qty > 0)) { referencesOut++; continue; }
    references++; physicalUnits += qty;
    const capital = p.serialized ? owned.reduce((s, u) => s + (Number(u.unit_cost) || 0), 0) : qty * (Number(p.cost) || 0);
    const unitNet = netOf(p.price, p.taxable, p.tax_pct); const net = qty * unitNet;
    const costMissing = p.serialized ? owned.some(u => !(Number(u.unit_cost) > 0)) : !(Number(p.cost) > 0);
    const priceMissing = !(Number(p.price) > 0);
    const avgCost = capital / qty;
    const profit = net - capital;
    T.capital += capital; T.net += net;
    const brand = (p.brand || '').trim() || 'Sin marca';
    const b = byBrand.get(brand) || { brand, units: 0, capital: 0, commercialNet: 0 };
    b.units += qty; b.capital += capital; b.commercialNet += net; byBrand.set(brand, b);
    lines.push({ id: p.id, name: p.name, code: p.code, brand, qty, capital, net, unitNet, avgCost, wholesale: Number(p.wholesale) || 0,
      wholesaleNet: netOf(p.wholesale, p.taxable, p.tax_pct), stockMin: Number(p.stock_min) || 0, serialized: !!p.serialized, costMissing, priceMissing,
      negative: !costMissing && !priceMissing && unitNet < avgCost, zero: !costMissing && !priceMissing && Math.abs(unitNet - avgCost) < 0.005,
      marginPct: pct(profit / qty, unitNet) });
  }
  return { lines, T, byBrand, references, physicalUnits, referencesOut };
}

function getValuation(db, { canViewCosts = false, branchId = null, targetMarginPct = null } = {}) {
  const { lines, T, byBrand, references, physicalUnits, referencesOut } = buildValuationLines(db, { branchId });
  const quality = {
    costIncomplete: lines.filter(l => l.costMissing), noPrice: lines.filter(l => l.priceMissing),
    negativeMargin: lines.filter(l => l.negative), noMargin: lines.filter(l => l.zero),
    belowTarget: targetMarginPct == null ? INSUFFICIENT('No hay un margen objetivo configurado') : lines.filter(l => !l.costMissing && l.marginPct != null && !l.negative && l.marginPct < targetMarginPct),
  };
  const brief = list => (Array.isArray(list) ? { count: list.length, items: list.slice(0, 25).map(l => ({ id: l.id, name: l.name, code: l.code })) } : list);
  const out = {
    references, physicalUnits, referencesOut, scope: branchId ? 'sucursal' : 'general',
    quality: { costIncomplete: brief(quality.costIncomplete), noPrice: brief(quality.noPrice) },
    basis: 'Costo registrado de adquisición; no incluye reparaciones ni gastos atribuibles. El beneficio es potencial, no realizado.',
  };
  if (!canViewCosts) return { ...out, financial: { visible: false } };
  const profit = T.net - T.capital;
  out.quality.negativeMargin = brief(quality.negativeMargin); out.quality.noMargin = brief(quality.noMargin); out.quality.belowTarget = brief(quality.belowTarget);
  out.financial = {
    visible: true, capitalInvested: round2(T.capital), commercialValueNet: round2(T.net), potentialProfit: round2(profit),
    marginPct: pct(profit, T.net), markupPct: pct(profit, T.capital),
    byBrand: [...byBrand.values()].sort((a, b) => b.capital - a.capital).slice(0, 10)
      .map(b => ({ brand: b.brand, units: b.units, capital: round2(b.capital), commercialNet: round2(b.commercialNet), capitalSharePct: pct(b.capital, T.capital) })),
  };
  return out;
}

function getAging(db, { canViewCosts = false, branchId = null, thresholds = [30, 60, 90, 180] } = {}) {
  const { units } = currentStock(db, { branchId });
  const limits = thresholds.map(Number).filter(n => n > 0).sort((a, b) => a - b);
  const labels = limits.map((n, i) => `${i ? limits[i - 1] + 1 : 0} a ${n} días`).concat(`Más de ${limits[limits.length - 1]} días`);
  const buckets = labels.map(label => ({ label, units: 0, capital: 0 })); const noDate = { label: 'Sin fecha de ingreso', units: 0, capital: 0 };
  const now = db.prepare("SELECT julianday('now','localtime') d").get().d;
  let ageSum = 0, aged = 0;
  const stmt = db.prepare("SELECT julianday(?) d");
  for (const u of units) {
    const received = u.received_at ? stmt.get(u.received_at).d : null;
    if (received == null) { noDate.units++; noDate.capital += Number(u.unit_cost) || 0; continue; }
    const days = Math.max(0, Math.floor(now - received)); ageSum += days; aged++;
    let idx = limits.findIndex(n => days <= n); if (idx < 0) idx = limits.length;
    buckets[idx].units++; buckets[idx].capital += Number(u.unit_cost) || 0;
  }
  const show = b => ({ label: b.label, units: b.units, ...(canViewCosts ? { capital: round2(b.capital) } : {}) });
  return {
    serialized: { totalUnits: units.length, averageDays: aged ? Math.round(ageSum / aged) : null, buckets: buckets.map(show), withoutDate: noDate.units ? show(noDate) : null },
    fungible: INSUFFICIENT('Las existencias por cantidad no se controlan por lote, así que su antigüedad no se puede calcular sin inventarla'),
  };
}

// Métricas de rotación por producto (reutilizadas por reposición y recomendaciones).
function buildRotationItems(db, { days = 90, branchId = null } = {}) {
  const period = Math.max(7, Math.min(730, Number(days) || 90));
  const first = db.prepare("SELECT MIN(created_at) d FROM sales WHERE type='factura'").get().d;
  if (!first) return { period: { days: period }, status: 'insufficient', reason: 'Todavía no hay ventas registradas' };
  const covered = Math.max(1, Math.min(period, Math.floor(db.prepare("SELECT julianday('now','localtime') - julianday(?) d").get(first).d) + 1));
  const rows = db.prepare(`SELECT i.product_id,
      SUM(CASE WHEN s.type='factura' THEN i.qty ELSE -i.qty END) qty,
      SUM(CASE WHEN s.type='factura' THEN 1 ELSE -1 END * CASE WHEN i.net_subtotal>0 THEN i.net_subtotal ELSE i.subtotal END) revenue,
      SUM(CASE WHEN s.type='factura' THEN i.qty ELSE -i.qty END * COALESCE(i.unit_cost,0)) cogs
    FROM sale_items i JOIN sales s ON s.id=i.sale_id
    WHERE s.created_at >= datetime('now','localtime',?) AND i.product_id IS NOT NULL
      AND ((s.type='factura' AND s.status IN ('completed','returned')) OR (s.type='devolucion' AND s.status='completed'))
    GROUP BY i.product_id`).all(`-${period} days`);
  const sold = new Map(rows.map(r => [r.product_id, r]));
  const lastSale = new Map(db.prepare("SELECT i.product_id,MAX(s.created_at) d FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.type='factura' AND s.status IN ('completed','returned') GROUP BY i.product_id").all().map(r => [r.product_id, r.d]));
  const { products, qtyByProduct, unitsByProduct } = currentStock(db, { branchId });
  const nowDay = db.prepare("SELECT julianday('now','localtime') d").get().d; const dayOf = db.prepare('SELECT julianday(?) d');
  const items = products.map(p => {
    const stock = p.serialized ? (unitsByProduct.get(p.id) || []).length : (qtyByProduct ? qtyByProduct.get(p.id) || 0 : Number(p.stock) || 0);
    const r = sold.get(p.id) || { qty: 0, revenue: 0, cogs: 0 }; const qty = Math.max(0, Number(r.qty) || 0);
    const velocity = qty / covered; const last = lastSale.get(p.id) || null;
    return { id: p.id, name: p.name, code: p.code, stock, qtySold: qty, revenue: Math.max(0, Number(r.revenue) || 0), cogs: Math.max(0, Number(r.cogs) || 0),
      velocityPerDay: round2(velocity), coverageDays: velocity > 0 && stock > 0 ? Math.round(stock / velocity) : null,
      sellThroughPct: pct(qty, qty + stock), lastSale: last, daysSinceLastSale: last ? Math.max(0, Math.floor(nowDay - dayOf.get(last).d)) : null };
  });
  return { period, covered, first, items, stockedProducts: products.length };
}

function getRotation(db, { days = 90, canViewCosts = false, branchId = null, abc = { a: 80, b: 95 } } = {}) {
  const built = buildRotationItems(db, { days, branchId });
  if (built.status === 'insufficient') return built;
  const { period, covered, first, items } = built;
  // ABC por ventas netas del período (solo productos con ventas; el resto es «sin ventas»).
  const ranked = items.filter(i => i.revenue > 0).sort((a, b) => b.revenue - a.revenue); const total = ranked.reduce((s, i) => s + i.revenue, 0); let acc = 0;
  for (const i of ranked) { acc += i.revenue; const share = (acc / total) * 100; i.abc = share - (i.revenue / total) * 100 < abc.a ? 'A' : share - (i.revenue / total) * 100 < abc.b ? 'B' : 'C'; }
  const stocked = items.filter(i => i.stock > 0);
  const slim = list => list.slice(0, 25).map(i => ({ id: i.id, name: i.name, code: i.code, stock: i.stock, qtySold: i.qtySold, daysSinceLastSale: i.daysSinceLastSale, coverageDays: i.coverageDays, abc: i.abc || null }));
  const noRotation = stocked.filter(i => i.qtySold <= 0).sort((a, b) => (b.daysSinceLastSale ?? 99999) - (a.daysSinceLastSale ?? 99999));
  const topSellers = items.filter(i => i.qtySold > 0).sort((a, b) => b.qtySold - a.qtySold);
  return {
    period: { days: period, coveredDays: covered, partial: covered < period, since: first },
    abc: { a: ranked.filter(i => i.abc === 'A').length, b: ranked.filter(i => i.abc === 'B').length, c: ranked.filter(i => i.abc === 'C').length, withoutSales: items.length - ranked.length, thresholds: abc },
    noRotation: { count: noRotation.length, items: slim(noRotation) },
    highRotation: { count: topSellers.filter(i => i.stock > 0).length, items: slim(topSellers.filter(i => i.stock > 0)) },
    lowCoverage: slim(stocked.filter(i => i.coverageDays != null && i.coverageDays <= 14).sort((a, b) => a.coverageDays - b.coverageDays)),
    turnover: INSUFFICIENT('No hay inventario promedio histórico para calcular la rotación contable ni el GMROI'),
    scope: branchId ? 'Existencias de la sucursal; las ventas históricas no tienen sucursal y se cuentan completas' : 'general',
    ...(canViewCosts ? { cogs: round2(items.reduce((s, i) => s + i.cogs, 0)), revenue: round2(items.reduce((s, i) => s + i.revenue, 0)) } : {}),
  };
}

// Ventas del período por debajo del costo registrado al vender (los regalos de oferta se excluyen).
function getBelowCostSales(db, { days = 90, limit = 25 } = {}) {
  const period = Math.max(7, Math.min(730, Number(days) || 90));
  const rows = db.prepare(`SELECT i.sale_id,i.product_name,i.qty,i.unit_cost,
      CASE WHEN i.net_subtotal>0 THEN i.net_subtotal/i.qty ELSE i.unit_price END net_price,
      COALESCE(NULLIF(s.numero_factura_fmt,''),NULLIF(s.document_number_fmt,''),'#'||s.id) number,s.created_at
    FROM sale_items i JOIN sales s ON s.id=i.sale_id
    WHERE s.type='factura' AND s.status IN ('completed','returned') AND i.qty>0 AND COALESCE(i.unit_cost,0)>0
      AND COALESCE(i.offer_is_gift,0)=0 AND s.created_at >= datetime('now','localtime',?)
      AND CASE WHEN i.net_subtotal>0 THEN i.net_subtotal/i.qty ELSE i.unit_price END < i.unit_cost
    ORDER BY (i.unit_cost - CASE WHEN i.net_subtotal>0 THEN i.net_subtotal/i.qty ELSE i.unit_price END)*i.qty DESC LIMIT ?`).all(`-${period} days`, Math.max(1, Math.min(100, limit)));
  return { days: period, count: rows.length, items: rows.map(r => ({ saleId: r.sale_id, number: r.number, date: r.created_at, product: r.product_name, qty: r.qty,
    netPrice: round2(r.net_price), cost: round2(r.unit_cost), loss: round2((r.unit_cost - r.net_price) * r.qty) })) };
}

function getOverview(db, { canViewCosts = false, branchId = null, days = 90, targetMarginPct = null } = {}) {
  return {
    generatedAt: db.prepare("SELECT datetime('now','localtime') d").get().d,
    valuation: getValuation(db, { canViewCosts, branchId, targetMarginPct }),
    aging: getAging(db, { canViewCosts, branchId }),
    rotation: getRotation(db, { days, canViewCosts, branchId }),
    belowCostSales: canViewCosts ? getBelowCostSales(db, { days }) : { visible: false },
  };
}

module.exports = { buildValuationLines, buildRotationItems, getValuation, getAging, getRotation, getBelowCostSales, getOverview, INSUFFICIENT };
