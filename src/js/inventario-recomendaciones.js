'use strict';

// Recomendaciones y reposición del inventario TECH. El servidor las calcula y guarda su estado
// (inventoryRecs:*); aquí se muestran. Ninguna acción cambia precios ni existencias: la orden de
// compra usa la pantalla/permisos de Compras y queda pendiente de recepción.
(function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const user = () => window._currentUser || JSON.parse(sessionStorage.getItem('vp_user') || 'null');
  const money = n => (n == null ? '—' : (typeof fmt === 'function' ? fmt(Number(n)) : `RD$ ${Number(n).toFixed(2)}`));
  const SEV = { high: ['Alta', 'r'], medium: ['Media', 'a'], low: ['Baja', 'n'] };
  const KIND = { agotado_con_demanda: 'Agotado con demanda', demanda_comprobada: 'Demanda comprobada', sobreinventario: 'Sobreinventario', sin_ventas: 'Sin ventas', agotado_sin_ventas: 'Agotado sin ventas' };
  let st = { tab: 'recs', status: 'abierta', recs: null, repl: null, counts: null, canBuy: false, inline: null };

  const find = code => {
    if (st.inline && typeof window.openSmartInventory === 'function') { window.openSmartInventory({ view: 'productos', search: code }); return; }
    closeModal();
    const input = document.querySelector('#inv-product-filters input');
    if (input) { input.value = code; input.dispatchEvent(new Event('input', { bubbles: true })); input.scrollIntoView({ block: 'center' }); }
  };

  function recCard(r) {
    const [sevText, sevTone] = SEV[r.severity] || SEV.low;
    const open = r.status === 'abierta' || r.status === 'pospuesta';
    return `<div class="card" style="padding:12px;margin:8px 0" data-rec="${r.id}">
      <div class="flex" style="justify-content:space-between;gap:8px;align-items:start"><div><span class="badge ${sevTone}">${sevText}</span> <strong>${esc(r.title)}</strong></div>
        <span class="ts">${esc(String(r.date).slice(0, 10))}${r.status !== 'abierta' ? ' · ' + esc(r.status) : ''}</span></div>
      <div style="margin-top:6px;font-size:13px">${esc(r.reason)}</div>
      ${r.impact != null ? `<div class="ts" style="margin-top:4px">${esc(r.impactLabel || 'Impacto estimado')}: <strong>${money(r.impact)}</strong></div>` : ''}
      ${r.action ? `<div class="ts" style="margin-top:4px">Acción sugerida: ${esc(r.action)}</div>` : ''}
      ${r.note ? `<div class="ts" style="margin-top:4px">Nota: ${esc(r.note)}</div>` : ''}
      ${r.snoozedUntil && r.status === 'pospuesta' ? `<div class="ts">Pospuesta hasta ${esc(String(r.snoozedUntil).slice(0, 10))}</div>` : ''}
      ${(r.records || []).filter(x => x.type === 'product').length ? `<div style="margin-top:6px">${r.records.filter(x => x.type === 'product').slice(0, 5).map(x => `<button type="button" class="btn btn-out btn-sm" data-rec-find="${esc(x.code || x.name)}">${esc(x.name)}</button>`).join(' ')}</div>` : ''}
      ${open ? `<div class="flex" style="gap:6px;margin-top:8px;flex-wrap:wrap"><button class="btn btn-dark btn-sm" data-rec-act="resuelta" data-id="${r.id}">Marcar resuelta</button>
        <button class="btn btn-out btn-sm" data-rec-act="pospuesta" data-id="${r.id}">Posponer 7 días</button><button class="btn btn-out btn-sm" data-rec-act="descartada" data-id="${r.id}">Descartar…</button></div>
        <div data-rec-reason="${r.id}" style="display:none;margin-top:6px"><input class="inp" maxlength="300" placeholder="Motivo para descartar" data-rec-input="${r.id}"> <button class="btn btn-dark btn-sm" data-rec-confirm="${r.id}">Confirmar descarte</button></div>`
        : `<div style="margin-top:8px"><button class="btn btn-out btn-sm" data-rec-act="abierta" data-id="${r.id}">Reabrir</button></div>`}</div>`;
  }

  function recsPane() {
    const c = st.counts || {};
    return `<div class="flex" style="gap:8px;align-items:center;margin:6px 0;flex-wrap:wrap"><label class="lbl" for="rec-status" style="margin:0">Ver</label>
      <select class="inp" id="rec-status" style="width:auto">${[['abierta', 'Abiertas'], ['pospuesta', 'Pospuestas'], ['descartada', 'Descartadas'], ['resuelta', 'Resueltas']].map(([k, l]) => `<option value="${k}" ${st.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <span class="ts">Abiertas — alta(s): ${c.high || 0} · media(s): ${c.medium || 0} · baja(s): ${c.low || 0}</span></div>
      ${st.recs.length ? st.recs.map(recCard).join('') : '<div class="ts" style="padding:10px 0">No hay recomendaciones en este estado.</div>'}`;
  }

  function replPane() {
    const r = st.repl;
    if (r.status === 'insufficient') return `<div class="alrt b"><div class="alrt-dot b"></div><div class="alrt-sub"><strong>Información insuficiente.</strong> ${esc(r.reason)}.</div></div>`;
    const rows = r.items.map(i => `<tr style="border-top:0.5px solid var(--line2)">
      <td style="padding:5px">${i.suggestedQty > 0 && st.canBuy ? `<input type="checkbox" data-buy="${i.productId}" checked>` : ''}</td>
      <td style="padding:5px">${esc(i.name)}<div class="ts">${esc(KIND[i.kind] || i.kind)}</div></td>
      <td style="padding:5px;text-align:right">${i.stock}${i.reserved ? `<div class="ts">${i.reserved} reservado(s)</div>` : ''}</td>
      <td style="padding:5px;text-align:right">${i.incoming || 0}</td><td style="padding:5px;text-align:right">${i.qtySold}</td>
      <td style="padding:5px;text-align:right">${i.coverageDays == null ? '—' : i.coverageDays + ' d'}</td>
      <td style="padding:5px;text-align:right">${i.suggestedQty > 0 && st.canBuy ? `<input class="inp" style="width:70px" type="number" min="1" value="${i.suggestedQty}" data-qty="${i.productId}">` : (i.suggestedQty || '—')}</td></tr>`).join('');
    return `<div class="ts" style="margin-bottom:6px">Solo se sugiere comprar lo que tiene demanda comprobada en los últimos ${r.period.days} días. Un agotado sin ventas no se recomienda comprar. ${esc(r.leadTime.reason)}.</div>
      ${r.period.partial ? `<div class="alrt a"><div class="alrt-dot a"></div><div class="alrt-sub">Solo hay ${r.period.coveredDays} día(s) de ventas; las sugerencias usan ese período.</div></div>` : ''}
      ${rows ? `<table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr><th></th><th style="text-align:left;padding:4px">Producto</th><th style="text-align:right;padding:4px">Existencia</th><th style="text-align:right;padding:4px">En compras</th><th style="text-align:right;padding:4px">Vendidos</th><th style="text-align:right;padding:4px">Cobertura</th><th style="text-align:right;padding:4px">Sugerido</th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="ts">No hay productos para reponer ni con exceso.</div>'}
      ${st.canBuy && r.items.some(i => i.suggestedQty > 0) ? `<div class="flex" style="gap:8px;align-items:center;margin-top:12px;flex-wrap:wrap"><select class="inp" id="repl-supplier" style="width:auto"><option value="">Proveedor…</option>${(st.suppliers || []).map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
        <button class="btn btn-dark btn-sm" id="repl-po">Crear orden de compra</button><span class="ts" id="repl-msg"></span></div>
        <div class="ts" style="margin-top:4px">Crea una orden pendiente de recepción en Compras; no cambia existencias hasta recibirla.</div>` : ''}`;
  }

  function paintInlineRepl() {
    st.inline.innerHTML = `<div class="card" style="padding:16px"><div class="modal-title">Reposición</div><div class="modal-sub">Necesidades de compra según demanda comprobada, reservas y compras pendientes. Nunca compra por sí sola.</div><div style="margin-top:10px">${replPane()}</div></div>`;
    document.getElementById('repl-po')?.addEventListener('click', createOrder);
  }

  function paint() {
    if (st.inline) { paintInlineRepl(); return; }
    const tabs = [['recs', 'Recomendaciones'], ['repl', 'Reposición']];
    openModal(`<div class="modal-title">Recomendaciones y reposición</div>
      <div class="modal-sub">Se calculan con datos reales y nunca cambian precios ni existencias por sí solas.</div>
      <div class="tabs" role="tablist" style="margin:10px 0;width:100%">${tabs.map(([k, l]) => `<button type="button" role="tab" aria-selected="${st.tab === k}" class="tab ${st.tab === k ? 'on' : ''}" data-rec-tab="${k}">${l}${k === 'recs' && st.counts ? ` (${(st.counts.high || 0) + (st.counts.medium || 0) + (st.counts.low || 0)})` : ''}</button>`).join('')}</div>
      <div style="max-height:58vh;overflow:auto">${st.tab === 'recs' ? recsPane() : replPane()}</div>
      <div class="modal-foot"><button class="btn btn-out" id="rec-close">Cerrar</button></div>`, 'inv-mobile-modal');
    document.getElementById('rec-close')?.addEventListener('click', closeModal);
    document.querySelectorAll('[data-rec-tab]').forEach(b => b.addEventListener('click', async () => { st.tab = b.dataset.recTab; if (st.tab === 'repl' && !st.repl) await loadRepl(); paint(); }));
    document.getElementById('rec-status')?.addEventListener('change', e => loadRecs(e.target.value, false));
    document.querySelectorAll('[data-rec-find]').forEach(b => b.addEventListener('click', () => find(b.dataset.recFind)));
    document.querySelectorAll('[data-rec-act]').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.recAct === 'descartada') { const box = document.querySelector(`[data-rec-reason="${b.dataset.id}"]`); if (box) box.style.display = 'block'; return; }
      update(Number(b.dataset.id), b.dataset.recAct, '');
    }));
    document.querySelectorAll('[data-rec-confirm]').forEach(b => b.addEventListener('click', () => {
      const note = String(document.querySelector(`[data-rec-input="${b.dataset.recConfirm}"]`)?.value || '').trim();
      if (note.length < 3) { if (typeof toast === 'function') toast('Escribe el motivo del descarte', 'err'); return; }
      update(Number(b.dataset.recConfirm), 'descartada', note);
    }));
    document.getElementById('repl-po')?.addEventListener('click', createOrder);
  }

  async function update(id, status, note) {
    const res = await window.api.inventoryRecs.update({ requestUserId: user()?.id, id, status, note, snoozeDays: 7 }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { if (typeof toast === 'function') toast(res?.error || 'No se pudo actualizar', 'err'); return; }
    await loadRecs(st.status, false);
  }

  async function loadRecs(status, refresh) {
    st.status = status || st.status;
    const res = await window.api.inventoryRecs.list({ requestUserId: user()?.id, status: st.status, refresh: !!refresh }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { if (typeof toast === 'function') toast(res?.error || 'No se pudieron cargar las recomendaciones', 'err'); return false; }
    st.recs = res.data.items; st.counts = res.data.counts; paint(); return true;
  }

  async function loadRepl() {
    const [res, sup] = await Promise.all([window.api.inventoryRecs.replenishment({ requestUserId: user()?.id }).catch(e => ({ ok: false, error: e.message })),
      window.api.suppliers?.getAll?.().catch(() => null)]);
    if (!res?.ok) { if (typeof toast === 'function') toast(res?.error || 'No se pudo calcular la reposición', 'err'); st.repl = { status: 'insufficient', reason: res?.error || 'Sin datos', items: [] }; return; }
    st.repl = res.data; st.suppliers = sup?.ok ? (sup.data || []) : [];
    // La orden de compra la autoriza el módulo Compras; sin ese acceso solo se consulta.
    st.canBuy = typeof window.veloCanAccessModule === 'function' ? !!window.veloCanAccessModule('compras') : false;
  }

  async function createOrder() {
    const msg = document.getElementById('repl-msg'); const supplierId = Number(document.getElementById('repl-supplier')?.value);
    if (!supplierId) { msg.textContent = 'Elige un proveedor.'; return; }
    const supplier = (st.suppliers || []).find(s => Number(s.id) === supplierId);
    const items = [...document.querySelectorAll('[data-buy]:checked')].map(box => {
      const i = st.repl.items.find(x => Number(x.productId) === Number(box.dataset.buy));
      const qty = Math.floor(Number(document.querySelector(`[data-qty="${box.dataset.buy}"]`)?.value));
      return { product_id: i.productId, product_code: i.code, product_name: i.name, unit_cost: Number(i.lastCost) || 0, qty_ordered: qty };
    }).filter(i => i.qty_ordered > 0);
    if (!items.length) { msg.textContent = 'Marca al menos un producto con cantidad.'; return; }
    const btn = document.getElementById('repl-po'); btn.disabled = true; msg.textContent = 'Creando…';
    const res = await window.api.purchases.create({ supplierId, supplierName: supplier?.name || '', items, notes: 'Creada desde sugerencias de reposición (revisar antes de enviar)', userId: user()?.id }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { btn.disabled = false; msg.style.color = 'var(--red)'; msg.textContent = res?.error || 'No se pudo crear la orden.'; return; }
    if (typeof toast === 'function') toast(`Orden de compra #${res.poId || res.id || ''} creada como pendiente`, 'ok');
    await loadRepl();
    if (st.inline) paint(); else await loadRecs(st.status, true);
  }

  window.openInventoryRecommendations = async function openInventoryRecommendations() {
    st = { tab: 'recs', status: 'abierta', recs: null, repl: null, counts: null, canBuy: false, inline: null };
    await loadRecs('abierta', true);
  };
  // Reposición dentro de la página (área «Reposición» del inventario).
  window.renderInventoryReplenishment = async function renderInventoryReplenishment(wrap) {
    st = { tab: 'repl', status: 'abierta', recs: null, repl: null, counts: null, canBuy: false, inline: wrap };
    wrap.innerHTML = '<div class="ts" style="padding:16px">Calculando…</div>';
    await loadRepl(); paint();
  };
})();
