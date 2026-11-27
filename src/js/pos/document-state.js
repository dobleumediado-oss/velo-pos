(window.VeloPOSModules ||= {}).documentState = (() => {
function newInvoice(id, today) {
  return {
    id, cart: [], pmode: 'retail', itype: 'factura', taxDisabled: false,
    pmeth: 'efectivo', cliId: 1, cliName: '', cliCedula: '',
    cliPhone: '', cliPhoneType: 'celular', cliPhoneId: null,
    cliContactId: null, cliContactName: '', cliContactRole: '', cliContactPhone: '',
    salespersonId: null, disc: 0, discMode: 'pct', discAmtInput: 0,
    discApprovedBy: null, discAuthToken: null, charges: [],
    tradeIn: null, tradeInSeller: null,
    draftId: '', draftCreatedAt: 0, draftSavedAt: 0,
    displayCurrency: 'DOP', displayExchangeRate: 0, saleDate: today(),
    printPrinterName: '', printProfileId: '', printTemplateId: '',
    printCopies: 0, printAction: '',
    initialPaymentAmount: 0, initialPaymentMethod: 'efectivo',
    initialPaymentFinancialAccountId: null, initialPaymentExchangeRate: 1,
    initialPaymentReference: '', initialPaymentMixCash: 0,
    initialPaymentMixNoncash: 0, initialPaymentNoncashMethod: 'transferencia', notes: '',
    replacesSaleId: null, replacementDocumentNumber: '',
    sourceQuoteId: null, sourceQuoteNumber: '',
    sourceConduceId: null, sourceConduceNumber: '', ncfType: '', ncfTypeChosen: false,
    editQuoteId: null, editQuoteNumber: '',
    editConduceId: null, editConduceNumber: '', editConduceHeader: null,
    substitutesSaleId: null, substitutesNumber: '', substitutionReason: '',
    substitutesMethod: '', substitutesAccountId: null, substitutesStockCredit: null,
    reuseNcfOfSaleId: null, reuseNcf: '', reuseNcfType: '', reuseNcfReason: '',
    reuseNcfNumber: '', reuseNcfFavor: 0,
    creditLimitAuthToken: '', creditLimitAuthExpiresAt: 0,
    creditLimitApprovedBy: null, creditLimitAuthCustomerId: null,
    creditLimitAuthAmount: 0,
    saleOperationId: '', saleSubmitting: false, conduceSubmitting: false
  };
}
function createWorkspace({ createInvoice }) {
let invoices = [createInvoice(1)], activeInvoice = 0, invCounter = 1;
const modalTotals = new WeakMap();
function currentInv() {
  return invoices[activeInvoice] || invoices[0];
}
function addInvoice() {
  invCounter = invoices.length + 1;
  invoices.push(createInvoice(invCounter));
  activeInvoice = invoices.length - 1;
}
function renumberInvoices() {
  invoices.forEach((inv, idx) => { inv.id = idx + 1; });
  invCounter = invoices.length;
}
function removeInvoice(idx) {
  if (invoices.length === 1) {
    // El POS siempre conserva un espacio de trabajo activo. Cerrar el único
    // ticket reinicia el ciclo completo en Factura #1. Mientras quede otra
    // pestaña abierta el contador continúa; al cerrar todas vuelve a empezar.
    invCounter = 1;
    invoices[0] = createInvoice(1);
    activeInvoice = 0;
    return;
  }
  if (idx < 0 || idx >= invoices.length) return;
  invoices.splice(idx, 1);
  if (idx < activeInvoice) activeInvoice--;
  else if (activeInvoice >= invoices.length) activeInvoice = invoices.length - 1;
  // Los números representan espacios de trabajo abiertos, no números fiscales.
  // Compactarlos evita saltos (#1, #3, #4) y elimina gestión manual innecesaria.
  renumberInvoices();
}
function resetInvoices() {
  invCounter    = 1;
  invoices      = [createInvoice(1)];
  activeInvoice = 0;
}
return Object.freeze({
 current: currentInv, add: addInvoice, remove: removeInvoice, renumber: renumberInvoices, reset: resetInvoices,
 get invoices() { return invoices; }, set invoices(value) { invoices = value; },
 get activeInvoice() { return activeInvoice; }, set activeInvoice(value) { activeInvoice = value; },
 get counter() { return invCounter; }, set counter(value) { invCounter = value; },
 restore(restored, active) { invoices = restored; invCounter = invoices.length; activeInvoice = Math.max(0, Math.min(invoices.length - 1, Number(active) || 0)); },
 getModalTotals() { return modalTotals.get(currentInv()); },
 setModalTotals(value) { modalTotals.set(currentInv(), value); },
});
}
return Object.freeze({ newInvoice, createWorkspace });
})();
