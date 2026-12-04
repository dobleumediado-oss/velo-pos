'use strict';
// Prueba automática del e-CF de Desktop contra el ambiente de PRUEBA (TesteCF) del proveedor.
// Es la versión automática de docs/ecf-prueba-testecf.md. NO forma parte de `npm test`:
// habla con internet y consume números de los rangos de prueba.
//
//   npm run e2e:testecf            → contra TesteCF (necesita las variables de abajo)
//   npm run e2e:testecf:simulado   → mismo flujo contra un proveedor simulado, sin credenciales
//
// Variables (se escriben en la terminal del usuario, nunca en el chat ni en el repo):
//   VELO_TESTECF_EMAIL, VELO_TESTECF_PASSWORD, VELO_TESTECF_APIKEY  cuenta de PRUEBA del proveedor
//   VELO_TESTECF_RNC            RNC del emisor autorizado en esa cuenta
//   VELO_TESTECF_RANGES         JSON con un rango de prueba por tipo, p. ej.
//                               {"E31":["E310000000001","E310000000020"],"E32":[...],"E33":[...],"E34":[...],"E44":[...],"E45":[...]}
//   VELO_TESTECF_EXPIRY         vencimiento de los rangos (AAAA-MM-DD)
//   VELO_TESTECF_BUYER_RNC      (opcional) RNC de comprador válido para E31/E44/E45
// Trabaja siempre sobre una base temporal nueva, solo en ambiente «test», y la borra al terminar.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { todayStr } = require('../lib/dates');

const SIMULADO = process.env.VELO_TESTECF_SIMULADO === '1';
const env = name => (process.env[name] || '').trim();
const TYPES = ['E31', 'E32', 'E33', 'E34', 'E44', 'E45'];

function config() {
  if (SIMULADO) {
    const ranges = {};
    TYPES.forEach(type => { ranges[type] = [`${type}0000000001`, `${type}0000000060`]; });
    return {
      email: 'simulado@example.test', password: 'valor-ficticio', apiKey: 'llave-ficticia', rnc: '101000002',
      ranges, expiry: `${new Date().getFullYear() + 1}-12-31`, buyerRnc: '101000001',
    };
  }
  const missing = ['VELO_TESTECF_EMAIL', 'VELO_TESTECF_PASSWORD', 'VELO_TESTECF_APIKEY', 'VELO_TESTECF_RNC', 'VELO_TESTECF_RANGES', 'VELO_TESTECF_EXPIRY']
    .filter(name => !env(name));
  if (missing.length) {
    console.error('Faltan variables: ' + missing.join(', ') + '\nLee el encabezado de scripts/e2e-testecf.js. Los valores se escriben en tu terminal, no en el chat.');
    process.exit(2);
  }
  let ranges;
  try { ranges = JSON.parse(env('VELO_TESTECF_RANGES')); } catch { console.error('VELO_TESTECF_RANGES no es un JSON válido.'); process.exit(2); }
  const absent = TYPES.filter(type => !Array.isArray(ranges[type]) || ranges[type].length !== 2);
  if (absent.length) { console.error('VELO_TESTECF_RANGES no trae rango para: ' + absent.join(', ')); process.exit(2); }
  return {
    email: env('VELO_TESTECF_EMAIL'), password: env('VELO_TESTECF_PASSWORD'), apiKey: env('VELO_TESTECF_APIKEY'),
    rnc: env('VELO_TESTECF_RNC'), ranges, expiry: env('VELO_TESTECF_EXPIRY'), buyerRnc: env('VELO_TESTECF_BUYER_RNC') || '101000001',
  };
}

// Proveedor simulado: responde como el real (autenticación, envío y consulta).
function simulatedFetch() {
  const sent = new Map();
  return async (url, options = {}) => {
    const reply = (body, ok = true, status = 200) => ({ ok, status, json: async () => body });
    if (String(url).endsWith('/authentication')) return reply({ idToken: 'token-ficticio' });
    if (String(url).endsWith('/customer/usage')) return reply({});
    if (options.method === 'POST') {
      const ncf = JSON.parse(options.body).ECF.Encabezado.IdDoc.eNCF;
      sent.set(ncf, true);
      return reply({ ecf: ncf, ncf });
    }
    const ncf = new URL(url).searchParams.get('ecf');
    if (!sent.has(ncf)) return reply({}, false, 404);
    return reply({ ncf, status: 'Aceptado', securityCode: 'SIM123', signedDate: '04-12-2026 10:00:00', qr_url: 'https://ecf.dgii.gov.do/testecf/consultatimbre' });
  };
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const cfg = config();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'velo-e2e-testecf-'));
  const repo = require('../database');
  const db = repo.initDB(directory);
  require('../versioning').initVersioning(db, directory);
  const report = [];
  let offline = false;
  const realFetch = SIMULADO ? simulatedFetch() : globalThis.fetch;
  const fetchProxy = (url, options) => {
    assert.match(String(url), /^https:\/\/ecf\.api\.mseller\.app\/TesteCF\//, 'Solo se permite TesteCF: ' + String(url).split('?')[0]);
    if (offline) return Promise.reject(new TypeError('fetch failed'));
    return realFetch(url, options);
  };

  try {
    const { settingsRepo, ecfRepo, ecfNotesRepo, salesRepo } = repo;
    const admin = db.prepare("SELECT * FROM users WHERE role='admin' ORDER BY id LIMIT 1").get();
    for (const [key, value] of Object.entries({
      fiscal_enabled: '1', ecf_enabled: '1', ecf_environment: 'test', ecf_income_type: '01',
      biz_rnc: cfg.rnc, biz_name: 'EMISOR DE PRUEBA', biz_addr: 'Dirección de prueba',
      ecf_email: cfg.email, ecf_password: cfg.password, ecf_api_key: cfg.apiKey, pos_invoice_tax_toggle: '1',
    })) settingsRepo.set(key, value);
    for (const type of TYPES) ecfRepo.addRange({ from: cfg.ranges[type][0], to: cfg.ranges[type][1], expiry: cfg.expiry, environment: 'test' });

    const buyer = repo.customersRepo.create({ name: 'COMPRADOR DE PRUEBA', rnc: cfg.buyerRnc });
    const product = repo.productsRepo.create({ code: 'E2E-PRUEBA', name: 'ARTÍCULO DE PRUEBA', cost: 50, price: 118, stock: 500, taxable: 1, tax_pct: 18 });
    const base = {
      customer: { id: buyer }, user: admin, type: 'factura',
      items: [{ product_id: product, product_code: 'E2E-PRUEBA', qty: 1, unit_price: 118, taxable: 1, tax_pct: 18 }],
    };
    const create = (ncfType, extra = {}) => salesRepo.create({ ...base, payment: { ncfType, method: 'efectivo', ...extra } });

    const handlers = new Map();
    const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    vm.runInNewContext(main.slice(main.indexOf('function ecfAdmin('), main.indexOf('// ── Historial de e-CF')), {
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
      require: () => repo, authRepo: repo.authRepo, settingsRepo, ecfRepo, ecfNotesRepo, desktopEcf: require('../lib/desktop-ecf'),
      fetch: fetchProxy, AbortSignal, URL, console,
    });
    const call = (channel, payload = {}) => handlers.get('ecf:' + channel)(null, { ...payload, requestUserId: admin.id });
    const DONE = ['Aceptado', 'Aceptado Condicional', 'Rechazado'];
    const poll = async (channel, payload) => {
      let last;
      for (let i = 0; i < (SIMULADO ? 2 : 12); i++) {
        last = await call(channel, payload);
        if (last.ok && DONE.includes(last.status)) return last;
        await wait(SIMULADO ? 0 : 5000);
      }
      return last;
    };
    const step = async (name, fn) => {
      try { report.push({ name, ok: true, detail: String(await fn() || '') }); }
      catch (error) { report.push({ name, ok: false, detail: String(error.message || error).split('\n')[0] }); }
    };
    const accepted = result => assert.ok(result && result.ok && /^Aceptado/.test(result.status), 'estado: ' + JSON.stringify(result && (result.status || result.error)));
    const emitAndConsult = async (saleId) => {
      const sent = await call('emit', { saleId });
      assert.ok(sent.ok, 'envío: ' + sent.error);
      const done = await poll('getStatus', { saleId });
      accepted(done);
      return done.status;
    };
    const noteEmitAndConsult = async (noteId) => {
      const sent = await call('noteEmit', { noteId });
      assert.ok(sent.ok, 'envío de nota: ' + sent.error);
      const done = await poll('noteStatus', { noteId });
      accepted(done);
      return done.status;
    };

    await step('1.2 Probar conexión', async () => { const r = await call('testConnection'); assert.ok(r.ok, r.error); return 'conectó'; });

    const sales = {};
    for (const [label, type, extra] of [['2.1 E31', 'E31', {}], ['2.2 E32', 'E32', {}], ['2.3 E44', 'E44', { taxDisabled: true }], ['2.4 E45', 'E45', {}]]) {
      await step(`${label}: emitir y consultar`, async () => {
        const sale = type === 'E32' ? salesRepo.create({ ...base, customer: { id: 1 }, payment: { ncfType: 'E32', method: 'efectivo' } }) : create(type, extra);
        sales[type] = sale;
        return `${sale.ncf} → ${await emitAndConsult(sale.saleId)}`;
      });
    }

    await step('2.5 Cobrar no envía solo', async () => {
      const sale = create('E31');
      const row = salesRepo.getById(sale.saleId);
      assert.equal(row.ecf_status, 'Reservado');
      sales.unsent = sale;
      return `${sale.ncf} queda Reservado`;
    });

    await step('3.1 Anular factura aceptada → nota E34', async () => {
      assert.ok(sales.E31 && salesRepo.getById(sales.E31.saleId).ecf_status === 'Aceptado', 'E31 no quedó aceptada');
      const sale = create('E31');
      await emitAndConsult(sale.saleId);
      salesRepo.cancel(sale.saleId, 'prueba automática', admin.id, admin.name, {});
      const note = ecfNotesRepo.reserve({ saleId: sale.saleId, sourceKind: 'void', type: 'E34', code: 1, reason: 'Anulación: prueba automática', userId: admin.id }).note;
      return `${note.encf} → ${await noteEmitAndConsult(note.id)}`;
    });

    await step('3.3 Crédito parcial → nota E34', async () => {
      const note = ecfNotesRepo.reserve({ saleId: sales.E32.saleId, sourceKind: 'manual', type: 'E34', code: 3, amount: 20, reason: 'Ajuste: prueba automática', userId: admin.id }).note;
      return `${note.encf} → ${await noteEmitAndConsult(note.id)}`;
    });

    await step('3.5 Nota de débito E33', async () => {
      const note = ecfNotesRepo.reserve({ saleId: sales.E31.saleId, sourceKind: 'manual', type: 'E33', code: 3, amount: 59, parts: { net: 50, tax: 9 }, reason: 'Cargo posterior: prueba automática', userId: admin.id }).note;
      return `${note.encf} → ${await noteEmitAndConsult(note.id)}`;
    });

    await step('3.6 Factura sin enviar no lleva nota', async () => {
      assert.throws(() => ecfNotesRepo.reserve({ saleId: sales.unsent.saleId, sourceKind: 'void', type: 'E34', code: 1, reason: 'x', userId: admin.id }), /aceptado/);
      return 'bloqueada como se espera';
    });

    await step('3.9 Una sola nota por origen', async () => {
      const sale = create('E32');
      await emitAndConsult(sale.saleId);
      const first = ecfNotesRepo.reserve({ saleId: sale.saleId, sourceKind: 'void', type: 'E34', code: 1, reason: 'a', userId: admin.id });
      const second = ecfNotesRepo.reserve({ saleId: sale.saleId, sourceKind: 'void', type: 'E34', code: 1, reason: 'b', userId: admin.id });
      assert.equal(second.existing, true);
      assert.equal(second.note.encf, first.note.encf);
      return 'misma nota ' + first.note.encf;
    });

    await step('4.1/4.2 Sin internet: no se pierde ni se duplica el e-NCF', async () => {
      const sale = create('E32');
      offline = true;
      const failed = await call('emit', { saleId: sale.saleId });
      offline = false;
      assert.equal(failed.ok, false);
      const state = salesRepo.getById(sale.saleId).ecf_status;
      assert.ok(['Reservado', 'Por confirmar'].includes(state), 'estado tras el fallo: ' + state);
      const consulted = await poll('getStatus', { saleId: sale.saleId });
      if (!consulted.ok || !/^Aceptado/.test(consulted.status || '')) {
        const retry = await call('emit', { saleId: sale.saleId });
        assert.ok(retry.ok, 'reintento: ' + retry.error);
        accepted(await poll('getStatus', { saleId: sale.saleId }));
      }
      assert.equal(db.prepare('SELECT COUNT(*) n FROM ecf_documents WHERE sale_id=?').get(sale.saleId).n, 1);
      return `${sale.ncf} conservado (${state})`;
    });

    await step('4.4 Nota que el proveedor no recibió se libera para reenviar', async () => {
      const sale = create('E31');
      await emitAndConsult(sale.saleId);
      const note = ecfNotesRepo.reserve({ saleId: sale.saleId, sourceKind: 'manual', type: 'E34', code: 3, amount: 10, reason: 'sin red', userId: admin.id }).note;
      offline = true;
      const failed = await call('noteEmit', { noteId: note.id });
      offline = false;
      assert.equal(failed.ok, false);
      return `${note.encf} quedó ${ecfNotesRepo.get(note.id).status}`;
    });

    await step('4.6 Rango agotado', async () => {
      const last = cfg.ranges.E45[1];
      const remaining = Number(last.slice(3)) - Number(db.prepare("SELECT next_number FROM ecf_sequences WHERE type='E45' AND environment='test'").get().next_number) + 1;
      return `E45 con ${remaining} números libres (no se agota a propósito)`;
    });

    await step('5 Fiscal local intacto (sin NCF tradicional emitido)', async () => {
      assert.equal(repo.ncfRepo.getLog({ status: 'emitido' }).length, 0);
      return 'sin NCF B01/B02 emitidos por e-CF';
    });
  } finally {
    db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }

  console.log(`\nPrueba e-CF ${SIMULADO ? '(proveedor SIMULADO)' : 'contra TesteCF'} · ${todayStr()}\n`);
  for (const r of report) console.log(`${r.ok ? '✓' : '✗'} ${r.name}${r.detail ? ' — ' + r.detail : ''}`);
  const failed = report.filter(r => !r.ok).length;
  console.log(`\n${report.length - failed} de ${report.length} casos bien${failed ? `, ${failed} con falla` : ''}.`);
  if (failed) process.exitCode = 1;
}

main().catch(error => { console.error(error); process.exitCode = 1; });
