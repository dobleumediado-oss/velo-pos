// ══════════════════════════════════════════════
// inventario.js — Gestión de Inventario
//   · CRUD productos → SQLite
//   · Kardex por producto (historial completo)
//   · Entrada de mercancía rápida
//   · Ajuste con motivo obligatorio
//   · Reporte de stock bajo
//   · Exportar inventario PDF
// ══════════════════════════════════════════════

let invSearch = '';
let invCat    = '';
let invModel  = '';
let invSort   = 'name';
let invTab    = 'todos'; // todos | bajo | sin_stock | por_modelo | historial | consignados
let invPage   = 1;
let invPageSize = 80;
// Producto recién guardado: la tabla salta a su página y lo resalta unos
// segundos. Sin esto, un alta queda invisible hasta buscarla a mano, porque el
// listado se ordena por nombre y se pagina de 80 en 80.
let invFocusProductId = null;
let invFocusTimer = null;
let invHistSearch = '';
let invHistRange = 'month';
let invHistFrom = '';
let invHistTo = '';
let invHistSource = '';
let invHistAccounting = '';
let invHistRows = [];
let invHistLoadedKey = '';
let invHistToken = 0;
let invRenderTimer = null;
let invProductReloadToken = 0;
let invCountState = null;
let invCountSearch = '';
let invCountPage = 1;
let invCountView = 'pendientes';
let invCountSort = 'nombre';
let invCountLoadToken = 0;
const invCountEdits = new Map();
let invCountContextKey = '';
let invCountOverlay = null;
let invConsignmentSearch = '';
let invConsignmentLoadToken = 0;

const invEsc = s => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

// Los artículos fungibles usan products.stock/cost. En equipos serializados la
// existencia y el valor reales salen de las unidades físicas por IMEI/serial.
function invProductStock(product) {
  const value = Number(product?.serialized) === 1 ? product?.effective_stock : (product?.effective_stock ?? product?.stock);
  return Math.max(0, Number(value) || 0);
}

function invProductCost(product) {
  return Math.max(0, Number(product?.effective_cost ?? product?.cost) || 0);
}

// El servidor oculta costos (null) a quien no tiene permiso; aquí solo se evita
// mostrar ceros o cálculos falsos. Nunca se muestra 0 cuando el dato se desconoce.
function invCanCosts() {
  return typeof window.veloCanViewCosts === 'function' ? window.veloCanViewCosts() : true;
}
const INV_LOCKED = '<span title="Requiere permiso para ver costos">🔒</span>';

function invProductValue(product) {
  const stored = Number(product?.effective_inventory_value);
  return Number.isFinite(stored) ? Math.max(0, stored) : invProductStock(product) * invProductCost(product);
}

const invIdle = (fn) => {
  if (typeof window !== 'undefined' && window.requestIdleCallback) {
    return window.requestIdleCallback(fn, { timeout: 250 });
  }
  return setTimeout(fn, 16);
};

function scheduleInvTableRender(delay = 90) {
  clearTimeout(invRenderTimer);
  invRenderTimer = setTimeout(() => renderInvTable(), delay);
}

function invalidateInvHistoryCache() {
  invHistLoadedKey = '';
}

function patchInvProductLocal(id, patch = {}) {
  const idx = DB.products.findIndex(p => Number(p.id) === Number(id));
  if (idx >= 0) DB.products[idx] = { ...DB.products[idx], ...patch, id: DB.products[idx].id };
  else if (patch && id) DB.products.push({ ...patch, id });
}

function removeInvProductLocal(id) {
  DB.products = DB.products.filter(p => Number(p.id) !== Number(id));
}

// Mismo criterio de visibilidad para la tabla y para decidir si un producto
// recién guardado quedaría escondido tras los filtros activos.
function invMatchesFilters(p, qNorm = searchNorm(invSearch)) {
  const stockMin = p.stock_min || 5;
  const stock = invProductStock(p);
  if (invTab === 'bajo'      && !(stock > 0 && stock <= stockMin)) return false;
  if (invTab === 'sin_stock' && stock !== 0) return false;
  if (invTab === 'por_modelo' && !p.model) return false;
  const mCat = !invCat || p.category === invCat;
  const mQ   = !qNorm ||
    matchText(p.name, qNorm)    ||
    matchText(p.code, qNorm)    ||
    matchText(p.brand, qNorm)   ||
    matchText(p.model, qNorm)   ||
    matchText(p.barcode, qNorm);
  return mCat && mQ;
}

// Página en la que quedó un producto dentro del listado ya filtrado y ordenado.
// Aparte para poder comprobarla sin montar la tabla entera.
function invPageForFocus(rows, pageSize, focusId, currentPage) {
  const size = Math.max(1, Number(pageSize) || 0);
  if (!focusId || !Array.isArray(rows)) return currentPage;
  const at = rows.findIndex(row => Number(row.id) === Number(focusId));
  return at >= 0 ? Math.floor(at / size) + 1 : currentPage;
}

function invHeaderStatsText() {
  const prods = DB.products || [];
  const low = prods.filter(p => invProductStock(p) > 0 && invProductStock(p) <= (p.stock_min || 5));
  const out = prods.filter(p => invProductStock(p) === 0);
  const totalVal = prods.reduce((a, p) => a + invProductValue(p), 0);
  return `${prods.length} productos · ${invCanCosts() ? `Valor costo: ${fmt(totalVal)} · ` : ''}` +
    `${low.length} bajo mínimo · ${out.length} sin stock`;
}

// Las cifras de la cabecera cambian con cada alta, baja o ajuste. Se actualizan
// solas para no obligar a salir y volver a entrar al módulo.
function refreshInvHeaderStats() {
  const target = document.getElementById('inv-header-stats');
  if (target) target.textContent = invHeaderStatsText();
}

function renderInvCurrentView() {
  if (document.getElementById('inv-table-wrap')) {
    renderInvTable();
    refreshInvHeaderStats();
    return;
  }
  const page = document.getElementById('page');
  if (page) renderInventario(page);
}

async function refreshInventoryDataDeferred({ invalidateHistory = false } = {}) {
  const token = ++invProductReloadToken;
  await new Promise(resolve => (
    typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(resolve)
      : setTimeout(resolve, 0)
  ));
  try {
    await reloadProducts();
    if (token !== invProductReloadToken) return;
    if (invalidateHistory) invalidateInvHistoryCache();
    renderInvCurrentView();
  } catch (e) {
    console.warn('[inventario] refresco diferido:', e.message);
  }
}

function applyInventoryMutation({
  productId, patch, remove = false, invalidateHistory = false, focus = false,
} = {}) {
  if (invalidateHistory) invalidateInvHistoryCache();
  if (remove) removeInvProductLocal(productId);
  else if (productId && patch) patchInvProductLocal(productId, patch);
  let filtersCleared = false;
  if (focus && productId && !remove) {
    invFocusProduct(productId);
    const product = (DB.products || []).find(row => Number(row.id) === Number(productId));
    // El usuario acaba de pedir justamente ese registro: si los filtros activos
    // lo dejarían fuera de la vista, se limpian en lugar de esconderlo.
    if (product && !invMatchesFilters(product)) {
      invTab = 'todos'; invCat = ''; invSearch = '';
      filtersCleared = true;
    }
  }
  if (filtersCleared) {
    const page = document.getElementById('page');
    if (page) renderInventario(page);
  } else {
    renderInvCurrentView();
  }
  refreshInventoryDataDeferred({ invalidateHistory });
}

function invFocusProduct(productId) {
  invFocusProductId = Number(productId) || null;
  if (invFocusTimer) clearTimeout(invFocusTimer);
  invFocusTimer = setTimeout(() => {
    invFocusProductId = null;
    invFocusTimer = null;
    if (document.getElementById('inv-table-wrap')) renderInvTable();
  }, 4000);
}

function renderInventario(el) {
  const contextKey = `${CFG?.activeBusinessId || CFG?.biz || 'principal'}:${user?.id || ''}`;
  if (invCountContextKey !== contextKey) {
    invCountContextKey = contextKey;
    invCountState = null; invCountEdits.clear(); invCountSearch = ''; invCountPage = 1;
    invCountView = 'pendientes'; invCountSort = 'nombre';
    if (invTab === 'conteo') invTab = 'todos';
    invCountOverlay?.remove(); invCountOverlay = null;
  }
  el.innerHTML = '';

  const prods    = DB.products;
  const intelligence = window.VELOInventoryIntelligence?.buildInventoryIntelligence(prods);
  const lowStock = intelligence?.lowStock || prods.filter(p => invProductStock(p) > 0 && invProductStock(p) <= (p.stock_min || 5));
  const outStock = intelligence?.outOfStock || prods.filter(p => invProductStock(p) === 0);
  const changedProducts = prods.filter(p => p.last_price_change_id);
  const totalVal = prods.reduce((a, p) => a + invProductValue(p), 0);

  // ── Header ──────────────────────────────────
  el.appendChild(h('div', { class: 'sec-hdr mobile-module-heading' },
    h('div', null,
      h('div', { class: 'sec-title' }, 'Inventario'),
      h('div', { class: 'sec-sub', id: 'inv-header-stats' }, invHeaderStatsText())
    ),
    h('div', { class: 'flex mobile-module-actions', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
      // VELO TECH: encabezado compacto (acciones principales + «Más operaciones»); el resto de verticales no cambia.
      ...((window._vertical?.id === 'tech' && typeof window.invTechHeaderActions === 'function') ? window.invTechHeaderActions(h) : [
      ...((window._vertical && window._vertical.serialized) ? [h('button', {
        class: 'btn btn-out btn-sm',
        onclick: openBuscarImeiModal,
        html: `${svg('search')} Buscar IMEI`
      }), h('button', {
        class: 'btn btn-out btn-sm',
        onclick: openTechDescriptionTemplates,
        html: `${svg('edit')} Descripciones`
      })] : []),
      h('button', {
        class: 'btn btn-out btn-sm',
        onclick: exportInventarioPDF,
        html: `${svg('pdf')} PDF`
      }),
      h('button', {
        class: 'btn btn-out btn-sm',
        onclick: () => guardarDocumentoExcel(exportInventarioPDF, 'Inventario', 'Inventario'),
        html: `${svg('download')} Excel`
      }),
      h('button', {
        class: 'btn btn-out btn-sm',
        onclick: openEntradaMercanciaModal,
        html: `${svg('download')} Entrada`
      }),
      h('button', {
        class: 'btn btn-out btn-sm',
        onclick: openInvCountWindow,
        html: `${svg('check')} Conteo físico`
      }),
      ...((window._vertical?.id === 'tech' && typeof window.openInventoryRecommendations === 'function') ? [h('button', {
        class: 'btn btn-out btn-sm',
        onclick: () => window.openInventoryRecommendations(),
        html: `${svg('alert')} Recomendaciones`
      })] : []),
      ...((window._vertical?.id === 'tech' && typeof window.openInventoryIntelligence === 'function') ? [h('button', {
        class: 'btn btn-out btn-sm',
        onclick: () => window.openInventoryIntelligence(),
        html: `${svg('chart') || ''} Inteligencia`
      })] : []),
      ...((window._vertical?.id === 'tech' && ['admin', 'superadmin'].includes(window._currentUser?.role) && typeof window.openInvBranchPanel === 'function') ? [h('button', {
        class: 'btn btn-out btn-sm',
        onclick: () => window.openInvBranchPanel(),
        html: `${svg('box')} Sucursales`
      })] : []),
      h('button', {
        class: 'btn btn-out btn-sm',
        onclick: openMoverCategoriaModal,
        html: `${svg('edit')} Mover Categoría`
      }),
      ...(window._vertical?.serialized ? [h('button', {
        class: 'btn btn-out btn-sm',
        onclick: () => openProductoModal(null, { accessory: true }),
        html: `${svg('plus')} Accesorio o insumo`
      })] : []),
      h('button', {
        class: 'btn btn-dark',
        onclick: () => openProductoModal(),
        html: `${svg('plus')} ${vterm('new_product', 'Nuevo Producto')}`
      })
      ])
    )
  ));

  // Áreas del inventario TECH (Resumen, Dispositivos, Accesorios…); la tabla clásica vive en «Resumen».
  if (window._vertical?.id === 'tech' && typeof window.invAreaNav === 'function') el.appendChild(window.invAreaNav(h));

  // ── Métricas ─────────────────────────────────
  const metWrap = h('div', { class: 'metrics mobile-summary-metrics',
    style: { gridTemplateColumns: 'repeat(4,1fr)', marginBottom: '18px' } });
  [
    { place: 'total', icon: 'box', color: 'b', label: 'Productos', val: prods.length },
    { place: 'featured', icon: 'dollar', color: 'g', label: 'Valor Inventario', val: invCanCosts() ? fmt(totalVal) : '🔒 Restringido' },
    { place: 'bar', icon: 'alert', color: 'a', label: 'Stock Bajo', val: lowStock.length },
    { place: 'bar', icon: 'trash', color: 'r', label: 'Sin Stock', val: outStock.length },
  ].forEach(m => {
    const metric = h('div', { class: `metric mobile-summary-${m.place}`,
      style: m.color === 'r' && outStock.length > 0 ? { cursor:'pointer' } : {},
      onclick: m.color === 'r' && outStock.length > 0
        ? () => { invTab = 'sin_stock'; renderInvTable(); }
        : m.color === 'a' && lowStock.length > 0
        ? () => { invTab = 'bajo'; renderInvTable(); }
        : null
    },
      h('div', { class: 'met-top' },
        h('div', { class: `met-icon ${m.color}`, html: svg(m.icon) })
      ),
      h('div', { class: 'met-label' }, m.label),
      h('div', { class: 'met-val' }, String(m.val))
    );
    if (m.place === 'bar') {
      metric.style.setProperty('--mobile-bar-size', `${100 * m.val / Math.max(1, prods.length)}%`);
    }
    metWrap.appendChild(metric);
  });
  el.appendChild(metWrap);

  if (intelligence?.recommendations?.length) {
    el.appendChild(h('div', { class: 'card', style: { padding: '14px 16px', marginBottom: '16px' } },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'baseline', marginBottom: '10px' } },
        h('strong', null, 'Alertas de inventario'),
        h('span', { class: 'ts' }, `${intelligence.references} referencias · ${intelligence.physicalUnits} unidades registradas`)
      ),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '8px' } },
        ...intelligence.recommendations.map(item => h('button', {
          class: 'btn btn-out',
          style: { textAlign: 'left', whiteSpace: 'normal', padding: '10px 12px' },
          onclick: () => { invTab = item.action; invPage = 1; renderInvTable(); },
        }, h('div', null,
          h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '8px', fontWeight: '700' } },
            h('span', null, item.title), h('span', null, String(item.count))
          ),
          h('div', { class: 'ts', style: { whiteSpace: 'normal', marginTop: '4px' } }, item.detail)
        )))
      )
    ));
  }

  // ── Filtros y tabs ───────────────────────────
  el.appendChild(
    h('div', { class: 'flex', style: { marginBottom: '10px', gap: '8px', flexWrap: 'wrap' } },
      h('div', { class: 'tabs', id: 'inv-tabs', style: { marginBottom: 0 } },
        ...[
          { k: 'todos',     l: 'Todos' },
          { k: 'bajo',      l: `Stock bajo (${lowStock.length})` },
          { k: 'sin_stock',  l: `Sin stock (${outStock.length})` },
          { k: 'por_modelo', l: 'Por Modelo' },
          { k: 'historial',  l: `Historial (${changedProducts.length})` },
          ...(window._vertical?.id === 'auto_parts' ? [{ k: 'consignados', l: 'Consignados' }] : []),
        ].map(t => h('button', {
          class: `tab ${invTab === t.k ? 'on' : ''}`,
          'data-tab': t.k,
          onclick: () => {
            invTab = t.k;
            invPage = 1;
            // Mover el resaltado 'on' al tab activo sin redibujar todo
            const tabsEl = document.getElementById('inv-tabs');
            if (tabsEl) tabsEl.querySelectorAll('button[data-tab]').forEach(b =>
              b.classList.toggle('on', b.getAttribute('data-tab') === t.k));
            renderInvTable();
          }
        }, t.l))
      )
    )
  );

  el.appendChild(
    h('div', { id: 'inv-product-filters', class: 'flex mobile-module-filters', style: { marginBottom: '14px', gap: '8px', flexWrap: 'wrap' } },
      h('div', { class: 'inp-ic', style: { flex: 1, minWidth: '200px' } },
        h('div', { class: 'ic', html: svg('search') }),
        h('input', {
          class: 'inp', type: 'text',
          placeholder: 'Buscar por nombre, código, marca...',
          value: invSearch,
          oninput: e => { invSearch = e.target.value; invPage = 1; scheduleInvTableRender(); }
        })
      ),
      (() => {
        const sel = h('select', {
          class: 'inp', style: { width: '160px' },
          onchange: e => { invCat = e.target.value; invPage = 1; renderInvTable(); }
        });
        [{ v:'', l:'Todas las categorías' }, ...CATS.map(c => ({ v:c, l:c }))].forEach(o => {
          const op = document.createElement('option');
          op.value = o.v; op.textContent = o.l; op.selected = o.v === invCat;
          sel.appendChild(op);
        });
        return sel;
      })(),
      (() => {
        const sel = h('select', {
          class: 'inp', style: { width: '130px' },
          onchange: e => { invSort = e.target.value; invPage = 1; renderInvTable(); }
        });
        [
          { v:'name',       l:'Nombre A-Z'    },
          { v:'name-desc',  l:'Nombre Z-A'    },
          { v:'stock',      l:'Menor stock'   },
          { v:'stock-desc', l:'Mayor stock'   },
          { v:'price',      l:'Mayor precio'  },
          { v:'price-asc',  l:'Menor precio'  },
          { v:'cat',        l:'Categoría'     },
        ].forEach(o => {
          const op = document.createElement('option');
          op.value = o.v; op.textContent = o.l; op.selected = o.v === invSort;
          sel.appendChild(op);
        });
        return sel;
      })()
    )
  );

  const tableWrap = h('div', { id: 'inv-table-wrap' });
  el.appendChild(tableWrap);
  renderInvTable();
}

function renderInvTable() {
  const wrap = document.getElementById('inv-table-wrap');
  if (!wrap) return;
  wrap.innerHTML = '';
  const productFilters = document.getElementById('inv-product-filters');
  window.invRepaintAreas?.();
  const invAreaTabs = ['avanzada', 'movimientos', 'auditoria', 'reposicion', 'inteligencia'];
  if (productFilters) productFilters.style.display = (invTab === 'historial' || invTab === 'consignados' || invAreaTabs.includes(invTab)) ? 'none' : 'flex';

  if (invTab === 'avanzada' && typeof window.renderSmartInventory === 'function') {
    window.renderSmartInventory(wrap);
    return;
  }

  if (['movimientos', 'auditoria', 'reposicion', 'inteligencia'].includes(invTab) && typeof window.renderInvArea === 'function') {
    window.renderInvArea(wrap, invTab);
    return;
  }

  if (invTab === 'consignados') {
    renderInvConsignment(wrap);
    return;
  }

  if (invTab === 'conteo') {
    renderInvCount(wrap);
    return;
  }

  if (invTab === 'historial') {
    renderInvPriceHistory(wrap);
    return;
  }

  const qNorm = searchNorm(invSearch);

  let prods = DB.products.filter(p => invMatchesFilters(p, qNorm)).sort((a, b) => {
    if (invSort === 'name')       return a.name.localeCompare(b.name);
    if (invSort === 'name-desc')  return b.name.localeCompare(a.name);
    if (invSort === 'stock')      return invProductStock(a) - invProductStock(b);
    if (invSort === 'stock-desc') return invProductStock(b) - invProductStock(a);
    if (invSort === 'price')      return b.price - a.price;
    if (invSort === 'price-asc')  return a.price - b.price;
    if (invSort === 'cat')        return (a.category||'').localeCompare(b.category||'');
    return 0;
  });

  if (!prods.length) {
    wrap.appendChild(h('div', { class: 'empty' },
      h('div', { html: svg('box'), 'aria-hidden': 'true', style: { color: 'var(--muted2)' } }),
      h('p', null, invSearch ? 'Sin resultados' : 'Sin productos en esta vista'),
      h('span', null, invSearch ? 'Prueba otro término' : '')
    ));
    return;
  }

  // ── OPTIMIZACIÓN: innerHTML en vez de nodos individuales ──────────
  // Antes: ~900 nodos DOM con h() para 100 productos → lento
  // Ahora: 1 innerHTML con template string → instantáneo
  const esc = s => String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const signedFmt = n => {
    const v = Number(n) || 0;
    if (Math.abs(v) < 0.005) return fmt(0);
    return `${v > 0 ? '+' : '-'}${fmt(Math.abs(v))}`;
  };

  // Función que genera el HTML de una fila (índice = posición en prods)
  const rowHTML = (p, idx) => {
    const stockMin = p.stock_min || 5;
    const stock    = invProductStock(p);
    const cost     = invProductCost(p);
    const isLow    = stock > 0 && stock <= stockMin;
    const isOut    = stock === 0;
    const margin   = p.price > 0 ? Math.round(((p.price - cost) / p.price) * 100) : 0;
    const stockColor = isOut ? 'var(--red)' : isLow ? 'var(--amber)' : 'var(--green)';
    const condBadge = p.condition && p.condition !== 'nuevo'
      ? `<span class="badge a" style="margin-left:4px;font-size:10px">${
          p.condition === 'usado' ? 'Usado' :
          p.condition === 'reacondicionado' ? 'Reacond.' :
          p.condition === 'consignacion' ? 'Consig.' : 'Especial'
        }</span>` : '';
    const hasChange = !!p.last_price_change_id;
    const costDelta = Number(p.last_cost_delta || 0);
    const priceDelta = Number(p.last_price_delta || 0);
    const changeTone = costDelta > 0 ? 'var(--amber)' : costDelta < 0 ? 'var(--green)' : 'var(--muted)';
    const changeDate = p.last_price_changed_at
      ? fdate(String(p.last_price_changed_at).split(' ')[0].split('T')[0])
      : '';
    const changeCell = hasChange
      ? `<div style="font-size:11px;line-height:1.35">
           ${invCanCosts() ? `<div style="font-weight:700;color:${changeTone}">Costo ${signedFmt(costDelta)}</div>` : ''}
           <div style="color:var(--muted2)">Venta ${signedFmt(priceDelta)}</div>
           <div style="color:var(--muted2);font-size:10px">${changeDate}</div>
         </div>`
      : `<span style="font-size:11px;color:var(--muted2)">—</span>`;
    const focused = invFocusProductId && Number(p.id) === Number(invFocusProductId);
    return `<tr role="row" data-idx="${idx}"${focused ? ' class="inv-row-focus"' : ''}>
      <td role="cell" data-label="Código" class="tm" style="font-size:11px">${esc(p.code)}</td>
      <td role="cell" class="mobile-card-title">
        <div class="tb">${esc(p.name)}</div>
        <div class="ts">${esc(p.brand||'—')}</div>
      </td>
      <td role="cell" data-label="Modelo">
        ${p.model ? `<span class="badge n" style="background:var(--blue-bg,#eff6ff);color:var(--blue)">${esc(p.model)}</span>` : '<span style="color:var(--muted2);font-size:11px">—</span>'}
      </td>
      <td role="cell" data-label="Categoría">
        <span class="badge n">${esc(p.category||'—')}</span>${condBadge}
      </td>
      <td role="cell" data-label="Stock">
        <div style="font-weight:700;font-size:14px;color:${stockColor}">${stock}</div>
        <div style="font-size:10px;color:var(--muted2)">${esc(p.unit||'und')}</div>
      </td>
      <td role="cell" data-label="Mín" style="color:var(--muted);font-size:12px">${stockMin}</td>
      <td role="cell" data-label="Precio">
        <div style="font-weight:700;font-size:13px">${fmt(p.price)}</div>
        ${invCanCosts() ? `<div style="font-size:10px;color:var(--muted2)">${margin}% margen</div>` : ''}
      </td>
      <td role="cell" data-label="Mayorista" style="font-size:12px;color:var(--muted)">${fmt(p.wholesale)}</td>
      <td role="cell" data-label="Costo" style="font-size:12px;color:var(--muted)">${invCanCosts() ? fmt(cost) : INV_LOCKED}</td>
      <td role="cell" data-label="Último cambio">${changeCell}</td>
      <td role="cell" class="mobile-card-actions">
        <div class="flex" style="gap:3px">
          <button class="btn btn-ghost btn-sm" title="Ver kardex" data-action="kardex" data-idx="${idx}">${svg('chart')}</button>
          <button class="btn btn-ghost btn-sm" title="Editar producto" data-action="edit" data-idx="${idx}">${svg('edit')}</button>
          ${p.serialized ? '' : `<button class="btn btn-ghost btn-sm" title="Ajustar stock" data-action="ajuste" data-idx="${idx}">${svg('pkg')} Ajuste</button>`}
          ${(window._vertical && window._vertical.serialized) ? `<button class="btn btn-ghost btn-sm" title="Registrar equipos (IMEI)" data-action="equipos" data-idx="${idx}">${svg('pkg')} Equipos</button>` : ''}
          <button class="btn btn-ghost btn-sm" style="color:var(--red)" title="Eliminar" data-action="delete" data-idx="${idx}">${svg('trash')}</button>
        </div>
      </td>
    </tr>`;
  };

  // ── Paginación visible ───────────────────────────────────────────
  // Todos los productos ya están disponibles en memoria. Mostramos páginas
  // para que el usuario pueda recorrer el inventario completo sin llenar el
  // DOM de golpe; "Todos" queda disponible como decisión explícita.
  const totalRows = prods.length;
  const showAll = invPageSize === 'all';
  const pageSize = showAll ? totalRows : Math.max(1, Number(invPageSize) || 80);
  if (!showAll) invPage = invPageForFocus(prods, pageSize, invFocusProductId, invPage);
  const totalPages = showAll ? 1 : Math.max(1, Math.ceil(totalRows / pageSize));
  invPage = Math.max(1, Math.min(Number(invPage) || 1, totalPages));
  const start = showAll ? 0 : (invPage - 1) * pageSize;
  const end = showAll ? totalRows : Math.min(start + pageSize, totalRows);
  const pageRows = prods.slice(start, end)
    .map((p, i) => rowHTML(p, start + i)).join('');

  const pageSizeOptions = [50, 80, 100, 200].map(n =>
    `<option value="${n}" ${String(invPageSize) === String(n) ? 'selected' : ''}>${n}</option>`
  ).join('') + `<option value="all" ${showAll ? 'selected' : ''}>Todos</option>`;

  const pagerButtons = showAll ? '' : `
    <button class="btn btn-out btn-sm" data-page-action="first" ${invPage <= 1 ? 'disabled' : ''} title="Primera página">«</button>
    <button class="btn btn-out btn-sm" data-page-action="prev" ${invPage <= 1 ? 'disabled' : ''}>Anterior</button>
    <span style="font-size:12px;color:var(--muted);padding:0 4px">Página <strong>${invPage}</strong> de ${totalPages}</span>
    <button class="btn btn-out btn-sm" data-page-action="next" ${invPage >= totalPages ? 'disabled' : ''}>Siguiente</button>
    <button class="btn btn-out btn-sm" data-page-action="last" ${invPage >= totalPages ? 'disabled' : ''} title="Última página">»</button>`;

  const card = document.createElement('div');
  card.className = 'card mobile-list-card';
  card.innerHTML = `
    <div class="inv-pager" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:14px 16px;border-bottom:1px solid var(--line)">
      <div style="font-size:12px;color:var(--muted)">
        Mostrando <strong>${start + 1}–${end}</strong> de <strong>${totalRows}</strong> productos
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        <label for="inv-page-size" style="font-size:12px;color:var(--muted2)">Productos por página</label>
        <select id="inv-page-size" class="inp" style="width:92px;padding:7px 9px">${pageSizeOptions}</select>
      </div>
    </div>
    <div class="tw">
      <table class="velo-sticky-actions mobile-card-table" role="table">
        <thead role="rowgroup"><tr role="row">
          <th scope="col">Código</th><th scope="col">Producto</th><th scope="col">Modelo</th><th scope="col">Categoría</th>
          <th scope="col">Stock</th><th scope="col">Mín</th><th scope="col">Precio</th>
          <th scope="col">Mayorista</th><th scope="col">Costo</th><th scope="col">Último cambio</th><th scope="col" aria-label="Acciones"></th>
        </tr></thead>
        <tbody role="rowgroup">${pageRows}</tbody>
      </table>
    </div>
    <div class="inv-pager" style="display:flex;align-items:center;justify-content:${showAll ? 'flex-end' : 'space-between'};gap:10px;flex-wrap:wrap;padding:12px 16px;border-top:1px solid var(--line)">
      ${showAll ? '<span style="font-size:12px;color:var(--muted)">Inventario completo visible</span>' : `<span style="font-size:12px;color:var(--muted2)">${end - start} productos en esta página</span>`}
      <div style="display:flex;align-items:center;gap:6px">${pagerButtons}</div>
    </div>`;

  card.querySelector('#inv-page-size')?.addEventListener('change', e => {
    invPageSize = e.target.value === 'all' ? 'all' : Number(e.target.value);
    invPage = 1;
    renderInvTable();
  });

  card.addEventListener('click', e => {
    const pager = e.target.closest('[data-page-action]');
    if (!pager || pager.disabled) return;
    const action = pager.dataset.pageAction;
    if (action === 'first') invPage = 1;
    else if (action === 'prev') invPage = Math.max(1, invPage - 1);
    else if (action === 'next') invPage = Math.min(totalPages, invPage + 1);
    else if (action === 'last') invPage = totalPages;
    renderInvTable();
    document.getElementById('inv-product-filters')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Delegación de eventos: 1 listener en la tabla en vez de N botones
  card.addEventListener('click', e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const idx = parseInt(btn.dataset.idx);
    const p   = prods[idx];
    if (!p) return;
    const action = btn.dataset.action;
    if (action === 'kardex') openKardexModal(p);
    else if (action === 'edit')   openProductoModal(p);
    else if (action === 'ajuste') openAjusteModal(p);
    else if (action === 'equipos') abrirRegistroEquipos(p);
    else if (action === 'delete') confirmModal(
      `¿Eliminar <strong>${p.name}</strong>? El producto quedará inactivo.`,
      () => eliminarProducto(p.id), 'Eliminar'
    );
  });

  wrap.appendChild(card);
}

// ══════════════════════════════════════════════
// CONTEO FÍSICO MASIVO — BORRADOR SEPARADO DEL STOCK OPERATIVO
// ══════════════════════════════════════════════
async function invCountCall(method, data) {
  try { return await window.api.inventoryCount[method](data); }
  catch (error) {
    return { ok: false, error: error?.message === 'SERVER_OFFLINE'
      ? 'No se pudo confirmar la respuesta del servidor. Recarga Inventario para verificar el estado del conteo antes de intentarlo otra vez.'
      : (error?.message || 'No se pudo completar la operación') };
  }
}

async function renderInvConsignment(wrap) {
  const token = ++invConsignmentLoadToken;
  wrap.innerHTML = '<div class="card" style="padding:24px">Cargando artículos bajo custodia…</div>';
  let result;
  try { result = await window.api.consignmentPhysical.list({ requestUserId: user.id }); }
  catch (error) { result = { ok: false, error: error.message }; }
  if (token !== invConsignmentLoadToken || invTab !== 'consignados' || !wrap.isConnected) return;
  if (!result?.ok) {
    wrap.innerHTML = `<div class="card" style="padding:24px;color:var(--red)">${invEsc(result?.error || 'No se pudo cargar el registro')}</div>`;
    return;
  }
  const rows = result.data || [];
  const draw = () => {
    const query = searchNorm(invConsignmentSearch);
    const visible = rows.filter(row => !query ||
      [row.owner_name, row.item_name, row.reference, row.location].some(value => searchNorm(value).includes(query)));
    wrap.innerHTML = `<div class="card" style="padding:20px">
      <div style="display:flex;justify-content:space-between;align-items:start;gap:16px;flex-wrap:wrap">
        <div><h3 style="margin:0 0 6px">Artículos consignados bajo custodia</h3>
          <p class="ts" style="max-width:720px;line-height:1.5;margin:0">Control físico separado del inventario propio. Este registro no permite vender, facturar ni liquidar; esas operaciones requieren definir antes el tratamiento fiscal.</p></div>
        <button class="btn btn-dark" id="consignment-create">${svg('plus')} Recibir artículo</button>
      </div>
      <div class="inp-ic" style="max-width:440px;margin:18px 0 12px"><div class="ic">${svg('search')}</div><input class="inp" id="consignment-search" placeholder="Buscar dueño, artículo, referencia o ubicación" value="${invEsc(invConsignmentSearch)}"></div>
      <div class="ts" style="margin-bottom:10px">${visible.length} registro(s) · ${visible.reduce((sum, row) => sum + Number(row.on_hand || 0), 0)} unidades bajo custodia</div>
      <div style="display:grid;gap:10px">${visible.map(row => `<div class="card" style="padding:14px">
        <div style="display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap;align-items:center">
          <div><div class="tb">${invEsc(row.item_name)} ${row.reference ? `<span class="ts">· ${invEsc(row.reference)}</span>` : ''}</div>
            <div class="ts">Dueño: ${invEsc(row.owner_name)}${row.owner_phone ? ` · ${invEsc(row.owner_phone)}` : ''}${row.location ? ` · Ubicación: ${invEsc(row.location)}` : ''}</div>
            ${row.notes ? `<div class="ts">${invEsc(row.notes)}</div>` : ''}</div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><strong>${Number(row.on_hand)} disponibles</strong>
            <button class="btn btn-out btn-sm" data-consignment-action="entrada" data-lot="${row.id}">Recibir más</button>
            <button class="btn btn-out btn-sm" data-consignment-action="devolucion" data-lot="${row.id}" ${Number(row.on_hand) === 0 ? 'disabled' : ''}>Devolver</button>
            <button class="btn btn-out btn-sm" data-consignment-action="historial" data-lot="${row.id}">Historial</button></div>
        </div></div>`).join('') || '<p class="ts">Todavía no hay artículos registrados con esta búsqueda.</p>'}</div>
    </div>`;
    wrap.querySelector('#consignment-create')?.addEventListener('click', openInvConsignmentCreate);
    const search = wrap.querySelector('#consignment-search');
    search?.addEventListener('input', e => {
      const start = e.target.selectionStart;
      invConsignmentSearch = e.target.value;
      draw();
      const next = wrap.querySelector('#consignment-search');
      next?.focus(); next?.setSelectionRange(start, start);
    });
    wrap.querySelectorAll('[data-consignment-action]').forEach(button => button.addEventListener('click', () => {
      const row = rows.find(item => Number(item.id) === Number(button.dataset.lot));
      if (!row) return;
      if (button.dataset.consignmentAction === 'historial') openInvConsignmentHistory(row);
      else openInvConsignmentMove(row, button.dataset.consignmentAction);
    }));
  };
  draw();
}

function openInvConsignmentCreate() {
  openModal(`<div class="modal-title">Recibir artículo consignado</div>
    <div class="modal-sub">Solo custodia física. No se añadirá al inventario vendible ni a la caja.</div>
    <div class="g2"><div class="fg"><label class="lbl">Dueño del artículo *</label><input class="inp" id="con-owner" maxlength="160"></div>
      <div class="fg"><label class="lbl">Teléfono del dueño</label><input class="inp" id="con-phone" maxlength="50"></div></div>
    <div class="g2"><div class="fg"><label class="lbl">Artículo *</label><input class="inp" id="con-item" maxlength="160"></div>
      <div class="fg"><label class="lbl">Referencia o código</label><input class="inp" id="con-ref" maxlength="100"></div></div>
    <div class="g2"><div class="fg"><label class="lbl">Cantidad recibida *</label><input class="inp" id="con-qty" type="number" min="1" step="1" value="1"></div>
      <div class="fg"><label class="lbl">Ubicación física</label><input class="inp" id="con-location" maxlength="100"></div></div>
    <div class="fg"><label class="lbl">Notas de recepción</label><textarea class="inp" id="con-notes" maxlength="500" rows="2"></textarea></div>
    <div class="modal-foot"><button class="btn btn-out" id="con-cancel">Cancelar</button><button class="btn btn-dark" id="con-save">Registrar recepción</button></div>`, 'inv-mobile-modal');
  document.getElementById('con-cancel')?.addEventListener('click', closeModal);
  document.getElementById('con-save')?.addEventListener('click', async e => {
    const value = id => document.getElementById(id)?.value?.trim() || '';
    e.currentTarget.disabled = true;
    let result;
    try { result = await window.api.consignmentPhysical.create({ requestUserId: user.id,
      ownerName: value('con-owner'), ownerPhone: value('con-phone'), itemName: value('con-item'),
      reference: value('con-ref'), qty: value('con-qty'), location: value('con-location'), notes: value('con-notes') }); }
    catch (error) { result = { ok: false, error: error.message }; }
    if (!result?.ok) { e.currentTarget.disabled = false; toast(result?.error || 'No se pudo registrar', 'err'); return; }
    closeModal(); renderInvTable(); toast('Recepción registrada en custodia física');
  });
}

function openInvConsignmentMove(row, kind) {
  const returning = kind === 'devolucion';
  openModal(`<div class="modal-title">${returning ? 'Devolver al dueño' : 'Recibir más unidades'}</div>
    <div class="modal-sub">${invEsc(row.item_name)} · ${invEsc(row.owner_name)} · ${Number(row.on_hand)} disponibles</div>
    <div class="fg"><label class="lbl">Cantidad *</label><input class="inp" id="con-move-qty" type="number" min="1" step="1" ${returning ? `max="${Number(row.on_hand)}"` : ''} value="1"></div>
    <div class="fg"><label class="lbl">Motivo o referencia *</label><textarea class="inp" id="con-move-reason" maxlength="500" rows="2" placeholder="Ej.: devolución acordada con el dueño"></textarea></div>
    <div class="modal-foot"><button class="btn btn-out" id="con-move-cancel">Cancelar</button><button class="btn btn-dark" id="con-move-save">Confirmar ${returning ? 'devolución' : 'recepción'}</button></div>`, 'inv-mobile-modal');
  document.getElementById('con-move-cancel')?.addEventListener('click', closeModal);
  document.getElementById('con-move-save')?.addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    let result;
    try { result = await window.api.consignmentPhysical.move({ requestUserId: user.id, lotId: row.id, kind,
      qty: document.getElementById('con-move-qty')?.value,
      reason: document.getElementById('con-move-reason')?.value }); }
    catch (error) { result = { ok: false, error: error.message }; }
    if (!result?.ok) { e.currentTarget.disabled = false; toast(result?.error || 'No se pudo registrar', 'err'); return; }
    closeModal(); renderInvTable(); toast(returning ? 'Devolución registrada' : 'Recepción registrada');
  });
}

async function openInvConsignmentHistory(row) {
  let result;
  try { result = await window.api.consignmentPhysical.movements({ requestUserId: user.id, lotId: row.id }); }
  catch (error) { result = { ok: false, error: error.message }; }
  if (!result?.ok) { toast(result?.error || 'No se pudo cargar el historial', 'err'); return; }
  openModal(`<div class="modal-title">Movimientos de custodia</div><div class="modal-sub">${invEsc(row.item_name)} · ${invEsc(row.owner_name)}</div>
    <div style="display:grid;gap:8px;max-height:55vh;overflow:auto">${result.data.map(item => `<div class="card" style="padding:12px">
      <strong>${item.kind === 'entrada' ? 'Recibidas' : 'Devueltas'}: ${Number(item.qty)}</strong>
      <div class="ts">${invEsc(item.created_at)} · ${invEsc(item.reason)}</div></div>`).join('')}</div>
    <div class="modal-foot"><button class="btn btn-out" id="con-history-close">Cerrar</button></div>`, 'inv-mobile-modal');
  document.getElementById('con-history-close')?.addEventListener('click', closeModal);
}

function closeInvCountWindow(force = false) {
  if (!force && invCountEdits.size) {
    toast('Confirma las filas editadas antes de cerrar el conteo', 'w');
    return false;
  }
  ++invCountLoadToken;
  invCountOverlay?.remove();
  invCountOverlay = null;
  return true;
}

function openInvCountWindow() {
  if (invCountOverlay?.isConnected) {
    invCountOverlay.querySelector('#inv-count-search, #inv-count-start, #inv-count-close')?.focus();
    return;
  }
  const page = document.getElementById('page');
  if (!page) return;
  const overlay = document.createElement('div');
  overlay.className = 'ov inv-count-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'inv-count-title');
  overlay.innerHTML = `<div class="inv-count-dialog">
    <header class="inv-count-window-head">
      <div><span class="inv-count-eyebrow">INVENTARIO</span><h2 id="inv-count-title">Conteo físico</h2>
        <p>Confirma las cantidades y los costos; aplica todos los cambios al terminar.</p></div>
      <button type="button" class="btn btn-out btn-sm" id="inv-count-close" aria-label="Cerrar conteo físico">Cerrar</button>
    </header>
    <div class="inv-count-window-body" id="inv-count-content"></div>
  </div>`;
  page.appendChild(overlay);
  invCountOverlay = overlay;
  overlay.querySelector('#inv-count-close')?.addEventListener('click', () => closeInvCountWindow());
  overlay.addEventListener('click', event => {
    if (event.target === overlay) closeInvCountWindow();
  });
  overlay.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeInvCountWindow();
    }
  });
  overlay.querySelector('#inv-count-close')?.focus();
  renderInvCount(overlay.querySelector('#inv-count-content'));
}

async function renderInvCount(wrap) {
  if (invCountState === null) {
    const token = ++invCountLoadToken;
    wrap.innerHTML = '<div class="card" style="padding:24px">Cargando conteo físico…</div>';
    const result = await invCountCall('getDraft', { requestUserId: user.id });
    if (token !== invCountLoadToken || !wrap.isConnected || (invTab !== 'conteo' && !invCountOverlay?.contains(wrap))) return;
    if (!result.ok) {
      wrap.innerHTML = `<div class="card" style="padding:24px;color:var(--red)">${invEsc(result.error || 'No se pudo cargar el conteo')}</div>`;
      return;
    }
    invCountState = result.data || { session: null, lines: [] };
  }
  paintInvCount(wrap);
}

function invCountHasDifference(line) {
  if (!line.confirmed) return false;
  if (line.unit_id) return Number(line.present) !== (line.snapshot_missing ? 0 : 1) ||
    (!!line.present && Number(line.counted_cost) !== Number(line.snapshot_cost));
  return Number(line.counted_qty) !== Number(line.snapshot_qty) ||
    Number(line.counted_cost) !== Number(line.snapshot_cost);
}

function invCountCurrentQty(line) {
  return line.unit_id ? (line.snapshot_missing ? 0 : 1) : Number(line.snapshot_qty) || 0;
}

function paintInvCount(wrap = invCountOverlay?.querySelector('#inv-count-content') || document.getElementById('inv-table-wrap')) {
  if (!wrap || (invTab !== 'conteo' && !invCountOverlay?.contains(wrap))) return;
  const countHasImei = !!window._vertical?.serialized;
  const session = invCountState?.session;
  if (!session) {
    wrap.innerHTML = `<div class="card" style="padding:24px">
      <h3 style="margin:0 0 8px">Conteo físico masivo</h3>
      <p style="color:var(--muted);max-width:680px;line-height:1.5">${countHasImei ? 'Revisa cada producto y cada IMEI' : 'Revisa cada producto'}, confirma su cantidad y costo, y aplica todo al finalizar. Mientras el conteo esté en borrador, las ventas y el inventario siguen funcionando normalmente.</p>
      <button class="btn btn-dark" id="inv-count-start">Iniciar conteo</button>
    </div>`;
    wrap.querySelector('#inv-count-start')?.addEventListener('click', async e => {
      e.currentTarget.disabled = true;
      const result = await invCountCall('start', { requestUserId: user.id });
      if (!result.ok) { e.currentTarget.disabled = false; toast(result.error || 'No se pudo iniciar', 'err'); return; }
      invCountState = result.data; invCountPage = 1; invCountEdits.clear();
      invCountView = 'pendientes';
      paintInvCount(wrap);
    });
    return;
  }

  const lines = invCountState.lines || [];
  const confirmed = lines.filter(line => line.confirmed).length;
  const changed = lines.filter(invCountHasDifference).length;
  const matched = confirmed - changed;
  const pending = lines.length - confirmed;
  const query = searchNorm(invCountSearch);
  const filtered = lines.filter(line => {
    if (invCountView === 'pendientes' && line.confirmed) return false;
    if (invCountView === 'confirmados' && (!line.confirmed || invCountHasDifference(line))) return false;
    if (invCountView === 'modificados' && !invCountHasDifference(line)) return false;
    return !query || [line.product_code, line.product_name, line.imei, line.serial]
      .some(value => matchText(value || '', query));
  }).sort((a, b) => {
    if (invCountSort === 'cantidad_menor') return invCountCurrentQty(a) - invCountCurrentQty(b) || Number(a.id) - Number(b.id);
    if (invCountSort === 'cantidad_mayor') return invCountCurrentQty(b) - invCountCurrentQty(a) || Number(a.id) - Number(b.id);
    if (invCountSort === 'codigo') return String(a.product_code || '').localeCompare(String(b.product_code || ''), 'es', { numeric: true }) || Number(a.id) - Number(b.id);
    return String(a.product_name || '').localeCompare(String(b.product_name || ''), 'es', { numeric: true }) || Number(a.id) - Number(b.id);
  });
  const pageSize = 50;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  invCountPage = Math.min(Math.max(1, invCountPage), pages);
  const start = (invCountPage - 1) * pageSize;
  const shown = filtered.slice(start, start + pageSize);

  wrap.innerHTML = `<div class="card" style="padding:18px;margin-bottom:14px">
    <div class="flex" style="justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:start">
      <div>
        <h3 style="margin:0 0 5px">Conteo físico #${session.id}${session.branch_name ? ` · ${invEsc(session.branch_name)}` : ''}</h3>
        <div style="font-size:12px;color:var(--muted)">${confirmed} de ${lines.length} confirmados · ${changed} con cambios · ${invCountEdits.size} editados sin confirmar</div>
        <div style="font-size:12px;color:var(--muted);margin-top:7px">Cada fila se guarda al pulsar Confirmar. Si hubo ventas o compras durante el conteo, actualiza y vuelve a confirmar solo las filas que cambiaron.</div>
      </div>
      <div class="flex" style="gap:8px;flex-wrap:wrap">
        <button class="btn btn-out btn-sm" id="inv-count-refresh">Actualizar cambios externos</button>
        <button class="btn btn-out btn-sm" id="inv-count-discard">Descartar borrador</button>
        <button class="btn btn-dark btn-sm" id="inv-count-apply" ${confirmed !== lines.length || invCountEdits.size ? 'disabled' : ''}>Aplicar conteo completo</button>
      </div>
    </div>
  </div>
  <div class="card">
    <div class="tabs" id="inv-count-views" style="padding:12px 16px 0;display:flex;gap:6px;flex-wrap:wrap">
      <button class="tab ${invCountView === 'pendientes' ? 'on' : ''}" data-count-view="pendientes">Pendientes (${pending})</button>
      <button class="tab ${invCountView === 'confirmados' ? 'on' : ''}" data-count-view="confirmados">Confirmados (${matched})</button>
      <button class="tab ${invCountView === 'modificados' ? 'on' : ''}" data-count-view="modificados">Modificados (${changed})</button>
    </div>
    <div style="padding:14px 16px;border-bottom:1px solid var(--line);display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      <input class="inp" id="inv-count-search" style="flex:1;min-width:230px" placeholder="${countHasImei ? 'Buscar producto, código o IMEI…' : 'Buscar producto o código…'}" value="${invEsc(invCountSearch)}">
      <select class="inp" id="inv-count-sort" aria-label="Ordenar conteo" style="width:auto;min-width:175px">
        <option value="nombre" ${invCountSort === 'nombre' ? 'selected' : ''}>Nombre A–Z</option>
        <option value="codigo" ${invCountSort === 'codigo' ? 'selected' : ''}>Código</option>
        <option value="cantidad_menor" ${invCountSort === 'cantidad_menor' ? 'selected' : ''}>Menor existencia</option>
        <option value="cantidad_mayor" ${invCountSort === 'cantidad_mayor' ? 'selected' : ''}>Mayor existencia</option>
      </select>
      <span style="font-size:12px;color:var(--muted)">${filtered.length} fila(s) · Página ${invCountPage} de ${pages}</span>
      <button class="btn btn-out btn-sm" id="inv-count-prev" ${invCountPage <= 1 ? 'disabled' : ''}>Anterior</button>
      <button class="btn btn-out btn-sm" id="inv-count-next" ${invCountPage >= pages ? 'disabled' : ''}>Siguiente</button>
    </div>
    <div class="tw"><table><thead><tr>
      <th>${countHasImei ? 'Producto / IMEI' : 'Producto'}</th><th>Existencia actual</th><th>Existencia contada</th>
      <th>Costo unitario</th><th>Valor confirmado</th><th>Estado</th><th></th>
    </tr></thead><tbody>${shown.map(line => {
      const edit = invCountEdits.get(line.id);
      const qty = edit ? edit.qty : line.counted_qty;
      const cost = edit ? edit.cost : line.counted_cost;
      const present = edit ? edit.present : !!line.present;
      const unit = !!line.unit_id;
      const emptySerial = line.kind === 'empty_serial';
      const value = Number(cost || 0) * (unit ? (present ? 1 : 0) : Number(qty || 0));
      const currentQty = unit ? (line.snapshot_missing ? 0 : 1) : line.snapshot_qty;
      return `<tr data-count-line="${line.id}">
        <td><strong>${invEsc(line.product_name)}</strong><div style="font-size:11px;color:var(--muted)">${invEsc(line.product_code)}${unit ? ` · IMEI/serial: ${invEsc(line.imei || line.serial || '#' + line.unit_id)}` : ''}</div></td>
        <td>${currentQty} ${unit ? 'equipo' : invEsc(line.product_unit || 'und')}<div style="font-size:11px;color:var(--muted)">RD$${Number(line.snapshot_cost).toFixed(2)} c/u</div></td>
        <td>${emptySerial ? '0 · sin equipos en stock' : unit
          ? `<label style="display:flex;gap:7px;align-items:center"><input type="checkbox" data-count-field="present" ${present ? 'checked' : ''}> ${present ? 'Encontrado' : 'Faltante'}</label>`
          : `<input class="inp" type="number" min="0" max="100000000" step="1" data-count-field="qty" value="${invEsc(qty)}" style="width:110px">`}</td>
        <td>${emptySerial ? '—' : `<input class="inp" type="number" min="0" max="1000000000" step="0.01" data-count-field="cost" value="${invEsc(cost)}" ${unit && !present ? 'disabled' : ''} style="width:120px">`}</td>
        <td>RD$${Number.isFinite(value) ? value.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}</td>
        <td>${edit ? '<span class="badge a">Sin confirmar</span>' : invCountHasDifference(line) ? '<span class="badge a">Modificado</span>' : line.confirmed ? '<span class="badge g">Confirmado</span>' : '<span class="badge n">Pendiente</span>'}</td>
        <td><button class="btn btn-out btn-sm" data-count-action="confirm">${line.confirmed ? 'Actualizar' : 'Confirmar'}</button></td>
      </tr>`;
    }).join('')}</tbody></table></div>
  </div>`;

  wrap.querySelector('#inv-count-search')?.addEventListener('input', e => {
    const position = e.target.selectionStart;
    invCountSearch = e.target.value; invCountPage = 1;
    paintInvCount(wrap);
    const input = wrap.querySelector('#inv-count-search');
    input?.focus(); input?.setSelectionRange(position, position);
  });
  wrap.querySelectorAll('[data-count-view]').forEach(button => button.addEventListener('click', () => {
    if (invCountEdits.size) { toast('Confirma las filas editadas antes de cambiar de vista', 'w'); return; }
    invCountView = button.dataset.countView; invCountPage = 1; paintInvCount(wrap);
  }));
  wrap.querySelector('#inv-count-sort')?.addEventListener('change', e => {
    invCountSort = e.target.value; invCountPage = 1; paintInvCount(wrap);
  });
  wrap.querySelector('#inv-count-prev')?.addEventListener('click', () => { invCountPage--; paintInvCount(wrap); });
  wrap.querySelector('#inv-count-next')?.addEventListener('click', () => { invCountPage++; paintInvCount(wrap); });
  wrap.querySelector('#inv-count-refresh')?.addEventListener('click', async e => {
    if (invCountEdits.size) { toast('Confirma primero las filas editadas sin guardar', 'w'); return; }
    const button = e.currentTarget;
    button.disabled = true;
    const result = await invCountCall('refresh', { countId: session.id, requestUserId: user.id });
    if (!result.ok) { button.disabled = false; toast(result.error || 'No se pudo actualizar', 'err'); return; }
    invCountState = result.data;
    paintInvCount(wrap);
    toast(result.data.refreshed
      ? `${result.data.refreshed} fila(s) requieren nueva confirmación`
      : 'No hubo cambios externos');
  });
  wrap.querySelector('#inv-count-discard')?.addEventListener('click', () => confirmModal(
    '¿Descartar este conteo? Las existencias y costos seguirán como están.', async () => {
      const result = await invCountCall('cancel', { countId: session.id, requestUserId: user.id });
      if (!result.ok) { toast(result.error || 'No se pudo descartar', 'err'); return; }
      invCountState = { session: null, lines: [] }; invCountEdits.clear(); paintInvCount(wrap);
      toast('Borrador descartado');
    }, 'Descartar'
  ));
  wrap.querySelector('#inv-count-apply')?.addEventListener('click', openInvCountApplyModal);

  const rememberEdit = row => {
    const id = Number(row.dataset.countLine);
    const line = lines.find(item => item.id === id);
    if (!line) return;
    const present = line.unit_id ? !!row.querySelector('[data-count-field="present"]')?.checked : true;
    const qty = line.unit_id ? 1 : row.querySelector('[data-count-field="qty"]')?.value;
    const cost = present ? row.querySelector('[data-count-field="cost"]')?.value : line.snapshot_cost;
    invCountEdits.set(id, { qty, cost, present });
    const badge = row.querySelector('.badge');
    if (badge) { badge.className = 'badge a'; badge.textContent = 'Sin confirmar'; }
    const cell = row.children[4];
    const value = Number(cost) * (line.unit_id ? (present ? 1 : 0) : Number(qty));
    if (cell) cell.textContent = Number.isFinite(value) && value >= 0
      ? `RD$${value.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : 'Valor no válido';
    const apply = wrap.querySelector('#inv-count-apply');
    if (apply) apply.disabled = true;
  };
  wrap.querySelectorAll('[data-count-line]').forEach(row => {
    row.querySelectorAll('input').forEach(input => input.addEventListener('input', () => rememberEdit(row)));
    row.querySelectorAll('input').forEach(input => input.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        row.querySelector('[data-count-action="confirm"]')?.click();
      }
    }));
    row.querySelector('[data-count-field="present"]')?.addEventListener('change', () => {
      const present = row.querySelector('[data-count-field="present"]').checked;
      const cost = row.querySelector('[data-count-field="cost"]');
      if (cost) cost.disabled = !present;
      const label = row.querySelector('[data-count-field="present"]')?.parentElement;
      if (label) label.lastChild.textContent = present ? ' Encontrado' : ' Faltante';
      rememberEdit(row);
    });
    row.querySelector('[data-count-action="confirm"]')?.addEventListener('click', async e => {
      const button = e.currentTarget;
      if (button.disabled) return;
      const id = Number(row.dataset.countLine);
      const line = lines.find(item => item.id === id);
      const edit = invCountEdits.get(id) || {
        qty: line.counted_qty, cost: line.counted_cost, present: !!line.present,
      };
      button.disabled = true;
      const result = await invCountCall('confirmLine', {
        countId: session.id, lineId: id, qty: edit.qty, cost: edit.cost,
        present: edit.present, requestUserId: user.id,
      });
      if (!result.ok) { button.disabled = false; toast(result.error || 'No se pudo confirmar', 'err'); return; }
      Object.assign(line, result.data);
      invCountEdits.delete(id);
      paintInvCount(wrap);
    });
  });
}

function openInvCountApplyModal() {
  const session = invCountState?.session;
  if (!session || invCountEdits.size || invCountState.lines.some(line => !line.confirmed)) return;
  openModal(`<div class="modal-title">Aplicar conteo físico #${session.id}</div>
    <div class="modal-sub">Se cambiarán las existencias y costos confirmados. Las facturas anteriores no se modificarán.</div>
    <div class="fg"><label class="lbl">Motivo del conteo *</label>
      <textarea class="inp" id="inv-count-reason" rows="3" maxlength="500" placeholder="Ej.: Inventario físico de cierre de mes"></textarea></div>
    <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-dark" id="inv-count-final-confirm">Aplicar todo</button></div>`, 'inv-mobile-modal');
  document.getElementById('inv-count-final-confirm')?.addEventListener('click', async e => {
    const button = e.currentTarget;
    if (button.disabled) return;
    button.disabled = true;
    const reason = document.getElementById('inv-count-reason')?.value.trim();
    const result = await invCountCall('apply', { countId: session.id, reason, requestUserId: user.id });
    if (!result.ok) { button.disabled = false; toast(result.error || 'No se pudo aplicar el conteo', 'err'); return; }
    closeModal();
    invCountState = null; invCountEdits.clear(); invTab = 'todos';
    closeInvCountWindow(true);
    try { await reloadProducts(); }
    catch (error) { toast('Conteo aplicado. Recarga Inventario para ver las cifras nuevas', 'w'); }
    const page = document.getElementById('page');
    if (page) renderInventario(page);
    toast(`Conteo aplicado: ${result.data.changed} cambio(s)`);
  });
}

// ── R5c-2 (VELO TECH POS): registrar equipos por IMEI ────────────────────────
// El botón "Equipos" solo se muestra en el vertical tech (window._vertical.
// serialized), así que en auto-repuestos esta función jamás se invoca. Registra
// unidades vía el API ya probado (productUnits.create) y lista las existentes.
window.abrirRegistroEquipos = async function (p) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const money = n => (typeof fmt === 'function') ? fmt(Number(n) || 0) : (Number(n) || 0).toFixed(2);
  const fetchUnits = async () => {
    try { const r = await window.api.productUnits.listForProduct({ productId: p.id, requestUserId: (window._currentUser || JSON.parse(sessionStorage.getItem('vp_user') || 'null'))?.id }); return (r && r.ok && Array.isArray(r.data)) ? r.data : []; }
    catch { return []; }
  };
  const badge = (st, missing, label) => {
    if (missing) return '<span style="font-size:10.5px;background:#FCEBEB;color:#A32D2D;padding:2px 8px;border-radius:100px">Faltante</span>';
    const m = { en_stock: ['#E7F3EA', '#2F7D43', 'En stock'], vendido: ['#EDEBE6', '#6A6A64', 'Vendido'], servicio: ['#FBEFD9', '#9A6410', 'En servicio'], reservado: ['#E6EEFC', '#1D4ED8', 'Reservado'], devuelto: ['#FCEBEB', '#A32D2D', 'Devuelto'] };
    const [bg, fg, txt] = m[st] || m.en_stock;
    return `<span style="font-size:10.5px;background:${bg};color:${fg};padding:2px 8px;border-radius:100px">${esc(label || txt)}</span>`;
  };
  const render = (units) => {
    const inStock = units.filter(u => u.status === 'en_stock' && !u.inventory_missing).length;
    const rows = units.length ? units.map(u => `<tr style="border-top:0.5px solid var(--line2)">
        <td style="padding:6px;font-family:var(--mono);font-size:11px">${esc(u.imei || u.serial || ('#' + u.id))}</td>
        <td style="padding:6px">${esc(u.condition || '')}${u.color ? (' · ' + esc(u.color)) : ''}${u.capacity ? (' · ' + esc(u.capacity)) : ''}${u.battery_health!=null?` · Batería ${Number(u.battery_health)}%`:''}${u.battery_capacity_mah?` · ${Number(u.battery_capacity_mah)} mAh`:''}<div class="ts">${esc(u.sale_description||'')}</div></td>
        <td style="padding:6px;text-align:right;font-family:var(--mono)">${u.unit_cost == null ? INV_LOCKED : money(u.unit_cost)}</td>
        <td style="padding:6px">${u.warranty_until ? esc(u.warranty_until) : '—'} <button class="btn btn-ghost btn-sm" data-warranty-unit="${u.id}" data-warranty-date="${esc(u.warranty_until||'')}" title="Editar garantía">${svg('edit')}</button> <button class="btn btn-ghost btn-sm" data-detail-unit="${u.id}" title="Editar datos del equipo">Detalles</button></td>
        <td style="padding:6px">${badge(u.status, u.inventory_missing, u.lifecycle_label)}${typeof window.openUnitProfile === 'function' ? ` <button class="btn btn-ghost btn-sm" data-profile-unit="${u.id}" title="Ficha completa del equipo">Ficha</button>` : ''}${typeof window.openUnitLifecycle === 'function' ? ` <button class="btn btn-ghost btn-sm" data-lifecycle-unit="${u.id}" title="Estado y línea de tiempo">Estado</button>` : ''}</td></tr>`).join('')
      : `<tr><td colspan="5" style="padding:10px;color:var(--muted2);text-align:center">Sin equipos registrados</td></tr>`;
    return `
      <div class="modal-title">Equipos — ${esc(p.name)}</div>
      <div style="font-size:12px;color:var(--muted2);margin-bottom:10px">${inStock} en stock · ${units.length} registrado(s)</div><button type="button" class="btn btn-dark" style="margin-bottom:14px" onclick="openDeviceEntry(${Number(p.id)})">Agregar unidad</button><details><summary>Recepción masiva por IMEI</summary>
      <div style="display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:8px;margin-bottom:8px">
        <input class="inp" id="eq-imei" placeholder="IMEI o serial *" data-uppercase="off" autocomplete="off">
        <select class="inp" id="eq-cond"><option value="nuevo">Nuevo</option><option value="usado">Usado</option><option value="reacondicionado">Reacondicionado</option></select>
        <input class="inp" id="eq-cost" type="number" min="0" step="0.01" placeholder="Costo">
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr auto;gap:8px;margin-bottom:12px">
        <input class="inp" id="eq-color" placeholder="Color" data-uppercase="off">
        <input class="inp" id="eq-cap" placeholder="Capacidad" data-uppercase="off">
        <input class="inp" id="eq-warranty" type="date" title="Garantía hasta">
        <button class="btn btn-dark" id="eq-add">Registrar equipo</button>
      </div>
      <div style="display:grid;grid-template-columns:.7fr .8fr 1.8fr;gap:8px;margin-bottom:12px">
        <input class="inp" id="eq-health" type="number" min="0" max="100" placeholder="Batería %">
        <input class="inp" id="eq-battery-mah" type="number" min="0" max="100000" placeholder="Capacidad mAh">
        <input class="inp" id="eq-description" list="eq-description-list" placeholder="Descripción que saldrá en la factura"><datalist id="eq-description-list"></datalist>
      </div>
      <details style="margin-bottom:12px;border:1px solid var(--line);border-radius:10px;padding:10px 12px">
        <summary style="cursor:pointer;font-weight:700;font-size:12px">Recepción masiva por IMEI / escáner</summary>
        <div class="ts" style="margin:8px 0">Pega o escanea un IMEI/serial por línea. La condición, costo, color, capacidad y garantía indicados arriba se aplicarán al lote.</div>
        <textarea class="inp" id="eq-bulk" rows="5" data-uppercase="off" placeholder="359123456789001&#10;359123456789019&#10;SERIAL-LAPTOP-003" style="resize:vertical;font-family:var(--mono)"></textarea>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px"><span class="ts" id="eq-bulk-count">0 equipos detectados</span><button class="btn btn-dark" id="eq-add-bulk">Registrar lote</button></div>
      </details>
      </details><div style="max-height:260px;overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">
        <thead><tr style="color:var(--muted2);font-size:10.5px"><th style="text-align:left;padding:6px">IMEI / SERIAL</th><th style="text-align:left;padding:6px">DETALLE</th><th style="text-align:right;padding:6px">COSTO</th><th style="text-align:left;padding:6px">GARANTÍA</th><th style="text-align:left;padding:6px">ESTADO</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div style="display:flex;justify-content:flex-end;margin-top:12px"><button class="btn btn-out" onclick="closeModal()">Cerrar</button></div>`;
  };
  const wire = (units = []) => {
    const addBtn = document.getElementById('eq-add');
    if (!addBtn) return;
    const sharedUnit = imei => ({
      imei,
      condition: document.getElementById('eq-cond')?.value || 'nuevo',
      unit_cost: Number(document.getElementById('eq-cost')?.value) || 0,
      color: document.getElementById('eq-color')?.value.trim() || '',
      capacity: document.getElementById('eq-cap')?.value.trim() || '',
      warranty_until: document.getElementById('eq-warranty')?.value || null,
      battery_health: document.getElementById('eq-health')?.value || null,
      battery_capacity_mah: document.getElementById('eq-battery-mah')?.value || null,
      sale_description: document.getElementById('eq-description')?.value.trim() || '',
    });
    const saveUnits = async (identifiers, button) => {
      const unique = [...new Set(identifiers.map(value => String(value || '').trim()).filter(Boolean))];
      if (!unique.length) { toast('Ingresa al menos un IMEI o serial', 'w'); return; }
      button.disabled = true;
      try {
        const res = await window.api.productUnits.create({
          productId: p.id,
          units: unique.map(sharedUnit),
          requestUserId: user?.id,
        });
        if (!res?.ok) throw new Error(res?.error || 'No se pudo registrar el equipo');
        toast(`✓ ${res.created} equipo${res.created === 1 ? '' : 's'} registrado${res.created === 1 ? '' : 's'}`, 's');
        await reloadProducts();
        renderInvCurrentView();
        const refreshed=await fetchUnits();openModal(render(refreshed), 'inv-mobile-modal');
        wire(refreshed);
      } catch (e) { toast(e.message || 'Error al registrar', 'e'); button.disabled = false; }
    };
    addBtn.onclick = () => saveUnits([document.getElementById('eq-imei')?.value], addBtn);
    const bulkInput = document.getElementById('eq-bulk');
    const bulkBtn = document.getElementById('eq-add-bulk');
    const readBulk = () => String(bulkInput?.value || '').split(/[\n,;\t ]+/).map(value => value.trim()).filter(Boolean);
    bulkInput?.addEventListener('input', () => {
      const count = new Set(readBulk().map(value => value.toUpperCase())).size;
      const label = document.getElementById('eq-bulk-count');
      if (label) label.textContent = `${count} equipo${count === 1 ? '' : 's'} detectado${count === 1 ? '' : 's'}`;
    });
    bulkInput?.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); saveUnits(readBulk(), bulkBtn); }
    });
    bulkBtn.onclick = () => saveUnits(readBulk(), bulkBtn);
    document.querySelectorAll('[data-warranty-unit]').forEach(btn => {
      btn.onclick = async () => {
        const value = prompt('Garantía válida hasta (YYYY-MM-DD). Déjalo vacío para quitarla:', btn.dataset.warrantyDate || '');
        if (value == null) return;
        const res = await window.api.productUnits.updateWarranty({ unitId:Number(btn.dataset.warrantyUnit), warrantyUntil:value.trim(), requestUserId:user?.id });
        if (!res?.ok) { toast(res?.error || 'No se pudo actualizar la garantía', 'err'); return; }
        toast('✓ Garantía actualizada', 'ok');
        const refreshed=await fetchUnits();openModal(render(refreshed), 'inv-mobile-modal'); wire(refreshed);
      };
    });
    window.api.techDescriptions?.list({requestUserId:user?.id}).then(res=>{
      const list=document.getElementById('eq-description-list');
      if(list&&res?.ok)list.innerHTML=(res.data||[]).map(row=>`<option value="${esc(row.description)}">${esc(row.name)}</option>`).join('');
    }).catch(()=>{});
    document.querySelectorAll('[data-profile-unit]').forEach(btn => {
      btn.onclick = () => {
        const unit = units.find(row => Number(row.id) === Number(btn.dataset.profileUnit));
        if (unit) window.openUnitProfile({ unitId: unit.id, title: unit.imei || unit.serial || ('#' + unit.id), onClose: () => window.abrirRegistroEquipos(p) });
      };
    });
    document.querySelectorAll('[data-lifecycle-unit]').forEach(btn => {
      btn.onclick = () => {
        const unit = units.find(row => Number(row.id) === Number(btn.dataset.lifecycleUnit));
        if (unit) window.openUnitLifecycle({ unitId: unit.id, title: unit.imei || unit.serial || ('#' + unit.id), onClose: () => window.abrirRegistroEquipos(p) });
      };
    });
    document.querySelectorAll('[data-detail-unit]').forEach(btn=>{
      btn.onclick=()=>{
        const unit=units.find(row=>Number(row.id)===Number(btn.dataset.detailUnit));
        if(!unit)return;
        openModal(`<div class="modal-title">Datos comerciales del equipo</div><div class="modal-sub">${esc(unit.imei||unit.serial||'#'+unit.id)}</div><div class="g2"><div class="fg"><label class="lbl">Color</label><input class="inp" id="eqd-color" value="${esc(unit.color||'')}"></div><div class="fg"><label class="lbl">Capacidad</label><input class="inp" id="eqd-capacity" value="${esc(unit.capacity||'')}"></div></div><div class="g2"><div class="fg"><label class="lbl">Condición batería (%)</label><input class="inp" id="eqd-health" type="number" min="0" max="100" value="${unit.battery_health??''}"></div><div class="fg"><label class="lbl">Capacidad batería (mAh)</label><input class="inp" id="eqd-mah" type="number" min="0" max="100000" value="${unit.battery_capacity_mah??''}"></div></div><div class="fg"><label class="lbl">Descripción para la factura</label><textarea class="inp" id="eqd-description" rows="3">${esc(unit.sale_description||'')}</textarea></div><div class="fg"><label class="lbl">Notas internas</label><textarea class="inp" id="eqd-notes" rows="2">${esc(unit.notes||'')}</textarea></div>${window.unitAdvancedHtml?window.unitAdvancedHtml(window.unitAdvancedValues(unit),{prefix:'eqd-adv'}):''}<div class="modal-foot"><button class="btn btn-out" onclick="abrirRegistroEquipos(DB.products.find(p=>Number(p.id)===${Number(p.id)}))">Atrás</button><button class="btn btn-dark" id="eqd-save">Guardar</button></div>`, 'inv-mobile-modal');
        document.getElementById('eqd-save').onclick=async()=>{const saved=await window.api.productUnits.updateDetails({unitId:unit.id,requestUserId:user?.id,data:{color:document.getElementById('eqd-color').value,capacity:document.getElementById('eqd-capacity').value,battery_health:document.getElementById('eqd-health').value,battery_capacity_mah:document.getElementById('eqd-mah').value,sale_description:document.getElementById('eqd-description').value,notes:document.getElementById('eqd-notes').value,...(window.unitAdvancedEdit&&document.getElementById('eqd-adv-imei2')?window.unitAdvancedEdit('eqd-adv'):{})}});if(!saved?.ok)return toast(saved?.error||'No se pudo guardar','err');toast('✓ Equipo actualizado','ok');abrirRegistroEquipos(p);};
      };
    });
  };
  const initialUnits=await fetchUnits();openModal(render(initialUnits), 'inv-mobile-modal');
  wire(initialUnits);
};

window.openTechDescriptionTemplates = async function () {
  const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const res=await window.api.techDescriptions.list({requestUserId:user?.id});
  if(!res?.ok)return toast(res?.error||'No se pudieron cargar las descripciones','err');
  const rows=res.data||[];
  openModal(`<div class="modal-title">Descripciones guardadas</div><div class="modal-sub">Úsalas en equipos usados. La descripción elegida se imprime en la factura cuando se venda esa unidad.</div><div style="display:grid;gap:7px;margin:14px 0;max-height:240px;overflow:auto">${rows.map(row=>`<div class="card" style="padding:10px;display:flex;justify-content:space-between;gap:12px"><div><div class="tb">${esc(row.name)}</div><div class="ts">${esc(row.description)}</div></div><button class="btn btn-ghost btn-sm" data-desc-delete="${row.id}" style="color:var(--red)">${svg('trash')}</button></div>`).join('')||'<div class="ts">Todavía no hay descripciones guardadas.</div>'}</div><div class="fg"><label class="lbl">Nombre corto *</label><input class="inp" id="desc-name" placeholder="IPHONE USADO GRADO A"></div><div class="fg"><label class="lbl">Descripción que verá el cliente *</label><textarea class="inp" id="desc-text" rows="3" placeholder="EQUIPO USADO PROBADO, DESBLOQUEADO Y EN BUEN ESTADO..."></textarea></div><div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cerrar</button><button class="btn btn-dark" id="desc-save">Guardar descripción</button></div>`, 'inv-mobile-modal');
  document.getElementById('desc-save').onclick=async()=>{const saved=await window.api.techDescriptions.save({requestUserId:user?.id,data:{name:document.getElementById('desc-name').value.trim(),description:document.getElementById('desc-text').value.trim()}});if(!saved?.ok)return toast(saved?.error||'No se pudo guardar','err');toast('✓ Descripción guardada','ok');openTechDescriptionTemplates();};
  document.querySelectorAll('[data-desc-delete]').forEach(button=>button.onclick=async()=>{const removed=await window.api.techDescriptions.delete({requestUserId:user?.id,id:Number(button.dataset.descDelete)});if(!removed?.ok)return toast(removed?.error||'No se pudo eliminar','err');openTechDescriptionTemplates();});
};

// Búsqueda operacional por IMEI/serial. Además del estado de la unidad muestra
// el producto y, si ya fue vendido, la factura/cliente enlazados. El botón solo
// existe en TECH, por lo que VELO POS no cambia visual ni funcionalmente.
window.openBuscarImeiModal = function () {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  openModal(`
    <div class="modal-title">Buscar equipo por IMEI</div>
    <div class="modal-sub">Consulta inventario, venta y cliente usando el IMEI o serial.</div>
    <div style="display:flex;gap:8px;margin:14px 0">
      <input class="inp" id="imei-search-value" placeholder="IMEI o serial" data-uppercase="off" autocomplete="off" style="flex:1">
      <button class="btn btn-dark" id="imei-search-btn">${svg('search')} Buscar</button>
    </div>
    <div id="imei-search-result"></div>
    <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cerrar</button></div>
  `, 'inv-mobile-modal');

  const run = async () => {
    const key = document.getElementById('imei-search-value')?.value?.trim();
    const out = document.getElementById('imei-search-result');
    if (!key) { toast('Ingresa el IMEI o serial', 'w'); return; }
    // Un QR interno escaneado (o pegado) abre la ficha del equipo.
    if (typeof window.isUnitQr === 'function' && window.isUnitQr(key)) { await window.openUnitFromQr(key, { onClose: () => window.openBuscarImeiModal() }); return; }
    if (out) out.innerHTML = '<div style="color:var(--muted2);font-size:12px">Buscando…</div>';
    try {
      const res = await window.api.productUnits.findByImei({ imei: key, requestUserId: (window._currentUser || JSON.parse(sessionStorage.getItem('vp_user') || 'null'))?.id });
      if (!res?.ok) throw new Error(res?.error || 'No se pudo consultar el IMEI');
      // Servidores anteriores devolvían `unit`; la forma vigente usa `data`.
      // Aceptar ambas evita un falso “no encontrado” durante una actualización.
      const u = res.data || res.unit || null;
      if (!u) {
        out.innerHTML = '<div class="alrt a"><div class="alrt-dot a"></div><div><div class="alrt-title">IMEI no encontrado</div><div class="alrt-sub">Verifica el número o registra primero el equipo.</div></div></div>';
        return;
      }
      const statusLabel = { en_stock:'En stock', reservado:'Reservado', vendido:'Vendido', servicio:'En servicio', devuelto:'Devuelto' }[u.status] || u.status;
      out.innerHTML = `
        <div class="card" style="padding:14px">
          <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
            <div><div style="font-weight:800">${esc(u.product_name || '')}</div><div style="font-size:11px;color:var(--muted2)">${esc(u.product_code || '')} · ${esc(u.product_brand || '')} ${esc(u.product_model || '')}</div></div>
            <span class="badge ${u.status === 'en_stock' ? 'g' : u.status === 'vendido' ? 'n' : 'a'}">${esc(statusLabel)}</span>
          </div>
          <div class="g2" style="margin-top:12px">
            <div><div class="lbl">IMEI / SERIAL</div><div style="font-family:var(--mono)">${esc(u.imei || u.serial || '')}</div></div>
            <div><div class="lbl">DETALLE</div><div>${esc([u.condition, u.capacity, u.color].filter(Boolean).join(' · ') || '—')}</div></div>
          </div>
          ${u.sale_id ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line);font-size:12px"><strong>Venta:</strong> ${esc(u.numero_factura || ('#' + u.sale_id))} · ${esc(u.customer_name || 'Consumidor Final')}</div>` : ''}
          ${u.trade_in_id ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line);font-size:12px"><strong>Procedencia:</strong> Recibido como parte de pago · ${esc(u.origin_seller_name || 'Persona identificada')}<div style="font-size:11px;color:var(--muted2);margin-top:3px">Documento: ${esc(u.origin_seller_document || '—')} · Tel.: ${esc(u.origin_seller_phone || '—')}</div>${u.origin_seller_address ? `<div style="font-size:11px;color:var(--muted2);margin-top:2px">Dirección: ${esc(u.origin_seller_address)}</div>` : ''}</div>` : ''}
          ${typeof window.openUnitProfile === 'function' && u.id ? `<div style="margin-top:12px"><button class="btn btn-out btn-sm" id="imei-open-profile">Ver ficha completa</button></div>` : ''}
          ${u.warranty_until ? `<div style="margin-top:7px;font-size:12px"><strong>Garantía:</strong> ${esc(u.warranty_until)} · ${String(u.warranty_until) >= today() ? '<span style="color:var(--green)">Vigente</span>' : '<span style="color:var(--red)">Vencida</span>'}</div>` : '<div style="margin-top:7px;font-size:12px;color:var(--muted2)">Sin garantía registrada</div>'}
        </div>`;
      document.getElementById('imei-open-profile')?.addEventListener('click', () => window.openUnitProfile({ unitId: u.id, title: u.imei || u.serial || ('#' + u.id), onClose: () => window.openBuscarImeiModal() }));
    } catch (e) {
      if (out) out.innerHTML = `<div class="alrt r"><div class="alrt-dot r"></div><div>${esc(e.message || 'Error al consultar')}</div></div>`;
    }
  };
  document.getElementById('imei-search-btn').onclick = run;
  const input = document.getElementById('imei-search-value');
  input.onkeydown = e => { if (e.key === 'Enter') run(); };
  setTimeout(() => input?.focus(), 0);
};

function invHistDateKey() {
  return `${invHistRange}|${invHistFrom || ''}|${invHistTo || ''}`;
}

function invHistNeedsAccounting(h) {
  return Math.abs(Number(h.stock_value_delta || 0)) >= 0.005
    && Math.abs(Number(h.cost_delta || 0)) >= 0.005
    && Number(h.stock_at_change || 0) > 0
    && (h.source || '') !== 'compra';
}

function invHistAccountingInfo(h) {
  const needsAccounting = invHistNeedsAccounting(h);
  if (h.accounting_entry_number) {
    return {
      key: 'asiento',
      html: `<span class="badge g">${invEsc(h.accounting_entry_number)}</span>
        <div style="font-size:10px;color:var(--muted2)">${invEsc(h.accounting_entry_status || 'confirmado')}</div>`,
    };
  }
  if (h.accounting_error) {
    return {
      key: 'error',
      html: `<span class="badge r">Error</span>
        <div style="font-size:10px;color:var(--muted2);max-width:140px">${invEsc(h.accounting_error)}</div>`,
    };
  }
  if ((h.source || '') === 'compra') return { key: 'compra', html: '<span class="badge n">Compra</span>' };
  if (needsAccounting) return { key: 'pendiente', html: '<span class="badge a">Pendiente</span>' };
  return { key: 'no_aplica', html: '<span class="badge n">N/A</span>' };
}

async function renderInvPriceHistory(wrap) {
  const esc = s => String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const signedFmt = n => {
    const v = Number(n) || 0;
    if (Math.abs(v) < 0.005) return fmt(0);
    return `${v > 0 ? '+' : '-'}${fmt(Math.abs(v))}`;
  };
  const sourceLabel = {
    manual: 'Manual',
    compra: 'Compra',
    entrada_rapida: 'Entrada',
  };

  const key = invHistDateKey();
  const token = ++invHistToken;

  const shell = h('div', { class: 'card' });
  shell.appendChild(h('div', { class: 'fxb mb8', style: { gap: '10px', flexWrap: 'wrap' } },
    h('div', null,
      h('div', { class: 'card-title' }, 'Historial de costo/precio'),
      h('div', { style: { fontSize: '11px', color: 'var(--muted2)' } },
        'Cambios globales de mercancía con impacto de inventario y enlace contable')
    ),
    h('button', { class: 'btn btn-out btn-sm', onclick: () => {
      invHistLoadedKey = '';
      renderInvTable();
    }, html: `${svg('return')} Actualizar` })
  ));

  const controls = h('div', { class: 'flex', style: { gap: '8px', flexWrap: 'wrap', marginBottom: '12px' } },
    h('div', { class: 'inp-ic', style: { flex: 1, minWidth: '220px' } },
      h('div', { class: 'ic', html: svg('search') }),
      h('input', {
        class: 'inp',
        type: 'text',
        placeholder: 'Buscar producto, código, motivo, usuario...',
        value: invHistSearch,
        oninput: e => { invHistSearch = e.target.value; scheduleInvTableRender(); }
      })
    ),
    (() => {
      const sel = h('select', {
        class: 'inp',
        style: { width: '145px' },
        onchange: e => { invHistRange = e.target.value; invHistLoadedKey = ''; renderInvTable(); }
      });
      [
        { v: 'today', l: 'Hoy' },
        { v: 'week', l: '7 días' },
        { v: 'month', l: 'Este mes' },
        { v: 'all', l: 'Todo' },
        { v: 'custom', l: 'Personalizado' },
      ].forEach(o => {
        const op = document.createElement('option');
        op.value = o.v; op.textContent = o.l; op.selected = o.v === invHistRange;
        sel.appendChild(op);
      });
      return sel;
    })(),
    h('input', {
      class: 'inp',
      type: 'date',
      value: invHistFrom,
      disabled: invHistRange !== 'custom',
      style: { width: '142px' },
      onchange: e => { invHistFrom = e.target.value; invHistLoadedKey = ''; renderInvTable(); }
    }),
    h('input', {
      class: 'inp',
      type: 'date',
      value: invHistTo,
      disabled: invHistRange !== 'custom',
      style: { width: '142px' },
      onchange: e => { invHistTo = e.target.value; invHistLoadedKey = ''; renderInvTable(); }
    }),
    (() => {
      const sel = h('select', {
        class: 'inp',
        style: { width: '145px' },
        onchange: e => { invHistSource = e.target.value; renderInvTable(); }
      });
      [
        { v: '', l: 'Todo origen' },
        { v: 'manual', l: 'Manual' },
        { v: 'entrada_rapida', l: 'Entrada' },
        { v: 'compra', l: 'Compra' },
      ].forEach(o => {
        const op = document.createElement('option');
        op.value = o.v; op.textContent = o.l; op.selected = o.v === invHistSource;
        sel.appendChild(op);
      });
      return sel;
    })(),
    (() => {
      const sel = h('select', {
        class: 'inp',
        style: { width: '160px' },
        onchange: e => { invHistAccounting = e.target.value; renderInvTable(); }
      });
      [
        { v: '', l: 'Toda contabilidad' },
        { v: 'asiento', l: 'Con asiento' },
        { v: 'pendiente', l: 'Pendiente' },
        { v: 'compra', l: 'Compra' },
        { v: 'error', l: 'Error' },
        { v: 'no_aplica', l: 'No aplica' },
      ].forEach(o => {
        const op = document.createElement('option');
        op.value = o.v; op.textContent = o.l; op.selected = o.v === invHistAccounting;
        sel.appendChild(op);
      });
      return sel;
    })()
  );
  shell.appendChild(controls);

  const body = h('div', { id: 'inv-price-history-body' },
    h('div', { style: { color: 'var(--muted2)', fontSize: '12px', padding: '18px 0', textAlign: 'center' } },
      invHistLoadedKey === key ? 'Preparando historial...' : 'Cargando historial...')
  );
  shell.appendChild(body);
  wrap.appendChild(shell);

  if (invHistLoadedKey !== key) {
    const payload = {
      range: invHistRange,
      limit: 500,
      requestUserId: user?.id,
    };
    if (invHistRange === 'custom') {
      payload.dateFrom = invHistFrom;
      payload.dateTo = invHistTo;
    }
    const res = await window.api.reports.priceChanges(payload);
    if (token !== invHistToken) return;
    if (!res?.ok) {
      body.innerHTML = `<div class="empty"><p>${esc(res?.error || 'No se pudo cargar el historial')}</p></div>`;
      return;
    }
    invHistRows = res.data?.rows || [];
    invHistLoadedKey = key;
  }

  const qNorm = searchNorm(invHistSearch);
  let rows = [...invHistRows].filter(h => {
    const acct = invHistAccountingInfo(h);
    if (invHistSource && (h.source || 'manual') !== invHistSource) return false;
    if (invHistAccounting && acct.key !== invHistAccounting) return false;
    if (!qNorm) return true;
    return matchText(h.product_code, qNorm)
      || matchText(h.product_name, qNorm)
      || matchText(h.reason, qNorm)
      || matchText(h.user_name, qNorm)
      || matchText(h.accounting_entry_number, qNorm);
  });

  const summary = rows.reduce((a, h) => {
    a.costImpact += Number(h.stock_value_delta || 0);
    a.retailImpact += Number(h.retail_value_delta || 0);
    a.units += Number(h.stock_at_change || 0);
    if (Number(h.cost_delta || 0) > 0) a.costUp++;
    if (Number(h.cost_delta || 0) < 0) a.costDown++;
    if (invHistAccountingInfo(h).key === 'asiento') a.accounted++;
    return a;
  }, { costImpact: 0, retailImpact: 0, units: 0, costUp: 0, costDown: 0, accounted: 0 });

  const metrics = `
    <div class="metrics" style="grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:12px">
      <div class="metric">
        <div class="met-label">Cambios</div>
        <div class="met-val">${rows.length}</div>
        <div class="met-foot"><span class="met-badge nu">${summary.costUp} suben · ${summary.costDown} bajan</span></div>
      </div>
      <div class="metric">
        <div class="met-label">Impacto costo</div>
        <div class="met-val" style="color:${summary.costImpact >= 0 ? 'var(--amber)' : 'var(--green)'}">${signedFmt(summary.costImpact)}</div>
        <div class="met-foot"><span class="met-badge nu">stock anterior</span></div>
      </div>
      <div class="metric">
        <div class="met-label">Impacto venta</div>
        <div class="met-val">${signedFmt(summary.retailImpact)}</div>
        <div class="met-foot"><span class="met-badge nu">valor potencial</span></div>
      </div>
      <div class="metric">
        <div class="met-label">Asientos</div>
        <div class="met-val">${summary.accounted}</div>
        <div class="met-foot"><span class="met-badge nu">${summary.units} unidades afectadas</span></div>
      </div>
    </div>`;

  const rowHTML = h => {
    const date = String(h.created_at || '').split(' ')[0].split('T')[0];
    const impact = Number(h.stock_value_delta || 0);
    const impactColor = impact > 0 ? 'var(--amber)' : impact < 0 ? 'var(--green)' : 'var(--muted)';
    const acct = invHistAccountingInfo(h);
    const productId = Number(h.product_id || 0);
    return `
      <tr>
        <td style="font-size:11px;color:var(--muted)">${fdate(date)}</td>
        <td class="tm" style="font-size:11px">${esc(h.product_code || '')}</td>
        <td>
          <div class="tb">${esc(h.product_name || 'Producto')}</div>
          <div class="ts">${esc(h.category || '')}</div>
        </td>
        <td><span class="badge n">${sourceLabel[h.source] || esc(h.source || 'Manual')}</span></td>
        <td style="text-align:right">
          ${h.cost_after == null ? INV_LOCKED : `<div style="font-weight:700">${fmt(h.cost_before || 0)} → ${fmt(h.cost_after || 0)}</div>
          <div style="font-size:10px;color:var(--muted2)">${signedFmt(h.cost_delta)}</div>`}
        </td>
        <td style="text-align:right">
          <div style="font-weight:700">${fmt(h.price_before || 0)} → ${fmt(h.price_after || 0)}</div>
          <div style="font-size:10px;color:var(--muted2)">${signedFmt(h.price_delta)}</div>
        </td>
        <td style="text-align:center;font-weight:700">${h.stock_at_change || 0}</td>
        <td style="text-align:right;font-weight:700;color:${impactColor}">${signedFmt(impact)}</td>
        <td style="text-align:center">${acct.html}</td>
        <td style="font-size:11px;color:var(--muted2);max-width:240px">
          ${esc(h.reason || '—')}<br>
          <span style="font-size:10px">${esc(h.user_name || 'Sistema')}</span>
        </td>
        <td style="text-align:right">
          <button class="btn btn-ghost btn-sm" data-action="kardex" data-product-id="${productId}">
            ${svg('chart')} Kardex
          </button>
        </td>
      </tr>`;
  };

  const BATCH = 80;
  let rendered = Math.min(BATCH, rows.length);
  const firstRows = rows.length
    ? rows.slice(0, rendered).map(rowHTML).join('')
    : `<tr><td colspan="11" style="text-align:center;color:var(--muted2);padding:22px">
         Sin cambios que coincidan con los filtros</td></tr>`;

  body.innerHTML = `
    ${metrics}
    <div class="tw" style="max-height:520px;overflow:auto">
      <table>
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Código</th>
            <th>Producto</th>
            <th>Origen</th>
            <th style="text-align:right">Costo</th>
            <th style="text-align:right">Precio final</th>
            <th style="text-align:center">Stock ant.</th>
            <th style="text-align:right">Impacto costo</th>
            <th style="text-align:center">Contabilidad</th>
            <th>Motivo / Usuario</th>
            <th></th>
          </tr>
        </thead>
        <tbody>${firstRows}</tbody>
      </table>
    </div>`;

  if (rendered < rows.length) {
    const scroller = body.querySelector('.tw');
    const tbody = body.querySelector('tbody');
    let loadingMore = false;
    const loadMore = () => {
      if (loadingMore || rendered >= rows.length) return;
      loadingMore = true;
      invIdle(() => {
        if (token !== invHistToken || !document.body.contains(body)) return;
        const next = rows.slice(rendered, rendered + BATCH).map(rowHTML).join('');
        tbody.insertAdjacentHTML('beforeend', next);
        rendered += BATCH;
        loadingMore = false;
      });
    };
    scroller?.addEventListener('scroll', () => {
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 260) loadMore();
    });
  }

  body.addEventListener('click', e => {
    const btn = e.target.closest('[data-action="kardex"]');
    if (!btn) return;
    const productId = Number(btn.dataset.productId || 0);
    const prod = DB.products.find(p => Number(p.id) === productId);
    if (!prod) { toast('Producto no encontrado en inventario activo', 'w'); return; }
    openKardexModal(prod);
  });
}

// ══════════════════════════════════════════════
// KARDEX — Historial de movimientos por producto
// ══════════════════════════════════════════════
async function openKardexModal(p) {
  const effectiveStock = invProductStock(p);
  // Cargar movimientos desde SQLite
  const [movs, priceHist] = await Promise.all([
    window.api.products.getMovements({ productId: p.id }),
    window.api.products.getPriceHistory
      ? window.api.products.getPriceHistory({ productId: p.id, limit: 100, requestUserId: (window._currentUser || JSON.parse(sessionStorage.getItem('vp_user') || 'null'))?.id })
      : Promise.resolve([]),
  ]);
  const esc = s => String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const signedFmt = n => {
    const v = Number(n) || 0;
    if (Math.abs(v) < 0.005) return fmt(0);
    return `${v > 0 ? '+' : '-'}${fmt(Math.abs(v))}`;
  };

  const typeLabel = {
    entrada:    { l: 'Entrada',    c: 'var(--green)' },
    salida:     { l: 'Venta',      c: 'var(--red)'   },
    ajuste:     { l: 'Ajuste',     c: 'var(--blue)'  },
    devolucion: { l: 'Devolución', c: 'var(--amber)' },
    dano:       { l: 'Daño',       c: 'var(--red)'   },
    perdida:    { l: 'Pérdida',    c: 'var(--red)'   },
  };

  const rows = movs.length === 0
    ? `<tr><td colspan="6" style="text-align:center;color:var(--muted2);padding:20px">
         Sin movimientos registrados</td></tr>`
    : movs.map(m => {
        const t    = typeLabel[m.type] || { l: m.type, c: 'var(--muted)' };
        const sign = ['entrada','devolucion'].includes(m.type) ? '+' : '';
        const fecha = (m.created_at || '').split('T')[0].split(' ')[0];
        return `
          <tr>
            <td style="font-size:11px;color:var(--muted)">${fdate(fecha)}</td>
            <td><span style="font-size:11px;font-weight:700;color:${t.c}">${t.l}</span></td>
            <td style="text-align:center;font-weight:700;color:${t.c}">
              ${sign}${m.qty}
            </td>
            <td style="text-align:center">${m.qty_before}</td>
            <td style="text-align:center;font-weight:700">${m.qty_after}</td>
            <td style="font-size:11px;color:var(--muted2);max-width:180px">
              ${m.reason || '—'}<br>
              <span style="font-size:10px">${m.user_name || ''}</span>
            </td>
          </tr>`;
      }).join('');

  const sourceLabel = {
    manual: 'Manual',
    compra: 'Compra',
    entrada_rapida: 'Entrada',
  };

  const priceRows = !priceHist?.length
    ? `<tr><td colspan="8" style="text-align:center;color:var(--muted2);padding:18px">
         Sin cambios de costo/precio registrados</td></tr>`
    : priceHist.map(h => {
        const fecha = (h.created_at || '').split('T')[0].split(' ')[0];
        const impact = Number(h.stock_value_delta || 0);
        const impactColor = impact > 0 ? 'var(--amber)' : impact < 0 ? 'var(--green)' : 'var(--muted)';
        const needsAccounting = Math.abs(impact) >= 0.005 && Math.abs(Number(h.cost_delta || 0)) >= 0.005 && (h.source || '') !== 'compra';
        let accountingCell = '<span class="badge n">N/A</span>';
        if (h.accounting_entry_number) {
          accountingCell = `<span class="badge g">${esc(h.accounting_entry_number)}</span>
            <div style="font-size:10px;color:var(--muted2)">${esc(h.accounting_entry_status || 'confirmado')}</div>`;
        } else if (h.accounting_error) {
          accountingCell = `<span class="badge r">Error</span>
            <div style="font-size:10px;color:var(--muted2);max-width:120px">${esc(h.accounting_error)}</div>`;
        } else if (needsAccounting) {
          accountingCell = '<span class="badge a">Pendiente</span>';
        } else if ((h.source || '') === 'compra') {
          accountingCell = '<span class="badge n">Compra</span>';
        }
        return `
          <tr>
            <td style="font-size:11px;color:var(--muted)">${fdate(fecha)}</td>
            <td><span class="badge n">${sourceLabel[h.source] || esc(h.source || 'Manual')}</span></td>
            <td style="text-align:right">
              ${h.cost_after == null ? INV_LOCKED : `<div style="font-weight:700">${fmt(h.cost_before)} → ${fmt(h.cost_after)}</div>
              <div style="font-size:10px;color:var(--muted2)">${signedFmt(h.cost_delta)}</div>`}
            </td>
            <td style="text-align:right">
              <div style="font-weight:700">${fmt(h.price_before)} → ${fmt(h.price_after)}</div>
              <div style="font-size:10px;color:var(--muted2)">${signedFmt(h.price_delta)}</div>
            </td>
            <td style="text-align:center;font-weight:700">${h.stock_at_change || 0}</td>
            <td style="text-align:right;font-weight:700;color:${impactColor}">${signedFmt(impact)}</td>
            <td style="font-size:11px;text-align:center">${accountingCell}</td>
            <td style="font-size:11px;color:var(--muted2);max-width:180px">
              ${esc(h.reason || '—')}<br>
              <span style="font-size:10px">${esc(h.user_name || '')}</span>
            </td>
          </tr>`;
      }).join('');

  openModal(`
    <div class="modal-title">Kardex — ${p.name}</div>
    <div class="modal-sub">
      ${p.code} · Stock actual: <strong>${effectiveStock} ${p.unit || 'und'}</strong>
    </div>

    <div class="metrics" style="grid-template-columns:repeat(3,1fr);margin-bottom:14px">
      <div class="metric">
        <div class="met-label">Stock actual</div>
        <div class="met-val" style="color:${effectiveStock > 0 ? 'var(--green)' : 'var(--red)'}">
          ${effectiveStock}
        </div>
      </div>
      <div class="metric">
        <div class="met-label">Stock mínimo</div>
        <div class="met-val">${p.stock_min || 5}</div>
      </div>
      <div class="metric">
        <div class="met-label">Movimientos</div>
        <div class="met-val">${movs.length}</div>
      </div>
    </div>

    <div class="tw" style="max-height:380px;overflow-y:auto">
      <table>
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Tipo</th>
            <th style="text-align:center">Cant.</th>
            <th style="text-align:center">Antes</th>
            <th style="text-align:center">Después</th>
            <th>Motivo / Usuario</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>

    <div style="font-weight:700;font-size:12px;margin:16px 0 8px">
      Historial de costo/precio
    </div>
    <div class="tw" style="max-height:300px;overflow-y:auto">
      <table>
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Origen</th>
            <th style="text-align:right">Costo</th>
            <th style="text-align:right">Precio final</th>
            <th style="text-align:center">Stock ant.</th>
            <th style="text-align:right">Impacto<br>inventario</th>
            <th style="text-align:center">Contab.</th>
            <th>Motivo / Usuario</th>
          </tr>
        </thead>
        <tbody>${priceRows}</tbody>
      </table>
    </div>

    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cerrar</button>
      ${p.serialized ? `<button class="btn btn-dark" onclick="abrirRegistroEquipos(DB.products.find(x=>x.id===${p.id}))">${svg('pkg')} Abrir equipos</button>` : `<button class="btn btn-dark" onclick="closeModal();openAjusteModal(
        DB.products.find(x=>x.id===${p.id})||{id:${p.id},name:'${p.name.replace(/'/g,"\\'")}',stock:${p.stock},unit:'${p.unit||'und'}',stock_min:${p.stock_min||5}}
      )">
        ${svg('pkg')} Ajustar stock
      </button>`}
    </div>
  `, 'modal-xxl mtw inv-mobile-modal');
}

// ══════════════════════════════════════════════
// ENTRADA DE MERCANCÍA RÁPIDA
// ══════════════════════════════════════════════
function openEntradaMercanciaModal(accessoriesOnly = false) {
  if (window._vertical?.serialized && accessoriesOnly !== true) {
    openModal(`<div class="modal-title">Entrada de inventario</div><div class="modal-sub">Elige qué vas a recibir.</div><div class="g2"><button class="btn btn-dark" onclick="openDeviceEntry()">Dispositivo con IMEI o serial</button><button class="btn btn-out" onclick="openEntradaMercanciaModal(true)">Accesorio o insumo por cantidad</button></div>`, 'inv-mobile-modal');return;
  }
  const prodOpts = DB.products
    .filter(p => !p.serialized)
    .sort((a,b) => a.name.localeCompare(b.name))
    .map(p => `<option value="${p.id}">[${p.code}] ${p.name} — Stock: ${invProductStock(p)}</option>`)
    .join('');

  openModal(`
    <div class="modal-title">Entrada de Mercancía</div>
    <div class="modal-sub">${window._vertical?.serialized ? 'Registrar compra o reposición de accesorios y repuestos. Los equipos por IMEI se reciben desde “Equipos” u Órdenes de compra.' : 'Registrar compra o reposición de productos en inventario.'}</div>

    <div class="fg">
      <label class="lbl">Producto *</label>
      <select class="inp" id="em-prod" onchange="emUpdateInfo()">
        <option value="">Selecciona un producto...</option>
        ${prodOpts}
      </select>
    </div>

    <div id="em-info" style="display:none" class="alrt b" style="margin:10px 0">
      <div class="alrt-dot b"></div>
      <div id="em-info-txt"></div>
    </div>

    <div class="g2">
      <div class="fg">
        <label class="lbl">Cantidad que entra *</label>
        <input class="inp" id="em-qty" type="number" min="1" placeholder="0"
               oninput="emCalcPreview()"/>
        <div id="em-preview" style="font-size:12px;color:var(--muted);margin-top:4px"></div>
      </div>
      <div class="fg">
        <label class="lbl">Costo unitario nuevo (opcional)</label>
        <input class="inp" id="em-cost" type="number" min="0"
               placeholder="Dejar vacío para mantener el actual"
               oninput="emCalcPreview()"/>
        <div id="em-cost-preview" style="font-size:11px;color:var(--muted);margin-top:3px"></div>
      </div>
    </div>

    <div class="fg">
      <label class="lbl">Proveedor / Referencia</label>
      <input class="inp" id="em-supplier" type="text"
             placeholder="Nombre del proveedor o número de factura del proveedor"/>
    </div>

    <div class="fg">
      <label class="lbl">Notas adicionales</label>
      <input class="inp" id="em-note" type="text"
             placeholder="Observaciones de la entrada..."/>
    </div>

    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-green" id="btn-confirmar-entrada" onclick="confirmarEntrada()">
        ${svg('download')} Registrar Entrada
      </button>
    </div>
  `, 'modal-lg inv-mobile-modal');
}

function emUpdateInfo() {
  const id   = parseInt(document.getElementById('em-prod')?.value);
  const info = document.getElementById('em-info');
  const txt  = document.getElementById('em-info-txt');
  if (!id || !info || !txt) return;

  const p = DB.products.find(x => x.id === id);
  if (!p) return;

  info.style.display = 'flex';
  txt.innerHTML = `
    <strong>${p.name}</strong> · Código: ${p.code}<br>
    <span style="font-size:11px">
      Stock actual: <strong>${p.stock} ${p.unit||'und'}</strong> ·
      Mínimo: ${p.stock_min||5} ·
      ${invCanCosts() ? `Costo actual: ${fmt(p.cost)}` : ''}
    </span>`;

  const costField = document.getElementById('em-cost');
  if (costField && !costField.value) costField.placeholder = invCanCosts() ? `Actual: ${fmt(p.cost)}` : 'Costo de esta entrada';
  emCalcPreview();
}

function emCalcPreview() {
  const id       = parseInt(document.getElementById('em-prod')?.value);
  const qty      = parseInt(document.getElementById('em-qty')?.value) || 0;
  const newCost  = parseFloat(document.getElementById('em-cost')?.value) || 0;
  const elStock  = document.getElementById('em-preview');
  const elCosto  = document.getElementById('em-cost-preview');
  if (!id) return;
  const p = DB.products.find(x => x.id === id);
  if (!p) return;

  // Preview de stock
  if (elStock) {
    const nuevo = p.stock + qty;
    elStock.textContent = qty > 0
      ? `Stock resultante: ${p.stock} + ${qty} = ${nuevo} ${p.unit||'und'}`
      : '';
    elStock.style.color = nuevo >= (p.stock_min||5) ? 'var(--green)' : 'var(--amber)';
  }

  // Preview de costo promedio ponderado
  if (elCosto && newCost > 0 && qty > 0 && invCanCosts()) {
    const total    = p.stock + qty;
    const promedio = total > 0
      ? Math.round(((p.stock * p.cost) + (qty * newCost)) / total * 100) / 100
      : newCost;
    const color = promedio > p.cost ? 'var(--amber)' : promedio < p.cost ? 'var(--green)' : 'var(--muted)';
    elCosto.innerHTML = `Costo actual: ${fmt(p.cost)} → <strong style="color:${color}">Promedio: ${fmt(promedio)}</strong>`;
  } else if (elCosto) {
    elCosto.textContent = '';
  }
}

async function confirmarEntrada() {
  const btn = document.getElementById('btn-confirmar-entrada');
  if (btn?.disabled) return; // evita doble clic

  const id       = parseInt(document.getElementById('em-prod')?.value);
  const qty      = parseInt(document.getElementById('em-qty')?.value) || 0;
  const newCost  = parseFloat(document.getElementById('em-cost')?.value) || 0;
  const supplier = document.getElementById('em-supplier')?.value?.trim() || '';
  const note     = document.getElementById('em-note')?.value?.trim() || '';

  if (!id)      { toast('Selecciona un producto', 'err'); return; }
  if (qty <= 0) { toast('Ingresa una cantidad válida', 'err'); return; }

  if (btn) btn.disabled = true;

  const reason = [
    'Entrada de mercancía',
    supplier ? `Proveedor: ${supplier}` : '',
    note     ? note : '',
  ].filter(Boolean).join(' · ');

  const result = await window.api.products.adjustStock({
    id, qty, type: 'entrada', reason, requestUserId: user.id,
  });

  if (!result.ok) {
    if (btn) btn.disabled = false;
    toast(result.error || 'Error al registrar', 'err'); return;
  }

  // Actualizar costo — promedio ponderado para nuevos, fijo para usados/especiales
  let costoFinal = null;
  if (newCost > 0) {
    const p = DB.products.find(x => x.id === id);
    if (p) {
      const esEspecial = ['usado','reacondicionado','consignacion','especial'].includes(p.condition);
      if (esEspecial) {
        // Productos usados/especiales: costo fijo, no promedio
        costoFinal = newCost;
      } else {
        // Productos nuevos: costo promedio ponderado
        const stockAntes = p.stock;
        const total      = stockAntes + qty;
        costoFinal = total > 0
          ? Math.round(((stockAntes * p.cost) + (qty * newCost)) / total * 100) / 100
          : newCost;
      }
      await window.api.products.update({
        id,
        data: { ...p, cost: costoFinal },
        requestUserId: user.id,
        source: 'entrada_rapida',
        reason,
        stockAtChange: p.stock,
      });
    }
  }

  closeModal();
  const p = DB.products.find(x => x.id === id);
  toast(`✓ Entrada registrada — Stock: ${result.after} ${p?.unit||'und'}`);
  applyInventoryMutation({
    productId: id,
    patch: {
      stock: result.after,
      ...(costoFinal != null ? { cost: costoFinal } : {}),
    },
    invalidateHistory: costoFinal != null,
  });
}

// ══════════════════════════════════════════════
// MODAL PRODUCTO (crear / editar)
// ══════════════════════════════════════════════
// Un mismo ingreso desde el catálogo, Entrada y Equipos; el costo pertenece a la unidad.
let deviceEntryState = null;
function openDeviceEntry(productId = null) {
  const product = (DB.products || []).find(row => row.serialized && Number(row.id) === Number(productId));
  deviceEntryState = { step:product ? 2 : 1, mode:(DB.products || []).some(row => row.serialized) ? 'existing' : 'new', productId:product?.id || null, kind:'phone', brand:'', model:'', imei:'', cost:product ? String(product.cost || 0) : '', price:'', color:'', capacity:'', health:'', mah:'', description:'', wholesale:'', taxPercent:String(Number(CFG.itbis)||18), taxable:true, category:'', code:'', barcode:'', condition:product?.condition || 'nuevo', saving:false };
  renderDeviceEntry();
}
function deviceEntryCapture() {
  if (!deviceEntryState) return;
  for (const key of ['brand','model','imei','cost','price','color','capacity','health','mah','description','condition','wholesale','taxPercent','category','code','barcode']) {
    const input = document.getElementById('de-'+key);
    if (input && !(key === 'price' && deviceEntryState.mode === 'existing')) deviceEntryState[key] = input.value;
  }
  const taxable = document.getElementById('de-taxable'); if (taxable) deviceEntryState.taxable=taxable.checked;
  if (window.unitAdvancedRead && document.getElementById('de-adv-imei2')) deviceEntryState.adv = window.unitAdvancedRead('de-adv');   // registro avanzado (opcional)
  const name = document.getElementById('de-generated');
  if (name) name.textContent = [deviceEntryState.brand.trim(),deviceEntryState.model.trim()].filter(Boolean).join(' · ') || 'Marca · Modelo';
  deviceEntrySuggestions();deviceEntryMargin();
}
function deviceEntryMargin() {
  const state = deviceEntryState;if (!state) return;
  const product = DB.products.find(row => Number(row.id) === Number(state.productId));
  const price = state.mode === 'existing' ? Number(product?.price || 0) : Number(state.price);
  const cost = Number(state.cost), valid = state.cost.trim() !== '' && Number.isFinite(cost) && cost >= 0 && price > 0;
  const gain = document.getElementById('de-gain'), margin = document.getElementById('de-margin');
  if (gain) gain.textContent = valid ? fmt(price-cost) : '—';
  if (margin) margin.textContent = valid ? ((price-cost)/price*100).toFixed(2)+'%' : '—';
}
function deviceEntrySelect(id) {
  deviceEntryCapture();const p = DB.products.find(row => Number(row.id) === Number(id));
  if (!p) return;deviceEntryState.productId=p.id;deviceEntryState.cost=String(p.cost || 0);deviceEntryState.condition=p.condition || 'nuevo';renderDeviceEntry();
}
function deviceEntryMode(mode) { deviceEntryCapture();if(mode==='new'&&deviceEntryState.mode!=='new')deviceEntryState.cost='';deviceEntryState.mode=mode;deviceEntryState.step=1;renderDeviceEntry(); }
function deviceEntrySearch(value) {
  const normalize = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es');
  document.querySelectorAll('[data-entry-model]').forEach(button => { button.hidden=!normalize(button.dataset.entryModel).includes(normalize(value)); });
}
function deviceEntrySuggestions() {
  const s=deviceEntryState, reference=window.VeloDeviceReference;if(!s||!reference)return;
  const normalize=text=>String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').trim();
  const rows=reference.entries.filter(row=>row.kind===s.kind);
  const unique=values=>[...new Map(values.filter(Boolean).map(value=>[normalize(value),value])).values()].sort((a,b)=>a.localeCompare(b,'es'));
  const brands=document.getElementById('de-brands'),models=document.getElementById('de-models');
  if(brands)brands.innerHTML=unique([...(s.kind==='other'?reference.entries:rows).map(row=>row.brand),...DB.products.map(row=>row.brand)]).map(value=>`<option value="${invEsc(value)}">`).join('');
  if(models)models.innerHTML=unique([...rows.filter(row=>normalize(row.brand)===normalize(s.brand)).map(row=>row.model),...DB.products.filter(row=>normalize(row.brand)===normalize(s.brand)).map(row=>row.model || row.name)]).map(value=>`<option value="${invEsc(value)}">`).join('');
}
function deviceEntryKind(value) { deviceEntryCapture();deviceEntryState.kind=value;deviceEntrySuggestions(); }
function renderDeviceEntry() {
  const s=deviceEntryState, esc=invEsc;
  const product=DB.products.find(row => Number(row.id)===Number(s.productId));
  const models=(DB.products || []).filter(row => row.serialized);
  const field=(key,label,type='text',extra='')=>`<div class="fg"><label class="lbl" for="de-${key}">${label}</label><input class="inp" id="de-${key}" type="${type}" value="${esc(s[key] || '')}" oninput="deviceEntryCapture()" ${extra}></div>`;
  const first=s.mode==='existing' ? `<div class="fg"><label class="lbl" for="de-search">Buscar modelo</label><input class="inp" id="de-search" type="search" placeholder="Marca, modelo o código…" oninput="deviceEntrySearch(this.value)"></div><div style="display:grid;gap:8px;max-height:280px;overflow:auto">${models.map(p=>`<button type="button" class="btn btn-out" style="justify-content:space-between;min-height:48px" data-entry-model="${esc(p.name+' '+p.code)}" onclick="deviceEntrySelect(${Number(p.id)})" aria-pressed="${Number(s.productId)===Number(p.id)}"><span>${esc(p.name)}</span><span>${Number(s.productId)===Number(p.id)?'Seleccionado':'Elegir'}</span></button>`).join('')}</div><button type="button" class="btn btn-ghost" onclick="deviceEntryMode('new')" style="margin-top:12px">+ Crear un modelo nuevo</button>` : `<div class="fg"><label class="lbl" for="de-kind">Tipo de equipo</label><select class="inp" id="de-kind" onchange="deviceEntryKind(this.value)">${(window.VeloDeviceReference?.kinds || [{id:'phone',label:'Celulares'}]).map(row=>`<option value="${row.id}" ${s.kind===row.id?'selected':''}>${invEsc(row.label)}</option>`).join('')}</select></div><div class="g2">${field('brand','Marca *','text','list="de-brands" autocomplete="off"')}${field('model','Modelo *','text','list="de-models" autocomplete="off"')}</div><datalist id="de-brands"></datalist><datalist id="de-models"></datalist><div style="padding:14px;background:var(--surface2);border-radius:10px"><div class="ts">Nombre en el catálogo</div><strong id="de-generated">${esc([s.brand.trim(),s.model.trim()].filter(Boolean).join(' · ') || 'Marca · Modelo')}</strong></div>`;
  const catalogue=s.mode==='new'?`<details style="margin-top:16px"><summary>Opciones del catálogo</summary><div class="g2" style="margin-top:12px">${field('code','Código (opcional)')}${field('barcode','Código de barras (opcional)')}<div class="fg"><label class="lbl">Categoría</label><select class="inp" id="de-category" onchange="deviceEntryCapture()"><option value="">Sin categoría</option>${CATS.map(c=>`<option value="${esc(c)}" ${s.category===c?'selected':''}>${esc(c)}</option>`).join('')}</select></div></div></details>`:'';
  const pricing=s.mode==='new'?`<details style="margin-top:16px"><summary>Más opciones de precio</summary><div class="g2" style="margin-top:12px">${field('wholesale','Precio mayorista (RD$)','number','min="0" step="0.01"')}<div class="fg"><label class="lbl"><input type="checkbox" id="de-taxable" ${s.taxable?'checked':''} onchange="deviceEntryCapture()"> Incluye ITBIS</label>${field('taxPercent','ITBIS (%)','number','min="0" max="100" step="0.01"')}</div></div></details>`:'';
  const second=`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px"><strong>${esc(s.mode==='existing'?product?.name || '':s.brand+' · '+s.model)}</strong><button type="button" class="btn btn-ghost" onclick="deviceEntryBack()">Cambiar modelo</button></div>${field('imei','IMEI o serial *','text','autocomplete="off" data-uppercase="off"')}<section style="padding:16px;border:1px solid var(--line);border-radius:12px;background:var(--surface2);margin:16px 0"><h3 style="font-size:14px;margin:0 0 14px">Costo y ganancia</h3><div class="g2">${field('cost','Costo de esta unidad (RD$) *','number','min="0" step="0.01"')}<div class="fg"><label class="lbl" for="de-price">Precio de venta final (RD$) *</label><input class="inp" id="de-price" type="number" min="0.01" step="0.01" value="${esc(s.mode==='existing'?String(product?.price || 0):s.price)}" ${s.mode==='existing'?'readonly':''} oninput="deviceEntryCapture()"><small class="ts">${s.mode==='existing'?'Precio actual del modelo. Se cambia desde Editar.':'Precio del modelo nuevo.'}</small></div></div><div class="g2" style="border-top:1px solid var(--line);padding-top:12px"><div><div class="ts">Ganancia estimada</div><strong id="de-gain" style="font-size:20px"></strong></div><div><div class="ts">Margen sobre venta</div><strong id="de-margin" style="font-size:20px"></strong></div></div><div class="ts" style="margin-top:10px">Diferencia entre precio final y costo, antes de gastos.</div></section><details><summary style="cursor:pointer">Detalles del dispositivo</summary><div class="g2" style="margin-top:12px"><div class="fg"><label class="lbl" for="de-condition">Condición</label><select class="inp" id="de-condition" onchange="deviceEntryCapture()">${['nuevo','usado','reacondicionado','consignacion','especial'].map(v=>`<option value="${v}" ${s.condition===v?'selected':''}>${v[0].toUpperCase()+v.slice(1)}</option>`).join('')}</select></div>${field('capacity','Capacidad')}${field('color','Color')}${field('health','Condición de batería (%)','number','min="0" max="100"')}${field('mah','Capacidad de batería (mAh)','number','min="1" max="100000"')}</div><div class="fg"><label class="lbl" for="de-description">Descripción para factura</label><input class="inp" id="de-description" value="${esc(s.description)}" list="de-descriptions" oninput="deviceEntryCapture()"><datalist id="de-descriptions"></datalist></div></details>${window.unitAdvancedHtml ? window.unitAdvancedHtml(s.adv || {}, { prefix: 'de-adv', onChange: 'deviceEntryCapture()', inspect: true }) : ''}`;
  openModal(`<div class="modal-title">Ingresar dispositivo</div><div class="modal-sub">${s.step===1?'Elige el modelo; luego registra su unidad.':'Registra el identificador y el costo de esta unidad.'}</div><div style="display:flex;gap:24px;margin:16px 0;padding-bottom:12px;border-bottom:1px solid var(--line)"><span style="font-weight:${s.step===1?700:400}">1. Modelo</span><span style="font-weight:${s.step===2?700:400}">2. Unidad y ganancia</span></div>${s.step===1?first+catalogue:second+pricing}<div class="modal-foot"><button class="btn btn-out" onclick="${s.step===1&&s.mode==='existing'?'closeModal()':'deviceEntryBack()'}">${s.step===1&&s.mode==='existing'?'Cancelar':'Atrás'}</button><button class="btn btn-dark" id="de-save" onclick="deviceEntryNext()">${s.step===1?'Continuar':'Registrar unidad'}</button></div>`,'modal-lg inv-mobile-modal', { replace:true });
  deviceEntrySuggestions();deviceEntryMargin();document.getElementById(s.step===2?'de-imei':s.mode==='existing'?'de-search':'de-brand')?.focus();
  if(s.step===2&&window.api?.techDescriptions?.list) window.api.techDescriptions.list({requestUserId:user?.id}).then(result=>{const dl=document.getElementById('de-descriptions');if(dl&&deviceEntryState===s)dl.innerHTML=(result?.data || []).map(row=>`<option value="${esc(row.description)}">${esc(row.name)}</option>`).join('');}).catch(()=>{});
}
function deviceEntryBack() { deviceEntryCapture(); if(deviceEntryState.step===2)deviceEntryState.step=1;else if((DB.products || []).some(p=>p.serialized))deviceEntryState.mode='existing';else return closeModal();renderDeviceEntry(); }
async function deviceEntryNext() {
  const s=deviceEntryState;if(!s || s.saving)return;deviceEntryCapture();
  const product=DB.products.find(row=>Number(row.id)===Number(s.productId));
  if(s.step===1){
    if(s.mode==='existing'&&!product){toast('Selecciona el modelo','err');return;}
    if(s.mode==='new'&&(!s.brand.trim()||!s.model.trim())){toast('Completa la marca y el modelo','err');return;}
    s.step=2;renderDeviceEntry();return;
  }
  const price=s.mode==='existing'?Number(product?.price || 0):Number(s.price),cost=Number(s.cost);
  if(!s.imei.trim()){toast('Escribe el IMEI o serial','err');return;}
  if(s.cost.trim()===''||!Number.isFinite(cost)||cost<0||!Number.isFinite(price)||price<=0){toast('Indica el costo y un precio mayor a cero','err');return;}
  if((s.health!==''&&(!Number.isFinite(Number(s.health))||Number(s.health)<0||Number(s.health)>100))||(s.mah!==''&&(!Number.isFinite(Number(s.mah))||Number(s.mah)<1||Number(s.mah)>100000))){toast('Revisa los datos de batería','err');return;}
  if(s.mode==='new'&&((s.wholesale!==''&&(!Number.isFinite(Number(s.wholesale))||Number(s.wholesale)<0))||(s.taxable&&(!Number.isFinite(Number(s.taxPercent))||Number(s.taxPercent)<0||Number(s.taxPercent)>100)))){toast('Revisa el precio mayorista y el ITBIS','err');return;}
  const unit={imei:s.imei.trim(),condition:s.condition,unit_cost:cost,color:s.color.trim(),capacity:s.capacity.trim(),battery_health:s.health || null,battery_capacity_mah:s.mah || null,sale_description:s.description.trim()};
  if(s.adv&&window.unitAdvancedPayload)Object.assign(unit,window.unitAdvancedPayload(s.adv));
  s.saving=true;const button=document.getElementById('de-save');if(button)button.disabled=true;
  try{
    let result;
    if(s.mode==='existing') result=await window.api.productUnits.create({productId:product.id,units:[unit],requestUserId:user.id});
    else{
      const name=s.brand.trim()+' · '+s.model.trim();const base=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40);let code=s.code.trim() || base,index=2;if(!s.code.trim())while(DB.products.some(p=>p.code===code))code=base+'-'+index++;
      result=await window.api.products.create({requestUserId:user.id,data:{name,brand:s.brand.trim(),model:s.model.trim(),code,barcode:s.barcode.trim() || _pfNextNumericBarcode(),category:s.category,unit:'und',description:'',condition:s.condition,cost,price,wholesale:s.wholesale===''?price:Number(s.wholesale),taxable:s.taxable?1:0,tax_pct:s.taxable?Number(s.taxPercent):0,stock:0,stock_min:0,serialized:1,first_unit:unit}});
    }
    if(!result?.ok)throw Error(result?.error || 'No se pudo registrar la unidad');
    closeModal();toast('✓ Dispositivo ingresado y disponible para vender','ok');
    if(s.mode==='new')applyInventoryMutation({productId:result.id,patch:{...result.product,id:result.id},focus:true});
    else {await reloadProducts();renderInvCurrentView();}
  }catch(error){toast(error.message || 'No se pudo registrar la unidad','err');}
  finally{s.saving=false;if(document.getElementById('de-save')===button&&button)button.disabled=false;}
}

function openProductoModal(p = null, options = {}) {
  if (window._vertical?.serialized && !p?.id && !options.accessory) return openDeviceEntry(options.productId);
  const appendModels = values => {
    const dl = document.getElementById('pf-model-list');
    if (!dl) return;
    const existing = new Set([...dl.options].map(option => option.value.toLocaleLowerCase('es')));
    values.filter(Boolean).forEach(value => {
      const model = String(value).trim();
      if (!model || existing.has(model.toLocaleLowerCase('es'))) return;
      dl.appendChild(new Option(model, model));
      existing.add(model.toLocaleLowerCase('es'));
    });
  };
  // Precargar modelos para autocompletado (async, no bloquea render)
  if (window.api?.products?.getModels) {
    window.api.products.getModels().then(res => {
      if (res?.models) appendModels(res.models);
    }).catch(() => {});
  }
  if (window._vertical?.serialized && window.api?.serviceOrders?.techCatalog) {
    window.api.serviceOrders.techCatalog({requestUserId:user?.id}).then(res => {
      if (!res?.ok) return;
      const models = res.data?.models || [];
      appendModels(models.map(item => item.model));
      const brands = document.getElementById('pf-brand-list');
      if (brands) {
        const existing = new Set([...brands.options].map(option => option.value.toLocaleLowerCase('es')));
        models.map(item => String(item.brand || '').trim()).filter(Boolean).forEach(brand => {
          if (existing.has(brand.toLocaleLowerCase('es'))) return;
          brands.appendChild(new Option(brand, brand));existing.add(brand.toLocaleLowerCase('es'));
        });
      }
    }).catch(() => {});
  }

  const isEdit   = !!p?.id;
  const stockMin = p?.stock_min || 5;
  const equipmentWizard = !!(window._vertical?.serialized && !isEdit && !options.accessory);
  const isSerialized = !!(window._vertical?.serialized && (isEdit ? p.serialized : !options.accessory));
  const techProduct = !!window._vertical?.serialized;
  const knownBrands = [...new Set([...(techProduct?['Apple','Samsung','Xiaomi','Motorola','Huawei','OPPO']:[]),...(DB.products || []).map(item => String(item.brand || '').trim()).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'es'));

  const catOpts = CATS.map(c =>
    `<option value="${c}" ${isEdit && p.category === c ? 'selected' : ''}>${c}</option>`
  ).join('');

  const costField = isEdit && !invCanCosts()
    ? `<div class="fg"><label class="lbl">Costo (RD$)</label><div class="ts">${INV_LOCKED} Restringido: el costo actual no se modifica sin permiso para ver costos.</div></div>`
    : `<div class="fg">
          <label class="lbl">Costo (RD$) *</label>
          <input class="inp" id="pf-cost" type="number" min="0" placeholder="0"
                 value="${isEdit ? p.cost : ''}" data-original="${isEdit ? p.cost : ''}"
                 oninput="pfCalcMargen()"/>
        </div>`;
  const conditionField = `<div class="fg">
        <label class="lbl">Condición del producto</label>
        <select class="inp" id="pf-condition" onchange="pfConditionChange()">
          <option value="nuevo"         ${isEdit && p.condition==='nuevo'         ? 'selected' : ''}>Nuevo</option>
          <option value="usado"         ${isEdit && p.condition==='usado'         ? 'selected' : ''}>Usado</option>
          <option value="reacondicionado" ${isEdit && p.condition==='reacondicionado' ? 'selected' : ''}>Reacondicionado</option>
          ${window._vertical?.id !== 'auto_parts' || (isEdit && p.condition === 'consignacion')
            ? `<option value="consignacion" ${isEdit && p.condition==='consignacion' ? 'selected' : ''}>${window._vertical?.id === 'auto_parts' ? 'Consignación (registro anterior)' : 'Consignación'}</option>` : ''}
          <option value="especial"      ${isEdit && p.condition==='especial'      ? 'selected' : ''}>Especial / Único</option>
        </select>
      </div>`;
  openModal(`
    <div class="modal-title">${equipmentWizard ? 'Ingresar equipo' : isEdit ? vterm('edit_product', 'Editar Producto') : options.accessory ? 'Nuevo accesorio o insumo' : vterm('new_product', 'Nuevo Producto')}</div>
    <div class="modal-sub">${isEdit ? p.name : vterm('register_in_inventory', 'Registrar en inventario')}</div>
    ${options.accessory ? '<div class="alrt b" style="margin-top:12px"><div class="alrt-dot b"></div><div class="alrt-sub">Covers, protectores, láminas personalizadas, cables, cintas y otros insumos se controlan por cantidad.</div></div>' : ''}

    ${equipmentWizard ? `<div id="pf-entry-progress" style="font-size:12px;font-weight:700;margin:12px 0">Paso 1 de 2 · Equipo</div>
      <div id="pf-equipment-step-1"><label class="lbl" for="pf-existing-model">Equipo</label>
      <select class="inp" id="pf-existing-model" onchange="pfChooseExistingEquipment()" style="margin-bottom:12px">
        ${(DB.products || []).some(row => row.serialized) ? '<option value="" disabled selected>Selecciona el equipo</option>' : ''}
        <option value="new">Crear equipo nuevo</option>
        ${(DB.products || []).filter(row => row.serialized).map(row => `<option value="${Number(row.id)}">${invEsc(row.name)} · ${invEsc(row.code)}</option>`).join('')}
        <option value="accessory">Accesorio o repuesto por cantidad</option>
      </select><div id="pf-new-model-fields" style="display:${(DB.products || []).some(row => row.serialized) ? 'none' : 'block'}">` : ''}
    <div class="g2">
      <div class="fg">
        <label class="lbl">Nombre ${techProduct ? '(opcional si indicas marca y modelo)' : '*'}</label>
        <input class="inp" id="pf-name" type="text" placeholder="${vterm('product_name_example', 'Filtro de aceite Toyota')}"
               value="${isEdit ? p.name : ''}"
               oninput="pfAutoCode(this.value)"/>
      </div>
      <div class="fg">
        <label class="lbl">Código *
          <span style="font-size:10px;color:var(--muted);font-weight:400;margin-left:4px">
            — se genera automáticamente o escribe uno
          </span>
        </label>
        <input class="inp" id="pf-code" type="text" data-uppercase="always" placeholder="${vterm('code_example', 'FLT-001')}"
               value="${isEdit ? p.code : ''}"/>
      </div>
      <div class="fg">
        <label class="lbl">
          Código de barras
          <span style="font-weight:400;color:var(--muted2);font-size:11px">
            — escanea el EAN/UPC, o déjalo vacío para uno numérico automático
          </span>
        </label>
        <div style="display:flex;gap:6px;align-items:stretch">
          <div style="position:relative;flex:1">
            <input class="inp" id="pf-barcode" type="text" data-uppercase="always"
                   placeholder="Se genera numérico al guardar"
                   value="${isEdit ? (p.barcode||'') : ''}"
                   style="padding-left:32px;width:100%"/>
            <span style="position:absolute;left:10px;top:50%;transform:translateY(-50%);
                          color:var(--muted2);font-size:14px">⊟</span>
          </div>
          <button type="button" class="btn btn-out btn-sm" onclick="pfAutoBarcode()"
                  title="Generar un código de barras numérico (se lee mejor que el alfanumérico)">Generar</button>
        </div>
      </div>
      ${equipmentWizard ? '' : conditionField}
    </div>

    <div id="pf-condition-alert" style="display:${isEdit && p.condition && p.condition !== 'nuevo' ? 'flex' : 'none'}"
         class="alrt a" style="margin-bottom:12px">
      <div class="alrt-dot a"></div>
      <div class="alrt-sub">
        Este producto tiene condición especial — el costo promedio ponderado
        <strong>no aplica</strong>. El costo se mantiene fijo tal como lo ingresas.
      </div>
    </div>

    <div class="g3">
      <div class="fg">
        <label class="lbl">Marca</label>
        <input class="inp" id="pf-brand" type="text" list="pf-brand-list" placeholder="${vterm('brand_example', 'Denso, NGK...')}"
               value="${isEdit ? (p.brand || '') : ''}"/>
        <datalist id="pf-brand-list">${knownBrands.map(brand => `<option value="${brand.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;')}">`).join('')}</datalist>
      </div>
      <div class="fg">
        <label class="lbl">Modelo <span style="font-weight:400;color:var(--muted2);font-size:11px">${vterm('model_hint', '(compatible)')}</span></label>
        <input class="inp" id="pf-model" type="text"
               placeholder="${vterm('model_example', 'T40, DJI-T40, L4508...')}"
               list="pf-model-list"
               value="${isEdit ? (p.model || '') : ''}"/>
        <datalist id="pf-model-list"></datalist>
      </div>
      <div class="fg">
        <label class="lbl">Categoría</label>
        <select class="inp" id="pf-cat">${catOpts}</select>
      </div>
    </div>
    <div class="g2">
      <div class="fg">
        <label class="lbl">Descripción</label>
        <input class="inp" id="pf-desc" type="text" placeholder="Descripción opcional"
               value="${isEdit ? (p.description||'') : ''}"/>
      </div>
      <div class="fg">
        <label class="lbl">Unidad</label>
        <select class="inp" id="pf-unit">
          ${['und','par','kit','set','gal','litro','metro','caja','rollo'].map(u =>
            `<option value="${u}" ${isEdit && p.unit === u ? 'selected':''}>${u}</option>`
          ).join('')}
        </select>
      </div>
    </div>

    <hr style="margin:12px 0;border:none;border-top:1px solid var(--line)"/>
      <div style="font-weight:700;font-size:12px;margin-bottom:10px">Precios</div>
      <div class="g3">
        ${equipmentWizard ? '' : costField}
        <div class="fg">
          <label class="lbl">Precio Detalle Final *</label>
          <input class="inp" id="pf-price" type="number" min="0" placeholder="0"
                 value="${isEdit ? p.price : ''}" data-original="${isEdit ? p.price : ''}"
                 oninput="pfCalcMargen()"/>
        </div>
        <div class="fg">
          <label class="lbl">Precio Mayorista Final</label>
          <input class="inp" id="pf-wholesale" type="number" min="0" placeholder="0"
                 value="${isEdit ? p.wholesale : ''}" data-original="${isEdit ? p.wholesale : ''}"
                 oninput="pfCalcMargen()"/>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:10px;margin:0 0 10px;
                  padding:10px 12px;background:var(--surface2);border:1px solid var(--line);
                  border-radius:8px">
        <input type="checkbox" id="pf-taxable" style="width:16px;height:16px"
               ${(isEdit ? p.taxable !== 0 : true) ? 'checked' : ''}
               onchange="pfToggleTax();pfCalcMargen()"/>
        <span style="font-size:12px;font-weight:700">ITBIS</span>
        <input class="inp" id="pf-tax-pct" type="number" min="0" max="100" step="0.01"
               value="${isEdit ? (p.tax_pct ?? 18) : 18}"
               style="width:86px;padding:4px 7px;font-size:12px;text-align:right"
               oninput="pfCalcMargen()"/>
        <span style="font-size:11px;color:var(--muted2)">incluido en el precio final</span>
      </div>
      <div id="pf-margen" style="font-size:11px;color:var(--muted);margin-top:-6px;margin-bottom:10px"></div>
      <div id="pf-price-change-preview" style="font-size:11px;color:var(--muted);margin-top:-4px;margin-bottom:10px"></div>

    <hr style="margin:12px 0;border:none;border-top:1px solid var(--line)"/>
    ${equipmentWizard ? `</div></div><div id="pf-equipment-step-2" style="display:none">${conditionField}${costField}` : ''}
    ${window._vertical?.serialized && !options.accessory ? `${equipmentWizard ? '<input type="checkbox" id="pf-serialized" checked hidden>' : `<label style="display:flex;align-items:center;gap:9px;padding:10px 12px;background:var(--surface2);border:1px solid var(--line);border-radius:8px;margin-bottom:10px;cursor:pointer">
      <input type="checkbox" id="pf-serialized" ${isSerialized ? 'checked' : ''} onchange="pfSerializedToggle()" style="width:16px;height:16px">
      <span><strong>Controlar cada unidad por IMEI/serial</strong><br><small style="color:var(--muted2)">Actívalo para celulares y equipos; déjalo apagado para accesorios y repuestos.</small></span>
    </label>`}
    <div id="pf-serial-fields" style="display:${isSerialized ? 'block' : 'none'}">
      <div style="font-weight:700;font-size:12px;margin-bottom:6px">Equipos (IMEI)</div>
      <div style="font-size:11px;color:var(--muted2);margin-bottom:10px">El stock se lleva por equipos. Registra el primero aquí; agrega más luego con el botón “Equipos”.</div>
      ${isEdit ? '' : `<div class="g3">
        <div class="fg"><label class="lbl">IMEI / Serial del primer equipo *</label><input class="inp" id="pf-imei" type="text" placeholder="356000000000000" data-uppercase="off" autocomplete="off"/></div>
        <div class="fg"><label class="lbl">Capacidad</label><input class="inp" id="pf-capacity" type="text" placeholder="128GB" data-uppercase="off"/></div>
        <div class="fg"><label class="lbl">Color</label><input class="inp" id="pf-color-eq" type="text" placeholder="Negro" data-uppercase="off"/></div>
      </div><div class="g3"><div class="fg"><label class="lbl">Condición batería (%)</label><input class="inp" id="pf-battery-health" type="number" min="0" max="100" placeholder="86"></div><div class="fg"><label class="lbl">Capacidad batería (mAh)</label><input class="inp" id="pf-battery-mah" type="number" min="0" max="100000" placeholder="3279"></div><div class="fg"><label class="lbl">Descripción para factura</label><input class="inp" id="pf-sale-description" placeholder="Estado del equipo usado"></div></div>`}
    </div>` : ''}
    <div id="pf-stock-fields" style="display:${window._vertical?.serialized && isSerialized ? 'none' : 'block'}">
      <div style="font-weight:700;font-size:12px;margin-bottom:10px">Stock</div>
      <div class="g2">
      <div class="fg">
        <label class="lbl">Stock actual ${isEdit ? '(usa Ajuste para cambiar)' : '*'}</label>
        <input class="inp" id="pf-stock" type="number" min="0" placeholder="0"
               value="${isEdit ? p.stock : ''}" ${isEdit ? 'readonly style="opacity:0.6"' : ''}/>
      </div>
      <div class="fg">
        <label class="lbl">Stock mínimo (alerta)</label>
        <input class="inp" id="pf-min" type="number" min="0" placeholder="5"
               value="${stockMin}"/>
      </div>
      </div>
    </div>

    ${equipmentWizard ? '</div>' : ''}
    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      ${equipmentWizard ? `<button class="btn btn-out" id="pf-entry-back" style="display:none" onclick="pfEquipmentStep(1)">Atrás</button>
        <button class="btn btn-dark" id="pf-entry-next" onclick="pfNextEquipmentStep()">Siguiente: IMEI y datos</button>
        <button class="btn btn-dark" id="pf-entry-save" style="display:none" onclick="guardarProducto(null)">Ingresar equipo</button>` : `      <button class="btn btn-dark" onclick="guardarProducto(${isEdit ? p.id : 'null'})">
        ${svg('check')} ${isEdit ? 'Guardar cambios' : 'Registrar producto'}
      </button>`}

    </div>
  `, 'modal-lg inv-mobile-modal');

    setTimeout(() => { pfToggleTax(); pfCalcMargen(); }, 0);
  }

function pfChooseExistingEquipment() {
  const fields = document.getElementById('pf-new-model-fields');
  if (fields) fields.style.display = document.getElementById('pf-existing-model')?.value === 'new' ? 'block' : 'none';
}

function pfEquipmentStep(step) {
  const first = document.getElementById('pf-equipment-step-1');
  const second = document.getElementById('pf-equipment-step-2');
  if (!first || !second) return;
  first.style.display = step === 1 ? 'block' : 'none';
  second.style.display = step === 2 ? 'block' : 'none';
  document.getElementById('pf-entry-next').style.display = step === 1 ? '' : 'none';
  document.getElementById('pf-entry-back').style.display = step === 2 ? '' : 'none';
  document.getElementById('pf-entry-save').style.display = step === 2 ? '' : 'none';
  document.getElementById('pf-entry-progress').textContent = step === 1 ? 'Paso 1 de 2 · Equipo' : 'Paso 2 de 2 · IMEI y datos';
  document.getElementById(step === 1 ? 'pf-existing-model' : 'pf-imei')?.focus();
}

function pfNextEquipmentStep() {
  const selected = document.getElementById('pf-existing-model')?.value || '';
  if (!selected) { toast('Selecciona el equipo o elige crear uno nuevo', 'err'); return; }
  if (selected === 'accessory') { openProductoModal(null, { accessory:true }); return; }
  if (selected !== 'new') {
    const product = DB.products.find(row => Number(row.id) === Number(selected));
    if (product) window.abrirRegistroEquipos(product);
    return;
  }
  const nameInput = document.getElementById('pf-name');
  const name = nameInput?.value.trim() || [document.getElementById('pf-brand')?.value.trim(), document.getElementById('pf-model')?.value.trim()].filter(Boolean).join(' ');
  if (!name) { toast('Escribe el nombre del equipo', 'err'); nameInput?.focus(); return; }
  if (nameInput) nameInput.value = name;
  if (!document.getElementById('pf-code')?.value.trim()) pfAutoCode(name);
  if (!(Number(document.getElementById('pf-price')?.value) > 0)) { toast('Indica un precio de venta mayor a cero', 'err'); document.getElementById('pf-price')?.focus(); return; }
  pfEquipmentStep(2);
}

function pfToggleTax() {
  const checked = !!document.getElementById('pf-taxable')?.checked;
  const pctEl = document.getElementById('pf-tax-pct');
  if (!pctEl) return;
  pctEl.disabled = !checked;
  pctEl.style.opacity = checked ? '1' : '.55';
}

function pfSerializedToggle() {
  const on = !!document.getElementById('pf-serialized')?.checked;
  const serial = document.getElementById('pf-serial-fields');
  const stock = document.getElementById('pf-stock-fields');
  if (serial) serial.style.display = on ? 'block' : 'none';
  if (stock) stock.style.display = on ? 'none' : 'block';
}

function pfCalcMargen() {
  const costEl = document.getElementById('pf-cost');
  const priceEl = document.getElementById('pf-price');
  const wholesaleEl = document.getElementById('pf-wholesale');
  const cost  = parseFloat(costEl?.value)  || 0;
  const price = parseFloat(priceEl?.value) || 0;
  const taxable = !!document.getElementById('pf-taxable')?.checked;
  const taxPct = taxable ? (parseFloat(document.getElementById('pf-tax-pct')?.value) || 18) : 0;
  const netPrice = taxable && taxPct > 0 ? price / (1 + (taxPct / 100)) : price;
  const el    = document.getElementById('pf-margen');
  if (!el) return;
  if (netPrice > 0 && cost > 0) {
    const margen = ((netPrice - cost) / netPrice * 100).toFixed(1);
    const ganancia = netPrice - cost;
    const taxText = taxable && taxPct > 0 ? ` · Neto sin ITBIS: ${fmt(netPrice)}` : '';
    el.textContent = `Margen: ${margen}% · Ganancia por unidad: ${fmt(ganancia)}${taxText}`;
    el.style.color = margen >= 20 ? 'var(--green)' : 'var(--amber)';
  } else {
    el.textContent = '';
  }

  const prev = document.getElementById('pf-price-change-preview');
  if (!prev) return;
  const originalCost = parseFloat(costEl?.dataset?.original);
  const originalPrice = parseFloat(priceEl?.dataset?.original);
  const originalWholesale = parseFloat(wholesaleEl?.dataset?.original);
  const wholesale = parseFloat(wholesaleEl?.value) || price;
  const changes = [];
  const addChange = (label, oldVal, newVal) => {
    if (!Number.isFinite(oldVal)) return;
    const delta = Math.round((newVal - oldVal) * 100) / 100;
    if (Math.abs(delta) < 0.005) return;
    changes.push(`${label}: ${fmt(oldVal)} → ${fmt(newVal)} (${delta > 0 ? '+' : '-'}${fmt(Math.abs(delta))})`);
  };
  addChange('Costo', originalCost, cost);
  addChange('Detalle', originalPrice, price);
  addChange('Mayorista', originalWholesale, wholesale);
  prev.textContent = changes.length
    ? `Se registrará historial: ${changes.join(' · ')}`
    : '';
}

// Generar código automático a partir del nombre
// Ejemplo: "Filtro Aceite Toyota" → "FIL-ACE-001"
// Compatible con lectores de código de barras (texto limpio)
function pfAutoCode(nombre) {
  const codeEl = document.getElementById('pf-code');
  if (!codeEl || codeEl.dataset.manual === '1') return;

  if (!nombre || nombre.trim().length < 2) {
    codeEl.value = '';
    return;
  }

  // Tomar las primeras 3 letras de cada palabra significativa
  const stopWords = ['de','la','el','los','las','del','un','una','y','e','o'];
  const words = nombre.trim().split(/\s+/)
    .filter(w => w.length > 1 && !stopWords.includes(w.toLowerCase()));

  let prefix = '';
  if (words.length >= 2) {
    prefix = words.slice(0, 2).map(w => w.slice(0, 3).toUpperCase()).join('-');
  } else {
    prefix = words[0].slice(0, 6).toUpperCase();
  }

  // Buscar el próximo número disponible
  const existing = DB.products
    .map(p => p.code)
    .filter(c => c.startsWith(prefix));

  let num = 1;
  while (existing.includes(`${prefix}-${String(num).padStart(3,'0')}`)) {
    num++;
  }

  codeEl.value = `${prefix}-${String(num).padStart(3,'0')}`;
}

// Marcar el código como manual si el usuario lo escribe
document.addEventListener('input', e => {
  if (e.target?.id === 'pf-code') {
    e.target.dataset.manual = '1';
  }
});

// Genera el próximo código de barras NUMÉRICO libre.
// Numérico = barras gruesas y legibles por el lector; el alfanumérico (código
// interno tipo "BIC-BO2-001") salía denso y el escáner no lo leía. El prefijo 2
// es el rango de uso interno de EAN, así no colisiona con EAN/UPC reales del
// proveedor. Toma el mayor numérico existente + 1 para no repetir.
function _pfNextNumericBarcode() {
  const BASE = 200000000000; // 12 dígitos, prefijo 2 (uso interno)
  let max = BASE;
  (typeof DB !== 'undefined' ? (DB.products || []) : []).forEach(p => {
    const b = String(p.barcode || '').trim();
    if (/^\d{6,13}$/.test(b)) {
      const n = Number(b);
      if (Number.isFinite(n) && n > max) max = n;
    }
  });
  return String(max + 1);
}

// Rellena el campo de código de barras con uno numérico escaneable.
function pfAutoBarcode() {
  const el = document.getElementById('pf-barcode');
  if (!el) return;
  el.value = _pfNextNumericBarcode();
}

async function pfConditionChange() {
  const val   = document.getElementById('pf-condition')?.value;
  const alert = document.getElementById('pf-condition-alert');
  if (alert) alert.style.display = val && val !== 'nuevo' ? 'flex' : 'none';
}

async function guardarProducto(id) {
  const firstStep = document.getElementById('pf-equipment-step-1');
  if (!id && firstStep && firstStep.style.display !== 'none') { pfNextEquipmentStep(); return; }
  let name        = document.getElementById('pf-name')?.value?.trim();
  const brand     = document.getElementById('pf-brand')?.value?.trim()     || '';
  const model     = document.getElementById('pf-model')?.value?.trim()     || '';
  if (!name && window._vertical?.serialized) name = [brand, model].filter(Boolean).join(' ');
  if (name && !document.getElementById('pf-code')?.value?.trim()) pfAutoCode(name);
  const code      = document.getElementById('pf-code')?.value?.trim();
  const category  = document.getElementById('pf-cat')?.value               || '';
  const unit      = document.getElementById('pf-unit')?.value              || 'und';
  const desc      = document.getElementById('pf-desc')?.value?.trim()      || '';
  let   barcode    = document.getElementById('pf-barcode')?.value?.trim()   || '';
  const condition  = document.getElementById('pf-condition')?.value || 'nuevo';
  const cost      = parseFloat(document.getElementById('pf-cost')?.value)  || 0;
  const price     = parseFloat(document.getElementById('pf-price')?.value) || 0;
  const wholesale = parseFloat(document.getElementById('pf-wholesale')?.value) || price;
  const taxable   = document.getElementById('pf-taxable')?.checked ? 1 : 0;
  const tax_pct   = taxable ? (parseFloat(document.getElementById('pf-tax-pct')?.value) || 18) : 0;
  const serialized = !!(window._vertical?.serialized && document.getElementById('pf-serialized')?.checked);
  const stock     = serialized ? 0 : (parseInt(document.getElementById('pf-stock')?.value) || 0);
  const stock_min = parseInt(document.getElementById('pf-min')?.value)     || 5;

  if (!name)      { toast('El nombre es requerido', 'err');  return; }
  if (!code)      { toast('El código es requerido', 'err');  return; }
  if (price <= 0) { toast('El precio debe ser mayor a 0', 'err'); return; }

  // Sin código de barras ⇒ generamos uno NUMÉRICO (escaneable). Los códigos
  // internos alfanuméricos salían densos en la etiqueta y el lector no los leía.
  if (!barcode) barcode = _pfNextNumericBarcode();
  if (taxable && (tax_pct < 0 || tax_pct > 100)) {
    toast('El ITBIS debe estar entre 0% y 100%', 'err'); return;
  }

  const data = {
    code, barcode, name, brand, model, category, description: desc, unit, cost,
    price, wholesale, taxable, tax_pct, stock, stock_min, condition,
    ...(window._vertical?.serialized ? { serialized: serialized ? 1 : 0 } : {}),
  };

  if (!id && serialized) {
    const imei = document.getElementById('pf-imei')?.value?.trim();
    if (!imei) { toast('Escribe el IMEI o serial del equipo', 'err'); return; }
    data.first_unit = {
      imei, condition, unit_cost:cost,
      capacity:document.getElementById('pf-capacity')?.value?.trim() || '',
      color:document.getElementById('pf-color-eq')?.value?.trim() || '',
      battery_health:document.getElementById('pf-battery-health')?.value || null,
      battery_capacity_mah:document.getElementById('pf-battery-mah')?.value || null,
      sale_description:document.getElementById('pf-sale-description')?.value?.trim() || '',
    };
  }

  let result;
  if (id) {
    result = await window.api.products.update({ id, data, requestUserId: user.id });
  } else {
    result = await window.api.products.create({ data, requestUserId: user.id });
  }

  if (!result.ok) { toast(result.error || 'Error al guardar', 'err'); return; }

  // Modelo y primer equipo se guardaron juntos en el proceso principal.
  closeModal();
  toast(id ? '✓ Producto actualizado' : (data.first_unit ? '✓ Equipo ingresado y disponible para vender' : '✓ Producto registrado'), 'ok');
  applyInventoryMutation({
    productId: id || result.id,
    patch: { ...data, ...(result.product || {}), id: id || result.id, ...(window._vertical?.serialized ? { serialized: serialized ? 1 : 0 } : {}) },
    invalidateHistory: !!result.historyId,
    focus: true,
  });
}

async function eliminarProducto(id) {
  const result = await window.api.products.delete({ id, requestUserId: user.id });
  if (!result.ok) { toast(result.error || 'Error', 'err'); return; }
  toast('Producto inactivado');
  applyInventoryMutation({ productId: id, remove: true });
}

// ══════════════════════════════════════════════
// AJUSTE DE STOCK
// ══════════════════════════════════════════════
let adjType = 'add';

function openAjusteModal(p) {
  openModal(`
    <div class="modal-title">Ajuste de Stock</div>
    <div class="modal-sub">${p.name} · Stock actual: <strong>${p.stock} ${p.unit || 'und'}</strong></div>

    <div class="fg">
      <label class="lbl">Tipo de movimiento *</label>
      <div class="tabs" style="margin-bottom:0">
        <button class="tab on"  id="adj-type-add" onclick="setAdjType('add')">+ Entrada</button>
        <button class="tab"     id="adj-type-sub" onclick="setAdjType('sub')">− Salida / Merma</button>
        <button class="tab"     id="adj-type-set" onclick="setAdjType('set')">= Establecer</button>
      </div>
    </div>

    <div class="fg mt14">
      <label class="lbl">Cantidad *</label>
      <input class="inp" id="adj-qty" type="number" min="0" placeholder="0"
             oninput="calcAdjPreview(${p.stock})"/>
      <div id="adj-preview" style="font-size:12px;color:var(--muted);margin-top:4px"></div>
    </div>

    <div class="fg">
      <label class="lbl">Motivo * <span style="color:var(--muted);font-weight:400">(requerido para auditoría)</span></label>
      <input class="inp" id="adj-note" type="text"
             placeholder="Ej: Conteo físico, compra urgente, merma, producto dañado..."/>
    </div>

    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-dark" id="btn-confirmar-ajuste" onclick="confirmarAjuste(${p.id}, ${p.stock})">
        ${svg('check')} Aplicar Ajuste
      </button>
    </div>
  `, 'inv-mobile-modal');
  adjType = 'add';
}

function setAdjType(type) {
  adjType = type;
  ['add','sub','set'].forEach(t => {
    const btn = document.getElementById(`adj-type-${t}`);
    if (btn) btn.className = `tab ${t === type ? 'on' : ''}`;
  });
}

function calcAdjPreview(current) {
  const qty     = parseInt(document.getElementById('adj-qty')?.value) || 0;
  const preview = document.getElementById('adj-preview');
  if (!preview) return;
  let result;
  if (adjType === 'add') result = current + qty;
  if (adjType === 'sub') result = Math.max(0, current - qty);
  if (adjType === 'set') result = qty;
  preview.textContent = `Stock resultante: ${current} → ${result}`;
  preview.style.color = result <= 0 ? 'var(--red)' : result < 5 ? 'var(--amber)' : 'var(--green)';
}

async function confirmarAjuste(id, currentStock) {
  const btn = document.getElementById('btn-confirmar-ajuste');
  if (btn?.disabled) return; // evita doble clic

  const qty  = parseInt(document.getElementById('adj-qty')?.value) || 0;
  const note = document.getElementById('adj-note')?.value?.trim()  || '';

  if (qty <= 0 && adjType !== 'set') {
    toast('Ingresa una cantidad válida', 'err'); return;
  }
  if (!note) { toast('El motivo es requerido — queda registrado en auditoría', 'err'); return; }

  if (btn) btn.disabled = true;

  let delta, type;
  if (adjType === 'add') { delta = qty;                          type = 'entrada'; }
  if (adjType === 'sub') { delta = -Math.min(qty, currentStock); type = 'ajuste';  }
  if (adjType === 'set') { delta = qty - currentStock;           type = 'ajuste';  }

  const result = await window.api.products.adjustStock({
    id, qty: delta, type, reason: note, requestUserId: user.id,
  });

  if (!result.ok) {
    if (btn) btn.disabled = false;
    toast(result.error || 'Error al ajustar', 'err'); return;
  }

  closeModal();
  toast(`✓ Stock ajustado: ${result.before} → ${result.after}`);
  applyInventoryMutation({ productId: id, patch: { stock: result.after } });
}

// ══════════════════════════════════════════════
// MOVER PRODUCTOS A CATEGORÍA EN MASA
// ══════════════════════════════════════════════
let _moverSeleccion = new Set(); // IDs de productos seleccionados

function openMoverCategoriaModal() {
  const prods = DB.products.slice().sort((a, b) => a.name.localeCompare(b.name));
  if (!prods.length) { toast('No hay productos en inventario', 'w'); return; }

  _moverSeleccion = new Set();

  const catOpts = CATS.map(c => `<option value="${c}">${c}</option>`).join('');

  openModal(`
    <div class="modal-title">Mover a Categoría</div>
    <div class="modal-sub">Selecciona productos y asígnalos a una categoría</div>

    <div style="display:flex;gap:8px;margin-bottom:10px;align-items:flex-end;flex-wrap:wrap">
      <div class="fg" style="flex:1;min-width:160px;margin-bottom:0">
        <label class="lbl">Categoría destino *</label>
        <select class="inp" id="mcat-dest">${catOpts}</select>
      </div>
      <div class="inp-ic" style="flex:1;min-width:160px">
        <div class="ic" style="color:var(--muted2)">🔍</div>
        <input class="inp" id="mcat-buscar" type="text"
               placeholder="Buscar por nombre o código..."
               oninput="moverFiltrarTabla()"/>
      </div>
    </div>

    <div style="display:flex;gap:6px;margin-bottom:8px;align-items:center;flex-wrap:wrap">
      <button class="btn btn-out btn-sm" onclick="moverSeleccionarTodos()">Todos</button>
      <button class="btn btn-out btn-sm" onclick="moverDeseleccionarTodos()">Ninguno</button>
      <button class="btn btn-out btn-sm" onclick="moverSeleccionarSinCategoria()">Sin categoría</button>
      <span id="mcat-contador"
            style="margin-left:auto;font-size:12px;color:var(--muted2)">
        Ningún producto seleccionado
      </span>
    </div>

    <div style="border:1px solid var(--line);border-radius:8px;overflow:hidden">
      <div style="overflow-y:auto;max-height:320px">
        <table style="width:100%;border-collapse:collapse">
          <thead>
            <tr style="background:var(--surface2)">
              <th style="width:36px;padding:8px;border-bottom:1px solid var(--line)"></th>
              <th style="padding:8px 6px;border-bottom:1px solid var(--line);text-align:left;font-size:11px;font-weight:600;white-space:nowrap">Código</th>
              <th style="padding:8px 6px;border-bottom:1px solid var(--line);text-align:left;font-size:11px;font-weight:600">Producto</th>
              <th style="padding:8px 6px;border-bottom:1px solid var(--line);text-align:left;font-size:11px;font-weight:600;white-space:nowrap">Categoría actual</th>
            </tr>
          </thead>
          <tbody id="mcat-tbody"></tbody>
        </table>
      </div>
    </div>

    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-dark" onclick="confirmarMoverCategoria()">
        ✓ Aplicar cambio
      </button>
    </div>
  `, 'modal-xl inv-mobile-modal');

  // Renderizar filas después de que el DOM exista
  setTimeout(() => moverFiltrarTabla(), 10);
}

function moverToggleRow(id) {
  if (_moverSeleccion.has(id)) {
    _moverSeleccion.delete(id);
  } else {
    _moverSeleccion.add(id);
  }
  // Re-renderizar solo la fila afectada
  const row = document.getElementById(`mcat-row-${id}`);
  const chk = document.getElementById(`mcat-chk-${id}`);
  const sel = _moverSeleccion.has(id);
  if (row) row.style.background = sel ? 'var(--green-bg)' : '';
  if (chk) chk.checked = sel;
  _moverActualizarContador();
}

function moverSeleccionarTodos() {
  // Seleccionar todos los que están visibles en la tabla filtrada
  const tbody = document.getElementById('mcat-tbody');
  if (tbody) {
    tbody.querySelectorAll('tr[id^="mcat-row-"]').forEach(tr => {
      const id = parseInt(tr.id.replace('mcat-row-', ''));
      if (id) _moverSeleccion.add(id);
    });
  }
  moverFiltrarTabla();
  _moverActualizarContador();
}

function moverDeseleccionarTodos() {
  _moverSeleccion.clear();
  moverFiltrarTabla();
  _moverActualizarContador();
}

function moverFiltrarTabla() {
  const qNorm = searchNorm(document.getElementById('mcat-buscar')?.value || '');
  const tbody = document.getElementById('mcat-tbody');
  if (!tbody) return;

  const prods = DB.products.slice().sort((a, b) => a.name.localeCompare(b.name));
  const filtrados = qNorm
    ? prods.filter(p =>
        matchText(p.name, qNorm) ||
        matchText(p.code, qNorm) ||
        matchText(p.brand, qNorm)
      )
    : prods;

  tbody.innerHTML = filtrados.map(p => {
    const sel = _moverSeleccion.has(p.id);
    return `<tr id="mcat-row-${p.id}" style="cursor:pointer;background:${sel ? 'var(--green-bg)' : ''}"
                onclick="moverToggleRow(${p.id})">
      <td style="width:36px;text-align:center;padding:6px">
        <input type="checkbox" id="mcat-chk-${p.id}"
               style="width:15px;height:15px;cursor:pointer"
               ${sel ? 'checked' : ''}
               onclick="event.stopPropagation();moverToggleRow(${p.id})"/>
      </td>
      <td style="padding:6px;font-size:11px;color:var(--muted);font-family:monospace;white-space:nowrap">${p.code}</td>
      <td style="padding:6px">
        <div style="font-weight:500;font-size:13px">${p.name}</div>
        ${p.brand ? `<div style="font-size:11px;color:var(--muted2)">${p.brand}</div>` : ''}
      </td>
      <td style="padding:6px">
        <span class="badge n" style="font-size:11px">${p.category || '—'}</span>
      </td>
    </tr>`;
  }).join('');

  if (!filtrados.length) {
    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:20px;color:var(--muted2)">
      Sin resultados para "${q}"</td></tr>`;
  }
}

function moverSeleccionarSinCategoria() {
  DB.products.forEach(p => {
    if (!p.category || !p.category.trim()) {
      _moverSeleccion.add(p.id);
    }
  });
  moverFiltrarTabla();
  _moverActualizarContador();
}

function _moverActualizarContador() {
  const el = document.getElementById('mcat-contador');
  if (el) {
    const n = _moverSeleccion.size;
    el.textContent = n === 0
      ? 'Ningún producto seleccionado'
      : `${n} producto${n !== 1 ? 's' : ''} seleccionado${n !== 1 ? 's' : ''}`;
    el.style.color = n > 0 ? 'var(--green)' : 'var(--muted2)';
  }
}

async function confirmarMoverCategoria() {
  const destCat = document.getElementById('mcat-dest')?.value?.trim();
  if (!destCat)               { toast('Selecciona una categoría destino', 'err'); return; }
  if (_moverSeleccion.size === 0) { toast('Selecciona al menos un producto', 'err'); return; }

  const ids    = Array.from(_moverSeleccion);
  let ok = 0;
  let fail = 0;

  for (const id of ids) {
    const p = DB.products.find(x => x.id === id);
    if (!p) continue;
    const result = await window.api.products.update({
      id,
      data: { ...p, category: destCat },
      requestUserId: user.id,
    });
    if (result.ok) ok++;
    else fail++;
  }

  closeModal();

  if (fail === 0) {
    toast(`✓ ${ok} producto${ok !== 1 ? 's' : ''} movido${ok !== 1 ? 's' : ''} a "${destCat}"`);
  } else {
    toast(`${ok} movidos, ${fail} con error`, 'w');
  }
  ids.forEach(id => patchInvProductLocal(id, { category: destCat }));
  renderInvCurrentView();
  refreshInventoryDataDeferred();
}

// ══════════════════════════════════════════════
// EXPORTAR INVENTARIO PDF
// ══════════════════════════════════════════════
function exportInventarioPDF() {
  const isAdmin  = user?.role === 'admin' || user?.role === 'superadmin' ||
    Number(user?.can_manage_inventory) === 1;
  const rows = DB.products.map(p => {
    const stockMin = p.stock_min || 5;
    const stock    = invProductStock(p);
    const cost     = invProductCost(p);
    const value    = invProductValue(p);
    const isLow    = stock > 0 && stock <= stockMin;
    const isOut    = stock === 0;
    return `
      <tr style="${isOut ? 'background:#fef2f2' : isLow ? 'background:#fffbeb' : ''}">
        <td style="font-family:monospace;font-size:11px">${_esc(p.code)}</td>
        <td>${_esc(p.name)}<br><span style="font-size:10px;color:#9ca3af">${_esc(p.brand)}</span></td>
        <td>${_esc(p.category) || '&#8212;'}</td>
        <td style="text-align:center;font-weight:700;
            color:${isOut ? '#DC2626' : isLow ? '#D97706' : '#16A34A'}">
          ${stock} ${p.unit||'und'}
        </td>
        <td style="text-align:center;color:#6b7280">${p.stock_min||5}</td>
        <td style="text-align:right">RD$${p.price.toLocaleString('es-DO')}</td>
        ${isAdmin ? `
          <td style="text-align:right;color:#6b7280">RD$${cost.toLocaleString('es-DO')}</td>
          <td style="text-align:right;font-weight:600">
            RD$${value.toLocaleString('es-DO')}
          </td>` : '<td colspan="2"></td>'}
      </tr>`;
  }).join('');

  const totalVal = DB.products.reduce((a, p) => a + invProductValue(p), 0);
  const lowCount = DB.products.filter(p => invProductStock(p) > 0 && invProductStock(p) <= (p.stock_min||5)).length;
  const outCount = DB.products.filter(p => invProductStock(p) === 0).length;

  const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"/>
<title>Inventario</title>
<style>
  body{font-family:Arial,sans-serif;font-size:12px;color:#111;padding:20px}
  h2{margin-bottom:2px}
  .sub{color:#666;margin-bottom:4px;font-size:11px}
  .stats{display:flex;gap:24px;margin-bottom:16px;padding:10px;
         background:#f9fafb;border-radius:6px;font-size:12px}
  .stat strong{display:block;font-size:16px}
  table{width:100%;border-collapse:collapse}
  th{background:#f3f4f6;padding:7px 10px;text-align:left;
     font-size:10px;text-transform:uppercase;letter-spacing:.05em}
  td{padding:7px 10px;border-bottom:1px solid #e5e7eb;vertical-align:middle}
  .total{font-weight:700;font-size:13px;margin-top:8px;text-align:right;
         padding:8px;background:#f0fdf4;border-radius:4px}
  .foot{margin-top:14px;font-size:10px;color:#9ca3af}
  .no-print{margin-bottom:12px;text-align:right}
  @media print{.no-print{display:none}}
</style></head><body>
  <div class="no-print">
    <button onclick="window.print()"
      style="background:#0D0F12;color:#fff;border:none;padding:8px 16px;
             border-radius:6px;font-size:12px;cursor:pointer">
      Imprimir / Guardar PDF
    </button>
  </div>
  <h2>Inventario &#8212; ${_esc(CFG.biz)}</h2>
  <div class="sub">Generado el ${fdate(today())} a las ${nowt()}</div>
  <div class="stats">
    <div class="stat"><strong>${DB.products.length}</strong>Productos</div>
    ${isAdmin ? `<div class="stat"><strong style="color:#16a34a">RD$${totalVal.toLocaleString('es-DO')}</strong>Valor total</div>` : ''}
    <div class="stat"><strong style="color:#d97706">${lowCount}</strong>Stock bajo</div>
    <div class="stat"><strong style="color:#dc2626">${outCount}</strong>Sin stock</div>
  </div>
  <table>
    <thead><tr>
      <th>C&#243;digo</th><th>Producto</th><th>Categor&#237;a</th>
      <th style="text-align:center">Stock</th>
      <th style="text-align:center">M&#237;n</th>
      <th style="text-align:right">Precio</th>
      ${isAdmin ? '<th style="text-align:right">Costo</th><th style="text-align:right">Valor</th>' : ''}
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>
  ${isAdmin ? `<div class="total">Valor total de inventario: RD$${totalVal.toLocaleString('es-DO')}</div>` : ''}
  <div class="foot">${_esc(CFG.biz)} &#183; ${_esc(CFG.phone)} &#183; ${_esc(CFG.addr)}</div>
</body></html>`;

  printHTML(html, 'inventario');
}
