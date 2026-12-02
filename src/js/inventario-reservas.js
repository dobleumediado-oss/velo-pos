'use strict';

// Reservas de equipos por cliente. El servidor valida todo (una sola reserva activa, vencimiento,
// quién puede cancelar); aquí solo se piden los datos. La reserva NO registra depósitos ni cobros.
(function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const userId = () => (window._currentUser || JSON.parse(sessionStorage.getItem('vp_user') || 'null'))?.id;
  const norm = v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const day = v => (v ? esc(String(v).slice(0, 16)) : '—');
  const left = h => (h == null ? '—' : h <= 0 ? 'vence ya' : h < 24 ? `${h} h` : `${Math.floor(h / 24)} d ${h % 24} h`);
  const note = '<div class="ts">La reserva no registra depósitos ni movimientos de caja. Si el cliente deja un adelanto, regístralo por el flujo financiero que corresponda.</div>';

  function customers(query) {
    const q = norm(query).trim(); if (q.length < 2) return [];
    return (window.DB?.customers || []).filter(c => Number(c.id) !== 1 && Number(c.active ?? 1) === 1 && !Number(c.is_walk_in || 0)
      && [c.name, c.rnc, c.phone, c.trade_name].some(v => norm(v).includes(q))).slice(0, 8);
  }

  function formHtml(ctx, picked, query) {
    const matches = customers(query);
    return `<div class="modal-title">Reservar equipo</div><div class="modal-sub">${esc(ctx.title)}</div>
      <div class="fg"><label class="lbl" for="rv-search">Cliente</label><input class="inp" id="rv-search" autocomplete="off" placeholder="Nombre, cédula/RNC o teléfono" value="${esc(query || '')}">
        <div id="rv-results" style="display:grid;gap:4px;margin-top:6px">${matches.map(c => `<button type="button" class="btn btn-out btn-sm" style="text-align:left" data-rv-pick="${c.id}" data-rv-name="${esc(c.name)}">${esc(c.name)} <span class="ts">${esc(c.rnc || c.phone || '')}</span></button>`).join('')}</div>
        <div id="rv-picked" style="margin-top:6px">${picked ? `Cliente elegido: <strong>${esc(picked.name)}</strong>` : '<span class="ts">Elige un cliente registrado.</span>'}</div></div>
      <div class="g2"><div class="fg"><label class="lbl" for="rv-days">Días de reserva (1 a 30)</label><input class="inp" id="rv-days" type="number" min="1" max="30" value="3"></div>
        <div class="fg"><label class="lbl" for="rv-notes">Nota (opcional)</label><input class="inp" id="rv-notes" maxlength="200" placeholder="Ej.: pasa a buscarlo el viernes"></div></div>
      ${note}<div id="rv-msg" class="ts" style="min-height:18px"></div>
      <div class="modal-foot"><button class="btn btn-out" id="rv-close">Volver</button><button class="btn btn-dark" id="rv-go">Reservar</button></div>`;
  }

  function showForm(ctx, picked = null, query = '') {
    openModal(formHtml(ctx, picked, query), 'inv-mobile-modal');
    const bindPicks = () => document.querySelectorAll('[data-rv-pick]').forEach(b => b.addEventListener('click', () => { picked = { id: Number(b.dataset.rvPick), name: b.dataset.rvName }; document.getElementById('rv-picked').innerHTML = `Cliente elegido: <strong>${esc(picked.name)}</strong>`; }));
    document.getElementById('rv-search').addEventListener('input', e => { query = e.target.value; document.getElementById('rv-results').innerHTML = customers(query).map(c => `<button type="button" class="btn btn-out btn-sm" style="text-align:left" data-rv-pick="${c.id}" data-rv-name="${esc(c.name)}">${esc(c.name)} <span class="ts">${esc(c.rnc || c.phone || '')}</span></button>`).join(''); bindPicks(); });
    bindPicks();
    document.getElementById('rv-close').addEventListener('click', () => { closeModal(); ctx.onClose?.(); });
    document.getElementById('rv-go').addEventListener('click', async () => {
      const msg = document.getElementById('rv-msg'); const days = Number(document.getElementById('rv-days').value);
      if (!picked) { msg.style.color = 'var(--red)'; msg.textContent = 'Elige un cliente registrado.'; return; }
      if (!(days >= 1 && days <= 30)) { msg.style.color = 'var(--red)'; msg.textContent = 'La reserva dura de 1 a 30 días.'; return; }
      document.getElementById('rv-go').disabled = true; msg.style.color = ''; msg.textContent = 'Reservando…';
      const res = await window.api.unitReservations.create({ requestUserId: userId(), unitId: ctx.unitId, customerId: picked.id, days, notes: document.getElementById('rv-notes').value }).catch(e => ({ ok: false, error: e.message }));
      if (!res?.ok) { document.getElementById('rv-go').disabled = false; msg.style.color = 'var(--red)'; msg.textContent = res?.error || 'No se pudo reservar.'; return; }
      if (typeof toast === 'function') toast('Equipo reservado', 'ok');
      if (typeof reloadProducts === 'function') await reloadProducts(); closeModal(); ctx.onClose?.();
    });
  }

  function showReservation(ctx, r) {
    openModal(`<div class="modal-title">Equipo reservado</div><div class="modal-sub">${esc(ctx.title)}</div>
      <div class="g2" style="gap:10px"><div><div class="lbl">Cliente</div><strong>${esc(r.customer)}</strong></div><div><div class="lbl">Vence</div>${day(r.expiresAt)} <span class="ts">(${left(r.hoursLeft)})</span></div>
        <div><div class="lbl">Reservó</div>${esc(r.createdBy) || '—'}</div><div><div class="lbl">Desde</div>${day(r.createdAt)}</div></div>
      ${r.notes ? `<div style="margin-top:8px"><div class="lbl">Nota</div>${esc(r.notes)}</div>` : ''}
      <div class="ts" style="margin:10px 0">Solo este cliente puede facturar el equipo. Para venderlo a otra persona hay que cancelar la reserva con un motivo.</div>
      <div class="fg"><label class="lbl" for="rv-reason">Motivo para cancelar</label><input class="inp" id="rv-reason" maxlength="300" placeholder="Ej.: el cliente desistió"></div>
      <div id="rv-msg" class="ts" style="min-height:18px"></div>
      <div class="modal-foot"><button class="btn btn-out" id="rv-close">Volver</button><button class="btn btn-dark" id="rv-cancel">Cancelar reserva</button></div>`, 'inv-mobile-modal');
    document.getElementById('rv-close').addEventListener('click', () => { closeModal(); ctx.onClose?.(); });
    document.getElementById('rv-cancel').addEventListener('click', async () => {
      const msg = document.getElementById('rv-msg'); const reason = String(document.getElementById('rv-reason').value || '').trim();
      if (reason.length < 3) { msg.style.color = 'var(--red)'; msg.textContent = 'Escribe el motivo (mínimo 3 letras).'; return; }
      document.getElementById('rv-cancel').disabled = true;
      const res = await window.api.unitReservations.cancel({ requestUserId: userId(), id: r.id, reason }).catch(e => ({ ok: false, error: e.message }));
      if (!res?.ok) { document.getElementById('rv-cancel').disabled = false; msg.style.color = 'var(--red)'; msg.textContent = res?.error || 'No se pudo cancelar.'; return; }
      if (typeof toast === 'function') toast('Reserva cancelada', 'ok'); if (typeof reloadProducts === 'function') await reloadProducts(); closeModal(); ctx.onClose?.();
    });
  }

  // ctx: { unitId, title, reservation (la activa, si hay), onClose }
  window.openUnitReservation = function openUnitReservation(ctx) { if (ctx.reservation) showReservation(ctx, ctx.reservation); else showForm(ctx); };

  const STATUS = { activa: 'Activas', vencida: 'Vencidas', cancelada: 'Canceladas', convertida: 'Convertidas en venta' };
  async function paintList(status) {
    const res = await window.api.unitReservations.list({ requestUserId: userId(), status }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { if (typeof toast === 'function') toast(res?.error || 'No se pudieron cargar las reservas', 'err'); return; }
    const rows = res.data.map(r => `<tr style="border-top:0.5px solid var(--line2)"><td style="padding:6px"><strong>${esc(r.product)}</strong><div class="ts">${esc(r.imei) || '—'}</div></td><td style="padding:6px">${esc(r.customer)}</td>
      <td style="padding:6px">${day(r.expiresAt)}${r.status === 'activa' ? `<div class="ts" style="${r.hoursLeft <= 6 ? 'color:var(--red)' : ''}">${left(r.hoursLeft)}</div>` : ''}</td><td style="padding:6px">${esc(r.createdBy) || '—'}</td>
      <td style="padding:6px">${r.status === 'activa' ? `<button class="btn btn-out btn-sm" data-rv-open="${r.unitId}" data-imei="${esc(r.imei || '')}">Ver / cancelar</button>` : `<span class="ts">${esc(r.cancelReason || (r.saleId ? 'Venta #' + r.saleId : ''))}</span>`}</td></tr>`).join('');
    openModal(`<div class="modal-title">Reservas de equipos</div><div class="modal-sub">Equipos apartados para un cliente. Se liberan solos al vencer.</div>
      <div class="flex" style="gap:8px;align-items:center;margin:10px 0"><label class="lbl" for="rvl-status" style="margin:0">Ver</label><select class="inp" id="rvl-status" style="width:auto">${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${k === status ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div style="max-height:52vh;overflow:auto">${rows ? `<table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr><th style="text-align:left;padding:6px">Equipo</th><th style="text-align:left;padding:6px">Cliente</th><th style="text-align:left;padding:6px">Vence</th><th style="text-align:left;padding:6px">Reservó</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="ts" style="padding:12px">No hay reservas en este estado.</div>'}</div>
      <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cerrar</button></div>`, 'inv-mobile-modal');
    document.getElementById('rvl-status').addEventListener('change', e => paintList(e.target.value));
    document.querySelectorAll('[data-rv-open]').forEach(b => b.addEventListener('click', () => {
      const r = res.data.find(x => Number(x.unitId) === Number(b.dataset.rvOpen) && x.status === 'activa');
      window.openUnitReservation({ unitId: r.unitId, title: r.imei || '#' + r.unitId, reservation: r, onClose: () => paintList(status) });
    }));
  }
  window.openReservationsList = () => paintList('activa');
})();
