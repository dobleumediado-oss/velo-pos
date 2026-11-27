const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src/js/pos/payment-modal-controller.js'), 'utf8');
const context = vm.createContext({ window: {}, Promise, Set });
vm.runInContext(source, context);
const factory = context.window.VeloPOSModules.paymentController;
const deferred = () => { let resolve; const promise = new Promise(r => resolve = r); return { promise, resolve }; };
(async () => {
  const a = { itype: 'factura', pmeth: 'efectivo' }, b = { ...a };
  let current = a;
  const calls = [], timers = [], requests = [];
  const ports = new Proxy({
    readEnvironment() {
      const rates = deferred(), sequences = deferred(), invoice = deferred();
      requests.push({ rates, sequences, invoice });
      return { config: { fiscalEnabled: true }, ncfLabels: {}, salespeople: [], api: {
        banner: { getRates: () => rates.promise }, ncf: { getSequences: () => sequences.promise },
        ecf: { available: async () => ({ data: [] }) }, documents: { peekNextInvoice: () => invoice.promise }
      } };
    }, currentInv: () => current, getDocument: () => ({ getElementById: () => null }),
    posTieneQueCobrar: () => true, calcTotals: () => ({ total: 100, subtotal: 100 }),
    _posUserCanSellCredit: () => true, _posAmountDue: () => 100, _posTradeInAmount: () => 0,
    renderView: value => { assert.deepEqual(value.ncfLabels, {}); return 'modal'; },
    openModal: () => calls.push('open'), setBaseTotals: () => {},
    setTimeout: fn => timers.push(fn), posRenderPrintOutput: async () => {},
    posNcfSequenceAvailable: () => true,
    setPreview: value => calls.push(['preview', value]), setUsdRate: value => calls.push(['rate', value]),
  }, { get: (target, key) => key in target ? target[key] : (...args) => calls.push([key, ...args]) });
  const controller = factory(ports);
  controller.open(a);
  current = b;
  controller.open(b);
  const afterOpen = calls.length;
  requests[0].rates.resolve({ data: { usd: { venta: { value: 60 } } } });
  requests[0].sequences.resolve({ data: [{ type: 'B01', next_issue_ncf: 'B0100000001' }] });
  requests[0].invoice.resolve({ ok: true, formatted: 'FAC-A' });
  timers.slice(0, 2).forEach(fn => fn());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, afterOpen, 'las respuestas del ticket anterior no deben modificar el modal activo');
  requests[1].rates.resolve({ data: { usd: { venta: { value: 61 } } } });
  requests[1].sequences.resolve({ data: [{ type: 'B01', next_issue_ncf: 'B0100000002' }] });
  requests[1].invoice.resolve({ ok: true, formatted: 'FAC-B' });
  timers.slice(2).forEach(fn => fn());
  await new Promise(resolve => setImmediate(resolve));
  assert(calls.some(x => x[0] === 'rate' && x[1] === 61));
  assert(calls.some(x => x[0] === 'preview' && x[1].invoice === 'FAC-B'));
  assert(calls.some(x => x[0] === 'preview' && x[1].proximo?.B01 === 'B0100000002'));
  // Otra apertura del mismo documento invalida también la generación anterior.
  controller.open(b); controller.open(b);
  const marker = calls.length;
  requests[2].invoice.resolve({ ok: true, formatted: 'STALE' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, marker);
  assert(!/\b(?:DB|CFG|user|NCF_TYPE_LABELS)\b/.test(source), 'el controlador debe recibir sus dependencias explícitamente');
  for (const file of ['src/main/database-context.js', 'src/main/repos/customer-read-repo.js', 'src/main/ipc/handlers/customer-read.js']) {
    const code = fs.readFileSync(path.join(root, file), 'utf8');
    assert(!/require\(['"][^'"]*(?:database|main)\.?(?:js)?['"]\)/.test(code), file + ': sin acceso inverso a la fachada raíz');
  }
  console.log('C6 modal: apertura, contratos fiscales de lectura, generaciones, respuestas tardías y dependencias explícitas PASS');
})().catch(error => { console.error(error); process.exitCode = 1; });
