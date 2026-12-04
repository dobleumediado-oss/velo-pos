// ══════════════════════════════════════════════
// ventas.js — Historial de Ventas via IPC
//            · Filtros por fecha y método
//            · Anulación controlada (solo admin)
//            · Devoluciones
//            · Envío e-CF (MSeller)
// ══════════════════════════════════════════════

let ventasSearch = '';
let ventasRange  = 'today';
// Rango libre "Personalizado" (desde/hasta). Vacíos significan sin límite por
// ese lado; la consulta valida el formato y descarta lo que no sea AAAA-MM-DD.
let ventasDateFrom = '';
let ventasDateTo   = '';
let ventasPay    = '';
let ventasTab    = 'facturas'; // 'facturas' | 'cotizaciones' | 'abonos'
let ventasPage   = 1;
let ventasTotal  = 0;
const VENTAS_PAGE_SIZE = 100;

function ventasRound2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function ventasTaxPct(item, fallback = CFG?.itbis ?? 18) {
  const n = parseFloat(item?.tax_pct ?? fallback ?? 18);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 18;
}

function ventasTaxable(item) {
  return item?.taxable !== 0 && item?.taxable !== false && item?.taxable !== '0';
}

function ventasCalcIncludedTotals(items, { type = 'factura', discPct = 0 } = {}) {
  const disc = Math.min(100, Math.max(0, parseFloat(discPct) || 0));
  const grossSubtotal = ventasRound2((items || []).reduce((a, i) => a + ((Number(i.unit_price || i.price) || 0) * (Number(i.qty) || 0)), 0));
  const discAmt = ventasRound2(grossSubtotal * (disc / 100));
  const total = ventasRound2(grossSubtotal - discAmt);
  const factor = 1 - (disc / 100);
  let taxAcc = 0;
  (items || []).forEach(item => {
    if (type !== 'factura' || !ventasTaxable(item)) return;
    const pct = ventasTaxPct(item);
    if (pct <= 0) return;
    const line = ((Number(item.unit_price || item.price) || 0) * (Number(item.qty) || 0)) * factor;
    taxAcc += line - (line / (1 + (pct / 100)));
  });
  const taxAmt = type === 'factura' ? ventasRound2(taxAcc) : 0;
  const subtotal = ventasRound2(total - taxAmt);
  return { subtotal, grossSubtotal, discAmt, taxAmt, total };
}

function ventasEsc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function ventasIsTraditionalNcf(value) {
  return /^B(?:01|02|03|04|14|15|16|17)\d{8}$/.test(String(value || '').trim().toUpperCase());
}

function ventasLooksLikeMalformedTraditionalNcf(value) {
  const ncf = String(value || '').trim().toUpperCase();
  return ncf.startsWith('B') && !ventasIsTraditionalNcf(ncf);
}

function ventasIsElectronicNcf(value) {
  return /^E(?:31|32|33|34|41|43|44|45|46|47)\d{10}$/.test(String(value || '').trim().toUpperCase());
}

// Filtro de período que va a la base: el rango elegido y, si es personalizado,
// sus fechas. Todas las consultas de Ventas pasan por aquí para no quedarse con
// un rango a medias tras cualquier acción.
// ITBIS de una venta, con la misma regla que la fila y el detalle: si la
// factura importada no lo trae en cabecera, se extrae del total.
function ventasItbisDe(sale) {
  let tax = Number(sale?.tax_amt || sale?.itbis || 0);
  // Solo una factura IMPORTADA puede venir sin ITBIS en cabecera; una factura de
  // VELO con ITBIS 0 es exenta de verdad y no se le inventa un impuesto.
  if (!tax && String(sale?.type || 'factura') === 'factura'
      && String(sale?.import_source || '').trim()
      && Number(sale?.tax_pct) > 0 && Number(sale?.total) > 0) {
    tax = ventasRound2(Number(sale.total) - Number(sale.total) / (1 + Number(sale.tax_pct) / 100));
  }
  return tax;
}

// PENDIENTE o PAGADA con la misma regla que el detalle de la factura: queda
// pendiente lo que el cliente todavía debe de ese documento. Una cotización no
// tiene estado de pago.
function ventasEstadoPago(sale, total) {
  const tipo = String(sale?.type || sale?.itype || 'factura').toLowerCase();
  if (tipo === 'cotizacion') return null;
  const neto = Number(total != null ? total : (sale?.total || 0));
  const pendiente = sale?.balance_after_payment != null
    ? Number(sale.balance_after_payment)
    : Math.max(0, neto - Number(sale?.payment_amount || 0));
  const pagada = !(pendiente > 0.009);
  return { pagada, pendiente: Math.max(0, pendiente), label: pagada ? 'PAGADA' : 'PENDIENTE' };
}

function ventasRangeFilters(range = ventasRange) {
  return range === 'custom'
    ? { range, dateFrom: ventasDateFrom || null, dateTo: ventasDateTo || null }
    : { range };
}

function ventasRefreshAfterMutation({
  range = ventasRange, view = 'sales', products = false,
  customers = false, payments = false, onDone = null,
} = {}) {
  // Se recargaban 1,000 ventas aunque la pantalla muestre 100: DB.sales era una
  // colección compartida y nadie podía acotarla. Ahora Caja y el panel consultan
  // lo suyo, así que aquí basta con la página que el usuario está viendo.
  const tasks = [reloadSales({
    ...ventasRangeFilters(range),
    ...(view ? { view } : {}),
    q: ventasSearch.trim(),
    limit: VENTAS_PAGE_SIZE,
    offset: Math.max(0, (ventasPage - 1) * VENTAS_PAGE_SIZE),
  })];
  if (products) tasks.push(reloadProducts());
  if (customers) tasks.push(reloadCustomers());
  if (payments && typeof reloadPayments === 'function') tasks.push(reloadPayments());
  return Promise.allSettled(tasks).then(results => {
    const failed = results.some(item => item.status === 'rejected');
    if (failed) {
      window.VeloExperience?.rememberFailure?.({
        label:'Actualizar Ventas',
        detail:'La operación fue confirmada, pero una consulta secundaria no terminó.',
        module:'ventas', retryKey:`sales-refresh:${Date.now()}`,
      });
    }
    if (typeof onDone === 'function') onDone(results);
    return { ok: !failed, results };
  }).catch(() => ({ ok: false, results: [] }));
}

// En el historial operativo conservamos la referencia corta que el personal
// ya reconoce (#2499, por ejemplo). Para documentos migrados se antepone el
// número histórico real de FAPRO; el correlativo fiscal/documental de Velo se
// muestra como identidad secundaria, nunca se pierde.
function ventasHistoryReference(sale) {
  if (!sale) return '';
  const imported = !!String(sale.import_source || '').trim();
  if (imported) {
    const historicalFmt = String(sale.numero_factura_fmt || '').trim();
    if (historicalFmt) return `#${historicalFmt}`;
    if (sale.numero_factura != null && sale.numero_factura !== '') {
      return `#${String(sale.numero_factura).padStart(8, '0')}`;
    }
    if (sale.old_id_factura != null && sale.old_id_factura !== '') {
      return `#${sale.old_id_factura}`;
    }
  }
  if (
    sale.document_kind === 'factura_historica' ||
    (
      sale.numero_factura_fmt &&
      /^\d+$/.test(String(sale.document_number_fmt || sale.numero_factura_fmt).trim())
    )
  ) {
    return `#${String(sale.document_number_fmt || sale.numero_factura_fmt).trim()}`;
  }
  const id = sale.id != null ? sale.id : (sale.sale_id != null ? sale.sale_id : sale.saleId);
  return `#${String(id != null ? id : '')}`;
}

function ventasOriginalHistoryReference(sale) {
  if (!sale) return '';
  return ventasHistoryReference({
    id: sale.original_sale_id,
    document_kind: sale.original_document_kind,
    document_number_fmt: sale.original_document_number_fmt,
    import_source: sale.original_import_source,
    numero_factura: sale.original_numero_factura,
    numero_factura_fmt: sale.original_numero_factura_fmt,
    old_id_factura: sale.original_old_id_factura,
  });
}

function ventasImportSourceLabel(source) {
  const normalized = String(source || '').trim().toLowerCase();
  if (normalized === 'equiparts_bak') return 'Importada de FAPRO';
  return normalized ? 'Documento importado' : '';
}

function ventasLoadResaleCart() {
  try {
    const raw = sessionStorage.getItem('vp_resale_cart');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

let ventasResaleCart = ventasLoadResaleCart();

function ventasSaveResaleCart() {
  try { sessionStorage.setItem('vp_resale_cart', JSON.stringify(ventasResaleCart)); } catch {}
}

function ventasFindResaleProduct(item) {
  const pid = Number(item?.product_id || item?.pid || 0);
  if (pid) {
    const direct = DB.products.find(p => Number(p.id) === pid && p.active !== 0);
    if (direct) return direct;
  }
  const code = String(item?.product_code || item?.code || '').trim().toLowerCase();
  if (code) {
    return DB.products.find(p => p.active !== 0 && String(p.code || '').trim().toLowerCase() === code) || null;
  }
  return null;
}

function ventasResaleProductQty(productId, exceptUid = '') {
  return ventasResaleCart.reduce((sum, item) => {
    if (item.uid === exceptUid) return sum;
    return Number(item.product_id) === Number(productId) ? sum + (Number(item.qty) || 0) : sum;
  }, 0);
}

function ventasResaleLineKey(saleId, item, idx, productId, price) {
  return [saleId, item?.id || idx, productId, ventasRound2(price)].join(':');
}

function ventasLineFinalUnitPrice(item, sale) {
  const fiscal = ventasLineFiscal(item, sale || {});
  const qty = Math.max(1, Number(fiscal.qty || item?.qty) || 1);
  const gross = Number(fiscal.gross);
  if (Number.isFinite(gross) && gross > 0) return ventasRound2(gross / qty);
  return ventasRound2(Number(item?.unit_price ?? item?.price) || 0);
}

function ventasSameResaleCustomer() {
  const keyed = ventasResaleCart
    .map(i => {
      const id = Number(i.customer_id || 0);
      const name = String(i.customer_name || '').trim().toLowerCase();
      const rnc = String(i.customer_rnc || '').replace(/\D/g, '');
      if (id && id !== 1) return `id:${id}`;
      if (name || rnc) return `cf:${name}|${rnc}`;
      return '';
    })
    .filter(Boolean);
  const keys = [...new Set(keyed)];
  if (keys.length !== 1) return null;
  const first = ventasResaleCart.find(i => {
    const id = Number(i.customer_id || 0);
    const name = String(i.customer_name || '').trim().toLowerCase();
    const rnc = String(i.customer_rnc || '').replace(/\D/g, '');
    const key = id && id !== 1 ? `id:${id}` : (name || rnc ? `cf:${name}|${rnc}` : '');
    return key === keys[0];
  });
  return {
    id: first.customer_id || 1,
    name: first.customer_name || '',
    rnc: first.customer_rnc || '',
  };
}

function renderVentasResaleCart() {
  const pageEl = document.getElementById('page');
  document.getElementById('ventas-resale-cart')?.remove();
  if (!pageEl || (typeof page !== 'undefined' && page !== 'ventas') || !ventasResaleCart.length) return;

  const totalQty = ventasResaleCart.reduce((a, i) => a + (Number(i.qty) || 0), 0);
  const total = ventasRound2(ventasResaleCart.reduce((a, i) => a + ((Number(i.unit_price) || 0) * (Number(i.qty) || 0)), 0));
  const box = document.createElement('div');
  box.id = 'ventas-resale-cart';
  box.style.cssText = [
    'position:fixed', 'right:22px', 'bottom:22px', 'z-index:500',
    'width:min(390px,calc(100vw - 44px))', 'background:var(--surface)',
    'border:1px solid var(--line)', 'border-radius:10px', 'box-shadow:0 14px 42px #0003',
    'overflow:hidden'
  ].join(';');
  box.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--line);background:var(--surface2)">
      <div style="width:30px;height:30px;border-radius:8px;background:var(--green-bg);color:var(--green);display:flex;align-items:center;justify-content:center">${svg('return')}</div>
      <div style="flex:1;min-width:0">
        <div style="font-weight:800;font-size:13px">Carrito de reventa</div>
        <div style="font-size:11px;color:var(--muted2)">${totalQty} artículo${totalQty !== 1 ? 's' : ''} · ${fmt(total)}</div>
      </div>
      <button class="btn btn-ghost btn-sm" data-resale-action="clear" title="Vaciar">${svg('trash')}</button>
    </div>
    <div style="max-height:270px;overflow:auto;padding:8px 10px">
      ${ventasResaleCart.map(item => {
        const prod = DB.products.find(p => Number(p.id) === Number(item.product_id));
        const stock = Number(prod?.stock || 0);
        const reserved = ventasResaleProductQty(item.product_id, item.uid);
        const sourceMax = Number.parseInt(item.source_qty, 10) || Number(item.qty) || 1;
        const max = Math.max(0, Math.min(sourceMax, stock - reserved));
        const qtyValue = Math.max(1, Math.min(Number(item.qty) || 1, Math.max(1, max)));
        return `
          <div data-uid="${ventasEsc(item.uid)}" style="display:grid;grid-template-columns:1fr auto auto;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line2)">
            <div style="min-width:0">
              <div style="font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${ventasEsc(item.product_name)}</div>
              <div style="font-size:10px;color:var(--muted2)">Venta #${String(item.source_sale_id).padStart(5,'0')} · ${fmt(item.unit_price)} · stock ${stock}</div>
            </div>
            <input class="inp" data-resale-action="qty" type="number" min="1" max="${Math.max(1, max)}" value="${qtyValue}"
              style="width:58px;padding:4px 6px;text-align:center;font-size:12px" ${max <= 0 ? 'disabled' : ''}/>
            <button class="btn btn-ghost btn-sm" data-resale-action="remove" style="color:var(--red)" title="Quitar">×</button>
          </div>`;
      }).join('')}
    </div>
    <div style="display:flex;gap:8px;align-items:center;padding:10px 12px;border-top:1px solid var(--line);background:var(--surface)">
      <button class="btn btn-out btn-sm" data-resale-action="keep" style="flex:0 0 auto">Seguir eligiendo</button>
      <button class="btn btn-dark btn-sm" data-resale-action="send" style="flex:1">${svg('cash')} Enviar a punto de venta</button>
    </div>`;

  box.addEventListener('click', e => {
    const action = e.target.closest('[data-resale-action]')?.dataset.resaleAction;
    const row = e.target.closest('[data-uid]');
    if (action === 'remove' && row) ventasRemoveResaleItem(row.dataset.uid);
    if (action === 'clear') ventasClearResaleCart();
    if (action === 'send') ventasSendResaleToPOS();
    if (action === 'keep') toast('Abre otra venta y agrega más artículos', 'ok');
  });
  box.addEventListener('change', e => {
    if (e.target?.dataset?.resaleAction !== 'qty') return;
    const row = e.target.closest('[data-uid]');
    if (row) ventasSetResaleQty(row.dataset.uid, e.target.value);
  });
  pageEl.appendChild(box);
}

function ventasAddResaleItem(saleId, idx) {
  const cache = window._ventasDetalleCache?.[saleId];
  const item = cache?.items?.[idx];
  if (!item) { toast('No se encontró la línea de venta', 'err'); return; }
  const prod = ventasFindResaleProduct(item);
  if (!prod) { toast('Ese artículo no está vinculado a un producto activo', 'err'); return; }
  if ((Number(prod.stock) || 0) <= 0) { toast(`"${prod.name}" no tiene stock disponible`, 'w'); return; }

  const detail = cache.detail || {};
  const input = document.querySelector(`[data-resale-qty="${saleId}:${idx}"]`);
  const requested = Math.max(1, Number.parseInt(input?.value, 10) || 1);
  const soldQty = Math.max(1, Number.parseInt(item.qty, 10) || 1);
  const unitPrice = ventasLineFinalUnitPrice(item, detail);
  if (unitPrice <= 0) { toast('La línea no tiene precio de venta válido', 'err'); return; }

  const uid = ventasResaleLineKey(saleId, item, idx, prod.id, unitPrice);
  const existing = ventasResaleCart.find(x => x.uid === uid);
  const alreadyOther = ventasResaleProductQty(prod.id, uid);
  const currentQty = existing ? Number(existing.qty) || 0 : 0;
  const available = Math.max(0, (Number(prod.stock) || 0) - alreadyOther - currentQty);
  const remainingFromSource = Math.max(0, soldQty - currentQty);
  const addQty = Math.min(requested, remainingFromSource, available);
  if (addQty <= 0) { toast('No hay stock libre para agregar más de ese producto', 'w'); return; }

  const lineTaxable = (detail.type || 'factura') === 'factura' && ventasTaxable(item);
  const payload = {
    uid,
    product_id: prod.id,
    product_code: prod.code || ventasItemCode(item),
    product_name: item.product_name || item.name || prod.name,
    unit_price: unitPrice,
    qty: addQty,
    source_qty: soldQty,
    source_sale_id: saleId,
    source_item_id: item.id || idx,
    customer_id: detail.customer_id || detail.clientId || 0,
    customer_name: detail.customer_name || detail.clientName || '',
    customer_rnc: detail.customer_rnc || detail.clientCedula || '',
    taxable: lineTaxable ? 1 : 0,
    tax_pct: lineTaxable ? ventasTaxPct(item, detail.tax_pct ?? CFG.itbis ?? 18) : 0,
  };
  if (existing) existing.qty += addQty;
  else ventasResaleCart.push(payload);
  ventasSaveResaleCart();
  renderVentasResaleCart();
  toast(`✓ ${payload.product_name} agregado a reventa`);
}

function ventasSetResaleQty(uid, qtyRaw) {
  const item = ventasResaleCart.find(i => i.uid === uid);
  if (!item) return;
  const prod = DB.products.find(p => Number(p.id) === Number(item.product_id));
  const reserved = ventasResaleProductQty(item.product_id, uid);
  const sourceMax = Number.parseInt(item.source_qty, 10) || Number(item.qty) || 1;
  const max = Math.max(1, Math.min(sourceMax, (Number(prod?.stock) || 0) - reserved));
  item.qty = Math.max(1, Math.min(Number.parseInt(qtyRaw, 10) || 1, max));
  ventasSaveResaleCart();
  renderVentasResaleCart();
}

function ventasRemoveResaleItem(uid) {
  ventasResaleCart = ventasResaleCart.filter(i => i.uid !== uid);
  ventasSaveResaleCart();
  renderVentasResaleCart();
}

function ventasClearResaleCart(silent = false) {
  ventasResaleCart = [];
  ventasSaveResaleCart();
  renderVentasResaleCart();
  if (!silent) toast('Carrito de reventa vacío');
}

function ventasBuildResalePayload() {
  return {
    items: ventasResaleCart.map(i => ({ ...i })),
    customer: ventasSameResaleCustomer(),
  };
}

function ventasSendResaleToPOS() {
  if (!ventasResaleCart.length) { toast('No hay artículos para enviar', 'w'); return; }
  const payload = ventasBuildResalePayload();
  window._pendingPOSResaleCart = payload;
  document.getElementById('ventas-resale-cart')?.remove();
  if (typeof closeModal === 'function') closeModal();
  routeTo('pos');
  setTimeout(() => {
    if (
      window._pendingPOSResaleCart === payload &&
      typeof window.posLoadResaleCart === 'function' &&
      document.getElementById('cart-wrap')
    ) {
      window._pendingPOSResaleCart = null;
      window.posLoadResaleCart(payload);
    }
  }, 180);
}

window.ventasClearResaleCart = ventasClearResaleCart;
window.ventasAddResaleItem = ventasAddResaleItem;

function ventasItemCode(item) {
  const direct = item?.product_code || item?.code || item?.sku;
  if (direct) return direct;
  const prod = (DB?.products || []).find(p => p.id === item?.product_id);
  return prod?.code || '';
}

function ventasDisplayProductName(value) {
  const clean = String(value || 'Producto').trim();
  return clean
    .replace(/^["'“”]+/, '')
    .replace(/["'“”]+$/, '')
    .trim() || 'Producto';
}

function ventasLineFiscal(item, sale) {
  const qty = Number(item?.qty) || 0;
  const unit = Number(item?.unit_price ?? item?.price) || 0;
  const storedSubtotal = Number(item?.subtotal);
  const hasSnapshot =
    (item?.net_subtotal !== null && item?.net_subtotal !== undefined) ||
    (item?.tax_amt !== null && item?.tax_amt !== undefined);

  if (hasSnapshot) {
    const gross = Number.isFinite(storedSubtotal) ? storedSubtotal : ventasRound2(unit * qty);
    const tax = ventasRound2(Number(item?.tax_amt) || 0);
    const net = item?.net_subtotal !== null && item?.net_subtotal !== undefined
      ? ventasRound2(Number(item.net_subtotal) || 0)
      : ventasRound2(gross - tax);
    return {
      qty,
      unitNet: qty ? ventasRound2(net / qty) : 0,
      net,
      tax,
      gross: ventasRound2(net + tax),
    };
  }

  const disc = Math.min(100, Math.max(0, parseFloat(sale?.discount_pct || sale?.disc || 0) || 0));
  const factor = 1 - (disc / 100);
  // Línea legacy/importada sin desglose guardado: el precio es FINAL con ITBIS
  // INCLUIDO (convención del sistema y del POS viejo). El impuesto se EXTRAE del
  // precio (1,200 = 1,016.95 + 183.05) — sumarlo encima inflaría el total cobrado.
  const gross = ventasRound2((Number.isFinite(storedSubtotal) ? storedSubtotal : unit * qty) * factor);
  const isFactura = (sale?.type || 'factura') === 'factura';
  const rawPct = item?.tax_pct ?? sale?.tax_pct;
  const pct = isFactura && ventasTaxable(item)
    ? Math.max(0, Math.min(100, parseFloat(rawPct) || 0)) : 0;
  const net = pct > 0 ? ventasRound2(gross / (1 + pct / 100)) : gross;
  const tax = ventasRound2(gross - net);
  return {
    qty,
    unitNet: qty ? ventasRound2(net / qty) : unit,
    net,
    tax,
    gross,
  };
}

function renderVentas(el) {
  el.innerHTML = '';

  // Respetar tab inicial desde dashboard
  if (window._ventasTabInicial) {
    ventasTab = window._ventasTabInicial;
    delete window._ventasTabInicial;
  }

  el.appendChild(h('div', { class: 'sec-hdr mobile-module-heading' },
    h('div', null,
      h('div', { class: 'sec-title' }, 'Historial de Ventas'),
      h('div', { class: 'sec-sub' }, 'Todas las transacciones registradas')
    ),
    h('div', { class: 'flex mobile-module-actions', style: { gap: '8px' } },
      h('button', {
        class: 'btn btn-out btn-sm',
        onclick: () => guardarDocumentoExcel(exportVentasPDF, 'Historial-de-Ventas', 'Historial de ventas'),
        html: `${svg('download')} Excel`
      }),
      h('button', {
        class: 'btn btn-out btn-sm',
        onclick: exportVentasPDF,
        html: `${svg('pdf')} PDF`
      })
    )
  ));

  // ── Tabs ──────────────────────────────────────
  el.appendChild(h('div', { class: 'tabs', style: { marginBottom: '12px' } },
    h('button', {
      class: `tab ${ventasTab === 'facturas' ? 'on' : ''}`,
      onclick: () => { ventasTab = 'facturas'; ventasPage = 1; renderVentas(el); }
    }, 'Facturas / Recibos'),
    h('button', {
      class: `tab ${ventasTab === 'cotizaciones' ? 'on' : ''}`,
      onclick: () => { ventasTab = 'cotizaciones'; ventasPage = 1; renderVentas(el); }
    }, 'Cotizaciones'),
    h('button', {
      class: `tab ${ventasTab === 'abonos' ? 'on' : ''}`,
      onclick: () => { ventasTab = 'abonos'; ventasPage = 1; renderVentas(el); }
    }, 'Abonos')
  ));

  // ── Filtros ───────────────────────────────────
  el.appendChild(
    h('div', { class: 'flex mobile-module-filters', style: { marginBottom: '14px', gap: '8px', flexWrap: 'wrap' } },
      h('div', { class: 'inp-ic', style: { flex: 1, minWidth: '200px' } },
        h('div', { class: 'ic', html: svg('search') }),
        h('input', {
          class: 'inp', type: 'text',
          placeholder: 'Buscar por cliente, # factura, RNC, teléfono, producto, modelo...',
          value: ventasSearch,
          oninput: e => {
            ventasSearch = e.target.value;
            ventasPage = 1;
            clearTimeout(window._ventasSearchTimer);
            window._ventasSearchTimer = setTimeout(() => refreshVentas(el), 150);
          }
        })
      ),
      (() => {
        const sel = h('select', {
          class: 'inp', style: { width: '130px' },
          onchange: e => {
            ventasRange = e.target.value;
            ventasPage = 1;
            // Al entrar o salir de "Personalizado" aparecen o se van los dos
            // campos de fecha, así que se repinta la pantalla completa.
            if (e.target.value === 'custom' || document.getElementById('ventas-date-from')) {
              veloRepaint(() => renderVentas(document.getElementById('page')));
              return;
            }
            refreshVentas(el);
          }
        });
        [
          { v: 'today',  l: 'Hoy'          },
          { v: 'week',   l: 'Esta semana'  },
          { v: 'month',  l: 'Este mes'     },
          { v: 'all',    l: 'Todas'        },
          { v: 'custom', l: 'Personalizado' },
        ].forEach(o => {
          const op = document.createElement('option');
          op.value = o.v; op.textContent = o.l;
          op.selected = o.v === ventasRange;
          sel.appendChild(op);
        });
        return sel;
      })(),
      // Rango libre: ambos extremos incluidos y cualquiera puede quedar vacío.
      ...(ventasRange === 'custom' ? [
        h('div', { class: 'flex ventas-mobile-dates', style: { gap: '6px', alignItems: 'center' } },
          h('span', { class: 'ts' }, 'Desde'),
          h('input', {
            class: 'inp', id: 'ventas-date-from', type: 'date', style: { width: '148px' },
            value: ventasDateFrom,
            onchange: e => { ventasDateFrom = e.target.value; ventasPage = 1; refreshVentas(el); },
          }),
          h('span', { class: 'ts' }, 'hasta'),
          h('input', {
            class: 'inp', id: 'ventas-date-to', type: 'date', style: { width: '148px' },
            value: ventasDateTo,
            onchange: e => { ventasDateTo = e.target.value; ventasPage = 1; refreshVentas(el); },
          })),
      ] : []),
      ventasTab === 'facturas' ? (() => {
        const sel = h('select', {
          class: 'inp', style: { width: '130px' },
          onchange: e => { ventasPay = e.target.value; ventasPage = 1; refreshVentas(el); }
        });
        [
          { v: '',              l: 'Todos'         },
          { v: 'efectivo',      l: 'Efectivo'      },
          { v: 'tarjeta',       l: 'Tarjeta'       },
          { v: 'transferencia', l: 'Transferencia' },
          { v: 'credito',       l: 'Crédito'       },
        ].forEach(o => {
          const op = document.createElement('option');
          op.value = o.v; op.textContent = o.l;
          op.selected = o.v === ventasPay;
          sel.appendChild(op);
        });
        return sel;
      })() : null
    )
  );

  const resWrap   = h('div', { id: 'ventas-resumen' });
  const tableWrap = h('div', { id: 'ventas-table-wrap' });
  el.appendChild(resWrap);
  el.appendChild(tableWrap);
  renderVentasResaleCart();

  refreshVentas(el);
}

async function refreshVentas(el) {
  if (ventasTab === 'abonos') {
    // La pestaña de Abonos puede filtrar cualquier fecha, así que aquí sí se
    // necesita el historial completo, no la ventana reciente.
    if (typeof ensurePaymentsComplete === 'function') await ensurePaymentsComplete();
    else if (typeof reloadPayments === 'function') await reloadPayments();
    renderVentasTable();
    return;
  }
  const request = (window._ventasRefreshGeneration || 0) + 1;
  window._ventasRefreshGeneration = request;
  const filters = {
    ...ventasRangeFilters(),
    view: ventasTab === 'cotizaciones' ? 'quotes' : 'sales',
    q: ventasSearch.trim(),
    limit: VENTAS_PAGE_SIZE,
    offset: (ventasPage - 1) * VENTAS_PAGE_SIZE,
    ...(ventasTab === 'facturas' && ventasPay ? { method: ventasPay } : {}),
  };
  // La base pagina antes de unir artículos y calcular ajustes. Así “Todas” no
  // bloquea el proceso principal ni obliga al navegador a crear miles de filas.
  const [, total] = await Promise.all([
    reloadSales(filters),
    window.api.sales.count(filters),
  ]);
  if (window._ventasRefreshGeneration !== request) return;
  ventasTotal = Math.max(0, Number(total || 0));
  const lastPage = Math.max(1, Math.ceil(ventasTotal / VENTAS_PAGE_SIZE));
  if (ventasPage > lastPage) {
    ventasPage = lastPage;
    return refreshVentas(el);
  }
  renderVentasTable();
}

function ventasGoToPage(pageNumber) {
  const lastPage = Math.max(1, Math.ceil(ventasTotal / VENTAS_PAGE_SIZE));
  const next = Math.max(1, Math.min(lastPage, Number(pageNumber) || 1));
  if (next === ventasPage) return;
  ventasPage = next;
  refreshVentas(document.getElementById('page'));
}

function ventasEffectiveTotal(sale) {
  if (
    sale?.type === 'factura' &&
    sale?.correction_kind !== 'product_addition' &&
    (
      Number(sale?.adjustment_addition_total || 0) > 0.005 ||
      Number(sale?.operation_credit_total || 0) > 0.005
    )
  ) {
    return ventasOperationTotal(sale);
  }
  return Math.max(0, ventasRound2(
    Number(sale?.total || 0) - Number(sale?.adjustment_credit_total || 0)
  ));
}

function ventasOperationTotal(sale) {
  return Math.max(0, ventasRound2(
    Number(sale?.total || 0) +
    Number(sale?.adjustment_addition_total || 0) -
    Number(sale?.operation_credit_total ?? sale?.adjustment_credit_total ?? 0)
  ));
}

function ventasOperationAdjustment(sale) {
  return ventasRound2(ventasOperationTotal(sale) - Number(sale?.total || 0));
}

function ventasHasAdjustedCopy(sale) {
  return sale?.type === 'factura' &&
    sale?.correction_kind !== 'product_addition' &&
    Array.isArray(sale?.adjusted_items) &&
    (
      Number(sale?.adjustment_addition_total || 0) > 0.005 ||
      Number(sale?.operation_credit_total || 0) > 0.005
    );
}

function ventasSummaryMetrics(items) {
  const grid = h('div', { class: 'metrics mobile-summary-metrics',
    style: { gridTemplateColumns: 'repeat(4,1fr)', marginBottom: '16px' } });
  // Compara los indicadores de las barras entre sí, con sus valores visibles.
  const scale = Math.max(...items
    .filter(item => item.place === 'bar')
    .map(item => Math.abs(item.value))) || 1;
  items.forEach(item => {
    const metric = h('div', { class: `metric mobile-summary-${item.place}` },
      h('div', { class: 'met-top' },
        h('div', { class: `met-icon ${item.color}`, html: svg(item.icon) })
      ),
      h('div', { class: 'met-label' }, item.label),
      h('div', { class: 'met-val' }, item.money ? fmt(item.value) : String(item.value))
    );
    if (item.place === 'bar') {
      metric.style.setProperty('--mobile-bar-size', `${Math.abs(item.value) / scale * 100}%`);
    }
    grid.appendChild(metric);
  });
  return grid;
}

function renderVentasTable() {
  const resWrap   = document.getElementById('ventas-resumen');
  const tableWrap = document.getElementById('ventas-table-wrap');
  if (!tableWrap) return;
  if (ventasTab === 'abonos') {
    renderVentasAbonos(resWrap, tableWrap);
    return;
  }

  const q = ventasSearch.trim();
  const qNorm   = searchNorm(q);
  const qDigits = digitsOf(q);
  const esCotizTab = ventasTab === 'cotizaciones';

  let sales = DB.sales.filter(s => {
    const method = s.payment_method || s.pay || '';
    const name   = s.customer_name  || s.clientName || '';
    const rnc    = s.customer_rnc   || s.clientCedula || '';

    // Filtrar por tab
    if (esCotizTab) {
      if (s.type !== 'cotizacion') return false;
      if (s.status === 'cancelled') return false;
    } else {
      if (s.type === 'cotizacion') return false;
      if (s.type === 'devolucion') return false;
      // La factura original permanece visible aun con devolución total; solo una
      // anulación la retira del historial operativo de Ventas.
      if (!['completed','returned'].includes(s.status)) return false;
    }

    // Filtro de método (solo facturas)
    const matchPay = esCotizTab || !ventasPay || method === ventasPay;

    // Búsqueda extendida: #, cliente, RNC, teléfono, producto (código/nombre/modelo)
    const matchQ = !qNorm ||
      String(s.id).includes(q) ||
      matchText(facturaLabel(s), qNorm) ||
      matchText(ventasHistoryReference(s), qNorm) ||
      matchText(facturaLabelOriginal(s), qNorm) ||
      matchText(ventasOriginalHistoryReference(s), qNorm) ||
      matchText(name, qNorm) ||
      matchText(rnc, qNorm) ||
      matchText(s.customer_contact_name, qNorm) ||
      matchText(s.customer_contact_role, qNorm) ||
      matchDigits(s.customer_contact_phone, qDigits) ||
      matchDigits(rnc, qDigits) ||
      // Teléfono del cliente — solo si la búsqueda trae dígitos (anti falso positivo)
      (() => {
        const cli = DB.customers.find(c => c.id === (s.customer_id || s.clientId));
        return cli && matchDigits(cli.phone, qDigits);
      })() ||
      // Nombre, código o modelo del producto en los items.
      // getAll() entrega items_summary (string "Prod x2 | Otro x1") cuando
      // items[] no está cargado; lo usamos como respaldo para no perder el match.
      (s.items && s.items.length
        ? s.items.some(i =>
            matchText(i.product_name || i.name, qNorm) ||
            matchText(i.product_code || i.code, qNorm) ||
            (() => {
              const prod = DB.products.find(p => p.id === i.product_id);
              return matchText(prod?.model, qNorm);
            })()
          )
        : matchText(s.items_summary, qNorm));

    return matchPay && matchQ;
  });

  // Resumen
  if (resWrap) {
    resWrap.innerHTML = '';
    const total = sales.reduce((a, s) => a + ventasEffectiveTotal(s), 0);

    const metItems = esCotizTab ? [
      { place: 'total', icon: 'list', color: 'p', label: 'Cotizaciones', value: sales.length },
      { place: 'featured', icon: 'dollar', color: 'g', label: 'Valor Total', value: total, money: true },
      { place: 'bar', icon: 'clock', color: 'a', label: 'Pendientes hoy',
        value: sales.filter(s => (s.sale_date||'').slice(0,10) === today()).length },
      { place: 'bar', icon: 'check', color: 'b', label: 'Convertibles',
        value: sales.filter(s => s.status !== 'cancelled').length },
    ] : [
      { place: 'total', icon: 'list', color: 'b', label: 'Documentos', value: ventasTotal },
      { place: 'featured', icon: 'dollar', color: 'g', label: 'Total neto de esta página', value: total, money: true },
      { place: 'bar', icon: 'cash', color: 'g', label: 'Efectivo neto', money: true,
        value: sales.filter(s => (s.payment_method||s.pay) === 'efectivo').reduce((a,s)=>a+ventasEffectiveTotal(s),0) },
      { place: 'bar', icon: 'card', color: 'p', label: 'Tarj/Trans neto', money: true,
        value: sales.filter(s => ['tarjeta','transferencia'].includes(s.payment_method||s.pay||'')).reduce((a,s)=>a+ventasEffectiveTotal(s),0) },
    ];

    resWrap.appendChild(ventasSummaryMetrics(metItems));
  }

  tableWrap.innerHTML = '';

  if (!sales.length) {
    tableWrap.appendChild(h('div', { class: 'empty' },
      h('div', { 'aria-hidden': 'true', html: svg('list'), style: { color: 'var(--muted2)' } }),
      h('p', null, esCotizTab ? 'Sin cotizaciones en este período' : 'Sin ventas en este período')
    ));
    return;
  }

  const card  = h('div', { class: 'card mobile-list-card' });
  const tw    = h('div', { class: 'tw' });
  const tbl   = h('table', { class: 'mobile-card-table', role: 'table' },
    h('thead', { role: 'rowgroup' },
      h('tr', { role: 'row' },
        ...['Documento','Fecha','Cliente','Método','ITBIS','Total','Estado',''].map(t =>
          h('th', { scope: 'col', 'aria-label': t ? null : 'Acciones' }, t)
        )
      )
    )
  );
  const tbody = h('tbody', { role: 'rowgroup' });

  // Mantener preparada la agrupación de cada factura con sus respaldos de
  // aumento. La vista normal solo recibe la raíz; auditoría conserva la familia.
  const operationId = row => row.correction_kind === 'product_addition' && row.original_sale_id
    ? Number(row.original_sale_id) : Number(row.id);
  const operationDates = new Map();
  sales.forEach(row => {
    const key = operationId(row);
    const date = String(row.sale_date || row.created_at || '');
    if (date > String(operationDates.get(key) || '')) operationDates.set(key, date);
  });
  [...sales].sort((a, b) => {
    const rootA = operationId(a);
    const rootB = operationId(b);
    if (rootA !== rootB) {
      return String(operationDates.get(rootB) || '').localeCompare(String(operationDates.get(rootA) || '')) ||
        rootB - rootA;
    }
    const aSupplement = a.correction_kind === 'product_addition' ? 1 : 0;
    const bSupplement = b.correction_kind === 'product_addition' ? 1 : 0;
    return aSupplement - bSupplement || Number(a.id) - Number(b.id);
  }).forEach(s => {
    const method    = s.payment_method || s.pay || '';
    const cliName   = s.customer_name  || s.clientName || 'Consumidor Final';
    const fecha     = (s.sale_date || s.date || '').split('T')[0].split(' ')[0];
    const hora      = s.created_at
      ? new Date(s.created_at).toLocaleTimeString('es-DO',
          { hour: '2-digit', minute: '2-digit' })
      : (s.time || '');
    // Legacy/importada sin ITBIS en cabecera: extraerlo del total (precio final
    // con impuesto incluido), igual que el detalle y la impresión.
    const taxAmt = ventasItbisDe(s);
    const tieneNcf  = !!(s.ncf);
    const ncfTradicional = ventasIsTraditionalNcf(s.ncf);
    const ncfTradicionalMalformado = ventasLooksLikeMalformedTraditionalNcf(s.ncf);
    const ncfElectronico = ventasIsElectronicNcf(s.ncf) || s.ecf_status === 'Aceptado';
    const ecfAction = ventasEcfAction(s);
    const ecfOk = ['Aceptado', 'Aceptado Condicional'].includes(s.ecf_status);
    const adjusted = Number(s.has_product_correction) === 1 || Number(s.has_active_return) === 1 ||
      s.correction_kind === 'product_addition';
    const isSupplement = s.correction_kind === 'product_addition' && s.original_sale_id;
    const effectiveTotal = ventasEffectiveTotal(s);
    const operationTotal = !isSupplement && adjusted ? ventasOperationTotal(s) : effectiveTotal;
    const operationAdjustment = adjusted ? ventasOperationAdjustment(s) : 0;

    // Un Bxx es un NCF tradicional, no un e-CF pendiente. Separar ambos evita
    // emitir un segundo comprobante fiscal sobre la misma venta.
    // El número del comprobante va junto a la etiqueta: la lista solo decía
    // "NCF" y había que abrir la factura para leerlo.
    const ncfNumero = tieneNcf
      ? `<span class="tm" style="font-size:10px;margin-left:4px">${ventasEsc(String(s.ncf).trim().toUpperCase())}</span>`
      : '';
    const ecfBadge = tieneNcf
      ? h('div', {
          style: { fontSize: '9px', marginTop: '2px' },
          html: (ncfTradicionalMalformado
            ? `<span class="badge r" style="font-size:9px;padding:1px 5px">NCF a recuperar</span>`
            : ncfTradicional
              ? `<span class="badge n" style="font-size:9px;padding:1px 5px">NCF</span>`
              : ncfElectronico && ecfOk
                ? `<span class="badge g" style="font-size:9px;padding:1px 5px">e-CF ✓</span>`
                : `<span class="badge n" style="font-size:9px;padding:1px 5px">e-CF</span>`) + ncfNumero
        })
      : null;

    tbody.appendChild(
      h('tr', { role: 'row', class: isSupplement ? 'sale-supplement-row' : adjusted ? 'sale-operation-row' : '' },
        h('td', { role: 'cell', class: 'mobile-card-title' },
          h('span', { class: 'tm', style: { fontSize: '12px' } }, ventasHistoryReference(s)),
          h('div', { class: 'sale-document-identity' },
            s.import_source
              ? ventasImportSourceLabel(s.import_source)
              : s.document_kind === 'factura_historica'
                ? 'Numeración histórica continuada'
                : (s.document_number_fmt ? `Velo · ${s.document_number_fmt}` : 'Velo')),
          h('div', { style: { fontSize: '10px', color: 'var(--muted2)' } },
            isSupplement
              ? `Aumento vinculado a ${ventasOriginalHistoryReference(s)}`
              : s.type === 'factura' ? (s.import_source ? 'Factura histórica' : 'Factura original') : s.type),
          adjusted
            ? h('div', {
                style: { marginTop: '3px' },
                html: `<span class="badge a" style="font-size:9px;padding:1px 5px">${
                  s.status === 'returned' ? 'Devuelta total' :
                  s.correction_kind === 'product_addition' ? 'Aumento vinculado' : 'Ajustada'
                }</span>`
              })
            : null,
          ecfBadge
        ),
        h('td', { role: 'cell', 'data-label': 'Fecha' },
          h('div', { style: { fontSize: '12px', fontWeight: 500 } }, fdate(fecha)),
          h('div', { class: 'ts' }, hora)
        ),
        h('td', { role: 'cell', 'data-label': 'Cliente' },
          h('div', { class: 'tb' }, cliName),
          h('div', { class: 'ts' }, s.cajero || ''),
          s.salesperson_name
            ? h('div', { class: 'ts', style: { color: 'var(--green)' } },
                `Vendedor: ${s.salesperson_code ? s.salesperson_code + ' · ' : ''}${s.salesperson_name}`)
            : null,
          // Badges de modelos únicos en esta venta
          (() => {
            const models = [...new Set(
              (s.items||[]).map(i => {
                const p = DB.products.find(x => x.id === i.product_id);
                return p?.model || '';
              }).filter(Boolean)
            )];
            if (!models.length) return null;
            const wrap = h('div', { style: { display:'flex',flexWrap:'wrap',gap:'3px',marginTop:'4px' } });
            models.slice(0,3).forEach(m => {
              wrap.appendChild(h('span', {
                style: { fontSize:'10px',fontWeight:'600',color:'var(--blue)',
                         background:'var(--blue-bg,#eff6ff)',padding:'1px 6px',
                         borderRadius:'20px',display:'inline-block' }
              }, m));
            });
            if (models.length > 3) wrap.appendChild(h('span',{
              style:{fontSize:'10px',color:'var(--muted2)'}
            }, `+${models.length-3}`));
            return wrap;
          })()
        ),
        h('td', { role: 'cell', 'data-label': 'Método' },
          h('span', { class: `badge ${
            method === 'efectivo'      ? 'g' :
            method === 'tarjeta'       ? 'b' :
            method === 'transferencia' ? 'p' :
            method === 'credito'       ? 'a' : 'n'
          }` }, method),
          method === 'credito'
            ? h('div',{class:'ts',style:{marginTop:'3px'}},
                `Pagado ${fmt(s.payment_amount || 0)} · Pendiente ${fmt(s.balance_after_payment ?? operationTotal)}`)
            : null
        ),
        h('td', { role: 'cell', 'data-label': 'ITBIS', style: { fontSize: '12px', color: 'var(--muted)' } },
          taxAmt > 0 ? fmt(taxAmt) : '—'
        ),
        h('td', { role: 'cell', 'data-label': 'Total' },
          h('span', { style: { fontWeight: 700, fontSize: '14px' } }, fmt(operationTotal)),
          !isSupplement && adjusted
            ? h('div', { class: 'ts' },
                Math.abs(operationAdjustment) <= 0.005
                  ? `Sin cambio neto · antes ${fmt(s.total)}`
                  : `Ajuste neto ${operationAdjustment > 0 ? '+' : '−'}${fmt(Math.abs(operationAdjustment))} · antes ${fmt(s.total)}`)
            : isSupplement
              ? h('div', { class: 'ts' }, `Documento relacionado · ${fmt(effectiveTotal)}`)
              : null
        ),
        h('td', { role: 'cell', 'data-label': 'Estado' }, (() => {
          const estado = ventasEstadoPago(s, operationTotal);
          return estado
            ? h('span', { class: `badge ${estado.pagada ? 'g' : 'a'}`, style: { fontSize: '10px' } }, estado.label)
            : h('span', { class: 'ts' }, '—');
        })()),
        h('td', { role: 'cell', class: 'mobile-card-actions' },
          h('div', { class: 'flex', style: { gap: '3px' } },
            h('button', {
              class: 'btn btn-ghost btn-sm',
              onclick: () => openDetalleVentaModal(s),
              html: `${svg('eye')} Ver`
            }),
            h('button', {
              class: 'btn btn-ghost btn-sm',
              onclick: () => reimprimirVenta(s.id),
              html: svg('print')
            }),
            // Nunca convertir un NCF tradicional existente en un segundo e-CF.
            ecfAction
              ? h('button', {
                  class: 'btn btn-sm',
                  style: { background: '#0066cc', color: '#fff', border: 'none' },
                  title: ecfAction,
                  onclick: () => enviarEcf(s.id),
                  html: `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.5" style="flex-shrink:0"><path d="M22 2L11 13"/><path d="M22 2L15 22 11 13 2 9l20-7z"/></svg> e-CF`
                })
              : null,
            // Botón convertir cotización → venta
            (s.type === 'cotizacion' || s.itype === 'cotizacion') && s.status !== 'cancelled'
              ? h('button', {
                  class: 'btn btn-green btn-sm',
                  title: 'Convertir cotización en venta',
                  onclick: () => convertirCotizacionAVenta(s),
                  html: `${svg('check')} Convertir`
                })
              : null,
            s.status === 'completed' && s.type === 'cotizacion'
              ? h('button', {
                  class: 'btn btn-out btn-sm',
                  title: 'Modificar la cotización en el POS; conserva el mismo número',
                  onclick: () => modificarCotizacionEnPOS(s.id),
                  html: `${svg('edit')} Modificar`
                })
              : null,
            s.status === 'completed' && s.type === 'cotizacion'
              ? h('button', {
                  class: 'btn btn-ghost btn-sm',
                  style: { color: 'var(--red)' },
                  title: 'Eliminar cotización',
                  onclick: () => eliminarCotizacion(s),
                  html: `${svg('trash')} Eliminar`
                })
              : null,
            ['admin','superadmin'].includes(user?.role) &&
            s.status === 'completed' && s.type !== 'cotizacion'
              ? h('button', {
                  class: 'btn btn-ghost btn-sm',
                  style: { color: 'var(--red)' },
                  title: 'Anular venta',
                  onclick: () => openAnulacionModal(s),
                  html: `${svg('xmark')} Anular`
                })
              : null
          )
        )
      )
    );
  });

  tbl.appendChild(tbody);
  tw.appendChild(tbl);
  card.appendChild(tw);
  tableWrap.appendChild(card);
  const totalPages = Math.max(1, Math.ceil(ventasTotal / VENTAS_PAGE_SIZE));
  if (ventasTotal > VENTAS_PAGE_SIZE) {
    const first = ((ventasPage - 1) * VENTAS_PAGE_SIZE) + 1;
    const last = Math.min(ventasTotal, ventasPage * VENTAS_PAGE_SIZE);
    tableWrap.appendChild(h('div', {
      class: 'fxb ventas-mobile-pager',
      style: { marginTop:'12px', gap:'10px', flexWrap:'wrap' },
    },
      h('div', { class:'ts' }, `Mostrando ${first}–${last} de ${ventasTotal} documentos`),
      h('div', { class:'flex', style:{ gap:'6px' } },
        h('button', {
          class:'btn btn-out btn-sm',
          ...(ventasPage <= 1 ? { disabled:'disabled' } : {}),
          onclick: () => ventasGoToPage(ventasPage - 1),
        }, 'Anterior'),
        h('span', { class:'badge b' }, `Página ${ventasPage} de ${totalPages}`),
        h('button', {
          class:'btn btn-out btn-sm',
          ...(ventasPage >= totalPages ? { disabled:'disabled' } : {}),
          onclick: () => ventasGoToPage(ventasPage + 1),
        }, 'Siguiente')
      )
    ));
  }
}

function ventasPaymentInRange(payment) {
  const date = String(payment.created_at || '').slice(0, 10);
  if (!date || ventasRange === 'all') return true;
  if (ventasRange === 'custom') {
    const desde = ventasDateFrom && ventasDateTo && ventasDateFrom > ventasDateTo ? ventasDateTo : ventasDateFrom;
    const hasta = ventasDateFrom && ventasDateTo && ventasDateFrom > ventasDateTo ? ventasDateFrom : ventasDateTo;
    if (desde && date < desde) return false;
    if (hasta && date > hasta) return false;
    return true;
  }
  const todayText = today();
  if (ventasRange === 'today') return date === todayText;
  const paymentDate = new Date(`${date}T12:00:00`);
  if (ventasRange === 'week') {
    const start = new Date();
    start.setDate(start.getDate() - 7);
    return paymentDate >= start;
  }
  return ventasRange === 'month'
    ? date.slice(0, 7) === todayText.slice(0, 7)
    : true;
}

function renderVentasAbonos(resWrap, tableWrap) {
  const q = searchNorm(ventasSearch.trim());
  const payments = (DB.payments || []).filter(p => {
    // Los anulados solo existen para Auditoría; no son operaciones vigentes y
    // no deben reaparecer en Ventas por un cache antiguo del renderer.
    if (String(p.status || 'active').toLowerCase() === 'cancelled') return false;
    if (!ventasPaymentInRange(p)) return false;
    if (!q) return true;
    return [
      reciboLabel(p), p.customer_name, p.customer_rnc, p.note, p.method,
      p.sale_document_number_fmt, p.sale_numero_factura_fmt,
      ...paymentAllocationsOf(p).flatMap(row => [
        paymentAllocationLabel(row), row.ncf,
      ]),
    ].some(value => matchText(value, q));
  });
  const activePayments = payments;
  const total = activePayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const cash = activePayments.filter(p => (p.method || 'efectivo') === 'efectivo')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
  if (resWrap) {
    resWrap.innerHTML = '';
    resWrap.appendChild(ventasSummaryMetrics([
      { place: 'total', icon: 'list', color: 'b', label: 'Abonos vigentes', value: activePayments.length },
      { place: 'featured', icon: 'dollar', color: 'g', label: 'Total recibido', value: total, money: true },
      { place: 'bar', icon: 'cash', color: 'g', label: 'En efectivo', value: cash, money: true },
      { place: 'bar', icon: 'card', color: 'p', label: 'Otros métodos', value: total-cash, money: true },
    ]));
  }
  tableWrap.innerHTML = '';
  if (!payments.length) {
    tableWrap.appendChild(h('div',{class:'empty'},h('p',null,'Sin abonos en este período')));
    return;
  }
  const rows = payments.map(p => {
    const invoice = paymentInvoiceSummary(p);
    const cancelled = false;
    const imported = isImportedRecord(p);
    const canCancel = !cancelled && !imported && (
      window.VeloExperience?.can?.('cancel_payment', 'admin,superadmin')
      ?? ['admin','superadmin'].includes(user?.role)
    );
    return h('tr',{role:'row',style:cancelled?{opacity:'.72',background:'var(--surface2)'}:null},
      h('td',{role:'cell',class:'tm mobile-card-title'},reciboLabel(p)),
      h('td',{role:'cell','data-label':'Fecha'},fdate(String(p.created_at||'').slice(0,10))),
      h('td',{role:'cell','data-label':'Cliente'},h('div',{class:'tb'},p.customer_name||'Cliente'),h('div',{class:'ts'},p.customer_rnc||'')),
      h('td',{role:'cell','data-label':'Factura',class:'tm'},invoice),
      h('td',{role:'cell','data-label':'Método'},h('span',{class:`badge ${(p.method||'')==='efectivo'?'g':'b'}`},p.method||'efectivo')),
      h('td',{role:'cell','data-label':'Estado'},h('span',{class:`badge ${cancelled?'r':'g'}`},cancelled?'Anulado':'Vigente')),
      h('td',{role:'cell','data-label':'Monto',style:{fontWeight:800,color:cancelled?'var(--muted2)':'var(--green)',textDecoration:cancelled?'line-through':'none'}},fmt(p.amount)),
      h('td',{role:'cell',class:'mobile-card-actions'},h('div',{class:'flex',style:{gap:'3px'}},
        h('button',{class:'btn btn-ghost btn-sm',onclick:()=>openAbonoDetalleModal(p),html:`${svg('eye')} Ver`}),
        h('button',{class:'btn btn-ghost btn-sm',onclick:()=>reimprimirAbono(p.id),title:cancelled?'Reimprimir comprobante anulado':'Reimprimir',html:svg('print')}),
        canCancel
          ? h('button',{
              class:'btn btn-ghost btn-sm',
              style:{color:'var(--red)'},
              onclick:()=>openAnularAbonoModal(p),
              html:`${svg('xmark')} Anular`
            })
          : null
      )));
  });
  const table = h('table',{class:'mobile-card-table',role:'table'},
    h('thead',{role:'rowgroup'},h('tr',{role:'row'},
      ...['Recibo','Fecha','Cliente','Factura','Método','Estado','Monto',''].map(x =>
        h('th',{scope:'col','aria-label':x ? null : 'Acciones'},x)))),
    h('tbody',{role:'rowgroup'},...rows));
  tableWrap.appendChild(h('div',{class:'card mobile-list-card'},h('div',{class:'tw'},table)));
}

function openAnularAbonoModal(paymentOrId) {
  const p = typeof paymentOrId === 'object'
    ? paymentOrId
    : (DB.payments || []).find(row => Number(row.id) === Number(paymentOrId));
  if (!p) { toast('Abono no encontrado', 'err'); return; }
  const canCancel = window.VeloExperience?.can?.('cancel_payment', 'admin,superadmin')
    ?? ['admin','superadmin'].includes(user?.role);
  if (!canCancel) {
    toast('No tienes permiso para anular abonos', 'err');
    return;
  }
  if (String(p.status || 'active').toLowerCase() === 'cancelled') {
    toast('Este abono ya fue anulado', 'w');
    return;
  }
  const method = String(p.method || 'efectivo').toLowerCase();
  const requiresCash = !['credito','descuento'].includes(method);
  openModal(`
    <div class="modal-title">Anular abono ${ventasEsc(reciboLabel(p))}</div>
    <div class="modal-sub">Desaparecerá de Ventas, Caja, CxC y Contabilidad; la trazabilidad quedará únicamente en Auditoría.</div>
    <div class="card" style="margin-top:14px;background:var(--surface2)">
      <div class="g2">
        <div><div class="ts">Cliente</div><strong>${ventasEsc(p.customer_name || 'Cliente')}</strong></div>
        <div><div class="ts">Monto a restaurar</div><strong style="color:var(--red)">${fmt(p.amount)}</strong></div>
        <div><div class="ts">Aplicado a</div><strong>${ventasEsc(paymentInvoiceSummary(p))}</strong></div>
        <div><div class="ts">Método</div><strong style="text-transform:capitalize">${ventasEsc(method)}</strong></div>
      </div>
    </div>
    <div style="margin-top:14px;padding:11px 13px;border:1px solid #fecaca;background:#fff7f7;border-radius:10px;font-size:12px;line-height:1.5">
      <strong>¿Qué hará Velo?</strong><br>
      Restaurará ${fmt(p.amount)} al balance del cliente, reabrirá el saldo de las facturas abonadas
      y retirará el asiento de los libros vigentes.
      ${requiresCash
        ? ' La devolución quedará registrada en la caja abierta de esta terminal.'
        : ''}
    </div>
    ${requiresCash && !cajaOpen
      ? `<div style="margin-top:10px;color:var(--red);font-size:12px;font-weight:700">
          Debes abrir la caja antes de confirmar la anulación.
        </div>`
      : ''}
    <label class="lbl" for="ventas-void-payment-reason" style="margin-top:15px">
      Motivo de la anulación *
    </label>
    <textarea id="ventas-void-payment-reason" class="inp" rows="3"
      maxlength="300" placeholder="Ej.: El abono fue registrado con un monto incorrecto"></textarea>
    <label style="display:flex;align-items:flex-start;gap:9px;margin-top:12px;padding:10px 12px;
                  border:1px solid var(--line);border-radius:9px;cursor:pointer;background:var(--surface2)">
      <input id="ventas-reenter-payment" type="checkbox" style="margin-top:2px">
      <span>
        <strong style="font-size:12px">Anular y abrir un nuevo abono para corregirlo</strong>
        <span class="ts" style="display:block;margin-top:2px">
          No se registra automáticamente: abrirá el formulario con los datos precargados para revisarlos y confirmarlos.
        </span>
      </span>
    </label>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Conservar abono</button>
      <button class="btn btn-red" id="ventas-confirm-payment-void"
        onclick="confirmarAnulacionAbono(${Number(p.id)})"
        ${requiresCash && !cajaOpen ? 'disabled' : ''}>
        ${svg('xmark')} Confirmar anulación
      </button>
    </div>
  `, 'ventas-mobile-modal');
  setTimeout(() => document.getElementById('ventas-void-payment-reason')?.focus(), 60);
}

function ventasAwaitPaymentAction(operation, timeoutMs = 12000) {
  const testTimeout = Number(window.__VELO_TEST_PAYMENT_TIMEOUT_MS || 0);
  const effectiveTimeout = testTimeout > 0 ? testTimeout : timeoutMs;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const error = new Error('PAYMENT_ACTION_TIMEOUT');
      error.offline = true;
      reject(error);
    }, effectiveTimeout);
    Promise.resolve(operation).then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); }
    );
  });
}

async function ventasCancelPaymentWithRecovery(request) {
  try {
    return await ventasAwaitPaymentAction(window.api.customers.cancelPayment(request));
  } catch (originalError) {
    if (!window.api.customers.getPaymentStatus) throw originalError;
    try {
      const status = await ventasAwaitPaymentAction(
        window.api.customers.getPaymentStatus({
          id: request.id,
          requestUserId: request.requestUserId,
        }),
        3000
      );
      if (status?.ok && status?.found && status.status === 'cancelled') {
        return { ok: true, recovered: true, ...status };
      }
    } catch {}
    throw originalError;
  }
}

async function ventasCreateSaleWithRecovery(saleData, requestUserId) {
  const request = { saleData, requestUserId };
  try {
    return await ventasAwaitPaymentAction(window.api.sales.create(request));
  } catch (originalError) {
    try {
      const recovered = await ventasAwaitPaymentAction(
        window.api.sales.getByOperation(request), 3000
      );
      if (recovered?.ok && recovered?.found) return { ...recovered, recovered: true };
    } catch {}
    throw originalError;
  }
}

async function confirmarAnulacionAbono(paymentId) {
  if (window._paymentVoidSubmitting) return;
  const originalPayment = (DB.payments || []).find(
    payment => Number(payment.id) === Number(paymentId)
  );
  const registerAgain = !!document.getElementById('ventas-reenter-payment')?.checked;
  const correctionPrefill = registerAgain && originalPayment ? {
    replacesPaymentId: Number(originalPayment.id),
    sourceReceipt: reciboLabel(originalPayment),
    amount: Number(originalPayment.amount || 0),
    method: originalPayment.method || 'efectivo',
    note: originalPayment.note === 'Abono' ? '' : (originalPayment.note || ''),
    contactId: Number(originalPayment.customer_contact_id) || null,
    financialAccountId: Number(originalPayment.financial_account_id) || null,
    exchangeRate: Number(originalPayment.exchange_rate) || 1,
    allocations: paymentAllocationsOf(originalPayment).map(row => ({
      saleId: Number(row.sale_id),
      amount: Number(row.amount || 0),
    })),
  } : null;
  const reason = String(document.getElementById('ventas-void-payment-reason')?.value || '')
    .replace(/\s+/g, ' ').trim();
  if (reason.length < 5) {
    toast('Escribe un motivo de al menos 5 caracteres', 'w');
    document.getElementById('ventas-void-payment-reason')?.focus();
    return;
  }
  const buttons = document.querySelectorAll('.modal-foot button');
  buttons.forEach(button => { button.disabled = true; });
  window._paymentVoidSubmitting = Number(paymentId);
  try {
    const result = await ventasCancelPaymentWithRecovery({
      id: Number(paymentId),
      reason,
      requestUserId: user.id,
    });
    if (!result?.ok) {
      toast(result?.error || 'No se pudo anular el abono', 'err');
      return;
    }

    // La operación principal ya terminó: actualizar el snapshot y liberar la UI
    // antes de consultar nuevamente todos los módulos.
    DB.payments = (DB.payments || []).filter(row => Number(row.id) !== Number(paymentId));
    const customer = (DB.customers || []).find(
      row => Number(row.id) === Number(result.customerId)
    );
    if (customer) customer.balance = Number(result.restoredBalance || customer.balance || 0);
    closeModal();
    renderVentasTable();
    buildSidebar();
    buildTopbar();

    Promise.allSettled([
      reloadPayments(),
      reloadCustomers(),
      reloadSales({ ...ventasRangeFilters(), view: 'sales' }),
    ]).then(() => {
      if (typeof page !== 'undefined' && page === 'ventas') renderVentasTable();
      buildSidebar();
      buildTopbar();
    }).catch(() => {});

    if (correctionPrefill && customer && typeof openAbonoModal === 'function') {
      toast('Abono anulado. Revisa y confirma el recibo corregido.');
      await openAbonoModal(customer, correctionPrefill);
      return;
    }
    toast(`${result.recovered ? 'Anulación recuperada' : 'Abono anulado'} · balance restaurado a ${fmt(result.restoredBalance)}`);
  } catch (error) {
    const ambiguous = error?.offline || error?.message === 'SERVER_OFFLINE'
      || error?.message === 'PAYMENT_ACTION_TIMEOUT';
    toast(ambiguous
      ? 'No se pudo confirmar el resultado. VELO verificó el recibo y no encontró una anulación completada; puedes reintentar.'
      : (error?.message || 'No se pudo anular el abono'), 'err');
  } finally {
    if (window._paymentVoidSubmitting === Number(paymentId)) {
      window._paymentVoidSubmitting = null;
    }
    document.querySelectorAll('.modal-foot button').forEach(button => {
      button.disabled = false;
    });
  }
}

// ── Facturación electrónica ─────────────────
function ventasEcfAction(sale) {
  if (!/^E(?:31|32|44|45)\d{10}$/.test(sale.ncf || '')) return '';
  if (sale.ecf_status === 'Reservado') return 'Enviar e-CF';
  return ['Por confirmar', 'Enviado', 'En Cola', 'Enviado a la DGII', 'En Proceso', 'Error', 'No encontrado']
    .includes(sale.ecf_status) ? 'Consultar e-CF' : '';
}

// ── Notas electrónicas (E34 de anulaciones, devoluciones y notas de crédito) ──
const VENTAS_NOTE_PENDING = ['Por confirmar', 'Enviado', 'En Cola', 'Enviado a la DGII', 'En Proceso', 'Error', 'No encontrado'];

// Envía la nota que reservó una anulación, devolución o nota de crédito sobre un e-CF aceptado.
// La operación ya quedó hecha: si el envío falla, la nota queda lista para reenviarse desde la factura.
async function ventasSendEcfNote(result) {
  if (result?.ecfNoteError) {
    toast(`La operación quedó hecha, pero la nota electrónica no se pudo preparar: ${result.ecfNoteError}`, 'w');
  }
  const note = result?.ecfNote;
  if (!note || note.status !== 'Reservado') return;
  const label = note.type === 'E33' ? 'nota de débito' : 'nota de crédito';
  try {
    const sent = await window.api.ecf.noteEmit({ noteId: note.id, requestUserId: user.id });
    if (sent?.ok) toast(`${note.encf} · ${sent.status}`);
    else toast(`La ${label} ${note.encf} quedó pendiente de envío: ${sent?.error || 'sin respuesta'}. Envíala desde el detalle de la factura.`, 'w');
  } catch {
    toast(`No se confirmó el envío de la ${label} ${note.encf}. Consúltala desde el detalle de la factura.`, 'w');
  }
}

async function ventasLoadEcfNotes(saleId) {
  const box = document.getElementById('ecf-notes-box');
  if (!box) return;
  let notes = [];
  try {
    const result = await window.api.ecf.noteList({ saleId, requestUserId: user.id });
    notes = result?.ok ? result.data : [];
  } catch { notes = []; }
  if (!notes.length || !document.getElementById('ecf-notes-box')) { box.innerHTML = ''; return; }
  box.innerHTML = notes.map(note => {
    const action = note.status === 'Reservado' ? 'Enviar nota' : VENTAS_NOTE_PENDING.includes(note.status) ? 'Consultar nota' : '';
    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid var(--border);padding-top:6px;margin-top:6px">
      <div><div style="font-size:11px;color:var(--muted)">${note.document_type === 'E33' ? 'Nota de débito' : 'Nota de crédito'} electrónica · ${fmt(note.amount)}</div>
      <div style="font-family:monospace;font-weight:700;font-size:12px">${ventasEsc(note.encf)}</div>
      <div class="ts">${ventasEsc(note.status)}${note.error_message ? ' · ' + ventasEsc(note.error_message) : ''}</div></div>
      ${action ? `<button class="btn btn-dark btn-sm" data-ecf-note="${note.id}" data-ecf-note-send="${note.status === 'Reservado' ? '1' : ''}">${action}</button>` : ''}
    </div>`;
  }).join('');
  box.querySelectorAll('[data-ecf-note]').forEach(button => button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const send = button.dataset.ecfNoteSend === '1';
      const result = await window.api.ecf[send ? 'noteEmit' : 'noteStatus']({ noteId: Number(button.dataset.ecfNote), requestUserId: user.id });
      if (result?.ok) toast(`Nota electrónica · ${result.status}`);
      else toast(result?.error || 'Error al consultar la nota', 'err');
    } catch { toast('No se confirmó la operación. Vuelve a consultar la nota.', 'w'); }
    ventasLoadEcfNotes(saleId);
  }));
}

async function enviarEcf(saleId) {
  const sale = await window.api.sales.getById({ id: saleId });
  const action = sale && ventasEcfAction(sale);
  if (!action) { toast('Este e-CF no tiene acciones pendientes.', 'w'); return; }
  const sending = sale.ecf_status === 'Reservado';
  const run = async () => {
    try {
      const result = await window.api.ecf[sending ? 'emit' : 'getStatus']({ saleId, requestUserId: user.id });
      if (result.ok) toast(`${sale.ncf} · ${result.status}`);
      else toast(result.error || 'Error al consultar el comprobante', 'err');
    } catch {
      toast('No se confirmó la operación. Abre la factura para consultar el e-CF.', 'w');
    } finally {
      await reloadSales({ ...ventasRangeFilters(), view: 'sales' });
      renderVentasTable();
    }
  };
  if (sending) {
    const environment = sale.ecf_environment === 'test' ? 'Prueba del proveedor' : 'Producción DGII';
    confirmModal(`¿Enviar ${ventasEsc(sale.ncf)} por ${environment}?`, run, action, 'btn-primary');
  } else {
    await run();
  }
}

// ── Detalle de venta ──────────────────────────
async function convertirCotizacionAVenta(s) {
  const sale = await window.api.sales.getById({ id: s.id });
  if (!sale) { toast('Cotización no encontrada', 'err'); return; }

  // Estado editable de la conversión
  const estadoPrev = window._convEstado;
  const estado = estadoPrev && window._convSale?.id === s.id ? estadoPrev : {
    items: (sale.items || []).map(i => ({
      product_id:   i.product_id,
      product_code: i.product_code || '',
      product_name: i.product_name || i.name || '',
        unit_cost:    i.unit_cost  || 0,
        unit_price:   i.unit_price || i.price || 0,
        taxable:      i.taxable ?? 1,
        tax_pct:      i.tax_pct ?? CFG.itbis ?? 18,
        qty:          i.qty || 1,
        _stock:       DB.products.find(p => p.id === i.product_id)?.stock ?? null,
      })),
    pay:      'efectivo',
    discount: sale.discount_pct || 0,
    ncfType:  DB.settings?.default_ncf_type || '',
  };
  window._convEstado = estado;
  window._convSale   = sale;
  window._convOrigId = s.id;

  // Calcular totales
    const { subtotal, discAmt, taxAmt, total } = ventasCalcIncludedTotals(
      estado.items,
      { type: 'factura', discPct: estado.discount }
    );

  const itemsHTML = estado.items.map((it, idx) => {
    const stockOk = it._stock === null || it._stock >= it.qty;
    const stockLabel = it._stock === null
      ? '<span style="color:var(--muted2);font-size:10px">—</span>'
      : it._stock === 0
        ? '<span style="color:var(--red);font-size:10px;font-weight:600">Sin stock</span>'
        : it._stock < it.qty
          ? `<span style="color:var(--amber);font-size:10px">Stock: ${it._stock} ⚠</span>`
          : `<span style="color:var(--green);font-size:10px">Stock: ${it._stock} ✓</span>`;

    return `
      <tr style="background:${!stockOk && it._stock !== null && it._stock >= 0 ? 'rgba(245,158,11,.06)' : ''}">
        <td style="padding:6px 8px">
          <div style="font-weight:500;font-size:13px">${it.product_name}</div>
          ${stockLabel}
        </td>
        <td style="padding:6px;text-align:center">
          <div style="display:flex;align-items:center;gap:4px;justify-content:center">
            <button onclick="convCotizQty(${idx},-1)"
              style="width:24px;height:24px;border:1px solid var(--line);border-radius:4px;
                     background:var(--surface2);cursor:pointer;font-size:14px;line-height:1">−</button>
            <input id="conv-qty-${idx}" type="number" min="0" value="${it.qty}"
              style="width:50px;text-align:center;border:1px solid var(--line);
                     border-radius:4px;padding:3px;font-size:13px"
              oninput="if(window._convEstado)window._convEstado.items[${idx}].qty=Math.max(0,parseInt(this.value)||0)"/>
            <button onclick="convCotizQty(${idx},1)"
              style="width:24px;height:24px;border:1px solid var(--line);border-radius:4px;
                     background:var(--surface2);cursor:pointer;font-size:14px;line-height:1">+</button>
          </div>
        </td>
        <td style="padding:6px 8px;text-align:right;font-size:13px">${fmt(it.unit_price)}</td>
        <td style="padding:6px 8px;text-align:right;font-weight:600;font-size:13px">${fmt(it.unit_price * it.qty)}</td>
        <td style="padding:6px;text-align:center">
          <button onclick="convCotizRemove(${idx})"
            style="background:none;border:none;color:var(--red);cursor:pointer;font-size:18px;line-height:1"
            title="Eliminar">×</button>
        </td>
      </tr>`;
  }).join('');

  const hayStockBajo = estado.items.some(it =>
    it._stock !== null && it._stock >= 0 && it._stock < it.qty && it.qty > 0);

  openModal(`
    <div class="modal-title">Convertir Cotización ${facturaLabel(sale)} en Venta</div>
    <div class="modal-sub">
      Cliente: <strong>${sale.customer_name || 'Consumidor Final'}</strong> ·
      ${sale.sale_date || ''}
    </div>

    ${hayStockBajo ? `
      <div class="alrt a" style="margin-bottom:10px">
        <div class="alrt-dot a"></div>
        <div>
          <div class="alrt-title">Stock insuficiente en algunos productos</div>
          <div class="alrt-sub">Ajusta las cantidades o elimina los que no puedas despachar ahora.</div>
        </div>
      </div>` : ''}

    <div style="border:1px solid var(--line);border-radius:8px;overflow:hidden;margin-bottom:12px">
      <div style="overflow-y:auto;max-height:280px">
        <table style="width:100%;border-collapse:collapse">
          <thead>
            <tr style="background:var(--surface2)">
              <th style="padding:8px;text-align:left;font-size:11px;border-bottom:1px solid var(--line)">Producto</th>
              <th style="padding:8px;text-align:center;font-size:11px;border-bottom:1px solid var(--line)">Cant.</th>
              <th style="padding:8px;text-align:right;font-size:11px;border-bottom:1px solid var(--line)">Precio</th>
              <th style="padding:8px;text-align:right;font-size:11px;border-bottom:1px solid var(--line)">Total</th>
              <th style="padding:8px;border-bottom:1px solid var(--line)"></th>
            </tr>
          </thead>
          <tbody id="conv-items">${itemsHTML}</tbody>
        </table>
      </div>
    </div>

    <div class="g2" style="margin-bottom:10px">
      <div class="fg" style="margin-bottom:0">
        <label class="lbl">Método de pago</label>
        <select class="inp" id="conv-pay"
                onchange="if(window._convEstado)window._convEstado.pay=this.value">
          ${['efectivo','tarjeta','transferencia','credito'].map(m =>
            `<option value="${m}" ${estado.pay===m?'selected':''}>${m.charAt(0).toUpperCase()+m.slice(1)}</option>`
          ).join('')}
        </select>
      </div>
      <div class="fg" style="margin-bottom:0">
        <label class="lbl">Descuento (%)</label>
        <input class="inp" type="number" min="0" max="100"
               value="${estado.discount}" id="conv-disc"
               oninput="if(window._convEstado)window._convEstado.discount=Math.min(100,Math.max(0,parseFloat(this.value)||0))"/>
      </div>
    </div>

    ${CFG.fiscalEnabled ? `
    <div class="fg" style="margin-bottom:10px">
      <label class="lbl">Tipo de comprobante fiscal</label>
      <select class="inp" id="conv-ncf-type"
              onchange="if(window._convEstado)window._convEstado.ncfType=this.value;this.dataset.userSelected='1'">
        <option value="">Sin comprobante</option>
      </select>
      <div style="font-size:10px;color:var(--muted2);margin-top:4px">
        Se inicia con el comprobante predeterminado del negocio, si está disponible. Puedes cambiarlo antes de cobrar.
      </div>
    </div>` : ''}

    <div class="card" style="background:var(--surface2);margin-bottom:12px">
        <div class="tr"><span>Subtotal sin ITBIS</span><span>${fmt(subtotal)}</span></div>
        ${estado.discount > 0 ? `<div class="tr"><span>Descuento (${estado.discount}%)</span><span>−${fmt(discAmt)}</span></div>` : ''}
        ${taxAmt > 0 ? `<div class="tr"><span>ITBIS (${CFG.itbis || 18}%)</span><span>${fmt(taxAmt)}</span></div>` : ''}
        <div class="tr grand"><span>TOTAL ESTIMADO</span><span>${fmt(total)}</span></div>
        <div style="font-size:10px;color:var(--muted2);margin-top:4px">El total usa precio final; el ITBIS se extrae de los artículos gravados.</div>
    </div>

    <div class="alrt b" style="margin-bottom:12px">
      <div class="alrt-dot b"></div>
      <div>
        <div class="alrt-title">La venta se completará en el Punto de Venta</div>
        <div class="alrt-sub">Al confirmar se cargarán el cliente, los artículos, precios, descuento y observaciones en el POS. La cotización solo se eliminará después de cobrar.</div>
      </div>
    </div>

    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal();delete window._convEstado;delete window._convSale">Cancelar</button>
      <button class="btn btn-green" id="ventas-confirm-conversion" onclick="confirmarConversionCotizacion()">
        ✓ Confirmar venta
      </button>
    </div>
  `, 'modal-lg ventas-mobile-modal');

  if (CFG.fiscalEnabled) convPopulateNcfTypes(estado.ncfType);
}

// Etiquetas y poblado del selector de comprobante en la conversión de cotización.
const CONV_NCF_LABELS = {
  B01: 'B01 · Crédito Fiscal',
  B02: 'B02 · Consumo',
  B14: 'B14 · Régimen Especial',
  B15: 'B15 · Gubernamental',
  B16: 'B16 · Exportaciones',
};
function convPopulateNcfTypes(selected) {
  const sel = document.getElementById('conv-ncf-type');
  if (!sel) return;
  const fill = (availSet) => {
    const avail = availSet instanceof Set ? availSet : new Set();
    const opts = ['<option value="">Sin comprobante</option>'];
    ['B01', 'B02', 'B14', 'B15', 'B16'].forEach(t => {
      if (avail.has(t)) opts.push(`<option value="${t}">${CONV_NCF_LABELS[t]}</option>`);
    });
    sel.innerHTML = opts.join('');
    const requested = sel.dataset.userSelected === '1' ? sel.value : selected;
    sel.value = (requested && avail.has(requested)) ? requested : '';
    if (window._convEstado) window._convEstado.ncfType = sel.value;
  };
  if (window._convNcfAvail instanceof Set) { fill(window._convNcfAvail); return; }
  fill(new Set());
  if (window.api?.ncf?.getSequences) {
    window.api.ncf.getSequences().then(seqs => {
      const avail = new Set();
      (seqs?.data || []).forEach(s => { if (posNcfSequenceAvailable(s)) avail.add(s.type); });
      window._convNcfAvail = avail;
      fill(avail);
    }).catch(() => {});
  }
}

// Handlers inline del modal de conversión
function convCotizQty(idx, delta) {
  const est = window._convEstado;
  if (!est || !est.items[idx]) return;
  // Guardar valores actuales de inputs antes de re-abrir
  est.items.forEach((it, i) => {
    const el = document.getElementById('conv-qty-' + i);
    if (el) it.qty = Math.max(0, parseInt(el.value)||0);
  });
  est.items[idx].qty = Math.max(0, est.items[idx].qty + delta);
  const origSale = { id: window._convOrigId };
  convertirCotizacionAVenta(origSale);
}

function convCotizRemove(idx) {
  const est = window._convEstado;
  if (!est) return;
  est.items.forEach((it, i) => {
    const el = document.getElementById('conv-qty-' + i);
    if (el) it.qty = Math.max(0, parseInt(el.value)||0);
  });
  est.items.splice(idx, 1);
  convertirCotizacionAVenta({ id: window._convOrigId });
}

async function confirmarConversionCotizacion() {
  const est  = window._convEstado;
  const sale = window._convSale;
  const cotizId = window._convOrigId;
  if (!est || !sale) return;

  // Leer los ajustes hechos en el modal antes de continuar en el POS.
  est.items.forEach((it, idx) => {
    const input = document.getElementById('conv-qty-' + idx);
    if (input) it.qty = Math.max(0, parseInt(input.value)||0);
  });
  const payEl  = document.getElementById('conv-pay');
  const discEl = document.getElementById('conv-disc');
  if (payEl)  est.pay      = payEl.value;
  if (discEl) est.discount = Math.min(100, Math.max(0, parseFloat(discEl.value)||0));

  const itemsValidos = est.items.filter(i => i.qty > 0 && i.product_id);
  if (!itemsValidos.length) { toast('Agrega al menos un producto con cantidad mayor a 0', 'err'); return; }

  // Verificar stock antes de abrir el POS. La cotización no se elimina ni se
  // convierte todavía: eso ocurrirá solamente cuando el cobro sea confirmado.
  await reloadProducts();
  const sinStock = itemsValidos.filter(i => {
    const prod = DB.products.find(p => p.id === i.product_id);
    return prod && prod.stock < i.qty;
  });
  if (sinStock.length) {
    const nombres = sinStock.map(i => {
      const prod = DB.products.find(p => p.id === i.product_id);
      return `${i.product_name} (disponible: ${prod?.stock ?? 0})`;
    }).join(', ');
    toast(`Stock insuficiente: ${nombres}`, 'err');
    return;
  }

  const account = DB.customers.find(c => c.id === sale.customer_id);
  const customer = {
    id: account?.id || sale.customer_id || 1,
    name: account?.name || sale.customer_name || 'Consumidor Final',
    rnc: account?.rnc || sale.customer_rnc || '',
    phone: sale.customer_phone || account?.phone || '',
    phoneType: sale.customer_phone_type || 'telefono',
    contactId: sale.customer_contact_id || null,
    contactName: sale.customer_contact_name || '',
    contactRole: sale.customer_contact_role || '',
    contactPhone: sale.customer_contact_phone || '',
    branchId: sale.customer_branch_id || null,
    branchName: sale.customer_branch_name || '',
    branchCode: sale.customer_branch_code || '',
    branchAddress: sale.customer_branch_address || '',
    branchPhone: sale.customer_branch_phone || '',
  };

  const payload = {
    sourceQuoteId: Number(cotizId),
    sourceQuoteNumber: facturaLabel(sale),
    priceMode: sale.price_mode || 'retail',
    discountPct: est.discount,
    paymentMethod: est.pay || 'efectivo',
    ncfType: est.ncfType || '',
    charges: Array.isArray(sale.charges) ? sale.charges : [],
    notes: sale.notes || '',
    salespersonId: sale.salesperson_id || null,
    saleDate: today(),
    customer,
    items: itemsValidos.map(i => ({
      product_id: i.product_id,
      product_code: i.product_code || '',
      product_name: i.product_name,
      unit_cost: i.unit_cost || 0,
      unit_price: i.unit_price,
      taxable: ventasTaxable(i) ? 1 : 0,
      tax_pct: ventasTaxable(i) ? ventasTaxPct(i) : 0,
      qty: i.qty,
      source_quote_id: Number(cotizId),
      source_item_id: i.id || null,
    })),
  };

  const confirmButton = document.getElementById('ventas-confirm-conversion');
  if (confirmButton) {
    confirmButton.disabled = true;
    confirmButton.textContent = 'Abriendo Punto de Venta...';
  }

  window._pendingPOSResaleCart = payload;
  closeModal();
  delete window._convEstado;
  delete window._convSale;
  delete window._convOrigId;
  routeTo('pos');
  setTimeout(() => {
    if (
      window._pendingPOSResaleCart === payload &&
      typeof window.posLoadResaleCart === 'function' &&
      document.getElementById('cart-wrap')
    ) {
      window._pendingPOSResaleCart = null;
      window.posLoadResaleCart(payload);
    }
  }, 180);
}

// Abre la cotización en el POS para cambiar artículos, cantidades, precios y
// cargos. Al guardar se actualiza la misma cotización (mismo número); no es una
// venta, así que no revisa existencias.
async function modificarCotizacionEnPOS(cotizId) {
  const sale = await window.api.sales.getById({ id: cotizId });
  if (!sale || sale.type !== 'cotizacion') { toast('Cotización no encontrada', 'err'); return; }
  await reloadProducts();
  const account = DB.customers.find(c => c.id === sale.customer_id);
  const payload = {
    editQuoteId: Number(cotizId),
    editQuoteNumber: facturaLabel(sale),
    priceMode: sale.price_mode || 'retail',
    discountPct: Number(sale.discount_pct) || 0,
    charges: Array.isArray(sale.charges) ? sale.charges : [],
    notes: sale.notes || '',
    salespersonId: sale.salesperson_id || null,
    saleDate: sale.sale_date || today(),
    customer: {
      id: account?.id || sale.customer_id || 1,
      name: account?.name || sale.customer_name || 'Consumidor Final',
      rnc: account?.rnc || sale.customer_rnc || '',
      phone: sale.customer_phone || account?.phone || '',
      phoneType: sale.customer_phone_type || 'telefono',
      contactId: sale.customer_contact_id || null,
      contactName: sale.customer_contact_name || '',
      contactRole: sale.customer_contact_role || '',
      contactPhone: sale.customer_contact_phone || '',
      branchId: sale.customer_branch_id || null,
      branchName: sale.customer_branch_name || '',
      branchCode: sale.customer_branch_code || '',
      branchAddress: sale.customer_branch_address || '',
      branchPhone: sale.customer_branch_phone || '',
    },
    items: (sale.items || []).map(i => ({
      product_id: i.product_id,
      product_code: i.product_code || '',
      product_name: i.product_name,
      unit_cost: i.unit_cost || 0,
      unit_price: i.unit_price,
      taxable: ventasTaxable(i) ? 1 : 0,
      tax_pct: ventasTaxable(i) ? ventasTaxPct(i) : 0,
      qty: i.qty,
    })),
  };
  window._pendingPOSResaleCart = payload;
  routeTo('pos');
  setTimeout(() => {
    if (
      window._pendingPOSResaleCart === payload &&
      typeof window.posLoadResaleCart === 'function' &&
      document.getElementById('cart-wrap')
    ) {
      window._pendingPOSResaleCart = null;
      window.posLoadResaleCart(payload);
    }
  }, 180);
}


async function openDetalleVentaModal(s, options = {}) {
  // Detalle y stock son lecturas independientes; ejecutarlas en paralelo evita
  // que abrir una factura histórica espere dos viajes completos al servidor.
  const [sale] = await Promise.all([
    window.api.sales.getById({ id: s.id }).catch(() => null),
    reloadProducts().catch(() => null),
  ]);
  const detail = sale || s || {};
  const adjustedCopy = ventasHasAdjustedCopy(detail);
  const items = adjustedCopy ? detail.adjusted_items : (sale?.items || []);
  window._ventasDetalleCache = window._ventasDetalleCache || {};
  window._ventasDetalleCache[s.id] = { detail, items };

  const itemsFiscal = items.map(i => ventasLineFiscal(i, detail));
  const saleType = detail.type || 'factura';
  const saleStatus = detail.status || 'completed';
  const canResell = saleType !== 'cotizacion'
    && saleType !== 'devolucion'
    && saleStatus === 'completed';
  const itemsRows = items.map((i, idx) => {
    const f = itemsFiscal[idx];
    const resaleProd = ventasFindResaleProduct(i);
    const soldQty = Math.max(1, Number.parseInt(i.qty, 10) || 1);
    const resalePrice = ventasLineFinalUnitPrice(i, detail);
    const resaleUid = resaleProd ? ventasResaleLineKey(s.id, i, idx, resaleProd.id, resalePrice) : '';
    const alreadyInCart = resaleUid
      ? (ventasResaleCart.find(x => x.uid === resaleUid)?.qty || 0)
      : 0;
    const alreadyProduct = resaleProd ? ventasResaleProductQty(resaleProd.id, resaleUid) : 0;
    const stockAvailable = resaleProd ? Math.max(0, Number(resaleProd.stock || 0) - alreadyProduct - alreadyInCart) : 0;
    const maxAdd = resaleProd ? Math.max(0, Math.min(soldQty - alreadyInCart, stockAvailable)) : 0;
    const resaleCell = !canResell ? ''
      : resaleProd && resalePrice > 0 && maxAdd > 0
      ? `<td style="text-align:right;white-space:nowrap">
           <div style="display:flex;gap:4px;align-items:center;justify-content:flex-end">
             <input class="inp" data-resale-qty="${s.id}:${idx}" type="number" min="1" max="${maxAdd}" value="1"
               style="width:40px;padding:3px 4px;text-align:center;font-size:11px"/>
             <button class="btn btn-out btn-sm" data-resale-add="${s.id}:${idx}" title="Revender: agregar al carrito"
               style="padding:4px 7px">${svg('plus')}</button>
           </div>
           <div style="font-size:9px;color:var(--muted2);margin-top:2px">disp. ${stockAvailable} · vta ${soldQty}</div>
         </td>`
      : `<td style="text-align:right;color:var(--muted2);font-size:10.5px">
           ${!resaleProd ? 'No vinc.' : resalePrice <= 0 ? 'Sin precio' : 'Sin stock'}
         </td>`;
    return `
      <tr>
        <td style="font-family:var(--mono);font-size:10px;color:var(--muted);white-space:nowrap">
          ${ventasEsc(ventasItemCode(i) || '—')}
        </td>
        <td style="min-width:120px">${ventasEsc(ventasDisplayProductName(i.product_name || i.name))}</td>
        <td style="text-align:right">${fmt(resalePrice)}</td>
        <td style="text-align:center;font-weight:700">${f.qty}</td>
        <td style="text-align:right;color:var(--muted)">${fmt(f.net)}</td>
        <td style="text-align:right;color:${f.tax > 0 ? 'var(--amber)' : 'var(--muted2)'}">${fmt(f.tax)}</td>
        <td style="text-align:right;font-weight:700">${fmt(f.gross)}</td>
        ${resaleCell}
      </tr>`;
  }).join('');

  const method  = detail.payment_method || detail.pay || '';
  const cardLast4 = String(detail.card_last4 || '').replace(/\D/g, '').slice(-4);
  const paymentDetail = method === 'tarjeta'
    ? `Tarjeta${detail.card_brand ? ' ' + detail.card_brand : ''}${cardLast4 ? ' •••• ' + cardLast4 : ''}`
    : method;
  const currencyDetail = String(detail.payment_currency || '').toUpperCase() === 'USD' && Number(detail.account_amount) > 0
    ? ` · US$${Number(detail.account_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} @ RD$${Number(detail.exchange_rate || 0).toFixed(2)}`
    : '';
  const fecha   = (detail.sale_date || detail.date || '').split('T')[0].split(' ')[0];
  // Legacy/importada sin ITBIS en cabecera: usar el desglose extraído de las
  // líneas (incluido en el precio) para que el modal cuadre con la impresión.
  const lineTaxSum = ventasRound2(itemsFiscal.reduce((a, f) => a + (f.tax || 0), 0));
  const lineNetSum = ventasRound2(itemsFiscal.reduce((a, f) => a + (f.net || 0), 0));
  const headerTax  = Number(
    adjustedCopy ? detail.adjusted_tax_amt : (detail.tax_amt || detail.itbis || 0)
  );
  const taxAmt   = headerTax > 0 ? headerTax : lineTaxSum;
  const detailSubtotal = adjustedCopy ? detail.adjusted_subtotal : detail.subtotal;
  const detailTotal = adjustedCopy ? detail.operation_total : detail.total;
  const netShown = headerTax > 0 ? (detailSubtotal ?? lineNetSum) : (lineTaxSum > 0 ? lineNetSum : (detailSubtotal ?? lineNetSum));
  const discAmt = adjustedCopy ? 0 : (detail.discount_amt || detail.discAmt || 0);
  const discPct = adjustedCopy ? 0 : (detail.discount_pct || detail.disc || 0);
  const tieneNcf = !!(detail.ncf);
  const ncfTradicional = ventasIsTraditionalNcf(detail.ncf);
  const ncfTradicionalMalformado = ventasLooksLikeMalformedTraditionalNcf(detail.ncf);
  const ecfOk = ['Aceptado', 'Aceptado Condicional'].includes(detail.ecf_status);
  const ecfAction = ventasEcfAction(detail);
  const isSupplement = detail.correction_kind === 'product_addition' && detail.original_sale_id;
  const hasOperationAdjustments = !isSupplement && (
    Number(detail.adjustment_addition_total || 0) > 0.005 ||
    Number(detail.operation_credit_total || 0) > 0.005
  );
  const operationTotal = ventasOperationTotal(detail);
  const operationAdjustment = ventasOperationAdjustment(detail);
  const operationAdjustmentLabel = Math.abs(operationAdjustment) <= 0.005
    ? 'Sin cambio neto'
    : operationAdjustment > 0 ? 'Aumento neto' : 'Reducción neta';
  const operationAdjustmentText = Math.abs(operationAdjustment) <= 0.005
    ? fmt(0)
    : `${operationAdjustment > 0 ? '+' : '−'}${fmt(Math.abs(operationAdjustment))}`;
  const operationAdjustmentColor = operationAdjustment > 0
    ? 'var(--green)' : operationAdjustment < 0 ? 'var(--red)' : 'inherit';
  const relatedOperationSection = isSupplement ? `
    <div class="alrt a" style="margin-bottom:12px">
      <div><div class="alrt-title">Documento interno de aumento</div>
      <div class="alrt-sub">Este documento agrega productos o cantidades a ${ventasEsc(ventasOriginalHistoryReference(detail))}. No reemplaza la factura original.</div></div>
    </div>` : hasOperationAdjustments ? `
    <div class="card sale-operation-summary" style="background:var(--surface2);margin-bottom:12px">
      <div class="lbl" style="margin-bottom:8px">Resultado vigente después de correcciones</div>
      <div class="g3">
        <div><span class="lbl">Total anterior</span><strong>${fmt(detail.total || 0)}</strong></div>
        <div><span class="lbl">${operationAdjustmentLabel}</span><strong style="color:${operationAdjustmentColor}">${operationAdjustmentText}</strong></div>
        <div><span class="lbl">Total vigente</span><strong>${fmt(operationTotal)}</strong></div>
      </div>
      <div class="ts" style="margin-top:8px">El ajuste compara el total anterior con el total vigente. Los documentos técnicos intermedios permanecen únicamente en Auditoría.</div>
    </div>` : '';

  // Sección fiscal: NCF tradicional y e-CF son documentos distintos.
  const ecfSection = tieneNcf ? `
    <div class="card" style="background:${ncfTradicionalMalformado ? 'var(--red-bg,#fef2f2)' : ecfOk ? 'var(--green-bg,#f0fdf4)' : 'var(--surface2)'};margin-bottom:12px">
      <div style="display:flex;align-items:center;justify-content:space-between">
        <div>
          <div style="font-size:11px;color:var(--muted);margin-bottom:2px">${
            ncfTradicionalMalformado ? 'NCF requiere recuperación' :
            ncfTradicional ? 'Comprobante Fiscal NCF' : 'Comprobante Fiscal Electrónico'
          }</div>
          <div style="font-family:monospace;font-weight:700;font-size:13px">${detail.ncf}</div>
          ${ncfTradicionalMalformado
            ? `<div style="font-size:10px;color:var(--red);margin-top:2px">Formato inválido · corrígelo desde Configuración → Comprobantes Fiscales</div>`
            : ncfTradicional
              ? `<div style="font-size:10px;color:var(--muted2);margin-top:2px">NCF tradicional emitido</div>`
              : `<div class="ts">${detail.ecf_environment === 'test' ? 'Prueba del proveedor · ' : ''}${ventasEsc(detail.ecf_status || 'Estado sin registrar')}</div>`}
        </div>
        ${ecfAction ? `<button class="btn btn-dark btn-sm" id="venta-detalle-ecf">${ecfAction}</button>` : ''}
      </div>
      <div id="ecf-notes-box" style="margin-top:8px"></div>
    </div>` : '';

  openModal(`
    <div class="sale-detail-head">
      <div>
        <div class="modal-title">${documentTypeLabel(detail)} ${ventasEsc(ventasHistoryReference(detail))}</div>
        <div class="modal-sub">
          ${detail.import_source
            ? `${ventasEsc(ventasImportSourceLabel(detail.import_source))} · `
            : (detail.document_number_fmt ? `Documento Velo ${ventasEsc(detail.document_number_fmt)} · ` : '')}
          ${fdate(fecha)} · Cajero: ${detail.cajero || '—'}
          ${detail.salesperson_name ? ` · Vendedor: ${ventasEsc(detail.salesperson_code ? detail.salesperson_code + ' · ' : '')}${ventasEsc(detail.salesperson_name)}` : ''}
        </div>
      </div>
      <button class="btn btn-ghost btn-sm sale-detail-close" type="button" onclick="closeModal()" title="Cerrar">×</button>
    </div>
    <div class="sale-detail-body">
    <div class="card" style="background:var(--surface2);margin-bottom:12px">
      <div class="g3">
        <div><div class="lbl">Fecha original</div><strong>${fdate(detail.original_sale_date || fecha)}</strong></div>
        <div><div class="lbl">Fecha operativa actual</div><strong>${fdate(detail.sale_date || fecha)}</strong></div>
        <div><div class="lbl">Fecha fiscal</div><strong>${detail.fiscal_issued_at ? fdate(String(detail.fiscal_issued_at).slice(0,10)) : 'No aplica'}</strong></div>
      </div>
      ${detail.date_modified_at ? `<div class="ts" style="margin-top:8px">Fecha modificada: ${ventasEsc(detail.date_change_reason || 'Motivo auditado')} · ${ventasEsc(detail.date_modified_at)}</div>` : ''}
    </div>
    ${detail.replaces_sale_id ? `
      <div style="margin:-2px 0 12px;padding:8px 10px;border:1px solid var(--amber-line);
                  border-radius:8px;background:var(--amber-bg);font-size:11px;color:var(--muted2)">
        <strong style="color:var(--text)">Factura registrada nuevamente</strong>
        · conserva ${ventasEsc(detail.document_number_fmt || facturaLabel(detail))}
        y reemplaza una operación anulada.
        ${detail.replaces_sale?.cancel_reason
          ? ` Motivo: ${ventasEsc(detail.replaces_sale.cancel_reason)}.`
          : ''}
      </div>` : ''}
    <div class="g2" style="margin-bottom:14px">
      <div>
        <div class="lbl">Cliente</div>
        <div style="font-weight:600">${detail.customer_name || detail.clientName || 'Consumidor Final'}</div>
        <div class="ts">${detail.customer_rnc || detail.clientCedula || 'Sin RNC'}</div>
        ${detail.customer_phone ? `<div class="ts">${detail.customer_phone_type === 'celular' ? 'Celular' : detail.customer_phone_type === 'flota' ? 'Flota' : 'Teléfono'}: ${ventasEsc(detail.customer_phone)}</div>` : ''}
        ${detail.customer_contact_name ? `<div class="ts" style="margin-top:4px">Solicitado por: <strong>${ventasEsc(detail.customer_contact_name)}</strong>${detail.customer_contact_role ? ` · ${ventasEsc(detail.customer_contact_role)}` : ''}</div>` : ''}
      </div>
      <div>
        <div class="lbl">Comprobante</div>
        <div style="font-weight:600">${documentTypeLabel(detail)}</div>
        ${detail.type === 'cotizacion'
          ? '<div class="ts">Sin cobro · sin movimiento de inventario</div>'
          : `<div class="ts">Pago: ${ventasEsc(paymentDetail)}${ventasEsc(currencyDetail)}</div>`}
        ${detail.payment_reference
          ? `<div class="ts">Referencia: ${ventasEsc(detail.payment_reference)}</div>` : ''}
      </div>
    </div>
    ${relatedOperationSection}
    ${adjustedCopy ? `
      <div class="alrt g" style="margin-bottom:12px">
        <div><div class="alrt-title">Vista consolidada de la factura ajustada</div>
        <div class="alrt-sub">Aquí aparecen las cantidades vigentes. Las notas de crédito y documentos de aumento permanecen únicamente en el historial de auditoría.</div></div>
      </div>` : ''}
    ${ecfSection}
    <div class="tw sale-detail-items-scroll" style="margin-bottom:12px">
      <table>
        <thead><tr>
          <th>Código</th>
          <th>Nombre artículo</th>
          <th style="text-align:right">Precio final</th>
          <th style="text-align:center">Cantidad</th>
          <th style="text-align:right">Base sin ITBIS</th>
          <th style="text-align:right">ITBIS</th>
          <th style="text-align:right">Importe</th>
          ${canResell ? '<th style="text-align:right">Revender</th>' : ''}
        </tr></thead>
        <tbody>${itemsRows || `<tr><td colspan="${canResell ? 8 : 7}" style="color:var(--muted2);text-align:center">Sin detalle</td></tr>`}</tbody>
      </table>
    </div>
    ${(detail.charges || []).length ? `
      <div class="card" style="margin-bottom:12px">
        <div class="lbl" style="margin-bottom:6px">Cargos adicionales</div>
        ${(detail.charges || []).map(charge => `
          <div class="tr"><span>${ventasEsc(charge.description || 'Cargo adicional')}${Number(charge.taxable) === 1
            ? ' <span style="font-size:10px;color:var(--blue);font-weight:700">ITBIS incl.</span>' : ''}</span><span>${fmt(charge.amount)}</span></div>
        `).join('')}
      </div>` : ''}
    <div class="card" style="background:var(--surface2)">
        <div class="tr"><span>Subtotal sin ITBIS</span><span>${fmt(netShown)}</span></div>
      ${discPct > 0
        ? `<div class="tr"><span>Descuento (${Math.round(Number(discPct) * 100) / 100}%)</span>
           <span>-${fmt(discAmt)}</span></div>` : ''}
        ${taxAmt > 0
          ? `<div class="tr"><span>ITBIS (${detail.tax_pct || CFG.itbis || 18}%)</span><span>${fmt(taxAmt)}</span></div>` : ''}
      ${Number(detail.additional_charges_total || 0) > 0 && Number(detail.charges_in_subtotal) !== 1
        ? `<div class="tr"><span>Cargos adicionales</span><span>${fmt(detail.additional_charges_total)}</span></div>` : ''}
      <div class="tr grand"><span>${adjustedCopy ? 'Total vigente de la operación' : 'Importe / Total'}</span><span>${fmt(detailTotal)}</span></div>
      ${Number(detail.trade_in_amount || 0) > 0
        ? `<div class="tr" style="color:var(--blue)"><span>Parte de pago · ${ventasEsc(detail.trade_in_product_name || 'equipo usado')}</span><strong>-${fmt(detail.trade_in_amount)}</strong></div>
           <div class="tr"><span>Restante a pagar</span><strong>${fmt(Math.max(0, Number(detailTotal || 0) - Number(detail.trade_in_amount || 0)))}</strong></div>
           <div style="font-size:11px;color:var(--muted2);padding-top:7px"><strong>Motivo:</strong> total de factura menos el valor reconocido por el equipo${detail.trade_in_imei ? ` · IMEI/serial ${ventasEsc(detail.trade_in_imei)}` : ''}.${detail.trade_in_seller_name ? `<br>Entregado por ${ventasEsc(detail.trade_in_seller_name)} · Documento ${ventasEsc(detail.trade_in_seller_document || '—')} · Tel. ${ventasEsc(detail.trade_in_seller_phone || '—')}` : ''}${detail.trade_in_seller_address ? `<br>Dirección: ${ventasEsc(detail.trade_in_seller_address)}` : ''}${detail.trade_in_ownership_declared && detail.trade_in_lawful_origin_declared ? '<br>Declaró propiedad legítima y procedencia lícita/no bloqueada.' : ''}</div>` : ''}
      ${method === 'credito'
        ? `<div class="tr"><span>Pagado por adelantado / abonado</span><strong style="color:var(--green)">${fmt(detail.payment_amount || 0)}</strong></div>
           <div class="tr"><span>Saldo pendiente de esta factura</span><strong style="color:var(--amber)">${fmt(detail.balance_after_payment ?? detailTotal)}</strong></div>`
        : ''}
      ${String(detail.display_currency || '').toUpperCase() === 'USD' && Number(detail.display_exchange_rate) > 0
        ? `<div class="tr"><span>Equivalente USD · tasa RD$${Number(detail.display_exchange_rate).toFixed(2)}</span><strong>US$${Number(detailTotal / detail.display_exchange_rate).toFixed(2)}</strong></div>` : ''}
    </div>
    ${detail.notes ? `<div class="card" style="margin-top:10px">
      <div class="lbl">Notas de la venta</div>
      <div style="font-size:12px;margin-top:5px;white-space:pre-wrap">${ventasEsc(detail.notes)}</div>
    </div>` : ''}
    </div>
    <div class="modal-foot sale-detail-actions">
      ${Number(options.returnToCustomerId) > 0 ? `
      <button class="btn btn-dark" onclick="if(modalBack()===false) volverAClienteDesdeFactura(${Number(options.returnToCustomerId)},'${options.returnTab === 'facturas' ? 'facturas' : options.returnTab === 'historial' ? 'historial' : 'cuenta'}')">
        ← Atrás
      </button>` : ''}
      <button class="btn btn-out" onclick="closeModal()">Cerrar</button>
      <button class="btn btn-out" onclick="reimprimirVenta(${s.id})">
        ${svg('print')} ${adjustedCopy ? 'Reimprimir factura ajustada' : 'Reimprimir documento'}
      </button>
      <button class="btn btn-out" onclick="guardarVentaPDF(${s.id})">
        ${svg('pdf')} Guardar PDF
      </button>
      ${detail.type === 'factura'
        ? `<button class="btn btn-dark" onclick="closeModal();openFacturaCorreccion(${s.id})">${svg('calendar')} Corregir / ajustar factura</button>`
        : ''}
      <button class="btn btn-out" style="background:#25D366;color:#fff;border-color:#25D366"
              onclick="ventaWhatsApp(${s.id})"
              title="Enviar resumen de texto por WhatsApp">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" style="flex-shrink:0">
          <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/>
          <path d="M12 0C5.373 0 0 5.373 0 12c0 2.124.557 4.118 1.529 5.847L0 24l6.335-1.501A11.934 11.934 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.801 9.801 0 01-5.002-1.367l-.359-.214-3.72.881.896-3.614-.234-.371A9.818 9.818 0 012.182 12C2.182 6.575 6.575 2.182 12 2.182S21.818 6.575 21.818 12 17.425 21.818 12 21.818z"/>
        </svg>
        WhatsApp texto
      </button>
      <button class="btn btn-out" style="color:#128C7E;border-color:#25D366"
              onclick="ventaWhatsAppPDF(${s.id})"
              title="Preparar el documento PDF y abrir WhatsApp">
        ${svg('pdf')} PDF por WhatsApp
      </button>
      ${CFG.module_conduce === '1' && s.type === 'factura' && s.status === 'completed'
        ? `<button class="btn btn-out" onclick="generarConduceVenta(${s.id})"
                   title="Crear el conduce de esta factura, guardarlo en Conduces e imprimirlo">
             ${svg('truck')} Generar conduce
           </button>`
        : ''}
      ${s.type === 'factura' && s.status === 'completed'
        ? `<button class="btn btn-amber" onclick="closeModal();iniciarDevolucionDesdeVenta(${s.id})">
             ${svg('return')} Devolver
           </button>`
        : ''}
      ${s.type === 'factura' && s.status === 'cancelled' && s.ncf && ['admin','superadmin'].includes(user?.role)
        ? `<button class="btn btn-out" onclick="closeModal();openVentaReuseNcf(${s.id})"
                   title="Rehacer esta factura con su mismo comprobante fiscal">
             ${svg('return')} Registrar nuevamente con el mismo NCF
           </button>`
        : ''}
      ${s.status === 'completed' && s.type === 'cotizacion'
        ? `<button class="btn btn-out" onclick="closeModal();modificarCotizacionEnPOS(${s.id})"
                   title="Cambiar artículos, cantidades, precios y cargos; conserva el mismo número">
             ${svg('edit')} Modificar en POS
           </button>`
        : ''}
      ${s.status === 'completed' && s.type === 'cotizacion'
        ? `<button class="btn btn-red" onclick="closeModal();eliminarCotizacion(${s.id})">
             ${svg('trash')} Eliminar cotización
           </button>`
        : ''}
      ${['admin','superadmin'].includes(user?.role) && s.status === 'completed' && s.type !== 'cotizacion'
        ? `<button class="btn btn-red" onclick="closeModal();openAnulacionModal(${s.id})">
             ${s.type === 'devolucion' ? 'Anular devolución' : 'Anular'}
           </button>`
        : ''}
    </div>
  `, 'modal-xxl mtw sale-detail-modal ventas-mobile-modal');
  document.getElementById('venta-detalle-ecf')?.addEventListener('click', () => {
    closeModal();
    enviarEcf(s.id);
  });
  if (document.getElementById('ecf-notes-box')) {
    ventasLoadEcfNotes(detail.correction_kind || detail.type === 'devolucion' ? (detail.original_sale_id || detail.id) : detail.id);
  }

  setTimeout(() => {
    const modal = document.getElementById('modal-ov');
    modal?.querySelectorAll('[data-resale-add]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [saleId, itemIdx] = String(btn.dataset.resaleAdd || '').split(':').map(Number);
        ventasAddResaleItem(saleId, itemIdx);
      });
    });
  }, 0);
}

// DB.sales solo tiene el rango abierto en Ventas. Cuando el detalle de un
// documento se abre desde otra pantalla —el estado de cuenta del cliente, por
// ejemplo— la venta no está en esa caché y los botones se quedaban en
// "Documento no encontrado". Por eso se resuelve por id contra el proceso main.
async function ventasResolveSale(ref) {
  if (ref && typeof ref === 'object') return ref;
  const id = Number(ref);
  if (!id) return null;
  const enCache = (DB.sales || []).find(row => Number(row.id) === id);
  if (enCache) return enCache;
  try { return (await window.api.sales.getById({ id })) || null; } catch { return null; }
}

async function eliminarCotizacion(ref) {
  const s = await ventasResolveSale(ref);
  if (!s || s.type !== 'cotizacion') {
    toast('Cotización no encontrada', 'err');
    return;
  }
  confirmModal(
    `¿Eliminar definitivamente la cotización <strong>${facturaLabel(s)}</strong>?
     <br><span style="font-size:11px;color:var(--muted)">
       Se quitará inmediatamente de Ventas. Su número no se reutilizará y la acción quedará auditada.
     </span>`,
    async () => {
      const result = await window.api.sales.deleteQuote({
        id: s.id,
        requestUserId: user.id,
      });
      closeModal();
      if (!result?.ok) {
        toast(result?.error || 'No se pudo eliminar la cotización', 'err');
        return;
      }
      DB.sales = (DB.sales || []).filter(row => Number(row.id) !== Number(s.id));
      renderVentasTable();
      toast(`✓ Cotización ${result.documentNumber || facturaLabel(s)} eliminada`);
      ventasRefreshAfterMutation({ products: true, customers: true, onDone: renderVentasTable });
    },
    'Eliminar ahora',
    'btn-red'
  );
}

// ── Anulación (solo admin) ────────────────────
function activePaymentsForSale(saleId) {
  return (DB.payments || []).filter(payment => {
    if (String(payment.status || 'active').toLowerCase() === 'cancelled') return false;
    if (Number(payment.sale_id) === Number(saleId)) return true;
    return paymentAllocationsOf(payment).some(
      allocation => Number(allocation.sale_id) === Number(saleId)
    );
  });
}

function openPaymentsForSale(saleId) {
  const sale = (DB.sales || []).find(row => Number(row.id) === Number(saleId));
  closeModal();
  ventasTab = 'abonos';
  ventasSearch = sale ? facturaLabel(sale) : '';
  veloRepaint(() => renderVentas(document.getElementById('page')));
}

function ventaPuedeReutilizarNumero(sale) {
  return !!sale &&
    sale.type === 'factura' &&
    sale.status === 'completed' &&
    Number(sale.customer_id) === 1 &&
    !String(sale.ncf || '').trim() &&
    !String(sale.ecf_status || '').trim() &&
    !String(sale.import_source || '').trim() &&
    ['factura_contado', 'factura_historica'].includes(String(sale.document_kind || '')) &&
    !Number(sale.has_product_correction || 0) &&
    Number(sale.adjustment_addition_total || 0) === 0 &&
    Number(sale.operation_credit_total || 0) === 0;
}

let _ventasAnulacionSale = null;

async function openAnulacionModal(ref) {
  const s = await ventasResolveSale(ref);
  if (!s) { toast('Documento no encontrado', 'err'); return; }
  _ventasAnulacionSale = s;
  const isReturn = s.type === 'devolucion';
  const isMonetaryCredit = isReturn && s.correction_kind === 'monetary_credit';
  let cancellationOptions = null;
  if (!isReturn) {
    const response = await window.api.sales.getCancellationOptions({
      id: Number(s.id), requestUserId: user.id,
    }).catch(() => null);
    if (!response?.ok) {
      toast(response?.error || 'No se pudieron verificar los abonos de esta factura', 'err');
      return;
    }
    cancellationOptions = response.data;
  }
  const activePayments = cancellationOptions?.payments || [];
  const canRegisterAgain = !isReturn && ventaPuedeReutilizarNumero(s);
  // Con NCF (no e-CF) también puede rehacerse, conservando su comprobante.
  const canReissueWithNcf = !isReturn && s.type === 'factura' && !!String(s.ncf || '').trim() &&
    !String(s.ecf_status || '').trim() && ['admin', 'superadmin'].includes(user?.role);
  const paidAmount = Number(cancellationOptions?.paymentAmount || 0);
  const cancellationOperationId = activePayments.length
    ? ventasCorrectionKey('cancel-payments', s.id) : '';
  const eligibleTargets = (cancellationOptions?.targets || []).filter(row => row.canReceiveAll);
  openModal(`
    <div class="modal-title">Anular ${isMonetaryCredit ? 'Nota de crédito' : isReturn ? 'Devolución' : 'Venta'} ${facturaLabel(s)}</div>
    <div class="modal-sub" style="color:var(--red)">
      ${isMonetaryCredit
        ? 'Se revertirá el reembolso o la reducción de la cuenta por cobrar. El inventario permanecerá intacto.'
        : isReturn
        ? 'Se retirará del inventario la mercancía repuesta y se restaurará la cuenta por cobrar cuando corresponda.'
        : 'Esta acción revierte inventario, caja y contabilidad. El documento dejará de aparecer en Ventas.'}
    </div>
    ${activePayments.length ? `
      <div class="alrt w" style="margin-top:14px">
        <div class="alrt-dot w"></div>
        <div>
          <div class="alrt-title">Esta factura tiene ${activePayments.length} abono(s) vigente(s) por ${fmt(paidAmount)}</div>
          <div class="alrt-sub">
            Elige qué hacer con ese dinero. La decisión quedará fija en la cuenta del cliente y en Auditoría.
          </div>
        </div>
      </div>
      <input type="hidden" id="anul-payment-operation" value="${ventasEsc(cancellationOperationId)}"/>
      <div style="display:grid;gap:8px;margin-top:10px">
        <label style="display:flex;gap:9px;padding:10px;border:1px solid var(--line);border-radius:8px;cursor:${eligibleTargets.length ? 'pointer' : 'default'};opacity:${eligibleTargets.length ? '1' : '.55'}">
          <input type="radio" name="anul-payment-disposition" value="reapply" ${eligibleTargets.length ? '' : 'disabled'}
            onchange="document.getElementById('anul-payment-target').disabled=false"/>
          <span style="flex:1"><strong>Aplicarlo a otra factura pendiente</strong>
            <small style="display:block;color:var(--muted2);margin-top:3px">El recibo conserva su dinero y cambia únicamente la factura cubierta.</small>
            <select class="inp" id="anul-payment-target" disabled style="margin-top:7px">
              <option value="">Selecciona la factura</option>
              ${eligibleTargets.map(row => `<option value="${row.id}">${ventasEsc(row.documentNumber)} · ${fmt(row.pending)} pendiente</option>`).join('')}
            </select>
            ${eligibleTargets.length ? '' : '<small style="display:block;color:var(--amber);margin-top:5px">No existe otra factura con saldo suficiente para recibir el monto completo.</small>'}
          </span>
        </label>
        <label style="display:flex;gap:9px;padding:10px;border:1px solid var(--line);border-radius:8px;cursor:pointer">
          <input type="radio" name="anul-payment-disposition" value="favor"
            onchange="document.getElementById('anul-payment-target').disabled=true"/>
          <span><strong>Dejarlo anotado a favor del cliente</strong>
            <small style="display:block;color:var(--muted2);margin-top:3px">No modifica el balance ni crea crédito disponible. Queda visible hasta que se gestione deliberadamente.</small>
          </span>
        </label>
        <label style="display:flex;gap:9px;padding:10px;border:1px solid var(--line);border-radius:8px;cursor:pointer">
          <input type="radio" name="anul-payment-disposition" value="void"
            onchange="document.getElementById('anul-payment-target').disabled=true"/>
          <span><strong>Anular todo, incluido el abono</strong>
            <small style="display:block;color:var(--muted2);margin-top:3px">${cancellationOptions?.hasImportedPayments
              ? 'Los abonos históricos se revierten en la cuenta, sin crear una salida de caja. Los cobros hechos en VELO sí se revierten en la caja actual.'
              : 'Revierte el cobro en la caja actual. Si el recibo cubre otras facturas, esas partes permanecen intactas.'}</small>
            ${cancellationOptions?.hasClosedCashSession ? '<small style="display:block;color:var(--amber);margin-top:4px">El turno original está cerrado: no se modificará; el reverso quedará en la caja actual abierta.</small>' : ''}
          </span>
        </label>
      </div>` : ''}
    ${canRegisterAgain ? `
      <div style="margin-top:12px;padding:8px 10px;border:1px solid var(--line);
                  border-radius:8px;background:var(--surface2);font-size:11px;color:var(--muted2)">
        Al registrarla nuevamente se copiarán sus productos al POS y se conservará
        <strong style="color:var(--text)">${ventasEsc(s.document_number_fmt || facturaLabel(s))}</strong>.
        La factura anulada seguirá guardada como antecedente.
      </div>` : ''}
    ${!isReturn && String(s.ncf || '').trim() ? `
      <div class="fg mt14" style="padding:10px 12px;border:1px solid var(--amber-line);border-radius:8px;background:var(--amber-bg)">
        <label style="display:flex;gap:9px;align-items:flex-start;cursor:pointer;font-size:12px">
          <input type="checkbox" id="anul-reuse-ncf" style="width:16px;height:16px;margin-top:1px;flex-shrink:0"/>
          <span>
            <strong>Reutilizar el comprobante ${ventasEsc(s.ncf)}</strong>
            <span style="display:block;color:var(--muted2);font-size:11px;margin-top:3px;line-height:1.5">
              Marca esto <strong>solo</strong> si el comprobante <strong>no se entregó ni se reportó</strong> al cliente
              (p. ej. error de RNC detectado a tiempo). El NCF volverá a la cola y lo tomará la próxima factura.<br>
              Si lo dejas sin marcar, el comprobante queda <strong>anulado en el 608</strong> — lo correcto y recomendado.
            </span>
          </span>
        </label>
      </div>` : ''}
    <div class="fg mt14">
      <label class="lbl">Motivo de anulación *</label>
      <input class="inp" id="anul-reason" type="text"
             placeholder="Error en factura, devolución total..."/>
    </div>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-red" onclick="confirmarAnulacion(${s.id})"
        >
        ${svg('xmark')} ${activePayments.length ? 'Continuar anulación' : 'Solo anular'}
      </button>
      ${canRegisterAgain ? `
        <button class="btn btn-dark" onclick="confirmarAnulacion(${s.id},true)"
          >
          ${svg('receipt')} Anular y registrar nuevamente
        </button>` : ''}
      ${canReissueWithNcf ? `
        <button class="btn btn-dark" onclick="confirmarAnulacion(${s.id},false,true)"
          title="Anula la factura y la abre en el POS para corregirla con su mismo comprobante ${ventasEsc(s.ncf)}">
          ${svg('return')} Anular y registrar con el mismo NCF
        </button>` : ''}
    </div>
  `, 'ventas-mobile-modal');
}

async function confirmarAnulacion(saleId, registerAgain = false, reissueWithNcf = false) {
  if (window._veloSaleCancellationPending) return;
  const targetSale = (DB.sales || []).find(row => Number(row.id) === Number(saleId))
    || (Number(_ventasAnulacionSale?.id) === Number(saleId) ? _ventasAnulacionSale : null);
  const isMonetaryCredit = targetSale?.type === 'devolucion' &&
    targetSale?.correction_kind === 'monetary_credit';
  const reason = document.getElementById('anul-reason')?.value?.trim();
  if (!reason) { toast('El motivo es requerido', 'err'); return; }
  const paymentOperationInput = document.getElementById('anul-payment-operation');
  const paymentDisposition = document.querySelector(
    'input[name="anul-payment-disposition"]:checked'
  )?.value || '';
  const targetSaleId = Number(document.getElementById('anul-payment-target')?.value) || null;
  if (paymentOperationInput && !paymentDisposition) {
    toast('Elige qué hacer con los abonos antes de continuar', 'w');
    return;
  }
  if (paymentDisposition === 'reapply' && !targetSaleId) {
    toast('Selecciona la factura que recibirá el abono', 'w');
    return;
  }
  let replacementSource = null;
  if (registerAgain) {
    replacementSource = await window.api.sales.getById({ id: saleId }).catch(() => null);
    if (!ventaPuedeReutilizarNumero(replacementSource || targetSale)) {
      toast('Esta factura no cumple las condiciones para reutilizar su número', 'err');
      return;
    }
  }

  // Reutilizar el NCF solo si el operador lo confirmó (comprobante no entregado/reportado).
  const reuseNcf = !!document.getElementById('anul-reuse-ncf')?.checked;
  if (reissueWithNcf && reuseNcf) {
    toast('Para registrarla con el mismo NCF, desmarca "Reutilizar el comprobante": ese NCF lo tomará la factura corregida', 'w');
    return;
  }

  window._veloSaleCancellationPending = true;
  const modalButtons = [...document.querySelectorAll('.modal-foot button')];
  modalButtons.forEach(button => { button.disabled = true; });
  let result;
  try {
    const request = {
      id: saleId, reason, requestUserId: user.id, reuseNcf,
      paymentDisposition,
      targetSaleId,
      operationId: paymentOperationInput?.value || '',
    };
    try {
      result = await ventasAwaitPaymentAction(window.api.sales.cancel(request));
    } catch (originalError) {
      // El backend hace la anulación idempotente. Este segundo envío solo
      // recupera la confirmación si la primera respuesta se perdió.
      try {
        result = await ventasAwaitPaymentAction(window.api.sales.cancel(request), 3000);
        if (result?.ok) result.recovered = true;
      } catch {
        throw originalError;
      }
    }
  } catch (error) {
    toast('No se recibió confirmación de la anulación. Revisa el historial antes de reintentar.', 'err');
    modalButtons.forEach(button => { button.disabled = false; });
    window._veloSaleCancellationPending = false;
    return;
  }

  if (!result?.ok) {
    toast(result?.error || 'Error al anular', 'err');
    modalButtons.forEach(button => { button.disabled = false; });
    window._veloSaleCancellationPending = false;
    return;
  }
  window._veloSaleCancellationPending = false;

  closeModal();
  DB.sales = (DB.sales || []).filter(row => Number(row.id) !== Number(saleId));
  toast(`✓ ${isMonetaryCredit ? 'Nota de crédito' : result.isReturn ? 'Devolución' : 'Venta'} ${facturaLabel(targetSale || { id: saleId })} anulada`);
  if (result.overpayment > 0) {
    toast(`⚠ El cliente ya había pagado de más por esta factura — excedente de ${fmt(result.overpayment)} a revisar manualmente (reembolso o crédito)`, 'w');
  }
  ventasSendEcfNote(result);
  if (Number(result.paymentAmount || 0) > 0) {
    window._cliAccountCache = null;
    const destination = result.disposition === 'reapply'
      ? 'aplicado a la factura seleccionada'
      : result.disposition === 'favor'
        ? 'anotado a favor del cliente'
        : 'anulado junto con el recibo';
    toast(`✓ ${fmt(result.paymentAmount)} ${destination}`);
  }
  if (reissueWithNcf && !result.isReturn) {
    ventasRefreshAfterMutation({
      view: 'sales', products: true,
      customers: Number(result.paymentAmount || 0) > 0,
      payments: Number(result.paymentAmount || 0) > 0,
    });
    const reissue = await window.api.sales.reuseNcfModel({ id: saleId, requestUserId: user.id }).catch(() => null);
    if (reissue?.ok && reissue.data?.eligible) {
      ventasOpenReuseNcfInPOS(reissue.data, reason);
    } else {
      toast(reissue?.data?.reasons?.[0] || reissue?.error ||
        'La factura quedó anulada, pero no se pudo abrir con su NCF', 'w');
    }
    return;
  }
  if (registerAgain && replacementSource) {
    window._pendingPOSResaleCart = {
      replacementOfSaleId: Number(saleId),
      replacementDocumentNumber:
        replacementSource.document_number_fmt || facturaLabel(replacementSource),
      priceMode: replacementSource.price_mode || 'retail',
      discountPct: replacementSource.discount_pct || 0,
      charges: replacementSource.charges || [],
      notes: replacementSource.notes || '',
      customer: {
        id: 1,
        name: replacementSource.customer_name || 'Consumidor Final',
        rnc: '',
      },
      items: (replacementSource.items || []).map(item => ({
        ...item,
        source_sale_id: Number(saleId),
        source_item_id: item.id || null,
      })),
    };
    ventasRefreshAfterMutation({
      range: result.isReturn ? 'all' : ventasRange,
      view: result.isReturn ? null : 'sales', products: true,
      customers: !!result.isReturn || Number(result.paymentAmount || 0) > 0,
      payments: Number(result.paymentAmount || 0) > 0,
    });
    routeTo('pos');
    return;
  }
  if (result.isReturn) veloRepaint(() => renderDevoluciones(document.getElementById('page')));
  else veloRepaint(() => renderVentas(document.getElementById('page')));
  ventasRefreshAfterMutation({
    range: result.isReturn ? 'all' : ventasRange,
    view: result.isReturn ? null : 'sales', products: true,
    customers: !!result.isReturn || Number(result.paymentAmount || 0) > 0,
    payments: Number(result.paymentAmount || 0) > 0,
    onDone: () => {
      if (typeof page === 'undefined') return;
      if (result.isReturn && page === 'devoluciones') {
        veloRepaint(() => renderDevoluciones(document.getElementById('page')));
      } else if (!result.isReturn && page === 'ventas') {
        veloRepaint(() => renderVentas(document.getElementById('page')));
      }
    },
  });
}

// ── Iniciar devolución desde historial ────────
async function iniciarDevolucionDesdeVenta(saleId) {
  window._devolucionFromSaleId = saleId;
  routeTo('devoluciones');
}

// ── Reimprimir ────────────────────────────────
async function reimprimirVenta(saleId) {
  const sale = await window.api.sales.getById({ id: saleId });
  if (!sale) { toast('Venta no encontrada', 'err'); return; }
  const adjustedCopy = ventasHasAdjustedCopy(sale);
  const originalTemplate = sale.print_template_id || '';
  const available = typeof PLANTILLAS !== 'undefined' ? PLANTILLAS : [];
  openModal(`<div class="modal-title">Reimprimir ${adjustedCopy ? 'factura ajustada' : documentTypeLabel(sale).toLowerCase()}</div>
    <div class="modal-sub">${ventasEsc(ventasHistoryReference(sale))} · Esta elección afecta solo esta copia; el documento original no cambia.</div>
    <div class="fg" style="margin-top:16px"><label class="lbl" for="ventas-reprint-template">Formato de impresión</label>
      <select class="inp" id="ventas-reprint-template">
        <option value="">${originalTemplate ? `Formato original · ${ventasEsc(available.find(p => p.id === originalTemplate)?.nombre || originalTemplate)}` : 'Formato configurado actualmente'}</option>
        ${available.map(p => `<option value="${ventasEsc(p.id)}">${ventasEsc(p.nombre)} · ${ventasEsc(p.tipo)}</option>`).join('')}
      </select></div>
    <p class="ts" style="margin:12px 0">${adjustedCopy
      ? 'La copia mostrará los productos, cantidades y total vigentes; no sustituye los comprobantes fiscales relacionados.'
      : 'La reimpresión quedará registrada en auditoría.'}</p>
    <div class="modal-foot"><button class="btn btn-out" id="ventas-reprint-cancel">Cancelar</button>
      <button class="btn btn-dark" id="ventas-reprint-confirm">${adjustedCopy ? 'Imprimir ajustada' : 'Continuar a impresión'}</button></div>`, 'ventas-mobile-modal');
  document.getElementById('ventas-reprint-cancel')?.addEventListener('click', closeModal);
  document.getElementById('ventas-reprint-confirm')?.addEventListener('click', () => {
    const selectedTemplate = document.getElementById('ventas-reprint-template')?.value || '';
    const payload = ventasPrintPayload(sale);
    if (selectedTemplate) {
      payload.print_template_id = selectedTemplate;
      if (selectedTemplate !== originalTemplate) {
        // Una plantilla distinta debe resolver su impresora y papel desde la
        // configuración actual, sin arrastrar la POS-80 de la venta original.
        payload.print_printer_name = '';
        payload.print_profile_id = '';
      }
    }
    closeModal();
    printReceipt(payload, true);
  });
}

function ventasPrintPayload(sale, { original = false } = {}) {
  const fecha = sale.original_sale_date || (sale.created_at || '').split('T')[0];
  const hora  = sale.created_at
    ? new Date(sale.created_at).toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit' }) : '';
  const _custPdf = (DB.customers || []).find(c => c.id === sale.customer_id);
  const adjustedCopy = !original && ventasHasAdjustedCopy(sale);
  const printItems = adjustedCopy ? sale.adjusted_items : (sale.items || []);
  const relatedDocuments = adjustedCopy
    ? (sale.adjustment_documents || []).map(document => facturaLabel(document)).filter(Boolean)
    : [];
  return {
    id: sale.id, date: fecha, time: hora, type: sale.type,
    adjusted_copy: adjustedCopy,
    adjusted_reference: adjustedCopy ? ventasHistoryReference(sale) : '',
    adjusted_reference_ncf: adjustedCopy ? (sale.ncf || '') : '',
    related_documents: relatedDocuments,
    correction_kind: sale.correction_kind || '',
    document_kind: sale.document_kind || '',
    document_number: sale.document_number,
    document_number_fmt: sale.document_number_fmt || '',
    receipt_document_number: sale.receipt_document_number,
    receipt_document_number_fmt: sale.receipt_document_number_fmt || '',
    numero_factura: sale.numero_factura, numero_factura_fmt: sale.numero_factura_fmt,
    due_date: sale.due_date || null, customer_id: sale.customer_id || null,
    customer_name: sale.customer_name || 'Consumidor Final', customer_rnc: sale.customer_rnc || _custPdf?.rnc || '',
    customer_address: sale.customer_address || _custPdf?.address || '',
    customer_phone: sale.customer_phone || _custPdf?.phone || '',
    customer_phone_type: sale.customer_phone_type || 'telefono',
    customer_email: sale.customer_email || _custPdf?.billing_email || _custPdf?.email || '',
    customer_type: sale.customer_type || _custPdf?.customer_type || 'person',
    customer_trade_name: sale.customer_trade_name || _custPdf?.trade_name || '',
    customer_contact_id: sale.customer_contact_id || null,
    customer_contact_name: sale.customer_contact_name || '',
    customer_contact_document: sale.customer_contact_document || '',
    customer_contact_role: sale.customer_contact_role || '',
    customer_contact_phone: sale.customer_contact_phone || '',
    customer_contact_email: sale.customer_contact_email || '',
	    items: printItems.map(i => ({
	      product_code: ventasItemCode(i),
	      product_name: ventasDisplayProductName(i.product_name), qty: i.qty, unit_price: i.unit_price, unit_cost: i.unit_cost || 0,
	      subtotal: i.subtotal, taxable: i.taxable, tax_pct: i.tax_pct,
	      tax_amt: i.tax_amt, net_subtotal: i.net_subtotal,
	    })),
    charges: sale.charges || [],
    additional_charges_total: sale.additional_charges_total || 0,
    // La reimpresión conserva la convención con la que se emitió la factura.
    charges_in_subtotal: Number(sale.charges_in_subtotal) === 1 ? 1 : 0,
    display_currency: sale.display_currency || 'DOP',
    display_exchange_rate: sale.display_exchange_rate || 1,
    display_amount: sale.display_amount || 0,
    subtotal: adjustedCopy ? sale.adjusted_subtotal : sale.subtotal,
    discount_pct: adjustedCopy ? 0 : (sale.discount_pct || 0),
    discount_amt: adjustedCopy ? 0 : (sale.discount_amt || 0),
    tax_amt: adjustedCopy ? sale.adjusted_tax_amt : (sale.tax_amt || 0),
    total: adjustedCopy ? sale.operation_total : sale.total,
    trade_in_amount: adjustedCopy ? 0 : (sale.trade_in_amount || 0),
    // La corrección no cambia la forma de pago original. Una factura a crédito
    // debe continuar identificándose como crédito y pendiente en la copia del cliente.
    payment_method: sale.payment_method,
    payment_amount: sale.payment_amount, balance_after_payment: sale.balance_after_payment,
    receipt_number: sale.last_receipt_number, receipt_numbers: sale.receipt_numbers,
    transaction_number: sale.document_number_fmt || sale.id,
    // La explicación de correcciones y los documentos relacionados quedan en
    // el historial interno; no se imprimen como observaciones al cliente.
    notes: adjustedCopy ? '' : (sale.notes || ''),
    ecf_environment: sale.ecf_environment,
    ecf_status: sale.ecf_status,
    ecf_qr: sale.ecf_qr,
    ecf_security_code: sale.ecf_security_code,
    ecf_signed_date: sale.ecf_signed_date,
    ecf_print_payload: sale.ecf_print_payload,
    ecf_note_status: sale.ecf_note_status,
    ecf_note_qr: sale.ecf_note_qr,
    ecf_note_security_code: sale.ecf_note_security_code,
    ecf_note_signed_date: sale.ecf_note_signed_date,
    ecf_note_environment: sale.ecf_note_environment,
    ecf_note_payload: sale.ecf_note_payload,
    cajero: sale.cajero, ncf: sale.ncf || '', tax_pct: sale.tax_pct, modifies_ncf: sale.modifies_ncf || '',
    salesperson_id: sale.salesperson_id || null,
    salesperson_name: sale.salesperson_name || '',
    salesperson_code: sale.salesperson_code || '',
    original_sale_id: sale.original_sale_id || null,
    correction_kind: sale.correction_kind || '',
    original_document_number_fmt: sale.original_document_number_fmt || '',
    original_numero_factura: sale.original_numero_factura,
    original_numero_factura_fmt: sale.original_numero_factura_fmt,
    print_printer_name: sale.print_printer_name || '',
    print_profile_id: sale.print_profile_id || '',
    print_template_id: sale.print_template_id || '',
    print_copies: sale.print_copies || 1,
  };
}

function ventasCorrectionKey(kind, saleId) {
  if (globalThis.crypto?.randomUUID) return `${kind}:${saleId}:${crypto.randomUUID()}`;
  return `${kind}:${saleId}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
}

function ventasCorrectionAction({ icon, title, description, enabled, onclick, tone = '' }) {
  return `
    <button type="button" class="btn btn-out" ${enabled ? `onclick="${onclick}"` : 'disabled'}
      style="height:auto;min-height:76px;text-align:left;display:flex;align-items:flex-start;gap:10px;padding:12px;${enabled ? '' : 'opacity:.55'}">
      <span style="color:${tone || 'var(--blue)'};margin-top:2px">${svg(icon)}</span>
      <span><strong style="display:block;margin-bottom:3px">${ventasEsc(title)}</strong>
      <small style="display:block;white-space:normal;line-height:1.35;color:var(--muted2)">${ventasEsc(description)}</small></span>
    </button>`;
}

async function openFacturaCorreccion(saleId) {
  const preview = await window.api.sales.corrections.getImpact({
    id: saleId,
    requestUserId: user.id,
  });
  if (!preview?.ok) return toast(preview?.error || 'No se pudo evaluar la factura', 'err');
  const ctx = preview.data;
  const sale = ctx.sale;
  const perms = new Set(ctx.permissions || []);
  const active = sale.type === 'factura' && sale.status === 'completed';
  const correctable = sale.type === 'factura' && sale.status !== 'cancelled';
  const canCorrect = perms.has('sales.correct');
  const canReturn = perms.has('sales.request_return') && active;
  const canCancel = perms.has('sales.cancel') && active;
  const canAudit = perms.has('sales.view_audit');
  const fiscalLocked = !!ctx.fiscal;
  const canReplace = canCorrect && active && !fiscalLocked && perms.has('sales.replace_invoice') &&
    !['debit_note', 'product_addition'].includes(sale.correction_kind);
  // Sobre un e-CF aceptado, la nota de débito es la E33; si no está aceptado, sigue bloqueada.
  const ecfAcceptedForDebit = !fiscalLocked || ['Aceptado', 'Aceptado Condicional'].includes(ctx.fiscal?.estado);
  const canDebit = canCorrect && active && ecfAcceptedForDebit &&
    perms.has('sales.issue_debit_note') && sale.correction_kind !== 'debit_note';
  const canChangeMethod = canCorrect && active &&
    ['efectivo', 'tarjeta', 'transferencia'].includes(String(sale.payment_method || '').toLowerCase());

  openModal(`
    <div class="modal-title">Corregir / ajustar factura</div>
    <div class="modal-sub">${facturaLabel(sale)} · ${ventasEsc(sale.ncf || 'Sin NCF')} · ${ventasEsc(sale.customer_name || 'Consumidor Final')}</div>
    <div class="alrt a" style="margin-bottom:14px">
      <div>
        <div class="alrt-title">La factura emitida no se sobrescribe</div>
        <div class="alrt-sub">Cada acción conserva el comprobante, los datos originales y las fechas reales de pagos, caja, contabilidad y emisión fiscal.</div>
      </div>
    </div>
    <div class="g2" style="gap:8px">
      ${ventasCorrectionAction({
        icon: 'calendar', title: 'Cambiar fecha de venta',
        description: active && perms.has('sales.change_date')
          ? 'Mueve la factura en Ventas, dashboards, reportes comerciales e inventario operativo.'
          : 'Requiere una factura activa y el permiso sales.change_date.',
        enabled: canCorrect && active && perms.has('sales.change_date'),
        onclick: `closeModal();openVentaDateModal(${sale.id})`,
      })}
      ${ventasCorrectionAction({
        icon: 'edit', title: 'Editar información administrativa',
        description: 'Notas internas, orden, chofer, ruta, entrega y etiquetas; nunca datos fiscales o totales.',
        enabled: canCorrect && perms.has('sales.edit_internal_data') && sale.status !== 'cancelled',
        onclick: `closeModal();openVentaAdminModal(${sale.id})`,
      })}
      ${ventasCorrectionAction({
        icon: 'return', title: 'Corregir productos o cantidades',
        description: canCorrect && correctable
          ? 'Agrega, aumenta, reduce o quita productos en una sola pantalla; Velo genera los documentos relacionados.'
          : 'Requiere una factura disponible y permiso para corregir.',
        enabled: canCorrect && correctable,
        onclick: `closeModal();openVentaProductCorrection(${sale.id})`,
        tone: 'var(--amber)',
      })}
      ${ventasCorrectionAction({
        icon: 'dollar', title: 'Aplicar descuento posterior',
        description: canReturn
          ? 'Emite una nota de crédito por importe, reembolsa o reduce la cuenta del cliente y no mueve inventario.'
          : 'No disponible para este estado o permiso.',
        enabled: canReturn && perms.has('sales.issue_credit_note'),
        onclick: `closeModal();openVentaMonetaryCredit(${sale.id})`,
        tone: 'var(--amber)',
      })}
      ${ventasCorrectionAction({
        icon: 'return', title: 'Registrar devolución o reembolso',
        description: canReturn ? 'Permite devolución parcial o total y su compensación de inventario/CxC.' : 'No disponible para este estado o permiso.',
        enabled: canReturn,
        onclick: `closeModal();iniciarDevolucionDesdeVenta(${sale.id})`,
        tone: 'var(--amber)',
      })}
      ${ventasCorrectionAction({
        icon: 'card', title: 'Cambiar método de pago',
        description: canChangeMethod
          ? 'Corrige efectivo, tarjeta o transferencia: mueve el cobro entre caja y banco y rehace el asiento. La fecha del cobro no cambia.'
          : 'Solo para facturas activas cobradas al contado en efectivo, tarjeta o transferencia.',
        enabled: canChangeMethod,
        onclick: `closeModal();openVentaPaymentMethodChange(${sale.id})`,
      })}
      ${ventasCorrectionAction({
        icon: 'list', title: 'Registrar nota de crédito',
        description: canReturn ? 'Crea una nota de crédito monetaria vinculada (B04 cuando corresponde), sin registrar una devolución física.' : 'Requiere permiso sales.issue_credit_note y factura activa.',
        enabled: canReturn && perms.has('sales.issue_credit_note'),
        onclick: `closeModal();openVentaMonetaryCredit(${sale.id})`,
        tone: 'var(--amber)',
      })}
      ${ventasCorrectionAction({
        icon: 'plus', title: 'Nota de débito / cargo posterior',
        description: !ecfAcceptedForDebit
          ? 'El e-CF aún no está aceptado por la DGII: consulta su estado antes de emitir la nota de débito.'
          : canDebit
            ? 'Cobra flete, intereses o una diferencia sin tocar la factura: emite una nota de débito (B03 si la factura tiene NCF).'
            : 'Requiere una factura activa y el permiso sales.issue_debit_note.',
        enabled: canDebit,
        onclick: `closeModal();openVentaDebitNote(${sale.id})`,
        tone: 'var(--amber)',
      })}
      ${ventasCorrectionAction({
        icon: 'xmark', title: 'Anular factura',
        description: canCancel ? 'Genera reversos controlados sin borrar el documento ni reutilizar su secuencia.' : 'Requiere permiso sales.cancel y factura activa.',
        enabled: canCancel,
        onclick: `closeModal();openVentaCancellationFromCorrection(${sale.id})`,
        tone: 'var(--red)',
      })}
      ${ventasCorrectionAction({
        icon: 'edit', title: 'Sustituir factura',
        description: canReplace
          ? 'Rehace la factura con otro cliente, RNC o comprobante: nota de crédito por la original y factura nueva desde el POS; el dinero ya recibido pasa a la nueva.'
          : 'Requiere una factura activa y el permiso sales.replace_invoice.',
        enabled: canReplace,
        onclick: `closeModal();openVentaReplacement(${sale.id})`,
        tone: 'var(--amber)',
      })}
      ${ventasCorrectionAction({
        icon: 'list', title: 'Ver historial de cambios',
        description: canAudit ? 'Línea de tiempo inmutable con valores anteriores, nuevos, usuarios y documentos.' : 'Requiere permiso sales.view_audit.',
        enabled: canAudit,
        onclick: `closeModal();openVentaCorrectionsHistory(${sale.id})`,
      })}
    </div>
    <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cerrar</button></div>
  `, 'modal-xl ventas-mobile-modal');
}

const VENTAS_METHOD_LABELS = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };

async function openVentaPaymentMethodChange(saleId) {
  const response = await window.api.sales.corrections.getPaymentMethodModel({
    id: saleId,
    requestUserId: user.id,
  });
  if (!response?.ok) return toast(response?.error || 'No se pudo preparar el cambio', 'err');
  const model = response.data;
  const sale = model.sale;
  const current = String(sale.payment_method || '').toLowerCase();
  if (!model.eligible) {
    openModal(`
      <div class="modal-title">Cambiar método de pago</div>
      <div class="modal-sub">${facturaLabel(sale)} · ${ventasEsc(VENTAS_METHOD_LABELS[current] || current)}</div>
      <div class="alrt r" style="margin-bottom:12px"><div>
        <div class="alrt-title">No se puede cambiar el método de esta factura</div>
        <div class="alrt-sub">${model.reasons.map(row => ventasEsc(row.message)).join('<br/>')}</div>
      </div></div>
      <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cerrar</button></div>
    `, 'ventas-mobile-modal');
    return;
  }
  window._ventaPaymentMethodChange = {
    model,
    idempotencyKey: ventasCorrectionKey('payment-method', sale.id),
  };
  const options = model.methods.filter(method => method !== current)
    .map(method => `<option value="${method}">${VENTAS_METHOD_LABELS[method]}</option>`).join('');
  const accountOptions = type => model.accounts.filter(row => row.type === type)
    .map(row => `<option value="${row.id}">${ventasEsc(row.name)}${row.bank_name ? ` · ${ventasEsc(row.bank_name)}` : ''}</option>`).join('');
  openModal(`
    <div class="modal-title">Cambiar método de pago</div>
    <div class="modal-sub">${facturaLabel(sale)} · cobrado en ${ventasEsc(VENTAS_METHOD_LABELS[current] || current)} · ${fmt(model.amount)}</div>
    <div class="alrt a" style="margin-bottom:12px"><div>
      <div class="alrt-title">El total, el comprobante y la fecha del cobro no cambian</div>
      <div class="alrt-sub">${model.cashClosed
        ? 'La caja de esta venta ya cerró: su cuadre se conserva tal cual. Se corrigen el banco y la contabilidad.'
        : 'La caja de esta venta sigue abierta: su cuadre esperará el método correcto.'}
        Se anula el cobro en la cuenta anterior, se registra en la nueva y se rehace el asiento.</div>
    </div></div>
    <div class="g2">
      <div class="fg"><label class="lbl">Método correcto *</label>
        <select class="inp" id="vpm-method" onchange="ventasPaymentMethodToggle()">${options}</select>
      </div>
      <div class="fg" id="vpm-bank-wrap"><label class="lbl">Cuenta bancaria que recibió *</label>
        <select class="inp" id="vpm-bank"><option value="">Selecciona…</option>${accountOptions('banco')}</select>
      </div>
      <div class="fg" id="vpm-card-wrap"><label class="lbl">Marca de la tarjeta *</label>
        <input class="inp" id="vpm-card-brand" maxlength="40" placeholder="Visa, Mastercard…"/>
      </div>
      <div class="fg" id="vpm-last4-wrap"><label class="lbl">Últimos 4 dígitos</label>
        <input class="inp" id="vpm-card-last4" maxlength="4" inputmode="numeric"/>
      </div>
      <div class="fg" id="vpm-ref-wrap"><label class="lbl">Referencia</label>
        <input class="inp" id="vpm-reference" maxlength="120" placeholder="Número de transferencia o aprobación"/>
      </div>
    </div>
    <div class="fg"><label class="lbl">Motivo específico *</label>
      <input class="inp" id="vpm-reason" maxlength="500" placeholder="Ej.: el cliente pagó por transferencia y se registró como efectivo"/>
    </div>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-dark" onclick="ventasConfirmPaymentMethodChange()">${svg('check')} Cambiar método</button>
    </div>
  `, 'ventas-mobile-modal');
  ventasPaymentMethodToggle();
}

function ventasPaymentMethodToggle() {
  const method = document.getElementById('vpm-method')?.value || '';
  const show = (id, visible) => { const el = document.getElementById(id); if (el) el.style.display = visible ? '' : 'none'; };
  show('vpm-bank-wrap', method === 'transferencia');
  show('vpm-card-wrap', method === 'tarjeta');
  show('vpm-last4-wrap', method === 'tarjeta');
  show('vpm-ref-wrap', method !== 'efectivo');
}

function ventasConfirmPaymentMethodChange() {
  const state = window._ventaPaymentMethodChange;
  if (!state?.model) return;
  const method = document.getElementById('vpm-method')?.value || '';
  const request = {
    newMethod: method,
    financialAccountId: method === 'transferencia' ? Number(document.getElementById('vpm-bank')?.value) || null : null,
    cardBrand: method === 'tarjeta' ? document.getElementById('vpm-card-brand')?.value?.trim() || '' : '',
    cardLast4: method === 'tarjeta' ? document.getElementById('vpm-card-last4')?.value?.trim() || '' : '',
    reference: method !== 'efectivo' ? document.getElementById('vpm-reference')?.value?.trim() || '' : '',
    reason: document.getElementById('vpm-reason')?.value?.trim() || '',
  };
  if (method === 'transferencia' && !request.financialAccountId) return toast('Selecciona la cuenta bancaria', 'w');
  if (method === 'tarjeta' && !request.cardBrand) return toast('Indica la marca de la tarjeta', 'w');
  if (request.reason.length < 5) return toast('Escribe un motivo específico', 'w');
  state.request = request;
  const current = String(state.model.sale.payment_method || '').toLowerCase();
  confirmModal(
    `<strong>Cambiar método de pago</strong><br/><br/>
     ${facturaLabel(state.model.sale)} · ${fmt(state.model.amount)}<br/>
     De <strong>${ventasEsc(VENTAS_METHOD_LABELS[current] || current)}</strong>
     a <strong>${ventasEsc(VENTAS_METHOD_LABELS[method] || method)}</strong><br/>
     Motivo: <strong>${ventasEsc(request.reason)}</strong>`,
    () => ventasSubmitPaymentMethodChange(),
    'Cambiar método',
    'btn-dark'
  );
}

async function ventasSubmitPaymentMethodChange() {
  const state = window._ventaPaymentMethodChange;
  if (!state?.model || !state.request) return;
  const result = await window.api.sales.corrections.changePaymentMethod({
    id: state.model.sale.id,
    ...state.request,
    expectedRevision: Number(state.model.sale.revision || 0),
    idempotencyKey: state.idempotencyKey,
    requestUserId: user.id,
  });
  if (!result?.ok) return toast(result?.error || 'No se pudo cambiar el método de pago', 'err');
  window._ventaPaymentMethodChange = null;
  toast(`✓ Método de pago cambiado a ${VENTAS_METHOD_LABELS[result.newMethod] || result.newMethod}`);
  ventasRefreshAfterMutation({
    range: 'all', view: null, products: false, customers: false,
    onDone: () => {
      if (typeof page !== 'undefined' && page === 'ventas') {
        veloRepaint(() => renderVentas(document.getElementById('page')));
      }
    },
  });
}

async function openVentaReuseNcf(saleId) {
  const response = await window.api.sales.reuseNcfModel({ id: saleId, requestUserId: user.id });
  if (!response?.ok) return toast(response?.error || 'No se pudo preparar el registro', 'err');
  const model = response.data;
  const sale = model.sale;
  if (!model.eligible) {
    openModal(`
      <div class="modal-title">Registrar nuevamente con el mismo NCF</div>
      <div class="modal-sub">${facturaLabel(sale)} · ${ventasEsc(sale.ncf || 'Sin NCF')}</div>
      <div class="alrt r" style="margin-bottom:12px"><div>
        <div class="alrt-title">No se puede reutilizar este comprobante</div>
        <div class="alrt-sub">${model.reasons.map(ventasEsc).join('<br/>')}</div>
      </div></div>
      <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cerrar</button></div>
    `, 'ventas-mobile-modal');
    return;
  }
  window._ventaReuseNcf = { model };
  openModal(`
    <div class="modal-title">Registrar nuevamente con el mismo NCF</div>
    <div class="modal-sub">${facturaLabel(sale)} anulada · ${ventasEsc(sale.customer_name || 'Consumidor Final')} · ${fmt(sale.total)}</div>
    <div class="alrt b" style="margin-bottom:10px"><div>
      <div class="alrt-title">La factura nueva llevará el ${ventasEsc(model.ncf)}</div>
      <div class="alrt-sub">Se abre el POS con sus artículos para corregir cantidades, precios o tasa. Mismo cliente y mismo tipo (${ventasEsc(model.ncfType)}). El comprobante conserva su fecha fiscal (${fdate(model.fiscalDate)}), sale del 608 y vuelve al 607 de ese mes con el monto corregido. Solo se puede hacer una vez.</div>
    </div></div>
    <div class="alrt a" style="margin-bottom:10px"><div>
      <div class="alrt-title">Si el 607 de ${ventasEsc(String(model.fiscalDate).slice(0, 7))} ya se envió a la DGII</div>
      <div class="alrt-sub">El monto de este comprobante cambia respecto a lo reportado: habrá que rectificar ese mes.</div>
    </div></div>
    ${model.favorAmount > 0 ? `<div class="alrt w" style="margin-bottom:10px"><div>
      <div class="alrt-title">La anulación dejó ${fmt(model.favorAmount)} anotado a favor del cliente</div>
      <div class="alrt-sub">Si la factura nueva es a crédito, ese dinero se aplica automáticamente a ella: sus abonos quedan asignados y el saldo baja. Al contado, el dinero sigue anotado a favor.</div>
    </div></div>` : ''}
    <div class="fg"><label class="lbl">Motivo específico *</label>
      <input class="inp" id="vrn-reason" maxlength="500" placeholder="Ej.: se facturó con una tasa equivocada"/>
    </div>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-dark" onclick="ventasStartReuseNcf()">${svg('return')} Abrir en el POS</button>
    </div>
  `, 'ventas-mobile-modal');
}

function ventasStartReuseNcf() {
  const state = window._ventaReuseNcf;
  if (!state?.model) return;
  const reason = document.getElementById('vrn-reason')?.value?.trim() || '';
  if (reason.length < 5) return toast('Escribe un motivo específico', 'w');
  window._ventaReuseNcf = null;
  closeModal();
  ventasOpenReuseNcfInPOS(state.model, reason);
}

// Abre en el POS una factura anulada para emitirla otra vez con su mismo NCF.
function ventasOpenReuseNcfInPOS(model, reason) {
  const sale = model.sale;
  const account = DB.customers.find(c => c.id === sale.customer_id);
  const payload = {
    reuseNcfOfSaleId: Number(sale.id),
    reuseNcf: model.ncf,
    reuseNcfType: model.ncfType,
    reuseNcfReason: reason,
    reuseNcfNumber: facturaLabel(sale),
    reuseNcfFavor: Number(model.favorAmount || 0),
    ncfType: model.ncfType,
    priceMode: sale.price_mode || 'retail',
    discountPct: Number(sale.discount_pct) || 0,
    paymentMethod: String(sale.payment_method || 'efectivo').toLowerCase(),
    charges: model.charges || [],
    notes: sale.notes || '',
    salespersonId: sale.salesperson_id || null,
    saleDate: sale.sale_date || today(),
    customer: {
      id: account?.id || sale.customer_id || 1,
      name: account?.name || sale.customer_name || 'Consumidor Final',
      rnc: account?.rnc || sale.customer_rnc || '',
      phone: sale.customer_phone || account?.phone || '',
      phoneType: sale.customer_phone_type || 'telefono',
      contactId: sale.customer_contact_id || null,
      contactName: sale.customer_contact_name || '',
      branchId: sale.customer_branch_id || null,
      branchName: sale.customer_branch_name || '',
    },
    items: (model.items || []).map(i => {
      const gift = Number(i.offer_is_gift) === 1 && Number(i.offer_original_amount) > 0;
      return {
        product_id: i.product_id,
        product_code: i.product_code || '',
        product_name: i.product_name,
        unit_cost: i.unit_cost || 0,
        unit_price: gift ? ventasRound2(Number(i.offer_original_amount) / (Number(i.qty) || 1)) : i.unit_price,
        offer_is_gift: gift ? 1 : 0,
        taxable: ventasTaxable(i) ? 1 : 0,
        tax_pct: ventasTaxable(i) ? ventasTaxPct(i) : 0,
        qty: i.qty,
      };
    }),
  };
  window._pendingPOSResaleCart = payload;
  routeTo('pos');
  setTimeout(() => {
    if (window._pendingPOSResaleCart === payload && typeof window.posLoadResaleCart === 'function' &&
        document.getElementById('cart-wrap')) {
      window._pendingPOSResaleCart = null;
      window.posLoadResaleCart(payload);
    }
  }, 180);
}

async function openVentaReplacement(saleId) {
  const response = await window.api.sales.corrections.getReplacementModel({ id: saleId, requestUserId: user.id });
  if (!response?.ok) return toast(response?.error || 'No se pudo preparar la sustitución', 'err');
  const model = response.data;
  const root = model.root;
  const method = String(root.payment_method || '').toLowerCase();
  if (!model.eligible) {
    openModal(`
      <div class="modal-title">Sustituir factura</div>
      <div class="modal-sub">${facturaLabel(root)} · ${ventasEsc(root.ncf || 'Sin NCF')}</div>
      <div class="alrt r" style="margin-bottom:12px"><div>
        <div class="alrt-title">Esta factura no se puede sustituir</div>
        <div class="alrt-sub">${model.reasons.map(row => ventasEsc(row.message)).join('<br/>')}</div>
      </div></div>
      <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cerrar</button></div>
    `, 'ventas-mobile-modal');
    return;
  }
  window._ventaReplacement = { model };
  openModal(`
    <div class="modal-title">Sustituir factura</div>
    <div class="modal-sub">${facturaLabel(root)} · ${ventasEsc(root.ncf || 'Sin NCF')} · ${ventasEsc(root.customer_name || 'Consumidor Final')} · ${fmt(root.total)}</div>
    <div class="alrt a" style="margin-bottom:12px"><div>
      <div class="alrt-title">Qué va a pasar</div>
      <div class="alrt-sub">
        1. Se abre el POS con los mismos artículos: corrige cliente, RNC, comprobante o lo que haga falta.<br/>
        2. Al confirmar, en una sola operación: se emite una nota de crédito${model.creditNoteWillBeFiscal ? ' B04' : ''} por toda la factura original (los artículos vuelven al inventario) y la factura nueva.<br/>
        3. ${method === 'credito'
          ? `La original se descuenta de la cuenta del cliente${model.paidApplied > 0 ? ` y sus abonos (${fmt(model.paidApplied)}) pasan a la factura nueva` : ''}.`
          : `El cobro se aplica a la nueva: cóbrala por ${ventasEsc(VENTAS_METHOD_LABELS[method] || method)}; en caja o banco solo se mueve la diferencia.`}
      </div>
    </div></div>
    <div class="fg"><label class="lbl">Motivo específico *</label>
      <input class="inp" id="vrp-reason" maxlength="500" placeholder="Ej.: el cliente necesita la factura a nombre de su empresa con B01"/>
    </div>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-dark" onclick="ventasStartReplacement()">${svg('edit')} Abrir en el POS</button>
    </div>
  `, 'ventas-mobile-modal');
}

function ventasStartReplacement() {
  const state = window._ventaReplacement;
  if (!state?.model) return;
  const reason = document.getElementById('vrp-reason')?.value?.trim() || '';
  if (reason.length < 5) return toast('Escribe un motivo específico', 'w');
  const root = state.model.root;
  const account = DB.customers.find(c => c.id === root.customer_id);
  const payload = {
    substitutesSaleId: Number(root.id),
    substitutesNumber: facturaLabel(root),
    substitutionReason: reason,
    priceMode: root.price_mode || 'retail',
    discountPct: Number(root.discount_pct) || 0,
    paymentMethod: String(root.payment_method || 'efectivo').toLowerCase(),
    financialAccountId: root.financial_account_id || null,
    charges: state.model.charges || [],
    notes: root.notes || '',
    salespersonId: root.salesperson_id || null,
    saleDate: today(),
    customer: {
      id: account?.id || root.customer_id || 1,
      name: account?.name || root.customer_name || 'Consumidor Final',
      rnc: account?.rnc || root.customer_rnc || '',
      phone: root.customer_phone || account?.phone || '',
      phoneType: root.customer_phone_type || 'telefono',
      contactId: root.customer_contact_id || null,
      contactName: root.customer_contact_name || '',
      branchId: root.customer_branch_id || null,
      branchName: root.customer_branch_name || '',
    },
    items: (state.model.items || []).map(i => {
      // La línea regalada se guardó en RD$0: vuelve con su precio regular y
      // marcada como regalo para que la oferta se conserve.
      const gift = Number(i.offer_is_gift) === 1 && Number(i.offer_original_amount) > 0;
      return {
        product_id: i.product_id,
        product_code: i.product_code || '',
        product_name: i.product_name,
        unit_cost: i.unit_cost || 0,
        unit_price: gift ? ventasRound2(Number(i.offer_original_amount) / (Number(i.qty) || 1)) : i.unit_price,
        offer_is_gift: gift ? 1 : 0,
        taxable: ventasTaxable(i) ? 1 : 0,
        tax_pct: ventasTaxable(i) ? ventasTaxPct(i) : 0,
        qty: i.qty,
      };
    }),
  };
  window._ventaReplacement = null;
  window._pendingPOSResaleCart = payload;
  closeModal();
  routeTo('pos');
  setTimeout(() => {
    if (window._pendingPOSResaleCart === payload && typeof window.posLoadResaleCart === 'function' &&
        document.getElementById('cart-wrap')) {
      window._pendingPOSResaleCart = null;
      window.posLoadResaleCart(payload);
    }
  }, 180);
}

async function openVentaDebitNote(saleId) {
  const response = await window.api.sales.corrections.getDebitNoteModel({ id: saleId, requestUserId: user.id });
  if (!response?.ok) return toast(response?.error || 'No se pudo preparar la nota de débito', 'err');
  const model = response.data;
  const root = model.root;
  window._ventaDebitNote = { model, idempotencyKey: ventasCorrectionKey('debit-note', root.id) };
  const settlementLabels = { credito: 'A la cuenta del cliente (crédito)', ...VENTAS_METHOD_LABELS };
  const settlements = model.settlements.filter(row => row !== 'credito' || model.canUseCredit)
    .map(row => `<option value="${row}">${ventasEsc(settlementLabels[row] || row)}</option>`).join('');
  const bankOptions = model.accounts.filter(row => row.type === 'banco')
    .map(row => `<option value="${row.id}">${ventasEsc(row.name)}${row.bank_name ? ` · ${ventasEsc(row.bank_name)}` : ''}</option>`).join('');
  openModal(`
    <div class="modal-title">Nota de débito / cargo posterior</div>
    <div class="modal-sub">${facturaLabel(root)} · ${ventasEsc(root.ncf || 'Sin NCF')} · ${ventasEsc(root.customer_name || 'Consumidor Final')}</div>
    <div class="alrt ${model.fiscal.willIssueNcf || !root.ncf ? 'b' : 'a'}" style="margin-bottom:12px"><div>
      <div class="alrt-title">La factura original no cambia</div>
      <div class="alrt-sub">${ventasEsc(model.fiscal.message)} El cargo nace como un documento propio (NDB) vinculado a esta factura.</div>
    </div></div>
    ${model.previous.length ? `<div class="ts" style="margin-bottom:10px">Notas de débito anteriores: ${model.previous.map(row => `${ventasEsc(row.document_number_fmt || '#' + row.id)} (${fmt(row.total)})`).join(', ')}</div>` : ''}
    <div class="g2">
      <div class="fg"><label class="lbl">Concepto *</label>
        <input class="inp" id="vdn-concept" maxlength="120" placeholder="Ej.: Flete, intereses por mora, diferencia de precio"/>
      </div>
      <div class="fg"><label class="lbl">Importe final (RD$) *</label>
        <input class="inp" id="vdn-amount" type="number" min="0.01" step="0.01" placeholder="0.00"/>
      </div>
      <div class="fg"><label class="lbl">ITBIS</label>
        <select class="inp" id="vdn-taxable">
          <option value="1">Incluye ITBIS ${Number(model.defaultTaxPct || 18)}%</option>
          <option value="0">Exento</option>
        </select>
      </div>
      <div class="fg"><label class="lbl">Cómo se cobra *</label>
        <select class="inp" id="vdn-settlement" onchange="ventasDebitNoteToggle()">${settlements}</select>
      </div>
      <div class="fg" id="vdn-bank-wrap"><label class="lbl">Cuenta bancaria *</label>
        <select class="inp" id="vdn-bank"><option value="">Selecciona…</option>${bankOptions}</select>
      </div>
      <div class="fg" id="vdn-card-wrap"><label class="lbl">Marca de la tarjeta *</label>
        <input class="inp" id="vdn-card-brand" maxlength="40" placeholder="Visa, Mastercard…"/>
      </div>
    </div>
    <div class="fg"><label class="lbl">Motivo específico *</label>
      <input class="inp" id="vdn-reason" maxlength="500" placeholder="Ej.: flete acordado con el cliente después de facturar"/>
    </div>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-dark" onclick="ventasConfirmDebitNote()">${svg('check')} Emitir nota de débito</button>
    </div>
  `, 'ventas-mobile-modal');
  ventasDebitNoteToggle();
}

function ventasDebitNoteToggle() {
  const settlement = document.getElementById('vdn-settlement')?.value || '';
  const show = (id, visible) => { const el = document.getElementById(id); if (el) el.style.display = visible ? '' : 'none'; };
  show('vdn-bank-wrap', settlement === 'transferencia');
  show('vdn-card-wrap', settlement === 'tarjeta');
}

function ventasConfirmDebitNote() {
  const state = window._ventaDebitNote;
  if (!state?.model) return;
  const settlement = document.getElementById('vdn-settlement')?.value || '';
  const request = {
    concept: document.getElementById('vdn-concept')?.value?.trim() || '',
    amount: ventasRound2(Number(document.getElementById('vdn-amount')?.value || 0)),
    taxable: document.getElementById('vdn-taxable')?.value !== '0',
    settlement,
    financialAccountId: settlement === 'transferencia' ? Number(document.getElementById('vdn-bank')?.value) || null : null,
    cardBrand: settlement === 'tarjeta' ? document.getElementById('vdn-card-brand')?.value?.trim() || '' : '',
    reason: document.getElementById('vdn-reason')?.value?.trim() || '',
  };
  if (request.concept.length < 3) return toast('Indica el concepto del cargo', 'w');
  if (!(request.amount > 0)) return toast('Escribe un importe mayor que cero', 'w');
  if (settlement === 'transferencia' && !request.financialAccountId) return toast('Selecciona la cuenta bancaria', 'w');
  if (settlement === 'tarjeta' && !request.cardBrand) return toast('Indica la marca de la tarjeta', 'w');
  if (request.reason.length < 5) return toast('Escribe un motivo específico', 'w');
  state.request = request;
  confirmModal(
    `<strong>Emitir nota de débito</strong><br/><br/>
     ${facturaLabel(state.model.root)} · ${ventasEsc(request.concept)}<br/>
     Importe: <strong>${fmt(request.amount)}</strong> ${request.taxable ? '(incluye ITBIS)' : '(exento)'}<br/>
     Cobro: <strong>${ventasEsc(settlement === 'credito' ? 'a la cuenta del cliente' : (VENTAS_METHOD_LABELS[settlement] || settlement))}</strong><br/>
     Motivo: <strong>${ventasEsc(request.reason)}</strong>`,
    () => ventasSubmitDebitNote(),
    'Emitir nota de débito',
    'btn-dark'
  );
}

async function ventasSubmitDebitNote() {
  const state = window._ventaDebitNote;
  if (!state?.model || !state.request) return;
  const result = await window.api.sales.corrections.createDebitNote({
    id: state.model.root.id,
    ...state.request,
    idempotencyKey: state.idempotencyKey,
    requestUserId: user.id,
  });
  if (!result?.ok) return toast(result?.error || 'No se pudo emitir la nota de débito', 'err');
  window._ventaDebitNote = null;
  toast(`✓ Nota de débito ${result.debitNoteNumber || ''}${result.debitNoteNcf ? ` · ${result.debitNoteNcf}` : ''} emitida`);
  ventasSendEcfNote(result);
  ventasRefreshAfterMutation({
    range: 'all', view: null, products: false, customers: true,
    onDone: () => {
      if (typeof page !== 'undefined' && page === 'ventas') {
        veloRepaint(() => renderVentas(document.getElementById('page')));
      }
    },
  });
}

async function openVentaMonetaryCredit(saleId) {
  const response = await window.api.sales.corrections.getMonetaryCreditModel({
    id: saleId,
    requestUserId: user.id,
  });
  if (!response?.ok) return toast(response?.error || 'No se pudo preparar la nota de crédito', 'err');
  const model = response.data;
  if (Number(model.availableCredit || 0) <= 0) {
    return toast('La factura ya no tiene saldo disponible para otra nota de crédito', 'w');
  }
  window._ventaMonetaryCredit = {
    model,
    idempotencyKey: ventasCorrectionKey('monetary-credit', model.root.id),
  };
  const settlement = String(model.root.payment_method || '').toLowerCase() === 'credito'
    ? 'El importe reducirá la cuenta por cobrar del cliente.'
    : ['efectivo', 'mixto'].includes(String(model.root.payment_method || '').toLowerCase())
      ? 'El importe se registrará como reembolso; para la parte en efectivo debes tener la caja abierta.'
      : 'El reembolso se registrará por el mismo medio financiero de la factura.';
  openModal(`
    <div class="modal-title">Nota de crédito por descuento o ajuste</div>
    <div class="modal-sub">${facturaLabel(model.root)} · ajuste monetario sin devolución de productos</div>
    <div class="alrt g" style="margin-bottom:12px">
      <div><div class="alrt-title">El inventario no cambiará</div>
      <div class="alrt-sub">Esta opción sirve para descuentos posteriores, bonificaciones o errores de importe. Si el cliente entrega mercancía, usa “Registrar devolución”.</div></div>
    </div>
    <div class="card" style="background:var(--surface2);margin-bottom:12px">
      <div class="g3">
        <div><span class="lbl">Total original</span><strong>${fmt(model.root.total || 0)}</strong></div>
        <div><span class="lbl">Ya acreditado</span><strong>-${fmt(model.creditedTotal || 0)}</strong></div>
        <div><span class="lbl">Máximo disponible</span><strong>${fmt(model.availableCredit || 0)}</strong></div>
      </div>
    </div>
    <div class="g2">
      <div class="fg">
        <label class="lbl">Importe final de la nota de crédito *</label>
        <input class="inp" id="vmc-amount" type="number" min="0.01"
          max="${Number(model.availableCredit || 0).toFixed(2)}" step="0.01"
          placeholder="0.00" autofocus/>
        <div class="ts">Incluye el ITBIS proporcional de la factura original.</div>
      </div>
      <div class="fg">
        <label class="lbl">Motivo específico *</label>
        <input class="inp" id="vmc-reason" maxlength="500"
          placeholder="Ej.: descuento comercial acordado después de facturar"/>
      </div>
    </div>
    <div class="alrt a" style="margin-top:12px">
      <div><div class="alrt-title">Cómo queda la operación</div>
      <div class="alrt-sub">${ventasEsc(settlement)} La factura original y su NCF no se reemplazan.</div></div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-dark" onclick="ventasConfirmMonetaryCredit()">${svg('check')} Revisar y emitir</button>
    </div>
  `, 'modal-lg ventas-mobile-modal');
}

function ventasConfirmMonetaryCredit() {
  const state = window._ventaMonetaryCredit;
  if (!state?.model) return;
  const amount = ventasRound2(Number(document.getElementById('vmc-amount')?.value || 0));
  const reason = document.getElementById('vmc-reason')?.value?.trim() || '';
  if (amount <= 0) return toast('Escribe un importe mayor que cero', 'w');
  if (amount > Number(state.model.availableCredit || 0) + 0.005) {
    return toast(`El máximo disponible es ${fmt(state.model.availableCredit || 0)}`, 'w');
  }
  if (reason.length < 5) return toast('Escribe un motivo específico', 'w');
  state.pendingAmount = amount;
  state.pendingReason = reason;
  confirmModal(
    `<strong>Emitir nota de crédito monetaria</strong><br/><br/>
     Importe: <strong>${fmt(amount)}</strong><br/>
     Inventario: <strong>sin movimiento</strong><br/>
     Motivo: <strong>${ventasEsc(reason)}</strong><br/><br/>
     <span style="font-size:11px;color:var(--muted)">La factura original permanecerá intacta y la nota quedará vinculada.</span>`,
    () => ventasSubmitMonetaryCredit(),
    'Emitir nota de crédito',
    'btn-dark'
  );
}

async function ventasSubmitMonetaryCredit() {
  const state = window._ventaMonetaryCredit;
  if (!state?.model) return;
  const result = await window.api.sales.corrections.createMonetaryCredit({
    id: state.model.root.id,
    amount: state.pendingAmount,
    reason: state.pendingReason,
    expectedRevision: Number(state.model.root.revision || 0),
    idempotencyKey: state.idempotencyKey,
    requestUserId: user.id,
  });
  if (!result?.ok) return toast(result?.error || 'No se pudo emitir la nota de crédito', 'err');
  ventasOpenProductCorrectionResult(result, state.model.root.id);
  toast('✓ Nota de crédito emitida sin movimiento de inventario');
  ventasSendEcfNote(result);
  ventasRefreshAfterMutation({
    range: 'all', view: null, products: true, customers: true,
    onDone: () => {
      if (typeof page !== 'undefined' && page === 'ventas') {
        veloRepaint(() => renderVentas(document.getElementById('page')));
      }
    },
  });
}

function ventasProductLineUnitTotal(line) {
  const originalQty = Number(line?.original_qty || 0);
  const snapshotTotal = Number(line?.net_subtotal || 0) + Number(line?.tax_amt || 0);
  if (originalQty > 0 && snapshotTotal > 0) return ventasRound2(snapshotTotal / originalQty);
  return ventasRound2(Number(line?.unit_price || 0));
}

function ventasProductCorrectionSummary() {
  const state = window._ventaProductCorrection;
  if (!state?.model) return { credit: 0, addition: 0, net: 0, changed: false };
  let credit = 0;
  let addition = 0;
  let changed = false;
  state.model.lines.forEach((line, index) => {
    const input = document.getElementById(`vpc-line-${index}`);
    const target = Math.max(0, Number.parseInt(input?.value, 10) || 0);
    const current = Number(line.current_qty || 0);
    const originalUnit = ventasProductLineUnitTotal(line);
    const priceInput = document.getElementById(`vpc-price-${index}`);
    const parsedUnit = Number.parseFloat(priceInput?.value);
    const unit = priceInput
      ? (Number.isFinite(parsedUnit) ? Math.max(0, parsedUnit) : originalUnit)
      : originalUnit;
    if (Math.abs(unit - originalUnit) > 0.005) changed = true;
    const lineDifference = (target * unit) - (current * originalUnit);
    if (lineDifference < -0.005) credit += Math.abs(lineDifference);
    if (lineDifference > 0.005) addition += lineDifference;
    if (target !== current) changed = true;
  });
  (state.addedItems || []).forEach((row, index) => {
    const qty = Math.max(0, Number.parseInt(document.getElementById(`vpc-added-qty-${index}`)?.value, 10) || row.qty || 0);
    const price = Math.max(0, Number.parseFloat(document.getElementById(`vpc-added-price-${index}`)?.value) || 0);
    if (qty > 0) {
      addition += qty * price;
      changed = true;
    }
  });
  return {
    credit: ventasRound2(credit),
    addition: ventasRound2(addition),
    net: ventasRound2(addition - credit),
    changed,
  };
}

function ventasProductCorrectionIntent() {
  return document.getElementById('vpc-intent')?.value ||
    window._ventaProductCorrection?.intent || 'reduction_only';
}

function ventasProductCorrectionIntentChanged() {
  const state = window._ventaProductCorrection;
  if (!state?.model) return;
  const intent = ventasProductCorrectionIntent();
  state.intent = intent;
  state.model.lines.forEach((line, index) => {
    const input = document.getElementById(`vpc-line-${index}`);
    if (!input) return;
    const current = Number(line.current_qty || 0);
    const value = Math.max(0, Number.parseInt(input.value, 10) || 0);
    if (intent === 'reduction_only' && value > current) input.value = current;
    if (intent === 'addition_only' && value < current) input.value = current;
    input.min = intent === 'addition_only' ? String(current) : '0';
    input.max = intent === 'reduction_only' ? String(current) : '999999';
  });
  if (intent === 'reduction_only') state.addedItems = [];
  document.querySelectorAll('[data-vpc-direction="reduce"]').forEach(button => {
    button.disabled = intent === 'addition_only';
  });
  document.querySelectorAll('[data-vpc-direction="increase"]').forEach(button => {
    button.disabled = intent === 'reduction_only';
  });
  const addCard = document.getElementById('vpc-add-card');
  if (addCard) addCard.style.display = intent === 'reduction_only' ? 'none' : '';
  ventasRenderAddedCorrectionItems();
}

function ventasCorrectionIsCredit(model) {
  return String(model?.root?.payment_method || '').toLowerCase() === 'credito';
}

function ventasRefreshProductCorrectionSummary() {
  const state = window._ventaProductCorrection;
  if (!state?.model) return;
  const summary = ventasProductCorrectionSummary();
  const target = document.getElementById('vpc-summary');
  if (!target) return;
  const directAmendment = state.model.correctionMode === 'direct_amendment';
  const directCredit = directAmendment && ventasCorrectionIsCredit(state.model);
  const netLabel = directCredit
    ? (summary.net > 0
        ? `Saldo pendiente aumenta ${fmt(summary.net)}`
        : summary.net < 0
          ? `Saldo pendiente disminuye ${fmt(Math.abs(summary.net))}`
          : 'El saldo pendiente no cambia')
    : directAmendment
      ? (summary.net > 0
          ? `Cliente paga ${fmt(summary.net)} más en caja`
          : summary.net < 0
            ? `Se devuelven ${fmt(Math.abs(summary.net))} al cliente`
            : 'La diferencia neta es cero')
      : (summary.net > 0
          ? `Cliente paga ${fmt(summary.net)} más`
          : summary.net < 0
            ? `Cliente recibe crédito/reembolso de ${fmt(Math.abs(summary.net))}`
            : 'La diferencia neta es cero');
  target.innerHTML = `
    <div class="g3">
      <div><span class="lbl">${directCredit ? 'Disminución del saldo' : directAmendment ? 'Se resta de la factura' : 'A favor del cliente'}</span><strong style="color:var(--red)">-${fmt(summary.credit)}</strong></div>
      <div><span class="lbl">${directCredit ? 'Aumento del saldo' : directAmendment ? 'Se agrega a la factura' : 'Productos agregados'}</span><strong style="color:var(--green)">${fmt(summary.addition)}</strong></div>
      <div><span class="lbl">Resultado</span><strong>${ventasEsc(netLabel)}</strong></div>
    </div>
    <div class="ts" style="margin-top:7px">
      ${directCredit
        ? 'Se actualizan esta misma factura, el saldo del cliente y el inventario; no se crean devoluciones ni facturas adicionales.'
        : directAmendment
          ? 'Se actualizan esta misma factura y el inventario. La diferencia se cobra o se devuelve por caja, sin emitir otro recibo ni otra factura.'
          : 'Velo conservará el documento original, aplicará los respaldos internos necesarios y mostrará una sola factura Ajustada en Ventas.'}
    </div>`;
  const paymentWrap = document.getElementById('vpc-payment-wrap');
  if (paymentWrap) paymentWrap.style.display =
    directAmendment ? 'none' : (summary.addition > 0 ? '' : 'none');
  const save = document.getElementById('vpc-save');
  if (save) save.disabled = !summary.changed;
}

function ventasAdjustProductCorrectionQty(index, delta) {
  const intent = ventasProductCorrectionIntent();
  if (Number(delta) > 0 && intent === 'reduction_only') {
    return toast('Selecciona “Aumentar” o “Cambio mixto” para agregar unidades', 'w');
  }
  if (Number(delta) < 0 && intent === 'addition_only') {
    return toast('Selecciona “Reducir” o “Cambio mixto” para quitar unidades', 'w');
  }
  const input = document.getElementById(`vpc-line-${index}`);
  if (!input) return;
  input.value = Math.max(0, (Number.parseInt(input.value, 10) || 0) + Number(delta || 0));
  ventasRefreshProductCorrectionSummary();
}

function ventasProductCorrectionQtyChanged(index) {
  const state = window._ventaProductCorrection;
  const line = state?.model?.lines?.[index];
  const input = document.getElementById(`vpc-line-${index}`);
  if (!line || !input) return;
  const current = Number(line.current_qty || 0);
  let value = Math.max(0, Number.parseInt(input.value, 10) || 0);
  const intent = ventasProductCorrectionIntent();
  if (intent === 'reduction_only') value = Math.min(value, current);
  if (intent === 'addition_only') value = Math.max(value, current);
  input.value = value;
  ventasRefreshProductCorrectionSummary();
}

function ventasRenderAddedCorrectionItems() {
  const state = window._ventaProductCorrection;
  const target = document.getElementById('vpc-added-items');
  if (!state || !target) return;
  target.innerHTML = (state.addedItems || []).length
    ? state.addedItems.map((row, index) => `
        <div style="display:grid;grid-template-columns:minmax(160px,1fr) 72px 110px 36px;gap:7px;align-items:end;padding:8px 0;border-top:1px solid var(--line2)">
          <div><span class="lbl">Producto nuevo</span><strong>${ventasEsc(ventasDisplayProductName(row.product.name))}</strong>
            <div class="ts">${ventasEsc(row.product.code || '')} · disponibles ${Number(row.product.stock || 0)}</div>
          </div>
          <div><label class="lbl">Cantidad</label><input class="inp" id="vpc-added-qty-${index}" type="number" min="1" max="999999" value="${row.qty || 1}" oninput="ventasRefreshProductCorrectionSummary()"/></div>
          <div><label class="lbl">Precio final</label><input class="inp" id="vpc-added-price-${index}" type="number" min="0" step="0.01" value="${Number(row.unitPrice || 0).toFixed(2)}" oninput="ventasRefreshProductCorrectionSummary()"/></div>
          <button type="button" class="btn btn-out" style="color:var(--red);padding:8px" onclick="ventasRemoveAddedCorrectionItem(${index})">${svg('xmark')}</button>
        </div>`).join('')
    : '<div class="ts" style="padding:9px 0">No has agregado productos nuevos.</div>';
  ventasRefreshProductCorrectionSummary();
}

function ventasAddCorrectionProduct() {
  const state = window._ventaProductCorrection;
  if (ventasProductCorrectionIntent() === 'reduction_only') {
    return toast('Selecciona “Aumentar” o “Cambio mixto” para agregar productos', 'w');
  }
  const search = document.getElementById('vpc-product-search');
  const typed = String(search?.value || '').trim();
  const productId = Number(typed.match(/^(\d+)\s+·/)?.[1] || 0);
  const product = state?.model?.products?.find(row => Number(row.id) === productId);
  if (!product) return toast('Escribe el nombre o código y selecciona un producto de la lista', 'w');

  const existingIndex = state.model.lines.findIndex(line => Number(line.product_id) === productId);
  if (existingIndex >= 0) {
    ventasAdjustProductCorrectionQty(existingIndex, 1);
    if (search) search.value = '';
    toast('Cantidad aumentada en la línea existente');
    return;
  }
  const addedIndex = (state.addedItems || []).findIndex(row => Number(row.product.id) === productId);
  if (addedIndex >= 0) {
    const qtyInput = document.getElementById(`vpc-added-qty-${addedIndex}`);
    if (qtyInput) qtyInput.value = (Number.parseInt(qtyInput.value, 10) || 0) + 1;
    if (search) search.value = '';
    ventasRefreshProductCorrectionSummary();
    return;
  }
  const price = state.model.root.price_mode === 'wholesale'
    ? Number(product.wholesale || product.price || 0)
    : Number(product.price || 0);
  state.addedItems.push({ product, qty: 1, unitPrice: price });
  ventasRenderAddedCorrectionItems();
  if (search) search.value = '';
}

function ventasRemoveAddedCorrectionItem(index) {
  const state = window._ventaProductCorrection;
  if (!state) return;
  state.addedItems.splice(index, 1);
  ventasRenderAddedCorrectionItems();
}

async function openVentaProductCorrection(saleId) {
  const response = await window.api.sales.corrections.getProductModel({
    id: saleId,
    requestUserId: user.id,
  });
  if (!response?.ok) return toast(response?.error || 'No se pudo preparar la corrección', 'err');
  const model = response.data;
  const directAmendment = model.correctionMode === 'direct_amendment';
  const directCredit = directAmendment && ventasCorrectionIsCredit(model);
  window._ventaProductCorrection = {
    model,
    addedItems: [],
    intent: 'reduction_only',
    idempotencyKey: ventasCorrectionKey('products', model.root.id),
  };
  const defaultMethod = ['efectivo','tarjeta','transferencia','credito'].includes(model.root.payment_method)
    ? model.root.payment_method : 'efectivo';
  const lineGroups = new Map();
  model.lines.forEach((line, index) => {
    const key = `${line.source_sale_id}:${line.source_document_number}`;
    if (!lineGroups.has(key)) lineGroups.set(key, []);
    lineGroups.get(key).push({ line, index });
  });
  const existingRows = [...lineGroups.values()].map(group => {
    const source = group[0].line;
    return `
      <section class="vpc-document-group">
        <div class="vpc-document-head">
          <strong>${source.source_kind === 'original' ? 'Factura original' : 'Aumento anterior'}</strong>
          <span>${ventasEsc(source.source_document_number)}</span>
        </div>
        ${group.map(({ line, index }) => `
          <div class="vpc-product-row">
            <div class="vpc-product-info">
              <strong>${ventasEsc(ventasDisplayProductName(line.product_name))}</strong>
              <div class="ts">${ventasEsc(line.product_code || '')}</div>
              ${directAmendment ? `
                <label class="lbl" style="margin-top:6px">Precio unitario final (ITBIS incluido)</label>
                <input class="inp" id="vpc-price-${index}" type="number" min="0" step="0.01"
                  value="${ventasProductLineUnitTotal(line).toFixed(2)}" aria-label="Precio unitario corregido"
                  oninput="ventasRefreshProductCorrectionSummary()"/>
              ` : `<div class="ts">Importe unitario final (ITBIS incluido): ${fmt(ventasProductLineUnitTotal(line))}</div>`}
            </div>
            <div class="vpc-qty">
              <button type="button" class="btn btn-out" data-vpc-direction="reduce" onclick="ventasAdjustProductCorrectionQty(${index},-1)">−</button>
              <input class="inp" id="vpc-line-${index}" type="number" min="0" max="${Number(line.current_qty || 0)}"
                value="${Number(line.current_qty || 0)}" aria-label="Cantidad corregida"
                oninput="ventasProductCorrectionQtyChanged(${index})"/>
              <button type="button" class="btn btn-out" data-vpc-direction="increase" disabled onclick="ventasAdjustProductCorrectionQty(${index},1)">+</button>
            </div>
            <div class="ts vpc-qty-help">
              Facturado: <strong>${Number(line.current_qty || 0)}</strong><br/>
              Usa 0 para retirar; aumenta para agregar unidades.
            </div>
          </div>`).join('')}
      </section>`;
  }).join('');
  const options = (model.products || []).map(product =>
    `<option value="${product.id} · ${ventasEsc(product.code || '')} · ${ventasEsc(ventasDisplayProductName(product.name))}">${fmt(product.price || 0)} · stock ${Number(product.stock || 0)}</option>`
  ).join('');
  const warningTitles = {
    FISCAL_DOCUMENT_PRESERVED: 'Documento fiscal original protegido',
    NCF_PRESERVED: 'NCF original protegido',
    MIXED_PAYMENT: 'Pago mixto',
  };
  const fiscalWarning = (model.warnings || []).find(warning =>
    ['FISCAL_DOCUMENT_PRESERVED', 'NCF_PRESERVED'].includes(warning.code)
  );
  const visibleWarnings = (model.warnings || []).filter(warning =>
    !['FISCAL_DOCUMENT_PRESERVED', 'NCF_PRESERVED'].includes(warning.code)
  );

  openModal(`
    <div class="vpc-head">
      <div class="modal-title">Corregir productos de la factura</div>
      <div class="modal-sub">${facturaLabel(model.root)} · ajusta cantidades o agrega productos.</div>
    </div>
    <div class="vpc-scroll">
      <div class="alrt ${directAmendment ? 'g' : 'a'}" style="margin-bottom:12px">
        <div><div class="alrt-title">${directAmendment ? 'Se corrige esta misma factura' : 'La factura original no se modifica'}</div>
        <div class="alrt-sub">${directCredit
          ? 'Como no tiene comprobante fiscal, cantidades y precios se actualizan en esta misma factura. El inventario y el saldo del cliente se ajustan en una sola operación, sin generar devolución ni otra factura.'
          : directAmendment
            ? 'Como no tiene comprobante fiscal, cantidades y precios se actualizan en esta misma factura. El inventario se ajusta y la diferencia se cobra o se devuelve por caja, sin emitir otro recibo ni otra factura.'
            : `Reducir crea una nota de crédito; aumentar crea un respaldo interno vinculado. En Ventas se mantendrá una sola factura Ajustada.${fiscalWarning ? ` ${ventasEsc(fiscalWarning.message)}` : ''}`}</div></div>
      </div>
      ${visibleWarnings.map(warning => `
        <div class="alrt ${warning.severity === 'high' ? 'r' : 'a'}" style="margin-bottom:8px">
          <div><div class="alrt-title">${ventasEsc(warningTitles[warning.code] || 'Aviso importante')}</div><div class="alrt-sub">${ventasEsc(warning.message)}</div></div>
        </div>`).join('')}
      <div class="fg" style="margin-bottom:12px">
        <label class="lbl">Qué necesitas hacer *</label>
        <select class="inp" id="vpc-intent" onchange="ventasProductCorrectionIntentChanged()">
          <option value="reduction_only">Reducir o quitar productos — nunca crea otra factura</option>
          <option value="addition_only">Aumentar o agregar productos</option>
          <option value="mixed">Cambio mixto — reducir y agregar</option>
        </select>
      </div>
      <div class="card vpc-current" style="margin-bottom:12px">
        <div class="lbl" style="margin-bottom:7px">Documentos y productos vigentes</div>
        ${existingRows || '<div class="ts">Todos los productos originales fueron retirados. Puedes agregar otros nuevos.</div>'}
      </div>
      <div class="card" id="vpc-add-card" style="margin-bottom:12px;display:none">
        <div class="lbl" style="margin-bottom:7px">Agregar otro producto</div>
        <div style="display:grid;grid-template-columns:1fr auto;gap:7px">
          <input class="inp" id="vpc-product-search" list="vpc-products-list"
            placeholder="Escribe el código, nombre o escanea el producto"
            onkeydown="if(event.key==='Enter'){event.preventDefault();ventasAddCorrectionProduct()}"/>
          <datalist id="vpc-products-list">${options}</datalist>
          <button type="button" class="btn btn-dark" onclick="ventasAddCorrectionProduct()">${svg('plus')} Agregar</button>
        </div>
        <div id="vpc-added-items"></div>
      </div>
      <div class="card" id="vpc-summary" style="background:var(--surface2);margin-bottom:12px"></div>
      <div class="g2 vpc-fields">
        <div class="fg">
          <label class="lbl">Motivo de la corrección *</label>
          <input class="inp" id="vpc-reason" maxlength="500" placeholder="Ej.: se facturó una cantidad incorrecta"/>
        </div>
        <div class="fg" id="vpc-payment-wrap" style="display:none">
          <label class="lbl">Cómo cobrar lo agregado</label>
          <select class="inp" id="vpc-payment-method">
            <option value="efectivo" ${defaultMethod === 'efectivo' ? 'selected' : ''}>Efectivo</option>
            <option value="tarjeta" ${defaultMethod === 'tarjeta' ? 'selected' : ''}>Tarjeta</option>
            <option value="transferencia" ${defaultMethod === 'transferencia' ? 'selected' : ''}>Transferencia</option>
            ${Number(model.root.customer_id) !== 1 ? `<option value="credito" ${defaultMethod === 'credito' ? 'selected' : ''}>Cuenta por cobrar</option>` : ''}
          </select>
        </div>
      </div>
    </div>
    <div class="modal-foot vpc-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-dark" id="vpc-save" disabled onclick="ventasConfirmProductCorrection()">${svg('check')} Revisar y aplicar</button>
    </div>
  `, 'modal-xxl vpc-modal ventas-mobile-modal');
  ventasRenderAddedCorrectionItems();
  ventasProductCorrectionIntentChanged();
}

function ventasConfirmProductCorrection() {
  const state = window._ventaProductCorrection;
  if (!state?.model) return;
  const reason = document.getElementById('vpc-reason')?.value?.trim() || '';
  if (reason.length < 5) return toast('Escribe un motivo específico', 'w');
  const summary = ventasProductCorrectionSummary();
  if (!summary.changed) return toast('No hay cambios de productos', 'w');
  state.pendingReason = reason;
  state.pendingPaymentMethod = document.getElementById('vpc-payment-method')?.value || 'efectivo';
  state.pendingLines = state.model.lines.map((line, index) => {
    const parsedPrice = Number.parseFloat(document.getElementById(`vpc-price-${index}`)?.value);
    return {
      sourceSaleId: Number(line.source_sale_id),
      productId: Number(line.product_id),
      targetQty: Math.max(0, Number.parseInt(document.getElementById(`vpc-line-${index}`)?.value, 10) || 0),
      targetUnitPrice: Number.isFinite(parsedPrice)
        ? Math.max(0, parsedPrice)
        : ventasProductLineUnitTotal(line),
    };
  });
  state.pendingAddedItems = (state.addedItems || []).map((row, index) => ({
    productId: Number(row.product.id),
    qty: Math.max(0, Number.parseInt(document.getElementById(`vpc-added-qty-${index}`)?.value, 10) || row.qty || 0),
    unitPrice: Math.max(0, Number.parseFloat(document.getElementById(`vpc-added-price-${index}`)?.value) || 0),
  })).filter(row => row.qty > 0);
  state.pendingIntent = ventasProductCorrectionIntent();
  confirmModal(
    `<strong>Resultado de la corrección</strong><br/><br/>
     ${state.model.correctionMode === 'direct_amendment' ? 'Se resta de la factura' : 'Nota de crédito'}: <strong>${fmt(summary.credit)}</strong><br/>
     ${state.model.correctionMode === 'direct_amendment' ? 'Se agrega a la factura' : 'Aumento aplicado'}: <strong>${fmt(summary.addition)}</strong><br/>
     Diferencia neta: <strong>${fmt(summary.net)}</strong><br/><br/>
     <span style="font-size:11px;color:var(--muted)">${state.model.correctionMode === 'direct_amendment'
       ? 'Se modificará esta misma factura, con su número intacto, y quedará la trazabilidad completa en Auditoría.'
       : 'En Ventas permanecerá una sola factura marcada como Ajustada, lista para reimprimir con su estado vigente.'}</span>`,
    () => ventasSubmitProductCorrection(),
    'Aplicar corrección',
    'btn-dark'
  );
}

async function ventasSubmitProductCorrection() {
  const state = window._ventaProductCorrection;
  if (!state?.model) return;
  const result = await window.api.sales.corrections.correctProducts({
    id: state.model.root.id,
    lines: state.pendingLines || [],
    addedItems: state.pendingAddedItems || [],
    reason: state.pendingReason,
    additionPaymentMethod: state.pendingPaymentMethod,
    correctionIntent: state.pendingIntent || 'reduction_only',
    expectedRevision: Number(state.model.root.revision || 0),
    idempotencyKey: state.idempotencyKey,
    requestUserId: user.id,
  });
  if (!result?.ok) return toast(result?.error || 'No se pudo aplicar la corrección', 'err');
  ventasOpenProductCorrectionResult(result, state.model.root.id);
  toast(result.directAmendment
    ? '✓ Factura corregida: inventario y cobro actualizados'
    : '✓ Corrección aplicada y documentos listos para imprimir');
  ventasRefreshAfterMutation({
    range: 'all', view: null, products: true, customers: true,
    onDone: () => {
      if (typeof page !== 'undefined' && page === 'ventas') {
        veloRepaint(() => renderVentas(document.getElementById('page')));
      }
    },
  });
}

async function ventasPrintGeneratedCorrectionDocument(saleId) {
  const sale = await window.api.sales.getById({ id: saleId });
  if (!sale) return toast('No se pudo cargar el documento', 'err');
  printReceipt(ventasPrintPayload(sale), false);
}

function ventasOpenOriginalAfterCorrection(saleId) {
  const sale = (DB.sales || []).find(row => Number(row.id) === Number(saleId));
  if (!sale) return toast('Factura original no encontrada', 'err');
  closeModal();
  openDetalleVentaModal(sale);
}

function ventasOpenProductCorrectionResult(result, originalSaleId) {
  const isMonetaryCredit = result.creditKind === 'monetary';
  const isDirect = result.directAmendment === true;
  openModal(`
    <div class="modal-title">${isMonetaryCredit ? 'Nota de crédito emitida' : isDirect ? 'Factura corregida' : 'Corrección aplicada'}</div>
    <div class="modal-sub">${isDirect ? 'Se conservó el mismo número de factura y no se generó ningún documento adicional.' : 'En Ventas permanece una sola factura y ahora aparece marcada como Ajustada.'}</div>
    <div class="alrt g" style="margin-bottom:12px">
      <div><div class="alrt-title">${isDirect ? 'Corrección aplicada sin devolución ni refacturación' : 'Documentos creados correctamente'}</div>
      <div class="alrt-sub">
        Crédito: ${fmt(result.creditTotal || 0)} · Cargos agregados: ${fmt(result.additionTotal || 0)} ·
        Diferencia: ${fmt(result.netDifference || 0)}${isMonetaryCredit ? ' · Inventario sin cambios' : ''}
      </div></div>
    </div>
    ${Number(result.overpayment || 0) > 0.005 ? `
      <div class="alrt a" style="margin-bottom:12px">
        <div><div class="alrt-title">Quedó dinero a favor del cliente</div>
        <div class="alrt-sub">
          La reducción supera el saldo pendiente en ${fmt(result.overpayment)}.
          Registra el reembolso o crédito correspondiente; no se aplica a otra factura automáticamente.
        </div></div>
      </div>` : ''}
    <div class="card" style="background:var(--surface2);margin-bottom:12px">
      <strong style="display:block;margin-bottom:5px">¿Qué deseas imprimir?</strong>
      <div class="ts">
        Entrega al cliente la factura ajustada: contiene los productos, cantidades y total vigentes en una sola copia.
      </div>
      <div style="display:grid;gap:7px;margin-top:10px">
        <button class="btn btn-dark" onclick="closeModal();reimprimirVenta(${originalSaleId})">
          ${svg('print')} Reimprimir factura ajustada
        </button>
      </div>
    </div>
    <div class="alrt a">
      <div><div class="alrt-title">Sin ventas duplicadas</div>
      <div class="alrt-sub">${isDirect
        ? 'La corrección quedó registrada en auditoría y los movimientos de inventario fueron identificados como ajustes de la factura.'
        : 'Las notas de crédito y aumentos vinculados quedan disponibles en el historial de auditoría, pero no aparecen como ventas independientes.'}</div></div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="ventasOpenOriginalAfterCorrection(${originalSaleId})">${svg('eye')} Ver factura ajustada</button>
      <button class="btn btn-dark" onclick="closeModal()">Terminar</button>
    </div>
  `, 'modal-lg ventas-mobile-modal');
  if (Number(result.overpayment || 0) > 0.005) {
    toast(`⚠ Excedente a favor del cliente: ${fmt(result.overpayment)}`, 'w');
  }
}

function ventasOpenSimpleCorrectionResult(saleId, message) {
  openModal(`
    <div class="modal-title">Corrección guardada</div>
    <div class="modal-sub">${ventasEsc(message || 'La corrección quedó registrada con auditoría.')}</div>
    <div class="alrt g" style="margin-bottom:12px">
      <div><div class="alrt-title">La factura original permanece intacta</div>
      <div class="alrt-sub">Puedes entregar un resumen actualizado o reimprimir una copia del documento original.</div></div>
    </div>
    <div style="display:grid;gap:8px">
      <button class="btn btn-dark" onclick="imprimirVentaResumenActualizado(${saleId})">
        ${svg('print')} Imprimir resumen actualizado
      </button>
      <button class="btn btn-out" onclick="closeModal();reimprimirVenta(${saleId})">
        ${svg('print')} Reimprimir factura original
      </button>
    </div>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="ventasOpenOriginalAfterCorrection(${saleId})">${svg('eye')} Ver factura</button>
      <button class="btn btn-dark" onclick="closeModal()">Terminar</button>
    </div>
  `, 'modal-lg ventas-mobile-modal');
}

async function openVentaCancellationFromCorrection(saleId) {
  const cached = (DB.sales || []).find(row => Number(row.id) === Number(saleId));
  const sale = cached || await window.api.sales.getById({ id: saleId });
  if (!sale) return toast('Factura no encontrada', 'err');
  openAnulacionModal(sale);
}

async function openVentaDateModal(saleId) {
  const preview = await window.api.sales.corrections.getImpact({
    id: saleId,
    requestUserId: user.id,
  });
  if (!preview?.ok) return toast(preview?.error || 'No se pudo cargar el impacto', 'err');
  const ctx = preview.data;
  const sale = ctx.sale;
  const current = String(sale.sale_date || '').slice(0, 10);
  window._ventaDateCorrection = {
    saleId,
    revision: Number(sale.revision || 0),
    idempotencyKey: ventasCorrectionKey('change-date', saleId),
  };
  openModal(`
    <div class="modal-title">Cambiar fecha operativa de venta</div>
    <div class="modal-sub">${facturaLabel(sale)} · NCF: ${ventasEsc(sale.ncf || 'No aplica')} · ${ventasEsc(sale.customer_name || 'Consumidor Final')}</div>
    <div class="g3" style="margin-bottom:12px">
      <div><label class="lbl">Fecha original</label><strong>${fdate(sale.original_sale_date || current)}</strong></div>
      <div><label class="lbl">Fecha operativa actual</label><strong>${fdate(current)}</strong></div>
      <div><label class="lbl">Fecha fiscal</label><strong>${sale.fiscal_issued_at ? fdate(String(sale.fiscal_issued_at).slice(0,10)) : 'No aplica'}</strong></div>
    </div>
    <div class="g2">
      <div class="fg">
        <label class="lbl">Nueva fecha *</label>
        <input class="inp" id="venta-new-date" type="date" value="${ventasEsc(current)}"
          onchange="ventasRefreshDateImpact(${saleId})"/>
      </div>
      <div class="fg">
        <label class="lbl">Motivo obligatorio *</label>
        <input class="inp" id="venta-date-reason" maxlength="500"
          placeholder="Ej.: error al seleccionar la fecha"/>
      </div>
    </div>
    <div class="alrt a">
      <div><div class="alrt-title">Acción auditada y no destructiva</div>
      <div class="alrt-sub">La factura se moverá en los reportes comerciales. La fecha original permanecerá guardada. Pagos, cierres, asientos y fecha fiscal conservarán su fecha real.</div></div>
    </div>
    <div id="venta-date-impact">${ventasRenderDateImpact(ctx)}</div>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-dark" id="venta-date-save" onclick="guardarVentaDate(${saleId})">${svg('check')} Confirmar cambio</button>
    </div>
  `, 'modal-lg ventas-mobile-modal');
}

function ventasRenderDateImpact(ctx) {
  const sale = ctx.sale || {};
  const warnings = ctx.warnings || [];
  return `
    <div class="card" style="margin-top:12px;background:var(--surface2)">
      <div class="g3">
        <div><span class="lbl">Total</span><strong>${fmt(sale.total || 0)}</strong></div>
        <div><span class="lbl">Pago</span><strong>${ventasEsc(sale.payment_method || '—')}</strong></div>
        <div><span class="lbl">Caja original</span><strong>${ctx.cash ? `#${ctx.cash.id} · ${ventasEsc(ctx.cash.status)}` : 'Sin caja'}</strong></div>
      </div>
      ${(ctx.modules || []).map(module => `
        <div style="padding:7px 0;border-top:1px solid var(--line2)">
          <strong style="font-size:11px">${ventasEsc(module.label)}</strong>
          <div class="ts">${ventasEsc(module.effect)}</div>
        </div>`).join('')}
    </div>
    ${warnings.map(warning => `
      <div class="alrt ${warning.severity === 'high' ? 'r' : 'a'}" style="margin-top:8px">
        <div><div class="alrt-title">${ventasEsc(warning.code.replace(/_/g, ' '))}</div>
        <div class="alrt-sub">${ventasEsc(warning.message)}${warning.permitted === false ? ` · ${ventasEsc(warning.requiresPermission || 'Permiso adicional requerido')}` : ''}</div></div>
      </div>`).join('')}`;
}

async function ventasRefreshDateImpact(saleId) {
  const saleDate = document.getElementById('venta-new-date')?.value || '';
  const target = document.getElementById('venta-date-impact');
  if (!target || !saleDate) return;
  target.innerHTML = '<div class="ts" style="padding:12px">Evaluando impacto…</div>';
  const preview = await window.api.sales.corrections.getImpact({
    id: saleId,
    saleDate,
    requestUserId: user.id,
  });
  target.innerHTML = preview?.ok
    ? ventasRenderDateImpact(preview.data)
    : `<div class="alrt r"><div><div class="alrt-title">No se puede evaluar</div><div class="alrt-sub">${ventasEsc(preview?.error || 'Error')}</div></div></div>`;
  const save = document.getElementById('venta-date-save');
  if (save) save.disabled = !preview?.ok || (preview.data?.warnings || []).some(w => w.permitted === false);
}

async function guardarVentaDate(saleId) {
  const state = window._ventaDateCorrection;
  const saleDate = document.getElementById('venta-new-date')?.value || '';
  const reason = document.getElementById('venta-date-reason')?.value?.trim() || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(saleDate)) return toast('Selecciona una fecha válida', 'w');
  if (reason.length < 5) return toast('Escribe un motivo específico', 'w');
  const button = document.getElementById('venta-date-save');
  if (button) button.disabled = true;
  const result = await window.api.sales.corrections.changeDate({
    id: saleId,
    saleDate,
    reason,
    requestUserId: user.id,
    authorizedByUserId: user.id,
    expectedRevision: state?.revision,
    idempotencyKey: state?.idempotencyKey || ventasCorrectionKey('change-date', saleId),
  });
  if (!result?.ok) {
    if (button) button.disabled = false;
    return toast(result?.error || 'No se pudo cambiar la fecha', 'err');
  }
  closeModal();
  ventasOpenSimpleCorrectionResult(
    result.data.id,
    `${facturaLabel(result.data)} movida al ${fdate(saleDate)} sin alterar pagos ni fecha fiscal.`
  );
  toast('✓ Fecha operativa corregida');
  ventasRefreshAfterMutation({
    ...ventasRangeFilters(), view: ventasTab === 'cotizaciones' ? null : 'sales',
    onDone: () => {
      if (typeof page !== 'undefined' && page === 'ventas') {
        veloRepaint(() => renderVentas(document.getElementById('page')));
      }
    },
  });
}

async function openVentaAdminModal(saleId) {
  const preview = await window.api.sales.corrections.getImpact({ id: saleId, requestUserId: user.id });
  if (!preview?.ok) return toast(preview?.error || 'No se pudo cargar la factura', 'err');
  const sale = preview.data.sale;
  const data = sale.administrative_data || {};
  window._ventaAdminCorrection = {
    revision: Number(sale.revision || 0),
    idempotencyKey: ventasCorrectionKey('administrative', saleId),
  };
  openModal(`
    <div class="modal-title">Información administrativa</div>
    <div class="modal-sub">${facturaLabel(sale)} · estos campos no cambian el comprobante, cliente fiscal ni importes.</div>
    <div class="g2">
      <div class="fg"><label class="lbl">Referencia de pedido</label><input class="inp" id="vac-order" maxlength="500" value="${ventasEsc(data.order_reference || '')}"/></div>
      <div class="fg"><label class="lbl">Orden de compra</label><input class="inp" id="vac-po" maxlength="500" value="${ventasEsc(data.purchase_order || '')}"/></div>
      <div class="fg"><label class="lbl">Chofer</label><input class="inp" id="vac-driver" maxlength="500" value="${ventasEsc(data.driver || '')}"/></div>
      <div class="fg"><label class="lbl">Ruta</label><input class="inp" id="vac-route" maxlength="500" value="${ventasEsc(data.route || '')}"/></div>
      <div class="fg"><label class="lbl">Etiquetas</label><input class="inp" id="vac-tags" maxlength="500" value="${ventasEsc(data.tags || '')}"/></div>
      <div class="fg"><label class="lbl">Contacto no fiscal</label><input class="inp" id="vac-contact" maxlength="500" value="${ventasEsc(data.non_fiscal_contact || '')}"/></div>
    </div>
    <div class="fg"><label class="lbl">Nota interna</label><textarea class="inp" id="vac-note" rows="2" maxlength="500">${ventasEsc(data.internal_note || '')}</textarea></div>
    <div class="fg"><label class="lbl">Información de entrega</label><textarea class="inp" id="vac-delivery" rows="2" maxlength="1000">${ventasEsc(data.delivery_info || '')}</textarea></div>
    <div class="fg"><label class="lbl">Motivo del cambio *</label><input class="inp" id="vac-reason" maxlength="500" placeholder="Motivo administrativo específico"/></div>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-dark" onclick="guardarVentaAdmin(${saleId})">${svg('check')} Guardar con auditoría</button>
    </div>
  `, 'modal-lg ventas-mobile-modal');
}

async function guardarVentaAdmin(saleId) {
  const reason = document.getElementById('vac-reason')?.value?.trim() || '';
  if (reason.length < 5) return toast('Escribe un motivo específico', 'w');
  const state = window._ventaAdminCorrection || {};
  const result = await window.api.sales.corrections.updateAdministrative({
    id: saleId,
    values: {
      order_reference: document.getElementById('vac-order')?.value || '',
      purchase_order: document.getElementById('vac-po')?.value || '',
      driver: document.getElementById('vac-driver')?.value || '',
      route: document.getElementById('vac-route')?.value || '',
      tags: document.getElementById('vac-tags')?.value || '',
      non_fiscal_contact: document.getElementById('vac-contact')?.value || '',
      internal_note: document.getElementById('vac-note')?.value || '',
      delivery_info: document.getElementById('vac-delivery')?.value || '',
    },
    reason,
    requestUserId: user.id,
    expectedRevision: state.revision,
    idempotencyKey: state.idempotencyKey || ventasCorrectionKey('administrative', saleId),
  });
  if (!result?.ok) return toast(result?.error || 'No se pudo guardar', 'err');
  closeModal();
  ventasOpenSimpleCorrectionResult(saleId, 'Información administrativa guardada con auditoría.');
  toast('✓ Información administrativa corregida');
  ventasRefreshAfterMutation({
    ...ventasRangeFilters(), view: 'sales',
    onDone: () => {
      if (typeof page !== 'undefined' && page === 'ventas') {
        veloRepaint(() => renderVentas(document.getElementById('page')));
      }
    },
  });
}

function ventasCorrectionHistoryEntry(correction) {
  const meta = correction.metadata || {};
  const methodLabel = method => VENTAS_METHOD_LABELS[method] || method || '—';
  const entries = {
    change_sale_date: () => ({
      title: 'Fecha operativa modificada',
      detail: `${fdate(correction.before_data.sale_date)} → ${fdate(correction.after_data.sale_date)} · ${correction.reason} · Autorizó: ${correction.authorized_by_name || '—'}`,
    }),
    correct_products: () => ({
      title: 'Productos corregidos',
      detail: `Crédito: ${fmt(meta.creditTotal || 0)} · agregado: ${fmt(meta.additionTotal || 0)} · ${correction.reason}`,
    }),
    create_monetary_credit: () => ({
      title: 'Nota de crédito monetaria',
      detail: `Crédito: ${fmt(meta.creditTotal || 0)} · inventario sin movimiento · ${correction.reason}`,
    }),
    replace_invoice: () => ({
      title: 'Factura sustituida',
      detail: `Nueva: ${meta.replacementNumber || ''}${meta.replacementNcf ? ` · ${meta.replacementNcf}` : ''} (${fmt(meta.replacementTotal || 0)}) · nota de crédito ${(meta.creditNotes || []).map(row => row.ncf || row.number).join(', ')}${meta.paymentsMoved ? ` · abonos trasladados ${fmt(meta.paymentsMoved)}` : ''} · ${correction.reason}`,
    }),
    create_debit_note: () => ({
      title: 'Nota de débito emitida',
      detail: `${meta.debitNoteNumber || ''}${meta.debitNoteNcf ? ` · ${meta.debitNoteNcf}` : ''} · ${fmt(meta.debitTotal || 0)} · ${meta.concept || ''} · ${correction.reason}`,
    }),
    change_payment_method: () => ({
      title: 'Método de pago cambiado',
      detail: `${methodLabel(meta.previousMethod)} → ${methodLabel(meta.newMethod)} · ${fmt(meta.amount || 0)}${meta.cashSessionClosed ? ' · caja cerrada conservada' : ''} · ${correction.reason}`,
    }),
  };
  return (entries[correction.action] || (() => ({
    title: 'Información administrativa modificada',
    detail: `${correction.reason} · ${(correction.affected_modules || []).join(', ')}`,
  })))();
}

async function openVentaCorrectionsHistory(saleId) {
  const result = await window.api.sales.corrections.getHistory({ id: saleId, requestUserId: user.id });
  if (!result?.ok) return toast(result?.error || 'No se pudo cargar el historial', 'err');
  const data = result.data;
  const sale = data.sale;
  const events = [
    {
      date: sale.created_at,
      title: 'Factura creada',
      detail: `Fecha original: ${fdate(sale.original_sale_date)} · Total: ${fmt(sale.total)}${sale.ncf ? ` · NCF ${sale.ncf}` : ''}`,
    },
    ...(data.payments || []).map(payment => ({
      date: payment.created_at,
      title: 'Pago recibido',
      detail: `${fmt(payment.amount)} · ${payment.method || 'efectivo'} · fecha real conservada`,
    })),
    ...(data.corrections || []).map(correction => ({
      date: correction.created_at,
      ...ventasCorrectionHistoryEntry(correction),
    })),
    ...(data.relatedDocuments || []).map(document => ({
      date: document.created_at,
      title: document.type === 'devolucion'
        ? (document.correction_kind === 'monetary_credit' ? 'Nota de crédito monetaria' : 'Nota de crédito por devolución')
        : document.document_role === 'supplemental_invoice'
          ? 'Documento interno de aumento'
          : 'Documento relacionado',
      detail: `${document.document_number_fmt || document.numero_factura_fmt || '#' + document.id} · ${fmt(document.total)} · ${document.status}`,
    })),
    ...(data.commissionAdjustments || []).map(adjustment => ({
      date: adjustment.created_at,
      title: 'Ajuste de comisión',
      detail: `${fdate(adjustment.previous_sale_date)} → ${fdate(adjustment.new_sale_date)} · ${fmt(adjustment.commission_amount)} · ${adjustment.status}`,
    })),
    ...(data.accountingEntries || []).map(entry => ({
      date: entry.created_at,
      title: entry.status === 'reversado' ? 'Ajuste contable / reverso' : 'Asiento contable',
      detail: `${entry.number || '#' + entry.id} · fecha contable ${entry.date} · ${entry.status}`,
    })),
    ...(data.auditEvents || [])
      .filter(event => ![
        'fecha_operativa_venta_cambiada',
        'datos_administrativos_venta_cambiados',
        'productos_venta_corregidos',
        'nota_credito_monetaria_registrada',
      ].includes(event.action))
      .map(event => ({
        date: event.created_at,
        title: event.action.replace(/_/g, ' '),
        detail: `${event.user_name || 'Sistema'} · ${event.detail || ''}`,
      })),
  ].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  openModal(`
    <div class="modal-title">Historial de correcciones</div>
    <div class="modal-sub">${facturaLabel(sale)} · registro inmutable</div>
    <div class="card" style="background:var(--surface2);margin-bottom:12px">
      <div class="g3">
        <div><span class="lbl">Total original</span><strong>${fmt(sale.total)}</strong></div>
        <div><span class="lbl">Fecha original</span><strong>${fdate(sale.original_sale_date)}</strong></div>
        <div><span class="lbl">Fecha operativa</span><strong>${fdate(sale.sale_date)}</strong></div>
      </div>
    </div>
    <div style="display:grid;gap:8px;max-height:470px;overflow:auto">
      ${events.map(event => `
        <div style="display:grid;grid-template-columns:135px 1fr;gap:12px;padding:10px 0;border-bottom:1px solid var(--line2)">
          <div class="ts">${ventasEsc(event.date || '')}</div>
          <div><strong style="font-size:12px">${ventasEsc(event.title)}</strong><div class="ts" style="margin-top:3px">${ventasEsc(event.detail)}</div></div>
        </div>`).join('') || '<div class="empty"><p>Sin eventos</p></div>'}
    </div>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cerrar</button>
      <button class="btn btn-dark" onclick="imprimirVentaResumenActualizado(${sale.id})">${svg('print')} Imprimir resumen actualizado</button>
    </div>
  `, 'modal-lg ventas-mobile-modal');
}

async function imprimirVentaResumenActualizado(saleId) {
  const result = await window.api.sales.corrections.getHistory({ id: saleId, requestUserId: user.id });
  if (!result?.ok) return toast(result?.error || 'No se pudo preparar el resumen', 'err');
  const data = result.data;
  const sale = data.sale;
  const creditTotal = (data.relatedDocuments || [])
    .filter(document => document.type === 'devolucion' && document.status !== 'cancelled')
    .reduce((sum, document) => sum + Number(document.total || 0), 0);
  const debitTotal = (data.relatedDocuments || [])
    .filter(document => document.document_role === 'supplemental_invoice' && document.status !== 'cancelled')
    .reduce((sum, document) => sum + Number(document.total || 0), 0);
  const netTotal = Math.max(0, Number(sale.total || 0) - creditTotal + debitTotal);
  const netAdjustment = ventasRound2(netTotal - Number(sale.total || 0));
  const paymentTotal = (data.payments || []).reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const paymentState = creditTotal > 0 || debitTotal > 0
    ? 'Distribuido entre la factura original y sus documentos relacionados'
    : sale.payment_method === 'credito'
    ? (paymentTotal >= netTotal ? 'Pagada' : `Pendiente: ${fmt(Math.max(0, netTotal - paymentTotal))}`)
    : 'Pagada / cobrada en su fecha real';
  const rows = (data.corrections || []).map(correction => `
    <tr><td>${ventasEsc(correction.created_at)}</td><td>${ventasEsc(correction.action)}</td>
    <td>${ventasEsc(correction.reason)}</td><td>${ventasEsc(correction.authorized_by_name || '—')}</td></tr>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    body{font-family:Arial,sans-serif;color:#111827;margin:28px;font-size:12px}
    h1{font-size:20px;margin:0 0 4px}.muted{color:#6b7280}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:18px 0}
    .box{border:1px solid #e5e7eb;border-radius:7px;padding:10px}.box span{display:block;color:#6b7280;font-size:10px;text-transform:uppercase}
    .box strong{display:block;font-size:15px;margin-top:4px}table{width:100%;border-collapse:collapse;margin-top:16px}
    th,td{text-align:left;border-bottom:1px solid #e5e7eb;padding:7px}th{background:#f3f4f6;font-size:10px;text-transform:uppercase}
    .notice{margin-top:22px;border:1px solid #f59e0b;background:#fffbeb;padding:11px;border-radius:7px;font-weight:700}
  </style></head><body>
    <h1>Resumen actualizado de operación</h1>
    <div class="muted">${ventasEsc(facturaLabel(sale))}${sale.ncf ? ` · NCF ${ventasEsc(sale.ncf)}` : ''} · ${ventasEsc(sale.customer_name || 'Consumidor Final')}</div>
    <div class="grid">
      <div class="box"><span>Total anterior</span><strong>${fmt(sale.total)}</strong></div>
      <div class="box"><span>Ajuste neto</span><strong>${Math.abs(netAdjustment) <= 0.005 ? fmt(0) : `${netAdjustment > 0 ? '+' : '−'}${fmt(Math.abs(netAdjustment))}`}</strong></div>
      <div class="box"><span>Total vigente</span><strong>${fmt(netTotal)}</strong></div>
      <div class="box"><span>Fecha original</span><strong>${fdate(sale.original_sale_date)}</strong></div>
      <div class="box"><span>Fecha operativa actual</span><strong>${fdate(sale.sale_date)}</strong></div>
      <div class="box"><span>Fecha fiscal</span><strong>${sale.fiscal_issued_at ? fdate(String(sale.fiscal_issued_at).slice(0,10)) : 'No aplica'}</strong></div>
    </div>
    <div class="box"><span>Estado de pago</span><strong>${ventasEsc(paymentState)}</strong></div>
    <table><thead><tr><th>Fecha</th><th>Acción</th><th>Motivo</th><th>Autorizó</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="4">Sin correcciones aplicadas</td></tr>'}</tbody></table>
    <div class="notice">Este documento es un resumen comercial y no sustituye la factura ni los documentos fiscales relacionados.</div>
  </body></html>`;
  if (typeof printHTML === 'function') {
    await printHTML(html, 'factura');
  } else {
    toast('Servicio de impresión no disponible', 'err');
  }
}

// Generar (o reutilizar) el conduce de una venta ya realizada, guardarlo en el
// módulo Conduces e imprimirlo. Idempotente: si ya existe, reimprime el mismo.
async function generarConduceVenta(saleId) {
  const res = await window.api.conduce.fromSale({ saleId, requestUserId: user.id });
  if (!res?.ok || !res.data) { toast(res?.error || 'No se pudo generar el conduce', 'err'); return; }
  closeModal();
  if (typeof printConduceDoc === 'function') printConduceDoc(res.data);
  toast(`✓ Conduce ${res.data.number} guardado en Conduces`);
}

// ── Guardar venta como PDF (bajo demanda) ─────
async function guardarVentaPDF(saleId) {
  const sale = await window.api.sales.getById({ id: saleId });
  if (!sale) { toast('Venta no encontrada', 'err'); return; }
  const payload = ventasPrintPayload(sale);
  const label = sale.type === 'cotizacion' ? 'Cotizacion' : sale.type === 'devolucion' ? 'Devolucion' : 'Factura';
  if (typeof guardarDocumentoPDF === 'function') {
    guardarDocumentoPDF(
      () => printReceipt(payload, true),
      clientDocumentFilename(sale, facturaLabel(sale), label)
    );
  } else {
    toast('Guardar PDF no disponible', 'err');
  }
}

// ── WhatsApp ──────────────────────────────────
async function ventaWhatsApp(saleId) {
  const sale = await window.api.sales.getById({ id: saleId });
  if (!sale) { toast('No se pudo cargar la venta', 'e'); return; }

  const items   = sale.items || [];
  const fecha   = (sale.sale_date || sale.date || '').split('T')[0].split(' ')[0];
  const tipo    = sale.type === 'cotizacion' ? 'COTIZACION' : 'FACTURA';
  const cliente = sale.customer_name || 'Consumidor Final';
  const taxAmt  = sale.tax_amt || 0;
  const ncf     = sale.ncf || '';

  const itemLines = items.map(function(i) {
    return '  - ' + (i.product_name || i.name) + ' x' + i.qty +
           ' - ' + fmt((i.unit_price || i.price) * i.qty);
  }).join('\n');

  const parts = [
    tipo + ' ' + facturaLabel(sale) + ' - ' + CFG.biz,
    'Fecha: ' + fdate(fecha),
    'Cliente: ' + cliente,
    '',
    'Detalle:',
    itemLines,
    '',
    taxAmt > 0 ? 'ITBIS (' + CFG.itbis + '%): ' + fmt(taxAmt) : '',
    'TOTAL: ' + fmt(sale.total || 0),
    ncf ? 'NCF: ' + ncf : '',
    '',
    CFG.biz,
    CFG.phone ? 'Tel: ' + CFG.phone : '',
    'Gracias por su preferencia',
  ];
  const msg = parts.filter(function(l){ return l !== null && l !== undefined && l !== ''; }).join('\n');

  const client   = DB.customers.find(function(c){ return c.name === sale.customer_name; });
  const defPhone = client && client.phone
    ? client.phone.replace(/[^0-9]/g, '')
    : (CFG.phone || '').replace(/[^0-9]/g, '');

  openWhatsAppModal(msg, defPhone, cliente);
}

async function ventaWhatsAppPDF(saleId) {
  const sale = await window.api.sales.getById({ id: saleId });
  if (!sale) { toast('No se pudo cargar el documento', 'err'); return; }
  if (typeof enviarDocumentoPDFWhatsApp !== 'function') {
    toast('Envío de PDF no disponible', 'err');
    return;
  }
  const cliente = sale.customer_name || 'Consumidor Final';
  const client = (DB.customers || []).find(c => Number(c.id) === Number(sale.customer_id));
  const phone = (
    sale.customer_contact_phone ||
    sale.customer_phone ||
    client?.phone ||
    ''
  ).replace(/\D/g, '');
  const typeName = documentTypeLabel(sale);
  const message = [
    `${typeName} ${facturaLabel(sale)} · ${CFG.biz}`,
    `Cliente: ${cliente}`,
    `Total: ${fmt(sale.total || 0)}`,
    'Adjuntamos el documento en formato PDF.',
    'Gracias por su preferencia.',
  ].join('\n');
  const fileLabel = clientDocumentFilename(sale, facturaLabel(sale), typeName);
  enviarDocumentoPDFWhatsApp(
    () => printReceipt(ventasPrintPayload(sale), true),
    fileLabel,
    { message, phone, clientName: cliente }
  );
}

async function ventasRowsForExport() {
  if (ventasTab === 'abonos') return [];
  const filters = {
    ...ventasRangeFilters(),
    view: ventasTab === 'cotizaciones' ? 'quotes' : 'sales',
    q: ventasSearch.trim(),
    ...(ventasTab === 'facturas' && ventasPay ? { method: ventasPay } : {}),
  };
  const pageSize = 500;
  const rows = [];
  let offset = 0;
  while (true) {
    const batch = await window.api.sales.getAll({ ...filters, limit:pageSize, offset }) || [];
    rows.push(...batch);
    if (batch.length < pageSize) break;
    offset += batch.length;
  }
  return rows;
}

// ── Exportar PDF/Excel ventas ─────────────────
async function exportVentasPDF() {
  const rangeLabels = {
    today: 'Hoy', week: 'Esta semana', month: 'Este mes', all: 'Todas'
  };

  const sales = await ventasRowsForExport();
  const total = sales.reduce((a, s) => a + ventasEffectiveTotal(s), 0);

  const rows = [...sales].sort((a, b) =>
    String(b.sale_date || b.created_at || '').localeCompare(String(a.sale_date || a.created_at || '')) ||
    Number(b.id || 0) - Number(a.id || 0)
  ).map(s => {
    const fecha  = (s.sale_date || s.date || '').split('T')[0].split(' ')[0];
    const method = s.payment_method || s.pay || '';
    const name   = s.customer_name  || 'Consumidor Final';
    // El resumen que se manda a la contable llevaba solo el total: sin el
    // comprobante, el ITBIS ni el estado había que abrir factura por factura.
    const totalNeto = ventasEffectiveTotal(s);
    const estado = ventasEstadoPago(s, totalNeto);
    return `
      <tr>
        <td>${facturaLabel(s)}</td>
        <td>${_esc(String(s.ncf || '').trim().toUpperCase() || '—')}</td>
        <td>${fdate(fecha)}</td>
        <td>${_esc(name)}</td>
        <td style="text-transform:capitalize">${_esc(method)}</td>
        <td style="text-align:right">${fmt(ventasItbisDe(s))}</td>
        <td style="text-align:right">${fmt(totalNeto)}</td>
        <td>${estado ? estado.label : '—'}</td>
      </tr>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"/><title>Ventas</title>
<style>
  body{font-family:Arial,sans-serif;font-size:12px;padding:20px}
  h2{margin-bottom:2px}.sub{color:#666;margin-bottom:14px;font-size:11px}
  table{width:100%;border-collapse:collapse}
  th{background:#f3f4f6;padding:7px 10px;text-align:left;font-size:11px}
  td{padding:7px 10px;border-bottom:1px solid #e5e7eb}
  .total{font-weight:700;font-size:14px;margin-top:10px;text-align:right}
  .foot{margin-top:14px;font-size:10px;color:#9ca3af}
</style></head><body>
  <h2>${ventasTab === 'cotizaciones' ? 'Historial de Cotizaciones' : 'Historial de Ventas'} — ${_esc(CFG.biz)}</h2>
  <div class="sub">
    Período: ${rangeLabels[ventasRange]||ventasRange} ·
    ${sales.length} transacciones · ${fdate(today())}
  </div>
  <table>
    <thead><tr>
      <th>#</th><th>Comprobante</th><th>Fecha</th><th>Cliente</th>
      <th>Método</th><th style="text-align:right">ITBIS</th>
      <th style="text-align:right">Total</th><th>Estado</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="total">Total: ${fmt(total)}</div>
  <div class="foot">${_esc(CFG.biz)} · ${_esc(CFG.phone)} · ${_esc(CFG.addr)}</div>
</body></html>`;

  printHTML(html, 'reporte');
}

// ══════════════════════════════════════════════
// DEVOLUCIONES
// ══════════════════════════════════════════════
async function renderDevoluciones(el) {
  // Consulta exclusiva y paginada: esta pantalla no debe cargar ni reemplazar
  // el historial global de Ventas para encontrar sus notas de crédito.
  el.innerHTML = '<div class="empty"><p>Cargando devoluciones...</p></div>';
  let devs = [];
  let devCount = 0;
  try {
    [devs, devCount] = await Promise.all([
      window.api.sales.getAll({ range: 'all', view: 'returns', limit: 100, offset: 0 }),
      window.api.sales.count({ range: 'all', view: 'returns' }),
    ]);
  } catch (error) {
    if (page !== 'devoluciones' || !el.isConnected) return;
    el.innerHTML = '';
    el.appendChild(h('div', { class: 'empty' },
      h('p', null, 'No se pudo cargar el historial de devoluciones.'),
      h('button', { class: 'btn btn-dark', onclick: () => renderDevoluciones(el) }, 'Reintentar')
    ));
    window.api?.log?.error?.('devoluciones:carga', error?.message || String(error));
    return;
  }
  if (page !== 'devoluciones' || !el.isConnected) return;
  el.innerHTML = '';

  el.appendChild(h('div', { class: 'sec-hdr mobile-module-heading' },
    h('div', null,
      h('div', { class: 'sec-title' }, 'Devoluciones y notas de crédito'),
      h('div', { class: 'sec-sub' }, 'Devuelve productos o consulta ajustes monetarios emitidos')
    )
  ));

  const totalCreditos = Number(devCount) || 0;
  const ajustes = devs.filter(d => d.correction_kind === 'monetary_credit').length;
  const tipos = [
    { label: 'Devoluciones de productos', count: devs.length - ajustes },
    { label: 'Ajustes monetarios', count: ajustes },
  ];
  el.appendChild(h('div', { class: 'mobile-summary-metrics devoluciones-mobile-summary' },
    h('div', { class: 'metric mobile-summary-featured' },
      h('div', { class: 'met-label' }, 'Historial de créditos'),
      h('div', { class: 'met-val' }, totalCreditos)
    ),
    tipos.map(({ label, count }) => {
      const metric = h('div', { class: 'metric mobile-summary-bar' },
        h('div', { class: 'met-label' }, label),
        h('div', { class: 'met-val' }, count)
      );
      metric.style.setProperty('--mobile-bar-size', (count / (devs.length || 1) * 100) + '%');
      return metric;
    }),
    totalCreditos > devs.length
      ? h('div', { class: 'metric mobile-summary-total' },
          h('div', { class: 'met-label' }, 'Registros mostrados'),
          h('div', { class: 'met-val' }, devs.length + ' de ' + totalCreditos)
        )
      : null
  ));

  const searchCard = h('div', { class: 'card mb20' });
  searchCard.appendChild(
    h('div', { style: { fontWeight: 700, fontSize: '13px', marginBottom: '12px' } },
      'Buscar factura para devolver productos')
  );

  const searchRow = h('div', { class: 'flex devoluciones-mobile-search', style: { gap: '8px' } },
    h('div', { class: 'inp-ic', style: { flex: 1 } },
      h('div', { class: 'ic', html: svg('search') }),
      h('input', {
        class: 'inp', type: 'text', id: 'dev-search-inp',
        'aria-label': 'Buscar factura para devolver productos',
        placeholder: 'Buscar por # factura (ej: 3), nombre o cédula del cliente...',
        onkeydown: e => { if (e.key === 'Enter') buscarFacturaDevolucion(); }
      })
    ),
    h('button', {
      class: 'btn btn-dark',
      onclick: buscarFacturaDevolucion,
      html: `${svg('search')} Buscar`
    })
  );
  searchCard.appendChild(searchRow);
  searchCard.appendChild(h('div', { id: 'dev-result', style: { marginTop: '14px' } }));
  el.appendChild(searchCard);

  // Auto-búsqueda si viene desde el historial de ventas
  if (window._devolucionFromSaleId) {
    const fromId = window._devolucionFromSaleId;
    window._devolucionFromSaleId = null;
    setTimeout(() => {
      const inp = document.getElementById('dev-search-inp');
      if (inp) {
        inp.value = String(fromId);
        buscarFacturaDevolucion();
      }
    }, 100);
  }

  // Historial devoluciones
  const histCard = h('div', { class: 'card mobile-list-card' });
  histCard.appendChild(h('div', { class: 'fxb mb8 devoluciones-desktop-heading' },
        h('div', { class: 'card-title' }, `Historial de créditos (${Number(devCount) || 0})`)
  ));

  if (!devs.length) {
    histCard.appendChild(h('div', { class: 'empty', style: { padding: '24px' } },
      h('div', { html: svg('return'), 'aria-hidden': 'true', style: { color: 'var(--muted2)' } }),
      h('p', null, 'Sin devoluciones ni notas de crédito registradas')
    ));
  } else {
    const tw  = h('div', { class: 'tw' });
    const tbl = h('table', { class: 'mobile-card-table', role: 'table' },
      h('thead', { role: 'rowgroup' },
        h('tr', { role: 'row' },
          ...['#','Fecha','Cliente','Factura Orig.','Total',''].map(t =>
            h('th', { role: 'columnheader', scope: 'col', 'aria-label': t || 'Acciones' }, t)
          )
        )
      )
    );
    const tbody = h('tbody', { role: 'rowgroup' });
    devs.forEach(d => {
      const fecha = (d.sale_date || d.date || '').split('T')[0].split(' ')[0];
      tbody.appendChild(h('tr', { role: 'row', style: { background: 'var(--red-bg)' } },
        h('td', { class: 'tm mobile-card-title', role: 'cell' }, facturaLabel(d)),
        h('td', { class: 'ts', role: 'cell', 'data-label': 'Fecha' }, fdate(fecha)),
        h('td', { role: 'cell', 'data-label': 'Cliente' },
          h('div', { class: 'tb' }, d.customer_name || d.clientName || '—'),
          h('div', { class: 'ts' },
            d.correction_kind === 'monetary_credit' ? 'Ajuste monetario' : 'Devolución de productos')
        ),
        h('td', { class: 'tm', role: 'cell', 'data-label': 'Factura original' },
          d.original_sale_id ? facturaLabelOriginal(d) : '—'),
        h('td', { role: 'cell', 'data-label': 'Total' },
          h('span', { style: { fontWeight: 700, color: 'var(--red)' } },
            `-${fmt(d.total)}`)),
        h('td', { class: 'mobile-card-actions', role: 'cell' },
          h('button', {
            class: 'btn btn-ghost btn-sm',
            onclick: () => openDetalleVentaModal(d),
            html: `${svg('eye')} Ver`
          })
        )
      ));
    });
    tbl.appendChild(tbody);
    tw.appendChild(tbl);
    histCard.appendChild(tw);
    if (Number(devCount) > devs.length) {
      histCard.appendChild(h('div', { class: 'ts', style: { paddingTop: '10px' } },
        `Mostrando las ${devs.length} devoluciones más recientes de ${devCount}. Usa la búsqueda para localizar una factura específica.`
      ));
    }
  }
  el.appendChild(histCard);
}

async function buscarFacturaDevolucion() {
  const q      = document.getElementById('dev-search-inp')?.value?.trim();
  const result = document.getElementById('dev-result');
  if (!result) return;
  result.innerHTML = '<div style="color:var(--muted);font-size:12px">Buscando...</div>';

  let matches = [];
  try {
    matches = await window.api.sales.getAll({
      range: 'all', view: 'sales', q: q || '', limit: 30, offset: 0,
    });
  } catch (error) {
    result.innerHTML = '<div class="alrt r"><div><div class="alrt-title">No se pudo completar la búsqueda</div><div class="alrt-sub">Intenta nuevamente; ninguna factura fue modificada.</div></div></div>';
    window.api?.log?.error?.('devoluciones:busqueda', error?.message || String(error));
    return;
  }

  result.innerHTML = '';

  if (!matches.length) {
    result.appendChild(h('div', { class: 'alrt a' },
      h('div', { class: 'alrt-dot a' }),
      h('div', null,
        h('div', { class: 'alrt-title' }, q ? 'Sin resultados para esa búsqueda' : 'Sin facturas disponibles'),
        h('div', { class: 'alrt-sub' },
          q
            ? `No se encontró ninguna factura con "${q}". Intenta con el número sin ceros (ej: 3), nombre del cliente o cédula.`
            : 'No hay facturas activas disponibles para devolver. Las devoluciones solo aplican a facturas completadas.'
        )
      )
    ));
    return;
  }

  const completeMatches = await Promise.all(matches.map(async s => ({
    summary: s,
    detail: await window.api.sales.getById({ id: s.id }),
  })));
  for (const { summary: s, detail: saleCompleto } of completeMatches) {
    const items = (saleCompleto?.items || []).filter(i =>
      Number(i.returnable_qty ?? i.qty) > 0
    );
    if (!items.length) continue;
    const fecha = (s.sale_date || '').split('T')[0].split(' ')[0];

    const card = h('div', { class: 'card', style: { marginBottom: '8px' } });
    card.appendChild(h('div', { class: 'fxb devoluciones-mobile-result-heading', style: { marginBottom: '8px' } },
      h('div', null,
        h('span', { style: { fontWeight: 700 } }, `Factura ${facturaLabel(s)}`),
        h('span', { class: 'ts', style: { marginLeft: '10px' } },
          `${fdate(fecha)} · ${s.customer_name || 'Consumidor Final'}`)
      ),
      h('div', { style: { fontWeight: 800, fontSize: '15px' } }, fmt(s.total))
    ));

    items.forEach((item, idx) => {
      card.appendChild(h('div', { class: 'devol-item' },
        h('input', { class: 'devol-chk', type: 'checkbox',
          id: `dev-chk-${s.id}-${idx}`, checked: true }),
        h('div', { style: { flex: 1 } },
          h('div', { style: { fontSize: '12px', fontWeight: 600 } },
            item.product_name || item.name),
          h('div', { style: { fontSize: '10px', color: 'var(--muted)' } },
            `${item.returnable_qty ?? item.qty} disponible(s) de ${item.qty} · ${fmt(item.unit_price || item.price)} c/u`)
        ),
        h('input', {
          class: 'inp', type: 'number',
          id: `dev-qty-${s.id}-${idx}`,
          value: item.returnable_qty ?? item.qty, min: 1, max: item.returnable_qty ?? item.qty,
          style: { width: '56px', padding: '4px 6px', fontSize: '12px', textAlign: 'center' }
        })
      ));
    });

    card.appendChild(h('div', { style: { marginTop: '10px' } },
      h('button', {
        class: 'btn btn-red',
        onclick: () => procesarDevolucion(s, items),
        html: `${svg('return')} Procesar Devolución`
      })
    ));
    result.appendChild(card);
  }
}

async function procesarDevolucion(originalSale, items) {
  const returnItems = [];
  items.forEach((item, idx) => {
    const chk   = document.getElementById(`dev-chk-${originalSale.id}-${idx}`);
    const qtyEl = document.getElementById(`dev-qty-${originalSale.id}-${idx}`);
    if (chk?.checked) {
        returnItems.push({
          sale_item_id: item.id,
          product_id:   item.product_id,
          product_code: item.product_code || '',
          product_name: item.product_name || item.name,
          unit_cost:    item.unit_cost  || 0,
          unit_price:   item.unit_price || item.price,
          taxable:      item.taxable,
          tax_pct:      item.tax_pct,
          tax_amt:      item.tax_amt,
          net_subtotal: item.net_subtotal,
          original_qty: item.qty,
          qty: Math.min(
            parseInt(qtyEl?.value) || (item.returnable_qty ?? item.qty),
            item.returnable_qty ?? item.qty
          ),
        });
      }
  });

  if (!returnItems.length) {
    toast('Selecciona al menos un artículo', 'err'); return;
  }

  const taxPct   = originalSale.type === 'factura'
    ? (originalSale.tax_pct != null ? originalSale.tax_pct : (CFG.itbis ?? 18))
    : 0;
    const hasIncludedTaxSnapshot = returnItems.some(i =>
      i.taxable !== null && i.taxable !== undefined ||
      i.tax_pct !== null && i.tax_pct !== undefined ||
      i.tax_amt !== null && i.tax_amt !== undefined ||
      i.net_subtotal !== null && i.net_subtotal !== undefined
    );
    const totals = hasIncludedTaxSnapshot
      ? (() => {
          const subtotal = ventasRound2(returnItems.reduce((sum, i) => {
            const ratio = i.original_qty ? i.qty / i.original_qty : 0;
            return sum + (Number(i.net_subtotal) || 0) * ratio;
          }, 0));
          const taxAmt = ventasRound2(returnItems.reduce((sum, i) => {
            const ratio = i.original_qty ? i.qty / i.original_qty : 0;
            return sum + (Number(i.tax_amt) || 0) * ratio;
          }, 0));
          return { subtotal, taxAmt, total: ventasRound2(subtotal + taxAmt) };
        })()
      : (() => {
          return ventasCalcIncludedTotals(returnItems, {
            type: originalSale.type,
            discPct: originalSale.discount_pct || originalSale.disc || 0,
          });
        })();
    const total = totals.total;

  confirmModal(
    `¿Procesar devolución de ${returnItems.length} artículo(s) por <strong>${fmt(total)}</strong>?`,
    async () => {
      const result = await window.api.sales.return({
        originalSaleId: originalSale.id,
        items:          returnItems,
        reason:         `Devolución procesada por ${user.name}`,
        requestUserId:  user.id,
      });

      if (!result.ok) { toast(result.error || 'Error al procesar', 'err'); return; }

      await reloadSales({ range: 'all' });
      await reloadProducts();
      await reloadCustomers();
      toast(`✓ Devolución #${result.returnId} registrada — ${fmt(result.total)} devueltos`);
      ventasSendEcfNote(result);
      if (result.overpayment > 0) {
        toast(`⚠ El cliente ya había pagado de más por esta factura — excedente de ${fmt(result.overpayment)} a revisar manualmente (reembolso o crédito)`, 'w');
      }
      closeModal();
      veloRepaint(() => renderDevoluciones(document.getElementById('page')));
    },
    'Confirmar Devolución',
    'btn-red'
  );
}
