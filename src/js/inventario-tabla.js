'use strict';

// «Vista avanzada» del inventario TECH: tabla inteligente. El servidor busca, filtra, ordena y
// pagina (inventoryTable:*); aquí solo se muestra una página a la vez y se guardan preferencias.
// Los costos y márgenes llegan solo a quien tiene permiso; la pantalla no los deduce ni los oculta.
(function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const userId = () => (window._currentUser || JSON.parse(sessionStorage.getItem('vp_user') || 'null'))?.id;
  const money = n => (n == null ? '—' : (typeof fmt === 'function' ? fmt(Number(n)) : `RD$ ${Number(n).toFixed(2)}`));
  const day = v => (v ? esc(String(v).slice(0, 10)) : '—');
  const VIEW_LABELS = { productos: 'Productos', equipos: 'Equipos individuales', agrupada: 'Por modelo' };
  const STATUS = { agotado: ['Agotado', 'r'], bajo: ['Stock bajo', 'a'], ok: ['Disponible', 'g'] };
  let meta = null, wrapEl = null, timer = null, prefsTimer = null;
  const S = { view: 'productos', columns: {}, density: 'detallada', pageSize: 50, sort: { key: 'name', dir: 'asc' }, filters: {}, search: '', page: 1, data: null, selected: new Set(), expanded: new Set(), views: [], filtersOpen: false, loading: false, error: '' };

  const cellers = {
    producto: r => `<strong>${esc(r.name)}</strong><div class="ts">${esc(r.code)}</div>`, equipo: r => `<strong>${esc(r.name)}</strong>`,
    marca: r => esc(r.brand) || '—', modelo: r => esc(r.model) || '—', categoria: r => esc(r.category) || '—', condicion: r => esc(r.condition) || '—', tipo: r => (r.serialized ? 'IMEI / serial' : 'Cantidad'),
    codigo: r => esc(r.code) || '—', barcode: r => esc(r.barcode) || '—', fisico: r => esc(r.physical), reservado: r => esc(r.reserved), disponible: r => esc(r.available), minimo: r => esc(r.minimum),
    costo: r => money(r.cost ?? r.capital), precio: r => money(r.price), mayorista: r => money(r.wholesale), beneficio: r => money(r.profit), margen: r => (r.margin == null ? '—' : `${r.margin}%`),
    ultima_venta: r => day(r.lastSale), ultimo_movimiento: r => day(r.lastMovement), proveedor: r => esc(r.supplier) || '—', ubicacion: r => esc(r.location) || '—',
    estado: r => (r.stateLabel ? `<span class="badge ${r.state === 'disponible' ? 'g' : ['vendido', 'en_garantia'].includes(r.state) ? 'n' : 'a'}">${esc(r.stateLabel)}</span>` : `<span class="badge ${(STATUS[r.status] || STATUS.ok)[1]}">${esc((STATUS[r.status] || STATUS.ok)[0])}</span>`),
    imei: r => `<span style="font-family:var(--mono)">${esc(r.imei) || '—'}</span>`, serial: r => esc(r.serial) || '—', variante: r => esc(r.variant) || '—', bateria: r => (r.battery == null ? '—' : `${r.battery}%`),
    sucursal: r => esc(r.branch) || '—', ingreso: r => day(r.receivedAt), antiguedad: r => (r.age == null ? '—' : `${r.age} d`),
    garantia: r => (r.warranty === 'vigente' ? `<span class="badge g">Hasta ${day(r.warrantyUntil)}</span>` : r.warranty === 'vencida' ? `<span class="badge r">Vencida</span>` : '<span class="ts">Sin garantía</span>'),
    referencias: r => esc(r.references), valor: r => money(r.value),
  };

  const visibleColumns = () => {
    const all = meta.columns[S.view]; const chosen = S.columns[S.view];
    const list = chosen && chosen.length ? all.filter(c => chosen.includes(c.id)) : all.filter(c => c.default);
    return list.length ? list : all.slice(0, 3);
  };
  const currentConfig = () => ({ view: S.view, columns: S.columns, density: S.density, pageSize: S.pageSize, sort: S.sort, filters: S.filters, search: S.search });
  const params = () => ({ view: S.view, search: S.search, filters: S.filters, sort: S.sort, page: S.page, pageSize: S.pageSize });

  function savePrefsSoon() { clearTimeout(prefsTimer); prefsTimer = setTimeout(() => window.api.inventoryTable.setPrefs({ requestUserId: userId(), config: currentConfig() }).catch(() => {}), 600); }

  async function load() {
    S.loading = true; paintBody();
    const res = await window.api.inventoryTable.query({ requestUserId: userId(), params: params() }).catch(e => ({ ok: false, error: e.message }));
    S.loading = false;
    if (!res?.ok) { S.error = res?.error || 'No se pudo consultar el inventario'; S.data = null; }
    else { S.error = ''; S.data = res.data; S.page = res.data.page; }
    paintBody();
  }
  const reload = (resetPage = true) => { if (resetPage) S.page = 1; S.selected.clear(); S.expanded.clear(); savePrefsSoon(); load(); };

  function filterPanel() {
    const f = S.filters; const costs = meta.canViewCosts;
    const sel = (key, label, list) => `<label class="lbl">${label}<select class="inp" data-f="${key}"><option value="">Todas</option>${list.map(v => `<option ${((f[key] || [])[0] === v) ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
    const num = (key, label) => `<label class="lbl">${label}<input class="inp" type="number" data-fn="${key}" value="${f[key] ?? ''}" style="width:96px"></label>`;
    const chk = (key, label) => `<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-fc="${key}" ${f[key] ? 'checked' : ''}> ${label}</label>`;
    const common = `${sel('brands', 'Marca', meta.brands)}${sel('conditions', 'Condición', meta.conditions)}${num('priceMin', 'Precio desde')}${num('priceMax', 'Precio hasta')}${costs ? num('costMin', 'Costo desde') + num('costMax', 'Costo hasta') + num('marginMin', 'Margen % desde') + num('marginMax', 'Margen % hasta') : ''}`;
    const prod = S.view === 'equipos' ? `<label class="lbl">Estado<select class="inp" data-f="states"><option value="">Todos</option>${meta.states.map(s => `<option value="${s.key}" ${((f.states || [])[0] === s.key) ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></label>
        ${num('batteryMin', 'Batería % desde')}${num('batteryMax', 'Batería % hasta')}${num('ageMin', 'Antigüedad desde (d)')}${num('ageMax', 'Antigüedad hasta (d)')}
        <label class="lbl">Garantía<select class="inp" data-fv="warranty"><option value="">Cualquiera</option>${[['vigente', 'Vigente'], ['vencida', 'Vencida'], ['sin', 'Sin garantía']].map(([k, l]) => `<option value="${k}" ${f.warranty === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`
      : `${sel('categories', 'Categoría', meta.categories)}<label class="lbl">Estado<select class="inp" data-f="statuses"><option value="">Todos</option>${[['agotado', 'Agotado'], ['bajo', 'Stock bajo'], ['ok', 'Disponible']].map(([k, l]) => `<option value="${k}" ${((f.statuses || [])[0] === k) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="lbl">Tipo<select class="inp" data-fv="type"><option value="">Todos</option><option value="serializado" ${f.type === 'serializado' ? 'selected' : ''}>Con IMEI / serial</option><option value="cantidad" ${f.type === 'cantidad' ? 'selected' : ''}>Por cantidad</option></select></label>
        ${num('noRotationDays', 'Sin ventas hace (d)')}`;
    const branch = meta.branches.length ? `<label class="lbl">Sucursal<select class="inp" data-fn="branchId"><option value="">Todas</option>${meta.branches.map(b => `<option value="${b.id}" ${Number(f.branchId) === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>` : '';
    const flags = `${costs ? chk('negativeMargin', 'Solo margen negativo') : ''}${S.view === 'productos' ? chk('lowStock', 'Solo stock bajo') : ''}`;
    return `<div class="card" style="padding:12px;margin:8px 0;display:flex;gap:10px;flex-wrap:wrap;align-items:end" id="it-filters">${common}${prod}${branch}${flags}<button class="btn btn-out btn-sm" id="it-clear">Limpiar filtros</button></div>`;
  }

  function toolbar() {
    const colList = meta.columns[S.view].map(c => `<label style="display:flex;gap:6px;align-items:center;padding:2px 0"><input type="checkbox" data-col="${c.id}" ${visibleColumns().some(v => v.id === c.id) ? 'checked' : ''}> ${esc(c.label)}</label>`).join('');
    const nFilters = Object.keys(S.filters).length;
    return `<div class="flex" style="gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
      <div class="tabs" id="it-views" role="tablist" style="margin:0">${meta.views.map(v => `<button type="button" role="tab" aria-selected="${S.view === v}" class="tab ${S.view === v ? 'on' : ''}" data-view="${v}">${VIEW_LABELS[v]}</button>`).join('')}</div>
      <input class="inp" id="it-search" type="search" aria-label="Buscar en el inventario" placeholder="Buscar nombre, marca, IMEI, serial, proveedor…" value="${esc(S.search)}" style="flex:1;min-width:220px">
      <button class="btn btn-out btn-sm" id="it-toggle-filters" aria-expanded="${S.filtersOpen}">Filtros${nFilters ? ` (${nFilters})` : ''}</button>
      <details style="position:relative"><summary class="btn btn-out btn-sm" style="list-style:none">Columnas</summary><div class="card" style="position:absolute;z-index:20;padding:10px;min-width:210px;right:0;max-height:320px;overflow:auto">${colList}</div></details>
      <button class="btn btn-out btn-sm" id="it-density" title="Cambiar densidad">${S.density === 'compacta' ? 'Vista compacta' : 'Vista detallada'}</button>
      <select class="inp" id="it-saved" aria-label="Vistas guardadas" style="width:auto"><option value="">Vistas guardadas…</option>${S.views.map(v => `<option value="${v.id}">${esc(v.name)}</option>`).join('')}</select>
      <button class="btn btn-out btn-sm" id="it-save-view">Guardar vista</button>
      <button class="btn btn-out btn-sm" id="it-export">Exportar</button></div>${S.filtersOpen ? filterPanel() : ''}`;
  }

  function bulkBar() {
    if (!S.selected.size) return '';
    return `<div class="alrt b" style="margin:6px 0;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><strong>${S.selected.size} seleccionado(s)</strong>
      ${S.view === 'equipos' ? `<select class="inp" id="it-bulk-state" style="width:auto"><option value="">Cambiar estado a…</option>${meta.states.filter(s => ['pendiente_inspeccion', 'en_diagnostico', 'en_acondicionamiento', 'disponible', 'no_comercializable'].includes(s.key)).map(s => `<option value="${s.key}">${esc(s.label)}</option>`).join('')}</select>
        <input class="inp" id="it-bulk-reason" maxlength="300" placeholder="Motivo" style="width:200px"><button class="btn btn-dark btn-sm" id="it-bulk-go">Aplicar</button>` : '<span class="ts">Las acciones masivas por producto se hacen desde cada fila.</span>'}
      ${S.view === 'equipos' && typeof window.printUnitLabels === 'function' ? '<button class="btn btn-out btn-sm" id="it-bulk-labels">Imprimir etiquetas</button>' : ''}
      <button class="btn btn-out btn-sm" id="it-bulk-clear">Quitar selección</button><span class="ts" id="it-bulk-msg"></span></div>`;
  }

  function detail(r) {
    if (S.view === 'equipos') return `<div class="g2" style="gap:8px"><div><div class="lbl">Condición / grado</div>${esc([r.condition, r.grade && 'Grado ' + r.grade].filter(Boolean).join(' · ') || '—')}</div><div><div class="lbl">Proveedor</div>${esc(r.supplier) || '—'}</div>
      <div><div class="lbl">Sucursal</div>${esc(r.branch) || '—'}</div><div><div class="lbl">Garantía</div>${r.warrantyUntil ? day(r.warrantyUntil) : '—'}</div></div>
      <div style="margin-top:8px"><button class="btn btn-out btn-sm" data-ficha="${r.id}" data-imei="${esc(r.imei || r.serial)}">Ver ficha completa</button></div>`;
    if (S.view === 'agrupada') return `<div class="ts">${esc(r.references)} referencia(s) · ${esc(r.physical)} unidad(es) · ${esc(r.available)} disponible(s).</div>`;
    return `<div class="g2" style="gap:8px"><div><div class="lbl">Reservado</div>${esc(r.reserved)}</div><div><div class="lbl">Mínimo</div>${esc(r.minimum)}</div><div><div class="lbl">Último movimiento</div>${day(r.lastMovement)}</div><div><div class="lbl">Proveedor</div>${esc(r.supplier) || '—'}</div></div>
      ${r.serialized ? `<div style="margin-top:8px"><button class="btn btn-out btn-sm" data-units="${r.id}">Ver equipos</button></div>` : ''}`;
  }

  function tableHtml() {
    const d = S.data; if (S.error) return `<div class="alrt r"><div class="alrt-dot r"></div><div class="alrt-sub">${esc(S.error)} <button class="btn btn-out btn-sm" id="it-retry">Reintentar</button></div></div>`;
    if (!d) return '<div class="ts" style="padding:16px">Cargando…</div>';
    const cols = visibleColumns(); const pad = S.density === 'compacta' ? '3px 6px' : '9px 8px';
    const head = cols.map(c => { const active = S.sort.key === c.sort; return `<th style="padding:${pad};text-align:left;position:sticky;top:0;background:var(--surface2);z-index:2;white-space:nowrap" ${active ? `aria-sort="${S.sort.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}>${c.sort ? `<button type="button" class="btn btn-ghost btn-sm" data-sort="${c.sort}" style="padding:0;font-weight:700">${esc(c.label)}${active ? (S.sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button>` : esc(c.label)}</th>`; }).join('');
    const body = d.rows.map(r => {
      const open = S.expanded.has(String(r.id)); const sel = S.selected.has(String(r.id));
      return `<tr style="border-top:0.5px solid var(--line2)"><td style="padding:${pad}"><input type="checkbox" aria-label="Seleccionar fila" data-sel="${esc(r.id)}" ${sel ? 'checked' : ''}></td>
        <td style="padding:${pad}"><button type="button" class="btn btn-ghost btn-sm" aria-label="${open ? 'Contraer' : 'Expandir'} fila" data-exp="${esc(r.id)}" aria-expanded="${open}">${open ? '▾' : '▸'}</button></td>${cols.map(c => `<td style="padding:${pad}">${(cellers[c.id] || (() => '—'))(r)}</td>`).join('')}</tr>
        ${open ? `<tr><td></td><td></td><td colspan="${cols.length}" style="padding:8px 10px;background:var(--surface2)">${detail(r)}</td></tr>` : ''}`;
    }).join('');
    const from = d.total ? (d.page - 1) * d.pageSize + 1 : 0; const to = Math.min(d.total, d.page * d.pageSize);
    return `<div style="max-height:62vh;overflow:auto;border:1px solid var(--line);border-radius:10px"><table style="width:100%;border-collapse:collapse;font-size:${S.density === 'compacta' ? 12 : 13}px"><thead><tr><th style="width:30px;position:sticky;top:0;background:var(--surface2);z-index:2"></th><th style="width:30px;position:sticky;top:0;background:var(--surface2);z-index:2"></th>${head}</tr></thead>
      <tbody>${body || `<tr><td colspan="${cols.length + 2}" style="padding:18px;text-align:center" class="ts">${S.search || Object.keys(S.filters).length ? 'Ningún resultado con esta búsqueda y filtros.' : 'No hay registros en esta vista.'}</td></tr>`}</tbody></table></div>
      <div class="flex" style="justify-content:space-between;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap"><span class="ts">Mostrando ${from}–${to} de ${d.total}</span>
        <span class="flex" style="gap:6px;align-items:center"><select class="inp" id="it-size" aria-label="Filas por página" style="width:auto">${meta.pageSizes.map(n => `<option ${n === S.pageSize ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <button class="btn btn-out btn-sm" id="it-prev" ${d.page <= 1 ? 'disabled' : ''}>Anterior</button><span class="ts">Página ${d.page} de ${d.pages}</span><button class="btn btn-out btn-sm" id="it-next" ${d.page >= d.pages ? 'disabled' : ''}>Siguiente</button></span></div>`;
  }

  function paintBody() {
    const host = document.getElementById('it-body'); if (!host) return;
    host.innerHTML = `${bulkBar()}<div style="${S.loading ? 'opacity:.55' : ''}">${tableHtml()}</div>`; bindBody();
  }

  function paintAll() {
    wrapEl.innerHTML = `<div class="card" style="padding:14px">${toolbar()}<div id="it-body"></div></div>`; bindToolbar(); paintBody();
  }

  function bindToolbar() {
    wrapEl.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { S.view = b.dataset.view; S.sort = { key: meta.columns[S.view].find(c => c.sort)?.sort || 'name', dir: 'asc' }; S.filters = {}; paintAll(); reload(); }));
    const search = document.getElementById('it-search');
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { S.search = search.value; reload(); }, 250); });
    document.getElementById('it-toggle-filters').addEventListener('click', () => { S.filtersOpen = !S.filtersOpen; paintAll(); });
    wrapEl.querySelectorAll('[data-col]').forEach(b => b.addEventListener('change', () => {
      const ids = [...wrapEl.querySelectorAll('[data-col]:checked')].map(x => x.dataset.col); if (!ids.length) { b.checked = true; return; }
      S.columns[S.view] = meta.columns[S.view].filter(c => ids.includes(c.id)).map(c => c.id); savePrefsSoon(); paintBody();
    }));
    document.getElementById('it-density').addEventListener('click', () => { S.density = S.density === 'compacta' ? 'detallada' : 'compacta'; savePrefsSoon(); paintAll(); });
    document.getElementById('it-save-view').addEventListener('click', saveView);
    document.getElementById('it-saved').addEventListener('change', e => applyView(Number(e.target.value)));
    document.getElementById('it-export').addEventListener('click', exportNow);
    wrapEl.querySelectorAll('#it-filters [data-f]').forEach(el => el.addEventListener('change', () => { if (el.value) S.filters[el.dataset.f] = [el.value]; else delete S.filters[el.dataset.f]; reload(); }));
    wrapEl.querySelectorAll('#it-filters [data-fv]').forEach(el => el.addEventListener('change', () => { if (el.value) S.filters[el.dataset.fv] = el.value; else delete S.filters[el.dataset.fv]; reload(); }));
    wrapEl.querySelectorAll('#it-filters [data-fn]').forEach(el => el.addEventListener('change', () => { if (el.value === '') delete S.filters[el.dataset.fn]; else S.filters[el.dataset.fn] = Number(el.value); reload(); }));
    wrapEl.querySelectorAll('#it-filters [data-fc]').forEach(el => el.addEventListener('change', () => { if (el.checked) S.filters[el.dataset.fc] = true; else delete S.filters[el.dataset.fc]; reload(); }));
    document.getElementById('it-clear')?.addEventListener('click', () => { S.filters = {}; S.search = ''; paintAll(); reload(); });
  }

  function bindBody() {
    document.querySelectorAll('[data-sort]').forEach(b => b.addEventListener('click', () => { S.sort = { key: b.dataset.sort, dir: S.sort.key === b.dataset.sort && S.sort.dir === 'asc' ? 'desc' : 'asc' }; S.page = 1; reload(false); }));
    document.querySelectorAll('[data-sel]').forEach(b => b.addEventListener('change', () => { if (b.checked) S.selected.add(b.dataset.sel); else S.selected.delete(b.dataset.sel); paintBody(); }));
    document.querySelectorAll('[data-exp]').forEach(b => b.addEventListener('click', () => { const id = b.dataset.exp; if (S.expanded.has(id)) S.expanded.delete(id); else S.expanded.add(id); paintBody(); }));
    document.querySelectorAll('[data-ficha]').forEach(b => b.addEventListener('click', () => window.openUnitProfile?.({ unitId: Number(b.dataset.ficha), title: b.dataset.imei, onClose: () => { if (typeof renderInvTable === 'function') renderInvTable(); } })));
    document.querySelectorAll('[data-units]').forEach(b => b.addEventListener('click', () => { const p = (window.DB?.products || []).find(x => Number(x.id) === Number(b.dataset.units)); if (p && window.abrirRegistroEquipos) window.abrirRegistroEquipos(p); }));
    document.getElementById('it-prev')?.addEventListener('click', () => { S.page--; load(); }); document.getElementById('it-next')?.addEventListener('click', () => { S.page++; load(); });
    document.getElementById('it-size')?.addEventListener('change', e => { S.pageSize = Number(e.target.value); reload(); }); document.getElementById('it-retry')?.addEventListener('click', load);
    document.getElementById('it-bulk-clear')?.addEventListener('click', () => { S.selected.clear(); paintBody(); });
    document.getElementById('it-bulk-go')?.addEventListener('click', bulkState);
    document.getElementById('it-bulk-labels')?.addEventListener('click', () => window.printUnitLabels([...S.selected].map(Number), {}));
  }

  async function bulkState() {
    const toState = document.getElementById('it-bulk-state').value; const reason = String(document.getElementById('it-bulk-reason').value || '').trim(); const msg = document.getElementById('it-bulk-msg');
    if (!toState) { msg.textContent = 'Elige el nuevo estado.'; return; } if (reason.length < 3) { msg.textContent = 'Escribe el motivo (mínimo 3 letras).'; return; }
    msg.textContent = 'Aplicando…';
    const res = await window.api.inventoryTable.bulkState({ requestUserId: userId(), unitIds: [...S.selected].map(Number), toState, reason }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { msg.textContent = res?.error || 'No se pudo aplicar.'; return; }
    const { changed, failed, results } = res.data; const firstError = results.find(r => !r.ok)?.error;
    if (typeof toast === 'function') toast(failed ? `${changed} cambiado(s); ${failed} no se pudieron cambiar${firstError ? ': ' + firstError : ''}` : `${changed} equipo(s) actualizado(s)`, failed ? 'w' : 'ok');
    if (typeof reloadProducts === 'function') await reloadProducts(); S.selected.clear(); load();
  }

  async function saveView() {
    const name = typeof window.prompt === 'function' ? window.prompt('Nombre de la vista (por ejemplo: Usados con batería baja)') : '';
    if (!name || !name.trim()) return;
    const res = await window.api.inventoryTable.saveView({ requestUserId: userId(), name, config: currentConfig() }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { if (typeof toast === 'function') toast(res?.error || 'No se pudo guardar la vista', 'err'); return; }
    S.views = res.data; if (typeof toast === 'function') toast('Vista guardada', 'ok'); paintAll(); paintBody();
  }

  function applyView(id) {
    const v = S.views.find(x => x.id === id); if (!v) return;
    Object.assign(S, { view: v.config.view, columns: { ...S.columns, ...v.config.columns }, density: v.config.density, pageSize: v.config.pageSize, sort: v.config.sort, filters: v.config.filters, search: v.config.search, filtersOpen: Object.keys(v.config.filters).length > 0 });
    paintAll(); reload();
  }

  async function exportNow() {
    const res = await window.api.inventoryTable.export({ requestUserId: userId(), params: params(), columns: visibleColumns().map(c => c.id) }).catch(e => ({ ok: false, error: e.message }));
    if (res?.canceled) return; if (typeof toast === 'function') toast(res?.ok ? `Exportadas ${res.rows} fila(s) según los filtros` : (res?.error || 'No se pudo exportar'), res?.ok ? 'ok' : 'err');
  }

  window.renderSmartInventory = async function renderSmartInventory(wrap) {
    wrapEl = wrap;
    if (!meta) {
      wrap.innerHTML = '<div class="ts" style="padding:16px">Cargando…</div>';
      const res = await window.api.inventoryTable.meta({ requestUserId: userId() }).catch(e => ({ ok: false, error: e.message }));
      if (!res?.ok) { wrap.innerHTML = `<div class="alrt r"><div class="alrt-dot r"></div><div class="alrt-sub">${esc(res?.error || 'No se pudo abrir la vista avanzada')}</div></div>`; return; }
      meta = res.data; S.views = meta.savedViews || [];
      if (meta.prefs) Object.assign(S, { view: meta.prefs.view, columns: meta.prefs.columns, density: meta.prefs.density, pageSize: meta.prefs.pageSize, sort: meta.prefs.sort, filters: meta.prefs.filters, search: meta.prefs.search, filtersOpen: Object.keys(meta.prefs.filters).length > 0 });
    }
    // Una «preselección» (desde las áreas del inventario) fija vista, filtros y búsqueda una sola vez.
    const preset = window.__smartPreset; window.__smartPreset = null;
    if (preset) {
      S.view = meta.views.includes(preset.view) ? preset.view : 'productos'; S.filters = preset.filters || {}; S.search = preset.search || ''; S.page = 1;
      S.sort = { key: meta.columns[S.view].find(c => c.sort)?.sort || 'name', dir: 'asc' }; S.filtersOpen = Object.keys(S.filters).length > 0; S.selected.clear(); S.expanded.clear();
    }
    wrapEl = wrap; paintAll(); await load();
  };
})();
