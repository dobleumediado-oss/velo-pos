// ── Render carrito ────────────────────────────

function renderCart() {
  const wrap = document.getElementById('cart-wrap');
  if (!wrap) return;
  if (typeof posScheduleWorkspaceSave === 'function') posScheduleWorkspaceSave();

  const inv = currentInv();
  const checkoutLocked = !!inv.checkoutOrderId;
  const { subtotal, itbis, total, disc, discAmt, chargesTotal, offerPlan, grossSubtotal } = calcTotals(inv);
  const documentLabels = POS_DOCUMENT_LABELS;
  const editingType = posEditingDocumentType(inv);
  const availableTypes = editingType
    ? [editingType]
    : (inv.replacesSaleId || inv.sourceQuoteId || inv.sourceConduceId || inv.substitutesSaleId || inv.reuseNcfOfSaleId)
    ? ['factura']
    : ['factura', 'cotizacion', ...(posConduceCanAccess() ? ['conduce'] : [])];
  const documentLabel = documentLabels[inv.itype] || 'Factura';
  const draftCount = posListDrafts().length;
  // Velo Experience (F9): destellos de la línea que cambió y del TOTAL (src/js/pos/pulse.js).
  const pulse = window.VeloPOSPulse?.forCart(wrap, inv, inv.itype === 'conduce' ? null : fmt(total))
    || { line: () => '', total: () => '' };

  let html = `
    <div class="cart-hdr">
      <div class="fxb">
        <div>
          <span style="font-weight:700;font-size:13px">${checkoutLocked ? `Orden ${posEscHtml(inv.checkoutOrderNumber || '')}` : posEscHtml(posTicketTitle(inv))}</span>
          <span style="font-size:10px;color:var(--muted);margin-left:8px">
            ${inv.cart.length} artículo${inv.cart.length !== 1 ? 's' : ''}
          </span>
        </div>
        <button class="btn btn-ghost btn-sm" onclick="${checkoutLocked ? 'posCloseCheckoutOrder()' : 'posLimpiar()'}">
          ${checkoutLocked ? 'Cerrar orden' : `${svg('trash')} Limpiar`}
        </button>
      </div>
      ${checkoutLocked ? `<div class="alrt g" style="margin-top:8px;padding:7px 9px"><div><div class="alrt-title">Lista para cobrar</div><div class="alrt-sub">Los articulos y precios estan bloqueados porque vienen de despacho.</div></div></div>` : `<div class="flex" id="pos-document-types" style="margin-top:8px;gap:5px">
        ${availableTypes.map(t => `
          <button class="btn btn-sm ${inv.itype === t ? 'btn-dark' : 'btn-out'}"
                  style="font-size:10px;padding:3px 9px"
                  onclick="posSetType('${t}')">
            ${documentLabels[t]}
          </button>`).join('')}
      </div>
      <div class="flex" style="margin-top:7px;gap:5px;flex-wrap:wrap">
        <button class="btn btn-out btn-sm" style="font-size:10px;padding:3px 9px" onclick="posSaveCurrentDraft(false)">Guardar borrador</button>
        <button class="btn btn-ghost btn-sm" style="font-size:10px;padding:3px 9px" onclick="posOpenDrafts()">Borradores${draftCount ? ` (${draftCount})` : ''}</button>
        ${inv.itype === 'factura' ? `<button class="btn btn-out btn-sm" style="font-size:10px;padding:3px 9px"
          ${inv.cart.length < 2 ? 'disabled' : ''} onclick="openPosOfferModal()">Oferta</button>` : ''}
      </div>`}
      ${inv.replacesSaleId ? `
        <div style="margin-top:8px;padding:7px 9px;border:1px solid var(--amber-line);
                    border-radius:7px;background:var(--amber-bg);font-size:10.5px;color:var(--muted2)">
          <strong style="color:var(--text)">Registro sustitutivo · ${posEscHtml(inv.replacementDocumentNumber || '')}</strong>
          <span> — conserva únicamente el número comercial; la anulación original seguirá auditada.</span>
        </div>` : ''}
      ${inv.sourceQuoteId ? `
        <div style="margin-top:8px;padding:7px 9px;border:1px solid var(--green-line);
                    border-radius:7px;background:var(--green-bg);font-size:10.5px;color:var(--muted2)">
          <strong style="color:var(--text)">Cotización ${posEscHtml(inv.sourceQuoteNumber || '#' + inv.sourceQuoteId)} cargada</strong>
          <span> — puedes modificarla con las herramientas del POS; se eliminará solo cuando confirmes la venta.</span>
        </div>` : ''}
      ${inv.sourceConduceId ? `
        <div style="margin-top:8px;padding:7px 9px;border:1px solid var(--green-line);
                    border-radius:7px;background:var(--green-bg);font-size:10.5px;color:var(--muted2)">
          <strong style="color:var(--text)">Conduce ${posEscHtml(inv.sourceConduceNumber || '#' + inv.sourceConduceId)} cargado</strong>
          <span> — se marcará facturado únicamente cuando confirmes esta venta.</span>
        </div>` : ''}
      ${inv.reuseNcfOfSaleId ? `
        <div class="alrt b" style="margin-top:8px;padding:7px 9px">
          <div>
            <div class="alrt-title">Registrando ${posEscHtml(inv.reuseNcfNumber || '#' + inv.reuseNcfOfSaleId)} con el mismo NCF ${posEscHtml(inv.reuseNcf)}</div>
            <div class="alrt-sub">Corrige artículos, cantidades o precios. Mismo cliente y comprobante ${posEscHtml(inv.reuseNcfType)}; conserva la fecha fiscal original.${Number(inv.reuseNcfFavor) > 0 ? ` Los ${fmt(inv.reuseNcfFavor)} anotados a favor se aplican solos si la factura es a crédito.` : ''} Limpiar cancela el registro.</div>
          </div>
        </div>` : ''}
      ${inv.substitutesSaleId ? `
        <div class="alrt a" style="margin-top:8px;padding:7px 9px">
          <div>
            <div class="alrt-title">Sustituyendo ${posEscHtml(inv.substitutesNumber || '#' + inv.substitutesSaleId)}</div>
            <div class="alrt-sub">Corrige cliente, comprobante o artículos. Al confirmar se emite una nota de crédito por toda la factura original y el dinero ya recibido pasa a esta factura${inv.substitutesMethod && inv.substitutesMethod !== 'credito' ? ` (cóbrala por ${posEscHtml(inv.substitutesMethod)})` : ''}. Limpiar cancela la sustitución.</div>
          </div>
        </div>` : ''}
      ${editingType ? `
        <div class="alrt b" style="margin-top:8px;padding:7px 9px">
          <div>
            <div class="alrt-title">Modificando ${editingType === 'cotizacion'
              ? `cotización ${posEscHtml(inv.editQuoteNumber || '#' + inv.editQuoteId)}`
              : `conduce ${posEscHtml(inv.editConduceNumber || '#' + inv.editConduceId)}`}</div>
            <div class="alrt-sub">Al guardar se actualiza el mismo documento y conserva su número. Limpiar cancela la modificación.</div>
          </div>
        </div>` : ''}
    </div>`;

  html += `<div class="cart-body">`;
  if (!inv.cart.length) {
    html += `
      <div class="cart-empty">
        <div>${svg('box')}</div>
        <p>${(inv.charges || []).length ? 'Sin artículos · solo cargos adicionales' : 'Carrito vacío'}</p>
        <span style="font-size:11px;color:var(--muted2)">
          ${(inv.charges || []).length
            ? 'Puedes cobrar así, o agregar productos del panel izquierdo'
            : 'Selecciona productos del panel izquierdo'}
        </span>
      </div>`;
  } else {
    // El artículo recién agregado se muestra de primero (arriba hacia abajo)
    // para evitar scroll innecesario. No se altera el orden real del carrito ni
    // los índices `idx` que usan los controles de cada línea: solo se invierte
    // el recorrido de renderizado.
    for (let idx = inv.cart.length - 1; idx >= 0; idx--) {
      if (!(idx in inv.cart)) continue;
      const item = inv.cart[idx];
      const offerItem = offerPlan?.ok ? offerPlan.items[idx] : null;
      const isGift = Number(item.offer_is_gift) === 1;
      html += `
        <div class="cart-item">${pulse.line(idx)}
          <div class="ci-info">
            <div class="ci-name">${posEscHtml(item.name)}${isGift ? ' · <span style="color:var(--green);font-weight:800">OFERTA</span>' : ''}</div>
            ${inv.itype === 'conduce' ? `
            <div class="ci-price" style="font-size:10px;color:var(--muted2);font-weight:600">Artículo para entrega</div>` : `
            <div class="ci-price" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <span style="font-size:10px;color:var(--muted2);font-weight:600">Precio final</span>
              ${isGift ? `<strong style="color:var(--green)">${fmt(0)}</strong><span style="font-size:10px;color:var(--muted2)">antes ${fmt(item.price)}</span>` : checkoutLocked || (DB?.settings?.pos_price_change_enabled === '0' && !['admin', 'superadmin'].includes(user?.role)) ? `<strong>${fmt(item.price)}</strong>` : `<input type="number" data-money="on" data-pos-price="on" min="0" step="0.01" value="${Number(item.price || 0).toFixed(2)}"
                style="width:92px;text-align:right;font-size:12px;font-weight:700;
                       border:1px solid var(--line);border-radius:4px;padding:2px 5px;
                       font-family:inherit;background:var(--surface)"
                onchange="posCommitPriceOnChange(${idx},this)"
                onkeydown="posCommitPriceOnEnter(event,${idx},this)"
                onclick="this.select()"/>`}
              ${item.taxable === 0 || posInvoiceTaxDisabled(inv) ? '' : `<span style="font-size:10px;color:var(--blue);font-weight:700">ITBIS incl.</span>`}
            </div>`}
            ${isGift ? `<div style="font-size:10px;color:var(--green);font-weight:700;margin-top:3px">Regalo incluido en la promoción · precio regular ${fmt(offerItem?.offer_original_amount || 0)}</div>` : ''}
            ${!isGift && Number(offerItem?.offer_absorbed_amount) > 0 ? `<div style="font-size:10px;color:var(--muted2);font-weight:700;margin-top:3px">Incluye el valor de la oferta: ${fmt(offerItem.offer_absorbed_amount)} · precio sin cambio</div>` : ''}
            ${item.resale_source?.saleId ? `
              <div style="font-size:10px;color:var(--green);font-weight:700;margin-top:3px">
                ${inv.replacesSaleId ? 'Línea de factura anulada' : 'Reventa de venta'} #${String(item.resale_source.saleId).padStart(5,'0')}
              </div>` : ''}
            ${item.quote_source?.quoteId ? `
              <div style="font-size:10px;color:var(--green);font-weight:700;margin-top:3px">
                Cotización ${posEscHtml(item.quote_source.number || '#' + item.quote_source.quoteId)}
              </div>` : ''}
            ${item.conduce_source?.conduceId ? `
              <div style="font-size:10px;color:var(--green);font-weight:700;margin-top:3px">
                Conduce ${posEscHtml(item.conduce_source.number || '#' + item.conduce_source.conduceId)}
              </div>` : ''}
          </div>
          ${checkoutLocked ? `<div class="qc"><strong>x${item.qty}</strong></div>` : `<div class="qc">
            <button class="qb" onclick="posQty(${idx},-1)">−</button>
            <input type="number" min="1" value="${item.qty}"
              style="width:42px;text-align:center;font-size:12px;font-weight:700;
                     border:1px solid var(--line);border-radius:4px;padding:2px 4px;
                     font-family:inherit;background:var(--surface)"
              oninput="posSetQty(${idx},this)"
              onblur="posCommitQty(${idx},this)"
              onkeydown="if(event.key==='Enter')this.blur()"
              onclick="this.select()"/>
            <button class="qb" onclick="posQty(${idx},1)">+</button>
          </div>`}
          ${inv.itype === 'conduce' ? '' : `<div class="ci-total">${fmt(isGift ? 0 : (item.price * item.qty))}</div>`}
          ${checkoutLocked ? '' : `<button class="qb" style="margin-left:4px;color:var(--red)"
                  onclick="posRemItem(${idx})">×</button>`}
        </div>`;
    }
  }
  // Los cargos adicionales se muestran como una línea más del carrito, igual
  // que un artículo, pero sin cantidad ni precio editable: no son inventario.
  if (['factura', 'cotizacion'].includes(inv.itype) && (inv.charges || []).length) {
    const chargeCarriesTax = inv.itype === 'factura' && !posInvoiceTaxDisabled(inv) && CFG.charges_taxable === true;
    (inv.charges || []).forEach((charge, idx) => {
      html += `
        <div class="cart-item cart-item-charge">
          <div class="ci-info">
            <div class="ci-name">${posEscHtml(charge.description)}</div>
            <div class="ci-price" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <span style="font-size:10px;color:var(--muted2);font-weight:600">Cargo adicional</span>
              ${chargeCarriesTax ? `<span style="font-size:10px;color:var(--blue);font-weight:700">ITBIS incl.</span>` : ''}
            </div>
          </div>
          <div class="ci-total">${fmt(charge.amount)}</div>
          ${checkoutLocked ? '' : `<button class="qb" style="margin-left:4px;color:var(--red)"
                  title="Quitar cargo" onclick="posRemoveCharge(${idx})">×</button>`}
        </div>`;
    });
  }
  html += `</div>`;

  if (inv.itype === 'conduce') {
    html += `
      <div class="cart-foot">
        <div class="alrt b" style="margin-bottom:10px;padding:9px 11px">
          <div>
            <div class="alrt-title">Documento no fiscal</div>
            <div class="alrt-sub">Guarda la entrega en Conduces. No cobra, no genera impuestos y no mueve inventario.</div>
          </div>
        </div>
        <div style="border-top:1px solid var(--line2);padding-top:7px;margin:4px 0 10px">
          ${(inv.charges || []).map((charge, idx) => `
            <div class="tr" style="font-size:11px">
              <span>${posEscHtml(charge.description)}
                <button class="btn btn-ghost btn-sm" style="padding:0 4px;color:var(--red)" onclick="posRemoveCharge(${idx})">×</button>
              </span><strong>${fmt(charge.amount)}</strong>
            </div>`).join('')}
          <button class="btn btn-out btn-fw btn-sm" style="margin-top:5px" onclick="openPosChargeModal()">
            ${svg('plus')} Cargos adicionales
          </button>
          ${(inv.charges || []).length ? `<div class="tr" style="margin-top:6px"><span>Total cargos</span><strong>${fmt(chargesTotal)}</strong></div>` : ''}
        </div>
        <button class="btn btn-green btn-fw btn-lg" id="pos-conduce-btn"
                style="font-size:14px;opacity:${inv.cart.length ? '1' : '.4'}"
                ${inv.cart.length && !inv.conduceSubmitting ? '' : 'disabled'}
                onclick="posCreateConduceFromCart()">
          ${inv.conduceSubmitting ? `${svg('clock')} Guardando...` : `${svg('pkg')} ${inv.editConduceId ? 'Guardar cambios del conduce' : 'Generar conduce'}`}
        </button>
      </div>`;
    wrap.innerHTML = html;
    return;
  }

  html += `
    <div class="cart-foot">
      ${checkoutLocked ? `
      <div class="tr" style="margin-bottom:8px"><span>Origen</span><strong>${posEscHtml(inv.checkoutOrderNumber || 'Orden de despacho')}</strong></div>
      <div style="font-size:10px;color:var(--green);margin-bottom:7px">Caja puede aplicar un descuento autorizado y cargos adicionales antes de cobrar.</div>
      ` : ''}
      <div class="flex" style="margin-bottom:8px;gap:6px;align-items:center">
        <span style="font-size:11px;color:var(--muted);flex:1">Descuento</span>
        <select class="inp" style="width:58px;padding:4px;font-size:12px"
                onchange="posDiscMode(this.value)" title="Tipo de descuento">
          <option value="pct" ${(inv.discMode || 'pct') !== 'amt' ? 'selected' : ''}>%</option>
          <option value="amt" ${inv.discMode === 'amt' ? 'selected' : ''}>RD$</option>
        </select>
        <input type="text" data-uppercase="off" data-money="off" pattern="[0-9.,]*"
               value="${inv.discMode === 'amt' ? (inv.discAmtInput || 0) : (inv.disc || 0)}"
               id="pos-discount-input" inputmode="decimal" autocomplete="off"
               class="inp" style="width:72px;padding:4px 7px;font-size:12px;text-align:right"
               onfocus="this.select()"
               ${inv.discMode === 'amt'
                 ? 'onchange="posDiscConPin(this, this.value)"'
                 : 'oninput="posDiscConPin(this, this.value)"'}/>
      </div>
      ${['factura', 'cotizacion'].includes(inv.itype) ? `
      <div style="border-top:1px solid var(--line2);padding-top:7px;margin-top:4px">
        <button class="btn btn-out btn-sm btn-fw" id="pos-add-charge-btn" type="button" onclick="openPosChargeModal()"
                style="margin:3px 0 7px">${svg('plus')} Cargos adicionales</button>
      </div>` : ''}
      ${inv.itype === 'factura' && CFG.invoiceTaxToggleEnabled ? `
        <button class="btn btn-out btn-sm btn-fw" id="pos-invoice-tax-btn" type="button"
                role="switch" aria-checked="${!posInvoiceTaxDisabled(inv)}" onclick="posToggleInvoiceTax()"
                style="margin:3px 0 7px;${posInvoiceTaxDisabled(inv) ? 'color:var(--red);border-color:var(--red)' : ''}">
          ITBIS ${posInvoiceTaxDisabled(inv) ? 'apagado' : 'encendido'} · Solo esta factura
        </button>
        ${posInvoiceTaxDisabled(inv) ? '<div style="font-size:10px;color:var(--muted2);margin-bottom:7px">ITBIS en cero. Los precios y el total se mantienen.</div>' : ''}
      ` : ''}
      <div class="tr" id="pos-gross-row" style="${disc > 0 ? '' : 'display:none'}">
        <span>Subtotal (ITBIS incl.)</span><span id="pos-gross-value">${fmt(grossSubtotal)}</span>
      </div>
      <div class="tr" id="pos-discount-row" style="${disc > 0 ? '' : 'display:none'}">
        <span>Descuento</span><span id="pos-discount-value">−${fmt(discAmt)}</span>
      </div>
      <div class="tr"><span>Subtotal sin ITBIS</span><span id="pos-subtotal-value">${fmt(subtotal)}</span></div>
      ${inv.itype === 'factura' && (itbis > 0 || posInvoiceTaxDisabled(inv))
        ? `<div class="tr"><span>${posInvoiceTaxDisabled(inv) ? 'ITBIS apagado' : `ITBIS (${CFG.itbis}%)`}</span><span id="pos-itbis-value">${fmt(itbis)}</span></div>` : ''}
      <div class="tr grand">${pulse.total()}<span>TOTAL</span><span id="pos-total-value">${fmt(total)}</span></div>
      <div style="margin-top:7px">
        <button class="btn btn-ghost btn-sm btn-fw" type="button" onclick="posToggleUsd()">
          ${inv.displayCurrency === 'USD' ? 'Mostrar total en pesos' : 'Convertir total a dólares'}
        </button>
        ${inv.displayCurrency === 'USD' ? `
          <div style="display:grid;grid-template-columns:1fr 88px;gap:7px;align-items:center;margin-top:6px;padding:7px 9px;background:var(--blue-bg);border:1px solid var(--blue-line);border-radius:7px">
            <div>
              <div style="font-size:10px;color:var(--muted)">Equivalente</div>
              <strong id="pos-usd-total">${_cbrMoney(total / (Number(inv.displayExchangeRate) || 1), 'USD')}</strong>
            </div>
            <div>
              <label style="display:block;font-size:9px;color:var(--muted)">Tasa venta</label>
              <input class="inp" type="number" min="20" max="500" step="0.01"
                     value="${Number(inv.displayExchangeRate || 0) || ''}"
                     oninput="posSetUsdRate(this.value)" style="padding:4px 6px;text-align:right"/>
            </div>
          </div>` : ''}
      </div>
      ${!checkoutLocked && inv.itype === 'factura' && preventaCanAccess() ? `<button class="btn btn-out btn-fw" id="pos-send-checkout-btn"
              style="margin-top:12px;font-size:12px;opacity:${inv.cart.length ? '1' : '.4'}"
              ${inv.cart.length ? '' : 'disabled'} onclick="openCheckoutSendModal(invoices[activeInvoice])">
        ${svg('send')} Enviar a caja
      </button>` : ''}
      <button class="btn btn-green btn-fw btn-lg" id="pos-charge-btn"
              style="margin-top:12px;font-size:14px;opacity:${posTieneQueCobrar(inv) ? '1' : '.4'}"
              ${posTieneQueCobrar(inv) ? '' : 'disabled'}
              onclick="openCobroModal(invoices[activeInvoice])">
        ${inv.itype === 'cotizacion'
          ? `${svg('receipt')} Cotizar ${fmt(total)}`
          : `${svg('cash')} ${checkoutLocked ? `Cobrar ${posEscHtml(inv.checkoutOrderNumber || '')}` : `Cobrar ${fmt(total)}`}`}
      </button>
    </div>`;

  wrap.innerHTML = html;
}
