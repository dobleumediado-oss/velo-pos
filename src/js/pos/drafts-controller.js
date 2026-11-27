// Coordinación de borradores: estado y servicios explícitos; sin IPC ni acceso a BD.
window.VeloPOSDrafts = function createDraftsController({ state,
  currentInv, posSaveDraft, toast, posDocumentLabel, removeInvoice, renderInvTabs, renderCart, renderPOSGrid, renderPOSCustomerSelection, posDeleteDraft, closeModal, openModal, posEscHtml, posTicketTitle, fmt, calcTotals, posConduceCanAccess, posListDrafts, posRegisteredCustomerName, posSetTab, _posWorkspaceCleanInvoice, renumberInvoices }) {
  function refreshViews() {
    renderInvTabs(); renderCart(); renderPOSGrid(); renderPOSCustomerSelection();
  }
  function posSaveCurrentDraft(closeAfter = false) {
    const inv = currentInv();
    const row = posSaveDraft(inv);
    if (!row) { toast('Agrega artículos o cargos antes de guardar el borrador', 'w'); return false; }
    toast(`✓ Borrador de ${posDocumentLabel(inv, true)} guardado`);
    if (closeAfter) {
      inv.draftId = '';
      removeInvoice(state.activeInvoice);
      refreshViews();
    } else {
      renderInvTabs(); renderCart();
    }
    return true;
  }

  function posCloseTabNow(idx) {
    removeInvoice(idx);
    refreshViews();
  }

  function posCloseTabWithoutSaving(idx, deleteSaved = false) {
    const inv = state.invoices[idx];
    if (deleteSaved && inv?.draftId) posDeleteDraft(inv.draftId);
    closeModal();
    posCloseTabNow(idx);
  }

  function posPromptCloseTab(idx) {
    const inv = state.invoices[idx];
    if (!inv || (!(inv.cart || []).length && !(inv.charges || []).length)) {
      posCloseTabNow(idx);
      return;
    }
    const saved = !!inv.draftId;
    openModal(`
    <div class="modal-title">¿Qué deseas hacer con este ${posDocumentLabel(inv, true)}?</div>
    <div class="modal-sub">${posEscHtml(posTicketTitle(inv))} · ${(inv.cart || []).length} artículo(s) · ${fmt(calcTotals(inv).total)}</div>
    <div class="alrt a" style="margin-top:14px"><div class="alrt-dot a"></div><div><div class="alrt-title">Todavía no es un documento confirmado</div><div class="alrt-sub">Guardarlo como borrador no cobra, no mueve inventario y no genera numeración fiscal.</div></div></div>
    <div class="modal-foot" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><button class="btn btn-ghost" onclick="closeModal()">Cancelar</button><div class="flex" style="gap:8px;flex-wrap:wrap">${saved ? `<button class="btn btn-out" style="color:var(--red)" onclick="posCloseTabWithoutSaving(${idx},true)">Eliminar borrador y cerrar</button><button class="btn btn-out" onclick="posCloseTabWithoutSaving(${idx},false)">Cerrar sin actualizar</button>` : `<button class="btn btn-out" style="color:var(--red)" onclick="posCloseTabWithoutSaving(${idx},false)">Cerrar sin guardar</button>`}<button class="btn btn-dark" onclick="closeModal();activeInvoice=${idx};posSaveCurrentDraft(true)">${saved ? 'Actualizar borrador y cerrar' : 'Guardar borrador y cerrar'}</button></div></div>`);
  }

  function posOpenDrafts() {
    const conduceAvailable = posConduceCanAccess();
    const drafts = posListDrafts().filter(row => conduceAvailable || row?.invoice?.itype !== 'conduce');
    const documentScope = conduceAvailable
      ? 'Facturas, cotizaciones y conduces'
      : 'Facturas y cotizaciones';
    openModal(`
    <div class="modal-title">Borradores del Punto de Venta</div>
    <div class="modal-sub">${documentScope} guardados en este equipo para continuar después.</div>
    <div style="margin-top:14px;max-height:55vh;overflow:auto">${drafts.length ? drafts.map(row => {
        const inv = row.invoice || {};
        const total = calcTotals(inv).total;
        const customer = posRegisteredCustomerName(inv) || inv.cliName || 'Consumidor Final';
        const date = new Date(Number(row.updatedAt || row.createdAt || Date.now())).toLocaleString('es-DO',{dateStyle:'short',timeStyle:'short'});
        return `<div class="card" style="padding:11px 12px;margin-bottom:8px"><div class="fxb" style="gap:10px"><div style="min-width:0"><div style="font-weight:700;font-size:12px">${posEscHtml(posDocumentLabel(inv))} · ${posEscHtml(customer)}</div><div style="font-size:10.5px;color:var(--muted2);margin-top:3px">${(inv.cart||[]).length} artículo(s) · ${fmt(total)} · Actualizado ${posEscHtml(date)}</div></div><div class="flex" style="gap:6px;flex-shrink:0"><button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="posRemoveSavedDraft('${row.id}')">Eliminar</button><button class="btn btn-dark btn-sm" onclick="posRestoreDraft('${row.id}')">Abrir</button></div></div></div>`;
      }).join('') : '<div class="cart-empty" style="min-height:180px"><p>No hay borradores guardados</p><span style="font-size:11px;color:var(--muted2)">Usa “Guardar borrador” desde el carrito.</span></div>'}</div>
    <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cerrar</button></div>`,'modal-lg');
  }

  function posRestoreDraft(draftId) {
    const row = posListDrafts().find(item => item.id === String(draftId));
    if (!row) { toast('El borrador ya no está disponible', 'w'); posOpenDrafts(); return; }
    if (row?.invoice?.itype === 'conduce' && !posConduceCanAccess()) {
      toast('Los conduces no están disponibles en esta edición', 'w');
      return;
    }
    const alreadyOpen = state.invoices.findIndex(inv => inv.draftId === row.id);
    if (alreadyOpen >= 0) {
      closeModal(); posSetTab(alreadyOpen); toast('Ese borrador ya estaba abierto'); return;
    }
    const current = currentInv();
    const replaceCurrent = !(current.cart || []).length && !(current.charges || []).length;
    if (!replaceCurrent && state.invoices.length >= 20) { toast('Cierra una pestaña antes de abrir otro borrador', 'w'); return; }
    const targetId = replaceCurrent ? current.id : state.invoices.length + 1;
    const restored = _posWorkspaceCleanInvoice(row.invoice, targetId);
    restored.draftId = row.id;
    restored.draftCreatedAt = Number(row.createdAt) || Date.now();
    restored.draftSavedAt = Number(row.updatedAt) || Date.now();
    if (replaceCurrent) state.invoices[state.activeInvoice] = restored;
    else { state.invoices.push(restored); state.activeInvoice = state.invoices.length - 1; renumberInvoices(); }
    closeModal();
    refreshViews();
    toast(`✓ Borrador de ${posDocumentLabel(restored, true)} abierto`);
  }

  function posRemoveSavedDraft(draftId) {
    if (!posDeleteDraft(draftId)) return;
    state.invoices.forEach(inv => { if (inv.draftId === draftId) { inv.draftId=''; inv.draftSavedAt=0; } });
    toast('Borrador eliminado');
    posOpenDrafts();
    renderInvTabs();
  }

  function posDiscardLinkedDraft(inv) {
    if (!inv?.draftId) return false;
    const deleted = posDeleteDraft(inv.draftId);
    inv.draftId = '';
    inv.draftCreatedAt = 0;
    inv.draftSavedAt = 0;
    return deleted;
  }
  return { posSaveCurrentDraft, posCloseTabNow, posCloseTabWithoutSaving, posPromptCloseTab, posOpenDrafts, posRestoreDraft, posRemoveSavedDraft, posDiscardLinkedDraft };
};
