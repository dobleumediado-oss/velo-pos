(window.VeloPOSModules ||= {}).paymentController = function createPaymentController(ports) {
let epoch = 0;
const { readEnvironment, currentInv, getDocument, setBaseTotals, setUsdRate, setPreview, renderView, openModal, setTimeout, posTieneQueCobrar, calcTotals, _posTradeInAmount, _posAmountDue, _posUserCanSellCredit, _posUserCreditLimit, _posCashierAutoCreditLimit, _cbrBankAccounts, posEscHtml, fmt, svg, today, _cbrNeedsAccount, posInvoiceTaxDisabled, posQuoteActionLabel, cbrCalcCambio, cbrCalcInitial, cbrInitialMethodChanged, cbrUpdatePaymentCurrency, posRenderPrintOutput, posNcfSequenceAvailable, cbrPopulateNcfTypes, cbrDocHint } = ports;
function open(inv) {
  const environment = readEnvironment();
  const generation = ++epoch;
  const active = () => generation === epoch && currentInv() === inv;
  const document = getDocument();
  if (!posTieneQueCobrar(inv)) return;
  const { subtotal, itbis, total, discAmt, disc, grossSubtotal, chargesTotal } = calcTotals(inv);
  const isQuote = inv.itype === 'cotizacion';
  const tradeInAmount = isQuote ? 0 : _posTradeInAmount(inv, total);
  const amountDue = isQuote ? total : _posAmountDue(inv, total);
  const canSellCredit = _posUserCanSellCredit();
  if (!canSellCredit && inv.pmeth === 'credito') inv.pmeth = inv.lastCashPaymentMethod || 'efectivo';
  const billingType = inv.pmeth === 'credito' ? 'credito' : 'contado';
  const userCreditLimit = _posUserCreditLimit();
  const cashierAutoCreditLimit = _posCashierAutoCreditLimit();
  setBaseTotals({ subtotal, itbis, total, amountDue, tradeInAmount, discAmt, grossSubtotal, chargesTotal });

  openModal(renderView({
    inv,
    subtotal,
    itbis,
    total,
    discAmt,
    disc,
    grossSubtotal,
    chargesTotal,
    isQuote,
    tradeInAmount,
    amountDue,
    canSellCredit,
    billingType,
    userCreditLimit,
    cashierAutoCreditLimit,
    sellerModule: environment.config.module_vendedores,
    salespeople: environment.salespeople,
    tradeInEnabled: environment.tradeInEnabled,
    fiscalEnabled: environment.config.fiscalEnabled,
    itbisRate: environment.config.itbis,
    role: environment.role,
    ncfLabels: environment.ncfLabels,
    bankAccounts: _cbrBankAccounts()
  }, { posEscHtml, fmt, svg, today, _cbrNeedsAccount, posInvoiceTaxDisabled, posQuoteActionLabel }), 'modal-lg pos-cobro');

  // Inicializar cambio inmediatamente si método es efectivo
  setTimeout(() => {
    if (!active()) return;
    const pmeth = document.getElementById('cbr-pmeth')?.value;
    if (!pmeth || pmeth === 'efectivo') cbrCalcCambio(amountDue);
    if (pmeth === 'credito') cbrCalcInitial(amountDue);
    if (pmeth === 'credito') cbrInitialMethodChanged();
    cbrUpdatePaymentCurrency();
  }, 50);

  // Reutilizar de inmediato la tasa ya visible en el topbar y refrescarla en
  // segundo plano. La tasa queda editable para confirmar el valor real acordado.
  const cachedUsd = Number(
    environment.rates?.usd?.venta?.value || 0
  );
  if (cachedUsd > 0) {
    setUsdRate(cachedUsd);
    const rateInput = document.getElementById('cbr-exchange-rate');
    if (rateInput && !Number(rateInput.value)) rateInput.value = cachedUsd.toFixed(2);
  }
  environment.api?.banner?.getRates?.().then(res => {
    if (!active()) return;
    const rate = Number(res?.data?.usd?.venta?.value || 0);
    if (rate > 0) {
      setUsdRate(rate);
      const rateInput = document.getElementById('cbr-exchange-rate');
      if (rateInput && !Number(rateInput.value)) rateInput.value = rate.toFixed(2);
      cbrUpdatePaymentCurrency();
    }
  }).catch(() => {});

  // VELO: resolver la ruta sin interrumpir el cobro. Las opciones permanecen
  // plegadas cuando la configuración es válida y solo se abren ante una incidencia.
  posRenderPrintOutput(inv, isQuote).catch(() => {});

  // Cargar los tipos de comprobante con secuencia disponible (para el preview
  // del NCF que se emitirá). Se cachea en window._ncfAvail; si falla, se asume
  // "desconocido" y el preview no advierte de secuencias faltantes.
  setPreview({ available: null, proximo: {}, invoice: '' });
  // Número que se emitirá: el cajero lo pedía para anotarlo antes de cobrar.


  if (inv.itype === 'factura' && environment.config.fiscalEnabled && environment.api?.ncf?.getSequences) {
    Promise.all([
      environment.api.ncf.getSequences(),
      Promise.resolve(environment.api.ecf?.available?.()).catch(() => null),
    ]).then(([seqs, electronic]) => {
      if (!active()) return;
      const avail = new Set(electronic?.data || []);
      const proximo = {};
      (seqs?.data || []).forEach(s => {
        if (posNcfSequenceAvailable(s)) avail.add(s.type);
        if (posNcfSequenceAvailable(s) && s.next_issue_ncf && !proximo[s.type]) proximo[s.type] = s.next_issue_ncf;
      });
      setPreview({ available: avail, proximo });
      cbrPopulateNcfTypes(avail);
      cbrDocHint();
    }).catch(() => { if (active()) { setPreview({ available: new Set() }); cbrDocHint(); } });
  }
  if (inv.itype === 'factura' && environment.api?.documents?.peekNextInvoice) {
    environment.api.documents.peekNextInvoice().then(res => {
      if (!active()) return;
      if (res?.ok && res.formatted) { setPreview({ invoice: res.formatted }); cbrDocHint(); }
    }).catch(() => {});
  }
  setTimeout(() => { if (active()) cbrDocHint(); }, 40);
}
return Object.freeze({ open });
};
