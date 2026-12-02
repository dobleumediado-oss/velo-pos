'use strict';
// Reposición sugerida a partir de datos reales: existencias, reservas, compras pendientes, velocidad
// de venta y mínimo. NO compra nada: solo propone. Un producto agotado sin ventas NO se sugiere comprar.
// El tiempo de entrega del proveedor no se registra en el sistema; se usa la cobertura deseada.
const finance = require('./inventory-finance');

const exists = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);

function pendingPurchases(db) {
  if (!exists(db, 'purchase_items')) return new Map();
  return new Map(db.prepare(`SELECT i.product_id,SUM(MAX(i.qty_ordered-COALESCE(i.qty_received,0),0)) qty FROM purchase_items i
    JOIN purchase_orders o ON o.id=i.purchase_order_id WHERE o.status IN ('pendiente','parcial') AND i.product_id IS NOT NULL GROUP BY i.product_id`).all()
    .map(r => [r.product_id, Number(r.qty)]));
}

function reservedStock(db) {
  const map = new Map();
  const add = (id, n) => map.set(id, (map.get(id) || 0) + Number(n));
  if (exists(db, 'checkout_order_items')) for (const r of db.prepare(`SELECT i.product_id,SUM(i.qty) n FROM checkout_order_items i JOIN checkout_orders o ON o.id=i.order_id
    WHERE o.status='pending' AND o.expires_at>datetime('now','localtime') GROUP BY i.product_id`).all()) add(r.product_id, r.n);
  if (exists(db, 'service_order_items')) for (const r of db.prepare("SELECT product_id,SUM(qty_reserved) n FROM service_order_items WHERE reservation_status='reserved' AND product_id IS NOT NULL GROUP BY product_id").all()) add(r.product_id, r.n);
  return map;
}

function getReplenishment(db, { days = 90, coverageDays = 30, branchId = null, overstockDays = 180 } = {}) {
  const cover = Math.max(7, Math.min(180, Number(coverageDays) || 30));
  const built = finance.buildRotationItems(db, { days, branchId });
  const base = { coverageDays: cover, leadTime: finance.INSUFFICIENT('El tiempo de entrega del proveedor no se registra; la sugerencia usa la cobertura deseada'),
    discontinued: finance.INSUFFICIENT('El sistema no marca productos descontinuados; se muestran solo activos') };
  if (built.status === 'insufficient') return { ...base, status: 'insufficient', reason: built.reason, items: [] };
  const pending = pendingPurchases(db); const reserved = reservedStock(db);
  const meta = new Map(db.prepare('SELECT id,stock_min,brand,COALESCE(serialized,0) serialized,cost FROM products WHERE active=1').all().map(r => [r.id, r]));
  const items = [];
  for (const i of built.items) {
    const m = meta.get(i.id); if (!m) continue;
    const available = Math.max(0, i.stock - (reserved.get(i.id) || 0));
    const incoming = pending.get(i.id) || 0; const min = Number(m.stock_min) || 0;
    const velocity = i.qtySold / built.covered;
    const target = velocity * cover + min;
    const suggested = i.qtySold > 0 ? Math.max(0, Math.ceil(target - available - incoming)) : 0;
    let kind = 'ok';
    if (i.stock <= 0 && i.qtySold > 0) kind = 'agotado_con_demanda';
    else if (i.stock <= 0) kind = 'agotado_sin_ventas';
    else if (i.qtySold > 0 && suggested > 0) kind = 'demanda_comprobada';
    else if (i.qtySold <= 0) kind = 'sin_ventas';
    if (kind === 'ok' && i.coverageDays != null && i.coverageDays > overstockDays) kind = 'sobreinventario';
    else if (kind === 'sin_ventas' && i.stock >= 5 && (i.daysSinceLastSale == null || i.daysSinceLastSale > overstockDays)) kind = 'sobreinventario';
    if (kind === 'ok') continue;
    items.push({ productId: i.id, name: i.name, code: i.code, stock: i.stock, reserved: reserved.get(i.id) || 0, available, incoming, minimum: min,
      qtySold: i.qtySold, velocityPerDay: Math.round(velocity * 100) / 100, coverageDays: i.coverageDays, daysSinceLastSale: i.daysSinceLastSale,
      kind, suggestedQty: kind === 'agotado_sin_ventas' || kind === 'sin_ventas' || kind === 'sobreinventario' ? 0 : suggested, serialized: !!m.serialized, lastCost: Number(m.cost) || null });
  }
  const order = { agotado_con_demanda: 0, demanda_comprobada: 1, sobreinventario: 2, sin_ventas: 3, agotado_sin_ventas: 4 };
  items.sort((a, b) => order[a.kind] - order[b.kind] || (a.coverageDays ?? 9999) - (b.coverageDays ?? 9999));
  return { ...base, status: 'ok', period: { days: built.period, coveredDays: built.covered, partial: built.covered < built.period },
    counts: items.reduce((acc, i) => ({ ...acc, [i.kind]: (acc[i.kind] || 0) + 1 }), {}), items };
}

module.exports = { getReplenishment };
