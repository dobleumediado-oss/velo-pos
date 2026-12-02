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
      <div class="ts" style="margin-top:10px">Los traslados entre sucursales y el conteo por sucursal ya funcionan en el servidor; sus pantallas llegan después.</div>
      <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cerrar</button></div>`;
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
    document.querySelectorAll('select[data-terminal]').forEach(select => select.addEventListener('change', async () => {
      const res = await window.api.inventoryBranch.assignTerminal({ requestUserId: userId(), terminalId: select.dataset.terminal, branchId: Number(select.value) })
        .catch(e => ({ ok: false, error: e.message }));
      if (typeof toast === 'function') toast(res?.ok ? 'Terminal asignada' : (res?.error || 'No se pudo asignar'), res?.ok ? 'ok' : 'err');
    }));
  }

  window.openInvBranchPanel = async function openInvBranchPanel() {
    const res = await window.api.inventoryBranch.status({ requestUserId: userId() }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { if (typeof toast === 'function') toast(res?.error || 'No se pudo consultar el inventario por sucursal', 'err'); return; }
    status = res.data;
    openModal(status.active ? renderActive() : renderInactive(), 'inv-mobile-modal');
    bind();
  };
})();
