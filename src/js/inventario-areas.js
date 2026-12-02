'use strict';

// Navegación por áreas del inventario TECH (Resumen, Dispositivos, Accesorios e insumos, Servicios,
// Movimientos, Reposición, Auditoría, Inteligencia), encabezado compacto y las páginas de
// Movimientos y Auditoría. Cada área reutiliza lo que ya existe (tabla, taller, conteo, paneles):
// aquí solo se navega y se presenta; nada se duplica.
(function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const userId = () => (window._currentUser || JSON.parse(sessionStorage.getItem('vp_user') || 'null'))?.id;
  const AREAS = [
    { key: 'resumen', label: 'Resumen' }, { key: 'dispositivos', label: 'Dispositivos' }, { key: 'accesorios', label: 'Accesorios e insumos' }, { key: 'servicios', label: 'Servicios' },
    { key: 'movimientos', label: 'Movimientos' }, { key: 'reposicion', label: 'Reposición' }, { key: 'auditoria', label: 'Auditoría' }, { key: 'inteligencia', label: 'Inteligencia' },
  ];
  // invTab / invPage pertenecen a inventario.js (variables globales de script).
  const getTab = () => (typeof invTab !== 'undefined' ? invTab : 'todos');
  const setTab = value => { if (typeof invTab !== 'undefined') invTab = value; if (typeof invPage !== 'undefined') invPage = 1; };
  const L = { movimientos: { search: '', types: [], from: '', to: '', sort: { key: 'date', dir: 'desc' }, page: 1, pageSize: 50, data: null }, auditoria: { search: '', actions: [], from: '', to: '', sort: { key: 'date', dir: 'desc' }, page: 1, pageSize: 50, data: null } };

  function activeArea() {
    const tab = getTab();
    if (['movimientos', 'reposicion', 'inteligencia'].includes(tab)) return tab;
    if (tab === 'auditoria' || tab === 'conteo') return 'auditoria';
    if (tab === 'avanzada') return window.__invArea === 'accesorios' ? 'accesorios' : 'dispositivos';
    return 'resumen';
  }

  function repaintNav() {
    const nav = document.getElementById('inv-areas'); if (!nav) return;
    const area = activeArea();
    nav.querySelectorAll('[data-area]').forEach(btn => { const on = btn.dataset.area === area; btn.classList.toggle('on', on); btn.setAttribute('aria-selected', String(on)); });
    // Las pestañas clásicas (Todos, Stock bajo…) solo tienen sentido dentro de Resumen.
    const legacy = document.getElementById('inv-tabs')?.parentElement; if (legacy) legacy.style.display = area === 'resumen' ? 'flex' : 'none';
  }

  window.invRepaintAreas = repaintNav;

  function selectArea(key) {
    if (key === 'servicios') {
      if (typeof routeTo === 'function' && window._vertical?.modules?.service_orders) routeTo('servicio');
      else if (typeof toast === 'function') toast('El servicio técnico no está habilitado en este negocio', 'err');
      return;
    }
    if (key === 'resumen') setTab('todos');
    else if (key === 'dispositivos') { window.__invArea = 'dispositivos'; window.__smartPreset = { view: 'equipos' }; setTab('avanzada'); }
    else if (key === 'accesorios') { window.__invArea = 'accesorios'; window.__smartPreset = { view: 'productos', filters: { type: 'cantidad' } }; setTab('avanzada'); }
    else setTab(key);
    repaintNav(); if (typeof renderInvTable === 'function') renderInvTable();
  }
  window.openSmartInventory = preset => { window.__invArea = preset?.filters?.type === 'cantidad' ? 'accesorios' : 'dispositivos'; window.__smartPreset = preset || null; setTab('avanzada'); repaintNav(); if (typeof renderInvTable === 'function') renderInvTable(); };

  window.invAreaNav = function invAreaNav(h) {
    const area = activeArea();
    return h('div', { class: 'tabs', id: 'inv-areas', role: 'tablist', 'aria-label': 'Áreas del inventario', style: { marginBottom: '12px', width: '100%', flexWrap: 'wrap' } },
      ...AREAS.map(a => h('button', { type: 'button', role: 'tab', 'aria-selected': String(a.key === area), class: `tab ${a.key === area ? 'on' : ''}`, 'data-area': a.key, onclick: () => selectArea(a.key) }, a.label)));
  };

  // Encabezado compacto: acciones principales a la vista y el resto agrupado en «Más operaciones».
  window.invTechHeaderActions = function invTechHeaderActions(h) {
    const call = (name, ...args) => () => { if (typeof window[name] === 'function') window[name](...args); else if (typeof globalThis[name] === 'function') globalThis[name](...args); };
    const isAdmin = ['admin', 'superadmin'].includes(window._currentUser?.role);
    const menuItem = (label, fn) => h('button', { type: 'button', class: 'btn btn-ghost btn-sm', style: { justifyContent: 'flex-start', width: '100%', textAlign: 'left' }, onclick: e => { e.currentTarget.closest('details')?.removeAttribute('open'); fn(); } }, label);
    const search = h('input', { class: 'inp', type: 'search', id: 'inv-quick-search', 'aria-label': 'Búsqueda rápida', placeholder: 'Buscar IMEI, serial o producto…', style: { width: '220px' },
      onkeydown: e => { if (e.key !== 'Enter') return; const q = e.target.value.trim(); if (!q) return; if (typeof window.isUnitQr === 'function' && window.isUnitQr(q)) { window.openUnitFromQr(q); return; } window.openSmartInventory({ view: /^\d{8,}$/.test(q.replace(/\s/g, '')) ? 'equipos' : 'productos', search: q }); } });
    const branchBadge = h('span', { class: 'badge n', id: 'inv-branch-badge', style: { display: 'none' } });
    const alerts = h('button', { type: 'button', class: 'btn btn-out btn-sm', id: 'inv-alerts-btn', onclick: () => window.openInventoryRecommendations?.() }, 'Alertas');
    const items = [
      ['Buscar IMEI', call('openBuscarImeiModal')], ['Descripciones guardadas', call('openTechDescriptionTemplates')], ['Entrada de mercancía', call('openEntradaMercanciaModal')],
      ['Mover categoría', call('openMoverCategoriaModal')], ['Exportar PDF', call('exportInventarioPDF')], ['Exportar Excel', () => { if (typeof guardarDocumentoExcel === 'function') guardarDocumentoExcel(globalThis.exportInventarioPDF, 'Inventario', 'Inventario'); }],
      ['Reservas de equipos', () => window.openReservationsList?.()], ['Importar equipos (Excel/CSV)', () => window.openUnitImport?.()], ['Recomendaciones', () => window.openInventoryRecommendations?.()], ...(isAdmin ? [['Sucursales y traslados', () => window.openInvBranchPanel?.()]] : []),
    ];
    // Estado de la terminal y alertas (asíncronos: no bloquean el encabezado).
    setTimeout(() => {
      window.api?.inventoryBranch?.current?.({ requestUserId: userId() }).then(res => {
        const badge = document.getElementById('inv-branch-badge'); if (!badge || !res?.ok || !res.data.active) return;
        badge.style.display = ''; badge.className = `badge ${res.data.branchName ? 'g' : 'r'}`; badge.textContent = res.data.branchName ? `Sucursal: ${res.data.branchName}` : 'Terminal sin sucursal';
        if (!res.data.branchName) badge.title = res.data.warning || '';
      }).catch(() => {});
      window.api?.inventoryRecs?.list?.({ requestUserId: userId(), status: 'abierta', refresh: false }).then(res => {
        const btn = document.getElementById('inv-alerts-btn'); if (!btn || !res?.ok) return; const c = res.data.counts || {}; const n = (c.high || 0) + (c.medium || 0) + (c.low || 0);
        btn.textContent = n ? `Alertas (${n})` : 'Alertas'; if (c.high) btn.style.color = 'var(--red)';
      }).catch(() => {});
    }, 0);
    return [search, branchBadge, alerts,
      h('details', { style: { position: 'relative' } }, h('summary', { class: 'btn btn-out btn-sm', style: { listStyle: 'none' } }, 'Más operaciones'),
        h('div', { class: 'card', style: { position: 'absolute', right: 0, zIndex: 30, padding: '6px', minWidth: '220px', display: 'grid', gap: '2px' } }, ...items.map(([label, fn]) => menuItem(label, fn)))),
      h('button', { type: 'button', class: 'btn btn-out btn-sm', onclick: () => { if (typeof openProductoModal === 'function') openProductoModal(null, { accessory: true }); } }, 'Accesorio o insumo'),
      h('button', { type: 'button', class: 'btn btn-dark', onclick: () => { if (typeof openProductoModal === 'function') openProductoModal(); } }, (typeof vterm === 'function' ? vterm('new_product', 'Ingresar dispositivo') : 'Ingresar dispositivo'))];
  };

  // ── Movimientos y Auditoría ───────────────────────────────────────────────
  const dt = v => (v ? esc(String(v).slice(0, 16)) : '—');
  async function loadLedger(kind, wrap) {
    const s = L[kind];
    const params = { kind, search: s.search, filters: { ...(kind === 'movimientos' ? { types: s.types } : { actions: s.actions }), from: s.from || null, to: s.to || null }, sort: s.sort, page: s.page, pageSize: s.pageSize };
    const res = await window.api.inventoryLedger.query({ requestUserId: userId(), params }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { wrap.innerHTML = `<div class="alrt r"><div class="alrt-dot r"></div><div class="alrt-sub">${esc(res?.error || 'No se pudo consultar')}</div></div>`; return; }
    s.data = res.data; s.page = res.data.page; paintLedger(kind, wrap);
  }

  function paintLedger(kind, wrap) {
    const s = L[kind]; const d = s.data; const isMov = kind === 'movimientos';
    const options = (isMov ? d.meta.types : d.meta.actions).map(o => `<option value="${esc(o.key)}" ${(isMov ? s.types : s.actions)[0] === o.key ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
    const arrow = key => (s.sort.key === key ? (s.sort.dir === 'asc' ? ' ▲' : ' ▼') : '');
    const th = (key, label) => `<th style="text-align:left;padding:6px;font-weight:700;font-size:12px;text-transform:none;letter-spacing:0;white-space:nowrap"><button type="button" class="btn btn-ghost btn-sm" data-lsort="${key}" style="padding:0;font-weight:700">${label}${arrow(key)}</button></th>`;
    const rows = d.rows.map(r => isMov
      ? `<tr style="border-top:0.5px solid var(--line2)"><td style="padding:6px">${dt(r.date)}</td><td style="padding:6px"><strong>${esc(r.product)}</strong><div class="ts">${esc(r.code)}${r.imei ? ' · ' + esc(r.imei) : ''}</div></td>
          <td style="padding:6px"><span class="badge ${r.kind === 'equipo' ? 'n' : r.qty > 0 ? 'g' : 'a'}">${esc(r.typeLabel)}</span></td><td style="padding:6px;text-align:right">${r.qty == null ? '—' : esc(r.qty)}</td>
          <td style="padding:6px;text-align:right">${r.before == null ? '—' : esc(r.before + ' → ' + r.after)}</td><td style="padding:6px">${esc(r.reason) || '—'}${r.saleId ? ` <span class="ts">(venta #${esc(r.saleId)})</span>` : ''}</td>
          <td style="padding:6px">${esc(r.user) || '—'}</td><td style="padding:6px">${esc(r.branch) || '—'}</td></tr>`
      : `<tr style="border-top:0.5px solid var(--line2)"><td style="padding:6px">${dt(r.date)}</td><td style="padding:6px"><strong>${esc(r.actionLabel)}</strong></td><td style="padding:6px">${esc(r.detail) || '—'}</td><td style="padding:6px">${esc(r.user) || '—'}</td></tr>`).join('');
    const from = d.total ? (d.page - 1) * d.pageSize + 1 : 0; const to = Math.min(d.total, d.page * d.pageSize);
    wrap.querySelector('#inv-ledger').innerHTML = `<div class="flex" style="gap:8px;flex-wrap:wrap;align-items:end;margin-bottom:8px">
        <input class="inp" id="lg-search" type="search" aria-label="Buscar" placeholder="${isMov ? 'Buscar producto, motivo, usuario, IMEI…' : 'Buscar acción, detalle o usuario…'}" value="${esc(s.search)}" style="flex:1;min-width:220px">
        <select class="inp" id="lg-type" aria-label="${isMov ? 'Tipo de movimiento' : 'Tipo de acción'}" style="width:auto"><option value="">${isMov ? 'Todos los tipos' : 'Todas las acciones'}</option>${options}</select>
        <label class="lbl" style="margin:0">Desde <input class="inp" id="lg-from" type="date" value="${esc(s.from)}"></label><label class="lbl" style="margin:0">Hasta <input class="inp" id="lg-to" type="date" value="${esc(s.to)}"></label></div>
      <div style="max-height:58vh;overflow:auto;border:1px solid var(--line);border-radius:10px"><table style="width:100%;border-collapse:collapse;font-size:12px"><thead style="position:sticky;top:0;background:var(--surface2)"><tr>
        ${isMov ? `${th('date', 'Fecha')}${th('product', 'Producto')}${th('type', 'Movimiento')}${th('qty', 'Cantidad')}<th style="text-align:right;padding:6px;font-weight:700;font-size:12px;text-transform:none;letter-spacing:0;white-space:nowrap">Existencia</th><th style="text-align:left;padding:6px;font-weight:700;font-size:12px;text-transform:none;letter-spacing:0;white-space:nowrap">Motivo</th>${th('user', 'Usuario')}<th style="text-align:left;padding:6px;font-weight:700;font-size:12px;text-transform:none;letter-spacing:0;white-space:nowrap">Sucursal</th>`
          : `${th('date', 'Fecha')}${th('action', 'Acción')}<th style="text-align:left;padding:6px;font-weight:700;font-size:12px;text-transform:none;letter-spacing:0;white-space:nowrap">Detalle</th>${th('user', 'Usuario')}`}</tr></thead>
        <tbody>${rows || `<tr><td colspan="8" class="ts" style="padding:16px;text-align:center">${s.search || s.from || s.to || (isMov ? s.types : s.actions).length ? 'Nada coincide con estos filtros.' : 'Todavía no hay registros.'}</td></tr>`}</tbody></table></div>
      <div class="flex" style="justify-content:space-between;align-items:center;margin-top:8px;flex-wrap:wrap;gap:8px"><span class="ts">Mostrando ${from}–${to} de ${d.total}</span>
        <span class="flex" style="gap:6px;align-items:center"><select class="inp" id="lg-size" aria-label="Filas por página" style="width:auto">${d.meta.pageSizes.map(n => `<option ${n === s.pageSize ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <button class="btn btn-out btn-sm" id="lg-prev" ${d.page <= 1 ? 'disabled' : ''}>Anterior</button><span class="ts">Página ${d.page} de ${d.pages}</span><button class="btn btn-out btn-sm" id="lg-next" ${d.page >= d.pages ? 'disabled' : ''}>Siguiente</button></span></div>`;
    let timer = null; const reload = (reset = true) => { if (reset) s.page = 1; loadLedger(kind, wrap); };
    wrap.querySelector('#lg-search').addEventListener('input', e => { clearTimeout(timer); timer = setTimeout(() => { s.search = e.target.value; reload(); }, 250); });
    wrap.querySelector('#lg-type').addEventListener('change', e => { (isMov ? (s.types = e.target.value ? [e.target.value] : []) : (s.actions = e.target.value ? [e.target.value] : [])); reload(); });
    wrap.querySelector('#lg-from').addEventListener('change', e => { s.from = e.target.value; reload(); }); wrap.querySelector('#lg-to').addEventListener('change', e => { s.to = e.target.value; reload(); });
    wrap.querySelector('#lg-size').addEventListener('change', e => { s.pageSize = Number(e.target.value); reload(); });
    wrap.querySelector('#lg-prev')?.addEventListener('click', () => { s.page--; reload(false); }); wrap.querySelector('#lg-next')?.addEventListener('click', () => { s.page++; reload(false); });
    wrap.querySelectorAll('[data-lsort]').forEach(b => b.addEventListener('click', () => { s.sort = { key: b.dataset.lsort, dir: s.sort.key === b.dataset.lsort && s.sort.dir === 'desc' ? 'asc' : 'desc' }; reload(); }));
  }

  // Página de un área que no es la tabla: la invoca renderInvTable() de inventario.js.
  window.renderInvArea = function renderInvArea(wrap, tab) {
    if (tab === 'movimientos') { wrap.innerHTML = '<div class="card" style="padding:14px"><div class="modal-title">Movimientos</div><div class="modal-sub">Entradas, salidas, ajustes, traslados y cambios de estado de equipos, con usuario y motivo.</div><div id="inv-ledger" style="margin-top:10px"></div></div>'; return loadLedger('movimientos', wrap); }
    if (tab === 'auditoria') {
      wrap.innerHTML = `<div class="card" style="padding:14px;margin-bottom:12px"><div class="flex" style="justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap"><div><div class="modal-title">Auditoría</div>
        <div class="modal-sub">Conteos físicos y acciones registradas sobre el inventario.</div></div><button class="btn btn-dark btn-sm" id="aud-count">Conteo físico</button></div></div>
        <div class="card" style="padding:14px"><div style="font-weight:700;margin-bottom:6px">Historial de acciones</div><div id="inv-ledger"></div></div>`;
      wrap.querySelector('#aud-count').addEventListener('click', () => { if (typeof openInvCountWindow === 'function') openInvCountWindow(); });
      return loadLedger('auditoria', wrap);
    }
    if (tab === 'reposicion') return typeof window.renderInventoryReplenishment === 'function' ? window.renderInventoryReplenishment(wrap) : (wrap.innerHTML = '<div class="ts">Reposición no disponible.</div>');
    if (tab === 'inteligencia') return typeof window.renderInventoryIntelligence === 'function' ? window.renderInventoryIntelligence(wrap) : (wrap.innerHTML = '<div class="ts">Inteligencia no disponible.</div>');
  };
})();
