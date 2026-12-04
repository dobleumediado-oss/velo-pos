// ══════════════════════════════════════════════
// config.js — Módulo de Configuración
// ══════════════════════════════════════════════

// Usuario actual. Antes varias acciones (guardar usuario, backup, categorías)
// usaban `user` sin definirlo → ReferenceError que dejaba los botones sin efecto.
async function renderConfiguracion(el) {
  // Fluidez: doble-buffer. Se construye todo en un buffer desprendido mientras
  // corren los fetches (settings, versión, licencia, impresoras) y se hace un
  // swap atómico al final. El contenido viejo permanece visible → sin el blanco
  // "limpiar → esperar datos → contenido".
  const root = document.createElement('div');
  root.className = 'module-canvas';

  // ── Cargar datos necesarios ─────────────────
  const settings    = await window.api.settings.getAll();
  const versionInfo = await window.api.version.getInfo().catch(() => ({ ok: false }));
  const info        = versionInfo.ok ? versionInfo.data : {};
  const licResult   = await window.api.license.getStatus().catch(() => ({ ok: false }));
  const lic         = licResult.ok ? licResult.data : null;
  const isSA        = user?.role === 'superadmin';
  // La detección de dispositivos vive en Centro de impresión. Configuración no
  // espera al sistema operativo para poder abrir más rápido.
  const installedPrinters = [];
  // El logo puede gestionarlo el Administrador además del "Dev" (superadmin).
  // El backend ya lo permite (ADMIN_KEYS en main.js); aquí abrimos la UI.
  const isAdmin     = ['admin', 'superadmin'].includes(user?.role);

  // ── Header ──────────────────────────────────
  root.appendChild(h('div', { class: 'sec-hdr mobile-module-heading' },
    h('div', null,
      h('div', { class: 'sec-title' }, 'Configuración'),
      h('div', { class: 'sec-sub' }, `Velo POS v${info.appVersion || window._appVersion || '1.5.5'}`)
    ),
    h('button', {
      class: 'btn btn-green',
      onclick: guardarConfiguracion,
      html: `${svg('check')} Guardar cambios`
    })
  ));

  // ── Columnas ─────────────────────────────────
  const colLeft  = h('div', { style: 'display:flex;flex-direction:column;gap:16px;min-width:0' });
  const colRight = h('div', { style: 'display:flex;flex-direction:column;gap:16px;width:400px;flex-shrink:0' });
  const grid     = h('div', { class: 'mobile-stack-grid', style: 'display:grid;grid-template-columns:1fr 400px;gap:20px;align-items:start' });

  // ══════════════════════
  // COLUMNA IZQUIERDA
  // ══════════════════════

  if (isAdmin) {
    const printCenterCard = h('div', { class: 'card' });
    printCenterCard.innerHTML = `
      <div class="fxb">
        <div>
          <div class="card-title">Impresión</div>
          <div style="font-size:11px;color:var(--muted2);margin-top:4px">
            Impresoras, plantillas, rutas, calibración e historial están organizados en un solo lugar.
          </div>
        </div>
        <button class="btn btn-dark" onclick="routeTo('impresion')">${svg('print')} Abrir centro</button>
      </div>`;
    colLeft.appendChild(printCenterCard);

    // Configuración del sistema · cómo se guarda el texto escrito.
    const upperOn = String(settings?.text_uppercase ?? '1') !== '0';
    const caseCard = h('div', { class: 'card' });
    caseCard.innerHTML = `
      <div class="fxb" style="align-items:flex-start;gap:14px">
        <div>
          <div class="card-title">Escritura en MAYÚSCULAS</div>
          <div style="font-size:11px;color:var(--muted2);margin-top:4px;line-height:1.5">
            Activada: nombres, direcciones, descripciones y notas se guardan en mayúsculas, como hasta ahora.<br>
            Desactivada: se guarda tal como se escribe. Los códigos y códigos de barras siempre van en mayúsculas.<br>
            Lo ya guardado en mayúsculas no cambia. Si la vuelves a activar, lo escrito en minúsculas pasa a mayúsculas.
          </div>
        </div>
        <label style="display:flex;gap:8px;align-items:center;font-weight:700;white-space:nowrap;cursor:pointer">
          <input type="checkbox" id="cfg-text-uppercase" ${upperOn ? 'checked' : ''} onchange="cfgSetTextUppercase(this)"> Activada</label>
      </div>`;
    colLeft.appendChild(caseCard);
  }

  // ══════════════════════════════════════════════
  // PLANTILLAS DE IMPRESIÓN
  // Un solo estado: window._PA (plantilla activa)
  // Fuente de verdad: DB.settings.print_template
  // ══════════════════════════════════════════════

  // Variables de impresora — necesarias en todo el bloque
  const printerSaved  = settings?.printer || '';
  const printerType   = detectPrinterType(printerSaved);

  // Estado global de plantillas — siempre desde DB
  window._PA = settings?.print_template || 'termica_80_clasica';
  window._PT = window._PA.startsWith('carta') || window._PA === 'media_carta'
    ? 'carta' : 'termica';

  // ── Helpers ──────────────────────────────────
  function _getEstilos(id) {
    try { return JSON.parse(DB?.settings?.[`template_opts_${id}`] || '{}'); }
    catch { return {}; }
  }

  // Datos extra del negocio para la vista previa (email/web + banco).
  // Toma lo real de settings; si falta, usa demo para que la plantilla A4
  // moderna muestre el bloque de datos bancarios en la previsualización.
  function _previewBiz() {
    const s = DB?.settings || {};
    return {
      biz_email: s.biz_email || 'info@velopos.do',
      biz_web:   s.biz_web   || 'www.velopos.do',
      biz_bank_name:    s.biz_bank_name    || 'BANCO DEMO, S.A.',
      biz_bank_account: s.biz_bank_account || '010-000000-0-0',
      biz_bank_holder:  s.biz_bank_holder  || '',
      biz_bank_iban:    s.biz_bank_iban    || 'DO00 0000 0000 0000 0000 0000',
      // Mostrar/ocultar la columna "Código" en los documentos impresos
      print_item_code:  s.print_item_code  || '1',
      logo_size:        s.logo_size        || 'mediano',
      factura_font_size: s.factura_font_size || 'mediano',
      factura_font_weight: s.factura_font_weight || 'normal',
      factura_autoajuste: s.factura_autoajuste ?? '1',
      factura_autoajuste_min: s.factura_autoajuste_min || '',
      invoice_branding_enabled: s.invoice_branding_enabled ?? '1',
      invoice_branding_url:     s.invoice_branding_url  || 'https://wa.link/39cwoi',
      invoice_branding_text:    s.invoice_branding_text || 'Sistema de facturación impulsado por VELO POS',
      invoice_branding_cta:     s.invoice_branding_cta  || 'Solicita tu demostración',
      invoice_branding_phone:   s.invoice_branding_phone   || '',
      invoice_branding_mobile:  s.invoice_branding_mobile  || '',
      invoice_branding_contact: s.invoice_branding_contact || 'none',
      invoice_notes:    s.invoice_notes    || '',
    };
  }

  function _buildCard(p) {
    const isActive = window._PA === p.id;
    const card = document.createElement('div');
    card.id = `plc-${p.id}`;
    card.style.cssText = `
      border: 2px solid ${isActive ? 'var(--green)' : 'var(--line)'};
      border-radius: 10px; padding: 10px 12px; cursor: pointer;
      background: ${isActive ? 'var(--green-bg)' : 'var(--surface)'};
      display: flex; align-items: center; gap: 10px;
      transition: border-color .12s, background .12s;
    `;
    card.innerHTML = `
      <div style="font-size:20px;flex-shrink:0">${p.icono}</div>
      <div style="min-width:0;flex:1">
        <div style="font-weight:700;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
          ${p.nombre}
        </div>
        <div style="font-size:10px;color:var(--muted2);margin-top:1px">${p.tipo==='carta'?'Carta/A4':p.tipo}</div>
        <div class="plc-tick" style="font-size:10px;font-weight:700;color:var(--green);margin-top:2px;display:${isActive?'block':'none'}">✓ Activa</div>
      </div>
    `;
    card.addEventListener('click', () => _selectPlantilla(p.id));
    return card;
  }

  function _renderGrid() {
    const grid = document.getElementById('plt-grid');
    if (!grid) return;
    grid.innerHTML = '';
    const tab     = window._PT;
    const plantas = (typeof PLANTILLAS !== 'undefined' ? PLANTILLAS : [])
      .filter(p => tab === 'carta' ? p.tipo === 'carta' : p.tipo !== 'carta');
    plantas.forEach(p => grid.appendChild(_buildCard(p)));
    // Actualizar estado de tabs
    const tT = document.getElementById('plt-tab-t');
    const tC = document.getElementById('plt-tab-c');
    if (tT) { tT.style.background = tab==='termica'?'var(--ink)':'transparent'; tT.style.color = tab==='termica'?'#fff':'var(--muted)'; }
    if (tC) { tC.style.background = tab==='carta'?'var(--ink)':'transparent'; tC.style.color = tab==='carta'?'#fff':'var(--muted)'; }
  }

  function _selectPlantilla(id) {
    window._PA = id;
    // Guardar en DB
    window.api.settings.set({ key: 'print_template', value: id, requestUserId: user?.id });
    if (typeof DB !== 'undefined' && DB.settings) DB.settings.print_template = id;
    // Actualizar visualmente todas las cards
    document.querySelectorAll('[id^="plc-"]').forEach(el => {
      const pid = el.id.replace('plc-','');
      const on  = pid === id;
      el.style.border     = `2px solid ${on?'var(--green)':'var(--line)'}`;
      el.style.background = on ? 'var(--green-bg)' : 'var(--surface)';
      const tick = el.querySelector('.plc-tick');
      if (tick) tick.style.display = on ? 'block' : 'none';
    });
    // Toast y preview automático
    const nombre = (typeof PLANTILLAS !== 'undefined'
      ? PLANTILLAS.find(p=>p.id===id)?.nombre : null) || id;
    toast(`✓ Plantilla "${nombre}" seleccionada`);
    _renderPreview(id);
    // Si el modal está abierto actualizar su preview también
    window._modalPreviewFn?.();
  }

  function _renderPreview(id) {
    const wrap   = document.getElementById('plt-preview-wrap');
    const iframe = document.getElementById('plt-iframe');
    const label  = document.getElementById('plt-preview-label');
    if (!wrap || !iframe) return;
    const plantilla = typeof PLANTILLAS !== 'undefined'
      ? PLANTILLAS.find(p=>p.id===id) : null;
    if (!plantilla) return;
    const cfg2 = {
      biz_name: CFG.biz||'Mi Negocio', biz_rnc: CFG.rnc||'',
      biz_addr: CFG.addr||'', biz_phone: CFG.phone||'',
      receipt_msg: CFG.receiptMsg||'¡Gracias por su compra!', biz_logo: CFG.biz_logo||'', biz_logo_2: CFG.biz_logo_2||'',
      ..._previewBiz(),
    };
    const opts = { ...plantilla.opciones, _estilos: _getEstilos(id) };
    if (label) label.textContent = `VISTA PREVIA — ${plantilla.nombre}`;
    iframe.srcdoc = plantilla.render(getSampleSale(cfg2), cfg2, opts);
    wrap.style.display = 'block';
  }

  // ── Construir la card de plantillas ──────────
  const plantCard = h('div', { class: 'card' });

  // Header
  const pHdr = h('div', { class: 'fxb mb8' });
  pHdr.appendChild(h('div', { class: 'card-title' }, 'Plantillas de Impresión'));
  const pBadge = h('span', { class: 'badge b', style: 'font-size:11px' },
    printerType==='58mm'?'Térmica 58mm':printerType==='72mm'?'Térmica 72mm':
    printerType==='80mm'?'Térmica 80mm':printerType==='108mm'?'Etiquetas 108mm':
    printerType==='carta'?'Carta/A4':'Personalizada');
  pHdr.appendChild(pBadge);
  plantCard.appendChild(pHdr);

  // Alerta impresora
  const pAlert = h('div', { class: 'alrt b', style: 'margin-bottom:12px' });
  pAlert.innerHTML = `
    <div class="alrt-dot b"></div>
    <div>
      <div class="alrt-title">Impresora: ${printerSaved||'No configurada'}</div>
      <div class="alrt-sub">Tipo detectado: ${
        printerType==='58mm'?'Térmica 58mm':
        printerType==='72mm'?'Térmica 72mm':
        printerType==='80mm'?'Térmica 80mm':
        printerType==='108mm'?'Etiquetas / rollo 108mm':
        printerType==='carta'?'Carta / A4':'Ancho personalizado'
      }</div>
    </div>`;
  plantCard.appendChild(pAlert);

  // Tabs
  const pTabs = h('div', {
    style: 'display:flex;gap:4px;margin-bottom:10px;background:var(--surface2);border:1px solid var(--line);border-radius:6px;padding:3px;width:fit-content'
  });
  const mkTab = (id, label, tipo) => {
    const isOn = window._PT === tipo;
    const btn = h('button', {
      id,
      style: `padding:5px 14px;border-radius:4px;border:none;cursor:pointer;font-size:12px;font-weight:600;font-family:inherit;transition:.12s;background:${isOn?'var(--ink)':'transparent'};color:${isOn?'#fff':'var(--muted)'}`,
      onclick: () => { window._PT = tipo; _renderGrid(); }
    }, label);
    return btn;
  };
  pTabs.appendChild(mkTab('plt-tab-t', '🖨️ Térmicas', 'termica'));
  pTabs.appendChild(mkTab('plt-tab-c', '📄 Carta / A4', 'carta'));
  plantCard.appendChild(pTabs);

  // Grid de plantillas
  const pGrid = h('div', { id: 'plt-grid', style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px;margin-bottom:14px' });
  plantCard.appendChild(pGrid);

  // Botones de acción
  const pBtns = h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:0' });

  const btnPrev = h('button', { class: 'btn btn-dark', onclick: () => _renderPreview(window._PA) });
  btnPrev.innerHTML = `${svg('eye')} Vista previa`;
  pBtns.appendChild(btnPrev);

  const btnPrint = h('button', { class: 'btn btn-out', onclick: () => {
    const plantilla = typeof PLANTILLAS!=='undefined'?PLANTILLAS.find(p=>p.id===window._PA):null;
    if (!plantilla) { toast('Selecciona una plantilla primero','w'); return; }
    const cfg2 = { biz_name:CFG.biz||'Mi Negocio', biz_rnc:CFG.rnc||'', biz_addr:CFG.addr||'', biz_phone:CFG.phone||'', receipt_msg:CFG.receiptMsg||'¡Gracias por su compra!', biz_logo:CFG.biz_logo||'', biz_logo_2:CFG.biz_logo_2||'', ..._previewBiz() };
    const html = plantilla.render(getSampleSale(cfg2), cfg2, {...plantilla.opciones,_estilos:_getEstilos(window._PA)});
    _openPrintWindow(html, 'prueba_plantilla', 0, false);
  }});
  btnPrint.innerHTML = `${svg('print')} Imprimir prueba`;
  pBtns.appendChild(btnPrint);

  if (isSA) {
    const btnEdit = h('button', {
      class: 'btn btn-out',
      style: 'color:var(--purple);border-color:var(--purple-line)',
      onclick: () => _abrirModalEstilos()
    });
    btnEdit.innerHTML = '✏️ Personalizar plantilla';
    pBtns.appendChild(btnEdit);
  }
  plantCard.appendChild(pBtns);

  // Opción: columna "Código" de artículos en documentos impresos.
  // Solo afecta la impresión/PDF — dentro del sistema el código siempre se ve.
  const codeRow = h('div', { style: 'display:flex;align-items:center;gap:8px;margin-top:12px' });
  const codeChk = h('input', { type: 'checkbox', id: 'cfg-print-item-code', style: 'width:15px;height:15px;cursor:pointer' });
  codeChk.checked = (settings.print_item_code || '1') !== '0';
  codeChk.addEventListener('change', async () => {
    const value = codeChk.checked ? '1' : '0';
    await window.api.settings.set({ key: 'print_item_code', value, requestUserId: user?.id });
    if (typeof DB !== 'undefined' && DB.settings) DB.settings.print_item_code = value;
    toast(codeChk.checked ? '✓ El código de artículo se imprimirá' : '✓ Código de artículo oculto en impresión');
    // Refrescar la vista previa si está abierta
    if (document.getElementById('plt-preview-wrap')?.style.display !== 'none') _renderPreview(window._PA);
  });
  codeRow.appendChild(codeChk);
  codeRow.appendChild(h('label', { for: 'cfg-print-item-code', style: 'font-size:12px;cursor:pointer;color:var(--ink)' },
    'Mostrar código de artículo en documentos impresos'));
  plantCard.appendChild(codeRow);

  // Zona de preview
  const pPrevWrap = h('div', { id: 'plt-preview-wrap', style: 'display:none;margin-top:14px' });
  const pPrevLbl  = h('div', { id: 'plt-preview-label', style: 'font-size:11px;font-weight:700;margin-bottom:6px;color:var(--muted);letter-spacing:.04em' }, '');
  const pIframe   = h('iframe', { id: 'plt-iframe', style: 'width:100%;height:420px;border:1px solid var(--line);border-radius:8px;background:#fff' });
  pPrevWrap.appendChild(pPrevLbl);
  pPrevWrap.appendChild(pIframe);
  plantCard.appendChild(pPrevWrap);

  // La interfaz completa se presenta en Centro de impresión. Este bloque se
  // conserva temporalmente como compatibilidad para el personalizador existente.

  // Inicializar grid y preview automático
  setTimeout(() => {
    _renderGrid();
    _renderPreview(window._PA);
  }, 60);

  // ══════════════════════════════════════════════
  // MODAL PERSONALIZAR (solo superadmin)
  // ══════════════════════════════════════════════

  function _abrirModalEstilos() {
    const id       = window._PA;
    const plantilla = typeof PLANTILLAS !== 'undefined' ? PLANTILLAS.find(p=>p.id===id) : null;
    if (!plantilla) { toast('Selecciona primero una plantilla', 'w'); return; }

    const isTermica = plantilla.tipo !== 'carta';
    const saved     = _getEstilos(id);
    const def       = isTermica
      ? { fontSize:'11.5px', lineHeight:'1.45', marginTop:'2mm', marginBottom:'4mm', marginLeft:'2mm', marginRight:'2mm' }
      : { fontSize:'11pt',   lineHeight:'1.5',  marginTop:'15mm', marginBottom:'15mm', marginLeft:'20mm', marginRight:'20mm' };
    const cur = { ...def, ...saved };

    const ov = document.createElement('div');
    ov.id = 'modal-estilos-ov';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(13,15,18,.5);z-index:200;display:flex;align-items:center;justify-content:center;padding:20px;backdrop-filter:none';
    ov.innerHTML = `
      <div style="background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:24px;width:100%;max-width:560px;max-height:90vh;overflow-y:auto;box-shadow:0 8px 32px rgba(0,0,0,.15)">
        <div style="font-weight:800;font-size:16px;margin-bottom:3px">✏️ Personalizar — ${plantilla.nombre}</div>
        <div style="font-size:12px;color:var(--muted);margin-bottom:20px">Los cambios se aplican al imprimir. Solo superadmin puede modificar esto.</div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:13px;margin-bottom:14px">
          <div class="fg">
            <label class="lbl">Tamaño de letra</label>
            <select class="inp" id="est-fontSize">
              ${(isTermica
                ? ['9px','9.5px','10px','10.5px','11px','11.5px','12px','12.5px','13px']
                : ['8pt','9pt','9.5pt','10pt','10.5pt','11pt','11.5pt','12pt','13pt'])
                .map(v=>`<option value="${v}" ${cur.fontSize===v?'selected':''}>${v}</option>`).join('')}
            </select>
          </div>
          <div class="fg">
            <label class="lbl">Altura de línea</label>
            <select class="inp" id="est-lineHeight">
              ${['1.2','1.25','1.3','1.35','1.4','1.45','1.5','1.6','1.7','1.8']
                .map(v=>`<option value="${v}" ${cur.lineHeight===v?'selected':''}>${v}</option>`).join('')}
            </select>
          </div>
          <div class="fg">
            <label class="lbl">Margen superior</label>
            <input class="inp" id="est-marginTop" value="${cur.marginTop}" placeholder="${isTermica?'ej: 2mm':'ej: 15mm'}"/>
          </div>
          <div class="fg">
            <label class="lbl">Margen inferior</label>
            <input class="inp" id="est-marginBottom" value="${cur.marginBottom}" placeholder="${isTermica?'ej: 4mm':'ej: 15mm'}"/>
          </div>
          <div class="fg">
            <label class="lbl">Margen izquierdo</label>
            <input class="inp" id="est-marginLeft" value="${cur.marginLeft}" placeholder="${isTermica?'ej: 2mm':'ej: 20mm'}"/>
          </div>
          <div class="fg">
            <label class="lbl">Margen derecho</label>
            <input class="inp" id="est-marginRight" value="${cur.marginRight}" placeholder="${isTermica?'ej: 2mm':'ej: 20mm'}"/>
          </div>
        </div>

        <div style="font-size:11px;color:var(--muted);background:var(--surface2);border:1px solid var(--line);border-radius:6px;padding:9px 12px;margin-bottom:14px">
          Usa <strong>mm</strong> para térmicas y <strong>mm o pt</strong> para carta.
          Los cambios se reflejan en el preview en tiempo real ↓
        </div>

        <!-- Preview en tiempo real -->
        <div style="margin-bottom:16px">
          <div style="font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted2);margin-bottom:6px">Vista previa en tiempo real</div>
          <iframe id="modal-iframe" style="width:100%;height:${isTermica?'320px':'280px'};border:1px solid var(--line);border-radius:8px;background:#fff"></iframe>
        </div>

        <div style="display:flex;gap:8px;justify-content:space-between;align-items:center;padding-top:14px;border-top:1px solid var(--line)">
          <button id="btn-reset-estilos" style="background:none;border:none;cursor:pointer;font-size:12px;color:var(--muted);font-family:inherit;padding:6px 8px;border-radius:6px">
            ↺ Restablecer defaults
          </button>
          <div style="display:flex;gap:8px">
            <button class="btn btn-out" id="btn-cancel-estilos">Cancelar</button>
            <button class="btn btn-dark" id="btn-save-estilos">✓ Guardar y aplicar</button>
          </div>
        </div>
      </div>`;

    document.body.appendChild(ov);
    const cerrarEstilos = () => {
      document.getElementById('modal-estilos-ov')?.remove();
      window._modalPreviewFn = null;
    };
    ov.addEventListener('click', e => { if (e.target===ov) cerrarEstilos(); });
    ov.querySelector('#btn-cancel-estilos')?.addEventListener('click', cerrarEstilos);
    ov.querySelector('#btn-reset-estilos')?.addEventListener('click', () => _resetEstilos(id));
    ov.querySelector('#btn-reset-estilos')?.addEventListener('mouseenter', e => { e.currentTarget.style.background = 'var(--surface2)'; });
    ov.querySelector('#btn-reset-estilos')?.addEventListener('mouseleave', e => { e.currentTarget.style.background = 'none'; });
    ov.querySelector('#btn-save-estilos')?.addEventListener('click', () => _guardarEstilos(id));

    // Preview en tiempo real
    const _mRender = () => {
      const mIframe = document.getElementById('modal-iframe');
      if (!mIframe || !plantilla) return;
      const cfg2 = { biz_name:CFG.biz||'Mi Negocio', biz_rnc:CFG.rnc||'', biz_addr:CFG.addr||'Calle Principal #1', biz_phone:CFG.phone||'809-000-0000', receipt_msg:CFG.receiptMsg||'¡Gracias por su compra!', biz_logo:CFG.biz_logo||'', biz_logo_2:CFG.biz_logo_2||'', ..._previewBiz() };
      const estilos = {
        fontSize:     document.getElementById('est-fontSize')?.value,
        lineHeight:   document.getElementById('est-lineHeight')?.value,
        marginTop:    document.getElementById('est-marginTop')?.value?.trim(),
        marginBottom: document.getElementById('est-marginBottom')?.value?.trim(),
        marginLeft:   document.getElementById('est-marginLeft')?.value?.trim(),
        marginRight:  document.getElementById('est-marginRight')?.value?.trim(),
      };
      mIframe.srcdoc = plantilla.render(getSampleSale(cfg2), cfg2, {...plantilla.opciones, _estilos: estilos});
    };

    window._modalPreviewFn = _mRender;
    setTimeout(_mRender, 100);

    // Actualizar preview al cambiar cualquier control
    ['est-fontSize','est-lineHeight','est-marginTop','est-marginBottom','est-marginLeft','est-marginRight']
      .forEach(id2 => {
        const el = document.getElementById(id2);
        if (!el) return;
        el.addEventListener('change', () => setTimeout(_mRender, 60));
        el.addEventListener('input',  () => { clearTimeout(el._t); el._t = setTimeout(_mRender, 350); });
      });
  }

  window._guardarEstilos = async function(id) {
    const estilos = {
      fontSize:     document.getElementById('est-fontSize')?.value,
      lineHeight:   document.getElementById('est-lineHeight')?.value,
      marginTop:    document.getElementById('est-marginTop')?.value?.trim(),
      marginBottom: document.getElementById('est-marginBottom')?.value?.trim(),
      marginLeft:   document.getElementById('est-marginLeft')?.value?.trim(),
      marginRight:  document.getElementById('est-marginRight')?.value?.trim(),
    };
    const key = `template_opts_${id}`;
    await window.api.settings.set({ key, value: JSON.stringify(estilos), requestUserId: user?.id });
    if (typeof DB !== 'undefined' && DB.settings) DB.settings[key] = JSON.stringify(estilos);
    document.getElementById('modal-estilos-ov')?.remove();
    window._modalPreviewFn = null;
    toast('✓ Estilos guardados');
    // Refrescar preview principal
    _renderPreview(id);
  };

  window._resetEstilos = async function(id) {
    const key = `template_opts_${id}`;
    await window.api.settings.set({ key, value: '{}', requestUserId: user?.id });
    if (typeof DB !== 'undefined' && DB.settings) DB.settings[key] = '{}';
    document.getElementById('modal-estilos-ov')?.remove();
    window._modalPreviewFn = null;
    toast('✓ Estilos restablecidos a defaults');
    _renderPreview(id);
  };



// imprimirPruebaPlantilla movida a inline en el bloque de plantillas

  // ── Datos del negocio ────────────────────────
  const fiscalActivo = settings.fiscal_enabled === '1';
  const bizCard = h('div', { class: 'card' });
  bizCard.innerHTML = `
    <div class="card-title mb8">Datos del Negocio</div>
    <div class="fg">
      <label class="lbl">Nombre comercial *</label>
      <input class="inp" id="cfg-biz-name" type="text" placeholder="Mi Negocio" value="${_esc(settings.biz_name||'')}"/>
    </div>
    <div class="fg">
      <label class="lbl">Dirección</label>
      <input class="inp" id="cfg-biz-addr" type="text" placeholder="Calle Principal #1" value="${_esc(settings.biz_addr||'')}"/>
    </div>
    <div class="fg">
      <label class="lbl">Municipio</label>
      <input class="inp" id="cfg-biz-municipio" type="text" placeholder="Santo Domingo Este" value="${_esc(settings.biz_municipio||'')}"/>
    </div>
    <div class="fg">
      <label class="lbl">Provincia</label>
      <input class="inp" id="cfg-biz-provincia" type="text" placeholder="Santo Domingo" value="${_esc(settings.biz_provincia||'')}"/>
      <div style="font-size:10px;color:var(--muted2);margin-top:3px">La factura electrónica impresa los muestra junto a la dirección, como pide la DGII.</div>
    </div>
    <div class="fg">
      <label class="lbl">Teléfono / WhatsApp</label>
      <input class="inp" id="cfg-biz-phone" type="tel" placeholder="18091234567" value="${_esc(settings.biz_phone||'')}"/>
      <div style="font-size:10px;color:var(--muted2);margin-top:3px">
        Con código de país (ej: 18091234567). Se usa como destino por defecto al enviar por WhatsApp.
      </div>
    </div>
    <div class="fg">
      <label class="lbl">Correo electrónico</label>
      <input class="inp" id="cfg-biz-email" type="email" placeholder="info@minegocio.do" value="${_esc(settings.biz_email||'')}"/>
    </div>
    <div class="fg">
      <label class="lbl">Sitio web</label>
      <input class="inp" id="cfg-biz-web" type="text" placeholder="www.minegocio.do" value="${_esc(settings.biz_web||'')}"/>
    </div>
    <div class="fg">
      <label class="lbl">Mensaje en recibos</label>
      <input class="inp" id="cfg-receipt-msg" type="text" placeholder="¡Gracias por su compra!" value="${_esc(settings.receipt_msg||'')}"/>
    </div>
    <div class="fg">
      <label class="lbl">Observaciones de la factura</label>
      <textarea class="inp" id="cfg-invoice-notes" rows="2" maxlength="300"
        placeholder="No aceptamos devoluciones. Cambios solamente antes de 24 horas.">${_esc(settings.invoice_notes ?? 'No aceptamos devoluciones. Cambios solamente antes de 24 horas.')}</textarea>
      <div style="font-size:11px;color:var(--muted2);margin-top:4px">Aparece en el recuadro "Observaciones" de la factura A4 (si una venta no trae su propia nota).</div>
    </div>

    <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line)">
      <div style="font-size:13px;font-weight:600;color:var(--fg);margin-bottom:2px">Datos bancarios (opcional)</div>
      <div style="font-size:11px;color:var(--muted2);margin-bottom:8px">
        Se muestran en la factura A4 solo cuando el pago es por transferencia, depósito o cheque.
      </div>
      <div class="fg">
        <label class="lbl">Banco</label>
        <input class="inp" id="cfg-bank-name" type="text" placeholder="Banco Popular Dominicano" value="${_esc(settings.biz_bank_name||'')}"/>
      </div>
      <div class="fg">
        <label class="lbl">Número de cuenta</label>
        <input class="inp" id="cfg-bank-account" type="text" placeholder="000-0000000-0" value="${_esc(settings.biz_bank_account||'')}"/>
      </div>
      <div class="fg">
        <label class="lbl">Titular de la cuenta</label>
        <input class="inp" id="cfg-bank-holder" type="text" placeholder="Razón social" value="${_esc(settings.biz_bank_holder||'')}"/>
      </div>
      <div class="fg">
        <label class="lbl">IBAN (opcional)</label>
        <input class="inp" id="cfg-bank-iban" type="text" placeholder="DO00 0000 0000 0000 0000 0000" value="${_esc(settings.biz_bank_iban||'')}"/>
      </div>
    </div>

    ${isSA ? `
    <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line)">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <div>
          <div style="font-size:13px;font-weight:600;color:var(--fg)">Módulo Fiscal (RNC / NCF / ITBIS)</div>
          <div style="font-size:11px;color:var(--muted2);margin-top:2px">
            Solo para negocios registrados en la DGII. Activa el RNC, comprobantes fiscales y el cálculo de ITBIS.
          </div>
        </div>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;flex-shrink:0;margin-left:16px">
          <div style="position:relative;width:40px;height:22px">
            <input type="checkbox" id="cfg-fiscal-enabled" ${fiscalActivo ? 'checked' : ''}
              style="opacity:0;width:0;height:0;position:absolute"
              onchange="toggleFiscal(this.checked)"/>
            <div id="fiscal-track" style="
              position:absolute;inset:0;border-radius:11px;transition:background .2s;
              background:${fiscalActivo ? 'var(--accent)' : 'var(--line)'};cursor:pointer"
              onclick="document.getElementById('cfg-fiscal-enabled').click()">
              <div style="
                position:absolute;top:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:left .2s;
                left:${fiscalActivo ? '21px' : '3px'};" id="fiscal-thumb"></div>
            </div>
          </div>
          <span style="font-size:12px;color:var(--muted2)">${fiscalActivo ? 'Activo' : 'Inactivo'}</span>
        </label>
      </div>
    </div>` : ''}

    <div id="fiscal-fields" style="display:${fiscalActivo ? 'block' : 'none'}">
      <div class="fg" style="margin-top:10px">
        <label class="lbl">RNC del negocio</label>
        <input class="inp" id="cfg-biz-rnc" type="text" placeholder="130-00000-0" value="${_esc(settings.biz_rnc||'')}"/>
      </div>
      <div class="fg">
        <label class="lbl">ITBIS (%)</label>
        <input class="inp" id="cfg-tax" type="number" min="0" max="100" placeholder="18" value="${settings.tax_pct||'18'}"/>
        <div style="font-size:10px;color:var(--muted2);margin-top:3px">
          Se aplica solo a facturas. Las cotizaciones nunca llevan ITBIS.
        </div>
      </div>
      <label class="fg" style="display:flex;align-items:flex-start;gap:9px;cursor:pointer">
        <input type="checkbox" id="cfg-invoice-tax-toggle" style="width:16px;height:16px;margin-top:2px"
               ${settings.pos_invoice_tax_toggle === '1' ? 'checked' : ''}/>
        <span>
          <span class="lbl" style="display:block;margin-bottom:2px">Permitir apagar el ITBIS por factura</span>
          <span style="font-size:10px;color:var(--muted2);display:block;line-height:1.5">
            Muestra un botón en el carrito para dejar el ITBIS de una factura en cero, incluidos
            los cargos adicionales. Conserva los precios y el total, sin cambiar el inventario.
            Cada factura nueva comienza con el ITBIS normal.
          </span>
        </span>
      </label>
      <label class="fg" style="display:flex;align-items:flex-start;gap:9px;cursor:pointer">
        <input type="checkbox" id="cfg-charges-taxable" style="width:16px;height:16px;margin-top:2px"
               ${settings.charges_taxable === '1' ? 'checked' : ''}/>
        <span>
          <span class="lbl" style="display:block;margin-bottom:2px">Los cargos adicionales llevan ITBIS</span>
          <span style="font-size:10px;color:var(--muted2);display:block;line-height:1.5">
            Envío, instalación, transporte o mano de obra. El monto escrito se suma tal cual al
            total; si esta opción está activa, ese monto ya incluye el ITBIS del porcentaje de
            arriba. Decídelo con tu contador: el cajero nunca elige. Las facturas ya emitidas
            no cambian.
          </span>
        </span>
      </label>
    </div>

    ${!isSA && !fiscalActivo ? `
    <div style="margin-top:12px;padding:8px 12px;background:var(--bg2);border-radius:6px;font-size:11px;color:var(--muted2)">
      El módulo fiscal (RNC / NCF / ITBIS) está desactivado. Si este negocio está registrado en la DGII, contacta al administrador del sistema para activarlo.
    </div>` : ''}`;
  colLeft.appendChild(bizCard);

  // ── Horario y cierre obligatorio de caja ────────────────────────────────
  // Es opt-in para no cambiar el comportamiento de instalaciones existentes.
  // La regla se aplica por terminal a Administrador y Cajero; Superadmin queda
  // exento para conservar la capacidad de soporte y recuperación.
  // ── Preventa y Despacho (opcional) ───────────────────────────
  // El dueño decide si su negocio prepara órdenes y las envía a caja. Al
  // apagarlo desaparecen el módulo y el botón "Enviar a caja" del POS.
  if (isAdmin) {
    const preventaActiva = settings.module_preventa === '1';
    const preventaCard = h('div', { class: 'card' });
    preventaCard.innerHTML = `
      <div class="fxb mb8">
        <div>
          <div class="card-title">🧾 Preventa y Despacho</div>
          <div style="font-size:11px;color:var(--muted2);margin-top:3px">
            Prepara órdenes, reserva inventario y las envía a caja para cobrarlas y entregarlas.
            Al apagarlo se ocultan el módulo y el botón “Enviar a caja” del Punto de Venta.
          </div>
        </div>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;flex-shrink:0;margin-left:16px">
          <div style="position:relative;width:40px;height:22px">
            <input type="checkbox" id="cfg-module-preventa" ${preventaActiva ? 'checked' : ''}
              style="opacity:0;width:0;height:0;position:absolute"
              onchange="togglePreventaModule(this.checked)"/>
            <div id="preventa-track" style="position:absolute;inset:0;border-radius:11px;transition:background .2s;
              background:${preventaActiva ? 'var(--accent)' : 'var(--line)'};cursor:pointer"
              onclick="document.getElementById('cfg-module-preventa').click()">
              <div id="preventa-thumb" style="position:absolute;top:3px;width:16px;height:16px;border-radius:50%;
                background:#fff;transition:left .2s;left:${preventaActiva ? '21px' : '3px'}"></div>
            </div>
          </div>
          <span id="preventa-estado" style="font-size:12px;color:var(--muted2)">${preventaActiva ? 'Activo' : 'Inactivo'}</span>
        </label>
      </div>`;
    colLeft.appendChild(preventaCard);
  }

  if (isAdmin) {
    const closeRequired = settings.cash_close_required_after_hours === '1';
    const closeCard = h('div', { class: 'card' });
    closeCard.innerHTML = `
      <div class="fxb mb8">
        <div>
          <div class="card-title">🕔 Horario y cierre de caja</div>
          <div style="font-size:11px;color:var(--muted2);margin-top:3px">
            Recuerda y exige el cuadre de esta terminal al finalizar la jornada.
          </div>
        </div>
        <label style="display:flex;align-items:center;gap:7px;font-size:12px;font-weight:700;cursor:pointer">
          <input type="checkbox" id="cfg-cash-close-required" ${closeRequired ? 'checked' : ''}
            onchange="document.getElementById('cfg-business-close-time').disabled=!this.checked"/>
          Activar
        </label>
      </div>
      <div class="fg" style="margin-top:12px">
        <label class="lbl">Hora de cierre del negocio</label>
        <input class="inp no-uppercase" id="cfg-business-close-time" type="time" data-uppercase="off"
          value="${_esc(settings.business_close_time || '')}" ${closeRequired ? '' : 'disabled'}/>
      </div>
      <div class="alrt b" style="margin-top:10px">
        <div class="alrt-dot b"></div>
        <div>
          <div class="alrt-title">Cómo funciona</div>
          <div class="alrt-sub" style="line-height:1.5">
            Cinco minutos antes se muestra solo un recordatorio. Desde la hora indicada, Administrador y Cajero no podrán cerrar sesión ni salir de ${verticalProductName()} mientras la caja de esta terminal siga abierta. Superadmin está exento.
          </div>
        </div>
      </div>
      <div style="font-size:10px;color:var(--muted2);margin-top:9px;line-height:1.45">
        Al cerrar caja se genera el cuadre y el reporte queda disponible en Caja. No se imprime automáticamente.
      </div>`;
    colLeft.appendChild(closeCard);
  }

  // ── Combustibles del banner (topbar) ─────────────────────────────────────
  // Permite elegir CUÁLES combustibles se muestran en la barra superior. Cada
  // uno seleccionado agrega su propio chip (dos o más precios lado a lado).
  const fuelDefs = (typeof _BANNER_FUELS !== 'undefined') ? _BANNER_FUELS : [];
  const fuelLabel = (typeof _BANNER_FUEL_LABEL !== 'undefined') ? _BANNER_FUEL_LABEL : {};
  if (fuelDefs.length) {
    let selected;
    try { selected = JSON.parse(settings.banner_fuels || '[]'); } catch { selected = []; }
    if (!Array.isArray(selected)) selected = [];
    // Sin configuración previa: reflejar el default histórico (el que el banner
    // mostraba con localStorage), para que el estado inicial no se vea vacío.
    if (!selected.length) {
      const legacy = (() => { try { return localStorage.getItem('vp_banner_fuel'); } catch { return null; } })();
      selected = [legacy && fuelDefs.includes(legacy) ? legacy : 'premium'];
    }

    const fuelCard = h('div', { class: 'card', style: 'margin-top:16px' });
    fuelCard.appendChild(h('div', { class: 'card-title mb8' }, '⛽ Combustibles en la barra superior'));
    fuelCard.appendChild(h('div', { style: 'font-size:11px;color:var(--muted2);margin-bottom:12px' },
      'Marca los combustibles que quieres ver en el banner del topbar. Cada uno muestra su propio precio (RD$/galón) al lado del dólar. Puedes elegir varios.'));

    const grid = h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px' });
    const saveFuels = async (arr) => {
      const val = JSON.stringify(arr);
      const r = await window.api.settings.set({ key: 'banner_fuels', value: val, requestUserId: user?.id });
      if (r && !r.ok) { toast(r.error || 'Sin permisos', 'e'); return false; }
      CFG.banner_fuels = val;
      if (typeof _renderTopbarRates === 'function') _renderTopbarRates();
      return true;
    };

    fuelDefs.forEach(g => {
      const id = `cfg-fuel-${g}`;
      const row = h('label', { for: id,
        style: 'display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--line2);border-radius:8px;cursor:pointer;font-size:12px' },
        h('input', { type: 'checkbox', id, checked: selected.includes(g) ? 'checked' : undefined,
          onchange: async (e) => {
            let cur;
            try { cur = JSON.parse(CFG.banner_fuels || '[]'); } catch { cur = []; }
            if (!Array.isArray(cur)) cur = [];
            // Si aún no hay config, partir del estado que se muestra en pantalla.
            if (!cur.length) cur = fuelDefs.filter(x => document.getElementById(`cfg-fuel-${x}`)?.checked && x !== g);
            if (e.target.checked) { if (!cur.includes(g)) cur.push(g); }
            else cur = cur.filter(x => x !== g);
            if (!cur.length) {
              // No dejar el banner sin ningún combustible: revertir el desmarque.
              e.target.checked = true;
              toast('Debe quedar al menos un combustible', 'w');
              return;
            }
            // Mantener el orden canónico de _BANNER_FUELS.
            const ordered = fuelDefs.filter(x => cur.includes(x));
            await saveFuels(ordered);
          } }),
        h('span', null, fuelLabel[g] || g));
      grid.appendChild(row);
    });
    fuelCard.appendChild(grid);
    fuelCard.appendChild(h('div', { style: 'font-size:10px;color:var(--muted2);margin-top:10px' },
      'Los precios provienen del servicio oficial (MICM) y se actualizan solos. Un combustible sin precio disponible esa semana simplemente no aparece.'));
    colLeft.appendChild(fuelCard);
  }

  // ── NCF Avanzado (cuando módulo activo) ──────
  if (CFG.module_ncf_avanzado === '1' && isAdmin) {
    const ncfCard = h('div', { class: 'card', style: 'margin-top:16px' });
    ncfCard.innerHTML = `
      <div class="fxb mb8">
        <div>
          <div class="card-title">📋 Comprobantes Fiscales NCF</div>
          <div style="font-size:11px;color:var(--muted2);margin-top:2px">
            Gestiona los rangos autorizados por la DGII, alertas de agotamiento y validación de RNC.
          </div>
        </div>
      </div>
      <div id="ncf-avanzado-container"></div>`;
    colLeft.appendChild(ncfCard);
    // Renderizar el módulo NCF dentro del contenedor
    const ncfContainer = ncfCard.querySelector('#ncf-avanzado-container');
    if (ncfContainer && typeof renderNCFAvanzado === 'function') {
      renderNCFAvanzado(ncfContainer);
    }
  }

  // ── e-CF: configuración de facturación electrónica ──────────────────────
  if (fiscalActivo) {
    const ecfContainer = document.createElement('div');
    ecfContainer.id = 'ecf-config-container';
    colLeft.appendChild(ecfContainer);
    if (typeof renderECFConfig === 'function') {
      renderECFConfig(ecfContainer);
    }
  }

  // ── Apariencia y marca de factura → ahora en el Centro de impresión ──
  // El logo, tamaños/grosor de letra y la firma promocional se configuran ahora
  // en el Centro de impresión (pestaña "Apariencia y marca"). Aquí solo queda el
  // acceso directo. La construcción de las cards vive en renderInvoiceAppearanceCards
  // (printing-center.js), reutilizando los helpers globales de logo.
  if (isAdmin) {
    const apCard = h('div', { class: 'card' });
    apCard.innerHTML = `
      <div class="card-title mb8">Apariencia y marca de la factura</div>
      <div style="font-size:12px;color:var(--muted2);margin-bottom:12px">El logo, el tamaño y grosor de la letra y la firma promocional se configuran ahora en el <b>Centro de impresión</b>.</div>
      <button class="btn btn-out btn-fw" onclick="pcGoToPrintingTab('appearance')">${svg('print')} Abrir Centro de impresión → Apariencia y marca</button>`;
    colLeft.appendChild(apCard);
  }

  // ── Modo de conexión / multi-terminal (solo superadmin) ──
  if (isSA) {
    const connContainer = h('div', { id: 'conn-card-container' });
    colLeft.appendChild(connContainer);
    if (typeof renderConexionCard === 'function') renderConexionCard(connContainer);
  }

  // ── Impresora (solo superadmin) ──────────────
  if (isSA) {
    const labelDetection = settings.barcode_printer
      ? (installedPrinters.find(p => p.name === settings.barcode_printer) || null)
      : null;
    const labelInstalled = !!labelDetection;
    const documentProfile = typeof resolvePrinterProfile === 'function'
      ? resolvePrinterProfile(settings.printer || '', 'ticket', settings)
      : null;
    const printerCard = h('div', { class: 'card' });
    printerCard.innerHTML = `
      <div class="fxb mb8"><div class="card-title">Impresoras</div></div>
      <div style="font-size:11px;color:var(--muted2);margin-bottom:12px">
        Documentos y etiquetas se administran por separado; ninguna selección reemplaza la otra.
      </div>
      <div style="padding:11px;border:1px solid var(--line);border-radius:9px;margin-bottom:10px">
        <div class="fxb">
          <div><strong style="font-size:12px">Documentos</strong>
            <div style="font-size:10.5px;color:var(--muted2);margin-top:2px">Facturas, recibos y reportes</div>
          </div>
          <span class="badge ${settings.printer?'g':'n'}">${settings.printer ? 'Configurada' : 'Pendiente'}</span>
        </div>
      <div class="tr" style="font-size:12px;margin-bottom:10px">
        <span>Impresora guardada</span>
        <span style="font-weight:600;color:${settings.printer?'var(--green)':'var(--muted2)'}">
          ${settings.printer ? _escHtml(settings.printer.slice(0,30)) : 'No configurada'}
        </span>
      </div>
        <div style="font-size:10.5px;color:var(--muted2);margin-bottom:10px">
          ${documentProfile ? `${_escHtml(documentProfile.label)} · ${documentProfile.dpi} DPI` : 'Perfil por configurar'}
        </div>
        <div class="flex" style="gap:8px">
          <button class="btn btn-dark btn-fw" onclick="openPrinterConfig()">${svg('settings')} Configurar documentos</button>
          <button class="btn btn-out" onclick="testPrint()">${svg('print')} Prueba</button>
        </div>
      </div>
      <div style="padding:11px;border:1px solid var(--line);border-radius:9px">
        <div class="fxb">
          <div><strong style="font-size:12px">Etiquetas</strong>
            <div style="font-size:10.5px;color:var(--muted2);margin-top:2px">Código de barras, sensor y calibración</div>
          </div>
          <span class="badge ${labelInstalled?'g':settings.barcode_printer?'o':'n'}">
            ${labelInstalled ? 'Conectada' : settings.barcode_printer ? 'No disponible' : 'Pendiente'}
          </span>
        </div>
        <div class="tr" style="font-size:12px;margin:9px 0 10px">
          <span>Impresora dedicada</span>
          <span style="font-weight:600;color:${labelInstalled?'var(--green)':'var(--muted2)'}">
            ${settings.barcode_printer ? _escHtml(settings.barcode_printer.slice(0,30)) : 'No configurada'}
          </span>
        </div>
        <button class="btn btn-out btn-fw" onclick="pcGoToPrintingTab('labels')">
          ${svg('barcode')} Seleccionar y calibrar
        </button>
      </div>
      <div class="fg" style="margin-top:14px;margin-bottom:0">
        <label class="lbl">Densidad de impresión térmica</label>
        <select class="inp" id="cfg-thermal-density">
          <option value="normal" ${(settings.thermal_density||'normal')==='normal'?'selected':''}>Normal</option>
          <option value="oscura" ${settings.thermal_density==='oscura'?'selected':''}>Oscura (texto más grueso)</option>
          <option value="maxima" ${settings.thermal_density==='maxima'?'selected':''}>Máxima</option>
        </select>
        <div style="font-size:11px;color:var(--muted2);margin-top:5px">Sube el grosor del texto si la impresión térmica sale muy clara. Para más oscuridad aún, sube también la densidad en el driver de la impresora.</div>
      </div>`;
    // Dispositivos y densidad se administran desde Centro de impresión.
    printerCard.querySelector('#cfg-thermal-density')?.addEventListener('change', async (e) => {
      const value = e.target.value;
      const res = await window.api.settings.set({ key: 'thermal_density', value, requestUserId: user?.id });
      if (!res?.ok) { toast(res?.error || 'No se pudo guardar', 'err'); return; }
      settings.thermal_density = value;
      if (DB?.settings) DB.settings.thermal_density = value;
      toast('✓ Densidad de impresión actualizada');
    });
  }

  // ── Impresión por módulo/documento (solo superadmin) ──
  if (isSA) {
    const printers = installedPrinters.filter(p => {
      if (typeof detectLabelPrinter !== 'function') return true;
      return !['high', 'medium'].includes(detectLabelPrinter(p, {}).confidence);
    });
    let printCfg = {};
    try { printCfg = JSON.parse(settings.print_config || '{}'); } catch {}

    const printerOpts = (current) => `
      <option value="">Impresora global (la de arriba)</option>
      ${printers.map(p => `<option value="${_escHtml(p.name)}" ${p.name===current?'selected':''}>${_escHtml(p.name)}${p.isDefault?' (predeterminada)':''}</option>`).join('')}
    `;

    const catCard = h('div', { class: 'card', style: 'margin-top:16px' });
    const rows = Object.keys(PRINT_CATEGORIES).map(cat => {
      const c   = printCfg[cat] || {};
      const def = PRINT_CATEGORIES[cat];
      return `
        <tr data-cat="${cat}">
          <td style="padding:8px 6px;font-size:12px;font-weight:600">${def.label}</td>
          <td style="padding:8px 6px">
            <select class="inp pc-printer" style="font-size:12px;padding:5px 8px;width:100%">${printerOpts(c.printer||'')}</select>
          </td>
          <td style="padding:8px 6px;text-align:center">
            <input type="checkbox" class="pc-preview" checked disabled>
          </td>
          <td style="padding:8px 6px;text-align:center">
            <span style="color:var(--muted2);font-size:11px">Siempre con vista previa</span>
          </td>
        </tr>`;
    }).join('');

    catCard.innerHTML = `
      <div class="fxb mb8"><div class="card-title">Impresión por módulo</div></div>
      <div style="font-size:11px;color:var(--muted2);margin-bottom:10px">
        Asigna una impresora distinta por tipo de documento. La vista previa es obligatoria
        antes de imprimir o guardar PDF. Las impresoras reconocidas como etiquetadoras
        no aparecen aquí: se administran desde <strong>Etiquetas</strong>.
      </div>
      <div style="font-size:11px;color:#92400e;background:#fff7ed;border:1px solid #fcd9a5;border-radius:6px;padding:7px 9px;margin-bottom:10px">
        ⚠ <strong>Reportes, Contabilidad y Bancos</strong> se imprimen en hoja tamaño carta.
        No les asignes una impresora <strong>térmica (80/58&nbsp;mm)</strong> o saldrán mal
        formateados — usa una impresora de hojas (láser/inkjet) para esas categorías.
      </div>
      <table class="mobile-card-table mobile-card-auto" style="width:100%;border-collapse:collapse;font-size:12px">
        <thead><tr style="text-align:left;font-size:10px;color:var(--muted2);text-transform:uppercase;letter-spacing:.04em">
          <th style="padding:4px 6px">Módulo</th><th style="padding:4px 6px">Impresora</th>
          <th style="padding:4px 6px;text-align:center">Vista previa</th>
          <th style="padding:4px 6px;text-align:center">Salida</th>
        </tr></thead>
        <tbody id="pc-rows">${rows}</tbody>
      </table>
      <div style="margin-top:12px">
        <button class="btn btn-dark btn-fw" id="btn-save-print-config">${svg('check')} Guardar configuración</button>
      </div>`;
    // Las rutas por documento se administran desde Centro de impresión.

    catCard.querySelector('#btn-save-print-config')?.addEventListener('click', async () => {
      const newCfg = {};
      catCard.querySelectorAll('#pc-rows tr[data-cat]').forEach(row => {
        const cat     = row.dataset.cat;
        const printer = row.querySelector('.pc-printer')?.value || '';
        const entry   = { printer, preview: true, autoPrint: false };
        newCfg[cat] = entry;
      });
      const res = await window.api.print.saveConfig({ config: newCfg, requestUserId: user?.id });
      if (res?.ok) {
        settings.print_config = JSON.stringify(newCfg);
        if (DB.settings) DB.settings.print_config = JSON.stringify(newCfg);
        toast('✓ Configuración de impresión guardada');
      } else {
        toast(res?.error || 'Error al guardar', 'err');
      }
    });

  }

  // ══════════════════════
  // COLUMNA DERECHA
  // ══════════════════════

  // ── Actualizaciones ──────────────────────────
  const updCard = h('div', { class: 'card', id: 'upd-card' });
  _renderUpdPanel(updCard);
  if (window.api?.updater?.onState) {
    window.api.updater.onState((state) => {
      const c = document.getElementById('upd-card');
      if (c) _renderUpdPanel(c, state);
      _updFloatingBar(state);
    });
  }
  colRight.appendChild(updCard);

  // ── Sistema ──────────────────────────────────
  const infoCard = h('div', { class: 'card' });
  infoCard.innerHTML = `
    <div class="card-title mb8">Sistema</div>
    <div class="tr" style="font-size:12px">
      <span>Versión</span>
      <span style="font-family:var(--mono);font-weight:600">v${info.appVersion||window._appVersion||'1.4.1'}</span>
    </div>
    <div class="tr" style="font-size:12px">
      <span>Instalado</span>
      <span>${info.installedAt?info.installedAt.split('T')[0]:'—'}</span>
    </div>
    <div class="tr" style="font-size:12px">
      <span>Último backup</span>
      <span style="color:${info.lastBackup&&info.lastBackup===today()?'var(--green)':'var(--amber)'}">
        ${info.lastBackup||'Nunca'}
      </span>
    </div>
    <div class="tr" style="font-size:12px">
      <span>Backups guardados</span>
      <span>${info.backupsCount||0}</span>
    </div>`;
  colRight.appendChild(infoCard);

  // ── Importar datos ───────────────────────────
  const importCard = h('div', { class: 'card' });
  importCard.appendChild(h('div', { class: 'fxb mb8' },
    h('div', { class: 'card-title' }, '📂 Importar datos'),
    h('span', { style: 'font-size:11px;color:var(--muted2)' }, 'Excel, CSV, JSON, SQLite')
  ));
  importCard.appendChild(h('div', { class: 'alrt b', style: 'margin-bottom:12px' },
    h('div', { class: 'alrt-dot b' }),
    h('div', null,
      h('div', { class: 'alrt-title' }, 'Importación con IA'),
      h('div', { class: 'alrt-sub' }, 'La IA detecta automáticamente las columnas de tu archivo.')
    )
  ));
  importCard.appendChild(h('button', {
    class: 'btn btn-dark btn-fw',
    onclick: abrirImportarDesdeConfig,
    html: '✨ Importar productos o clientes'
  }));
  colRight.appendChild(importCard);

  // ── Backups ──────────────────────────────────
  const backupCard = h('div', { class: 'card' });
  backupCard.appendChild(h('div', { class: 'fxb mb8' },
    h('div', { class: 'card-title' }, 'Backups'),
    h('span', { style: 'font-size:11px;color:var(--muted2)' }, `${info.backupsCount||0} guardados`)
  ));
  backupCard.appendChild(h('div', { class: 'alrt b', style: 'margin-bottom:12px' },
    h('div', { class: 'alrt-dot b' }),
    h('div', null,
      h('div', { class: 'alrt-title' }, 'Backup automático de la base activo'),
      h('div', { class: 'alrt-sub' }, 'Se crea al iniciar la app para el negocio seleccionado. Para conservar también las evidencias fuera de esta PC, usa «Crear copia externa».')
    )
  ));
  backupCard.appendChild(h('div', { class: 'flex', style: 'gap:8px;margin-bottom:12px' },
    h('button', { class: 'btn btn-out btn-fw', onclick: hacerBackupManual, html: `${svg('download')} Crear ahora` }),
    h('button', { class: 'btn btn-ghost btn-fw', style: 'color:var(--amber)', onclick: restaurarBackup, html: `${svg('return')} Restaurar último` })
  ));
  backupCard.appendChild(h('div', { class: 'alrt', style: 'margin-bottom:10px' },
    h('div', { class: 'alrt-dot' }),
    h('div', null,
      h('div', { class: 'alrt-title' }, 'Continuidad externa cifrada'),
      h('div', { class: 'alrt-sub' }, 'Guarda en un archivo cifrado la base completa del negocio seleccionado y sus evidencias de servicio. Puedes ensayar su recuperación sin reemplazar los datos activos.')
    )
  ));
  backupCard.appendChild(h('div', { class: 'flex', style: 'gap:8px;margin-bottom:12px' },
    h('button', { class: 'btn btn-out btn-fw', onclick: abrirBackupCifrado, html: '🔐 Crear copia externa' }),
    h('button', { class: 'btn btn-out btn-fw', onclick: abrirVerificacionCifrada, html: '✓ Probar una copia' })
  ));
  backupCard.appendChild(h('button', { class: 'btn btn-out btn-fw', style: 'margin-bottom:12px',
    onclick: abrirRecuperacionCompleta, html: '↺ Recuperar copia en carpeta nueva' }));
  if (sessionUser()?.role === 'superadmin') {
    backupCard.appendChild(h('button', { class: 'btn btn-out btn-fw', style: 'margin-bottom:12px',
      onclick: abrirImportacionCompleta, html: '＋ Incorporar copia como negocio nuevo' }));
  }
  backupCard.appendChild(h('div', { class: 'alrt-sub', style: 'margin-bottom:8px' },
    'Preparación para Cloud: guarda una copia cifrada del negocio seleccionado y sus evidencias de servicio, para ensayar la migración en VELO Cloud (Configuración → Migración desde Desktop) mientras el negocio sigue trabajando aquí. El día del corte se usa «Corte final a Cloud».'));
  // Camino principal (10 nov 2026): sin archivos, con ensayo y descongelamiento automático.
  if (window.api.cloudDirect && !window.VeloCutover?.frozen || window.VeloCutover?.cloud) backupCard.appendChild(h('button', { class: 'btn btn-dark', style: 'margin-bottom:12px;margin-right:8px', onclick: abrirPasarACloud }, 'Pasar a VELO Cloud'));
  backupCard.appendChild(h('button', { class: 'btn btn-out', style: 'margin-bottom:12px', onclick: abrirPreparacionCloud }, 'Preparar migración a Cloud'));
  // Corte final a Cloud: congela el negocio en todas sus terminales y saca la copia que Cloud activa.
  const cutover = window.VeloCutover;
  if (cutover?.frozen) {
    backupCard.appendChild(h('div', { class: 'alrt a', style: 'margin-bottom:10px' }, h('div', { class: 'alrt-dot a' }), h('div', null,
      h('div', { class: 'alrt-title' }, 'Negocio en modo consulta'),
      h('div', { class: 'alrt-sub' }, `Desktop ya no guarda cambios en ninguna terminal. Congelado para el corte a VELO Cloud el ${new Date(cutover.frozenAt).toLocaleString('es-DO')}`))));
    backupCard.appendChild(h('button', { class: 'btn btn-out', style: 'margin-bottom:12px;margin-right:8px', onclick: abrirCorteCloud }, 'Sacar otra vez la copia final'));
    if (sessionUser()?.role === 'superadmin') backupCard.appendChild(h('button', { class: 'btn btn-out', style: 'margin-bottom:12px', onclick: abrirDescongelarCorte }, 'Descongelar negocio'));
  } else if (cutover) {
    backupCard.appendChild(h('button', { class: 'btn btn-out', style: 'margin-bottom:12px;margin-left:8px', onclick: abrirCorteCloud }, 'Corte final a Cloud (con archivo)'));
  }
  // Datos de prueba de VELO TECH (artículo con IMEI) que impiden pasar a Cloud.
  const techTest = h('div', { id: 'tech-test-data' });
  backupCard.appendChild(techTest);
  void renderDatosPruebaTech(techTest);
  if (info.backups?.length) {
    const bList = h('div');
    bList.appendChild(h('div', { style: 'font-size:11px;font-weight:700;color:var(--muted);margin-bottom:8px;text-transform:uppercase;letter-spacing:.05em' }, 'Backups disponibles'));
    info.backups.forEach(b => {
      const nombre   = typeof b === 'string' ? b : b.name || b;
      const fechaStr = nombre.match(/(\d{4}-\d{2}-\d{2})/)?.[1] || '';
      const esHoy    = fechaStr === today();
      const row      = h('div', { class: 'fxb', style: 'padding:8px 0;border-bottom:1px solid var(--line2)' });
      row.appendChild(h('div', null,
        h('div', { style: `font-size:12px;font-family:var(--mono);color:${esHoy?'var(--green)':'var(--ink)'}` }, nombre),
        h('div', { style: 'font-size:10px;color:var(--muted2)' }, esHoy ? 'Hoy' : fechaStr ? fdate(fechaStr) : '')
      ));
      row.appendChild(h('button', {
        class: 'btn btn-ghost btn-sm',
        style: 'color:var(--amber);font-size:11px',
        html: `${svg('return')} Restaurar`,
        onclick: () => restaurarBackupEspecifico(nombre)
      }));
      bList.appendChild(row);
    });
    backupCard.appendChild(bList);
  } else {
    backupCard.appendChild(h('div', { style: 'font-size:12px;color:var(--muted2);padding:8px 0' }, 'Sin backups todavía'));
  }
  colRight.appendChild(backupCard);

  // ── Licencia (solo superadmin) ───────────────
  if (isSA) {
    const licColor = !lic ? 'var(--muted)' :
      lic.blocked     ? 'var(--red)'   :
      lic.inGrace     ? 'var(--amber)' :
      lic.warningSoon ? 'var(--amber)' : 'var(--green)';
    const licLabel = !lic ? 'No disponible' :
      lic.development  ? 'Modo desarrollo — licencia no requerida' :
      lic.blocked      ? 'Sin licencia — bloqueado' :
      lic.inGrace      ? `Período de gracia — ${lic.graceDaysLeft}d restantes` :
      lic.legacyNotice ? `Por renovar — ${lic.legacyDaysLeft}d restantes` :
      lic.warningSoon  ? `Vence en ${lic.daysLeft} días` :
      lic.licensed     ? `Activa${lic.expiry==='Perpetua'?' (Perpetua)':' — Vence: '+lic.expiry}` : 'Desconocido';

    const licCard = h('div', { class: 'card' });
    licCard.innerHTML = `
      <div class="fxb mb8">
        <div class="card-title">Licencia del Sistema</div>
        <span class="badge ${lic?.licensed?'g':lic?.inGrace?'a':'r'}" style="font-size:11px">
          ${lic?.development?'Desarrollo':lic?.licensed?'Activa':lic?.inGrace?'Gracia':'Sin licencia'}
        </span>
      </div>
      <div class="tr" style="font-size:12px;margin-bottom:6px">
        <span>Estado</span>
        <span style="font-weight:600;color:${licColor}">${licLabel}</span>
      </div>
      ${lic?.business ? `<div class="tr" style="font-size:12px;margin-bottom:6px">
        <span>Negocio</span><span style="font-weight:600">${_esc(lic.business)}</span>
      </div>` : ''}
      <div class="tr" style="font-size:12px;margin-bottom:6px">
        <span>Producto</span><span style="font-weight:600">${lic?.requiredProduct === 'velo_tech_pos' ? 'VELO TECH POS' : 'VELO POS'}</span>
      </div>
      ${lic?.products?.length ? `<div class="tr" style="font-size:12px;margin-bottom:6px">
        <span>Suite habilitada</span><span style="font-weight:600">${lic.products.map(p => p === 'velo_tech_pos' ? 'VELO TECH POS' : 'VELO POS').join(' + ')}</span>
      </div>` : ''}
      <div class="tr" style="font-size:11px;color:var(--muted);margin-bottom:12px">
        <span>ID de máquina</span>
        <span style="font-family:var(--mono);font-size:10px">${_esc(lic?.machineId||'—')}</span>
      </div>
      ${lic?.inGrace||lic?.blocked||!lic?.licensed ? `
        <div class="alrt a" style="margin-bottom:12px">
          <div class="alrt-dot a"></div>
          <div>
            <div class="alrt-title">Activar licencia</div>
            <div class="alrt-sub">Contacta al proveedor con el ID de máquina.</div>
          </div>
        </div>
        <div class="fg" style="margin-bottom:8px">
          <label class="lbl">Clave de licencia</label>
          <textarea class="inp no-uppercase" id="lic-key" rows="3" data-uppercase="off" placeholder="3|ABCD...|Negocio|2027-01-01|velo_pos|FIRMA"
                 style="font-family:var(--mono);font-size:11px;resize:none;white-space:nowrap;overflow-x:auto"
                 onpaste="setTimeout(()=>{this.value=this.value.replace(/[\r\n]+/g,'')},0)"></textarea>
        </div>
        <button class="btn btn-green btn-fw" onclick="activarLicencia()">
          ${svg('check')} Activar licencia
        </button>` : `
        <button class="btn btn-out btn-sm" onclick="openModal('<div class=\\'modal-title\\'>ID de Máquina</div><div style=\\'font-family:monospace;font-size:12px;padding:14px;background:var(--surface2);border-radius:8px;word-break:break-all\\'>${_esc(lic?.machineId||'')}</div><div class=\\'modal-foot\\'><button class=\\'btn btn-out\\' onclick=\\'closeModal()\\'>Cerrar</button></div>')">
          Ver ID de máquina
        </button>`}`;
    colRight.appendChild(licCard);
  }

  // ── Licencia en línea (admin y superadmin) ───
  // El equipo se conecta solo una vez al día para renovar la licencia mientras el plan
  // esté al día; aquí se ve la última conexión y se puede intentar en el momento.
  if (isAdmin) {
    const onlineCard = h('div', { class: 'card', id: 'lic-online-card', style: 'display:none' });
    colRight.appendChild(onlineCard);
    _renderLicenciaEnLinea(onlineCard);
  }

  // ── Categorías (scroll interno) ──────────────
  const catCard = h('div', { class: 'card' });
  catCard.appendChild(h('div', { class: 'fxb mb8' },
    h('div', { class: 'card-title' }, 'Categorías'),
    h('button', { class: 'btn btn-dark btn-sm', onclick: openNuevaCategoriaModal, html: `${svg('plus')} Nueva` })
  ));
  const catScroll = h('div', { style: 'max-height:220px;overflow-y:auto;overflow-x:hidden' });
  const catListEl = h('div', { id: 'cat-list' });
  _renderCatList(catListEl);
  catScroll.appendChild(catListEl);
  catCard.appendChild(catScroll);
  colRight.appendChild(catCard);

  // ── Usuarios ─────────────────────────────────
  const usersCard = h('div', { class: 'card' });
  usersCard.appendChild(h('div', { class: 'fxb mb8' },
    h('div', { class: 'card-title' }, 'Usuarios del sistema'),
    h('button', { class: 'btn btn-dark btn-sm', onclick: openNuevoCajeroModal, html: `${svg('plus')} Nuevo cajero` })
  ));
  const users = (window._cachedUsers || []).filter(u => u.role !== 'superadmin');
  if (!users.length) {
    usersCard.appendChild(h('div', { style: 'color:var(--muted2);font-size:12px' }, 'Sin usuarios'));
  } else {
    users.forEach(u => {
      const row = h('div', { class: 'fxb', style: 'padding:10px 0;border-bottom:1px solid var(--line2)' });
      row.appendChild(h('div', { class: 'flex', style: 'gap:8px' },
        h('div', { class: 'sb-av', style: `width:32px;height:32px;font-size:11px;opacity:${u.active?1:0.4}` }, u.avatar||u.name?.[0]||'U'),
        h('div', null,
          h('div', { style: `font-size:13px;font-weight:600;color:${u.active?'var(--ink)':'var(--muted)'}` }, u.name),
          h('div', { class: 'ts' }, u.email),
          ...(u.role === 'cajero' ? [h('div', { class: 'ts', style: 'margin-top:2px' },
            'Accesos y límites administrados desde Módulos del sistema'
          )] : [])
        )
      ));
      const actions = h('div', { class: 'flex', style: 'gap:5px' });
      actions.appendChild(h('span', { class: `badge ${u.role==='admin'?'b':'g'}` }, u.role));
      actions.appendChild(h('span', { class: `badge ${u.active?'g':'r'}` }, u.active?'Activo':'Inactivo'));
      if (!(u.role==='admin' && u.id===user?.id)) {
        actions.appendChild(h('button', { class: 'btn btn-ghost btn-sm', title: 'Editar', html: svg('edit'), onclick: () => openEditarUsuarioModal(u) }));
        if (u.role !== 'admin') {
          actions.appendChild(h('button', {
            class: 'btn btn-ghost btn-sm',
            title: u.active ? 'Desactivar' : 'Activar',
            style: `color:${u.active?'var(--red)':'var(--green)'}`,
            html: u.active ? svg('lock') : svg('check'),
            onclick: () => toggleUsuario(u)
          }));
        }
      }
      row.appendChild(actions);
      usersCard.appendChild(row);
    });
  }
  colRight.appendChild(usersCard);

  // ── Controles de autorización del POS ───────────────────────────
  if (isAdmin) {
    const discountLimit = Number.isFinite(Number(settings.pos_discount_auth_limit_pct))
      ? Math.min(100, Math.max(0, Number(settings.pos_discount_auth_limit_pct))) : 10;
    const priceChangeEnabled = settings.pos_price_change_enabled !== '0';
    const priceReductionLimit = Number.isFinite(Number(settings.pos_price_max_reduction_amount))
      ? Math.max(0, Number(settings.pos_price_max_reduction_amount)) : 0;
    const priceIncreaseLimit = Number.isFinite(Number(settings.pos_price_max_increase_amount))
      ? Math.max(0, Number(settings.pos_price_max_increase_amount)) : 0;
    const cashierAutoCreditLimit = Number.isFinite(Number(settings.pos_cashier_auto_credit_limit_amount))
      ? Math.max(0, Number(settings.pos_cashier_auto_credit_limit_amount)) : 0;
    const policyCard = h('div', { class: 'card', id: 'cfg-pos-controls-card' });
    policyCard.innerHTML = `
      <div class="card-title">Controles del Punto de Venta</div>
      <div style="font-size:11px;color:var(--muted2);margin:4px 0 14px">
        Define cuándo el POS debe solicitar autorización para descuentos y cambios manuales de precio.
      </div>

      <div class="fg">
        <label class="lbl">Descuento máximo sin contraseña (%)</label>
        <input class="inp" id="cfg-discount-auth-limit" type="number" min="0" max="100" step="0.01"
               value="${discountLimit}"/>
        <div style="font-size:10px;color:var(--muted2);margin-top:4px;line-height:1.45">
          Aplica únicamente al cajero. Si colocas 15, podrá aplicar hasta 15%; al colocar 16% deberá ingresar la contraseña de un administrador o superadministrador.
        </div>
      </div>

      <div style="border-top:1px solid var(--line2);margin:14px 0 12px"></div>
      <label style="display:flex;align-items:flex-start;gap:9px;cursor:pointer">
        <input type="checkbox" id="cfg-price-change-enabled" ${priceChangeEnabled ? 'checked' : ''}
               onchange="document.getElementById('cfg-price-reduction-limit').disabled=!this.checked;document.getElementById('cfg-price-increase-limit').disabled=!this.checked"/>
        <span>
          <strong style="font-size:12px">Permitir al cajero cambiar precios</strong>
          <span style="display:block;font-size:10px;color:var(--muted2);margin-top:2px">
            Al desactivarlo, el cajero solo podrá usar Detalle o Mayorista. Administrador y superadministrador conservan acceso libre.
          </span>
        </span>
      </label>

      <div class="fg" style="margin-top:12px">
        <label class="lbl">Reducción máxima sin clave (RD$ por unidad)</label>
        <input class="inp" id="cfg-price-reduction-limit" type="number" min="0" max="99999999" step="0.01"
               value="${priceReductionLimit}" ${priceChangeEnabled ? '' : 'disabled'}/>
        <div style="font-size:10px;color:var(--muted2);margin-top:4px;line-height:1.45">
          Aplica únicamente al cajero y se mide desde el menor precio válido entre Detalle y Mayorista. Cero exige la clave para cualquier precio inferior al catálogo.
        </div>
      </div>

      <div class="fg" style="margin-top:12px">
        <label class="lbl">Aumento máximo sin clave (RD$ por unidad)</label>
        <input class="inp" id="cfg-price-increase-limit" type="number" min="0" max="99999999" step="0.01"
               value="${priceIncreaseLimit}" ${priceChangeEnabled ? '' : 'disabled'}/>
        <div style="font-size:10px;color:var(--muted2);margin-top:4px;line-height:1.45">
          Se mide desde el mayor precio válido entre Detalle y Mayorista. El aumento queda registrado como precio especial de esa venta y nunca como descuento.
        </div>
      </div>

      <div style="border-top:1px solid var(--line2);margin:14px 0 12px"></div>
      <div class="fg" style="margin-bottom:0">
        <label class="lbl">Crédito automático máximo por cliente sin límite (RD$)</label>
        <input class="inp" id="cfg-cashier-auto-credit-limit" type="number" min="0" max="999999999" step="0.01"
               value="${cashierAutoCreditLimit}"/>
        <div style="font-size:10px;color:var(--muted2);margin-top:4px;line-height:1.45">
          Si un cliente no tiene límite, el cajero puede asignarle automáticamente hasta este monto al cerrar su primera venta a crédito. Cero exige autorización para cualquier monto. Administrador y superadministrador no quedan restringidos.
        </div>
      </div>`;
    colRight.appendChild(policyCard);
  }

  // ── Clave especial para cambio de precio en POS ─────────────────
  if (isAdmin) {
    const priceKeyConfigured = settings.pos_price_change_password_set === '1';
    const priceKeyCard = h('div', { class: 'card' });
    priceKeyCard.innerHTML = `
      <div class="fxb mb8">
        <div class="card-title">Clave para cambio de precio</div>
        <span id="price-key-status" class="badge ${priceKeyConfigured ? 'g' : 'a'}">
          ${priceKeyConfigured ? 'Configurada' : 'No configurada'}
        </span>
      </div>
      <div class="alrt ${priceKeyConfigured ? 'b' : 'a'}" style="margin-bottom:12px">
        <div class="alrt-dot ${priceKeyConfigured ? 'b' : 'a'}"></div>
        <div>
          <div class="alrt-title">Clave especial del POS</div>
          <div class="alrt-sub">
            El cajero la necesitará cuando una reducción o un aumento supere el monto permitido por la política anterior.
            No es la contraseña de login del administrador.
          </div>
        </div>
      </div>
      <div class="fg">
        <label class="lbl">Nueva clave especial</label>
        <input class="inp no-uppercase" id="cfg-price-key" type="password" data-uppercase="off"
               autocomplete="new-password" autocapitalize="none" spellcheck="false"
               placeholder="Mínimo 6 caracteres"/>
      </div>
      <div class="fg">
        <label class="lbl">Confirmar clave</label>
        <input class="inp no-uppercase" id="cfg-price-key-confirm" type="password" data-uppercase="off"
               autocomplete="new-password" autocapitalize="none" spellcheck="false"
               placeholder="Repite la clave"/>
        <div style="font-size:10px;color:var(--muted2);margin-top:4px">
          Admite mayúsculas y minúsculas y distingue entre ambas.
        </div>
      </div>
      <button class="btn btn-dark btn-fw" id="btn-save-price-key">
        ${svg('lock')} Guardar clave especial
      </button>`;
    colRight.appendChild(priceKeyCard);
    priceKeyCard.querySelector('#btn-save-price-key')?.addEventListener('click', guardarClavePrecioPOS);
  }

  // ── Diagnóstico del sistema (solo superadmin) ──
  if (isSA) {
    const diagCard = h('div', { class: 'card', id: 'diag-card' });
    diagCard.innerHTML = `
      <div class="fxb mb8">
        <div class="card-title">Diagnóstico del sistema</div>
        <button class="btn btn-dark btn-sm" id="diag-btn">
          ${svg('refresh')} Ejecutar
        </button>
      </div>
      <div id="diag-body" style="font-size:12px;color:var(--muted2)">
        Presiona "Ejecutar" para revisar el estado completo del sistema.
      </div>`;
    diagCard.querySelector('#diag-btn')?.addEventListener('click', runDiagnosis);
    colRight.appendChild(diagCard);
  }

  // ── Impresiones fallidas (solo superadmin) ──
  if (isSA) {
    const failedJobs = await window.api.print.getJobs({})
      .then(jobs => (jobs || []).filter(j => j.status === 'failed'))
      .catch(() => []);

    const failCard = h('div', { class: 'card' });
    const rowsHtml = failedJobs.length ? failedJobs.slice(0, 15).map(j => `
      <tr data-ref-id="${j.reference_id||''}">
        <td style="padding:6px 6px;font-size:11px">${_escHtml(j.type)} #${j.reference_id||'—'}</td>
        <td style="padding:6px 6px;font-size:11px;color:var(--muted2)">${_escHtml((j.created_at||'').slice(0,16))}</td>
        <td style="padding:6px 6px;font-size:11px;color:#ef4444" title="${_escHtml(j.error)}">${_escHtml((j.error||'').slice(0,40))}</td>
        <td style="padding:6px 6px;text-align:right">
          ${j.type === 'ticket' && j.reference_id
            ? `<button class="btn btn-out btn-sm pj-retry">${svg('refresh')} Reintentar</button>`
            : `<span style="font-size:10px;color:var(--muted2)">Reimprime desde su módulo</span>`}
        </td>
      </tr>`).join('') : `<tr><td colspan="4" style="padding:14px;text-align:center;color:var(--muted2);font-size:12px">Sin impresiones fallidas recientes</td></tr>`;

    failCard.innerHTML = `
      <div class="fxb mb8"><div class="card-title">Impresiones fallidas</div></div>
      <div style="font-size:11px;color:var(--muted2);margin-bottom:10px">
        Últimos intentos de impresión que fallaron (impresora ocupada, desconectada, etc.).
        Los tickets de venta se pueden reintentar aquí mismo; el resto debe reimprimirse
        desde su módulo de origen.
      </div>
      <table style="width:100%;border-collapse:collapse">
        <tbody>${rowsHtml}</tbody>
      </table>`;
    colRight.appendChild(failCard);

    failCard.querySelectorAll('.pj-retry').forEach(btn => {
      btn.addEventListener('click', () => {
        const refId = parseInt(btn.closest('tr')?.dataset.refId, 10);
        if (refId && typeof reimprimirVenta === 'function') reimprimirVenta(refId);
      });
    });
  }

  // ── Ensamblar ────────────────────────────────
  grid.appendChild(colLeft);
  grid.appendChild(colRight);
  root.appendChild(grid);

  // Swap atómico: reemplazar todo el contenido de una sola vez (sin destello).
  el.replaceChildren(...Array.from(root.childNodes));
}

// ══════════════════════════════════════════════
// GUARDAR CONFIGURACIÓN
// ══════════════════════════════════════════════
async function guardarConfiguracion() {
  const uid = user?.id;
  const closeRequiredEl = document.getElementById('cfg-cash-close-required');
  const closeTimeEl = document.getElementById('cfg-business-close-time');
  if (closeRequiredEl) {
    const enabled = closeRequiredEl.checked;
    const closeTime = closeTimeEl?.value?.trim() || '';
    if (enabled && !/^([01]\d|2[0-3]):[0-5]\d$/.test(closeTime)) {
      toast('Selecciona una hora válida para el cierre del negocio', 'e');
      closeTimeEl?.focus();
      return;
    }
    for (const [key, value] of [
      ['business_close_time', closeTime],
      ['cash_close_required_after_hours', enabled ? '1' : '0'],
    ]) {
      const r = await window.api.settings.set({ key, value, requestUserId: uid });
      if (r && !r.ok) { toast(r.error || 'No se pudo guardar el horario de cierre', 'e'); return; }
    }
  }
  const discountLimitEl = document.getElementById('cfg-discount-auth-limit');
  if (discountLimitEl) {
    const discountLimit = Number(discountLimitEl.value);
    const priceEnabled = document.getElementById('cfg-price-change-enabled')?.checked !== false;
    const reductionEl = document.getElementById('cfg-price-reduction-limit');
    const reductionLimit = Number(reductionEl?.value);
    const increaseEl = document.getElementById('cfg-price-increase-limit');
    const increaseLimit = Number(increaseEl?.value);
    const autoCreditEl = document.getElementById('cfg-cashier-auto-credit-limit');
    const autoCreditLimit = Number(autoCreditEl?.value);
    if (!Number.isFinite(discountLimit) || discountLimit < 0 || discountLimit > 100) {
      toast('El límite de descuento debe estar entre 0% y 100%', 'e');
      discountLimitEl.focus();
      return;
    }
    if (!Number.isFinite(reductionLimit) || reductionLimit < 0) {
      toast('La reducción de precio debe ser un monto válido mayor o igual a cero', 'e');
      reductionEl?.focus();
      return;
    }
    if (!Number.isFinite(increaseLimit) || increaseLimit < 0) {
      toast('El aumento de precio debe ser un monto válido mayor o igual a cero', 'e');
      increaseEl?.focus();
      return;
    }
    if (!Number.isFinite(autoCreditLimit) || autoCreditLimit < 0) {
      toast('El límite automático de crédito debe ser un monto válido mayor o igual a cero', 'e');
      autoCreditEl?.focus();
      return;
    }
    for (const [key, value] of [
      ['pos_discount_auth_limit_pct', String(Math.round(discountLimit * 100) / 100)],
      ['pos_price_change_enabled', priceEnabled ? '1' : '0'],
      ['pos_price_max_reduction_amount', String(Math.round(reductionLimit * 100) / 100)],
      ['pos_price_max_increase_amount', String(Math.round(increaseLimit * 100) / 100)],
      ['pos_cashier_auto_credit_limit_amount', String(Math.round(autoCreditLimit * 100) / 100)],
    ]) {
      const r = await window.api.settings.set({ key, value, requestUserId: uid });
      if (r && !r.ok) { toast(r.error || 'No se pudo guardar el control del POS', 'e'); return; }
    }
  }
  const fields = [
    ['biz_name',    'cfg-biz-name'],
    ['biz_addr',    'cfg-biz-addr'],
    ['biz_municipio', 'cfg-biz-municipio'],
    ['biz_provincia', 'cfg-biz-provincia'],
    ['biz_phone',   'cfg-biz-phone'],
    ['biz_email',   'cfg-biz-email'],
    ['biz_web',     'cfg-biz-web'],
    ['receipt_msg', 'cfg-receipt-msg'],
    ['invoice_notes', 'cfg-invoice-notes'],
    ['biz_bank_name',    'cfg-bank-name'],
    ['biz_bank_account', 'cfg-bank-account'],
    ['biz_bank_holder',  'cfg-bank-holder'],
    ['biz_bank_iban',    'cfg-bank-iban'],
  ];
  for (const [key, id] of fields) {
    const val = document.getElementById(id)?.value?.trim() || '';
    const r = await window.api.settings.set({ key, value: val, requestUserId: uid });
    if (r && !r.ok) { toast(r.error || 'Sin permisos para guardar configuración', 'e'); return; }
  }

  // Campos fiscales — solo si el módulo fiscal está activo
  const fiscalCheck = document.getElementById('cfg-fiscal-enabled');
  if (fiscalCheck) {
    const fiscalOn = fiscalCheck.checked ? '1' : '0';
    const r = await window.api.settings.set({ key: 'fiscal_enabled', value: fiscalOn, requestUserId: uid });
    if (r && !r.ok) { toast(r.error || 'Sin permisos', 'e'); return; }
  }
  const rncEl = document.getElementById('cfg-biz-rnc');
  if (rncEl) await window.api.settings.set({ key: 'biz_rnc', value: rncEl.value.trim(), requestUserId: uid });
  const taxEl = document.getElementById('cfg-tax');
  if (taxEl) await window.api.settings.set({ key: 'tax_pct', value: taxEl.value.trim(), requestUserId: uid });
  const invoiceTaxEl = document.getElementById('cfg-invoice-tax-toggle');
  if (invoiceTaxEl) {
    const result = await window.api.settings.set({
      key: 'pos_invoice_tax_toggle', value: invoiceTaxEl.checked ? '1' : '0', requestUserId: uid,
    });
    if (result && !result.ok) { toast(result.error || 'No se pudo guardar la opción de ITBIS', 'e'); return; }
  }
  const chargesTaxEl = document.getElementById('cfg-charges-taxable');
  if (chargesTaxEl) {
    await window.api.settings.set({
      key: 'charges_taxable', value: chargesTaxEl.checked ? '1' : '0', requestUserId: uid,
    });
  }

  const s = await window.api.settings.getAll();
  CFG.biz          = s.biz_name      || CFG.biz;
  CFG.rnc          = s.biz_rnc       || CFG.rnc;
  CFG.addr         = s.biz_addr      || CFG.addr;
  CFG.phone        = s.biz_phone     || CFG.phone;
  CFG.fiscalEnabled = s.fiscal_enabled === '1';
  CFG.itbis        = parseFloat(s.tax_pct) || 18;
  CFG.charges_taxable = s.charges_taxable === '1';
  CFG.invoiceTaxToggleEnabled = s.pos_invoice_tax_toggle === '1';
  CFG.businessCloseTime = s.business_close_time || '';
  CFG.cashCloseRequiredAfterHours = s.cash_close_required_after_hours || '0';
  DB.settings = s;
  if (typeof _startCashCloseMonitor === 'function') _startCashCloseMonitor();
  toast('✓ Configuración guardada');
}

async function guardarClavePrecioPOS() {
  const pass = document.getElementById('cfg-price-key')?.value || '';
  const pass2 = document.getElementById('cfg-price-key-confirm')?.value || '';
  if (pass.length < 6) { toast('La clave debe tener al menos 6 caracteres', 'err'); return; }
  if (pass !== pass2) { toast('Las claves no coinciden', 'err'); return; }

  const btn = document.getElementById('btn-save-price-key');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `${svg('clock')} Guardando...`;
  }

  const res = await window.api.auth.setPriceChangePassword({
    password: pass,
    requestUserId: sessionUser()?.id || user?.id,
  }).catch(e => ({ ok: false, error: e?.message || 'No se pudo guardar la clave' }));

  if (btn) {
    btn.disabled = false;
    btn.innerHTML = `${svg('lock')} Guardar clave especial`;
  }

  if (!res?.ok) {
    toast(res?.error || 'No se pudo guardar la clave', 'err');
    return;
  }

  document.getElementById('cfg-price-key').value = '';
  document.getElementById('cfg-price-key-confirm').value = '';
  const badge = document.getElementById('price-key-status');
  if (badge) {
    badge.className = 'badge g';
    badge.textContent = 'Configurada';
  }
  if (DB.settings) DB.settings.pos_price_change_password_set = '1';
  toast('✓ Clave especial de cambio de precio guardada');
}


// ══════════════════════════════════════════════
// DIAGNÓSTICO DEL SISTEMA
// ══════════════════════════════════════════════
async function runDiagnosis() {
  const body = document.getElementById('diag-body');
  const btn  = document.getElementById('diag-btn');
  if (!body) return;

  if (btn) btn.disabled = true;
  body.innerHTML = `<div style="color:var(--muted2);font-size:12px;padding:8px 0">Analizando sistema...</div>`;

  let res;
  try {
    if (!window.api?.system?.diagnose) {
      throw new Error('El puente de diagnóstico no está disponible. Reinicia la app en modo desarrollo.');
    }
    res = await window.api.system.diagnose({ requestUserId: user?.id });
  } catch (e) {
    if (btn) btn.disabled = false;
    body.innerHTML = `<div style="color:var(--red);font-size:12px">${e.message || 'Error al ejecutar diagnóstico'}</div>`;
    return;
  }
  if (btn) btn.disabled = false;

  if (!res?.ok) {
    body.innerHTML = `<div style="color:var(--red);font-size:12px">${res?.error || 'Error al ejecutar diagnóstico'}</div>`;
    return;
  }

  const { results, score, errors, warns, timestamp } = res;

  const scoreColor = score === 'healthy' ? 'var(--green)' : score === 'warn' ? 'var(--amber)' : 'var(--red)';
  const scoreLabel = score === 'healthy' ? 'Sistema saludable' : score === 'warn' ? `${warns} advertencia${warns>1?'s':''}` : `${errors} error${errors>1?'es':''}`;
  const scoreIcon  = score === 'healthy' ? '✓' : score === 'warn' ? '⚠' : '✗';

  const statusColor = s => s === 'ok' ? 'var(--green)' : s === 'warn' ? 'var(--amber)' : 'var(--red)';
  const statusIcon  = s => s === 'ok' ? '●' : s === 'warn' ? '●' : '●';
  const escDiag = v => String(v == null ? '' : v)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;');
  const catLabel = c => ({
    nucleo: 'Núcleo',
    seguridad: 'Seguridad',
    operacion: 'Operación',
    negocio: 'Negocio',
    fiscal: 'Fiscal',
    contabilidad: 'Contabilidad',
    codigo: 'Código',
    sistema: 'Sistema',
    hardware: 'Hardware',
  }[c] || 'Sistema');

  body.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:6px;
                background:var(--bg2);margin-bottom:10px">
      <span style="font-size:16px;color:${scoreColor};font-weight:700">${scoreIcon}</span>
      <span style="font-size:13px;font-weight:600;color:${scoreColor}">${scoreLabel}</span>
      <span style="font-size:10px;color:var(--muted2);margin-left:auto">
        ${new Date(timestamp).toLocaleTimeString('es-DO')}
      </span>
    </div>
    ${results.map(r => `
      <div style="display:flex;align-items:flex-start;gap:8px;padding:7px 0;
                  border-bottom:1px solid var(--line2)">
        <span style="color:${statusColor(r.status)};font-size:10px;margin-top:2px;flex-shrink:0">${statusIcon(r.status)}</span>
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span style="font-size:12px;font-weight:600;color:var(--ink)">${escDiag(r.label)}</span>
            <span style="font-size:9px;padding:1px 6px;border-radius:100px;background:var(--surface2);color:var(--muted2)">
              ${catLabel(r.category)}
            </span>
            <span style="font-size:10px;padding:1px 6px;border-radius:100px;
                         background:${r.status==='ok'?'var(--green-bg, #f0fdf4)':r.status==='warn'?'var(--amber-bg, #fffbeb)':'var(--red-bg, #fef2f2)'};
                         color:${statusColor(r.status)}">
              ${r.status === 'ok' ? 'OK' : r.status === 'warn' ? 'Advertencia' : 'Error'}
            </span>
          </div>
          <div style="font-size:11px;color:var(--muted2);margin-top:3px;line-height:1.4">${escDiag(r.detail)}</div>
          ${r.impact ? `<div style="font-size:10.5px;color:var(--muted);margin-top:5px;line-height:1.35">
            <strong style="color:var(--ink)">Impacto:</strong> ${escDiag(r.impact)}
          </div>` : ''}
          ${r.fix ? `<div style="font-size:10.5px;color:var(--muted);margin-top:3px;line-height:1.35">
            <strong style="color:var(--ink)">Acción:</strong> ${escDiag(r.fix)}
          </div>` : ''}
        </div>
    </div>`).join('')}
    <div style="margin-top:8px;text-align:right">
      <button class="btn btn-ghost btn-sm" id="diag-rerun-btn" style="font-size:11px">
        Ejecutar de nuevo
      </button>
    </div>`;
  document.getElementById('diag-rerun-btn')?.addEventListener('click', runDiagnosis);
}

window.runDiagnosis = runDiagnosis;

// ── Toggle módulo fiscal (solo superadmin) ────
function toggleFiscal(activo) {
  const fields  = document.getElementById('fiscal-fields');
  const track   = document.getElementById('fiscal-track');
  const thumb   = document.getElementById('fiscal-thumb');
  const label   = track?.nextElementSibling;
  if (fields)  fields.style.display  = activo ? 'block' : 'none';
  if (track)   track.style.background = activo ? 'var(--accent)' : 'var(--line)';
  if (thumb)   thumb.style.left       = activo ? '21px' : '3px';
  if (label)   label.textContent      = activo ? 'Activo' : 'Inactivo';
}

// ══════════════════════════════════════════════
// USUARIOS
// ══════════════════════════════════════════════
function openEditarUsuarioModal(u) {
  openModal(`
    <div class="modal-title">Editar Usuario</div>
    <div class="modal-sub">${_esc(u.name)} · ${_esc(u.role)}</div>
    <div class="g2">
      <div class="fg"><label class="lbl">Nombre completo *</label>
        <input class="inp" id="eu-name" type="text" value="${_esc(u.name||'')}"/></div>
      <div class="fg"><label class="lbl">Email *</label>
        <input class="inp" id="eu-email" type="email" value="${_esc(u.email||'')}"/></div>
    </div>
    <div class="g2">
      <div class="fg"><label class="lbl">Nueva contraseña</label>
        <input class="inp" id="eu-pass" type="password" placeholder="Dejar vacío para no cambiar"/></div>
      <div class="fg"><label class="lbl">Iniciales (avatar)</label>
        <input class="inp" id="eu-avatar" type="text" value="${_esc(u.avatar||'')}" maxlength="2"/></div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-out" id="eu-cancel">Cancelar</button>
      <button class="btn btn-green" id="eu-save">${svg('check')} Guardar</button>
    </div>`, 'ajustes-mobile-modal');
  // Eventos propios: el botón con argumento no lo reconoce la lista blanca de
  // _bindModalSafeActions, así que lo enganchamos aquí directamente.
  document.getElementById('eu-cancel')?.addEventListener('click', () => closeModal());
  document.getElementById('eu-save')?.addEventListener('click', () => guardarEdicionUsuario(u.id));
}

async function guardarEdicionUsuario(id) {
  const name   = document.getElementById('eu-name')?.value?.trim();
  const email  = document.getElementById('eu-email')?.value?.trim();
  const pass   = document.getElementById('eu-pass')?.value;
  const avatar = document.getElementById('eu-avatar')?.value?.trim().toUpperCase() || '';
  if (!name)  { toast('El nombre es requerido', 'err'); return; }
  if (!email) { toast('El email es requerido', 'err');  return; }
  if (pass && pass.length < 6) { toast('Mínimo 6 caracteres', 'err'); return; }
  const existing = (window._cachedUsers||[]).find(u=>u.id===id);
  const data = {
    name, email, role: existing?.role||'cajero', avatar: avatar||name[0].toUpperCase(), active: existing?.active??1,
  };
  const result = await window.api.users.update({ id, data, requestUserId: sessionUser().id });
  if (!result.ok) { toast(result.error||'Error', 'err'); return; }
  if (pass) {
    await window.api.users.changePassword({ id, password: pass, requestUserId: sessionUser().id });
  }
  window._cachedUsers = await window.api.users.getAll() || [];
  closeModal();
  toast(`✓ Usuario ${name} actualizado`);
  veloRepaint(() => renderConfiguracion(document.getElementById('page')));
}

async function toggleUsuario(u) {
  confirmModal(`¿Deseas ${u.active?'desactivar':'activar'} a <strong>${_esc(u.name)}</strong>?`,
    async () => {
      const result = await window.api.users.update({ id: u.id, data: {...u, active: u.active?0:1}, requestUserId: sessionUser().id });
      if (!result.ok) { toast(result.error||'Error', 'err'); return; }
      window._cachedUsers = await window.api.users.getAll() || [];
      toast(`✓ Usuario ${u.active?'desactivado':'activado'}`);
      veloRepaint(() => renderConfiguracion(document.getElementById('page')));
    },
    u.active ? 'Desactivar' : 'Activar',
    u.active ? 'btn-red' : 'btn-green'
  );
}

// ══════════════════════════════════════════════
// BACKUPS
// ══════════════════════════════════════════════
async function hacerBackupManual() {
  const result = await window.api.backup.create({ requestUserId: sessionUser().id });
  if (result.ok) {
    toast(`✓ Backup creado`);
    veloRepaint(() => renderConfiguracion(document.getElementById('page')));
  } else {
    toast(result.error||'Error al crear backup', 'err');
  }
}

function abrirPreparacionCloud() {
  openModal(`<div class="modal-title">Preparar migración a Cloud</div>
    <div class="modal-sub">Puedes seguir trabajando en Desktop. Se copiará la base completa del negocio seleccionado, incluyendo historial, saldos y numeración, junto con las evidencias de servicio disponibles.</div>
    <div class="alrt-sub" style="margin:12px 0">Este archivo es una copia inicial: las operaciones posteriores necesitarán una sincronización final. Todavía no importa ni activa el negocio en Cloud. Si tienes varios negocios, prepara cada uno por separado.</div>
    <div class="fg"><label class="lbl">Clave para proteger el archivo</label><input class="inp" id="cloud-export-pass" type="password" autocomplete="new-password" maxlength="1024" placeholder="Mínimo 12 caracteres"></div>
    <div class="fg"><label class="lbl">Confirmar clave</label><input class="inp" id="cloud-export-confirm" type="password" autocomplete="new-password" maxlength="1024"></div>
    <div class="alrt-sub">Conserva la clave: VELO no la guarda y será necesaria para abrir el archivo.</div>
    <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cerrar</button><button class="btn btn-dark" id="cloud-export-create">Seleccionar carpeta y preparar</button></div>`, 'ajustes-mobile-modal');
  const button = document.getElementById('cloud-export-create');
  const password = document.getElementById('cloud-export-pass');
  const confirmation = document.getElementById('cloud-export-confirm');
  button.onclick = async () => {
    const passphrase = password.value;
    if (passphrase.length < 12) return toast('Usa una clave de al menos 12 caracteres', 'w');
    if (passphrase !== confirmation.value) return toast('Las claves no coinciden', 'w');
    button.disabled = true;
    try {
      const picked = await window.api.backup.pickExternalDirectory();
      if (!picked?.ok) { if (picked?.error !== 'Cancelado') toast(picked?.error || 'No se pudo seleccionar la carpeta', 'err'); return; }
      button.textContent = 'Preparando y verificando…';
      const result = await window.api.backup.prepareCloud({ requestUserId: sessionUser().id, passphrase, destinationDir: picked.path });
      if (!result?.ok) throw new Error(result?.error || 'No se pudo preparar la copia');
      password.value = ''; confirmation.value = '';
      if (button.isConnected) closeModal();
      toast('Copia cifrada creada y verificada en la carpeta seleccionada. Cloud aún no está activado.', 'ok');
    } catch (error) { toast(error.message || 'No se pudo preparar la copia', 'err'); }
    finally { button.disabled = false; button.textContent = 'Seleccionar carpeta y preparar'; }
  };
}

function abrirCorteCloud() {
  const frozen = !!window.VeloCutover?.frozen;
  openModal(`<div class="modal-title">${frozen ? 'Sacar otra vez la copia final' : 'Corte final a Cloud'}</div>
    <div class="modal-sub">${frozen
      ? 'El negocio ya está congelado. Se sacará otra copia final con la misma hora de congelamiento.'
      : 'Desde este momento Desktop queda en modo consulta en <strong>todas sus terminales</strong>: no se podrán hacer ventas, cobros, gastos ni cambios. Luego se saca la copia final que VELO Cloud activa.'}</div>
    ${frozen ? '' : `<div class="alrt a" style="margin:12px 0"><div class="alrt-dot a"></div><div class="alrt-sub">Antes: cuadra y cierra la caja, y avisa a las terminales. Haz el corte solo cuando VELO Cloud esté listo para recibir la copia. Si Cloud no llega a activarse, el superadmin puede descongelar Desktop.</div></div>
    <div class="fg"><label class="lbl" for="cutover-confirm">Escribe CONGELAR para confirmar</label><input class="inp" id="cutover-confirm" type="text" autocomplete="off" maxlength="20"></div>`}
    <div class="fg"><label class="lbl" for="cutover-pass">Clave para proteger el archivo</label><input class="inp" id="cutover-pass" type="password" autocomplete="new-password" maxlength="1024" placeholder="Mínimo 12 caracteres"></div>
    <div class="fg"><label class="lbl" for="cutover-pass2">Confirmar clave</label><input class="inp" id="cutover-pass2" type="password" autocomplete="new-password" maxlength="1024"></div>
    <div class="alrt-sub">Conserva la clave: VELO no la guarda y Cloud la pedirá para activar la copia.</div>
    <div class="alrt-sub" id="cutover-status" role="status" aria-live="polite"></div>
    <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cancelar</button><button class="btn btn-dark" id="cutover-run" type="button">${frozen ? 'Seleccionar carpeta y sacar copia' : 'Congelar y sacar copia final'}</button></div>`, 'ajustes-mobile-modal');
  const button = document.getElementById('cutover-run');
  const status = document.getElementById('cutover-status');
  button.onclick = async () => {
    const passphrase = document.getElementById('cutover-pass').value;
    const confirm = frozen ? '' : document.getElementById('cutover-confirm').value.trim();
    if (!frozen && confirm !== 'CONGELAR') return toast('Escribe CONGELAR para confirmar', 'w');
    if (passphrase.length < 12) return toast('Usa una clave de al menos 12 caracteres', 'w');
    if (passphrase !== document.getElementById('cutover-pass2').value) return toast('Las claves no coinciden', 'w');
    button.disabled = true;
    try {
      const picked = await window.api.backup.pickExternalDirectory();
      if (!picked?.ok) { if (picked?.error !== 'Cancelado') toast(picked?.error || 'No se pudo seleccionar la carpeta', 'err'); return; }
      status.textContent = frozen ? 'Sacando y verificando la copia final…' : 'Congelando el negocio y sacando la copia final…';
      const result = await window.api.cloudCutover.freezeAndExport({ requestUserId: sessionUser().id, passphrase, destinationDir: picked.path, confirm });
      await _refreshCutoverBanner();
      if (!result?.ok) {
        // Si ya quedó congelado, la copia se puede volver a sacar desde aquí mismo.
        toast(result?.error || 'No se pudo sacar la copia final', 'err');
        if (result?.frozen) veloRepaint(() => renderConfiguracion(document.getElementById('page')));
        return;
      }
      if (button.isConnected) closeModal();
      toast('Copia final creada y verificada. Desktop queda en modo consulta.', 'ok');
      veloRepaint(() => renderConfiguracion(document.getElementById('page')));
    } catch (error) { toast(error.message || 'No se pudo sacar la copia final', 'err'); }
    finally { button.disabled = false; status.textContent = ''; }
  };
}

// ── Pasar a VELO Cloud (sin archivos) ─────────────────────────────────────
// Desktop entra a Cloud con la cuenta de la empresa, ensaya con el negocio
// trabajando y luego hace el corte. Si Cloud no confirma la activación, Desktop se
// descongela solo; si no se puede saber, queda en consulta hasta comprobarlo.
const _cdEsc = value => String(value ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let _cdPoll = null, _cdRead = null;
// Un aviso del ensayo/corte tal como lo manda VELO Cloud: código, tabla, número y campo (si lo trae).
const _cdIssue = issue => issue?.label ? `${_cdEsc(issue.label)}${issue.rows ? ` (${Number(issue.rows).toLocaleString('es-DO')})` : ''}`
  : `${_cdEsc(issue?.code)} ${_cdEsc(issue?.table)}${issue?.sourceId ? ' #' + _cdEsc(issue.sourceId) : ''}${issue?.field ? ' (campo ' + _cdEsc(issue.field) + ')' : ''}`;
// Lo que el dueño acepta al escribir CORTE: la configuración será la de VELO Cloud y esto queda solo como historial.
// Cloud describe cada tabla con su nombre y, tras «;», una nota interna: aquí va solo el nombre.
const _cdShort = label => _cdEsc(String(label || '').split(';')[0].trim());
const _cdList = items => `<ul class="alrt-sub" style="margin:2px 0 6px 18px;padding:0;columns:2;column-gap:20px">${items}</ul>`;
const _cdReviewHtml = review => !review ? '' : `<div class="alrt-sub" style="margin:8px 0 2px"><strong>La configuración y los permisos serán los de VELO Cloud:</strong></div>
  ${_cdList(review.configuration.length ? review.configuration.map(item => `<li>${_cdShort(item.label)}</li>`).join('') : '<li>Nada que revisar</li>')}
  <div class="alrt-sub" style="margin:8px 0 2px"><strong>Quedará solo como historial</strong> (se consulta en VELO Cloud, no se opera):</div>
  ${_cdList(review.historyOnly.length ? review.historyOnly.map(item => `<li>${_cdShort(item.label)} (${Number(item.rows || 0).toLocaleString('es-DO')})</li>`).join('') : '<li>Nada</li>')}`;
const _cdApi = (name, extra) => window.api.cloudDirect[name]({ requestUserId: sessionUser().id, ...(extra || {}) });
const _cdBody = () => document.getElementById('cd-body');
const _cdStopPoll = () => { if (_cdPoll) { clearInterval(_cdPoll); _cdPoll = null; } };
const _cdBox = (tone, title, sub = '') => `<div class="alrt ${tone}" style="margin:10px 0"><div class="alrt-dot ${tone}"></div><div><div class="alrt-title">${title}</div>${sub ? `<div class="alrt-sub">${sub}</div>` : ''}</div></div>`;
const _cdFoot = buttons => `<div class="modal-foot">${buttons}</div>`;

function abrirPasarACloud() {
  _cdStopPoll(); _cdRead = null;
  openModal(`<div class="modal-title">Pasar a VELO Cloud</div>
    <div class="modal-sub">Desktop envía el negocio a tu empresa de VELO Cloud: primero un ensayo con el negocio trabajando y luego el corte. No hay archivos ni claves que llevar a mano.</div>
    <div id="cd-body" role="region" aria-live="polite"><div class="alrt-sub">Consultando…</div></div>`, 'ajustes-mobile-modal');
  void _cdRender();
}

async function _cdRender() {
  const body = _cdBody(); if (!body) return _cdStopPoll();
  let res; try { res = await _cdApi('status'); } catch (error) { res = { ok: false, error: error.message }; }
  if (!res?.ok) { body.innerHTML = _cdBox('r', _cdEsc(res?.error || 'No se pudo consultar')) + _cdFoot('<button class="btn btn-out" onclick="closeModal()">Cerrar</button>'); return; }
  const st = res.data;
  if (st.job && !st.job.finishedAt) return _cdProgress(st.job.kind === 'cutover' ? 'El corte' : 'El ensayo');
  const frozen = st.checks.frozen;
  if (frozen.frozen) {
    if (st.marker === 'activated') { body.innerHTML = _cdBox('g', 'Este negocio ya opera en VELO Cloud', 'Desktop queda en modo consulta para siempre: ventas, cobros y documentos se hacen en VELO Cloud.') + _cdFoot('<button class="btn btn-dark" onclick="closeModal()">Cerrar</button>'); return; }
    if (['verify', 'sending', 'converting', 'activating'].includes(st.marker)) return _cdVerifyView(st);
    body.innerHTML = _cdBox('a', 'El negocio está congelado por un corte manual', 'Ese corte se sigue desde «Corte final a Cloud». Si Cloud no llegó a activarse, el superadmin puede descongelar.') + _cdFoot('<button class="btn btn-out" onclick="closeModal()">Cerrar</button>');
    return;
  }
  if (!st.signedIn) return _cdLoginView(st);
  if (!st.access?.enabled) return _cdAccessView(st);
  const items = st.checks.items;
  const reh = st.saved.rehearsal;
  const rehText = !reh ? 'Todavía no se ha ensayado.'
    : reh.ok && !reh.review ? 'Repite el ensayo: ahora muestra la configuración y lo que quedará como historial, que el corte necesita.'
    : reh.ok ? `Ensayo superado el ${new Date(reh.at).toLocaleString('es-DO')} (${reh.seconds} s).`
    : `El último ensayo se detuvo en «${_cdEsc(reh.step)}»: ${reh.issueCount} por resolver.`;
  const canCut = !!(reh?.ok && reh.review && reh.tenantId === st.tenant.id && st.checks.cutoverReady);
  body.innerHTML = `<div class="alrt-sub" style="margin:6px 0 10px">Empresa de VELO Cloud: <strong>${_cdEsc(st.tenant.name)}</strong> · ${_cdEsc(st.tenant.user)} <button class="btn btn-ghost btn-sm" id="cd-logout" type="button">Cambiar cuenta</button></div>
    <div class="lbl" style="margin-top:6px">1. Revisión</div>
    ${items.length ? items.map((item, index) => `<div class="alrt ${item.blocking ? 'r' : 'a'}" style="margin:6px 0"><div class="alrt-dot ${item.blocking ? 'r' : 'a'}"></div><div style="flex:1"><div class="alrt-sub">${_cdEsc(item.text)}${item.detail ? `<br>${_cdEsc(item.detail)}` : ''}</div>${_cdResolveButton(item, index)}</div></div>`).join('')
      : _cdBox('g', 'Todo listo para el corte', 'Sin ventas de prueba, datos de VELO TECH, conteos en borrador ni cajas abiertas.')}
    <div class="lbl" style="margin-top:12px">2. Ensayo (el negocio sigue trabajando)</div>
    <div class="alrt-sub" style="margin:4px 0 8px">${rehText} El ensayo envía una copia, Cloud la convierte y revierte todo: no cambia nada ni en Desktop ni en Cloud.</div>
    <div class="lbl" style="margin-top:12px">3. Corte</div>
    <div class="alrt-sub" style="margin:4px 0">Con la caja cerrada y el ensayo superado. Desktop queda congelado unos 10 minutos mientras Cloud convierte; si Cloud no lo activa, Desktop se descongela solo.</div>
    ${_cdFoot(`<button class="btn btn-out" onclick="closeModal()">Cerrar</button>
      <button class="btn btn-out" id="cd-rehearse" type="button" ${st.checks.rehearsalReady ? '' : 'disabled'}>Ensayar ahora</button>
      <button class="btn btn-dark" id="cd-cutover" type="button" ${canCut ? '' : 'disabled'}>Hacer el corte</button>`)}`;
  document.getElementById('cd-logout').onclick = async () => { await _cdApi('logout'); void _cdRender(); };
  document.getElementById('cd-rehearse').onclick = () => void _cdRehearse();
  document.getElementById('cd-cutover').onclick = () => _cdCutoverConfirm(st);
  items.forEach((item, index) => { const button = document.getElementById(`cd-fix-${index}`); if (button) button.onclick = () => void _cdResolve(item, button); });
}

function _cdAccessView(st) {
  const body = _cdBody(); if (!body) return;
  const pending = !!st.access?.requestedAt;
  const canRequest = st.access?.canRequest && !pending;
  const detail = pending ? 'VELO recibió tu solicitud. Cuando la aprueben, podrás iniciar el ensayo.'
    : canRequest ? 'Envía una solicitud a VELO para habilitar el ensayo de esta empresa.'
    : 'Pide a VELO que habilite el ensayo para esta empresa.';
  body.innerHTML = `<div class="alrt-sub">Empresa de VELO Cloud: <strong>${_cdEsc(st.tenant.name)}</strong></div>
    ${_cdBox('a', pending ? 'Solicitud pendiente' : 'Migración pendiente de habilitación', detail)}
    <div class="alrt-sub" id="cd-access-status" role="status"></div>
    ${_cdFoot(`<button class="btn btn-out" onclick="closeModal()">Cerrar</button>
      <button class="btn btn-ghost" id="cd-access-logout" type="button">Cambiar cuenta</button>
      <button class="btn btn-out" id="cd-access-refresh" type="button">Consultar estado</button>
      ${canRequest ? '<button class="btn btn-dark" id="cd-access-request" type="button">Solicitar habilitación</button>' : ''}`)}`;
  const refresh = document.getElementById('cd-access-refresh');
  const request = document.getElementById('cd-access-request');
  const logout = document.getElementById('cd-access-logout');
  const status = document.getElementById('cd-access-status');
  async function act(name, data) {
    for (const button of [refresh, request, logout]) if (button) button.disabled = true;
    status.textContent = 'Consultando a VELO Cloud…';
    try {
      const out = await _cdApi(name, data);
      if (!out?.ok) throw new Error(out?.error || 'No se pudo consultar a VELO Cloud');
      if (_cdBody() === body) void _cdRender();
    } catch (error) {
      status.textContent = error.message;
      for (const button of [refresh, request, logout]) if (button) button.disabled = false;
    }
  }
  refresh.onclick = () => void act('access');
  if (request) request.onclick = () => void act('access', { request: true });
  logout.onclick = () => void act('logout');
}

function _cdResolveButton(item, index) {
  if (item.action === 'retireTech' && sessionUser()?.role !== 'superadmin') return '<div class="alrt-sub" style="margin-top:4px">Lo resuelve el superadmin desde aquí mismo.</div>';
  const labels = { voidTestSales: `Anular ${item.sales?.length === 1 ? 'la venta' : 'las ventas'} de prueba`, retireTech: 'Retirar datos de prueba', cancelDraft: 'Descartar el conteo' };
  if (!labels[item.action]) return '';
  const confirmWord = item.action === 'retireTech' ? `<input class="inp" id="cd-fix-word-${index}" placeholder="Escribe RETIRAR" autocomplete="off" maxlength="20" style="max-width:180px;margin:6px 6px 0 0">` : '';
  return `<div style="margin-top:6px">${confirmWord}<button class="btn btn-out btn-sm" id="cd-fix-${index}" type="button">${labels[item.action]}</button></div>`;
}

async function _cdResolve(item, button) {
  button.disabled = true;
  try {
    if (item.action === 'voidTestSales') {
      for (const sale of item.sales) {
        const out = await window.api.sales.cancel({ id: sale.id, reason: 'Venta de prueba de VELO TECH antes del paso a VELO Cloud', requestUserId: sessionUser().id, operationId: `cancel:${sale.id}:${globalThis.crypto?.randomUUID ? crypto.randomUUID() : Date.now()}` });
        if (!out?.ok) throw new Error(`${sale.number}: ${out?.error || 'no se pudo anular'}`);
      }
      toast('Ventas de prueba anuladas', 'ok');
    } else if (item.action === 'retireTech') {
      const word = document.getElementById(button.id.replace('cd-fix-', 'cd-fix-word-'))?.value.trim();
      const out = await window.api.cloudCutover.retireTechTestData({ requestUserId: sessionUser().id, confirm: word });
      if (!out?.ok) throw new Error(out?.error || 'No se pudieron retirar los datos');
      toast(`Datos de prueba retirados. Respaldo: ${out.data.backup}`, 'ok');
    } else if (item.action === 'cancelDraft') {
      const out = await window.api.inventoryCount.cancel({ countId: item.countId, requestUserId: sessionUser().id });
      if (!out?.ok) throw new Error(out?.error || 'No se pudo descartar el conteo');
      toast('Conteo en borrador descartado', 'ok');
    }
  } catch (error) { toast(error.message, 'err'); }
  void _cdRender();
}

function _cdLoginView(st, tenants = null, remembered = {}, note = '') {
  const body = _cdBody(); if (!body) return;
  // Solo en pruebas: deja claro a qué VELO Cloud se conecta (producción no muestra nada).
  const testing = st.apiUrl && st.apiUrl !== 'https://api.velosuite.cloud' ? _cdBox('a', 'VELO Cloud de prueba', `Conectando a ${_cdEsc(st.apiUrl)}, no al VELO Cloud real.`) : '';
  body.innerHTML = `${note}${testing}${st.saved.tenantName ? `<div class="alrt-sub" style="margin:6px 0">La última vez: <strong>${_cdEsc(st.saved.tenantName)}</strong>.</div>` : ''}
    <div class="alrt-sub" style="margin:6px 0 10px">Entra con la cuenta de administración de la empresa en VELO Cloud. Desktop no guarda la contraseña.</div>
    <div class="fg"><label class="lbl" for="cd-email">Correo de VELO Cloud</label><input class="inp" id="cd-email" type="email" autocomplete="username" value="${_cdEsc(remembered.email || '')}"></div>
    <div class="fg"><label class="lbl" for="cd-pass">Contraseña</label><input class="inp" id="cd-pass" type="password" autocomplete="current-password"></div>
    ${tenants ? `<div class="fg"><label class="lbl" for="cd-tenant">Empresa</label><select class="inp" id="cd-tenant">${tenants.map(t => `<option value="${_cdEsc(t.id)}">${_cdEsc(t.name)}</option>`).join('')}</select></div>` : ''}
    <div class="alrt-sub" id="cd-login-status" role="status"></div>
    ${_cdFoot('<button class="btn btn-out" onclick="closeModal()">Cancelar</button><button class="btn btn-dark" id="cd-login" type="button">Entrar</button>')}`;
  const run = async () => {
    const button = document.getElementById('cd-login'), status = document.getElementById('cd-login-status');
    const email = document.getElementById('cd-email').value.trim(), password = document.getElementById('cd-pass').value;
    if (!email || !password) return toast('Escribe el correo y la contraseña', 'w');
    button.disabled = true; status.textContent = 'Entrando a VELO Cloud…';
    const out = await _cdApi('login', { email, password, tenantId: document.getElementById('cd-tenant')?.value || undefined });
    if (!out?.ok) { button.disabled = false; status.textContent = ''; return toast(out?.error || 'No se pudo entrar', 'err'); }
    if (out.data.requiresTenant) return _cdLoginView(st, out.data.tenants, { email }, note);
    void _cdRender();
  };
  document.getElementById('cd-login').onclick = run;
  document.getElementById('cd-pass').onkeydown = event => { if (event.key === 'Enter') void run(); };
}

const _cdStepLabels = { customerConversion: 'Clientes y representantes', catalogConversion: 'Catálogo', operationsConversion: 'Usuarios, sucursal y cajas', expenseCategoryConversion: 'Categorías de gastos', technicianConversion: 'Técnicos', salespersonConversion: 'Colaboradores', financialAccountConversion: 'Cuentas financieras', purchaseConversion: 'Compras', invoiceConversion: 'Facturas y numeración', returnConversion: 'Devoluciones', paymentConversion: 'Abonos', quoteConversion: 'Cotizaciones', checkoutConversion: 'Preventas', cashConversion: 'Movimientos de caja', inventoryConversion: 'Existencias y kardex', expenseConversion: 'Gastos', incomeReceiptConversion: 'Recibos de ingreso', financialMovementConversion: 'Bancos', payrollConversion: 'Nóminas', deliveryNoteConversion: 'Conduces' };
function _cdStepsHtml(steps = {}) {
  const color = { ok: '#067647', run: '#b54708', bad: '#b42318' };
  return `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:4px;margin:8px 0">${Object.keys(_cdStepLabels).map(key => {
    const item = steps[key];
    return `<div style="font-size:11px;border:1px solid var(--line,#e4e7ec);border-left:3px solid ${item ? color[item.state] : '#d0d5dd'};border-radius:6px;padding:4px 8px"><strong>${_cdStepLabels[key]}</strong><br><span style="color:${item ? color[item.state] : '#667085'}">${_cdEsc(item?.text || 'En espera')}</span></div>`;
  }).join('')}</div>`;
}

// Mientras corre (ensayo o corte), se muestra el avance; al terminar se vuelve a la vista que toque.
function _cdProgress(title, onDone) {
  const body = _cdBody(); if (!body) return;
  body.innerHTML = `<div class="alrt-title" style="margin:8px 0">${_cdEsc(title)} en curso</div><div class="alrt-sub" id="cd-phase">…</div><div id="cd-steps">${_cdStepsHtml()}</div>
    <div class="alrt-sub">Puedes cerrar esta ventana: sigue en segundo plano y aquí verás cómo terminó.</div>${_cdFoot('<button class="btn btn-out" onclick="closeModal()">Cerrar</button>')}`;
  _cdStopPoll();
  _cdPoll = setInterval(async () => {
    if (!_cdBody()) return _cdStopPoll();
    const job = (await _cdApi('progress'))?.data;
    if (!job) return;
    const phase = document.getElementById('cd-phase'), steps = document.getElementById('cd-steps');
    if (phase) phase.textContent = job.phase || '';
    if (steps) steps.innerHTML = _cdStepsHtml(job.steps);
    if (job.finishedAt) { _cdStopPoll(); if (onDone) onDone(job.result); else void _cdRender(); }
  }, 1500);
}

async function _cdRehearse() {
  _cdProgress('El ensayo', () => {});
  const out = await _cdApi('prepareRehearsal');
  _cdStopPoll();
  if (!out?.ok) { toast(out?.error || 'No se pudo preparar el ensayo', 'err'); return void _cdRender(); }
  _cdRead = out.data;
  _cdMappingView();
}

// Correspondencias: lo elegido en un ensayo anterior viene marcado; si hay una sola opción, se elige sola.
function _cdMappingView() {
  const body = _cdBody(); if (!body || !_cdRead) return;
  const { sources, mapping } = _cdRead;
  const branch = id => sources.cloud.branches.find(item => item.id === id);
  const option = (value, text, selected) => `<option value="${_cdEsc(value)}" ${selected ? 'selected' : ''}>${_cdEsc(text)}</option>`;
  const registers = () => (branch(document.getElementById('cd-branch')?.value || mapping.branchId)?.cashRegisters || []);
  const members = sources.cloud.members;
  body.innerHTML = `<div class="alrt-sub" style="margin:6px 0 10px">A qué corresponde en VELO Cloud cada cosa de Desktop. Se recuerda para el corte. Si falta un usuario, créalo en VELO Cloud (Usuarios y roles; sin acceso para quien ya no trabaja) y vuelve a ensayar.</div>
    <div class="fg"><label class="lbl" for="cd-branch">Sucursal</label><select class="inp" id="cd-branch">${option('', 'Elige…', !mapping.branchId)}${sources.cloud.branches.map(item => option(item.id, item.name, item.id === mapping.branchId)).join('')}</select></div>
    <div class="fg"><label class="lbl" for="cd-warehouse">Almacén</label><select class="inp" id="cd-warehouse">${option('', 'Elige…', !mapping.warehouseId)}${(branch(mapping.branchId)?.warehouses || []).map(item => option(item.id, item.name, item.id === mapping.warehouseId)).join('')}</select></div>
    ${sources.desktop.users.map(user => `<div class="fg"><label class="lbl" for="cd-user-${_cdEsc(user.id)}">Usuario de Desktop «${_cdEsc(user.name || user.username)}» (${_cdEsc(user.role)}${user.active ? '' : ', inactivo'})</label><select class="inp" id="cd-user-${_cdEsc(user.id)}" data-user="${_cdEsc(user.id)}">${option('', 'Elige…', !mapping.users[user.id])}${members.map(m => option(m.userId, `${m.name} · ${m.email}${m.active ? '' : ' (sin acceso)'}`, m.userId === mapping.users[user.id])).join('')}</select></div>`).join('')}
    ${sources.desktop.terminals.map((terminal, index) => `<div class="fg"><label class="lbl" for="cd-term-${index}">Caja de la terminal ${index + 1} (${terminal.sessions} ${terminal.sessions === 1 ? 'sesión' : 'sesiones'})</label><select class="inp" id="cd-term-${index}" data-terminal="${_cdEsc(terminal.terminalId)}">${option('', 'Elige…', !mapping.terminals[terminal.terminalId])}${registers().map(item => option(item.id, item.name, item.id === mapping.terminals[terminal.terminalId])).join('')}</select></div>`).join('')}
    ${sources.desktop.sessionsWithoutTerminal.length ? `<div class="fg"><label class="lbl" for="cd-loose">Caja de las ${sources.desktop.sessionsWithoutTerminal.length} sesiones sin terminal</label><select class="inp" id="cd-loose">${option('', 'Elige…', !mapping.looseRegister)}${registers().map(item => option(item.id, item.name, item.id === mapping.looseRegister)).join('')}</select></div>` : ''}
    ${_cdFoot('<button class="btn btn-out" id="cd-map-back" type="button">Volver</button><button class="btn btn-dark" id="cd-map-run" type="button">Ensayar los 20 pasos</button>')}`;
  document.getElementById('cd-branch').onchange = () => { mapping.branchId = document.getElementById('cd-branch').value; mapping.warehouseId = ''; mapping.terminals = {}; mapping.looseRegister = ''; _cdMappingView(); };
  document.getElementById('cd-map-back').onclick = () => { _cdRead = null; void _cdRender(); };
  document.getElementById('cd-map-run').onclick = async () => {
    const chosen = { branchId: document.getElementById('cd-branch').value, warehouseId: document.getElementById('cd-warehouse').value, users: {}, terminals: {}, looseRegister: document.getElementById('cd-loose')?.value || '' };
    body.querySelectorAll('[data-user]').forEach(select => { if (select.value) chosen.users[select.dataset.user] = select.value; });
    body.querySelectorAll('[data-terminal]').forEach(select => { if (select.value) chosen.terminals[select.dataset.terminal] = select.value; });
    const used = Object.values(chosen.users);
    if (new Set(used).size !== used.length) return toast('Cada usuario de Desktop necesita un usuario de VELO Cloud distinto', 'w');
    _cdProgress('El ensayo', result => _cdRehearsalDone(result));
    const out = await _cdApi('runRehearsal', { mapping: chosen });
    if (!out?.ok && !_cdPoll) { toast(out?.error || 'No se pudo ensayar', 'err'); void _cdRender(); }
    else if (!out?.ok) { _cdStopPoll(); toast(out?.error || 'No se pudo ensayar', 'err'); _cdMappingView(); }
  };
}

function _cdRehearsalDone(result) {
  const body = _cdBody(); if (!body) return;
  _cdRead = null;
  body.innerHTML = (result?.ok
    ? _cdBox('g', 'Ensayo superado', `Los 20 pasos pasaron en ${result.seconds} s y se revirtieron. Ya se puede hacer el corte (con la caja cerrada).`) + _cdReviewHtml(result.review)
    : result?.coverage
      ? _cdBox('r', `El ensayo se detuvo en «${_cdEsc(result.label)}»`, `${(result.issues || []).slice(0, 8).map(_cdIssue).join(' · ')}. Mientras estos datos existan no se puede hacer el corte, y no se borran desde Desktop: avísale a VELO.`)
      : _cdBox('r', `El ensayo se detuvo en «${_cdEsc(result?.label || result?.error || '')}»`, `${result?.issueCount ?? ''} por resolver en Desktop. ${(result?.issues || []).slice(0, 8).map(_cdIssue).join(' · ')}`))
    + _cdFoot('<button class="btn btn-dark" id="cd-back" type="button">Continuar</button>');
  document.getElementById('cd-back').onclick = () => void _cdRender();
}

function _cdCutoverConfirm(st) {
  const body = _cdBody(); if (!body) return;
  body.innerHTML = `${_cdBox('a', `El corte pasa este negocio a «${_cdEsc(st.tenant.name)}»`, 'Desktop se congela en todas sus terminales mientras VELO Cloud convierte la copia final (unos 10 minutos). Si VELO Cloud la activa, desde ese momento se factura en Cloud y Desktop queda solo para consultar. Si no la activa, Desktop se descongela solo y sigue como antes.')}
    <div class="alrt-sub" style="margin:6px 0">Antes: caja cuadrada y cerrada, y las terminales avisadas. No cierres Desktop mientras dura.</div>
    ${_cdReviewHtml(st.saved.rehearsal?.review)}
    <div class="alrt-sub" style="margin:6px 0">Al escribir CORTE aceptas esa configuración y ese historial. Si la copia final trae otra cosa, el corte se detiene y Desktop se descongela solo.</div>
    <div class="fg"><label class="lbl" for="cd-confirm">Escribe CORTE para confirmar</label><input class="inp" id="cd-confirm" autocomplete="off" maxlength="10"></div>
    ${_cdFoot('<button class="btn btn-out" id="cd-cancel" type="button">Volver</button><button class="btn btn-dark" id="cd-go" type="button">Hacer el corte</button>')}`;
  document.getElementById('cd-cancel').onclick = () => void _cdRender();
  document.getElementById('cd-go').onclick = async () => {
    if (document.getElementById('cd-confirm').value.trim() !== 'CORTE') return toast('Escribe CORTE para confirmar', 'w');
    _cdProgress('El corte', result => _cdCutoverDone(result));
    const out = await _cdApi('cutover', { confirm: 'CORTE' });
    await _refreshCutoverBanner();
    if (!out?.ok && !out?.data) { _cdStopPoll(); toast(out?.error || 'No se pudo hacer el corte', 'err'); void _cdRender(); }
  };
}

function _cdCutoverDone(result) {
  const body = _cdBody(); if (!body) return;
  void _refreshCutoverBanner();
  if (result?.outcome === 'activated') {
    const total = Object.values(result.imported || {}).reduce((sum, value) => sum + Number(value || 0), 0);
    body.innerHTML = _cdBox('g', `Listo: este negocio ya factura en VELO Cloud (${_cdEsc(result.tenant)})`, `${total ? `${total.toLocaleString('es-DO')} registros pasaron a Cloud. ` : ''}${_cdEsc(result.note || '')} Desktop queda en modo consulta.`)
      + (result.passphrase ? `<div class="fg"><label class="lbl">Clave de la copia (solo para deshacer el corte en VELO Cloud mientras no tenga movimientos propios)</label><input class="inp" readonly value="${_cdEsc(result.passphrase)}" onclick="this.select()"></div><div class="alrt-sub">Guárdala en un lugar seguro: también queda guardada en esta PC junto al corte.</div>` : '')
      + _cdFoot('<button class="btn btn-dark" onclick="closeModal()">Cerrar</button>');
    return;
  }
  if (result?.outcome === 'unfrozen') {
    body.innerHTML = _cdBox('a', 'El corte no se completó y Desktop ya se descongeló', `${_cdEsc(result.error || '')}${(result.issues || []).length ? ' · ' + result.issues.slice(0, 8).map(_cdIssue).join(' · ') : ''}. El negocio sigue trabajando en Desktop como antes; VELO Cloud no cambió.`)
      + _cdFoot('<button class="btn btn-dark" id="cd-back" type="button">Continuar</button>');
    document.getElementById('cd-back').onclick = () => void _cdRender();
    return;
  }
  void _cdRender();
}

// No se supo cómo terminó: Desktop sigue en consulta hasta que VELO Cloud lo confirme.
function _cdVerifyView(st) {
  const body = _cdBody(); if (!body) return;
  if (!st.signedIn) {
    return _cdLoginView(st, null, {}, _cdBox('a', 'El corte quedó por comprobar', 'Desktop sigue en modo consulta hasta saber si VELO Cloud activó la copia. Entra con la cuenta de la empresa para comprobarlo.'));
  }
  body.innerHTML = _cdBox('a', 'El corte quedó por comprobar', 'Se perdió la respuesta de VELO Cloud. Desktop sigue en modo consulta hasta saber si la copia se activó: si no se activó, se descongela solo.')
    + '<div class="alrt-sub" id="cd-verify-status" role="status"></div>'
    + _cdFoot('<button class="btn btn-out" onclick="closeModal()">Cerrar</button><button class="btn btn-dark" id="cd-verify" type="button">Volver a comprobar</button>');
  document.getElementById('cd-verify').onclick = async () => {
    const status = document.getElementById('cd-verify-status');
    status.textContent = 'Consultando VELO Cloud…';
    const out = await _cdApi('verify');
    await _refreshCutoverBanner();
    if (!out?.ok) { status.textContent = ''; return toast(out?.error || 'No se pudo comprobar', 'err'); }
    const outcome = out.data.outcome;
    if (outcome === 'wait') { status.textContent = `VELO Cloud puede estar terminando la activación. Vuelve a comprobar en ${Math.ceil(out.data.waitSeconds / 60)} min.`; return; }
    if (outcome === 'unknown') { status.textContent = 'VELO Cloud todavía no responde. Revisa la conexión y vuelve a comprobar.'; return; }
    toast(outcome === 'activated' ? 'VELO Cloud confirma la activación: el negocio ya opera en Cloud' : 'El corte no quedó activo en VELO Cloud: Desktop se descongeló', outcome === 'activated' ? 'ok' : 'w');
    void _cdRender();
  };
}

async function renderDatosPruebaTech(el) {
  let status = null;
  try { status = (await window.api.cloudCutover?.techTestDataStatus({ requestUserId: sessionUser().id }))?.data || null; } catch { status = null; }
  // La tarjeta puede no estar aún en la página: se dibuja igual y aparece al insertarse.
  if (!status?.present) return;
  const parts = [`${status.serializedProducts} ${status.serializedProducts === 1 ? 'artículo' : 'artículos'} con IMEI`, `${status.units} ${status.units === 1 ? 'equipo' : 'equipos'}`, `${status.unitLines} ${status.unitLines === 1 ? 'línea de venta' : 'líneas de venta'} con equipo`];
  el.appendChild(h('div', { class: 'alrt a', style: 'margin-bottom:10px' }, h('div', { class: 'alrt-dot a' }), h('div', null,
    h('div', { class: 'alrt-title' }, 'Datos de prueba de VELO TECH'),
    h('div', { class: 'alrt-sub' }, `Este negocio es VELO POS pero tiene ${parts.join(', ')}. VELO Cloud no convierte el negocio mientras estén.`),
    ...status.blockers.map(text => h('div', { class: 'alrt-sub', style: 'margin-top:4px' }, '• ' + text)))));
  if (sessionUser()?.role === 'superadmin') {
    el.appendChild(h('button', { class: 'btn btn-out', style: 'margin-bottom:12px', disabled: status.canRetire ? null : 'disabled', onclick: () => abrirRetiroDatosTech(status) }, 'Retirar datos de prueba'));
  }
}

function abrirRetiroDatosTech(status) {
  openModal(`<div class="modal-title">Retirar datos de prueba de VELO TECH</div>
    <div class="modal-sub">Se retiran ${status.units} ${status.units === 1 ? 'equipo' : 'equipos'} con IMEI, se desenganchan de ${status.unitLines} ${status.unitLines === 1 ? 'línea' : 'líneas'} de ventas ya anuladas y ${status.serializedProducts === 1 ? 'el artículo queda' : 'los artículos quedan'} sin IMEI e ${status.serializedProducts === 1 ? 'inactivo' : 'inactivos'}. Las ventas anuladas, la caja y el historial se conservan.</div>
    <div class="alrt a" style="margin:12px 0"><div class="alrt-dot a"></div><div class="alrt-sub">Antes se guarda un respaldo en la carpeta de backups. Úsalo solo si esos equipos eran de prueba: VELO POS no maneja equipos con IMEI.</div></div>
    <div class="fg"><label class="lbl" for="tech-retire-confirm">Escribe RETIRAR para confirmar</label><input class="inp" id="tech-retire-confirm" type="text" autocomplete="off" maxlength="20"></div>
    <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cancelar</button><button class="btn btn-red" id="tech-retire-run" type="button">Retirar datos de prueba</button></div>`, 'ajustes-mobile-modal');
  const button = document.getElementById('tech-retire-run');
  button.onclick = async () => {
    button.disabled = true;
    try {
      const result = await window.api.cloudCutover.retireTechTestData({ requestUserId: sessionUser().id, confirm: document.getElementById('tech-retire-confirm').value.trim() });
      if (!result?.ok) { toast(result?.error || 'No se pudieron retirar los datos', 'err'); return; }
      closeModal();
      toast(`Datos de prueba retirados (${result.data.units} equipos). Respaldo: ${result.data.backup}`, 'ok');
      veloRepaint(() => renderConfiguracion(document.getElementById('page')));
    } catch (error) { toast(error.message || 'No se pudieron retirar los datos', 'err'); }
    finally { button.disabled = false; }
  };
}

function abrirDescongelarCorte() {
  openModal(`<div class="modal-title">Descongelar negocio</div>
    <div class="modal-sub">Desktop volverá a guardar cambios en todas sus terminales.</div>
    <div class="alrt r" style="margin:12px 0"><div class="alrt-dot r"></div><div class="alrt-sub">Hazlo <strong>solo si VELO Cloud no llegó a activarse o se deshizo el corte</strong>. Si Cloud ya está operando, descongelar haría que dos sistemas emitan facturas y NCF.</div></div>
    <div class="fg"><label class="lbl" for="unfreeze-reason">Motivo *</label><input class="inp" id="unfreeze-reason" type="text" autocomplete="off" maxlength="300" placeholder="Ej.: el corte se deshizo en Cloud"></div>
    <div class="fg"><label class="lbl" for="unfreeze-confirm">Escribe DESCONGELAR para confirmar</label><input class="inp" id="unfreeze-confirm" type="text" autocomplete="off" maxlength="20"></div>
    <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cancelar</button><button class="btn btn-red" id="unfreeze-run" type="button">Descongelar</button></div>`, 'ajustes-mobile-modal');
  const button = document.getElementById('unfreeze-run');
  button.onclick = async () => {
    button.disabled = true;
    try {
      const result = await window.api.cloudCutover.unfreeze({ requestUserId: sessionUser().id,
        confirm: document.getElementById('unfreeze-confirm').value.trim(), reason: document.getElementById('unfreeze-reason').value });
      if (!result?.ok) { toast(result?.error || 'No se pudo descongelar', 'err'); return; }
      await _refreshCutoverBanner();
      closeModal();
      toast('Negocio descongelado. Desktop vuelve a guardar cambios.', 'ok');
      veloRepaint(() => renderConfiguracion(document.getElementById('page')));
    } catch (error) { toast(error.message || 'No se pudo descongelar', 'err'); }
    finally { button.disabled = false; }
  };
}

function abrirBackupCifrado() {
  openModal(`<div class="modal-title">Respaldo externo cifrado</div>
    <div class="modal-sub">Se guardará un archivo por negocio con su historial y las evidencias de servicio. Conserva la clave: VELO no la guarda.</div>
    <div class="fg" style="margin-top:14px"><label class="lbl" for="continuity-pass">Clave del respaldo *</label><input class="inp" id="continuity-pass" type="password" autocomplete="new-password" placeholder="Mínimo 12 caracteres"></div>
    <div class="fg"><label class="lbl" for="continuity-pass2">Confirmar clave *</label><input class="inp" id="continuity-pass2" type="password" autocomplete="new-password"></div>
    <div class="fg"><label class="lbl" for="continuity-folder">Carpeta de destino *</label>
      <div class="flex" style="gap:8px"><input class="inp" id="continuity-folder" type="text" autocomplete="off" placeholder="Ej.: E:\\Respaldos VELO" style="flex:1;min-width:0"><button class="btn btn-out" id="continuity-pick" type="button">Buscar carpeta</button></div>
      <div class="alrt-sub">Si Windows no abre el selector, copia la ruta de la carpeta desde el Explorador y pégala aquí. La carpeta debe existir.</div></div>
    <div class="alrt a"><div class="alrt-dot a"></div><div class="alrt-sub">Sin esta clave el archivo no se puede recuperar. El sistema cifra con AES-256-GCM y verifica la copia antes de confirmarla.</div></div>
    <div class="alrt-sub" id="continuity-status" role="status" aria-live="polite"></div>
    <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cancelar</button><button class="btn btn-dark" id="continuity-create" type="button">Crear copia</button></div>`, 'ajustes-mobile-modal');
  const button = document.getElementById('continuity-create');
  const picker = document.getElementById('continuity-pick');
  const folder = document.getElementById('continuity-folder');
  const status = document.getElementById('continuity-status');
  picker.onclick = async () => {
    if (picker.disabled) return;
    picker.disabled = true;
    status.textContent = 'Abriendo el selector de carpetas de Windows…';
    try {
      const picked = await window.api.backup.pickExternalDirectory();
      if (picked?.ok) {
        folder.value = picked.path;
        status.textContent = 'Carpeta seleccionada. Ya puedes crear la copia.';
      } else {
        status.textContent = '';
        if (picked?.error !== 'Cancelado') toast(picked?.error || 'No se pudo seleccionar la carpeta', 'err');
      }
    } catch (error) {
      status.textContent = 'El selector no respondió. Puedes pegar la ruta de la carpeta arriba.';
      toast(error?.message || 'No se pudo abrir el selector de carpetas', 'err');
    } finally {
      picker.disabled = false;
    }
  };
  button.onclick = async () => {
    if (button.disabled) return;
    const passphrase = document.getElementById('continuity-pass').value;
    const confirmation = document.getElementById('continuity-pass2').value;
    const destinationDir = folder.value.trim();
    if (passphrase.length < 12) return toast('La clave debe tener al menos 12 caracteres', 'w');
    if (passphrase !== confirmation) return toast('Las claves no coinciden', 'w');
    if (!destinationDir) return toast('Selecciona o escribe la carpeta de destino', 'w');
    button.disabled = true;
    button.textContent = 'Creando y verificando…';
    status.textContent = 'Creando una captura consistente del negocio. No cierres VELO hasta terminar.';
    try {
      const result = await window.api.backup.createEncrypted({ requestUserId:sessionUser().id, passphrase, destinationDir });
      if (!result?.ok) throw new Error(result?.error || 'No se pudo crear la copia');
      closeModal();
      toast('✓ Respaldo completo cifrado y verificado', 'ok');
      if (result.data?.path) window.api.shell.showItemInFolder(result.data.path).catch(() => {});
    } catch (error) {
      status.textContent = 'No se creó la copia. Revisa la carpeta y vuelve a intentarlo.';
      toast(error?.message || 'No se pudo crear la copia', 'err');
    } finally {
      button.disabled = false;
      button.textContent = 'Crear copia';
    }
  };
}

function abrirVerificacionCifrada() {
  openModal(`<div class="modal-title">Probar respaldo cifrado</div><div class="modal-sub">La prueba recupera los datos en una carpeta temporal, comprueba su integridad y después los elimina. Las copias nuevas incluyen las evidencias de servicio; las antiguas contienen solo la base. Los datos activos no se modifican.</div><div class="fg" style="margin-top:14px"><label class="lbl">Clave del respaldo *</label><input class="inp" id="continuity-verify-pass" type="password" autocomplete="current-password"></div><div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cancelar</button><button class="btn btn-dark" id="continuity-verify">Seleccionar archivo y probar</button></div>`, 'ajustes-mobile-modal');
  document.getElementById('continuity-verify').onclick=async event=>{const passphrase=document.getElementById('continuity-verify-pass').value;if(!passphrase)return toast('Escribe la clave del respaldo','w');event.currentTarget.disabled=true;const picked=await window.api.backup.pickEncryptedFile();if(!picked?.ok){event.currentTarget.disabled=false;return picked?.error==='Cancelado'?null:toast(picked?.error||'No se pudo seleccionar el archivo','err');}const result=await window.api.backup.verifyEncrypted({requestUserId:sessionUser().id,passphrase,filePath:picked.path});if(!result?.ok){event.currentTarget.disabled=false;return toast(result?.error||'La copia no superó la prueba','err');}closeModal();toast('✓ Copia íntegra y restaurable','ok');};
}

function abrirRecuperacionCompleta() {
  openModal(`<div class="modal-title">Recuperar un negocio</div><div class="modal-sub">Selecciona una copia completa nueva (.velobackup). VELO la descifrará y comprobará en una carpeta nueva, sin reemplazar el negocio abierto. Las copias antiguas .veloenc solo contienen la base y se verifican con «Probar una copia».</div><div class="fg" style="margin-top:14px"><label class="lbl">Clave de la copia *</label><input class="inp" id="recovery-pass" type="password" autocomplete="current-password"></div><div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cancelar</button><button class="btn btn-dark" id="recovery-create">Elegir copia y carpeta</button></div>`, 'ajustes-mobile-modal');
  const button = document.getElementById('recovery-create');
  button.onclick = async () => {
    const passphrase = document.getElementById('recovery-pass').value;
    if (!passphrase) return toast('Escribe la clave de la copia', 'w');
    button.disabled = true;
    try {
      const source = await window.api.backup.pickEncryptedFile();
      if (!source?.ok) { if (source?.error !== 'Cancelado') throw new Error(source?.error || 'No se pudo elegir la copia'); return; }
      const destination = await window.api.backup.pickExternalDirectory();
      if (!destination?.ok) { if (destination?.error !== 'Cancelado') throw new Error(destination?.error || 'No se pudo elegir la carpeta'); return; }
      button.textContent = 'Recuperando y verificando…';
      const result = await window.api.backup.recoverComplete({ requestUserId:sessionUser().id,
        passphrase, filePath:source.path, destinationDir:destination.path });
      if (!result?.ok) throw new Error(result?.error || 'No se pudo recuperar la copia');
      closeModal();
      toast('✓ Negocio recuperado en carpeta nueva; los datos activos siguen intactos', 'ok');
      await window.api.shell.showItemInFolder(result.data.destinationDir);
    } catch (error) { toast(error.message || 'No se pudo recuperar la copia', 'err'); }
    finally { button.disabled = false; button.textContent = 'Elegir copia y carpeta'; }
  };
}

function abrirImportacionCompleta() {
  openModal(`<div class="modal-title">Incorporar negocio desde copia</div><div class="modal-sub">Selecciona un archivo .velobackup de esta misma edición de VELO. Se agregará como negocio nuevo en esta instalación; los negocios existentes no se reemplazan. Necesitarás la clave de la copia y las credenciales del negocio importado para entrar.</div><div class="fg" style="margin-top:14px"><label class="lbl">Clave de la copia *</label><input class="inp" id="import-pass" type="password" autocomplete="current-password"></div><div class="alrt a"><div class="alrt-dot a"></div><div class="alrt-sub">Las impresoras, conexiones y licencia se configuran en esta PC. Si la copia es de una versión más reciente, actualiza VELO antes de importarla.</div></div><div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cancelar</button><button class="btn btn-dark" id="import-business">Elegir copia e incorporar</button></div>`, 'ajustes-mobile-modal');
  const button = document.getElementById('import-business');
  button.onclick = async () => {
    const passphrase = document.getElementById('import-pass').value;
    if (!passphrase) return toast('Escribe la clave de la copia', 'w');
    button.disabled = true;
    try {
      const source = await window.api.backup.pickEncryptedFile();
      if (!source?.ok) { if (source?.error !== 'Cancelado') throw new Error(source?.error || 'No se pudo elegir la copia'); return; }
      button.textContent = 'Incorporando y verificando…';
      const result = await window.api.backup.importComplete({ requestUserId: sessionUser().id,
        passphrase, filePath: source.path });
      if (!result?.ok) throw new Error(result?.error || 'No se pudo incorporar la copia');
      closeModal();
      toast(`✓ ${result.data.name} incorporado. Selecciónalo en el inicio de sesión.`, 'ok');
      _connReRender();
    } catch (error) { toast(error.message || 'No se pudo incorporar la copia', 'err'); }
    finally { button.disabled = false; button.textContent = 'Elegir copia e incorporar'; }
  };
}

async function restaurarBackup() {
  confirmModal('Al restaurar el último backup, los datos actuales serán reemplazados. ¿Continuar?',
    async () => {
      const result = await window.api.backup.restore({ requestUserId: sessionUser().id });
      if (result.ok) { toast('✓ Restaurando...'); setTimeout(() => location.reload(), 1500); }
      else toast(result.error||'Error al restaurar', 'err');
    }, 'Restaurar', 'btn-red');
}

async function restaurarBackupEspecifico(nombre) {
  confirmModal(`¿Restaurar <strong>${nombre}</strong>?<br><span style="font-size:11px;color:var(--muted)">Los datos actuales serán reemplazados.</span>`,
    async () => {
      const result = await window.api.backup.restore({ fileName: nombre, requestUserId: sessionUser().id });
      if (result.ok) { toast('✓ Restaurando...'); setTimeout(() => location.reload(), 1500); }
      else toast(result.error||'Error al restaurar', 'err');
    }, 'Restaurar este backup', 'btn-red');
}

// ══════════════════════════════════════════════
// NUEVO CAJERO
// ══════════════════════════════════════════════
function openNuevoCajeroModal() {
  const isSA = user?.role === 'superadmin';
  openModal(`
    <div class="modal-title">Nuevo Usuario</div>
    <div class="modal-sub">Crear cuenta de acceso</div>
    <div class="g2">
      <div class="fg"><label class="lbl">Nombre completo *</label>
        <input class="inp" id="uc-name" type="text" placeholder="Juan Pérez"/></div>
      <div class="fg"><label class="lbl">Email *</label>
        <input class="inp" id="uc-email" type="email" placeholder="cajero@negocio.do"/></div>
    </div>
    <div class="g2">
      <div class="fg"><label class="lbl">Contraseña *</label>
        <input class="inp" id="uc-pass" type="password" placeholder="Mínimo 6 caracteres"/></div>
      <div class="fg"><label class="lbl">Iniciales (avatar)</label>
        <input class="inp" id="uc-avatar" type="text" placeholder="JP" maxlength="2"/></div>
    </div>
    <div class="fg">
      <label class="lbl">Rol</label>
      <select class="inp" id="uc-role">
        <option value="cajero">Cajero / Vendedor</option>
        ${isSA ? '<option value="admin">Administrador</option>' : ''}
      </select>
    </div>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-green" onclick="crearCajero()">${svg('check')} Crear usuario</button>
    </div>`, 'ajustes-mobile-modal');
}

async function crearCajero() {
  const name   = document.getElementById('uc-name')?.value?.trim();
  const email  = document.getElementById('uc-email')?.value?.trim();
  const pass   = document.getElementById('uc-pass')?.value;
  const avatar = document.getElementById('uc-avatar')?.value?.trim().toUpperCase() || '';
  const role   = user?.role==='superadmin' ? (document.getElementById('uc-role')?.value||'cajero') : 'cajero';
  if (!name)  { toast('El nombre es requerido', 'err'); return; }
  if (!email) { toast('El email es requerido', 'err');  return; }
  if (!pass||pass.length<6) { toast('Mínimo 6 caracteres', 'err'); return; }
  const result = await window.api.users.create({ data: {
    name, email, password: pass, role, avatar,
  }, requestUserId: sessionUser().id });
  if (!result.ok) { toast(result.error||'Error al crear', 'err'); return; }
  window._cachedUsers = await window.api.users.getAll() || [];
  closeModal();
  toast(`✓ ${role==='admin'?'Administrador':'Cajero'} ${name} creado`);
  veloRepaint(() => renderConfiguracion(document.getElementById('page')));
}

// ══════════════════════════════════════════════
// CATEGORÍAS
// ══════════════════════════════════════════════
async function _renderCatList(el) {
  if (!el) return;
  const r    = await window.api.categories.getAll().catch(() => ({ ok: false }));
  const cats = r?.ok ? r.data : [];
  if (!cats.length) {
    el.innerHTML = `<div style="font-size:12px;color:var(--muted2);padding:8px 0">Sin categorías — agrega la primera</div>`;
    return;
  }
  el.innerHTML = '';
  cats.forEach(c => {
    const row = h('div', { class: 'fxb', style: 'padding:7px 0;border-bottom:1px solid var(--line2)' });
    row.appendChild(h('span', { style: 'font-size:13px' }, c.name));
    row.appendChild(h('button', {
      class: 'btn btn-ghost btn-sm',
      style: 'color:var(--red);font-size:11px',
      html: `${svg('trash')} Eliminar`,
      onclick: () => eliminarCategoria(c.id, c.name)
    }));
    el.appendChild(row);
  });
}

function openNuevaCategoriaModal() {
  openModal(`
    <div class="modal-title">Nueva Categoría</div>
    <div class="fg">
      <label class="lbl">Nombre *</label>
      <input class="inp" id="cat-name" type="text" placeholder="Ej: Herramientas, Aceites..."
             onkeydown="if(event.key==='Enter') crearCategoria()"/>
    </div>
    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-green" onclick="crearCategoria()">${svg('check')} Crear</button>
    </div>`, 'ajustes-mobile-modal');
  setTimeout(() => document.getElementById('cat-name')?.focus(), 100);
}

async function crearCategoria() {
  const name = document.getElementById('cat-name')?.value?.trim();
  if (!name) { toast('El nombre es requerido', 'err'); return; }
  const r = await window.api.categories.create({ name, requestUserId: sessionUser().id });
  if (!r.ok) { toast(r.error||'Error al crear', 'err'); return; }
  await reloadCategories();
  closeModal();
  toast(`✓ Categoría "${name}" creada`);
  const el = document.getElementById('cat-list');
  if (el) _renderCatList(el);
}

function eliminarCategoria(id, name) {
  confirmModal(`¿Eliminar la categoría <strong>${name}</strong>?<br>
    <span style="font-size:11px;color:var(--muted)">Los productos quedarán sin categoría.</span>`,
    async () => {
      const r = await window.api.categories.delete({ id, requestUserId: sessionUser().id });
      if (!r.ok) { toast(r.error||'Error', 'err'); return; }
      await reloadCategories();
      toast('✓ Categoría eliminada');
      const el = document.getElementById('cat-list');
      if (el) _renderCatList(el);
    }, 'Eliminar', 'btn-red');
}

// ══════════════════════════════════════════════
// LOGO
// ══════════════════════════════════════════════
// Formatos permitidos y tamaño máximo (defensa en profundidad; el backend
// vuelve a validar en main.js). Sin SVG: evita XSS por <script> embebido.
const _LOGO_MIME = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
const _LOGO_MAX_BYTES = 1_500_000; // 1.5 MB de archivo real

// Valida el File seleccionado. Devuelve string de error o null si es válido.
function _validarArchivoLogo(file) {
  if (!file) return 'No se seleccionó ningún archivo.';
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  const extOk = /\.(png|jpe?g|webp)$/.test(name);
  if (!_LOGO_MIME.includes(type) || !extOk) {
    return 'Formato no permitido. Usa PNG, JPG o WEBP.';
  }
  if (file.size > _LOGO_MAX_BYTES) {
    return 'La imagen es muy grande. Usa un logo menor a 1.5 MB.';
  }
  return null;
}

// slot '' = principal (clave biz_logo), '2' = secundario (biz_logo_2).
function _logoKey(slot)     { return slot === '2' ? 'biz_logo_2' : 'biz_logo'; }
function _logoTempVar(slot) { return slot === '2' ? '_logoDataUrl2' : '_logoDataUrl'; }

// Construye una card de logo reutilizable (principal o secundario).
function _buildLogoCard({ slot, title, current, emptyMsg }) {
  const suf     = slot; // '' | '2'
  const card    = h('div', { class: 'card' });
  const inputId = `logo-input${suf}`;
  card.innerHTML = `
    <div class="fxb mb8">
      <div class="card-title">${title}</div>
      ${current ? `<button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="eliminarLogo('${suf}')">Eliminar</button>` : ''}
    </div>
    ${current
      ? `<div style="text-align:center;margin-bottom:12px">
           <img src="${current}" style="max-width:160px;max-height:60px;filter:grayscale(100%) contrast(150%);border:1px solid var(--line);border-radius:6px;padding:8px"/>
           <div style="font-size:11px;color:var(--muted);margin-top:4px">Así aparecerá en B&N en los documentos</div>
         </div>`
      : `<div class="alrt b" style="margin-bottom:12px">
           <div class="alrt-dot b"></div>
           <div>
             <div class="alrt-title">Sin logo configurado</div>
             <div class="alrt-sub">${emptyMsg}</div>
           </div>
         </div>`}
    <input type="file" id="${inputId}" accept="image/png,image/jpeg,image/jpg,image/webp" style="display:none" onchange="previewLogo(this,'${suf}')"/>
    <button class="btn btn-out btn-fw" onclick="document.getElementById('${inputId}').click()">
      ${svg('download')} ${current ? 'Cambiar logo' : 'Seleccionar imagen'}
    </button>
    <div id="logo-preview${suf}" style="margin-top:10px;display:none;text-align:center">
      <img id="logo-preview-img${suf}" style="max-width:160px;max-height:60px;filter:grayscale(100%) contrast(150%);border:1px solid var(--line);border-radius:6px;padding:8px"/>
      <div style="font-size:11px;color:var(--muted);margin-top:4px">Vista previa</div>
      <button class="btn btn-green btn-sm" style="margin-top:8px" onclick="guardarLogo('${suf}')">
        ${svg('check')} Guardar logo
      </button>
    </div>`;
  return card;
}

function previewLogo(input, slot = '') {
  const file = input?.files?.[0];
  if (!file) return;
  const err = _validarArchivoLogo(file);
  if (err) { input.value = ''; toast(err, 'err'); return; }
  const reader = new FileReader();
  reader.onload = (e) => {
    const prev = document.getElementById(`logo-preview${slot}`);
    const img  = document.getElementById(`logo-preview-img${slot}`);
    if (prev) prev.style.display = 'block';
    if (img)  img.src = e.target.result;
    window[_logoTempVar(slot)] = e.target.result;
  };
  reader.onerror = () => toast('No se pudo leer la imagen.', 'err');
  reader.readAsDataURL(file);
}

// Las cards de logo pueden vivir en Configuración o en el Centro de impresión
// (pestaña Apariencia). Refresca la vista activa: si el Centro de impresión
// registró su hook lo usa; si no, cae a re-renderizar Configuración.
function _appearanceHostRefresh() {
  if (typeof window._appearanceRefresh === 'function') { window._appearanceRefresh(); return; }
  veloRepaint(() => renderConfiguracion(document.getElementById('page')));
}

async function guardarLogo(slot = '') {
  const dataUrl = window[_logoTempVar(slot)];
  if (!dataUrl) { toast('Selecciona una imagen primero', 'w'); return; }
  const res = await window.api.settings.set({ key: _logoKey(slot), value: dataUrl, requestUserId: user?.id });
  if (res && res.ok === false) { toast(res.error || 'No se pudo guardar el logo', 'err'); return; }
  CFG[_logoKey(slot)] = dataUrl;
  if (DB?.settings) DB.settings[_logoKey(slot)] = dataUrl;
  window[_logoTempVar(slot)] = null;
  toast('✓ Logo guardado');
  _appearanceHostRefresh();
}

async function eliminarLogo(slot = '') {
  confirmModal('¿Eliminar este logo del negocio?',
    async () => {
      const res = await window.api.settings.set({ key: _logoKey(slot), value: '', requestUserId: user?.id });
      if (res && res.ok === false) { toast(res.error || 'No se pudo eliminar el logo', 'err'); return; }
      CFG[_logoKey(slot)] = '';
      if (DB?.settings) DB.settings[_logoKey(slot)] = '';
      toast('✓ Logo eliminado');
      _appearanceHostRefresh();
    }, 'Eliminar', 'btn-red');
}

// ══════════════════════════════════════════════
// MODO DE CONEXIÓN (multi-terminal) — solo superadmin
// Ver docs/multi-terminal-sync.md. Cambiar el modo requiere reiniciar la app
// (el servidor/cliente se configura en el arranque).
// ══════════════════════════════════════════════
let _handoffRoleView = '';

function elegirVistaTraslado(role) {
  if (!['source', 'target'].includes(role)) return;
  _handoffRoleView = role;
  _connReRender();
}

function _renderHandoffPanel(res) {
  const role = res.handoffSource ? 'target' : res.handoffLockedAt ? 'source' : _handoffRoleView;
  const businesses = (res.businesses || []).filter(item => item.active !== false);
  const terminals = (res.allowlist || []).filter(item =>
    item.terminalId !== res.terminalId && item.name !== 'Consola del servidor');
  const copies = businesses.filter(item => item.origin_business_id);
  const copyRows = copies.map(item => {
    const label = item.handoffCopyStatus === 'final' ? 'Copia final para el traslado'
      : item.handoffCopyStatus === 'preliminary' ? 'Copia preliminar; no usar para ventas'
      : res.handoffSource ? 'No pertenece a este traslado'
        : 'Pendiente de validar con el perfil del Server anterior';
    return `<div class="tr" style="font-size:11px;gap:8px"><span>${_esc(item.name || item.id)}</span>
      <span style="color:var(--muted2)">${_esc(label)}</span></div>`;
  }).join('') || '<div style="font-size:11px;color:var(--muted2)">Todavía no hay copias incorporadas.</div>';
  const sourcePanel = `
    <div class="alrt b" style="margin-bottom:9px"><div class="alrt-dot b"></div><div>
      <div class="alrt-title">Server anterior · enviar terminales</div>
      <div class="alrt-sub">${businesses.length} negocio(s) activo(s) · ${terminals.length} terminal(es) autorizada(s).
        Comprueba que esta es la PC que usan hoy las terminales. Al preparar el destino se validarán identidad, acceso, versión y negocios; cada terminal probará la dirección LAN o Tailscale que pueda alcanzar.</div>
    </div></div>
    ${res.handoffLockedAt ? `<div class="alrt a" style="margin-bottom:9px"><div class="alrt-dot a"></div><div>
      <div class="alrt-title">Operaciones bloqueadas desde ${_esc(res.handoffLockedAt)}</div>
      <div class="alrt-sub">Crea ahora una copia externa final de cada negocio activo e incorpórala en el Server nuevo.</div>
    </div></div>` : ''}
    ${res.handoffTarget ? `<div class="alrt ${res.handoffTarget.active ? 'g' : 'b'}" style="margin-bottom:9px"><div class="alrt-dot ${res.handoffTarget.active ? 'g' : 'b'}"></div><div>
      <div class="alrt-title">${res.handoffTarget.rollout === 'all' ? 'Cambio general activo' : res.handoffTarget.active ? 'Prueba piloto activa' : 'Destino validado'}</div>
      <div class="alrt-sub">${_esc((res.handoffTarget.addresses || []).join(' · '))}</div>
    </div></div>` : ''}
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:9px">
      ${!res.handoffLockedAt ? `<button class="btn btn-out btn-sm" onclick="bloquearServerTraslado()" ${!terminals.length ? 'disabled title="No hay terminales para trasladar"' : ''}>Bloquear operaciones y crear copias finales</button>`
        : `<button class="btn btn-out btn-sm" onclick="exportarPerfilTerminales()">Guardar perfil cifrado de terminales</button>`}
      ${res.handoffLockedAt && !res.handoffTarget?.active ? `<button class="btn btn-ghost btn-sm" onclick="cancelarBloqueoTraslado()">Cancelar bloqueo</button>` : ''}
    </div>
    ${res.handoffLockedAt ? `<div style="font-size:11px;color:var(--muted2);margin-bottom:7px">Después de recibir el perfil y las copias en el nuevo Server, valida el destino aquí una sola vez.</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:end">
        <div style="flex:2;min-width:160px"><label class="lbl">IP LAN y Tailscale del nuevo Server</label>
          <input class="inp no-uppercase" data-uppercase="off" id="handoff-hosts" placeholder="192.168.1.20, 100.101.102.103"
            value="${_esc((res.handoffTarget?.addresses || []).join(', '))}"></div>
        <div style="width:92px"><label class="lbl">Puerto</label><input class="inp" id="handoff-port" value="${_esc(res.handoffTarget?.port || res.serverPort || '8443')}"></div>
        <button class="btn btn-out btn-sm" onclick="prepararTrasladoTerminales()">Validar destino</button>
        ${res.handoffTarget && !res.handoffTarget.active ? `<select class="inp" id="handoff-pilot" style="width:180px">
          <option value="">Terminal piloto…</option>
          ${terminals.map(item => `<option value="${_esc(item.terminalId)}">${_esc(item.name || item.terminalId.slice(0, 8))}</option>`).join('')}
          </select><button class="btn btn-green btn-sm" onclick="activarTrasladoTerminales(false)">Probar una terminal</button>` : ''}
        ${res.handoffTarget?.rollout === 'pilot' ? `<button class="btn btn-green btn-sm" onclick="activarTrasladoTerminales(true)">Cambiar todas</button>` : ''}
      </div>` : ''}`;
  const targetPanel = `
    <div class="alrt b" style="margin-bottom:9px"><div class="alrt-dot b"></div><div>
      <div class="alrt-title">Server nuevo · recibir negocios y terminales</div>
      <div class="alrt-sub">Incorpora una copia final por negocio después de bloquear el Server anterior. La copia que incorporaste antes sirve para revisión y seguirá identificada como preliminar.</div>
    </div></div>
    <div style="font-weight:700;font-size:11px;margin-bottom:4px">Copias incorporadas</div>${copyRows}
    ${res.handoffSource ? `<div class="alrt g" style="margin:9px 0"><div class="alrt-dot g"></div><div>
      <div class="alrt-title">Perfil recibido · ${_esc(Object.keys(res.handoffSource.arrivals || {}).length)} de ${_esc(res.handoffSource.terminalCount)} terminales conectadas</div>
      <div class="alrt-sub">${_esc(Object.keys(res.handoffSource.businessMap || {}).length)} negocio(s) final(es) asociados. Mantén este Server encendido.</div>
    </div></div><button class="btn btn-out btn-sm" onclick="_connReRender()">Actualizar llegadas</button>`
      : `<button class="btn btn-out btn-sm" style="margin-top:9px" onclick="importarPerfilTerminales()">Recibir perfil cifrado del Server anterior</button>`}`;
  return `<div style="border-top:1px solid var(--line);margin-top:18px;padding-top:16px">
    <div style="font-weight:700;font-size:13px;margin-bottom:4px">Trasladar terminales a otro Server</div>
    <div style="font-size:11px;color:var(--muted2);margin-bottom:9px">Preparar → Copiar → Vincular → Trasladar</div>
    ${!res.handoffLockedAt && !res.handoffSource ? `<div style="display:flex;gap:6px;margin-bottom:9px">
      <button class="btn ${role === 'source' ? 'btn-dark' : 'btn-out'} btn-sm" onclick="elegirVistaTraslado('source')">Este es el Server anterior</button>
      <button class="btn ${role === 'target' ? 'btn-dark' : 'btn-out'} btn-sm" onclick="elegirVistaTraslado('target')">Este es el Server nuevo</button>
    </div>` : ''}
    ${role === 'source' ? sourcePanel : role === 'target' ? targetPanel
      : '<div style="font-size:11px;color:var(--muted2)">Elige el papel de esta PC para ver solo los pasos que corresponden aquí.</div>'}
  </div>`;
}

async function renderConexionCard(container) {
  if (!container) return;
  const res = await window.api.connection.getInfo({ requestUserId: sessionUser()?.id }).catch(() => null);
  if (!res || !res.ok) { container.innerHTML = ''; return; }

  const mode  = res.mode || 'local';
  const badge = mode === 'local' ? 'g' : mode === 'server' ? 'b' : 'a';
  const btn   = (v, t) => `<button class="btn ${mode===v?'btn-dark':'btn-out'} btn-sm" style="flex:1"
      ${res.serviceMode ? 'disabled title="El instalador Servidor administra este modo"' : `onclick="cambiarModoConexion('${v}')"`}>${t}</button>`;

  let body = '';
  if (mode === 'local') {
    body = `<div class="alrt b" style="margin-bottom:0"><div class="alrt-dot b"></div>
      <div><div class="alrt-title">Trabajando en modo local</div>
      <div class="alrt-sub">Esta máquina usa su propia base de datos (como hasta ahora).</div></div></div>`;
  } else if (mode === 'server') {
    const rows = (res.allowlist || []).map(t => {
      const isServerConsole = String(t.terminalId || '') === String(res.terminalId || '')
        || String(t.name || '') === 'Consola del servidor';
      const assigned = Array.isArray(t.businesses) ? t.businesses : [];
      const selected = assigned.length === 1 ? assigned[0] : '';
      const businessSelect = isServerConsole
        ? `<span class="badge b" title="La consola administra todos los negocios">Todos los negocios</span>`
        : res.serviceMode && Array.isArray(res.businesses)
        ? `<select class="inp" style="width:180px;height:30px;font-size:10px;padding:4px 7px"
            onchange="asignarNegocioTerminal('${_esc(t.terminalId)}',this.value)">
            <option value="" ${selected ? '' : 'selected'}>Todos los negocios</option>
            ${res.businesses.map(b => `<option value="${_esc(b.id)}" ${selected===b.id?'selected':''}>${_esc(b.name || b.id)}</option>`).join('')}
          </select>`
        : '';
      return `
        <div class="tr" style="font-size:11px;padding:4px 0;gap:7px">
          <span class="mono" style="flex:1">${_esc((t.name ? t.name + ' · ' : '') + t.terminalId.slice(0, 8))}…</span>
          ${businessSelect}
          ${isServerConsole
            ? '<span style="font-size:10px;color:var(--muted2)">Consola protegida</span>'
            : `<button class="btn btn-ghost btn-sm" style="color:var(--red)" onclick="quitarTerminalAllow('${_esc(t.terminalId)}')">Quitar</button>`}
        </div>`;
    }).join('') || `<div style="font-size:11px;color:var(--muted2)">Ninguna terminal autorizada aún.</div>`;
    const detectedAddresses = Array.isArray(res.addresses) ? res.addresses : [];
    const safeAddresses = detectedAddresses.filter(a => a.kind === 'tailscale' || a.kind === 'lan');
    const addrRows = detectedAddresses.length
      ? detectedAddresses.map(a => `
          <div class="tr" style="font-size:12px;align-items:center">
            <span>${a.kind === 'tailscale' ? '🌐' : a.kind === 'lan' ? '🏠' : a.kind === 'virtual' ? '🖥️' : '⚠️'} ${_esc(a.label || 'Red')}</span>
            <span style="display:flex;align-items:center;gap:6px">
              ${a.primary ? '<span class="badge g">Recomendada</span>' : ''}
              <span class="mono" style="font-weight:700">${_esc(a.ip)}:${_esc(res.serverPort)}</span>
            </span>
          </div>`).join('')
      : `<div style="font-size:11px;color:var(--muted2)">No se detectaron direcciones de red.</div>`;
    const networkWarning = !detectedAddresses.length
      ? `<div class="alrt a" style="margin:8px 0"><div class="alrt-dot a"></div><div><div class="alrt-title">Sin dirección utilizable</div><div class="alrt-sub">Conecta esta PC a la red o a Tailscale antes de configurar terminales.</div></div></div>`
      : !safeAddresses.length
        ? `<div class="alrt a" style="margin:8px 0"><div class="alrt-dot a"></div><div><div class="alrt-title">Solo se detectó una red virtual/NAT</div><div class="alrt-sub">La IP mostrada puede funcionar dentro de esta máquina virtual, pero normalmente no desde otras PCs. Usa Tailscale o configura Parallels/VM en modo red puente.</div></div></div>`
        : '';
    body = `
      <div style="font-size:12px;margin-bottom:8px">Esta PC ejecuta <b>Velo POS Server Service</b>. Seguirá disponible aunque cierres esta ventana.</div>
      <div style="font-weight:700;font-size:11px;margin-bottom:2px">IP de este servidor</div>
      ${addrRows}
      ${networkWarning}
      <div style="font-size:10px;color:var(--muted2);margin:4px 0 8px">Para acceso remoto sin nube, usa preferentemente la IP de Tailscale.</div>
      <div class="tr" style="font-size:12px"><span>Puerto</span><span class="mono">${_esc(res.serverPort)}</span></div>
      <div class="tr" style="font-size:12px;align-items:center"><span>Clave de acceso</span>
        <span class="mono" style="font-weight:700">${res.accessKey ? _esc(res.accessKey) : '— sin generar —'}</span></div>
      <button class="btn btn-out btn-sm btn-fw" style="margin:8px 0" onclick="generarClaveConexion()">
        ${svg('refresh')||''} ${res.accessKey ? 'Regenerar clave' : 'Generar clave'}</button>
      <div style="font-weight:700;font-size:12px;margin:10px 0 4px">Terminales autorizadas (${(res.allowlist||[]).length})</div>
      ${rows}
      <div style="display:flex;gap:6px;margin-top:8px">
        <input class="inp no-uppercase" id="conn-add-id" data-uppercase="off" autocomplete="off"
          placeholder="ID de terminal a autorizar" style="flex:2;font-size:11px"/>
        <input class="inp no-uppercase" id="conn-add-name" data-uppercase="off" autocomplete="off"
          placeholder="Nombre" style="flex:1;font-size:11px"/>
        <button class="btn btn-green btn-sm" onclick="agregarTerminalAllow()">Añadir</button>
      </div>
      ${res.serviceMode ? _renderHandoffPanel(res) : ''}`;
  } else { // client
    body = `
      <div style="font-size:12px;margin-bottom:8px">Conéctate al servidor con los datos que te dio la PC principal:</div>
      <div style="display:flex;gap:8px;margin-bottom:8px">
        <div style="flex:2"><label class="lbl" style="font-size:11px">IP del servidor</label>
          <input class="inp" id="conn-ip" value="${_esc(res.serverIp)}" placeholder="100.101.102.103"/></div>
        <div style="flex:1"><label class="lbl" style="font-size:11px">Puerto</label>
          <input class="inp" id="conn-port" value="${_esc(res.serverPort)}" placeholder="8443"/></div>
      </div>
      <label class="lbl" style="font-size:11px">Clave de acceso</label>
      <input class="inp" id="conn-key" placeholder="XXXX-XXXX-XXXX" style="margin-bottom:8px"/>
      <div style="display:flex;gap:6px">
        <button class="btn btn-out btn-sm" style="flex:1" onclick="probarConexionCliente()">Probar conexión</button>
        <button class="btn btn-green btn-sm" style="flex:1" onclick="guardarClienteConexion()">Guardar</button>
      </div>
      <div id="conn-test-result" style="font-size:11px;margin-top:6px"></div>`;
  }

  const modeControl = res.serviceMode
    ? `<div class="alrt b" style="margin-bottom:12px"><div class="alrt-dot b"></div><div>
        <div class="alrt-title">Servidor administrado por Velo POS Server</div>
        <div class="alrt-sub">Este equipo fue instalado como servidor. El modo no se cambia desde esta pantalla para evitar desconectar las terminales.</div>
      </div></div>`
    : `<div style="display:flex;gap:6px;margin-bottom:12px">
        ${btn('local','Local')}${btn('server','Servidor')}${btn('client','Cliente')}
      </div>`;
  const card = h('div', { class: 'card' });
  card.innerHTML = `
    <div class="fxb mb8"><div class="card-title">Modo de Conexión</div>
      <span class="badge ${badge}">${_esc(mode)}</span></div>
    ${modeControl}
    ${body}
    <div style="font-size:10px;color:var(--muted2);margin-top:10px">
      ID de esta terminal: <span class="mono">${_esc((res.terminalId||'').slice(0,8))}…</span>
      · ${res.serviceMode ? 'Modo administrado por el instalador Servidor.' : 'Cambiar el modo requiere reiniciar la app.'}</div>`;
  container.innerHTML = '';
  container.appendChild(card);
}

function _connReRender() {
  const c = document.getElementById('conn-card-container');
  if (c) renderConexionCard(c);
}

async function bloquearServerTraslado() {
  if (!confirm('Se bloquearán las ventas y cambios mientras creas las copias finales de todos los negocios. ¿Continuar?')) return;
  const res = await window.api.connection.handoffLock({ requestUserId:sessionUser()?.id });
  if (!res?.ok) return toast(res?.error || 'No se pudo bloquear el Server', 'err');
  toast('Server bloqueado. Crea una copia final de cada negocio.'); _connReRender();
}
async function cancelarBloqueoTraslado() {
  if (!confirm('¿Cancelar el bloqueo antes de activar el traslado? Las copias tomadas ya no servirán para un nuevo intento.')) return;
  const res = await window.api.connection.handoffUnlock({ requestUserId:sessionUser()?.id });
  if (!res?.ok) return toast(res?.error || 'No se pudo cancelar', 'err');
  toast('Bloqueo cancelado'); _connReRender();
}
function exportarPerfilTerminales() {
  openModal(`<div class="modal-title">Exportar perfil de terminales</div>
    <div class="modal-sub">Guarda este archivo cifrado junto a las copias finales. Lo abrirás en el Server nuevo. La clave no se guarda en VELO.</div>
    <div class="fg"><label class="lbl">Clave de traslado (mínimo 12 caracteres)</label>
      <input class="inp" type="password" id="handoff-export-key" autocomplete="new-password"></div>
    <div class="fg"><label class="lbl">Confirmar clave</label>
      <input class="inp" type="password" id="handoff-export-confirm" autocomplete="new-password"></div>
    <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-dark" id="handoff-export-go">Guardar perfil</button></div>`, 'ajustes-mobile-modal');
  document.getElementById('handoff-export-go').onclick = async () => {
    const passphrase = document.getElementById('handoff-export-key').value;
    if (passphrase.length < 12 || passphrase !== document.getElementById('handoff-export-confirm').value) {
      return toast('La clave debe tener 12 caracteres o más y coincidir', 'w');
    }
    const res = await window.api.connection.handoffExport({ requestUserId:sessionUser()?.id, passphrase });
    if (res?.canceled) return;
    if (!res?.ok) return toast(res?.error || 'No se pudo guardar el perfil', 'err');
    closeModal(); toast(`Perfil cifrado guardado: ${res.terminalCount} terminales`);
  };
}
function importarPerfilTerminales() {
  openModal(`<div class="modal-title">Recibir terminales en este Server</div>
    <div class="modal-sub">Incorpora primero la copia final de cada negocio. VELO verificará que todas provengan del Server anterior y que se crearon después del bloqueo.</div>
    <div class="fg"><label class="lbl">Clave del perfil de terminales</label>
      <input class="inp" type="password" id="handoff-import-key" autocomplete="current-password"></div>
    <div id="handoff-preview" style="font-size:12px;margin-top:10px"></div>
    <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-dark" id="handoff-import-go">Elegir perfil y verificar</button></div>`, 'ajustes-mobile-modal');
  document.getElementById('handoff-import-go').onclick = async () => {
    const passphrase = document.getElementById('handoff-import-key').value;
    const res = await window.api.connection.handoffImportPreview({ requestUserId:sessionUser()?.id, passphrase });
    if (res?.canceled) return;
    if (!res?.ok) return toast(res?.error || 'No se pudo validar el perfil', 'err');
    const out = document.getElementById('handoff-preview');
    out.textContent = `${res.data.businessCount} negocios y ${res.data.terminalCount} terminales listos para recibir.`;
    const button = document.getElementById('handoff-import-go');
    button.textContent = 'Confirmar recepción';
    button.onclick = async () => {
      const applied = await window.api.connection.handoffImportApply({ requestUserId:sessionUser()?.id, token:res.token });
      if (!applied?.ok) return toast(applied?.error || 'No se pudo recibir el perfil', 'err');
      closeModal(); toast('Terminales autorizadas en el Server nuevo'); _connReRender();
    };
  };
}
async function prepararTrasladoTerminales() {
  const addresses = (document.getElementById('handoff-hosts')?.value || '').split(',').map(x => x.trim()).filter(Boolean);
  const port = Number(document.getElementById('handoff-port')?.value || 8443);
  const res = await window.api.connection.handoffPrepare({ requestUserId:sessionUser()?.id, addresses, port });
  if (!res?.ok) return toast(res?.error || 'El destino no pasó la validación', 'err');
  toast(`${res.data.businessCount} negocios validados en el Server nuevo`); _connReRender();
}
async function activarTrasladoTerminales(rolloutAll) {
  const pilotTerminalId = document.getElementById('handoff-pilot')?.value || '';
  if (!rolloutAll && !pilotTerminalId) return toast('Elige la terminal piloto', 'w');
  const message = rolloutAll
    ? 'La terminal piloto debe figurar conectada en el Server nuevo. Las demás se conectarán automáticamente tras probar su acceso. ¿Activar el cambio general?'
    : 'El Server anterior seguirá bloqueado. Solo la terminal piloto intentará conectarse al nuevo Server. ¿Iniciar la prueba?';
  if (!confirm(message)) return;
  const res = await window.api.connection.handoffActivate({ requestUserId:sessionUser()?.id,
    pilotTerminalId, rolloutAll:!!rolloutAll });
  if (!res?.ok) return toast(res?.error || 'No se pudo activar el traslado', 'err');
  toast(rolloutAll ? 'Cambio general activo. Verifica todas las terminales en el Server nuevo.'
    : 'Prueba piloto activa. Revisa la llegada en el Server nuevo.'); _connReRender();
}

async function cambiarModoConexion(mode) {
  const res = await window.api.settings.set({ key: 'connection_mode', value: mode, requestUserId: sessionUser()?.id });
  if (res && res.ok === false) { toast(res.error || 'No se pudo cambiar el modo', 'err'); return; }
  toast(`Modo: ${mode} · reinicia la app para aplicar`);
  _connReRender();
}

async function generarClaveConexion() {
  const res = await window.api.connection.generateKey({ requestUserId: sessionUser()?.id });
  if (!res || res.ok === false) { toast(res?.error || 'No se pudo generar la clave', 'err'); return; }
  toast('✓ Clave de acceso generada');
  _connReRender();
}

async function guardarClienteConexion() {
  const ip   = document.getElementById('conn-ip')?.value?.trim();
  const port = document.getElementById('conn-port')?.value?.trim() || '8443';
  const key  = document.getElementById('conn-key')?.value?.trim();
  if (!ip)  { toast('Escribe la IP del servidor', 'w'); return; }
  const uid = sessionUser()?.id;
  await window.api.settings.set({ key: 'connection_server_ip',   value: ip,   requestUserId: uid });
  await window.api.settings.set({ key: 'connection_server_port', value: port, requestUserId: uid });
  if (key) await window.api.settings.set({ key: 'connection_access_key', value: key, requestUserId: uid });
  toast('✓ Datos guardados · reinicia la app para conectar');
}

async function probarConexionCliente() {
  const ip   = document.getElementById('conn-ip')?.value?.trim();
  const port = document.getElementById('conn-port')?.value?.trim() || '8443';
  const out  = document.getElementById('conn-test-result');
  if (!ip) { toast('Escribe la IP primero', 'w'); return; }
  if (out) out.innerHTML = 'Probando…';
  const res = await window.api.connection.test({ requestUserId: sessionUser()?.id, host: ip, port });
  if (res && res.ok && res.reachable) {
    if (out) out.innerHTML = `<span style="color:var(--green)">✓ Conectado · ${res.ms} ms</span>`;
  } else {
    if (out) out.innerHTML = `<span style="color:var(--red)">✗ No se pudo conectar (${_esc(res?.error||'sin respuesta')})</span>`;
  }
}

async function agregarTerminalAllow() {
  const id   = document.getElementById('conn-add-id')?.value?.trim();
  const name = document.getElementById('conn-add-name')?.value?.trim();
  if (!id) { toast('Escribe el ID de la terminal', 'w'); return; }
  const res = await window.api.connection.setAllowedTerminal({ requestUserId: sessionUser()?.id, terminalId: id, name });
  if (!res || res.ok === false) { toast(res?.error || 'No se pudo autorizar', 'err'); return; }
  toast('✓ Terminal autorizada');
  _connReRender();
}

async function quitarTerminalAllow(id) {
  const res = await window.api.connection.setAllowedTerminal({ requestUserId: sessionUser()?.id, terminalId: id, remove: true });
  if (!res || res.ok === false) { toast(res?.error || 'No se pudo quitar', 'err'); return; }
  toast('✓ Terminal quitada');
  _connReRender();
}

async function asignarNegocioTerminal(terminalId, businessId) {
  const res = await window.api.connection.setTerminalBusinesses({
    requestUserId: sessionUser()?.id,
    terminalId,
    businessIds: businessId ? [businessId] : [],
  });
  if (!res || res.ok === false) {
    toast(res?.error || 'No se pudo asignar el negocio', 'err');
    _connReRender();
    return;
  }
  toast(businessId ? '✓ Caja asignada al negocio' : '✓ Caja con acceso a todos los negocios');
}

// ══════════════════════════════════════════════
// LICENCIA
// ══════════════════════════════════════════════
async function activarLicencia() {
  const licInput = document.getElementById('lic-key')
    || document.querySelector('textarea#lic-key')
    || document.querySelector('input[placeholder*="ABCD"]')
    || document.querySelector('input[style*="mono"]');
  const key = licInput ? (licInput.value || licInput.textContent || '').trim().replace(/[\r\n]+/g, '') : '';
  if (!key) {
    toast('Ingresa la clave de licencia', 'err');
    return;
  }
  const result = await window.api.license.activate({ licenseKey: key, requestUserId: user?.id });
  if (result.ok) {
    toast('✓ Licencia activada correctamente');
    veloRepaint(() => renderConfiguracion(document.getElementById('page')));
  } else {
    toast(result.error || 'Licencia inválida', 'err');
  }
}

// «hace 5 min», «hace 3 h», «hace 2 días».
function _haceCuanto(iso) {
  const ms = Date.now() - Date.parse(iso || '');
  if (!Number.isFinite(ms)) return '';
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const horas = Math.round(min / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.round(horas / 24);
  return `hace ${dias} día${dias === 1 ? '' : 's'}`;
}

async function _renderLicenciaEnLinea(card) {
  const res = await window.api.license.controlStatus?.().catch(() => null);
  const st = res?.ok ? res.data : null;
  // En desarrollo (o si se apagó la conexión en este equipo) no se muestra.
  if (!st || !st.available || !st.enabled || !card.isConnected) return;
  const ultima = st.lastOkAt ? `${_haceCuanto(st.lastOkAt)} · ${new Date(st.lastOkAt).toLocaleString('es-DO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : 'Todavía no se ha conectado';
  const viejo = !st.lastOkAt || Date.now() - Date.parse(st.lastOkAt) >= 3 * 86400000;
  card.style.display = '';
  card.innerHTML = `
    <div class="fxb mb8">
      <div class="card-title">Licencia en línea</div>
      <span class="badge ${viejo ? 'a' : 'g'}" style="font-size:11px">${viejo ? 'Revisar' : 'Conectada'}</span>
    </div>
    <div class="tr" style="font-size:12px;margin-bottom:6px">
      <span>Última conexión</span><span style="font-weight:600;color:${viejo ? 'var(--amber)' : 'inherit'}">${_esc(ultima)}</span>
    </div>
    ${st.lastError ? `<div style="font-size:11px;color:var(--amber);margin-bottom:6px">${_esc(st.lastError)}</div>` : ''}
    <div style="font-size:11px;color:var(--muted);margin-bottom:10px">Este equipo se conecta solo una vez al día para renovar la licencia mientras su plan esté al día. Si no tuvo internet, se intenta de nuevo cada hora.</div>
    <button class="btn btn-out btn-sm" id="lic-online-btn" onclick="conectarLicenciaAhora()" ${st.running ? 'disabled' : ''}>${st.running ? 'Conectando…' : 'Conectar ahora'}</button>`;
}

async function conectarLicenciaAhora() {
  const btn = document.getElementById('lic-online-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Conectando…'; }
  const res = await window.api.license.controlConnect().catch(() => null);
  const r = res?.ok ? res.data : null;
  if (r?.renewedUntil) {
    toast(`✓ Licencia renovada hasta ${r.renewedUntil}`);
    veloRepaint(() => renderConfiguracion(document.getElementById('page')));
    return;
  }
  if (r?.ok) toast(r.error || '✓ Conectado. La licencia está al día.', r.error ? 'err' : undefined);
  else toast(r?.error || 'No se pudo conectar. Revisa el internet y prueba de nuevo.', 'err');
  const card = document.getElementById('lic-online-card');
  if (card) _renderLicenciaEnLinea(card);
}

// ══════════════════════════════════════════════
// AUDITORÍA
// ══════════════════════════════════════════════
let auditFilter = '';

// ══════════════════════════════════════════════════════════════════════════════
// Sección de configuración e-CF para config.js
// Agregar dentro de renderConfig() después de la sección de NCF existente
// ══════════════════════════════════════════════════════════════════════════════

async function renderECFConfig(container) {
  const requestUserId = sessionUser()?.id;
  const cfgRes = await window.api.ecf.getConfig({ requestUserId }).catch(() => null);
  if (!cfgRes?.ok) return;
  const cfg = cfgRes.data || {};
  // Una terminal conectada a un Servidor con una versión anterior recibe la
  // configuración vieja (sin secuencias ni tipo de ingresos). Antes la pantalla
  // se caía a mitad de dibujarse y "Guardar" quedaba sin acción; además el
  // guardado viejo borra la contraseña guardada si el campo va vacío. Por eso
  // aquí se avisa y no se ofrece guardar hasta que el Servidor se actualice.
  if (!Array.isArray(cfg.ranges) || !/^0[1-6]$/.test(String(cfg.incomeType || ''))) {
    container.innerHTML = `
      <div class="card" style="margin-top:16px">
        <div class="card-title">Facturación Electrónica (e-CF)</div>
        <div class="alrt a" role="alert" style="margin-top:8px">
          <div class="alrt-dot a"></div>
          <div>
            <div class="alrt-title">El Servidor tiene una versión anterior de Velo POS</div>
            <div class="ts">Esta terminal recibe la configuración del Servidor y esa versión todavía no maneja la facturación electrónica con E31 y E32. Actualiza el Servidor a la misma versión que esta terminal y vuelve a abrir Configuración. Para proteger las credenciales que ya estén guardadas, desde aquí no se puede guardar hasta entonces.</div>
          </div>
        </div>
      </div>`;
    return;
  }
  const environmentLabel = cfg.environment === 'production' ? 'Producción' : 'Prueba (TesteCF)';
  container.innerHTML = `
    <div class="card" style="margin-top:16px">
      <div class="card-title">Facturación Electrónica (e-CF)</div>
      <div class="fg"><label class="lbl" for="ecf-email">Correo de la cuenta del proveedor</label>
        <input class="inp" id="ecf-email" type="email" autocomplete="username"></div>
      <div class="fg"><label class="lbl" for="ecf-pass">Contraseña del proveedor</label>
        <input class="inp" id="ecf-pass" type="password" autocomplete="new-password"
          placeholder="${cfg.hasPassword ? 'Guardada. Escribe solo para cambiarla.' : ''}"></div>
      <div class="fg"><label class="lbl" for="ecf-apikey">API Key del proveedor</label>
        <input class="inp no-uppercase" id="ecf-apikey" type="password" autocomplete="off" data-uppercase="off"
          placeholder="${cfg.hasApiKey ? 'Guardada. Escribe solo para cambiarla.' : ''}"></div>
      <div class="fg"><label class="lbl" for="ecf-env">Ambiente</label>
        <select class="inp" id="ecf-env">
          <option value="test">Prueba (TesteCF)</option>
          <option value="production">Producción</option>
        </select>
      </div>
      <div class="fg"><label class="lbl" for="ecf-income">Tipo de ingresos</label>
        <select class="inp" id="ecf-income">
          <option value="01">01 · Ingresos por operaciones</option>
          <option value="02">02 · Ingresos financieros</option>
          <option value="03">03 · Ingresos extraordinarios</option>
          <option value="04">04 · Ingresos por arrendamientos</option>
          <option value="05">05 · Ingresos por venta de activo depreciable</option>
          <option value="06">06 · Otros ingresos</option>
        </select>
      </div>
      <label><input type="checkbox" id="ecf-enabled" ${cfg.enabled ? 'checked' : ''}> Habilitar cobro con e-CF (E31, E32, E44 y E45)</label>
      <div style="display:flex;gap:8px;margin:10px 0">
        <button class="btn btn-dark btn-sm" id="btn-save-ecf">Guardar configuración</button>
        <button class="btn btn-out btn-sm" id="btn-test-ecf">Probar conexión guardada</button>
      </div>
      <div class="card-title">Secuencias e-NCF · ${environmentLabel}</div>
      <ul id="ecf-ranges"></ul>
      <div class="fg"><label class="lbl" for="ecf-from">Primer e-NCF disponible</label>
        <input class="inp" id="ecf-from" maxlength="13"></div>
      <div class="fg"><label class="lbl" for="ecf-to">Último e-NCF autorizado</label>
        <input class="inp" id="ecf-to" maxlength="13"></div>
      <div class="fg"><label class="lbl" for="ecf-expiry">Vencimiento autorizado</label>
        <input class="inp" id="ecf-expiry" type="date"></div>
      <button class="btn btn-out btn-sm" id="btn-ecf-range">Registrar rango</button>
      <div id="ecf-status-msg" class="ts" role="status"></div>
    </div>`;
  const field = id => container.querySelector('#' + id);
  field('ecf-email').value = cfg.email || '';
  field('ecf-env').value = cfg.environment === 'production' ? 'production' : 'test';
  field('ecf-income').value = cfg.incomeType;
  // El resultado se muestra al pie de la tarjeta y también como aviso, porque
  // al pie queda fuera de la vista y parecía que el botón no hacía nada.
  const showResult = async (button, action, message, refresh = false) => {
    button.disabled = true;
    field('ecf-status-msg').textContent = 'Procesando…';
    let text = 'No se pudo completar la operación.';
    let ok = false;
    try {
      const result = await action();
      ok = result?.ok === true;
      text = ok ? (typeof message === 'function' ? message() : message) : (result?.error || text);
      if (ok && refresh) await renderECFConfig(container);
    } catch {
      ok = false;
    } finally { button.disabled = false; }
    const status = field('ecf-status-msg');
    if (status) status.textContent = text;
    toast(text, ok ? 'ok' : 'err');
  };
  field('btn-save-ecf').onclick = event => showResult(event.currentTarget, () => window.api.ecf.saveConfig({
    requestUserId, email: field('ecf-email').value.trim(), password: field('ecf-pass').value,
    apiKey: field('ecf-apikey').value.trim(), environment: field('ecf-env').value,
    enabled: field('ecf-enabled').checked, incomeType: field('ecf-income').value,
  }), 'Configuración guardada.', true);
  field('btn-test-ecf').onclick = event => showResult(event.currentTarget,
    () => window.api.ecf.testConnection({ requestUserId }), 'El proveedor aceptó la conexión.');
  field('btn-ecf-range').onclick = event => {
    if (field('ecf-env').value !== cfg.environment) {
      field('ecf-status-msg').textContent = 'Guarda el ambiente antes de registrar el rango.';
      return;
    }
    let used = 0;
    return showResult(event.currentTarget, async () => {
      const result = await window.api.ecf.addRange({
        requestUserId, from: field('ecf-from').value, to: field('ecf-to').value,
        expiry: field('ecf-expiry').value, environment: cfg.environment,
      });
      used = Number(result?.data?.usedInRange || 0);
      return result;
    }, () => used
      ? `Rango guardado. ${used} número${used === 1 ? '' : 's'} de este rango ya se usaron (por ejemplo en pruebas) y se saltarán.`
      : 'Rango guardado.', true);
  };
  // La lista va después de conectar los botones: un rango con datos
  // incompletos ya no puede dejar la pantalla sin "Guardar".
  const ranges = cfg.ranges.length ? cfg.ranges : [null];
  ranges.forEach(range => {
    const item = document.createElement('li');
    const lastNcf = String(range?.last_ncf || '');
    const inactive = range && Number(range.active) === 0;
    const text = document.createElement('span');
    text.textContent = range
      ? `${range.first_ncf} a ${lastNcf} · RNC ${range.issuer_rnc} · Vence ${range.expiry_date} · ${inactive ? 'Desactivado' : `${Math.max(0, Number(lastNcf.slice(3)) - Number(range.next_number) + 1) || 0} disponibles`}`
      : 'No hay secuencias registradas.';
    if (inactive) item.style.opacity = '.6';
    item.appendChild(text);
    // Desactivar no borra el rango: deja de emitir y queda en el historial.
    if (range && !inactive) {
      const off = document.createElement('button');
      off.className = 'btn btn-ghost btn-sm';
      off.style.marginLeft = '8px';
      off.textContent = 'Desactivar';
      off.onclick = event => {
        if (!confirm(`¿Desactivar el rango ${range.first_ncf} a ${lastNcf}? Deja de usarse para facturar y no se puede volver a activar.`)) return;
        showResult(event.currentTarget, () => window.api.ecf.deactivateRange({ requestUserId, id: range.id }), 'Rango desactivado.', true);
      };
      item.appendChild(off);
    }
    field('ecf-ranges').appendChild(item);
  });
}

// Encender o apagar Preventa y Despacho desde Configuración. Escribe la misma
// clave que Super Admin y refresca lo que depende de ella: el menú, el monitor
// de órdenes y el botón "Enviar a caja" del POS.
async function togglePreventaModule(activo) {
  const usuario = window._currentUser;
  if (!usuario || !['admin', 'superadmin'].includes(usuario.role)) {
    toast('Solo un administrador puede cambiar este módulo', 'err');
    return;
  }
  const res = await window.api.settings.set({
    key: 'module_preventa', value: activo ? '1' : '0', requestUserId: usuario.id,
  });
  if (!res?.ok) {
    toast(res?.error || 'No se pudo guardar', 'err');
    const casilla = document.getElementById('cfg-module-preventa');
    if (casilla) casilla.checked = !activo;
    return;
  }
  if (typeof CFG !== 'undefined') CFG.module_preventa = activo ? '1' : '0';
  if (DB?.settings) DB.settings.module_preventa = activo ? '1' : '0';
  const track = document.getElementById('preventa-track');
  const thumb = document.getElementById('preventa-thumb');
  const estado = document.getElementById('preventa-estado');
  if (track) track.style.background = activo ? 'var(--accent)' : 'var(--line)';
  if (thumb) thumb.style.left = activo ? '21px' : '3px';
  if (estado) estado.textContent = activo ? 'Activo' : 'Inactivo';
  if (typeof loadAppData === 'function') await loadAppData();
  if (typeof buildSidebar === 'function') buildSidebar();
  if (typeof preventaConfigureMonitor === 'function') preventaConfigureMonitor();
  if (!activo && typeof page !== 'undefined' && page === 'preventa' && typeof routeTo === 'function') routeTo('dash');
  toast(activo ? '✓ Preventa y Despacho activado' : '✗ Preventa y Despacho desactivado', 'ok');
}

// Configuración del sistema: escritura en MAYÚSCULAS (se guarda al instante y
// el servidor aplica la regla a la base sin reiniciar).
async function cfgSetTextUppercase(input) {
  const value = input.checked ? '1' : '0';
  const res = await window.api.settings.set({ key: 'text_uppercase', value, requestUserId: user?.id }).catch(e => ({ ok: false, error: e.message }));
  if (!res?.ok) { input.checked = !input.checked; toast(res?.error || 'No se pudo guardar', 'err'); return; }
  if (DB?.settings) DB.settings.text_uppercase = value;
  toast(input.checked ? 'Se guardará todo en MAYÚSCULAS.' : 'Se guardará tal como se escribe.');
}
