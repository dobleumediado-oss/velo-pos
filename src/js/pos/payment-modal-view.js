// Vista de cobro pura: datos y helpers explícitos; no consulta ni confirma operaciones.
(window.VeloPOSModules ||= {}).paymentModal = function renderPaymentModal(model, helpers) {
  const {
    inv, subtotal, itbis, total,
    discAmt, disc, grossSubtotal, chargesTotal,
    isQuote, tradeInAmount, amountDue, canSellCredit,
    billingType, userCreditLimit, cashierAutoCreditLimit, sellerModule,
    salespeople, tradeInEnabled, fiscalEnabled, itbisRate,
    role, ncfLabels, bankAccounts,
  } = model;
  const {
    posEscHtml, fmt, svg, today,
    _cbrNeedsAccount, posInvoiceTaxDisabled, posQuoteActionLabel,
  } = helpers;
  return `
    <div class="modal-title">${isQuote
      ? (inv.editQuoteId ? `Modificar cotización ${posEscHtml(inv.editQuoteNumber || '')}` : 'Crear cotización')
      : (inv.checkoutOrderId ? `Cobrar ${posEscHtml(inv.checkoutOrderNumber || 'orden de despacho')}` : 'Cobrar venta')}</div>
    <div class="modal-sub">${isQuote ? 'Valor cotizado' : 'Total de la venta'}:
      <strong id="cbr-header-total">${fmt(total)}</strong>${!isQuote && tradeInAmount ? ` · A cobrar: <strong>${fmt(amountDue)}</strong>` : ''}${inv.checkoutOrderId ? ' · preparada en despacho' : ''}
    </div>

    <div class="card" style="background:var(--surface2);margin-bottom:14px">
      <div style="font-weight:700;font-size:12px;margin-bottom:10px">Datos del cliente</div>
      <div class="fg">
        <label class="lbl">Nombre en factura
          <span style="font-weight:400;color:var(--muted);font-size:10px;margin-left:6px">
            — escribe libremente o busca un cliente registrado
          </span>
        </label>
        <div style="position:relative">
          <div class="inp-ic">
            <div class="ic">${svg('user')}</div>
            <input class="inp" id="cbr-name" type="text"
                   placeholder="Consumidor Final o nombre nuevo..."
                   autocomplete="off"
                   value="${inv.cliName || ''}"
                   ${inv.checkoutOrderId ? 'readonly' : ''}
                   oninput="cbrFilterCli(this.value)"
                   onblur="setTimeout(()=>{document.getElementById('cbr-cli-dd')?.classList.remove('show')},180)"/>
          </div>
          <div id="cbr-cli-dd" class="cli-dropdown"></div>
        </div>
      </div>
      <div class="fg" style="margin-bottom:0">
        <label class="lbl">Cédula / RNC</label>
        <div style="display:flex;gap:6px">
          <input class="inp" id="cbr-cedula" type="text"
                 placeholder="RNC 9 díg. · Cédula 11 díg."
                 value="${inv.cliCedula || ''}"
                 ${inv.checkoutOrderId ? 'readonly' : ''}
                 oninput="cbrDocHint()" style="flex:1;min-width:0"/>
          <button class="btn btn-out" type="button" onclick="cbrValidarDGII()"
                  title="Verificar en la DGII (requiere internet)" style="flex-shrink:0">DGII</button>
        </div>
        <div id="cbr-cedula-hint" style="font-size:10.5px;margin-top:4px;color:var(--muted2)"></div>
      </div>
      <div class="g2" style="margin-top:9px">
        <div class="fg" style="margin-bottom:0">
          <label class="lbl">Tipo de número</label>
          <select class="inp" id="cbr-phone-type" ${inv.checkoutOrderId ? 'disabled' : ''}>
            <option value="telefono" ${inv.cliPhoneType==='telefono'?'selected':''}>Teléfono</option>
            <option value="celular" ${inv.cliPhoneType==='celular'?'selected':''}>Celular</option>
            <option value="flota" ${inv.cliPhoneType==='flota'?'selected':''}>Flota</option>
          </select>
        </div>
        <div class="fg" style="margin-bottom:0">
          <label class="lbl">Número para esta factura</label>
          <input class="inp" id="cbr-phone" type="tel" maxlength="40"
                 placeholder="809-555-0000" value="${posEscHtml(inv.cliPhone || '')}"
                 ${inv.checkoutOrderId ? 'readonly' : ''}/>
        </div>
      </div>
      <div id="cbr-contact-selected" style="${inv.cliContactName ? '' : 'display:none;'}margin-top:9px;padding:8px 10px;border-radius:8px;background:var(--blue-bg);font-size:11px;color:var(--blue)">
        ${inv.cliContactName ? `Solicitado por <strong>${posEscHtml(inv.cliContactName)}</strong>${inv.cliContactRole ? ` · ${posEscHtml(inv.cliContactRole)}` : ''}` : ''}
      </div>
    </div>

    ${sellerModule === '1' && salespeople.length ? `
    <div class="fg">
      <label class="lbl">Vendedor asignado <span style="font-weight:400;color:var(--muted)">(opcional)</span></label>
      <select class="inp" id="cbr-salesperson" ${inv.checkoutOrderId ? 'disabled' : ''}>
        <option value="">— Venta de mostrador / asignación automática —</option>
        ${salespeople.filter(s=>s.status==='activo').map(s=>`<option value="${s.id}" ${Number(inv.salespersonId)===Number(s.id)?'selected':''}>${posEscHtml(s.code)} · ${posEscHtml(s.name)} (${s.seller_type})</option>`).join('')}
      </select>
      <div style="font-size:10.5px;color:var(--muted2);margin-top:4px">Se utilizará para comisión y rendimiento; no cambia el cajero que factura.</div>
    </div>` : ''}

    ${isQuote ? `
    <div class="alrt b" style="margin-bottom:12px">
      <div class="alrt-dot b"></div>
      <div>
        <div class="alrt-title">Documento comercial sin cobro</div>
        <div class="alrt-sub">No mueve inventario, caja, crédito ni contabilidad. Podrás convertirlo en factura posteriormente.</div>
      </div>
    </div>` : ''}

    ${!isQuote && tradeInEnabled ? `
    <div class="card" style="background:var(--blue-bg);border-color:var(--blue-line);margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:center">
        <div><div style="font-weight:700;font-size:12px;color:var(--blue)">Equipo usado como parte de pago</div>
          <div style="font-size:11px;color:var(--muted2)">${inv.tradeIn ? `${posEscHtml(inv.tradeIn.productName || 'Equipo usado')} · ${posEscHtml(inv.tradeIn.imei || inv.tradeIn.serial || '')}${inv.tradeIn.sellerName ? ` · Entrega: ${posEscHtml(inv.tradeIn.sellerName)} (ocasional)` : ''}` : 'Recibe un usado y aplica su valor sin tratarlo como descuento.'}</div></div>
        <button class="btn btn-out btn-sm" onclick="cbrOpenTradeIn()">${inv.tradeIn ? 'Editar' : '+ Recibir usado'}</button>
      </div>
      ${inv.tradeIn ? `<div style="display:flex;justify-content:space-between;margin-top:9px;padding-top:8px;border-top:1px solid var(--blue-line);font-size:12px"><span>Valor reconocido</span><strong>−${fmt(tradeInAmount)}</strong></div>` : ''}
    </div>` : ''}

    ${!isQuote && inv.cart.some(i => i.product_unit_id) ? `<div class="fg"><label class="lbl">Garantía para los equipos vendidos</label><select class="inp" id="cbr-warranty-days"><option value="0">Sin garantía</option>${[30,60,90,180,365].map(d=>`<option value="${d}" ${Number(inv.warrantyDays||30)===d?'selected':''}>${d} días</option>`).join('')}</select></div>` : ''}

    ${!isQuote && fiscalEnabled ? `
    <div class="g2">
      <div class="fg" style="margin-bottom:0">
        <label class="lbl">Fecha del documento</label>
        <input class="inp" id="cbr-sale-date" type="date"
               value="${posEscHtml(inv.saleDate || today())}"/>
      </div>
      <div class="fg" id="cbr-ncf-wrap" style="margin-bottom:0">
        <label class="lbl">Tipo de comprobante fiscal</label>
        <select class="inp" id="cbr-ncf-type" onchange="cbrNcfTypeChanged(this.value)">
          ${inv.reuseNcfType
            ? `<option value="${posEscHtml(inv.reuseNcfType)}" selected>${posEscHtml(ncfLabels[inv.reuseNcfType] || inv.reuseNcfType)} · ${posEscHtml(inv.reuseNcf)}</option>`
            : `<option value="" ${inv.ncfType ? '' : 'selected'}>Sin comprobante</option>`}
        </select>
      </div>
    </div>
    <div style="font-size:10.5px;color:var(--muted2);margin-top:5px">
      Fecha usada en historial y reportes · puedes cambiar el comprobante antes de confirmar la venta.
    </div>` : `
    <div class="fg">
      <label class="lbl">Fecha del documento</label>
      <input class="inp" id="cbr-sale-date" type="date"
             value="${posEscHtml(inv.saleDate || today())}"/>
      <div style="font-size:10.5px;color:var(--muted2);margin-top:4px">La factura aparecerá en el historial y los reportes de esta fecha.</div>
    </div>`}

    <div class="g2" style="${isQuote ? 'display:none' : ''}">
      <div class="fg">
        <label class="lbl">Tipo de facturación</label>
        <select class="inp" id="cbr-billing-type" onchange="cbrToggleBillingType(this.value)">
          <option value="contado" ${billingType === 'contado' ? 'selected' : ''}>Al contado</option>
          <option value="credito" ${billingType === 'credito' ? 'selected' : ''} ${canSellCredit ? '' : 'disabled'}>
            ${canSellCredit ? 'A crédito' : 'A crédito · sin permiso'}
          </option>
        </select>
      </div>
      <div class="fg" id="cbr-payment-method-wrap" style="display:${billingType === 'contado' ? 'block' : 'none'}">
        <label class="lbl">Método de pago</label>
        <select class="inp" id="cbr-pmeth" onchange="cbrTogglePago(this.value)">
          <option value="efectivo"      ${inv.pmeth==='efectivo'?'selected':''}>Efectivo</option>
          <option value="tarjeta"       ${inv.pmeth==='tarjeta'?'selected':''}>Tarjeta</option>
          <option value="transferencia" ${inv.pmeth==='transferencia'?'selected':''}>Transferencia</option>
          <option value="cheque"        ${inv.pmeth==='cheque'?'selected':''}>Cheque</option>
          <option value="mixto"         ${inv.pmeth==='mixto'?'selected':''}>Pago mixto</option>
          <option value="credito" hidden ${inv.pmeth==='credito'?'selected':''}>Crédito</option>
        </select>
      </div>
    </div>

    <!-- Transferencia: cuenta bancaria receptora + conversión según moneda -->
    ${bankAccounts.length ? `
    <div class="fg" id="cbr-acct-wrap" style="display:${!isQuote && _cbrNeedsAccount(inv.pmeth) ? 'block' : 'none'}">
      <label class="lbl">Cuenta que recibe el pago</label>
      <select class="inp" id="cbr-account" onchange="cbrUpdatePaymentCurrency()">
        <option value="">— Selecciona la cuenta —</option>
        ${bankAccounts.map(a =>
          `<option value="${a.id}" ${Number(inv.financialAccountId)===Number(a.id)?'selected':''}>${posEscHtml(a.name)}${a.bank_name?` · ${posEscHtml(a.bank_name)}`:''}${a.currency&&a.currency!=='DOP'?` (${a.currency})`:''}</option>`
        ).join('')}
      </select>
      <div style="font-size:10.5px;color:var(--muted2);margin-top:4px">
        El dinero entra a esta cuenta en Bancos y Cuentas, y saldrá en la factura.
      </div>
      <div id="cbr-fx-wrap" class="card" style="display:none;background:var(--blue-bg);border-color:var(--blue-line);margin-top:9px;padding:10px 12px">
        <div class="g2" style="align-items:end">
          <div class="fg" style="margin-bottom:0">
            <label class="lbl">Tasa USD utilizada</label>
            <input class="inp" id="cbr-exchange-rate" type="number" min="20" max="500" step="0.01"
                   value="${Number(inv.exchangeRate || 0) || ''}" placeholder="Consultando..."
                   oninput="cbrUpdatePaymentCurrency()"/>
          </div>
          <div id="cbr-fx-detail" style="font-size:11px;color:var(--blue);padding-bottom:8px"></div>
        </div>
      </div>
      <div id="cbr-transfer-ref-wrap" style="display:${['transferencia','cheque'].includes(inv.pmeth) ? 'block' : 'none'};margin-top:9px">
        <label class="lbl">Referencia del pago <span style="font-weight:400;color:var(--muted)">(opcional)</span></label>
        <input class="inp" id="cbr-transfer-ref" maxlength="80" value="${posEscHtml(inv.paymentReference || '')}"
               placeholder="Número o referencia bancaria"/>
      </div>
    </div>` : ''}

    <!-- Tarjeta: instrumento del cliente, no cuenta bancaria -->
    <div class="card" id="cbr-card-wrap" style="display:${!isQuote && inv.pmeth === 'tarjeta' ? 'block' : 'none'};background:var(--surface2);margin-bottom:12px">
      <div style="font-weight:700;font-size:12px;margin-bottom:10px">Datos de la tarjeta del cliente</div>
      <div class="g2">
        <div class="fg" style="margin-bottom:0">
          <label class="lbl">Tipo / marca *</label>
          <select class="inp" id="cbr-card-brand">
            <option value="">— Selecciona —</option>
            ${['Visa','Mastercard','American Express','Discover','Diners Club','UnionPay','ATH','Otra'].map(brand =>
              `<option value="${brand}" ${inv.cardBrand===brand?'selected':''}>${brand}</option>`
            ).join('')}
          </select>
        </div>
        <div class="fg" style="margin-bottom:0">
          <label class="lbl">Últimos 4 dígitos <span style="font-weight:400;color:var(--muted)">(opcional)</span></label>
          <input class="inp" id="cbr-card-last4" inputmode="numeric" maxlength="4"
                 value="${posEscHtml(inv.cardLast4 || '')}" placeholder="1234"
                 oninput="this.value=this.value.replace(/\\D/g,'').slice(0,4)"/>
        </div>
      </div>
      <div class="fg" style="margin:10px 0 0">
        <label class="lbl">Código de autorización <span style="font-weight:400;color:var(--muted)">(opcional)</span></label>
        <input class="inp" id="cbr-card-ref" maxlength="80" value="${posEscHtml(inv.paymentReference || '')}"
               placeholder="Referencia del voucher o autorización"/>
      </div>
      <div style="font-size:10.5px;color:var(--muted2);margin-top:5px">
        Por seguridad nunca se almacena el número completo de la tarjeta.
      </div>
    </div>

    <!-- Efectivo simple -->
    <div id="cbr-efec" style="display:${!isQuote && (!inv.pmeth || inv.pmeth==='efectivo') ? 'block' : 'none'}">
      <div class="fg">
        <label class="lbl">Monto recibido</label>
        <div class="inp-ic">
          <div class="ic">${svg('dollar')}</div>
          <input class="inp" id="cbr-received" type="number"
                 placeholder="${fmt(amountDue)}"
                 value="${amountDue.toFixed(2)}"
                 oninput="cbrCalcCambio()"
                 onfocus="this.select()"/>
        </div>
        <div id="cbr-cambio"
             style="font-size:13px;font-weight:700;margin-top:5px;color:var(--muted)"></div>
      </div>
    </div>

    <!-- Pago mixto -->
    <div id="cbr-mixto" style="display:${!isQuote && inv.pmeth==='mixto' ? 'block' : 'none'}">
      <div class="card" style="background:var(--blue-bg);border-color:var(--blue-line);margin-bottom:10px">
        <div style="font-weight:700;font-size:12px;margin-bottom:10px;color:var(--blue)">
          Pago Mixto — A cobrar: ${fmt(amountDue)}
        </div>
        <div class="g2">
          <div class="fg" style="margin-bottom:0">
            <label class="lbl">Efectivo</label>
            <div class="inp-ic">
              <div class="ic">${svg('cash')}</div>
              <input class="inp" id="cbr-mix-efec" type="number" min="0"
                     placeholder="0.00" value="0"
                     oninput="cbrCalcMixto()"/>
            </div>
          </div>
          <div class="fg" style="margin-bottom:0">
            <label class="lbl">Tarjeta / Transferencia</label>
            <div class="inp-ic">
              <div class="ic">${svg('card')}</div>
              <input class="inp" id="cbr-mix-card" type="number" min="0"
                     placeholder="0.00" value="0"
                     oninput="cbrCalcMixto()"/>
            </div>
          </div>
        </div>
        <div id="cbr-mix-status" style="margin-top:10px;font-size:12px;font-weight:700;
             padding:7px 10px;border-radius:6px;background:var(--surface);text-align:center">
          Ingresa los montos arriba
        </div>
      </div>
    </div>

    <!-- Crédito -->
    <div id="cbr-cred" style="display:${!isQuote && inv.pmeth==='credito' ? 'block' : 'none'}">
      ${!(inv.cliId && inv.cliId !== 1) && !inv.checkoutOrderId && !inv.substitutesSaleId && !inv.reuseNcfOfSaleId ? `
      <label class="lbl" style="margin:10px 0"><input type="checkbox" id="cbr-walk-in"
        ${inv.walkInCredit ? 'checked' : ''} onchange="currentInv().walkInCredit=this.checked"/>
        Saldo pendiente de esta compra (comprador de paso)</label>
      <div class="ts">Escribe el nombre del comprador arriba. El teléfono es opcional. No se agrega al directorio de clientes habituales.</div>
      <label class="lbl" style="margin-top:8px">Fecha acordada de pago (opcional)</label>
      <input class="inp" id="cbr-walk-in-due" type="date" value="${posEscHtml(inv.walkInDueDate || '')}"
        onchange="currentInv().walkInDueDate=this.value"/>
      ` : ''}
      <div class="alrt a" style="margin-bottom:10px">
        <div class="alrt-dot a"></div>
        <div>
          <div class="alrt-title">Venta a crédito</div>
          <div class="alrt-sub">Selecciona un cliente habitual o activa el saldo de compra de paso. El pago inicial entra a Caja como un abono de esta factura.
            ${userCreditLimit > 0 ? `<br><strong>Tope de este usuario: ${fmt(userCreditLimit)} por factura.</strong>` : ''}
            ${role === 'cajero' ? `<br>Si el cliente no tiene límite, puedes asignarle hasta <strong>${fmt(cashierAutoCreditLimit)}</strong> sin autorización.` : '<br>Si el cliente no tiene límite, se asignará automáticamente el saldo de esta venta.'}
          </div>
        </div>
      </div>
      <div class="fg">
        <label class="lbl">Pago inicial recibido (RD$) <span style="font-weight:400;color:var(--muted)">(opcional)</span></label>
        <div class="inp-ic">
          <div class="ic">${svg('dollar')}</div>
          <input class="inp" id="cbr-initial-payment" type="number" min="0" step="0.01"
                 value="${Number(inv.initialPaymentAmount || 0).toFixed(2)}"
                 oninput="cbrCalcInitial()"/>
        </div>
        <div id="cbr-credit-balance" style="font-size:12px;color:var(--muted);margin-top:5px"></div>
      </div>
      <div class="g2">
        <div class="fg">
          <label class="lbl">Método del pago inicial</label>
          <select class="inp" id="cbr-initial-method" onchange="cbrInitialMethodChanged()">
            <option value="efectivo" ${(inv.initialPaymentMethod || 'efectivo') === 'efectivo' ? 'selected' : ''}>Efectivo</option>
            <option value="transferencia" ${inv.initialPaymentMethod === 'transferencia' ? 'selected' : ''}>Transferencia</option>
            <option value="tarjeta" ${inv.initialPaymentMethod === 'tarjeta' ? 'selected' : ''}>Tarjeta</option>
            <option value="cheque" ${inv.initialPaymentMethod === 'cheque' ? 'selected' : ''}>Cheque</option>
            <option value="mixto" ${inv.initialPaymentMethod === 'mixto' ? 'selected' : ''}>Mixto</option>
          </select>
        </div>
        <div class="fg" id="cbr-initial-account-wrap" style="display:none">
          <label class="lbl">Cuenta que recibe *</label>
          <select class="inp" id="cbr-initial-account" onchange="cbrInitialMethodChanged()">
            <option value="">— Selecciona —</option>
            ${bankAccounts.map(account => `<option value="${account.id}" data-currency="${posEscHtml(account.currency || 'DOP')}"
              ${Number(inv.initialPaymentFinancialAccountId) === Number(account.id) ? 'selected' : ''}>
              ${posEscHtml(account.name)}${account.bank_name ? ` · ${posEscHtml(account.bank_name)}` : ''}${account.currency === 'USD' ? ' · USD' : ''}
            </option>`).join('')}
          </select>
        </div>
      </div>
      <div class="card" id="cbr-initial-mixed-wrap" style="display:${inv.initialPaymentMethod === 'mixto' ? 'block' : 'none'};background:var(--blue-bg);border-color:var(--blue-line);margin-bottom:10px">
        <div style="font-weight:700;font-size:12px;color:var(--blue);margin-bottom:9px">Distribución del pago inicial mixto</div>
        <div class="g2">
          <div class="fg" style="margin-bottom:0">
            <label class="lbl">Efectivo</label>
            <input class="inp" id="cbr-initial-mix-cash" type="number" min="0" step="0.01"
                   value="${Number(inv.initialPaymentMixCash || 0).toFixed(2)}" oninput="cbrCalcInitialMix()"/>
          </div>
          <div class="fg" style="margin-bottom:0">
            <label class="lbl">Transferencia / tarjeta</label>
            <input class="inp" id="cbr-initial-mix-noncash" type="number" min="0" step="0.01"
                   value="${Number(inv.initialPaymentMixNoncash || 0).toFixed(2)}" oninput="cbrCalcInitialMix()"/>
          </div>
        </div>
        <div class="fg" style="margin:9px 0 0">
          <label class="lbl">Método de la parte no efectiva</label>
          <select class="inp" id="cbr-initial-noncash-method" onchange="cbrInitialMethodChanged()">
            <option value="transferencia" ${(inv.initialPaymentNoncashMethod || 'transferencia') === 'transferencia' ? 'selected' : ''}>Transferencia</option>
            <option value="tarjeta" ${inv.initialPaymentNoncashMethod === 'tarjeta' ? 'selected' : ''}>Tarjeta</option>
          </select>
        </div>
      </div>
      <div class="g2" id="cbr-initial-bank-detail" style="display:none">
        <div class="fg">
          <label class="lbl">Referencia</label>
          <input class="inp" id="cbr-initial-reference" maxlength="120"
                 value="${posEscHtml(inv.initialPaymentReference || '')}" placeholder="Transferencia, cheque o autorización"/>
        </div>
        <div class="fg" id="cbr-initial-exchange-wrap" style="display:none">
          <label class="lbl">Tasa USD *</label>
          <input class="inp" id="cbr-initial-exchange-rate" type="number" min="20" max="500" step="0.01"
                 value="${Number(inv.initialPaymentExchangeRate || 0) || ''}" placeholder="RD$ por US$"/>
        </div>
      </div>
    </div>

    <div class="fg" style="margin-top:10px">
      <label class="lbl">Notas de la venta <span style="font-weight:400;color:var(--muted)">(opcional)</span></label>
      <textarea class="inp" id="cbr-notes" rows="2" maxlength="1000"
                placeholder="Observaciones que deben quedar guardadas e imprimirse en la factura">${posEscHtml(inv.notes || '')}</textarea>
    </div>

    <div class="card" style="background:var(--surface2);margin-top:10px">
      ${disc > 0
        ? `<div class="tr"><span>Subtotal (ITBIS incl.)</span><span id="cbr-summary-gross">${fmt(grossSubtotal)}</span></div>
           <div class="tr"><span>Descuento (${Math.round(disc*100)/100}%)</span>
           <span id="cbr-summary-discount">−${fmt(discAmt)}</span></div>` : ''}
        <div class="tr"><span>Subtotal sin ITBIS</span><span id="cbr-summary-subtotal">${fmt(subtotal)}</span></div>
      ${inv.itype === 'factura' && (itbis > 0 || posInvoiceTaxDisabled(inv))
        ? `<div class="tr"><span>${posInvoiceTaxDisabled(inv) ? 'ITBIS apagado' : `ITBIS (${itbisRate}%)`}</span><span id="cbr-summary-itbis">${fmt(itbis)}</span></div>` : ''}
      ${tradeInAmount > 0 ? `<div class="tr" style="color:var(--blue)"><span>Parte de pago: ${posEscHtml(inv.tradeIn?.productName || 'equipo usado')}</span><span>−${fmt(tradeInAmount)}</span></div>` : ''}
      <div class="tr grand"><span id="cbr-total-label">TOTAL</span><span id="cbr-summary-total">${fmt(total)}</span></div>
      ${Number(chargesTotal) > 0
        ? `<div style="font-size:10.5px;color:var(--muted);text-align:right;padding-top:3px">Incluye cargos adicionales por ${fmt(chargesTotal)}</div>` : ''}
      ${tradeInAmount > 0 ? `<div class="tr grand" style="color:var(--green)"><span>RESTANTE A PAGAR</span><span>${fmt(amountDue)}</span></div><div style="font-size:10.5px;color:var(--muted2);padding-top:7px;text-align:right">Motivo: se restaron ${fmt(tradeInAmount)} por ${posEscHtml(inv.tradeIn?.productName || 'el equipo usado')} · ${posEscHtml(inv.tradeIn?.imei || inv.tradeIn?.serial || '')}</div>` : ''}
      <div id="cbr-summary-base" style="display:none;text-align:right;font-size:10.5px;color:var(--muted);padding-top:5px"></div>
    </div>

    <div id="cbr-print-output"></div>

    ${inv.itype === 'factura' ? `
    <label style="display:flex;align-items:center;gap:9px;margin-top:12px;padding:10px 12px;
                  background:var(--surface2);border-radius:8px;cursor:pointer;font-size:13px">
      <input type="checkbox" id="cbr-conduce" style="width:16px;height:16px;cursor:pointer;flex-shrink:0"/>
      <span>
        <strong>Generar también un conduce</strong>
        <span style="color:var(--muted);font-size:11px;display:block">
          Se guarda en Conduces y se imprime después de la factura, <strong>sin precios</strong>.
        </span>
      </span>
    </label>` : ''}

    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-green" id="btn-confirmar-venta"
              onclick="finalizarVenta()">
        ${svg('check')} ${isQuote ? posQuoteActionLabel(inv) : 'Confirmar y cobrar'}
      </button>
    </div>
  `;
};
