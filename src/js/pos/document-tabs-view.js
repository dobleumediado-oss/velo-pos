const POS_DOCUMENT_LABELS = Object.freeze({ factura:'Factura', cotizacion:'Cotización', conduce:'Conduce' });

function posDocumentLabel(inv, lowercase = false) {
  const label = POS_DOCUMENT_LABELS[inv?.itype] || 'Factura';
  return lowercase ? label.toLowerCase() : label;
}

function posRegisteredCustomerName(inv) {
  return Number(inv?.cliId) !== 1 && String(inv?.cliName || '').trim()
    ? String(inv.cliName).trim() : '';
}

function posTicketTitle(inv, { tab = false } = {}) {
  const customerName = posRegisteredCustomerName(inv);
  if (customerName) return tab ? customerName : `${posDocumentLabel(inv)} · ${customerName}`;
  return `${posDocumentLabel(inv)} #${inv?.id || 1}`;
}

function renderInvTabs() {
  const wrap = document.getElementById('inv-tabs');
  if (!wrap) return;
  wrap.innerHTML = '';

  invoices.forEach((inv, idx) => {
    const total = calcTotals(inv).total;
    const tab   = document.createElement('div');
    tab.className = `inv-tab ${idx === activeInvoice ? 'on' : ''}`;
    const customerName = posRegisteredCustomerName(inv);
    tab.title = `${posDocumentLabel(inv)} #${inv.id}${customerName ? ` · ${customerName}` : ''}${inv.draftId ? ' · Borrador guardado' : ''}`;
    tab.innerHTML = `
      <span>${posEscHtml(posTicketTitle(inv,{tab:true}))}${total > 0 ? ' ' + fmt(total) : ''}${inv.draftId ? ' · ●' : ''}</span>
      <span class="inv-tab-close"
            onclick="event.stopPropagation();posRemoveTab(${idx})">×</span>`;
    tab.addEventListener('click', () => posSetTab(idx));
    wrap.appendChild(tab);
  });

  const addBtn = document.createElement('button');
  addBtn.className   = 'inv-tab-add';
  addBtn.title       = 'Nueva factura';
  addBtn.textContent = '+';
  addBtn.onclick     = () => { addInvoice(); renderInvTabs(); renderCart(); renderPOSGrid(); renderPOSCustomerSelection(); };
  wrap.appendChild(addBtn);
  const drafts = posListDrafts();
  const draftBtn = document.createElement('button');
  draftBtn.className = 'inv-tab-add';
  draftBtn.title = `${drafts.length} borrador(es) guardado(s)`;
  draftBtn.textContent = drafts.length ? `B${drafts.length}` : 'B';
  draftBtn.onclick = posOpenDrafts;
  wrap.appendChild(draftBtn);
}
