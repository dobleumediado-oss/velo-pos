'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const DB = require('../database');
const mode = process.argv[2];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'velo_campaign_'));
const observations = {};
try {
  DB.initDB(dir);
  const db = DB.getDB();
  require('../versioning').initVersioning(db, dir);
  if (mode === 'bank') {
    const r = DB.bankReconRepo;
    for (const t of ['deposito', 'transferencia_in', 'venta', 'abono_recibido', 'apertura', 'ajuste', '', null]) assert.equal(r._sign(t), 1);
    for (const t of ['retiro', 'transferencia_out', 'gasto', 'pago_proveedor']) assert.equal(r._sign(t), -1);
    assert.equal(r.signedAmount({ type: 'retiro', amount: -40 }), -40);
    assert.equal(r._daysBetween('inválida', '2026-01-01'), 9999);
    const account = DB.financialAccountsRepo.create({ name: 'Banco sintético', type: 'banco' });
    const other = DB.financialAccountsRepo.create({ name: 'Otra cuenta sintética', type: 'banco' });
    const movement = db.prepare(`INSERT INTO financial_movements(financial_account_id,type,amount,balance_before,balance_after,created_at) VALUES(?,?,?,0,0,?)`);
    const incoming = movement.run(account, 'deposito', 100, '2026-01-02 12:00:00').lastInsertRowid;
    movement.run(account, 'retiro', 40, '2026-01-03 12:00:00');
    const foreign = movement.run(other, 'deposito', 100, '2026-01-02 12:00:00').lastInsertRowid;
    const lines = [
      { date: '2026-01-02', amount: 100, bank_ref: 'R1' },
      { date: '2026-01-03', amount: -40, bank_ref: 'R2' },
      { date: '2026-01-02', amount: 100, description: 'Sin referencia' },
      { date: '2026-01-02', amount: 100, bank_ref: 'R1' },
      { amount: 0 },
    ];
    observations.imported = r.importStatement({ accountId: account, lines, batch: 'QA' });
    assert.deepEqual(observations.imported, { inserted: 3, skipped: 2, batch: 'QA' });
    assert.equal(r.importStatement({ accountId: account, lines, batch: 'QA' }).inserted, 0);
    observations.matched = r.autoMatch({ accountId: account });
    assert.deepEqual(observations.matched, { matched: 2, remaining: 1 });
    let state = r.getReconciliation(account);
    const pending = state.statementLines.find(l => l.status === 'pendiente');
    assert.throws(() => r.manualMatch(pending.id, foreign), /otra cuenta/);
    r.ignoreLine(pending.id);
    observations.ignored = r.getReconciliation(account).summary;
    assert.equal(observations.ignored.ignorado, 1);
    const matched = state.statementLines.find(l => l.matched_movement_id === incoming);
    assert.throws(() => r.ignoreLine(matched.id), /Desvincula/);
    r.unmatch(matched.id);
    assert.equal(db.prepare('SELECT reconciled FROM financial_movements WHERE id=?').get(incoming).reconciled, 0);
    r.manualMatch(matched.id, incoming);
    assert.equal(r.getReconciliation(account).summary.conciliado, 2);
    assert.deepEqual(r.clearBatch(account, 'QA'), { deleted: 3 });
    assert.equal(r.getReconciliation(account).summary.totalLines, 0);
    assert.throws(() => r.importStatement({ accountId: -1, lines, batch: 'QA' }), /Cuenta no encontrada/);
  } else if (mode === 'reports') {
    const today = db.prepare("SELECT date('now','localtime') AS d").get().d;
    const product = db.prepare('INSERT INTO products(code,name,cost,price,stock,stock_min) VALUES (?,?,?,?,?,?)').run('QA-R', 'Producto sintético', 50, 118, 0, 5).lastInsertRowid;
    const customer = db.prepare("INSERT INTO customers(name,balance,credit_due) VALUES (?,118,'2000-01-01')").run('Cliente sintético').lastInsertRowid;
    const insert = db.prepare(`INSERT INTO sales(type,status,total,tax_amt,discount_amt,payment_method,sale_date,created_at,customer_id,customer_name,customer_type,price_mode) VALUES ('factura',?,?,?,?,?,?,?,?,'Cliente sintético',?,?)`);
    const one = insert.run('completed',118,18,0,'efectivo',today,`${today} 12:00:00`,customer,'person','retail').lastInsertRowid;
    const two = insert.run('completed',236,36,0,'credito',today,`${today} 13:00:00`,customer,'company','wholesale').lastInsertRowid;
    insert.run('cancelled',999,0,0,'efectivo',today,`${today} 14:00:00`,customer,'person','retail');
    const item = db.prepare(`INSERT INTO sale_items(sale_id,product_id,product_name,qty,unit_price,unit_cost,subtotal,product_code) VALUES (?,?,?,?,?,?,?,'QA-R')`);
    item.run(one,product,'Producto sintético',1,118,50,118);
    item.run(two,product,'Producto sintético',2,118,50,236);
    const r = DB.reportsRepo;
    assert.equal(r.summary('all').totalRev, 354);
    assert.equal(r.summary('all',null,null,{priceMode:'wholesale'}).totalRev,236);
    assert.equal(r.summary('all',null,null,{customerType:'person'}).totalRev,118);
    observations.summaries = {};
    for (const range of ['today','week','month','all','custom','invalid']) {
      observations.summaries[range] = r.summary(range,today,today);
    }
    observations.invalidDate = r.summary('custom',"' OR 1=1 --",today);
    observations.prices = r.priceChanges({range:'all'});
    observations.payments = r.paymentsHistory({range:'all'});
    observations.stock = r.lowStock();
    observations.alerts = r.creditAlerts();
    observations.daily = r.dailyTrend({days:30});
    observations.monthly = r.monthlyTrend({months:12});
    assert.ok(observations.stock.some(p=>p.id===product));
    assert.ok(observations.alerts.some(c=>c.id===customer));
    // Estas APIs deben ser de consulta: no modificar ventas ni clientes.
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sales').get().n,3);
    // Campos de reloj de fixtures no forman parte de la comparación de migración.
    const scrub = value => {
      if(Array.isArray(value)) return value.map(scrub);
      if(value && typeof value==='object') return Object.fromEntries(Object.entries(value).filter(([k])=>!['created_at','updated_at'].includes(k)).map(([k,v])=>[k,scrub(v)]));
      return value;
    };
    Object.assign(observations,scrub(observations));
  } else if (mode === 'fleet') {
    const v = DB.vehiclesRepo;
    const m = DB.maintenanceRepo;
    const id = v.create({ brand:'Marca QA',model:'Modelo QA',fuel_grade:'premium',km_per_gallon:35 });
    observations.fuel = v.calcFuelCost(id,70,{premium:300});
    assert.equal(observations.fuel.cost,600);
    const electric = v.create({brand:'Marca QA',model:'Eléctrico',fuel_type:'electrico'});
    assert.equal(v.calcFuelCost(electric,70,{}).cost,0);
    const maintenance = m.create({vehicle_id:id,type:'aceite',date_done:'2026-01-01',next_date:'2000-01-01',cost:50});
    assert.ok(m.getByVehicle(id).some(row=>row.id===maintenance));
    assert.ok(m.getPending().some(row=>row.id===maintenance));
    m.setExpense(maintenance,null);
    assert.equal(m.getById(maintenance).expense_id,null);
    assert.ok(Array.isArray(m.getTypes()));
    const delivery = DB.deliveriesRepo.create({dest_address:'Destino QA',vehicle_id:id});
    v.delete(id);
    assert.equal(m.getById(maintenance),undefined);
    assert.equal(DB.deliveriesRepo.getById(delivery).vehicle_id,null);
    assert.equal(v.calcFuelCost(-1,70,{}),null);
    observations.remaining = v.getAll().length;
  } else if (mode === 'directory') {
    const s = DB.suppliersRepo;
    const id = s.create({name:'Proveedor sintético',phone:'000'});
    assert.ok(s.getAll().some(row=>row.id===id));
    s.update(id,{name:'Proveedor QA actualizado',phone:'001'});
    assert.equal(s.getById(id).phone,'001');
    s.delete(id);
    assert.ok(!s.getAll().some(row=>row.id===id));
    assert.equal(s.getById(id).status,'inactivo');
    DB.settingsRepo.set('qa_campaign','1');
    assert.equal(DB.settingsRepo.get('qa_campaign'),'1');
    DB.settingsRepo.set('qa_campaign','2');
    assert.equal(DB.settingsRepo.getAll().qa_campaign,'2');
    observations.status = s.getById(id).status;
  } else throw new Error(`Unidad desconocida: ${mode}`);
  const baseline = process.env.VELO_CAMPAIGN_BASELINE;
  if (baseline) {
    const actual = JSON.parse(JSON.stringify(observations));
    if(process.env.VELO_CAMPAIGN_RECORD==='1') fs.writeFileSync(baseline,JSON.stringify(actual,null,2));
    else assert.deepEqual(actual,JSON.parse(fs.readFileSync(baseline,'utf8')),'contrato antes/después');
  }
  console.log(`✓ Campaña ${mode}: comportamiento y contrato preservados en SQLite temporal`);
} finally {
  try { DB.getDB().close(); } catch {}
  fs.rmSync(dir,{recursive:true,force:true});
}
