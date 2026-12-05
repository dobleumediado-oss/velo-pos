'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const desktopEcf = require('../lib/desktop-ecf');
const { todayStr, addDaysStr } = require('../lib/dates');
const repo = require('../database');

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'velo-ecf-'));
const db = repo.initDB(directory);
require('../versioning').initVersioning(db, directory);

async function test() {
  const { authRepo, settingsRepo, ecfRepo, ecfNotesRepo, salesRepo, ncfRepo } = repo;
  const admin = db.prepare("SELECT * FROM users WHERE role='admin' ORDER BY id LIMIT 1").get();
  const buyer = repo.customersRepo.create({ name: 'COMPRADOR DE PRUEBA', rnc: '101000001' });
  const product = repo.productsRepo.create({
    code: 'ECF-PRUEBA', name: 'ARTÍCULO DE PRUEBA', cost: 50, price: 118, stock: 10, taxable: 1, tax_pct: 18,
  });
  const saleData = {
    customer: { id: buyer },
    items: [{ product_id: product, product_code: 'ECF-PRUEBA', qty: 1, unit_price: 118, taxable: 1, tax_pct: 18 }],
    user: admin, type: 'factura',
  };
  const create = (ncfType, customer = saleData.customer) => salesRepo.create({
    ...saleData, customer, payment: { ncfType, method: 'efectivo', disc: 10 },
  });
  for (const [key, value] of Object.entries({
    fiscal_enabled: '1', ecf_enabled: '1', ecf_environment: 'test', ecf_income_type: '01',
    biz_rnc: '101000002', biz_name: 'EMISOR DE PRUEBA', biz_addr: 'Dirección de prueba',
    ecf_email: 'prueba@example.test', ecf_password: 'valor-ficticio', ecf_api_key: 'llave-ficticia',
  })) settingsRepo.set(key, value);

  const expiry = addDaysStr(todayStr(), 40);
  const range = { from: 'E310000000101', to: 'E310000000102', expiry, environment: 'test' };
  ecfRepo.addRange(range);
  assert.throws(() => ecfRepo.addRange(range), /solapa/);
  ecfRepo.addRange({ ...range, from: 'E320000000101', to: 'E320000000101' });
  assert.deepEqual(ecfRepo.available(), ['E31', 'E32']);
  assert.throws(() => create('E31', { id: 1 }), /comprador/);
  const e31 = create('E31');
  const e32 = create('E32', { id: 1 });
  assert.equal(e31.ncf, 'E310000000101');
  assert.equal(e32.ncf, 'E320000000101');
  assert.equal(create('E31').ncf, 'E310000000102');
  assert.throws(() => create('E31'), /rango vigente/);
  assert.equal(ncfRepo.getLog({ status: 'emitido' }).length, 0);
  const snapshot = JSON.parse(db.prepare('SELECT payload FROM ecf_documents WHERE sale_id=?').get(e31.saleId).payload).ECF;
  assert.equal(snapshot.Encabezado.IdDoc.eNCF, e31.ncf);
  assert.equal(snapshot.Encabezado.IdDoc.FechaVencimientoSecuencia, expiry.split('-').reverse().join('-'));
  assert.equal(snapshot.DetallesItems.Item[0].DescuentoMonto, 10);
  assert.equal(snapshot.Encabezado.Totales.MontoGravadoI1, 90);
  assert.equal(snapshot.Encabezado.Totales.TotalITBIS, 16.2);
  assert.equal(snapshot.Encabezado.Totales.MontoTotal, 106.2);
  // Orden XSD de la DGII: MSeller arma el XML en el orden de las claves.
  const keysOf = value => Object.keys(value);
  assert.deepEqual(keysOf(snapshot.Encabezado.IdDoc).slice(0, 4), ['TipoeCF', 'eNCF', 'FechaVencimientoSecuencia', 'IndicadorMontoGravado']);
  assert.equal(keysOf(snapshot.Encabezado.Totales).at(-1), 'MontoTotal');
  assert.equal(keysOf(snapshot.DetallesItems.Item[0]).at(-1), 'MontoItem');
  assert.ok(keysOf(snapshot.DetallesItems.Item[0]).indexOf('DescuentoMonto') < keysOf(snapshot.DetallesItems.Item[0]).indexOf('MontoItem'));
  assert.deepEqual(desktopEcf.dgiiOrdered({ MontoTotal: 1, Extra: 2, MontoExento: 3 }, 'Totales'), { MontoExento: 3, MontoTotal: 1, Extra: 2 });
  assert.deepEqual(keysOf(desktopEcf.dgiiOrdered({ MontoTotal: 1, Extra: 2, MontoExento: 3 }, 'Totales')), ['MontoExento', 'MontoTotal', 'Extra']);

  // El ticket del cobro sale de la venta recién guardada: debe llevar ambiente
  // y estado del e-CF para imprimirse como copia interna sin valor fiscal.
  const justSaved = salesRepo.getById(e32.saleId);
  assert.equal(justSaved.ecf_environment, 'test');
  assert.equal(justSaved.ecf_status, 'Reservado');
  const posScript = require('./helpers/pos-sources').readPosSource();
  const ticketData = posScript.slice(posScript.indexOf('const saleForPrint = {'), posScript.indexOf('_conduceForPrint = null'));
  assert.match(ticketData, /ecf_environment:\s*savedSale\?\.ecf_environment/);
  assert.match(ticketData, /ecf_status:\s*savedSale\?\.ecf_status/);

  const handlers = new Map();
  let posts = 0;
  let e32AuthRejected = false;
  const signedDate = '12-11-2026 03:15:00';
  let lookedUp = '';
  const statuses = new Map([[e31.ncf, 'Aceptado'], [e32.ncf, 'Rechazado']]);
  const mockedFetch = async (url, options) => {
    assert.match(url, /^https:\/\/ecf\.api\.mseller\.app\/(TesteCF|eCF)\//);
    if (url.endsWith('/authentication')) return { ok: true, json: async () => ({ idToken: 'token-ficticio' }) };
    assert.equal(options.headers['X-API-KEY'], 'llave-ficticia');
    if (options.method === 'POST') {
      posts++;
      const ncf = JSON.parse(options.body).ECF.Encabezado.IdDoc.eNCF;
      assert.ok(statuses.has(ncf));
      if (ncf === e31.ncf) throw new Error('Conexión interrumpida');
      if (ncf === e32.ncf && !e32AuthRejected) {
        e32AuthRejected = true;
        return { ok: false, status: 401 };
      }
      return { ok: true, json: async () => ({ ecf: ncf }) };
    }
    lookedUp = new URL(url).searchParams.get('ecf');
    return { ok: true, json: async () => ({
      ncf: lookedUp, status: statuses.get(lookedUp), securityCode: 'TEST12', signedDate,
      qr_url: 'https://ecf.dgii.gov.do/testecf/consultatimbre',
    }) };
  };
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  vm.runInNewContext(main.slice(main.indexOf('function ecfAdmin('), main.indexOf('// ── Historial de e-CF')), {
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    require: () => repo, authRepo, settingsRepo, ecfRepo, desktopEcf, fetch: mockedFetch, AbortSignal,
  });
  const call = (action, saleId) => handlers.get('ecf:' + action)(null, { saleId, requestUserId: admin.id });
  const attempts = await Promise.all([call('emit', e31.saleId), call('emit', e31.saleId)]);
  assert.equal(attempts.filter(result => !result.ok).length, 2);
  assert.equal(posts, 1);
  assert.equal(salesRepo.getById(e31.saleId).ecf_status, 'Por confirmar');
  assert.equal((await call('getStatus', e31.saleId)).status, 'Aceptado');
  assert.equal(lookedUp, e31.ncf);
  assert.equal(salesRepo.getById(e31.saleId).ecf_security_code, 'TEST12');
  assert.equal((await call('emit', e32.saleId)).ok, false);
  assert.equal(salesRepo.getById(e32.saleId).ecf_status, 'Reservado');
  assert.equal((await call('emit', e32.saleId)).status, 'Enviado');
  assert.equal((await call('getStatus', e32.saleId)).status, 'Rechazado');
  assert.equal((await call('emit', e32.saleId)).ok, false);
  assert.equal(posts, 3);
  assert.equal(ncfRepo.getLog({ status: 'emitido' }).length, 0);
  assert.equal(salesRepo.getById(e31.saleId).fiscal_issued_at, null);

  const printScript = fs.readFileSync(path.join(__dirname, '..', 'src/js/print.js'), 'utf8');
  const printContext = vm.createContext({
    qrcode: require('qrcode-generator'), _escHtml: value => String(value), fmt: value => String(value),
    sale: salesRepo.getById(e31.saleId),
    DB: { settings: { biz_municipio: 'Santo Domingo Este', biz_provincia: 'Santo Domingo', biz_phone: '8095550000' } },
  });
  const printFn = printScript.slice(printScript.indexOf('const _ECF_TYPE_NAMES'), printScript.indexOf('function printReceipt('));
  const html = vm.runInContext(printFn + '\n_printEcfRepresentation(sale);', printContext);
  assert.match(html, /PRUEBA · SIN VALOR FISCAL/);
  assert.match(html, /<svg/);
  assert.match(html, /TEST12/);
  assert.match(html, /03:15:00/);
  // 18.2: tipo en palabras, vencimiento, emisor con municipio y provincia, QR con código y firma.
  assert.match(html, /Factura de Crédito Fiscal Electrónica/);
  assert.match(html, /Fecha de vencimiento: \d{2}\/\d{2}\/\d{4}/);
  assert.match(html, /Santo Domingo Este, Santo Domingo/);
  assert.match(html, /Tel\. 8095550000/);
  assert.match(html, /Subtotal gravado/);
  printContext.sale = salesRepo.getById(e32.saleId);
  assert.equal(vm.runInContext('_printEcfRepresentation(sale)', printContext), '');

  settingsRepo.set('ecf_environment', 'production');
  ecfRepo.addRange({ from: 'E320000001001', to: 'E320000001001', expiry, environment: 'production' });

  // Producción admite el mismo rango que se probó en TesteCF; los números ya usados
  // en pruebas no se repiten: la reserva los salta.
  const usedInTest = db.prepare("SELECT ncf FROM sales WHERE ncf BETWEEN 'E310000000101' AND 'E310000000200'").all().map(row => row.ncf);
  assert.ok(usedInTest.length >= 1);
  const realRange = ecfRepo.addRange({ from: 'E310000000101', to: 'E310000000200', expiry, environment: 'production' });
  assert.equal(realRange.usedInRange, usedInTest.length);
  assert.throws(() => ecfRepo.addRange({ from: 'E310000000150', to: 'E310000000160', expiry, environment: 'production' }), /solapa/);
  const realE31 = create('E31');
  assert.match(realE31.ncf, /^E3100000001\d\d$/);
  assert.ok(!usedInTest.includes(realE31.ncf));
  assert.equal(db.prepare('SELECT environment FROM ecf_sequences s JOIN ecf_documents d ON d.sequence_id=s.id WHERE d.sale_id=?').get(realE31.saleId).environment, 'production');

  // Desactivar no borra: deja de emitir y permite registrar el rango corregido.
  ecfRepo.deactivateRange(realRange.id);
  assert.equal(db.prepare('SELECT active FROM ecf_sequences WHERE id=?').get(realRange.id).active, 0);
  assert.ok(!ecfRepo.available().includes('E31'));
  assert.throws(() => ecfRepo.deactivateRange(realRange.id), /ya está desactivado/);
  const corrected = ecfRepo.addRange({ from: 'E310000000150', to: 'E310000000300', expiry, environment: 'production' });
  assert.ok(ecfRepo.available().includes('E31'));
  assert.ok(corrected.id);
  const production = create('E32', { id: 1 });
  statuses.set(production.ncf, 'Aceptado Condicional');
  assert.equal((await call('emit', production.saleId)).status, 'Enviado');
  assert.equal((await call('getStatus', production.saleId)).status, 'Aceptado Condicional');
  const productionDate = db.prepare('SELECT sale_date FROM sales WHERE id=?').get(production.saleId).sale_date; // fecha de la propia venta: el reloj de quien corre la prueba puede estar en otra zona
  assert.equal(salesRepo.getById(production.saleId).fiscal_issued_at, productionDate);
  assert.equal(ncfRepo.getLog({ status: 'emitido' }).length, 0);
  assert.deepEqual(ncfRepo.getLog({ status: 'emitido', copies: true }), [{
    id: production.saleId, ncf: production.ncf, fiscalDate: productionDate,
  }]);
  assert.throws(() => desktopEcf.providerResult({ ncf: e32.ncf }, e31.ncf), /mismo e-NCF/);
  assert.throws(() => desktopEcf.providerResult({ ncf: e31.ncf, rnc: '101000003' }, e31.ncf, '101000002'), /otro emisor/);

  // ── E44 / E45 y rangos de notas (F3) ──
  const issuer = { rnc: '101000002', name: 'EMISOR', address: 'Calle 1', incomeType: '01' };
  const day = todayStr();
  const mkSale = (total, tax, extra = {}) => ({ total, tax_amt: tax, payment_method: 'efectivo', customer_rnc: '', customer_name: '', ...extra });
  const exempt = [{ product_name: 'ARTÍCULO', qty: 1, unit_price: 100, net_subtotal: 100, tax_pct: 0, taxable: 0 }];
  const doc44 = desktopEcf.buildDocument({ ncf: 'E440000000001', expiry: day, date: day, sale: mkSale(100, 0, { customer_name: 'COMPRADOR' }), items: exempt, charges: [], issuer }).ECF;
  assert.equal(doc44.Encabezado.IdDoc.IndicadorMontoGravado, undefined);
  assert.ok(doc44.Encabezado.IdDoc.FechaVencimientoSecuencia);
  assert.deepEqual(doc44.Encabezado.Comprador, { RazonSocialComprador: 'COMPRADOR' });
  assert.equal(doc44.DetallesItems.Item[0].IndicadorFacturacion, 4);
  assert.equal(doc44.Encabezado.Totales.MontoExento, 100);
  assert.equal(doc44.Encabezado.Totales.TotalITBIS, undefined);
  assert.throws(() => desktopEcf.buildDocument({ ncf: 'E440000000001', expiry: day, date: day, sale: mkSale(100, 0), items: exempt, charges: [], issuer }), /E44/);
  const taxed = [{ product_name: 'ARTÍCULO', qty: 1, unit_price: 118, net_subtotal: 100, tax_pct: 18, taxable: 1 }];
  assert.throws(() => desktopEcf.buildDocument({ ncf: 'E440000000001', expiry: day, date: day, sale: mkSale(118, 18, { customer_name: 'X' }), items: taxed, charges: [], issuer }), /no lleva ITBIS/);
  assert.throws(() => desktopEcf.buildDocument({ ncf: 'E450000000001', expiry: day, date: day, sale: mkSale(118, 18), items: taxed, charges: [], issuer }), /Gubernamental/);
  const doc45 = desktopEcf.buildDocument({ ncf: 'E450000000001', expiry: day, date: day, sale: mkSale(118, 18, { customer_rnc: '401000001', customer_name: 'MINISTERIO' }), items: taxed, charges: [], issuer }).ECF;
  assert.equal(doc45.Encabezado.IdDoc.TipoeCF, 45);
  assert.ok(doc45.Encabezado.IdDoc.FechaVencimientoSecuencia);
  assert.equal(doc45.Encabezado.Totales.MontoGravadoI1, 100);
  assert.throws(() => desktopEcf.buildDocument({ ncf: 'E330000000001', expiry: day, date: day, sale: mkSale(118, 18), items: taxed, charges: [], issuer }), /e-NCF/);

  // Los rangos admiten los seis tipos; las notas no aparecen como comprobante de venta.
  for (const type of ['E33', 'E34', 'E44', 'E45']) {
    ecfRepo.addRange({ ...range, environment: settingsRepo.get('ecf_environment'), from: type + '0000000001', to: type + '0000000005' });
  }
  const available = ecfRepo.available();
  assert.ok(available.includes('E44') && available.includes('E45'));
  assert.ok(!available.includes('E33') && !available.includes('E34'));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ecf_sequences WHERE type IN ('E33','E34')").get().n, 2);
  assert.throws(() => ecfRepo.addRange({ ...range, environment: settingsRepo.get('ecf_environment'), from: 'E410000000001', to: 'E410000000005' }), /rango válido/);

  // Migración: una base con el esquema anterior conserva filas, ids y documentos.
  const Database = require('better-sqlite3');
  const legacy = new Database(':memory:');
  legacy.pragma('foreign_keys = ON');
  legacy.exec(`
    CREATE TABLE ecf_sequences (id INTEGER PRIMARY KEY AUTOINCREMENT, environment TEXT NOT NULL CHECK(environment IN ('test','production')),
      type TEXT NOT NULL CHECK(type IN ('E31','E32')), issuer_rnc TEXT NOT NULL, first_ncf TEXT NOT NULL, last_ncf TEXT NOT NULL,
      next_number INTEGER NOT NULL, expiry_date TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE ecf_documents (sale_id INTEGER PRIMARY KEY, sequence_id INTEGER NOT NULL REFERENCES ecf_sequences(id), encf TEXT NOT NULL UNIQUE);
    INSERT INTO ecf_sequences(environment,type,issuer_rnc,first_ncf,last_ncf,next_number,expiry_date,active) VALUES
      ('production','E31','101000002','E310000000001','E310000000100',7,'2027-01-01',1),
      ('test','E32','101000002','E320000000001','E320000000010',3,'2027-01-01',0);
    INSERT INTO ecf_documents VALUES (10, 1, 'E310000000006');
  `);
  const schema = require('../lib/ecf-sequences-schema');
  require('../lib/ecf-notes').ensureSchema(legacy); // en una actualización real la tabla de notas ya existe, vacía, al recrear ecf_sequences
  assert.throws(() => schema.ensureSequenceTypes(legacy), /transacción/);
  assert.equal(legacy.transaction(() => schema.ensureSequenceTypes(legacy))().rebuilt, true);
  assert.deepEqual(legacy.prepare('SELECT id,type,next_number,active FROM ecf_sequences ORDER BY id').all(),
    [{ id: 1, type: 'E31', next_number: 7, active: 1 }, { id: 2, type: 'E32', next_number: 3, active: 0 }]);
  assert.equal(legacy.prepare('SELECT sequence_id FROM ecf_documents').get().sequence_id, 1);
  legacy.prepare("INSERT INTO ecf_sequences(environment,type,issuer_rnc,first_ncf,last_ncf,next_number,expiry_date) VALUES('test','E34','1','E340000000001','E340000000002',1,'2027-01-01')").run();
  assert.equal(legacy.prepare('PRAGMA foreign_key_check').all().length, 0);
  assert.equal(legacy.transaction(() => schema.ensureSequenceTypes(legacy))().rebuilt, false);
  legacy.close();


  // ── Notas E34 de anulaciones, devoluciones y notas de crédito (F4) ──
  const { returnsRepo } = repo;
  const envNow = settingsRepo.get('ecf_environment');
  ecfRepo.addRange({ ...range, environment: envNow, from: 'E310000000301', to: 'E310000000330' });
  const setEcf = (saleId, status) => db.prepare('UPDATE ecf_documents SET status=? WHERE sale_id=?').run(status, saleId);
  const saleItem = { product_id: product, product_code: 'ECF-PRUEBA', qty: 1 };
  const parse = note => JSON.parse(db.prepare('SELECT payload FROM ecf_notes WHERE id=?').get(note.id).payload).ECF;

  // Anular un e-CF aceptado: la anulación se hace y la nota E34 (código 1) queda reservada.
  const voided = create('E31');
  setEcf(voided.saleId, 'Aceptado');
  repo.salesRepo.cancel(voided.saleId, 'prueba de anulación', admin.id, admin.name, {});
  const voidNote = ecfNotesRepo.reserve({ saleId: voided.saleId, sourceKind: 'void', type: 'E34', code: 1, reason: 'Anulación: prueba', userId: admin.id });
  assert.equal(voidNote.existing, false);
  assert.match(voidNote.note.encf, /^E34\d{10}$/);
  assert.equal(voidNote.note.amount, 106.2);
  assert.equal(voidNote.note.status, 'Reservado');
  const voidDoc = parse(voidNote.note);
  assert.equal(voidDoc.InformacionReferencia.NCFModificado, voided.ncf);
  assert.equal(voidDoc.InformacionReferencia.CodigoModificacion, 1);
  assert.equal(voidDoc.Encabezado.IdDoc.IndicadorNotaCredito, 0);
  assert.equal(voidDoc.Encabezado.Totales.MontoTotal, 106.2);
  assert.equal(voidDoc.Encabezado.Totales.TotalITBIS, 16.2);
  assert.deepEqual(Object.keys(voidDoc.InformacionReferencia), ['NCFModificado', 'FechaNCFModificado', 'CodigoModificacion', 'RazonModificacion']);
  assert.equal(ecfNotesRepo.reserve({ saleId: voided.saleId, sourceKind: 'void', type: 'E34', code: 1, reason: 'otra', userId: admin.id }).existing, true);

  // Devolver sobre un e-CF: solo donde se permite, sin B04, y el documento local lleva el e-NCF de la nota.
  const returned = create('E31');
  setEcf(returned.saleId, 'Aceptado');
  assert.throws(() => returnsRepo.create({ originalSaleId: returned.saleId, items: [saleItem], session: null, user: admin, reason: 'prueba' }), /no está disponible sobre un e-CF/);
  const giveBack = returnsRepo.create({ originalSaleId: returned.saleId, items: [saleItem], session: null, user: admin, reason: 'prueba de devolución', allowEcfNote: true });
  assert.equal(giveBack.ncf, '');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ncf_log WHERE sale_id=?').get(giveBack.returnId).n, 0);
  const returnNote = ecfNotesRepo.reserve({ saleId: returned.saleId, sourceKind: 'return', sourceSaleId: giveBack.returnId, type: 'E34', code: 3, amount: giveBack.total, reason: 'Devolución', userId: admin.id }).note;
  const returnRow = db.prepare('SELECT ncf,ecf_status FROM sales WHERE id=?').get(giveBack.returnId);
  assert.equal(returnRow.ncf, returnNote.encf);
  assert.equal(returnRow.ecf_status, 'Reservado');
  assert.equal(parse(returnNote).Encabezado.Totales.MontoTotal, giveBack.total);

  // Envío: una sola toma, y un resultado final no retrocede.
  assert.equal(ecfNotesRepo.claim(returnNote.id), true);
  assert.equal(ecfNotesRepo.claim(returnNote.id), false);
  ecfNotesRepo.release(returnNote.id, 'sin conexión');
  assert.equal(ecfNotesRepo.get(returnNote.id).status, 'Reservado');
  assert.equal(ecfNotesRepo.claim(returnNote.id), true);
  assert.equal(ecfNotesRepo.saveResult(returnNote.id, { status: 'Aceptado', qr: '', code: '', signedDate: '' }), 'Aceptado');
  assert.equal(db.prepare('SELECT ecf_status FROM sales WHERE id=?').get(giveBack.returnId).ecf_status, 'Aceptado');
  assert.equal(ecfNotesRepo.saveResult(returnNote.id, { status: 'Rechazado', qr: '', code: '', signedDate: '' }), 'Aceptado');

  // Saldo: las notas vivas no pueden pasar del total; una rechazada libera su monto.
  const balance = create('E31');
  setEcf(balance.saleId, 'Aceptado');
  const first = ecfNotesRepo.reserve({ saleId: balance.saleId, sourceKind: 'manual', type: 'E34', code: 3, amount: 100, reason: 'ajuste', userId: admin.id }).note;
  assert.throws(() => ecfNotesRepo.reserve({ saleId: balance.saleId, sourceKind: 'manual', type: 'E34', code: 3, amount: 10, reason: 'ajuste', userId: admin.id }), /saldo disponible/);
  db.prepare("UPDATE ecf_notes SET status='Rechazado' WHERE id=?").run(first.id);
  assert.equal(ecfNotesRepo.reserve({ saleId: balance.saleId, sourceKind: 'manual', type: 'E34', code: 3, amount: 10, reason: 'ajuste', userId: admin.id }).note.amount, 10);

  // Un e-CF que la DGII no aceptó se anula sin nota; uno enviado sin respuesta final se consulta primero.
  const unsent = create('E31');
  repo.salesRepo.cancel(unsent.saleId, 'nunca se envió', admin.id, admin.name, {});
  assert.throws(() => ecfNotesRepo.reserve({ saleId: unsent.saleId, sourceKind: 'void', type: 'E34', code: 1, reason: 'x', userId: admin.id }), /aceptado/);
  const pending = create('E31');
  setEcf(pending.saleId, 'En Proceso');
  assert.throws(() => repo.salesRepo.cancel(pending.saleId, 'sin respuesta final', admin.id, admin.name, {}), /respuesta final/);
  const notAccepted = create('E31');
  assert.throws(() => returnsRepo.create({ originalSaleId: notAccepted.saleId, items: [saleItem], session: null, user: admin, reason: 'prueba', allowEcfNote: true }), /aún no está aceptado/);

  // Representación impresa de la nota E34 aceptada: formato 18.2 con el e-NCF modificado.
  db.prepare("UPDATE ecf_notes SET qr_url='https://ecf.dgii.gov.do/testecf/consultatimbre?x=1',security_code='NOTE12',signed_date='04-12-2026 10:00:00' WHERE id=?").run(returnNote.id);
  printContext.sale = salesRepo.getById(giveBack.returnId);
  const noteHtml = vm.runInContext('_printEcfNoteRepresentation(sale)', printContext);
  assert.match(noteHtml, /Nota de Crédito Electrónica/);
  assert.match(noteHtml, new RegExp('e-NCF modificado: ' + returned.ncf));
  assert.match(noteHtml, /Corrige montos del NCF modificado/);
  assert.match(noteHtml, /NOTE12/);
  assert.doesNotMatch(noteHtml, /Fecha de vencimiento/);
  assert.equal(vm.runInContext('_printEcfRepresentation(sale)', printContext), '');

  // Nota de débito E33 sobre un e-CF aceptado: sin B03, con el neto y el ITBIS del documento local.
  const debitBase = create('E31');
  setEcf(debitBase.saleId, 'Aceptado');
  assert.equal(ecfNotesRepo.preflight({ saleId: debitBase.saleId, type: 'E33', code: 3, amount: 50 }).amount, 50);
  assert.throws(() => ecfNotesRepo.preflight({ saleId: debitBase.saleId, type: 'E33', code: 3, amount: 200 }), /supera el total/);
  const debitSale = salesRepo.create({
    session: null, customer: { id: buyer, name: 'COMPRADOR DE PRUEBA', rnc: '101000001' },
    items: [{ kind: 'service', non_stock: true, product_id: null, product_code: 'ND', product_name: 'Nota de débito · flete', unit_cost: 0, unit_price: 50, qty: 1, taxable: 1, tax_pct: 18 }],
    payment: { method: 'credito' }, user: admin, type: 'factura', debitNote: { originalSaleId: debitBase.saleId },
  });
  assert.ok(!db.prepare('SELECT ncf FROM sales WHERE id=?').get(debitSale.saleId).ncf);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ncf_log WHERE sale_id=?').get(debitSale.saleId).n, 0);
  const debitNote = ecfNotesRepo.reserve({ saleId: debitBase.saleId, sourceKind: 'debit', sourceSaleId: debitSale.saleId, type: 'E33', code: 3, amount: debitSale.total, parts: { net: debitSale.subtotal, tax: debitSale.taxAmt }, reason: 'Nota de débito: flete', userId: admin.id }).note;
  const debitDoc = parse(debitNote);
  assert.match(debitNote.encf, /^E33\d{10}$/);
  assert.equal(debitDoc.Encabezado.IdDoc.TipoeCF, 33);
  assert.ok(debitDoc.Encabezado.IdDoc.FechaVencimientoSecuencia);
  assert.equal(debitDoc.Encabezado.IdDoc.IndicadorNotaCredito, undefined);
  assert.equal(debitDoc.Encabezado.Totales.MontoTotal, 50);
  assert.equal(debitDoc.InformacionReferencia.NCFModificado, debitBase.ncf);
  assert.equal(db.prepare('SELECT ncf FROM sales WHERE id=?').get(debitSale.saleId).ncf, debitNote.encf);
  assert.throws(() => salesRepo.create({
    session: null, customer: { id: buyer, name: 'COMPRADOR DE PRUEBA', rnc: '101000001' },
    items: [{ kind: 'service', non_stock: true, product_id: null, product_code: 'ND', product_name: 'ND', unit_cost: 0, unit_price: 10, qty: 1, taxable: 1, tax_pct: 18 }],
    payment: { method: 'credito' }, user: admin, type: 'factura', debitNote: { originalSaleId: create('E31').saleId },
  }), /aún no está aceptado/);

  // E44 y E45 de punta a punta, por el mismo camino que usa el cobro.
  settingsRepo.set('pos_invoice_tax_toggle', '1');
  db.prepare('UPDATE products SET stock=100 WHERE id=?').run(product);
  const e44 = salesRepo.create({ ...saleData, customer: { id: buyer }, payment: { ncfType: 'E44', method: 'efectivo', taxDisabled: true } });
  assert.match(e44.ncf, /^E44\d{10}$/);
  const doc44End = JSON.parse(db.prepare('SELECT payload FROM ecf_documents WHERE sale_id=?').get(e44.saleId).payload).ECF;
  assert.equal(doc44End.Encabezado.Totales.TotalITBIS, undefined);
  assert.equal(doc44End.Encabezado.Totales.MontoExento, 118);
  assert.throws(() => create('E44'), /no lleva ITBIS/);
  assert.match(create('E45').ncf, /^E45\d{10}$/);

  // Envío de una nota: éxito, fallo del proveedor, consulta que no la encuentra y reenvío.
  ecfRepo.addRange({ ...range, environment: settingsRepo.get('ecf_environment'), from: 'E340000000101', to: 'E340000000110' });
  const sendable = create('E31');
  setEcf(sendable.saleId, 'Aceptado');
  const sendNote = ecfNotesRepo.reserve({ saleId: sendable.saleId, sourceKind: 'manual', type: 'E34', code: 3, amount: 20, reason: 'ajuste', userId: admin.id }).note;
  let noteResponse = { ok: false, status: 500 };
  let noteQuery = { ok: false, status: 404 };
  const noteFetch = async (url, options) => {
    if (String(url).endsWith('/customer/authentication')) return { ok: true, status: 200, json: async () => ({ idToken: 'token' }) };
    if (!options || options.method !== 'POST') return noteQuery;
    return noteResponse;
  };
  const noteHandlers = new Map();
  vm.runInNewContext(main.slice(main.indexOf('function ecfAdmin('), main.indexOf('// ── Historial de e-CF')), {
    ipcMain: { handle: (channel, handler) => noteHandlers.set(channel, handler) },
    require: () => repo, authRepo, settingsRepo, ecfRepo, ecfNotesRepo, desktopEcf, fetch: noteFetch, AbortSignal,
  });
  const noteCall = (action) => noteHandlers.get('ecf:' + action)(null, { noteId: sendNote.id, requestUserId: admin.id });
  assert.equal((await noteCall('noteEmit')).ok, false);
  assert.equal(ecfNotesRepo.get(sendNote.id).status, 'Por confirmar');
  assert.equal((await noteCall('noteEmit')).ok, false); // ya se intentó: no se reenvía a ciegas
  assert.match((await noteCall('noteStatus')).error, /no recibió esta nota/);
  assert.equal(ecfNotesRepo.get(sendNote.id).status, 'Reservado');
  noteResponse = { ok: true, status: 200, json: async () => ({ ncf: sendNote.encf, status: 'Aceptado', securityCode: 'ABC123', signedDate: '04-12-2026 10:00:00', qr_url: 'https://ecf.dgii.gov.do/testecf/consultatimbre?x=1' }) };
  const sentOk = await noteCall('noteEmit');
  assert.equal(sentOk.ok, true);
  assert.equal(sentOk.status, 'Aceptado');
  const accepted = ecfNotesRepo.get(sendNote.id);
  assert.equal(accepted.security_code, 'ABC123');
  assert.equal(accepted.error_message, '');

  // Factura que el proveedor nunca recibió (se cortó el internet al enviar): al consultarla se libera para reenviar.
  ecfRepo.addRange({ ...range, environment: settingsRepo.get('ecf_environment'), from: 'E310000000401', to: 'E310000000410' });
  const lost = create('E31');
  let lostPost = 'cae';
  let lostQuery = { ok: false, status: 404 };
  const lostFetch = async (url, options) => {
    if (String(url).endsWith('/customer/authentication')) return { ok: true, status: 200, json: async () => ({ idToken: 'token' }) };
    if (options && options.method === 'POST') {
      if (lostPost === 'cae') throw new Error('Sin internet');
      return { ok: true, status: 200, json: async () => ({ ecf: lost.ncf }) };
    }
    return lostQuery;
  };
  const lostHandlers = new Map();
  vm.runInNewContext(main.slice(main.indexOf('function ecfAdmin('), main.indexOf('// ── Historial de e-CF')), {
    ipcMain: { handle: (channel, handler) => lostHandlers.set(channel, handler) },
    require: () => repo, authRepo, settingsRepo, ecfRepo, ecfNotesRepo, desktopEcf, fetch: lostFetch, AbortSignal,
  });
  const lostCall = action => lostHandlers.get('ecf:' + action)(null, { saleId: lost.saleId, requestUserId: admin.id });
  assert.equal((await lostCall('emit')).ok, false);
  assert.equal(salesRepo.getById(lost.saleId).ecf_status, 'Por confirmar');
  assert.equal((await lostCall('emit')).ok, false); // sigue sin reenviarse a ciegas
  assert.match((await lostCall('getStatus')).error, /no recibió este e-CF/);
  assert.equal(salesRepo.getById(lost.saleId).ecf_status, 'Reservado');
  assert.equal(salesRepo.getById(lost.saleId).ecf_sent_at, null);
  assert.equal(db.prepare('SELECT encf FROM ecf_documents WHERE sale_id=?').get(lost.saleId).encf, lost.ncf);
  lostPost = 'ok';
  assert.equal((await lostCall('emit')).ok, true);
  assert.equal(salesRepo.getById(lost.saleId).ecf_status, 'Enviado');
  // Un 404 sobre un documento ya enviado no lo libera: se conserva para conciliar.
  assert.match((await lostCall('getStatus')).error, /HTTP 404/);
  assert.equal(salesRepo.getById(lost.saleId).ecf_status, 'Enviado');

  // Reglas puras de la nota.
  const ecfNotes = require('../lib/ecf-notes');
  const base = { type: '34', total: 118, tax: 18, issuedOn: '2026-12-01', today: '2026-12-04' };
  assert.deepEqual(ecfNotes.planNote({ ...base, code: 1 }), { amount: 118, net: 100, tax: 18, taxPct: 18, within30Days: true });
  assert.equal(ecfNotes.planNote({ ...base, code: 3, amount: 59, issuedOn: '2026-10-01' }).tax, 0);
  assert.equal(ecfNotes.planNote({ ...base, code: 2 }).amount, 0);
  assert.throws(() => ecfNotes.planNote({ ...base, code: 1, credited: 118 }), /acreditada por completo/);
  assert.throws(() => ecfNotes.planNote({ ...base, type: '33', code: 1 }), /código 3/);
  assert.throws(() => ecfNotes.planNote({ ...base, type: '33', code: 3, amount: 100, debited: 30 }), /supera el total/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='ux_ecf_notes_source'").get().n, 1);

  console.log('✓ E31/E32: reserva transaccional, descuentos, límites, envío único, consulta, rechazo y aislamiento fiscal de TesteCF.');
}

test().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  db.close();
  fs.rmSync(directory, { recursive: true, force: true });
});
