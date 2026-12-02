'use strict';
// Ficha 360° de un equipo con IMEI/serial: solo lee y ordena datos que ya existen. No calcula
// nada contable ni inventa datos: lo que no se registró aparece como null. Los costos solo
// se incluyen si el usuario puede verlos (el servidor decide; la pantalla no filtra).
const lifecycle = require('./unit-lifecycle');
const reservationsLib = require('./unit-reservations');
const attributes = require('./unit-attributes');
const { branchModeActive } = require('./inventory-terminal-branch');

const exists = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const pct = (num, den) => (den > 0 ? round2((num / den) * 100) : null);

function netFromGross(price, taxable, taxPct) {
  const gross = Number(price) || 0;
  return taxable && Number(taxPct) > 0 ? round2(gross / (1 + Number(taxPct) / 100)) : round2(gross);
}

function warrantyState(db, date) {
  if (!date) return null;
  const today = db.prepare("SELECT date('now','localtime') d").get().d;
  return String(date) >= today ? 'vigente' : 'vencida';
}

function getUnitProfile(db, { unitId, canViewCosts = false }) {
  const unit = db.prepare(`SELECT u.*,p.name product_name,p.code product_code,p.brand product_brand,p.model product_model,
      p.price product_price,p.taxable product_taxable,p.tax_pct product_tax_pct
    FROM product_units u JOIN products p ON p.id=u.product_id WHERE u.id=?`).get(Number(unitId));
  if (!unit) throw new Error('Equipo no encontrado');
  const state = lifecycle.effectiveState(unit);
  const missing = exists(db, 'inventory_unit_missing') ? !!db.prepare('SELECT 1 FROM inventory_unit_missing WHERE unit_id=? AND active=1').get(unit.id) : false;
  const lc = lifecycle.describe(db, unit.id);
  const reservations = exists(db, 'unit_reservations') ? reservationsLib.forUnit(db, unit.id) : [];

  let location = null;
  if (branchModeActive(db)) {
    const row = db.prepare('SELECT b.id,b.name FROM inventory_branch_opening_unit o JOIN branches b ON b.id=o.branch_id WHERE o.unit_id=?').get(unit.id);
    location = row ? { branchId: row.id, branch: row.name } : { branchId: null, branch: null };
  }

  // Compra y proveedor.
  let purchase = null;
  if (unit.purchase_order_id && exists(db, 'purchase_orders')) {
    const po = db.prepare('SELECT id,supplier_name,created_at,received_at FROM purchase_orders WHERE id=?').get(unit.purchase_order_id);
    if (po) purchase = { orderId: po.id, supplier: po.supplier_name || null, date: po.received_at || po.created_at };
  }
  const supplier = !purchase && unit.supplier_id && exists(db, 'suppliers') ? db.prepare('SELECT name FROM suppliers WHERE id=?').get(unit.supplier_id) : null;

  // Historial comercial: todas las facturas donde apareció este equipo.
  const sales = db.prepare(`SELECT s.id,COALESCE(NULLIF(s.numero_factura_fmt,''),NULLIF(s.document_number_fmt,''),'#'||s.id) number,
      s.customer_name,s.created_at,s.status,s.cancelled_at,i.unit_price,i.net_subtotal,i.qty,i.unit_cost
    FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE i.product_unit_id=? ORDER BY s.id DESC LIMIT 20`).all(unit.id)
    .map(r => {
      const net = r.qty > 0 && Number(r.net_subtotal) > 0 ? round2(r.net_subtotal / r.qty) : round2(r.unit_price);
      const row = { saleId: r.id, number: r.number, customer: r.customer_name || null, date: r.created_at, status: r.status || null, cancelled: !!r.cancelled_at };
      if (canViewCosts) Object.assign(row, { netPrice: net, costAtSale: round2(r.unit_cost), realizedProfit: round2(net - r.unit_cost) });
      else row.netPrice = null;
      return row;
    });
  const tradeIn = exists(db, 'trade_ins') ? db.prepare('SELECT sale_id,seller_name,created_at,status,allowance FROM trade_ins WHERE product_unit_id=?').get(unit.id) : null;

  // Taller: diagnóstico y reparaciones reales del equipo.
  const repairs = exists(db, 'service_orders') ? db.prepare(`SELECT id,number,workflow_status,problem,diagnosis,created_at,delivered_at,warranty_until,service_warranty_days,parent_order_id
    FROM service_orders WHERE product_unit_id=? ORDER BY id DESC LIMIT 50`).all(unit.id) : [];

  // Movimientos: línea de tiempo de estados + traslados.
  const events = lifecycle.getTimeline(db, unit.id);
  const transfers = exists(db, 'inventory_branch_transfer') ? db.prepare(`SELECT t.id,t.created_at,t.reason,fb.name from_branch,tb.name to_branch,us.name user_name
    FROM inventory_branch_transfer t JOIN branches fb ON fb.id=t.from_branch_id JOIN branches tb ON tb.id=t.to_branch_id
    LEFT JOIN users us ON us.id=t.user_id WHERE t.unit_id=? ORDER BY t.id DESC LIMIT 50`).all(unit.id) : [];
  const audit = db.prepare(`SELECT a.created_at,a.action,a.detail,a.user_name FROM audit_logs a WHERE a.entity='product_units' AND a.entity_id=? ORDER BY a.id DESC LIMIT 100`).all(unit.id);

  // Costos y rentabilidad: SOLO con permiso. Lo potencial nunca se presenta como ganancia realizada.
  let costs = { visible: false };
  if (canViewCosts) {
    const netList = netFromGross(unit.product_price, unit.product_taxable, unit.product_tax_pct);
    const cost = round2(unit.unit_cost);
    const profit = round2(netList - cost);
    costs = {
      visible: true, unitCost: cost, listPriceGross: round2(unit.product_price), listPriceNet: netList,
      potentialProfit: profit, marginPct: pct(profit, netList), markupPct: pct(profit, cost),
      note: 'Beneficio potencial sobre el precio de lista sin impuestos. No es una ganancia realizada.',
      purchaseAmount: tradeIn ? round2(tradeIn.allowance) : null,
    };
  }

  return {
    unit: {
      id: unit.id, imei: unit.imei || null, imei2: unit.imei2 || null, serial: unit.serial || null, receivedAt: unit.received_at || null,
      product: { id: unit.product_id, name: unit.product_name, code: unit.product_code, brand: unit.product_brand || null, model: unit.product_model || null },
      state, stateLabel: lifecycle.STATES[state], missing, blockedBy: lc.blockedBy, allowed: lc.allowed, location, reservation: reservations.find(r => r.status === 'activa') || null,
    },
    specs: {
      condition: unit.condition || null, grade: unit.grade || null, color: unit.color || null, capacity: unit.capacity || null,
      batteryHealth: unit.battery_health == null ? null : Number(unit.battery_health),
      batteryCapacityMah: unit.battery_capacity_mah == null ? null : Number(unit.battery_capacity_mah),
      refurbStatus: unit.refurb_status || null, saleDescription: unit.sale_description || null, notes: unit.notes || null,
      advanced: attributes.describe(attributes.parse(unit.extra_json)),
    },
    repairs,
    costs,
    movements: { events, transfers },
    warranty: {
      supplierUntil: unit.supplier_warranty_until || null, supplierState: warrantyState(db, unit.supplier_warranty_until),
      customerUntil: unit.warranty_until || null, customerState: warrantyState(db, unit.warranty_until),
      claims: events.filter(e => e.to_state === 'en_garantia').length,
    },
    commercial: {
      purchase: purchase ? { ...purchase } : (supplier ? { orderId: null, supplier: supplier.name, date: null } : null),
      sales, tradeIn: tradeIn ? { saleId: tradeIn.sale_id, sellerName: tradeIn.seller_name, date: tradeIn.created_at, status: tradeIn.status } : null,
    },
    reservations,
    audit,
    sections: { photosAndDocuments: false },
  };
}

module.exports = { getUnitProfile };
