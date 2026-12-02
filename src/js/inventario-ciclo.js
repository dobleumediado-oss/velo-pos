'use strict';

// Estado y línea de tiempo de un equipo con IMEI/serial. El servidor decide qué cambios son
// válidos (inventoryUnits lifecycle); aquí solo se muestran y se piden con su motivo.
(function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const userId = () => (window._currentUser || JSON.parse(sessionStorage.getItem('vp_user') || 'null'))?.id;
  const role = () => window._currentUser?.role;

  function timelineHtml(rows) {
    if (!rows?.length) return '<div class="ts">Sin eventos registrados todavía.</div>';
    return `<ol style="list-style:none;margin:0;padding:0;display:grid;gap:8px">${rows.map(r => `<li style="border-left:2px solid var(--line);padding-left:10px">
      <div style="font-size:12px"><strong>${esc(r.from_label ? r.from_label + ' → ' : '')}${esc(r.to_label)}</strong>
        <span class="ts"> · ${esc(String(r.created_at || '').slice(0, 16))}${r.user_name ? ' · ' + esc(r.user_name) : ''}</span></div>
      ${r.reason ? `<div class="ts">${esc(r.reason)}${r.sale_id ? ` (venta #${esc(r.sale_id)})` : ''}</div>` : ''}</li>`).join('')}</ol>`;
  }

  function render(ctx, data) {
    const options = (data.allowed || []).filter(o => !o.adminOnly || ['admin', 'superadmin'].includes(role()));
    const hiddenAdmin = (data.allowed || []).length - options.length;
    return `<div class="modal-title">Estado del equipo</div>
      <div class="modal-sub">${esc(ctx.title)} · <strong>${esc(data.label)}</strong></div>
      ${data.blockedBy ? `<div class="alrt a" style="margin:12px 0"><div class="alrt-dot a"></div><div class="alrt-sub">${esc(data.blockedBy)}. Por eso no se puede cambiar el estado desde aquí.</div></div>` : ''}
      ${options.length ? `<div class="g2"><div class="fg"><label class="lbl" for="ulc-to">Cambiar a</label>
          <select class="inp" id="ulc-to">${options.map(o => `<option value="${esc(o.key)}">${esc(o.label)}</option>`).join('')}</select></div>
        <div class="fg"><label class="lbl" for="ulc-reason">Motivo</label><input class="inp" id="ulc-reason" maxlength="300" placeholder="Ej.: pasa a revisión técnica"></div></div>
        <div id="ulc-msg" class="ts" style="min-height:18px"></div>
        ${hiddenAdmin ? '<div class="ts">Dar de baja requiere un administrador.</div>' : ''}`
        : (!data.blockedBy ? '<div class="ts" style="margin:10px 0">Desde este estado no hay cambios manuales. Los demás los generan la venta, la devolución o el taller.</div>' : '')}
      <div style="font-weight:700;margin:14px 0 8px">Línea de tiempo</div>
      <div style="max-height:220px;overflow:auto">${timelineHtml(data.timeline)}</div>
      <div class="modal-foot"><button class="btn btn-out" id="ulc-close">Cerrar</button>
        ${options.length ? '<button class="btn btn-dark" id="ulc-go">Cambiar estado</button>' : ''}</div>`;
  }

  async function show(ctx) {
    const res = await window.api.productUnitLifecycle.get({ requestUserId: userId(), unitId: ctx.unitId }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { if (typeof toast === 'function') toast(res?.error || 'No se pudo consultar el equipo', 'err'); return; }
    paint(ctx, res.data);
  }

  function paint(ctx, data) {
    openModal(render(ctx, data), 'inv-mobile-modal');
    document.getElementById('ulc-close')?.addEventListener('click', () => { closeModal(); if (typeof ctx.onClose === 'function') ctx.onClose(); });
    document.getElementById('ulc-go')?.addEventListener('click', async () => {
      const msg = document.getElementById('ulc-msg'); const go = document.getElementById('ulc-go');
      const toState = document.getElementById('ulc-to').value; const reason = String(document.getElementById('ulc-reason').value || '').trim();
      if (reason.length < 3) { msg.style.color = 'var(--red)'; msg.textContent = 'Escribe el motivo (mínimo 3 letras).'; return; }
      go.disabled = true; msg.style.color = ''; msg.textContent = 'Guardando…';
      const res = await window.api.productUnitLifecycle.transition({ requestUserId: userId(), unitId: ctx.unitId, toState, reason }).catch(e => ({ ok: false, error: e.message }));
      if (!res?.ok) { go.disabled = false; msg.style.color = 'var(--red)'; msg.textContent = res?.error || 'No se pudo cambiar. No se modificó nada.'; return; }
      if (typeof toast === 'function') toast('Estado actualizado', 'ok');
      if (typeof reloadProducts === 'function') await reloadProducts();
      paint(ctx, res.data);
    });
  }

  window.openUnitLifecycle = function openUnitLifecycle(ctx) { return show(ctx); };
})();
