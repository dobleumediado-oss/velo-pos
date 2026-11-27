#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const elements = new Map();
const localValues = new Map();
const element = id => {
  if (!elements.has(id)) {
    const classes = new Set();
    elements.set(id, {
      id, textContent: '', innerHTML: '', value: '', disabled: false, style: {}, dataset: {},
      focus() {}, select() {},
      classList: {
        add(...names) { names.forEach(name => classes.add(name)); },
        remove(...names) { names.forEach(name => classes.delete(name)); },
        toggle(name, force) {
          if (force === undefined ? !classes.has(name) : force) classes.add(name);
          else classes.delete(name);
          return classes.has(name);
        },
        contains(name) { return classes.has(name); },
      },
    });
  }
  return elements.get(id);
};

const context = vm.createContext({
  console,
  Date,
  Intl,
  setTimeout,
  clearTimeout,
  AbortController,
  svg() { return ''; },
  toast() {},
  window: {
    api: { sync: { onChanged() {} } },
    localStorage: {
      getItem(key) { return localValues.has(key) ? localValues.get(key) : null; },
      setItem(key, value) { localValues.set(key, String(value)); },
      removeItem(key) { localValues.delete(key); },
    },
  },
  document: {
    getElementById(id) {
      if (id === 'inv-tabs') return null;
      return elements.get(id) || null;
    },
  },
});

const dataSource = fs.readFileSync(path.join(root, 'src/js/data.js'), 'utf8');
const businessDatesSource = fs.readFileSync(path.join(root, 'src/js/business-dates.js'), 'utf8');
// La app carga business-dates.js antes que data.js (ver src/index.html).
vm.runInContext(businessDatesSource, context);
vm.runInContext(fs.readFileSync(path.join(root, 'src/js/pos/document-state.js'), 'utf8'), context);
vm.runInContext(`${dataSource}\nthis.__posState={
  addInvoice,removeInvoice,resetInvoices,currentInv,renumberInvoices,
  setActive(v){activeInvoice=v},
  setUser(v){user=v},
  setTax(v){CFG.itbis=v},
  setInvoiceTaxConfig(v){CFG.invoiceTaxToggleEnabled=v;CFG.charges_taxable=v},
  setSettings(v){DB.settings=v||{}},
  setCustomers(v){DB.customers=v},
  setProducts(v){DB.products=v},
  setPreventaConfig(enabled,roles){CFG.module_preventa=enabled;CFG.module_preventa_roles=roles},
  setConduceConfig(enabled,roles){CFG.module_conduce=enabled;CFG.module_conduce_roles=roles},
  persistWorkspace:posPersistWorkspaceNow,
  restoreWorkspace:posRestoreWorkspace,
  listDrafts:posListDrafts,
  saveDraft:posSaveDraft,
  deleteDraft:posDeleteDraft,
  resetRecoveryAttempt(){_posWorkspaceRecoveryUser=''},
  snapshot(){return {activeInvoice,invCounter,invoices:invoices.map(i=>({id:i.id,cart:[...i.cart],charges:[...(i.charges||[])],cliId:i.cliId,cliName:i.cliName,disc:i.disc,itype:i.itype,draftId:i.draftId,priceChangeAuthToken:i.priceChangeAuthToken,creditLimitAuthToken:i.creditLimitAuthToken}))}}
};`, context, { filename: 'data.js' });

const state = context.__posState;
state.resetInvoices();
state.currentInv().cart.push({ name: 'Artículo', price: 105, qty: 1 });
state.removeInvoice(0);
assert.strictEqual(Array.from(state.snapshot().invoices, i => i.id).join(','), '1');
assert.strictEqual(state.currentInv().cart.length, 0, 'cerrar el único ticket debe limpiarlo');

state.addInvoice();
state.addInvoice();
state.setActive(1); // Mantener activa la #2 mientras se cierra la #1.
state.currentInv().cart.push({ marker: 'factura-activa' });
state.removeInvoice(0);
assert.strictEqual(state.currentInv().id, 1, 'las pestañas restantes deben renumerarse');
assert.strictEqual(state.currentInv().cart[0].marker, 'factura-activa',
  'cerrar una pestaña anterior debe conservar el carrito activo');
console.log('  ✓ cerrar el único ticket no crea automáticamente Factura #2');
console.log('  ✓ cerrar otra pestaña conserva el carrito activo y compacta los números');

state.resetInvoices();
state.addInvoice();                 // #1, #2
state.removeInvoice(1);             // queda #1
state.addInvoice();                 // reutiliza #2: #1, #2
assert.strictEqual(state.currentInv().id, 2, 'debe reutilizar el primer número disponible');
state.removeInvoice(0);             // queda la antigua #2, renumerada como #1
state.removeInvoice(0);             // se cerraron todas → permanece #1 limpia
assert.strictEqual(state.currentInv().id, 1, 'al cerrar todos los tickets debe volver a #1');
assert.strictEqual(state.snapshot().invCounter, 1, 'el contador debe reiniciarse con el ciclo');
state.addInvoice();
assert.strictEqual(state.currentInv().id, 2, 'después del reinicio el botón + debe crear #2');
console.log('  ✓ reutiliza números libres y al cerrar todos vuelve a Factura #1');

state.resetInvoices();
state.setUser({ id: 77, role: 'cajero' });
state.currentInv().cart.push({ product_id: 9, name: 'Ticket recuperable', price: 1250, qty: 2 });
state.currentInv().charges.push({ description: 'Envío', amount: 200 });
state.currentInv().cliId = 14;
state.currentInv().disc = 5;
state.currentInv().priceChangeAuthToken = 'no-restaurar-precio';
state.currentInv().creditLimitAuthToken = 'no-restaurar-credito';
state.addInvoice();
state.currentInv().itype = 'cotizacion';
state.currentInv().cart.push({ product_id: 10, name: 'Segunda pestaña', price: 500, qty: 1 });
assert.strictEqual(state.persistWorkspace(), true, 'debe guardar el espacio de trabajo local');
state.resetInvoices();
state.resetRecoveryAttempt();
assert.strictEqual(state.restoreWorkspace(), 2, 'debe recuperar todas las pestañas con contenido');
const recoveredWorkspace = state.snapshot();
assert.strictEqual(recoveredWorkspace.invoices.length, 2);
assert.strictEqual(recoveredWorkspace.activeInvoice, 1,
  'debe conservar como activa la pestaña que estaba seleccionada');
assert.strictEqual(recoveredWorkspace.invoices[0].cart[0].name, 'Ticket recuperable');
assert.strictEqual(recoveredWorkspace.invoices[0].charges[0].amount, 200);
assert.strictEqual(recoveredWorkspace.invoices[0].cliId, 14);
assert.strictEqual(recoveredWorkspace.invoices[0].disc, 5);
assert.strictEqual(recoveredWorkspace.invoices[1].itype, 'cotizacion');
assert.strictEqual(recoveredWorkspace.invoices[0].priceChangeAuthToken, null,
  'las autorizaciones de precio no deben sobrevivir un reinicio');
assert.strictEqual(recoveredWorkspace.invoices[0].creditLimitAuthToken, '',
  'las autorizaciones de crédito no deben sobrevivir un reinicio');
console.log('  ✓ recupera tickets abiertos sin restaurar autorizaciones sensibles');

state.resetInvoices();
state.setUser({ id: 88, role: 'cajero' });
state.currentInv().itype = 'cotizacion';
state.currentInv().cliId = 7;
state.currentInv().cliName = 'José Peña';
state.currentInv().cart.push({ product_id: 9, name: 'Equipo reservado', price: 25000, qty: 1 });
const savedDraft = state.saveDraft(state.currentInv());
assert(savedDraft?.id, 'guardar borrador debe generar un identificador local');
assert.strictEqual(state.listDrafts().length, 1);
assert.strictEqual(state.listDrafts()[0].invoice.itype, 'cotizacion');
assert.strictEqual(state.listDrafts()[0].invoice.cliName, 'José Peña');
assert.strictEqual(state.currentInv().draftId, savedDraft.id,
  'el ticket abierto debe quedar vinculado a su borrador');
state.currentInv().cart[0].qty = 2;
state.saveDraft(state.currentInv());
assert.strictEqual(state.listDrafts().length, 1,
  'guardar de nuevo debe actualizar y no duplicar el borrador');
assert.strictEqual(state.listDrafts()[0].invoice.cart[0].qty, 2);
assert.strictEqual(state.deleteDraft(savedDraft.id), true);
assert.strictEqual(state.listDrafts().length, 0);
console.log('  ✓ guarda, actualiza y elimina borradores separados de los documentos confirmados');

['pos-subtotal-value','pos-itbis-value','pos-discount-row','pos-discount-value',
 'pos-total-value','pos-charge-btn','pos-gross-row','pos-gross-value'].forEach(element);
state.resetInvoices();
state.setUser({ id: 1, role: 'admin' });
state.setTax(18);
state.setSettings({ pos_discount_auth_limit_pct: '100' });
state.currentInv().cart.push({ name: 'Artículo', price: 105, qty: 1, taxable: 1, tax_pct: 18 });

const posSource = require('./helpers/pos-sources').readPosSource();
assert.match(posSource,
  /<input type="text" data-uppercase="off" data-money="off" pattern="\[0-9\.,\]\*"/,
  'el descuento admite punto o coma sin que el formato monetario interrumpa la edición');
assert.match(posSource, /\? 'onchange="posDiscConPin\(this, this\.value\)"'/,
  'el descuento fijo se confirma al terminar de escribir, antes de pedir autorización');
vm.runInContext(`${posSource}\nlet __renderCartCalls=0;
this.__renderTaxCart=renderCart;
renderCart=()=>{__renderCartCalls++};
this.__posDiscount={
  posToggleInvoiceTax,posDiscConPin,calcTotals,posSetQty,posCommitQty,posSaveCharge,
  posCommitPriceOnChange,posCommitPriceOnEnter,
  isManualNumericEntry:_posIsManualNumericEntry,
  barcodeKeydown:_posBarcodeKeydown,
  entryNumber:_posEntryNumber,cbrCalcInitial,cbrToggleBillingType,cbrConvertCoveredCreditToCash,
  resetRenderCalls:()=>{__renderCartCalls=0},
  renderCalls:()=>__renderCartCalls
};
this.__posCustomers={pvCustomerMatches,pvCustomerOptions,pvFilterCustomers,pvSelectCustomer,posSelectCustomer,_setPosPmode,cbrCaptureCustomerDraft,cbrOpenTradeIn,posTicketTitle,posConduceCanAccess};
this.__posTransfer={posLoadResaleCart,posSetType,posLimpiar,posCreateConduceFromCart,posQuoteActionLabel};`,
context, { filename: 'pos.js' });
vm.runInContext('this.__posNcf={populate:cbrPopulateNcfTypes,changed:cbrNcfTypeChanged,available:posNcfSequenceAvailable}', context);
const discount = context.__posDiscount;
// Mezcla de gravados y exentos: el interruptor conserva los importes originales.
state.resetInvoices();
state.setInvoiceTaxConfig(true);
const taxInvoice = state.currentInv();
taxInvoice.cart.push({ name:'Gravado', price:1180, qty:1, taxable:1, tax_pct:18 });
taxInvoice.cart.push({ name:'Exento', price:200, qty:1, taxable:0, tax_pct:0 });
taxInvoice.charges.push({ description:'Instalación', amount:118 });
taxInvoice.disc = 10;
const normalTaxTotals = discount.calcTotals(taxInvoice);
assert.strictEqual(normalTaxTotals.itbis, 180);
discount.posToggleInvoiceTax();
assert.strictEqual(discount.calcTotals(taxInvoice).itbis, 0);
assert.strictEqual(discount.calcTotals(taxInvoice).subtotal, normalTaxTotals.total);
assert.strictEqual(discount.calcTotals(taxInvoice).total, normalTaxTotals.total);
assert.strictEqual(taxInvoice.cart[0].taxable, 1, 'el artículo conserva su tratamiento original');
assert.strictEqual(taxInvoice.cart[0].price, 1180);
state.addInvoice();
assert.strictEqual(state.currentInv().taxDisabled, false, 'una nueva factura empieza normal');
state.setActive(0);
assert.strictEqual(state.currentInv().taxDisabled, true, 'el ajuste es independiente por pestaña');
assert.strictEqual(state.persistWorkspace(), true);
state.resetInvoices();
state.resetRecoveryAttempt();
assert.strictEqual(state.restoreWorkspace(), 1);
assert.strictEqual(state.currentInv().taxDisabled, true, 'recuperar conserva la elección por factura');
discount.posToggleInvoiceTax();
assert.strictEqual(discount.calcTotals(state.currentInv()).itbis, normalTaxTotals.itbis,
  'encender restaura el impuesto original sin gravar el exento');
state.setInvoiceTaxConfig(false);
discount.posToggleInvoiceTax();
assert.strictEqual(state.currentInv().taxDisabled, false, 'sin la casilla no se puede apagar');
state.setInvoiceTaxConfig(true);
discount.posToggleInvoiceTax();
state.currentInv().saleSubmitting = true;
discount.posToggleInvoiceTax();
assert.strictEqual(state.currentInv().taxDisabled, true, 'no cambia mientras se confirma el cobro');
state.currentInv().saleSubmitting = false;
context.__posTransfer.posSetType('cotizacion');
assert.strictEqual(state.currentInv().taxDisabled, false, 'cambiar de documento limpia la excepción');
state.setInvoiceTaxConfig(false);
state.resetInvoices();
discount.resetRenderCalls();
console.log('  ✓ ITBIS por factura conserva precios, exentos, cargos, recuperación y pestañas independientes');
const customers = context.__posCustomers;
const transfer = context.__posTransfer;
context.toast = () => {};

state.resetInvoices();
state.setSettings({ default_ncf_type: 'B02' });
const ncfSelect = element('cbr-ncf-type');
const availableNcf = vm.runInContext("new Set(['B01','B02'])", context);
context.__posNcf.populate(availableNcf);
assert.strictEqual(ncfSelect.value, 'B02', 'una venta nueva debe iniciar con el comprobante configurado');
ncfSelect.value = '';
context.__posNcf.changed('');
context.__posNcf.populate(availableNcf);
assert.strictEqual(ncfSelect.value, '', 'elegir Sin comprobante debe prevalecer sobre el predeterminado');
ncfSelect.value = 'B01';
context.__posNcf.changed('B01');
context.__posNcf.populate(availableNcf);
assert.strictEqual(ncfSelect.value, 'B01', 'el cajero debe poder cambiar a otro tipo disponible');
context.__posNcf.populate(vm.runInContext("new Set(['B02'])", context));
assert.strictEqual(ncfSelect.dataset.invalidSelection, 'B01',
  'si se agota el tipo elegido manualmente, el cobro debe exigir una nueva elección');
context.__posNcf.changed('');
assert.strictEqual(ncfSelect.dataset.invalidSelection, undefined,
  'elegir explícitamente Sin comprobante resuelve la selección vencida');
state.resetInvoices();
ncfSelect.dataset = {};
context.__posNcf.populate(vm.runInContext("new Set(['B01'])", context));
assert.strictEqual(ncfSelect.value, '', 'si el predeterminado se agotó, no debe sustituirse por otro NCF');
assert.strictEqual(context.__posNcf.available({ active: 1, remaining: 1, expiry_date: '2020-01-01' }), false,
  'una secuencia vencida no puede ofrecerse como predeterminada');
elements.delete('cbr-ncf-type');
console.log('  ✓ comprobante predeterminado, cambio manual y secuencia no disponible');

assert.strictEqual(discount.isManualNumericEntry({ id: 'pos-discount-input', dataset: {} }), true,
  'el lector no debe bloquear los dígitos escritos en el descuento RD$ o %');
assert.strictEqual(discount.isManualNumericEntry({ id: 'pos-qty-input', dataset: {} }), false,
  'la protección del lector debe seguir activa en la cantidad del carrito');
assert.strictEqual(discount.isManualNumericEntry({ dataset: { posPrice: 'on' } }), true,
  'la edición manual del precio debe seguir protegida');
element('pos-search');
const typeRapidDigits = (field, digits) => {
  const scan = { buf: '', lastTs: 0 };
  context.document.activeElement = field;
  field.value = '';
  for (const key of digits) {
    let prevented = false;
    discount.barcodeKeydown({ key, preventDefault() { prevented = true; } }, scan,
      { abort() { throw new Error('el POS debe seguir montado'); } });
    if (!prevented) field.value += key;
  }
  return field.value;
};
assert.strictEqual(typeRapidDigits({ id: 'pos-discount-input', tagName: 'INPUT', dataset: {} }, '125'), '125',
  'teclear RD$125 rápidamente debe conservar los tres dígitos');
assert.notStrictEqual(typeRapidDigits({ id: 'pos-qty-input', tagName: 'INPUT', dataset: {} }, '125'), '125',
  'el lector debe seguir evitando que una ráfaga numérica se convierta en cantidad');
context.document.activeElement = null;
console.log('  ✓ el lector deja pasar teclas numéricas en descuento y precio');

assert.strictEqual(discount.entryNumber('10,000.00'), 10000,
  'los importes agrupados deben convertirse completos, no en 10');
element('cbr-initial-payment').value = '1,000.00';
element('cbr-credit-balance');
state.currentInv().cart = [{ name: 'Factura crédito', price: 5050, qty: 1, taxable: 0 }];
discount.cbrCalcInitial(5050);
assert.strictEqual(state.currentInv().initialPaymentAmount, 1000,
  'el pago inicial RD$1,000 debe guardarse como 1000');
assert(elements.get('cbr-credit-balance').innerHTML.includes('RD$4,050.00'),
  'RD$5,050 menos RD$1,000 debe dejar RD$4,050 a crédito');
console.log('  ✓ importes con separador de miles conservan su valor y saldo exacto');
state.currentInv().cart = [{ name: 'Artículo', price: 105, qty: 1, taxable: 1, tax_pct: 18 }];

[
  'cbr-pmeth','cbr-billing-type','cbr-payment-method-wrap','cbr-efec','cbr-mixto','cbr-cred',
  'cbr-acct-wrap','cbr-card-wrap','cbr-transfer-ref-wrap','cbr-received','cbr-initial-payment',
  'cbr-initial-method','cbr-initial-noncash-method','cbr-initial-account-wrap',
  'cbr-initial-bank-detail','cbr-initial-account','cbr-initial-exchange-wrap',
  'cbr-initial-mixed-wrap','cbr-initial-mix-cash','cbr-initial-mix-noncash',
  'cbr-mix-efec','cbr-mix-card','cbr-account','cbr-transfer-ref',
  'cbr-initial-reference','cbr-exchange-rate','cbr-initial-exchange-rate','cbr-cambio',
  'cbr-card-ref',
].forEach(element);
elements.get('cbr-pmeth').value = 'efectivo';
elements.get('cbr-initial-method').value = 'efectivo';
elements.get('cbr-initial-noncash-method').value = 'transferencia';
discount.cbrToggleBillingType('credito');
assert.strictEqual(elements.get('cbr-pmeth').value, 'credito');
assert.strictEqual(elements.get('cbr-payment-method-wrap').style.display, 'none',
  'crédito debe ocultar el método de cobro total y mostrar sus opciones propias');
discount.cbrToggleBillingType('contado');
assert.strictEqual(elements.get('cbr-pmeth').value, 'efectivo');
assert.strictEqual(elements.get('cbr-payment-method-wrap').style.display, 'block',
  'volver a contado debe recuperar el último método utilizado');
console.log('  ✓ separa tipo de facturación contado/crédito sin perder el método de pago');

elements.get('cbr-pmeth').value = 'credito';
elements.get('cbr-billing-type').value = 'credito';
elements.get('cbr-initial-method').value = 'efectivo';
elements.get('cbr-initial-payment').value = '3000';
let coveredPayment = discount.cbrConvertCoveredCreditToCash(6800);
assert.strictEqual(coveredPayment.converted, false);
assert.strictEqual(elements.get('cbr-pmeth').value, 'credito',
  'un pago menor debe conservar la venta a crédito');

elements.get('cbr-initial-payment').value = '6800';
coveredPayment = discount.cbrConvertCoveredCreditToCash(6800);
assert.strictEqual(coveredPayment.method, 'efectivo');
assert.strictEqual(elements.get('cbr-billing-type').value, 'contado');
assert.strictEqual(elements.get('cbr-received').value, '6800.00',
  'un pago igual al total debe convertirse en venta al contado');

elements.get('cbr-pmeth').value = 'credito';
elements.get('cbr-billing-type').value = 'credito';
elements.get('cbr-initial-payment').value = '7000';
coveredPayment = discount.cbrConvertCoveredCreditToCash(6800);
assert.strictEqual(coveredPayment.change, 200);
assert.strictEqual(elements.get('cbr-received').value, '7000.00');
assert(elements.get('cbr-cambio').textContent.includes('RD$200.00'),
  'un pago mayor debe convertirse a contado y mostrar el cambio');
console.log('  ✓ pago inicial menor conserva crédito; igual o mayor pasa a contado y calcula cambio');

const pctInput = { value: '4' };
discount.posDiscConPin(pctInput, '4');
pctInput.value = '40';
discount.posDiscConPin(pctInput, '40');
assert.strictEqual(state.currentInv().disc, 40);
assert.strictEqual(discount.renderCalls(), 0, 'escribir descuento no debe reemplazar el carrito');
assert.strictEqual(elements.get('pos-total-value').textContent, 'RD$63.00');
console.log('  ✓ permite escribir 40% seguido sin perder el foco');

context.openModal = html => { context.__lastModal = html; };
context.closeModal = () => {};
element('pos-charge-description').value = 'Envío a domicilio';
element('pos-charge-amount').value = '250';
state.currentInv().itype = 'factura';
state.currentInv().disc = 0;
state.currentInv().cart = [{ name: 'Artículo', price: 1000, qty: 1, taxable: 0 }];
discount.posSaveCharge();
assert.strictEqual(state.currentInv().cart.length, 1,
  'el cargo no debe agregarse como artículo al carrito');
assert.strictEqual(state.currentInv().charges.length, 1);
assert.strictEqual(state.currentInv().charges[0].description, 'Envío a domicilio');
assert.strictEqual(state.currentInv().charges[0].amount, 250);
assert.strictEqual(discount.calcTotals(state.currentInv()).total, 1250,
  'el cargo independiente debe sumarse al total de la factura');
state.currentInv().itype = 'cotizacion';
element('pos-charge-description').value = 'Instalación';
element('pos-charge-amount').value = '300';
discount.posSaveCharge();
assert.strictEqual(state.currentInv().cart.length, 1,
  'los cargos de cotización tampoco deben aparecer como artículos');
assert.strictEqual(discount.calcTotals(state.currentInv()).total, 1550,
  'el cargo independiente también debe sumarse a la cotización');
state.currentInv().itype = 'conduce';
element('pos-charge-description').value = 'Obra del conduce';
element('pos-charge-amount').value = '400';
discount.posSaveCharge();
assert.strictEqual(state.currentInv().charges.at(-1).description, 'Obra del conduce',
  'el conduce debe admitir el mismo cargo separado de los artículos');
assert.strictEqual(discount.calcTotals(state.currentInv()).chargesTotal, 950,
  'los cargos del conduce deben conservar su total de referencia');
console.log('  ✓ envío u otro cargo queda separado del carrito y funciona en factura, cotización y conduce');

state.currentInv().itype = 'factura';
state.currentInv().charges = [];
state.currentInv().cart = [
  { name: 'Aletas cono grande', price: 470, qty: 1, taxable: 1, tax_pct: 18 },
  { name: 'Ajustador eje', price: 105, qty: 1, taxable: 1, tax_pct: 18 },
  { name: 'Acoplamiento de bomba', price: 1050, qty: 1, taxable: 1, tax_pct: 18 },
];
state.currentInv().discMode = 'amt';
discount.posDiscConPin({ value: '100.00' }, '100.00');
const amountDiscountTotals = discount.calcTotals(state.currentInv());
assert.strictEqual(amountDiscountTotals.discAmt, 100,
  'RD$100 de descuento sobre RD$1,625 deben descontar exactamente RD$100.00, no RD$99.94');
assert.strictEqual(amountDiscountTotals.total, 1525, 'el total debe quedar en RD$1,525.00');
assert.strictEqual(Math.round((amountDiscountTotals.subtotal + amountDiscountTotals.itbis) * 100) / 100, 1525,
  'subtotal sin ITBIS + ITBIS debe cuadrar con el total');
state.currentInv().discMode = 'pct';
state.currentInv().disc = 0;
assert.strictEqual(elements.get('pos-gross-value').textContent, 'RD$1,625.00',
  'el resumen muestra primero el subtotal con ITBIS antes del descuento');
assert.strictEqual(elements.get('pos-discount-value').textContent, '−RD$100.00');
assert.strictEqual(elements.get('pos-gross-row').style.display, '', 'la línea de subtotal aparece al haber descuento');
assert.strictEqual(elements.get('pos-total-value').textContent, 'RD$1,525.00');
console.log('  ✓ un descuento en RD$ se descuenta completo y el ITBIS se recalcula sobre lo cobrado');

state.currentInv().cart = [{ name: 'Artículo', price: 105, qty: 1, taxable: 1, tax_pct: 18 }];
state.setSettings({ pos_discount_auth_limit_pct: '15' });
state.currentInv().disc = 0;
const protectedDiscountInput = { value: '16' };
discount.posDiscConPin(protectedDiscountInput, '16');
assert.strictEqual(state.currentInv().disc, 16,
  'un administrador no debe quedar restringido por el límite del cajero');
state.setUser({ id: 2, role: 'cajero' });
state.currentInv().disc = 0;
discount.posDiscConPin(protectedDiscountInput, '16');
assert.strictEqual(state.currentInv().disc, 0,
  'el cajero debe requerir autorización al superar el límite');
assert(String(context.__lastModal || '').includes('mayores al 15%'),
  'al superar 15% el cajero debe recibir la solicitud de contraseña');
console.log('  ✓ el límite configurable restringe solo al cajero');

state.currentInv().discMode = 'amt';
state.currentInv().disc = 0;
state.currentInv().discAmtInput = 0;
state.setSettings({ pos_discount_auth_limit_pct: '100' });
const amountRenderBaseline = discount.renderCalls();
const amountInput = { value: '4' };
discount.posDiscConPin(amountInput, '4');
amountInput.value = '40';
discount.posDiscConPin(amountInput, '40');
assert.strictEqual(state.currentInv().discAmtInput, 40);
assert.strictEqual(discount.renderCalls(), amountRenderBaseline, 'escribir RD$ no debe reemplazar el carrito');
assert.strictEqual(elements.get('pos-total-value').textContent, 'RD$65.00');
console.log('  ✓ permite escribir RD$40 seguido sin perder el foco');

state.currentInv().cart = [{ name: 'Artículo regional', price: 2000, qty: 1, taxable: 0 }];
state.currentInv().discMode = 'amt';
const regionalAmountInput = { value: '1.350,50' };
discount.posDiscConPin(regionalAmountInput, regionalAmountInput.value);
assert.strictEqual(state.currentInv().discAmtInput, 1350.5,
  'RD$1.350,50 debe interpretarse como mil trescientos cincuenta con 50');
assert.strictEqual(state.currentInv().disc, 67.525);
state.currentInv().discMode = 'pct';
const regionalPercentInput = { value: '10,5' };
discount.posDiscConPin(regionalPercentInput, regionalPercentInput.value);
assert.strictEqual(state.currentInv().disc, 10.5,
  '10,5 debe funcionar como 10.5% en teclados con coma decimal');
console.log('  ✓ descuento RD$ y porcentaje aceptan punto, coma y separadores regionales');

state.setProducts([{ id: 100, price: 10, wholesale: 9, stock: 100, active: 1 }]);
state.currentInv().discMode = 'pct';
state.currentInv().disc = 0;
state.currentInv().cart = [{ pid:100, product_id:100, name:'Cantidad', price:10, qty:1, taxable:0 }];
const qtyRenderBaseline = discount.renderCalls();
const qtyInput = { value:'4' };
discount.posSetQty(0, qtyInput);
qtyInput.value = '40';
discount.posSetQty(0, qtyInput);
assert.strictEqual(state.currentInv().cart[0].qty, 40);
assert.strictEqual(discount.renderCalls(), qtyRenderBaseline, 'escribir cantidad no debe reemplazar el campo activo');
qtyInput.value = '';
discount.posSetQty(0, qtyInput);
assert.strictEqual(state.currentInv().cart[0].qty, 40, 'vaciar temporalmente no debe forzar cantidad 1');
discount.posCommitQty(0, qtyInput);
assert.strictEqual(qtyInput.value, 40, 'al salir de un campo vacío restaura la última cantidad válida');
console.log('  ✓ permite escribir cantidades de varios dígitos sin perder el foco');

let committedPrice = null;
vm.runInContext('posSetPrice=(idx,val)=>{this.__priceCommitCount=(this.__priceCommitCount||0)+1;this.__committedPrice={idx,val}}', context);
const priceEvent = {
  key: 'Enter', prevented: false, stopped: false,
  preventDefault() { this.prevented = true; },
  stopPropagation() { this.stopped = true; },
};
const priceInput = {
  value: '2000.00', defaultValue: '105.00', blurred: false,
  blur() {
    this.blurred = true;
    discount.posCommitPriceOnChange(0, this);
  },
};
discount.posCommitPriceOnEnter(priceEvent, 0, priceInput);
committedPrice = context.__committedPrice;
assert.deepStrictEqual({ idx: committedPrice.idx, val: committedPrice.val }, { idx: 0, val: '2000.00' });
assert.strictEqual(priceInput.blurred, true, 'Enter debe cerrar la edición del precio');
assert.strictEqual(priceEvent.prevented, true, 'Enter no debe ejecutar otra acción del formulario');
assert.strictEqual(priceEvent.stopped, true, 'Enter no debe propagarse como lectura de código');
assert.strictEqual(context.__priceCommitCount, 1, 'Enter debe confirmar el precio una sola vez');
assert.strictEqual(priceInput._posPriceCommittedWithEnter, false,
  'el cambio provocado por Enter no debe confirmar el precio una segunda vez');
const unchangedPriceInput = {
  value: '105.00', defaultValue: '105.00',
  blur() { discount.posCommitPriceOnChange(0, this); },
};
discount.posCommitPriceOnEnter(priceEvent, 0, unchangedPriceInput);
assert.strictEqual(context.__priceCommitCount, 1,
  'Enter no debe marcar como manual un precio que no cambió');
assert(posSource.includes('data-pos-price="on"'),
  'el editor de precio debe quedar fuera de la captura del lector de barras');
console.log('  ✓ Enter confirma el nuevo precio una sola vez sin confundirse con el lector');

state.setCustomers([
  { id: 1, name: 'Consumidor Final', active: 1 },
  { id: 7, name: 'José Peña', rnc: '1-31-45678-9', phone: '809-555-0182', email: 'ventas@pena.do', active: 1 },
  { id: 9, name: 'Motores del Caribe, SRL', trade_name: 'MotoCaribe', customer_type: 'company',
    rnc: '130123456', preferred_price_mode: 'wholesale', active: 1,
    contacts:[{ id:91, name:'Ana Pérez', role:'Compras', phone:'809-555-2000', document:'00100000001', active:1 }] },
  { id: 8, name: 'Cliente inactivo', rnc: '101010101', phone: '8090000000', active: 0 },
]);
state.setUser({ id: 1, role: 'admin' });
state.setConduceConfig('1', 'admin');
context.window.api.conduce = { create() {} };
context.window._vertical = { id:'auto_parts' };
assert.strictEqual(customers.posConduceCanAccess(), true,
  'VELO POS debe conservar Conduce cuando el módulo está activo y autorizado');
context.window._vertical = { id:'tech' };
assert.strictEqual(customers.posConduceCanAccess(), false,
  'VELO TECH POS nunca debe ofrecer Conduce aunque una configuración antigua lo active');
delete context.window._vertical;
console.log('  ✓ Conduce permanece exclusivo de VELO POS');
state.resetInvoices();
state.currentInv().cliId = 7;
state.currentInv().cliName = 'José Peña';
state.currentInv().itype = 'factura';
assert.strictEqual(customers.posTicketTitle(state.currentInv()), 'Factura · José Peña');
assert.strictEqual(customers.posTicketTitle(state.currentInv(), { tab:true }), 'José Peña');
state.currentInv().itype = 'cotizacion';
assert.strictEqual(customers.posTicketTitle(state.currentInv()), 'Cotización · José Peña');
state.currentInv().itype = 'conduce';
assert.strictEqual(customers.posTicketTitle(state.currentInv()), 'Conduce · José Peña');
state.currentInv().cliId = 1;
state.currentInv().cliName = 'Consumidor Final';
assert.strictEqual(customers.posTicketTitle(state.currentInv()), 'Conduce #1');
console.log('  ✓ el ticket muestra el cliente registrado en factura, cotización y conduce');
assert(customers.pvCustomerMatches({ id: 7, name: 'José Peña', active: 1 }, 'jose pena'),
  'la búsqueda debe ignorar tildes');
assert(customers.pvCustomerMatches({ id: 7, name: 'José Peña', rnc: '1-31-45678-9', active: 1 }, '131456789'),
  'la búsqueda debe ignorar guiones del RNC');
assert(customers.pvCustomerMatches({ id: 7, name: 'José Peña', phone: '809-555-0182', active: 1 }, '5550182'),
  'la búsqueda debe aceptar fragmentos del teléfono');
const representativeResult = customers.pvCustomerOptions('ana perez')[0];
assert.strictEqual(representativeResult.customer.id, 9,
  'buscar un representante debe resolver la empresa vinculada');
assert.strictEqual(representativeResult.contact.id, 91,
  'la opción debe conservar el representante seleccionado');

['pv-customer-search', 'pv-customer-rnc', 'pv-customer-dd', 'pv-customer-selected'].forEach(element);
state.currentInv().cliId = 1;
customers.pvSelectCustomer(7);
assert.strictEqual(state.currentInv().cliId, 7, 'debe vincular el ID del cliente registrado');
assert.strictEqual(elements.get('pv-customer-search').value, 'José Peña');
assert.strictEqual(elements.get('pv-customer-rnc').value, '1-31-45678-9');
customers.pvFilterCustomers('María nueva');
assert.strictEqual(state.currentInv().cliId, 1,
  'editar el nombre debe descartar el ID del cliente seleccionado anteriormente');
assert.strictEqual(elements.get('pv-customer-rnc').value, '',
  'editar el nombre debe limpiar el documento del cliente anterior');
customers.pvSelectCustomer(1);
assert.strictEqual(elements.get('pv-customer-search').value, 'Consumidor Final');
customers.pvSelectCustomer(9, 91);
assert.strictEqual(state.currentInv().cliId, 9, 'el POS vincula la cuenta empresarial');
assert.strictEqual(state.currentInv().cliContactId, 91, 'el POS vincula el representante');
assert.strictEqual(state.currentInv().pmode, 'wholesale', 'aplica el precio preferido de la empresa');
console.log('  ✓ busca clientes por nombre, RNC o teléfono y vincula el registro correcto');
console.log('  ✓ busca representantes y usa la cuenta, contacto y precio de su empresa');
console.log('  ✓ evita mezclar el ID de un cliente con el nombre o RNC de otro');

['cbr-name', 'cbr-cedula', 'cbr-phone', 'cbr-phone-type'].forEach(element);
elements.get('cbr-name').value = 'Pedro Ramírez';
elements.get('cbr-cedula').value = '001-0000000-1';
elements.get('cbr-phone').value = '809-555-0101';
elements.get('cbr-phone-type').value = 'celular';
state.currentInv().cliId = 1;
customers.cbrOpenTradeIn();
assert.strictEqual(state.currentInv().cliName, 'Pedro Ramírez',
  'debe reutilizar el nombre que ya fue escrito en el cobro');
assert.strictEqual(state.currentInv().cliCedula, '001-0000000-1');
assert.strictEqual(state.currentInv().cliPhone, '809-555-0101');
assert(String(context.__lastModal || '').includes('Identificar a quien entrega el usado'),
  'si no hay cliente registrado debe solicitar solo la identidad de procedencia');
assert(String(context.__lastModal || '').includes('Usar solo en esta operación'),
  'debe permitir recibir el usado sin convertir a la persona en cliente habitual');
assert(String(context.__lastModal || '').includes('Registrar como cliente'),
  'el alta como cliente debe permanecer como una opción explícita');
console.log('  ✓ separa la identidad ocasional del alta voluntaria como cliente');

['pos-customer-search', 'pos-customer-dd', 'pos-customer-state'].forEach(element);
state.setProducts([{ id:100, price:118, wholesale:100, active:1 }]);
state.currentInv().cart = [{ pid:100, product_id:100, price:118, unit_price:118, qty:1, manual_price:false }];
customers.posSelectCustomer(9, 91);
assert.strictEqual(state.currentInv().cart[0].price, 100,
  'elegir una empresa mayorista debe recalcular los artículos no modificados');
customers.posSelectCustomer(7);
assert.strictEqual(state.currentInv().pmode, 'retail',
  'elegir un cliente de detalle debe salir del modo mayorista');
assert.strictEqual(state.currentInv().cart[0].price, 118,
  'volver a precio detalle debe recalcular el carrito');
state.currentInv().cart[0].manual_price = true;
state.currentInv().cart[0].price = 111;
customers.posSelectCustomer(9, 91);
assert.strictEqual(state.currentInv().cart[0].price, 111,
  'el precio elegido manualmente no debe ser sobrescrito por el cliente');
console.log('  ✓ el selector principal aplica detalle/mayorista y respeta precios manuales');

element('cart-wrap');
state.resetInvoices();
state.setProducts([{
  id: 100, code: 'P-100', name: 'Producto cotizado', price: 118,
  wholesale: 100, cost: 50, stock: 12, active: 1, taxable: 1, tax_pct: 18,
}]);
const quoteLoaded = transfer.posLoadResaleCart({
  sourceQuoteId: 44,
  sourceQuoteNumber: 'COT-000044',
  priceMode: 'wholesale',
  discountPct: 5,
  paymentMethod: 'transferencia',
  ncfType: 'B01',
  notes: 'Conservar estas observaciones',
  salespersonId: 7,
  charges: [{ description: 'Envío cotizado', amount: 250 }],
  customer: {
    id: 9, name: 'Motores del Caribe, SRL', rnc: '130123456',
    contactId: 91, contactName: 'Ana Pérez', branchId: 3, branchName: 'Sucursal Norte',
  },
  items: [{ product_id: 100, product_code: 'P-100', product_name: 'Producto cotizado',
    unit_price: 105, taxable: 1, tax_pct: 18, qty: 3, source_item_id: 501 }],
});
assert.strictEqual(quoteLoaded, true, 'debe cargar la cotización en el POS');
assert.strictEqual(state.currentInv().itype, 'factura', 'la conversión debe abrirse como factura');
assert.strictEqual(state.currentInv().sourceQuoteId, 44, 'debe conservar la cotización de origen');
assert.strictEqual(state.currentInv().cart[0].price, 105, 'debe conservar el precio cotizado');
assert.strictEqual(state.currentInv().cart[0].qty, 3, 'debe conservar la cantidad cotizada');
assert.strictEqual(state.currentInv().cliContactId, 91, 'debe conservar el representante del cliente');
assert.strictEqual(state.currentInv().cliBranchId, 3, 'debe conservar la sucursal de entrega');
assert.strictEqual(state.currentInv().disc, 5, 'debe conservar el descuento de la cotización');
assert.strictEqual(state.currentInv().charges[0].description, 'Envío cotizado',
  'debe conservar el concepto del cargo cotizado');
assert.strictEqual(state.currentInv().charges[0].amount, 250,
  'debe conservar el monto del cargo cotizado');
assert.strictEqual(discount.calcTotals(state.currentInv()).total, 549.25,
  'debe sumar el cargo al convertir la cotización en factura');
assert.strictEqual(state.currentInv().notes, 'Conservar estas observaciones',
  'debe conservar las observaciones para el cobro');
console.log('  ✓ Confirmar venta envía la cotización completa al Punto de Venta');

const conduceLoaded = transfer.posLoadResaleCart({
  sourceConduceId: 72,
  sourceConduceNumber: 'CON-000072',
  priceMode: 'retail',
  charges: [{ description: 'Envío del conduce', amount: 250 }],
  customer: { id: 9, name: 'Motores del Caribe, SRL', rnc: '130123456' },
  items: [{
    product_id: 100, product_code: 'P-100', product_name: 'Producto entregado',
    unit_price: 118, taxable: 1, tax_pct: 18, qty: 2,
    max_qty: 2, source_conduce_item_id: 702,
  }],
});
assert.strictEqual(conduceLoaded, true, 'debe cargar el conduce en el POS');
assert.strictEqual(state.currentInv().itype, 'factura', 'el conduce debe abrirse como factura');
assert.strictEqual(state.currentInv().sourceConduceId, 72, 'debe conservar el conduce de origen');
assert.strictEqual(state.currentInv().cart[0].conduce_source.itemId, 702,
  'cada artículo debe conservar la línea exacta del conduce');
assert.strictEqual(state.currentInv().charges[0].amount, 250,
  'debe cargar el cargo pendiente del conduce');
assert.strictEqual(discount.calcTotals(state.currentInv()).total, 486,
  'el POS debe sumar productos y cargo al convertir el conduce');
console.log('  ✓ el conduce carga artículos, cliente y cargos en Punto de Venta');

state.resetInvoices();
const quoteEditLoaded = transfer.posLoadResaleCart({
  editQuoteId: 45,
  editQuoteNumber: 'COT-000045',
  discountPct: 0,
  charges: [{ description: 'Instalación', amount: 500 }],
  customer: { id: 9, name: 'Motores del Caribe, SRL', rnc: '130123456' },
  items: [{ product_id: 100, product_code: 'P-100', product_name: 'Producto cotizado',
    unit_price: 118, taxable: 1, tax_pct: 18, qty: 20 }],
});
assert.strictEqual(quoteEditLoaded, true, 'debe abrir la cotización para modificarla');
assert.strictEqual(state.currentInv().itype, 'cotizacion', 'se modifica como cotización, no como factura');
assert.strictEqual(state.currentInv().editQuoteId, 45);
assert.strictEqual(state.currentInv().sourceQuoteId, null, 'modificar no es convertir en venta');
assert.strictEqual(state.currentInv().cart[0].qty, 20,
  'modificar no recorta la cantidad cotizada por las existencias');
assert.strictEqual(transfer.posQuoteActionLabel(state.currentInv()), 'Guardar cambios');
transfer.posSetType('factura');
assert.strictEqual(state.currentInv().itype, 'cotizacion',
  'mientras se modifica no se puede cambiar a otro tipo de documento');
transfer.posLimpiar();
assert.strictEqual(state.currentInv().editQuoteId, null, 'Limpiar cancela la modificación');
assert.strictEqual(transfer.posQuoteActionLabel(state.currentInv()), 'Crear cotización');
console.log('  ✓ la cotización se abre en el POS para modificarla y guardarla con su mismo número');

state.resetInvoices();
const substitutionLoaded = transfer.posLoadResaleCart({
  substitutesSaleId: 88,
  substitutesNumber: 'FAC-000088',
  substitutionReason: 'Factura a nombre de la empresa',
  paymentMethod: 'transferencia',
  financialAccountId: 4,
  customer: { id: 9, name: 'Motores del Caribe, SRL', rnc: '130123456' },
  items: [
    { product_id: 100, product_code: 'P-100', product_name: 'Producto cotizado', unit_price: 118, qty: 15 },
    { product_id: 100, product_code: 'P-100', product_name: 'Producto cotizado', unit_price: 118, qty: 1, offer_is_gift: 1 },
  ],
});
assert.strictEqual(substitutionLoaded, true, 'debe abrir la factura para sustituirla');
assert.strictEqual(state.currentInv().itype, 'factura');
assert.strictEqual(state.currentInv().substitutesSaleId, 88);
assert.strictEqual(state.currentInv().substitutesMethod, 'transferencia');
assert.strictEqual(state.currentInv().substitutesAccountId, 4);
assert.strictEqual(state.currentInv().cart[0].qty, 15,
  'las unidades de la original vuelven al inventario: la cantidad no se recorta');
assert.strictEqual(state.currentInv().cart[1].offer_is_gift, 1, 'el regalo de la oferta se conserva');
assert.strictEqual(state.currentInv().substitutesStockCredit[100], 16);
transfer.posSetType('cotizacion');
assert.strictEqual(state.currentInv().itype, 'factura', 'la sustitución solo se emite como factura');
transfer.posLimpiar();
assert.strictEqual(state.currentInv().substitutesSaleId, null, 'Limpiar cancela la sustitución');
assert.strictEqual(state.currentInv().substitutesStockCredit, null);
console.log('  ✓ la sustitución abre la factura en el POS con su método, sus existencias y su oferta');

state.resetInvoices();
const reuseLoaded = transfer.posLoadResaleCart({
  reuseNcfOfSaleId: 2132,
  reuseNcf: 'B0200000041',
  reuseNcfType: 'B02',
  reuseNcfReason: 'Error de tasa',
  reuseNcfNumber: '00000041',
  reuseNcfFavor: 200000,
  ncfType: 'B02',
  saleDate: '2025-07-21',
  paymentMethod: 'credito',
  customer: { id: 9, name: 'Motores del Caribe, SRL', rnc: '130123456' },
  items: [{ product_id: 100, product_code: 'P-100', product_name: 'Producto cotizado', unit_price: 118, qty: 2 }],
});
assert.strictEqual(reuseLoaded, true, 'debe abrir la factura anulada para registrarla con su NCF');
assert.strictEqual(state.currentInv().itype, 'factura');
assert.strictEqual(state.currentInv().reuseNcfOfSaleId, 2132);
assert.strictEqual(state.currentInv().reuseNcf, 'B0200000041');
assert.strictEqual(state.currentInv().ncfType, 'B02');
assert.strictEqual(state.currentInv().saleDate, '2025-07-21', 'conserva la fecha de la factura');
transfer.posSetType('cotizacion');
assert.strictEqual(state.currentInv().itype, 'factura', 'solo se emite como factura');
transfer.posLimpiar();
assert.strictEqual(state.currentInv().reuseNcfOfSaleId, null, 'Limpiar cancela el registro con el mismo NCF');
assert.strictEqual(state.currentInv().reuseNcf, '');
console.log('  ✓ la factura anulada se abre en el POS para registrarla con su mismo NCF');

state.resetInvoices();
const conduceEditLoaded = transfer.posLoadResaleCart({
  editConduceId: 73,
  editConduceNumber: 'CON-000073',
  conduceHeader: { delivery_address: 'Km 9', driver_name: 'Chofer', vehicle_plate: 'A123', branch_id: null },
  charges: [{ description: 'Flete', amount: 750 }],
  notes: 'Entregar en la tarde',
  customer: { id: 9, name: 'Motores del Caribe, SRL', rnc: '130123456' },
  items: [{ product_id: 100, product_code: 'P-100', product_name: 'Producto entregado', unit_price: 118, qty: 15 }],
});
assert.strictEqual(conduceEditLoaded, true, 'debe abrir el conduce para modificarlo');
assert.strictEqual(state.currentInv().itype, 'conduce');
assert.strictEqual(state.currentInv().cart[0].qty, 15, 'el conduce no mueve inventario: no se recorta');
let conduceUpdateCall = null;
context.window.api.conduce = {
  update: async data => { conduceUpdateCall = data; return { ok: true, data: { number: 'CON-000073' } }; },
  create: async () => { throw new Error('modificar no debe crear otro conduce'); },
};
const previousModuleAccess = context.window.veloCanAccessModule;
context.window.veloCanAccessModule = () => true;
const stubbedRenders = ['renderInvTabs', 'renderPOSGrid', 'renderPOSCustomerSelection'];
const previousRenders = stubbedRenders.map(name => context[name]);
stubbedRenders.forEach(name => { context[name] = () => {}; });
state.currentInv().charges.push({ description: 'Montaje', amount: 200 });
const conduceSave = transfer.posCreateConduceFromCart();
conduceSave.catch(error => { console.error(error); process.exitCode = 1; });
assert(conduceUpdateCall, 'guardar debe actualizar el conduce existente');
assert.strictEqual(conduceUpdateCall.id, 73);
assert.strictEqual(conduceUpdateCall.items[0].qty, 15);
assert.deepStrictEqual(conduceUpdateCall.charges.map(row => row.amount), [750, 200],
  'los cargos agregados en el POS viajan con el conduce');
assert.strictEqual(conduceUpdateCall.header.driver_name, 'Chofer',
  'guardar desde el POS conserva chofer y placa del conduce');
assert.strictEqual(conduceUpdateCall.header.delivery_address, 'Km 9');
context.window.veloCanAccessModule = previousModuleAccess;
stubbedRenders.forEach((name, index) => { context[name] = previousRenders[index]; });
console.log('  ✓ el conduce se modifica en el POS, admite cargos y se guarda sobre el mismo documento');

const ventasSource = fs.readFileSync(path.join(root, 'src/js/ventas.js'), 'utf8');
const conversionStart = ventasSource.indexOf('async function confirmarConversionCotizacion()');
const conversionEnd = ventasSource.indexOf('async function openDetalleVentaModal', conversionStart);
const conversionFlow = ventasSource.slice(conversionStart, conversionEnd);
assert(conversionFlow.includes('window._pendingPOSResaleCart = payload'));
assert(conversionFlow.includes("routeTo('pos')"));
assert(!conversionFlow.includes('ventasCreateSaleWithRecovery'));
assert(!conversionFlow.includes('deleteQuote'));
console.log('  ✓ Ventas no cobra ni elimina la cotización antes de abrir el POS');

assert(posSource.includes("['factura', 'cotizacion', ...(posConduceCanAccess() ? ['conduce'] : [])]"),
  'el POS debe ofrecer Conduce como tipo documental cuando el módulo está autorizado');
assert(posSource.includes('posCreateConduceFromCart()'),
  'el POS debe exponer el botón que guarda el conduce');
assert(posSource.includes('Guardar borrador') && posSource.includes('Borradores del Punto de Venta'),
  'el carrito debe permitir guardar y recuperar borradores');
assert(posSource.includes('Guardar borrador y cerrar') && posSource.includes('Cerrar sin guardar'),
  'la X debe ofrecer guardar el ticket antes de cerrarlo');
const conduceSource = fs.readFileSync(path.join(root, 'src/js/conduce.js'), 'utf8');
const moduleAccessSource = fs.readFileSync(path.join(root, 'src/js/module-access.js'), 'utf8');
const appSource = fs.readFileSync(path.join(root, 'src/js/app.js'), 'utf8');
const superadminSource = fs.readFileSync(path.join(root, 'src/js/superadmin.js'), 'utf8');
assert(moduleAccessSource.includes("{ key:'conduce'") && moduleAccessSource.includes("route:'conduce', autoOnly:true"),
  'Conduce debe estar marcado como exclusivo de VELO POS en la política central');
assert(appSource.includes("window._vertical?.id !== 'tech' && _adminPuede('module_conduce')")
  && appSource.includes("p === 'conduce' && window._vertical?.id === 'tech'"),
  'navegación y rutas deben ocultar Conduce en TECH');
assert(superadminSource.includes("key: 'module_conduce'") && superadminSource.includes('cajeroCan: true, autoOnly:true'),
  'TECH tampoco debe mostrar el interruptor de Conduce en configuración');
assert(conduceSource.includes('data-cancel='),
  'el listado de conduces debe mostrar la anulación permitida sin ocultarla en el detalle');
assert(conduceSource.includes("routeTo('pos')") && conduceSource.includes('sourceConduceId'),
  'la conversión del conduce debe redirigir al POS conservando su referencia');
console.log('  ✓ el POS ofrece conduce, guarda el ancho del carrito y hace visible Anular');

context.__sidebarRenderCalls = 0;
context.buildSidebar = () => { context.__sidebarRenderCalls += 1; };
const preventaSource = fs.readFileSync(path.join(root, 'src/js/preventa.js'), 'utf8');
vm.runInContext(`${preventaSource}\nthis.__preventaBadge={_pvSetPendingCount,preventaCanAccess,_pvRowsForView,_pvMatchesSearch,_pvElapsed};`, context, { filename: 'preventa.js' });
context.window._preventaPendingCount = 1;
context.__preventaBadge._pvSetPendingCount(0);
assert.strictEqual(context.window._preventaPendingCount, 0,
  'cancelar la última orden debe poner el badge en cero');
assert.strictEqual(context.__sidebarRenderCalls, 1,
  'cambiar el contador debe reconstruir el menú lateral');
context.__preventaBadge._pvSetPendingCount(0);
assert.strictEqual(context.__sidebarRenderCalls, 1,
  'un contador sin cambios no debe repintar el menú');
console.log('  ✓ al cancelar la última orden desaparece la notificación del menú');

state.setUser({ id: 1, role: 'admin' });
state.setPreventaConfig('1', 'admin,cajero');
assert.strictEqual(context.__preventaBadge.preventaCanAccess(), true,
  'administrador autorizado debe poder abrir preventa');
state.setPreventaConfig('1', 'cajero');
assert.strictEqual(context.__preventaBadge.preventaCanAccess(), false,
  'quitar el rol administrador debe bloquear su acceso');
state.setUser({ id: 99, role: 'superadmin' });
assert.strictEqual(context.__preventaBadge.preventaCanAccess(), true,
  'superadmin conserva acceso cuando el módulo está activo');
state.setPreventaConfig('0', 'admin,cajero');
assert.strictEqual(context.__preventaBadge.preventaCanAccess(), false,
  'desactivar el módulo debe bloquearlo para todos');
console.log('  ✓ activación y permisos por rol controlan el acceso a Preventa');

const flowRows = [
  { id: 1, status: 'pending', number: 'OC-000001', customer_name: 'José Peña', customer_rnc: '1-31-45678-9', items_summary: 'Filtro x1' },
  { id: 2, status: 'paid', number: 'OC-000002', customer_name: 'María Soto', items_summary: 'Aceite x2' },
  { id: 3, status: 'dispatched', number: 'OC-000003', customer_name: 'Carlos Ruiz' },
  { id: 4, status: 'cancelled', number: 'OC-000004', customer_name: 'Ana Díaz' },
];
assert.strictEqual(context.__preventaBadge._pvRowsForView(flowRows, 'cashier').length, 1);
assert.strictEqual(context.__preventaBadge._pvRowsForView(flowRows, 'dispatch').length, 1);
assert.strictEqual(context.__preventaBadge._pvRowsForView(flowRows, 'history').length, 2);
assert(context.__preventaBadge._pvMatchesSearch(flowRows[0], 'jose pena'),
  'la cola debe buscar nombres ignorando tildes');
assert(context.__preventaBadge._pvMatchesSearch(flowRows[0], '131456789'),
  'la cola debe buscar documentos ignorando guiones');
console.log('  ✓ separa automáticamente las colas de caja, entrega e historial');
console.log('  ✓ búsqueda operativa encuentra orden, cliente, documento y artículos');

// ── Qué comprobante y qué factura saldrán (se pedía anotarlo antes de cobrar) ──
{
  const mainSource = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const preloadSource = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
  const paymentControllerSource = fs.readFileSync(path.join(root, 'src/js/pos/payment-modal-controller.js'), 'utf8');
  assert(paymentControllerSource.includes("setPreview({ available: null, proximo: {}, invoice: '' })") &&
    paymentControllerSource.includes('proximo[s.type] = s.next_issue_ncf'),
    'el cobro guarda el próximo comprobante de cada tipo');
  assert(posSource.includes('compLine = `Comprobante a emitir: ${label}${numero ? ` · ${numero}` : \'\'}`;'),
    'al elegir el tipo se muestra el número que se emitirá');
  assert(paymentControllerSource.includes('environment.api.documents.peekNextInvoice()') &&
    posSource.includes('Próxima factura: ${window._proximaFactura}'),
    'el cobro también muestra el número de factura que sigue');
  assert(mainSource.includes("ipcMain.handle('documents:peekNextInvoice'") &&
    preloadSource.includes('peekNextInvoice:'),
    'existe una consulta de solo lectura del próximo número de factura');
  const peekBlock = mainSource.slice(
    mainSource.indexOf("ipcMain.handle('documents:peekNextInvoice'"),
    mainSource.indexOf("ipcMain.handle('documents:updateSequence'")
  );
  assert(!peekBlock.includes("['admin', 'superadmin']"),
    'el cajero puede consultarlo: es el número que saldrá impreso en su propia factura');
  console.log('  ✓ el cobro anticipa el comprobante y el número de factura que se emitirán');
}

state.resetInvoices();
state.setInvoiceTaxConfig(true);
state.setUser({id:77,role:'admin'});
state.currentInv().cart.push({name:'Artículo gravado',price:1180,qty:1,taxable:1,tax_pct:18});
const taxCartWrap = element('cart-wrap');
context.__renderTaxCart();
assert(taxCartWrap.innerHTML.includes('ITBIS encendido · Solo esta factura'));
assert(taxCartWrap.innerHTML.includes('aria-checked="true"'));
discount.posToggleInvoiceTax();
context.__renderTaxCart();
assert(taxCartWrap.innerHTML.includes('aria-checked="false"'));
assert(taxCartWrap.innerHTML.includes('ITBIS apagado · Solo esta factura'));
assert(taxCartWrap.innerHTML.includes('id="pos-itbis-value">RD$0.00'));
assert(taxCartWrap.innerHTML.includes('id="pos-total-value">RD$1,180.00'), taxCartWrap.innerHTML.match(/id="pos-total-value"[^<]*|id="pos-subtotal-value"[^<]*/g)?.join(' '));
assert(!taxCartWrap.innerHTML.includes('>ITBIS incl.</span>'), 'no anuncia impuesto incluido en líneas apagadas');
state.setInvoiceTaxConfig(false);
context.__renderTaxCart();
assert(!taxCartWrap.innerHTML.includes('id="pos-invoice-tax-btn"'), 'oculta el botón sin la casilla activa');
console.log('  ✓ el carrito muestra encendido/apagado, ITBIS cero y el mismo total');

console.log('\nInteracciones del POS verificadas correctamente.');
