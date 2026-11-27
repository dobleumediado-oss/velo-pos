// ── Grid de productos ─────────────────────────
// En una sustitución, las unidades de la factura original vuelven al
// inventario dentro de la misma operación: cuentan como disponibles.

function posSubstitutionStock(productId) {
  const credit = currentInv()?.substitutesStockCredit || {};
  return Number(credit[Number(productId)] || 0);
}

function _posAvailableStock(product) {
  // Serializado (VELO TECH POS): disponibilidad = unidades en stock. Fungible
  // (auto-repuestos): campo numérico menos lo reservado en despacho.
  const base = product && product.serialized
    ? (Number(product.effective_stock) || 0)
    : (Number(product?.stock) || 0);
  return Math.max(0, base - (Number(product?.reserved_stock) || 0));
}

function renderPOSGrid() {
  const grid = document.getElementById('pos-grid');
  if (!grid) return;

  const cat = document.getElementById('pos-cat')?.value || '';
  const inv = currentInv();
  const pm  = inv.pmode || 'retail';

  const prods = posRuntime.catalog.filter(DB.products, posRuntime.getSearch(), cat);

  if (!prods.length) {
    grid.innerHTML = `
      <div style="grid-column:1/-1;text-align:center;padding:44px;color:var(--muted2)">
        <div class="pos-empty-icon" aria-hidden="true" style="margin-bottom:8px">${svg('search')}</div>
        <div style="font-weight:600">Sin resultados</div>
      </div>`;
    return;
  }

  // HTML de una tarjeta de producto
  const cardHTML = (p) => {
    const price  = (pm === 'wholesale' && p.wholesale > 0) ? p.wholesale : p.price;
    const available = _posAvailableStock(p);
    const reserved = Number(p.reserved_stock) || 0;
    const isOut  = available <= 0;
    const isLow  = available > 0 && available <= p.stock_min;
    const inCart = inv.cart.find(i => i.pid === p.id);
    return `
      <div class="prod-card ${isOut ? 'out' : ''}"
           onclick="${isOut ? '' : `posAddItem(${p.id})`}"
           id="pcard-${p.id}"
           style="cursor:${isOut ? 'not-allowed' : 'pointer'};opacity:${isOut ? '.4' : '1'}">
        <div class="pc-icon">${svg('pkg')}</div>
        <div class="pc-name">${p.name}</div>
        <div class="pc-code">${p.code}${p.condition && p.condition !== 'nuevo'
          ? ` · <span style="color:var(--amber);font-weight:700;font-size:9px;text-transform:uppercase">${
              p.condition === 'usado' ? 'USADO' :
              p.condition === 'reacondicionado' ? 'REACOND.' :
              p.condition === 'consignacion' ? 'CONSIG.' : 'ESPECIAL'
            }</span>` : ''}</div>
        <div class="pc-price">${fmt(price)}</div>
        ${p.taxable === 0 ? '' : `<div style="font-size:9.5px;font-weight:700;color:var(--blue);margin-top:1px">ITBIS incl.</div>`}
        ${p.model ? `<div style="font-size:10px;font-weight:600;color:var(--blue);margin-top:2px">${p.model}</div>` : ''}
        <div class="pc-stock" style="color:${isLow ? 'var(--red)' : 'var(--muted2)'}">
          ${isOut ? 'Sin disponibilidad' : `${available} disponibles`}${reserved > 0 ? ` · ${reserved} reservados` : ''}
        </div>
        ${inCart ? `<div style="margin-top:5px;font-size:10px;font-weight:700;
          color:var(--green);background:var(--green-bg);padding:2px 6px;
          border-radius:20px;display:inline-block">En carrito: ${inCart.qty}</div>` : ''}
      </div>`;
  };

  // ── Renderizado incremental ──────────────────────────────────────
  // Pintar 1200+ tarjetas de golpe congela la UI. Pintamos un lote inicial
  // y cargamos el resto al hacer scroll en el contenedor de la grilla.
  const BATCH = 60;
  let rendered = Math.min(BATCH, prods.length);
  grid.innerHTML = prods.slice(0, rendered).map(cardHTML).join('');

  if (rendered < prods.length) {
    const scroller = grid.closest('[style*="overflow"]') || grid.parentElement;
    const loadMore = () => {
      if (rendered >= prods.length) return;
      grid.insertAdjacentHTML('beforeend',
        prods.slice(rendered, rendered + BATCH).map(cardHTML).join(''));
      rendered += BATCH;
    };
    if (scroller) {
      // Listener nombrado para poder limpiarlo al re-renderizar la grilla.
      if (scroller._posScrollHandler) scroller.removeEventListener('scroll', scroller._posScrollHandler);
      scroller._posScrollHandler = () => {
        if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 400) loadMore();
      };
      scroller.addEventListener('scroll', scroller._posScrollHandler);
    }
  }
}
