'use strict';

// Pantalla de administrador: activar el inventario por sucursal y asignar terminales.
// Solo presenta lo que devuelve el servidor (inventoryBranch:*); no calcula ni decide nada.
(function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const userId = () => (window._currentUser || JSON.parse(sessionStorage.getItem('vp_user') || 'null'))?.id;
  const productName = id => (window.DB?.products || []).find(p => Number(p.id) === Number(id))?.name || `Producto #${id}`;
  let status = null;

  function branchOptions(selected) {
    return (status.branches || []).filter(b => b.active)
      .map(b => `<option value="${b.id}" ${Number(selected) === Number(b.id) ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
  }

  function renderActive() {
    const main = status.branches.find(b => b.id === status.openedBranchId);
    const rows = status.terminals.map(t => `<tr style="border-top:0.5px solid var(--line2)">
      <td style="padding:6px;font-family:var(--mono);font-size:11px">${esc(t.terminalId)}${t.current ? ' <span class="badge n">Esta terminal</span>' : ''}</td>
      <td style="padding:6px"><select class="inp" data-terminal="${esc(t.terminalId)}">${branchOptions(t.branchId)}</select></td></tr>`).join('');
    return `<div class="modal-title">Inventario por sucursal</div>
      <div class="modal-sub">Activo desde la apertura. Sucursal principal: <strong>${esc(main?.name || '—')}</strong>.</div>
      <div class="alrt b" style="margin:12px 0"><div class="alrt-dot b"></div><div class="alrt-sub">Cada terminal vende, recibe y cuenta en la sucursal asignada. Una terminal sin sucursal no puede mover inventario.</div></div>
      <div class="lbl" style="margin-top:8px">Terminales conocidas</div>
      <table style="width:100%;border-collapse:collapse;font-size:12px"><tbody>${rows || '<tr><td class="ts" style="padding:8px">Aún no hay terminales registradas.</td></tr>'}</tbody></table>
      <div class="ts" style="margin-top:10px">El conteo físico cuenta la sucursal de la terminal donde se hace.</div>
      <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cerrar</button>
        <button class="btn btn-dark" id="ibr-transfer">Trasladar inventario</button></div>`;
  }

  function renderInactive() {
    const issues = status.reconciliation?.issues || [];
    const reservations = status.reservations || [];
    const issueRows = issues.map(i => `<li>${esc(productName(i.productId))}: ${i.reason === 'reservations_exceed_stock' ? `reservado ${Number(i.checkoutReserved || 0) + Number(i.serviceReserved || 0)} y hay ${i.physical}` : 'existencia inválida'}</li>`).join('');
    const terminalRows = status.terminals.map(t => `<li style="font-family:var(--mono);font-size:11px">${esc(t.terminalId)}${t.current ? ' (esta terminal)' : ''}</li>`).join('');
    return `<div class="modal-title">Activar inventario por sucursal</div>
      <div class="modal-sub">Separa las existencias por sucursal. Es un paso que no se deshace desde la app.</div>
      <div class="alrt a" style="margin:12px 0"><div class="alrt-dot a"></div><div class="alrt-sub">
        Todo el inventario actual (${status.totals.productsWithStock} producto(s) con existencias y ${status.totals.unitsInStock} equipo(s) con IMEI/serial) pasa a la <strong>sucursal principal</strong> que elijas.
        Las facturas y movimientos anteriores <strong>no</strong> se asignan a ninguna sucursal. Antes de activar se guarda un respaldo completo.</div></div>
      ${issues.length ? `<div class="alrt r" style="margin:12px 0"><div class="alrt-dot r"></div><div class="alrt-sub"><strong>Hay que corregir esto antes de activar:</strong><ul style="margin:6px 0 0 16px">${issueRows}</ul></div></div>` : ''}
      <div class="fg"><label class="lbl" for="ibr-branch">Sucursal principal</label>
        <select class="inp" id="ibr-branch">${branchOptions(null) || ''}</select>
        ${(status.branches || []).some(b => b.active) ? '' : '<div class="ts" style="margin-top:6px">Crea y activa una sucursal en el módulo Sucursales para continuar.</div>'}</div>
      <div class="ts" style="margin:8px 0"><strong>${reservations.length}</strong> reserva(s) vigente(s) de preventa y taller se asignarán a esa sucursal.</div>
      <details style="margin:8px 0"><summary>Terminales que quedarán en esa sucursal (${status.terminals.length})</summary><ul style="margin:6px 0 0 16px">${terminalRows || '<li class="ts">Ninguna conocida todavía; asígnalas después.</li>'}</ul></details>
      <div class="fg"><label class="lbl" for="ibr-confirm">Escribe ACTIVAR para confirmar</label><input class="inp" id="ibr-confirm" autocomplete="off" data-uppercase="off" placeholder="ACTIVAR"></div>
      <div id="ibr-msg" class="ts" style="min-height:18px"></div>
      <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cancelar</button>
        <button class="btn btn-dark" id="ibr-go" ${status.canOpen ? '' : 'disabled'}>Activar</button></div>`;
  }

  function bind() {
    const go = document.getElementById('ibr-go');
    if (go) go.addEventListener('click', async () => {
      const branchId = Number(document.getElementById('ibr-branch')?.value);
      const confirm = String(document.getElementById('ibr-confirm')?.value || '').trim();
      const msg = document.getElementById('ibr-msg');
      if (!branchId) { msg.textContent = 'Elige la sucursal principal.'; return; }
      if (confirm !== 'ACTIVAR') { msg.textContent = 'Escribe ACTIVAR tal cual para confirmar.'; return; }
      go.disabled = true; msg.textContent = 'Guardando respaldo y activando…';
      const res = await window.api.inventoryBranch.activate({ requestUserId: userId(), branchId, confirm }).catch(e => ({ ok: false, error: e.message }));
      if (!res?.ok) { go.disabled = false; msg.style.color = 'var(--red)'; msg.textContent = res?.error || 'No se pudo activar. No se cambió nada.'; return; }
      closeModal();
      if (typeof toast === 'function') toast(`Inventario por sucursal activado. Respaldo: ${res.data.backupFile}`, 'ok');
      if (typeof reloadProducts === 'function') await reloadProducts();
    });
    document.getElementById('ibr-transfer')?.addEventListener('click', () => window.openInvTransferPanel());
    document.querySelectorAll('select[data-terminal]').forEach(select => select.addEventListener('change', async () => {
      const res = await window.api.inventoryBranch.assignTerminal({ requestUserId: userId(), terminalId: select.dataset.terminal, branchId: Number(select.value) })
        .catch(e => ({ ok: false, error: e.message }));
      if (typeof toast === 'function') toast(res?.ok ? 'Terminal asignada' : (res?.error || 'No se pudo asignar'), res?.ok ? 'ok' : 'err');
    }));
  }

  // ── Traslados ────────────────────────────────────────────────────────────
  let transfer = null;
  const newOperationId = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `op-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const num = value => Number(value || 0).toLocaleString('es-DO', { maximumFractionDigits: 3 });

  function transferMatches(query) {
    const q = String(query || '').trim().toLowerCase();
    if (q.length < 2) return [];
    return (window.DB?.products || []).filter(p => p.active !== 0 && [p.name, p.code, p.barcode, p.brand, p.model]
      .some(v => String(v || '').toLowerCase().includes(q))).slice(0, 20);
  }

  function renderTransfer() {
    const t = transfer;
    const branchOpts = id => (t.branches || []).filter(b => b.active)
      .map(b => `<option value="${b.id}" ${Number(id) === Number(b.id) ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
    const stock = t.stock;
    const table = stock ? `<table style="width:100%;border-collapse:collapse;font-size:12px;margin:8px 0">
      <thead><tr><th style="text-align:left;padding:4px">Sucursal</th><th style="text-align:right;padding:4px">Existencia</th><th style="text-align:right;padding:4px">Disponible</th></tr></thead>
      <tbody>${stock.branches.map(b => `<tr style="border-top:0.5px solid var(--line2)"><td style="padding:4px">${esc(b.name)}</td><td style="padding:4px;text-align:right">${num(b.quantity)}</td><td style="padding:4px;text-align:right">${num(b.available)}</td></tr>`).join('')}</tbody></table>
      <div class="ts">«Disponible» descuenta lo reservado por preventa y taller; lo reservado no se puede trasladar.</div>` : '';
    const units = stock?.product.serialized
      ? `<div class="fg"><label class="lbl" for="itr-unit">Equipo a trasladar</label><select class="inp" id="itr-unit"><option value="">Elige un equipo…</option>${
        stock.units.filter(u => Number(u.branchId) === Number(t.from)).map(u => `<option value="${u.id}">${esc(u.imei || u.serial || ('#' + u.id))}${u.condition ? ' · ' + esc(u.condition) : ''}</option>`).join('')}</select></div>`
      : `<div class="fg"><label class="lbl" for="itr-qty">Cantidad</label><input class="inp" id="itr-qty" type="number" min="1" step="1" value="1"></div>`;
    const history = (t.history || []).slice(0, 8).map(r => `<tr style="border-top:0.5px solid var(--line2)"><td style="padding:4px">${esc(String(r.created_at || '').slice(0, 16))}</td>
      <td style="padding:4px">${esc(r.product_name)}${r.imei || r.serial ? ' · ' + esc(r.imei || r.serial) : ''}</td><td style="padding:4px">${esc(r.from_branch)} → ${esc(r.to_branch)}</td>
      <td style="padding:4px;text-align:right">${num(r.quantity)}</td></tr>`).join('');
    return `<div class="modal-title">Trasladar inventario</div>
      <div class="modal-sub">Mueve existencias de una sucursal a otra. El traslado es inmediato y queda registrado.</div>
      <div class="fg"><label class="lbl" for="itr-search">Producto</label>
        <input class="inp" id="itr-search" autocomplete="off" placeholder="Nombre, código o marca" value="${esc(t.query || '')}">
        <div id="itr-results" style="display:grid;gap:4px;margin-top:6px">${(t.matches || []).map(p => `<button type="button" class="btn btn-out btn-sm" style="text-align:left" data-pick="${p.id}">${esc(p.name)} <span class="ts">${esc(p.code || '')}</span></button>`).join('')}</div></div>
      ${stock ? `<div style="font-weight:700;margin-top:6px">${esc(stock.product.name)}</div>${table}
        <div class="g2"><div class="fg"><label class="lbl" for="itr-from">Desde</label><select class="inp" id="itr-from">${branchOpts(t.from)}</select></div>
        <div class="fg"><label class="lbl" for="itr-to">Hacia</label><select class="inp" id="itr-to">${branchOpts(t.to)}</select></div></div>
        ${units}
        <div class="fg"><label class="lbl" for="itr-reason">Motivo</label><input class="inp" id="itr-reason" maxlength="300" placeholder="Ej.: reposición de vitrina"></div>` : ''}
      <div id="itr-msg" class="ts" style="min-height:18px"></div>
      ${history ? `<details style="margin-top:8px"><summary>Últimos traslados</summary><table style="width:100%;border-collapse:collapse;font-size:11px;margin-top:6px"><tbody>${history}</tbody></table></details>` : ''}
      <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cerrar</button>
        ${stock ? '<button class="btn btn-dark" id="itr-go">Trasladar</button>' : ''}</div>`;
  }

  async function loadProduct(productId) {
    const res = await window.api.inventoryBranch.productStock({ requestUserId: userId(), productId }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { setTransferMessage(res?.error || 'No se pudo consultar el producto', true); return; }
    transfer.stock = res.data; transfer.matches = [];
    const mine = transfer.branches.find(b => b.id === transfer.terminalBranchId && b.active) || transfer.branches.find(b => b.active);
    transfer.from = transfer.from || mine?.id;
    transfer.to = transfer.to && transfer.to !== transfer.from ? transfer.to : (transfer.branches.find(b => b.active && b.id !== transfer.from)?.id || null);
    paintTransfer();
  }

  function setTransferMessage(text, bad) {
    const el = document.getElementById('itr-msg'); if (!el) return;
    el.style.color = bad ? 'var(--red)' : ''; el.textContent = text;
  }

  function paintTransfer() {
    openModal(renderTransfer(), 'inv-mobile-modal');
    const search = document.getElementById('itr-search');
    const bindPicks = () => document.querySelectorAll('[data-pick]').forEach(btn => btn.addEventListener('click', () => loadProduct(Number(btn.dataset.pick))));
    search?.addEventListener('input', () => {
      transfer.query = search.value; transfer.matches = transferMatches(search.value);
      document.getElementById('itr-results').innerHTML = transfer.matches.map(p => `<button type="button" class="btn btn-out btn-sm" style="text-align:left" data-pick="${p.id}">${esc(p.name)} <span class="ts">${esc(p.code || '')}</span></button>`).join('');
      bindPicks();
    });
    bindPicks();
    document.getElementById('itr-from')?.addEventListener('change', e => { transfer.from = Number(e.target.value); paintTransfer(); });
    document.getElementById('itr-to')?.addEventListener('change', e => { transfer.to = Number(e.target.value); });
    document.getElementById('itr-go')?.addEventListener('click', submitTransfer);
  }

  async function submitTransfer() {
    const stock = transfer.stock;
    const from = Number(document.getElementById('itr-from').value), to = Number(document.getElementById('itr-to').value);
    const reason = String(document.getElementById('itr-reason').value || '').trim();
    const unitId = stock.product.serialized ? Number(document.getElementById('itr-unit')?.value) : null;
    const quantity = stock.product.serialized ? 1 : Number(document.getElementById('itr-qty')?.value);
    if (!from || !to || from === to) return setTransferMessage('Elige sucursales distintas de origen y destino.', true);
    if (stock.product.serialized && !unitId) return setTransferMessage('Elige el equipo a trasladar.', true);
    if (!stock.product.serialized && !(quantity > 0)) return setTransferMessage('Indica una cantidad mayor que cero.', true);
    if (reason.length < 3) return setTransferMessage('Escribe el motivo (mínimo 3 letras).', true);
    const go = document.getElementById('itr-go'); go.disabled = true; setTransferMessage('Trasladando…');
    const res = await window.api.inventoryBranch.transfer({ requestUserId: userId(), operationId: transfer.operationId,
      productId: stock.product.id, unitId, quantity, fromBranchId: from, toBranchId: to, reason }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { go.disabled = false; return setTransferMessage(res?.error || 'No se pudo trasladar. No se cambió nada.', true); }
    if (typeof toast === 'function') toast(res.repeated ? 'Ese traslado ya estaba registrado' : 'Traslado registrado', 'ok');
    if (typeof reloadProducts === 'function') await reloadProducts();
    transfer.operationId = newOperationId(); transfer.from = from; transfer.to = to;
    const history = await window.api.inventoryBranch.transfers({ requestUserId: userId(), limit: 8 }).catch(() => null);
    transfer.history = history?.ok ? history.data : transfer.history;
    await loadProduct(stock.product.id);
    setTransferMessage('Traslado registrado.');
  }

  window.openInvTransferPanel = async function openInvTransferPanel() {
    const [statusRes, history] = await Promise.all([
      window.api.inventoryBranch.status({ requestUserId: userId() }).catch(e => ({ ok: false, error: e.message })),
      window.api.inventoryBranch.transfers({ requestUserId: userId(), limit: 8 }).catch(() => null),
    ]);
    if (!statusRes?.ok) { if (typeof toast === 'function') toast(statusRes?.error || 'No se pudo abrir los traslados', 'err'); return; }
    if (!statusRes.data.active) { if (typeof toast === 'function') toast('Activa primero el inventario por sucursal', 'err'); return; }
    const current = statusRes.data.terminals.find(t => t.current);
    transfer = { branches: statusRes.data.branches, terminalBranchId: current?.branchId || statusRes.data.openedBranchId, operationId: newOperationId(),
      history: history?.ok ? history.data : [], matches: [], query: '', stock: null, from: null, to: null };
    paintTransfer();
  };

  window.openInvBranchPanel = async function openInvBranchPanel() {
    const res = await window.api.inventoryBranch.status({ requestUserId: userId() }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { if (typeof toast === 'function') toast(res?.error || 'No se pudo consultar el inventario por sucursal', 'err'); return; }
    status = res.data;
    openModal(status.active ? renderActive() : renderInactive(), 'inv-mobile-modal');
    bind();
  };
})();
