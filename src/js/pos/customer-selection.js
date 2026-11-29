// Selección de clientes: colaboradores explícitos y reglas existentes por pantalla.
(window.VeloPOSModules ||= {}).customers = function createCustomerSelection({ getCustomers, getDocument,
  currentInv, searchNorm, digitsOf, matchText, posEscHtml, fmt, svg, _setPosPmode, renderInvTabs, renderCart, toast, posScheduleWorkspaceSave, calcTotals, cbrRefreshTotals, cbrDocHint }) {
  function clearContact(inv) {
  inv.cliContactId = null;
  inv.cliContactName = '';
  inv.cliContactRole = '';
  inv.cliContactPhone = '';
  }
  function clearBranch(inv) {
  inv.cliBranchId = null;
  inv.cliBranchName = '';
  inv.cliBranchCode = '';
  inv.cliBranchAddress = '';
  inv.cliBranchPhone = '';
  }
  function pvCustomerMatches(customer, query) {
    if (!customer || customer.active === 0 || Number(customer.id) === 1) return false;
    const term = searchNorm(query);
    const termDigits = digitsOf(query);
    if (!term && !termDigits) return true;

    const searchable = searchNorm([
      customer.name, customer.trade_name, customer.rnc, customer.phone, customer.email, customer.billing_email,
      ...(customer.phones || []).map(p => p.phone),
    ].filter(Boolean).join(' '));
    if (term && matchText(searchable, term)) return true;
    return termDigits.length > 0 && [customer.rnc, customer.phone, ...(customer.phones || []).map(p => p.phone)]
      .some(value => digitsOf(value).includes(termDigits));
  }

  function pvContactMatches(contact, query) {
    const term = searchNorm(query);
    const termDigits = digitsOf(query);
    const searchable = searchNorm([contact?.name, contact?.role, contact?.email].filter(Boolean).join(' '));
    if (term && matchText(searchable, term)) return true;
    return termDigits.length > 0 && [contact?.document, contact?.phone]
      .some(value => digitsOf(value).includes(termDigits));
  }

  function pvCustomerOptions(query, showAll = false) {
    const typed = String(query || '').trim();
    const options = [];
    for (const customer of (getCustomers() || [])) {
      if (!customer || customer.active === 0 || Number(customer.id) === 1) continue;
      if (showAll || pvCustomerMatches(customer, typed)) options.push({ customer, contact: null });
      if (!showAll && typed) {
        for (const contact of (customer.contacts || [])) {
          if (contact.active !== 0 && contact.can_order !== 0 && pvContactMatches(contact, typed)) options.push({ customer, contact });
        }
      }
      if (options.length >= 10) break;
    }
    return options.slice(0, 10);
  }

  function renderPOSCustomerSelection() {
    const inv = currentInv();
    const input = getDocument().getElementById('pos-customer-search');
    const state = getDocument().getElementById('pos-customer-state');
    const customer = (getCustomers() || []).find(c => Number(c.id) === Number(inv.cliId));
    const contact = (customer?.contacts || []).find(c => Number(c.id) === Number(inv.cliContactId));
    if (input) input.value = Number(inv.cliId) !== 1 && customer ? customer.name : 'Consumidor Final';
    // Velo Experience (F9): aro de confirmación al cambiar de cliente (src/js/pos/pulse.js).
    window.VeloPOSPulse?.customer(inv);
    if (state) {
      if (Number(inv.cliId) !== 1 && customer) {
        state.style.color = 'var(--green)';
        state.textContent = `${customer.customer_type === 'company' ? 'Empresa' : 'Cliente'}: ${customer.name}` +
          `${contact ? ` · ${contact.name}` : ''}${inv.cliBranchName ? ` · Entregar en: ${inv.cliBranchName}` : ''} · ${inv.pmode === 'wholesale' ? 'Mayorista' : 'Detalle'}`;
        state.title = state.textContent;
      } else {
        state.style.color = 'var(--muted)';
        state.textContent = 'Consumidor Final · Precio detalle';
        state.title = state.textContent;
      }
    }
    renderPOSBranchSelection(customer);
  }

  function renderPOSBranchSelection(customer) {
    const bar = getDocument().getElementById('pos-branch-bar');
    if (!bar) return;
    const inv = currentInv();
    const branches = (customer?.customer_type === 'company' ? (customer.branches || []) : [])
      .filter(b => b.active !== 0);
    if (!branches.length) {
      bar.style.display = 'none';
      bar.innerHTML = '';
      if (inv.cliBranchId) { inv.cliBranchId = null; inv.cliBranchName = ''; }
      return;
    }
    bar.style.display = 'flex';
    const locked = !!inv.checkoutOrderId;
    bar.innerHTML = `
    <span style="font-size:11px;color:var(--muted);font-weight:600;flex-shrink:0">Sucursal de entrega:</span>
    <select class="inp" style="flex:1;min-width:0;max-width:340px;font-size:12px;padding:5px 8px"
            ${locked ? 'disabled' : ''} onchange="posSelectBranch(this.value)">
      <option value="">Casa matriz / sin sucursal específica</option>
      ${branches.map(b => `<option value="${b.id}" ${Number(inv.cliBranchId) === Number(b.id) ? 'selected' : ''}>
        ${posEscHtml(b.name)}${b.code ? ` (Est. ${posEscHtml(b.code)})` : ''}${b.address ? ` · ${posEscHtml(b.address)}` : ''}
      </option>`).join('')}
    </select>`;
  }

  function posSelectBranch(branchId) {
    const inv = currentInv();
    if (inv.checkoutOrderId) return;
    const customer = (getCustomers() || []).find(c => Number(c.id) === Number(inv.cliId));
    const branch = (customer?.branches || []).find(b => Number(b.id) === Number(branchId) && b.active !== 0);
    inv.cliBranchId = branch?.id || null;
    inv.cliBranchName = branch?.name || '';
    inv.cliBranchCode = branch?.code || '';
    inv.cliBranchAddress = branch?.address || '';
    inv.cliBranchPhone = branch?.phone || '';
    renderPOSCustomerSelection();
    if (typeof posScheduleWorkspaceSave === 'function') posScheduleWorkspaceSave();
  }

  function posFilterCustomers(query, showAll = false) {
    const dd = getDocument().getElementById('pos-customer-dd');
    if (!dd) return;
    const inv = currentInv();
    const typed = String(query || '').trim();
    const selected = (getCustomers() || []).find(c => Number(c.id) === Number(inv.cliId));
    const stillSelected = selected && Number(selected.id) !== 1 &&
      searchNorm(selected.name) === searchNorm(typed);

    if (!showAll && !stillSelected) {
      const hadRegisteredCustomer = Number(inv.cliId) !== 1;
      inv.cliId = 1;
      inv.cliName = typed || 'Consumidor Final';
      inv.cliCedula = '';
      inv.cliPhone = '';
      inv.cliPhoneType = 'celular';
      inv.cliPhoneId = null;
      clearContact(inv);
      clearBranch(inv);
      if (hadRegisteredCustomer) _setPosPmode('retail');
      const state = getDocument().getElementById('pos-customer-state');
      if (state) {
        state.style.color = typed ? 'var(--amber)' : 'var(--muted)';
        state.textContent = typed ? 'Selecciona un resultado para vincularlo' : 'Consumidor Final · Precio detalle';
      }
    }

    const normalized = searchNorm(typed);
    const showConsumerFinal = !normalized || normalized === 'consumidor final';
    const matches = pvCustomerOptions(showConsumerFinal && showAll ? '' : typed, showConsumerFinal && showAll);
    let html = showConsumerFinal ? `
    <div class="cli-opt" onmousedown="event.preventDefault()" onclick="posSelectCustomer(1)">
      <div class="cli-opt-name">Consumidor Final</div>
      <div class="cli-opt-meta">Venta sin cliente registrado · precio detalle</div>
    </div>` : '';
    html += matches.map(({ customer: c, contact }) => `
    <div class="cli-opt" onmousedown="event.preventDefault()" onclick="posSelectCustomer(${Number(c.id)},${contact ? Number(contact.id) : 'null'})">
      <div class="cli-opt-name">${contact
          ? `${posEscHtml(contact.name)} <span class="badge b">Representante</span>`
          : posEscHtml(c.name)}
        <span style="font-size:10px;color:${c.preferred_price_mode === 'wholesale' ? 'var(--blue)' : 'var(--muted)'};margin-left:6px">
          ${c.preferred_price_mode === 'wholesale' ? 'Mayorista' : 'Detalle'}
        </span>
      </div>
      <div class="cli-opt-meta">${contact
          ? `${posEscHtml(contact.role || 'Sin cargo')} · ${posEscHtml(c.name)} · ${posEscHtml(contact.phone || 'Sin teléfono')}`
          : `${posEscHtml(c.customer_type === 'company' ? 'Empresa' : 'Persona')} · ${posEscHtml(c.rnc || 'Sin RNC')} · ${posEscHtml(c.phone || 'Sin teléfono')}`}</div>
    </div>`).join('');
    if (!matches.length && !showConsumerFinal) {
      html = `<div class="cli-opt" style="cursor:default">
      <div class="cli-opt-name" style="color:var(--muted)">No se encontró “${posEscHtml(typed)}”</div>
      <div class="cli-opt-meta">Busca por nombre, documento, teléfono o representante</div>
    </div>`;
    }
    dd.innerHTML = html;
    dd.classList.toggle('show', Boolean(html));
  }

  function posSelectCustomer(id, contactId = null) {
    const inv = currentInv();
    if (inv.checkoutOrderId) {
      toast('La identidad de una orden enviada a caja no puede modificarse', 'w');
      return;
    }
    getDocument().getElementById('pos-customer-dd')?.classList.remove('show');
    if (Number(id) === 1) {
      inv.cliId = 1;
      inv.cliName = 'Consumidor Final';
      inv.cliCedula = '';
      clearContact(inv);
      clearBranch(inv);
      _setPosPmode('retail');
      renderPOSCustomerSelection();
      return;
    }
    const customer = (getCustomers() || []).find(c => Number(c.id) === Number(id) && c.active !== 0);
    if (!customer) return;
    const contact = (customer.contacts || []).find(c =>
      Number(c.id) === Number(contactId) && c.active !== 0 && c.can_order !== 0
    );
    inv.cliId = customer.id;
    inv.cliName = customer.name;
    inv.cliCedula = customer.rnc || '';
    const primaryPhone = (customer.phones || []).find(p => p.is_primary) || (customer.phones || [])[0] || null;
    inv.cliPhone = primaryPhone?.phone || customer.phone || '';
    inv.cliPhoneType = primaryPhone?.phone_type || 'telefono';
    inv.cliPhoneId = primaryPhone?.id || null;
    inv.cliContactId = contact?.id || null;
    inv.cliContactName = contact?.name || '';
    inv.cliContactRole = contact?.role || '';
    inv.cliContactPhone = contact?.phone || '';
    // Al elegir (o reelegir) una empresa, la sucursal previa no aplica: se limpia
    // y el cajero elige la de entrega en su selector propio.
    clearBranch(inv);
    _setPosPmode(customer.preferred_price_mode === 'wholesale' ? 'wholesale' : 'retail');
    renderPOSCustomerSelection();
    toast(`✓ ${customer.name}${contact ? ` · ${contact.name}` : ''} · precio ${inv.pmode === 'wholesale' ? 'mayorista' : 'detalle'}`);
  }

  function pvUpdateCustomerState(customer = null, occasionalName = '', contact = null) {
    const el = getDocument().getElementById('pv-customer-selected');
    if (!el) return;
    if (customer && Number(customer.id) !== 1) {
      el.className = 'is-registered';
      el.innerHTML = `${svg('check')} ${customer.customer_type === 'company' ? 'Empresa' : 'Cliente'} seleccionado${contact ? ` · ${posEscHtml(contact.name)}` : ''}`;
    } else if (occasionalName && searchNorm(occasionalName) !== 'consumidor final') {
      el.className = '';
      el.textContent = 'Cliente ocasional — no vinculado al registro de clientes';
    } else {
      el.className = '';
      el.textContent = 'Venta a Consumidor Final';
    }
  }

  function pvFilterCustomers(query, showAll = false) {
    const dd = getDocument().getElementById('pv-customer-dd');
    if (!dd) return;
    const inv = currentInv();
    const typed = String(query || '').trim();
    const selected = (getCustomers() || []).find(c => Number(c.id) === Number(inv.cliId));
    const stillSelected = selected && Number(selected.id) !== 1 &&
      searchNorm(selected.name) === searchNorm(typed);

    // En cuanto se modifica el texto, ya no se debe conservar silenciosamente el
    // ID ni el documento del cliente que estaba seleccionado antes.
    if (!stillSelected) {
      const hadRegisteredCustomer = Number(inv.cliId) !== 1;
      inv.cliId = 1;
      inv.cliName = typed || 'Consumidor Final';
      clearContact(inv);
      clearBranch(inv);
      if (hadRegisteredCustomer) {
        inv.cliCedula = '';
        const rnc = getDocument().getElementById('pv-customer-rnc');
        if (rnc) rnc.value = '';
        renderInvTabs();
        renderCart();
      }
      pvUpdateCustomerState(null, inv.cliName);
    } else {
      const contact = (selected.contacts || []).find(c => Number(c.id) === Number(inv.cliContactId));
      pvUpdateCustomerState(selected, '', contact);
    }

    const normalized = searchNorm(typed);
    const showConsumerFinal = !normalized || normalized === 'consumidor final';
    const matches = pvCustomerOptions(showConsumerFinal && showAll ? '' : typed, showConsumerFinal && showAll);

    let html = showConsumerFinal ? `
    <div class="cli-opt" onmousedown="event.preventDefault()" onclick="pvSelectCustomer(1)">
      <div class="cli-opt-name">Consumidor Final</div>
      <div class="cli-opt-meta">Continuar sin vincular un cliente registrado</div>
    </div>` : '';

    html += matches.map(({ customer: c, contact }) => `
    <div class="cli-opt" onmousedown="event.preventDefault()" onclick="pvSelectCustomer(${Number(c.id)},${contact ? Number(contact.id) : 'null'})">
      <div class="cli-opt-name">${contact ? `${posEscHtml(contact.name)} <span class="badge b">Representante</span>` : posEscHtml(c.name)}
        ${Number(c.balance) > 0 ? `<span class="pv-customer-balance">Bal: ${fmt(c.balance)}</span>` : ''}
      </div>
      <div class="cli-opt-meta">${contact
          ? `${posEscHtml(contact.role || 'Sin cargo')} · ${posEscHtml(c.name)} · ${posEscHtml(contact.phone || 'Sin teléfono')}`
          : `${posEscHtml(c.customer_type === 'company' ? 'Empresa' : 'Persona')} · ${posEscHtml(c.rnc || 'Sin RNC')} · ${posEscHtml(c.phone || 'Sin teléfono')}`}</div>
    </div>`).join('');

    if (!matches.length && !showConsumerFinal) {
      html = `
      <div class="cli-opt" style="cursor:default" onmousedown="event.preventDefault()"
           onclick="document.getElementById('pv-customer-dd')?.classList.remove('show');document.getElementById('pv-customer-rnc')?.focus()">
        <div class="cli-opt-name" style="color:var(--muted)">No se encontró “${posEscHtml(typed)}”</div>
        <div class="cli-opt-meta">Puedes continuar como cliente ocasional o buscar con otro dato</div>
      </div>`;
    }

    dd.innerHTML = html;
    dd.classList.toggle('show', Boolean(html));
  }

  function pvSelectCustomer(id, contactId = null) {
    const inv = currentInv();
    const nameInput = getDocument().getElementById('pv-customer-search');
    const rncInput = getDocument().getElementById('pv-customer-rnc');
    const dd = getDocument().getElementById('pv-customer-dd');

    if (Number(id) === 1) {
      inv.cliId = 1;
      inv.cliName = 'Consumidor Final';
      inv.cliCedula = '';
      clearContact(inv);
      clearBranch(inv);
      if (nameInput) nameInput.value = inv.cliName;
      if (rncInput) rncInput.value = '';
      pvUpdateCustomerState();
      dd?.classList.remove('show');
      renderInvTabs();
      renderCart();
      return;
    }

    const customer = (getCustomers() || []).find(c => Number(c.id) === Number(id));
    if (!customer) return;
    inv.cliId = customer.id;
    inv.cliName = customer.name;
    inv.cliCedula = customer.rnc || '';
    const contact = (customer.contacts || []).find(c => Number(c.id) === Number(contactId) && c.can_order !== 0);
    inv.cliContactId = contact?.id || null;
    inv.cliContactName = contact?.name || '';
    inv.cliContactRole = contact?.role || '';
    inv.cliContactPhone = contact?.phone || '';
    clearBranch(inv);
    inv.pmode = customer.preferred_price_mode === 'wholesale' ? 'wholesale' : 'retail';
    if (nameInput) nameInput.value = customer.name;
    if (rncInput) rncInput.value = customer.rnc || '';
    pvUpdateCustomerState(customer, '', contact);
    dd?.classList.remove('show');
    renderInvTabs();
    renderCart();
  }

  function cbrFilterCli(q) {
    const dd = getDocument().getElementById('cbr-cli-dd');
    if (!dd) return;
    const inv = currentInv();
    const selected = (getCustomers() || []).find(c => Number(c.id) === Number(inv.cliId));
    if (selected && searchNorm(selected.name) !== searchNorm(q)) {
      const oldTotal = calcTotals(inv).total;
      inv.cliId = 1;
      clearContact(inv);
      const contactEl = getDocument().getElementById('cbr-contact-selected');
      if (contactEl) contactEl.style.display = 'none';
      _setPosPmode('retail');
      cbrRefreshTotals(oldTotal);
    }
    if (!q.trim() || q.trim().toLowerCase() === 'consumidor final') {
      dd.classList.remove('show'); return;
    }
    const matches = pvCustomerOptions(q, false).slice(0, 8);

    if (!matches.length) {
      dd.innerHTML = `
      <div class="cli-opt" style="cursor:default" onclick="document.getElementById('cbr-cli-dd').classList.remove('show');document.getElementById('cbr-cedula')?.focus()">
        <div class="cli-opt-name" style="color:var(--muted);font-style:italic">
          "${posEscHtml(q)}" — cliente no registrado
        </div>
        <div class="cli-opt-meta" style="color:var(--muted2)">Toca aquí o continúa — se usará como cliente ocasional</div>
      </div>`;
      dd.classList.add('show');
      return;
    }

    dd.innerHTML = matches.map(({ customer: c, contact }) => `
    <div class="cli-opt" onclick="cbrSelectCli(${c.id},${contact ? contact.id : 'null'})">
      <div class="cli-opt-name">${contact ? `${posEscHtml(contact.name)} <span class="badge b">Representante</span>` : posEscHtml(c.name)}
        ${c.balance > 0
            ? `<span style="font-size:10px;color:var(--amber);margin-left:6px">
             Bal: ${fmt(c.balance)}</span>`
            : ''}
      </div>
      <div class="cli-opt-meta">
        ${contact
            ? `${posEscHtml(contact.role || 'Sin cargo')} · ${posEscHtml(c.name)} · ${posEscHtml(contact.phone || 'Sin teléfono')}`
            : `${posEscHtml(c.customer_type === 'company' ? 'Empresa' : 'Persona')} · ${posEscHtml(c.rnc || 'Sin RNC')} · ${posEscHtml(c.phone || 'Sin teléfono')}`}
      </div>
    </div>`).join('');
    dd.classList.add('show');
  }

  function cbrSelectCli(id, contactId = null) {
    const c = getCustomers().find(c => c.id === id);
    if (!c) return;
    const inv     = currentInv();
    const oldTotal = calcTotals(inv).total;
    inv.cliId     = c.id;
    inv.cliName   = c.name;
    inv.cliCedula = c.rnc || '';
    const primaryPhone = (c.phones || []).find(p => p.is_primary) || (c.phones || [])[0] || null;
    inv.cliPhone = primaryPhone?.phone || c.phone || '';
    inv.cliPhoneType = primaryPhone?.phone_type || 'telefono';
    inv.cliPhoneId = primaryPhone?.id || null;
    const contact = (c.contacts || []).find(item => Number(item.id) === Number(contactId));
    inv.cliContactId = contact?.id || null;
    inv.cliContactName = contact?.name || '';
    inv.cliContactRole = contact?.role || '';
    inv.cliContactPhone = contact?.phone || '';
    _setPosPmode(c.preferred_price_mode === 'wholesale' ? 'wholesale' : 'retail');
    const sn = getDocument().getElementById('cbr-name');
    const sc = getDocument().getElementById('cbr-cedula');
    if (sn) sn.value = c.name;
    if (sc) sc.value = c.rnc || '';
    const phoneEl = getDocument().getElementById('cbr-phone');
    const phoneTypeEl = getDocument().getElementById('cbr-phone-type');
    if (phoneEl) phoneEl.value = inv.cliPhone;
    if (phoneTypeEl) phoneTypeEl.value = inv.cliPhoneType;
    const contactEl = getDocument().getElementById('cbr-contact-selected');
    if (contactEl) {
      contactEl.style.display = contact ? 'block' : 'none';
      contactEl.innerHTML = contact
        ? `Solicitado por <strong>${posEscHtml(contact.name)}</strong>${contact.role ? ` · ${posEscHtml(contact.role)}` : ''}`
        : '';
    }
    getDocument().getElementById('cbr-cli-dd')?.classList.remove('show');
    cbrRefreshTotals(oldTotal);
    renderPOSCustomerSelection();
    cbrDocHint();
  }
  return { pvCustomerMatches, pvContactMatches, pvCustomerOptions, renderPOSCustomerSelection, renderPOSBranchSelection, posSelectBranch, posFilterCustomers, posSelectCustomer, pvUpdateCustomerState, pvFilterCustomers, pvSelectCustomer, cbrFilterCli, cbrSelectCli };
};
