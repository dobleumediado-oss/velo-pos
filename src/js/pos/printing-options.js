// ══════════════════════════════════════════════
// Impresoras instaladas en ESTA terminal. Se consultan para poder ofrecer, al
// cobrar, un selector de impresora + plantilla (solo cuando hay más de una).
function _posFilterDocumentPrinters(list) {
  return (Array.isArray(list) ? list : []).filter(p => {
    if (!p?.name) return false;
    if (p.name === DB?.settings?.barcode_printer) return false;
    if (typeof detectLabelPrinter !== 'function') return true;
    const confidence = detectLabelPrinter(p, DB?.settings || {}).confidence;
    return !['high', 'medium'].includes(confidence);
  });
}
async function _posLoadPrinters() {
  try {
    const list = typeof printerMonitorRefresh === 'function'
      ? await printerMonitorRefresh({ reason: 'pos-open' })
      : await window.api?.print?.getPrinters?.();
    return _posFilterDocumentPrinters(list);
  } catch { return []; }
}
function _posSaleTemplates() {
  return (typeof PLANTILLAS !== 'undefined' ? PLANTILLAS : []).filter(p => p && p.tipo !== 'etiqueta');
}

// Tipo de impresión: 'carta' | '58mm' | '72mm' | '80mm' | 'label' | 'custom'.
// · Con impresora específica elegida → se infiere de SU nombre.
// · Sin impresora específica (global/predeterminada) → lo define la PLANTILLA
//   configurada en Configuración, para NO contradecir lo que el usuario ya eligió
//   (si tiene activa una plantilla carta, la salida por defecto es carta).
function _posPrinterType(printerName) {
  if (printerName) {
    try {
      if (typeof inferPrinterProfileId === 'function' && typeof PRINTER_PROFILES !== 'undefined'
          && typeof printerProfileLegacyType === 'function') {
        return printerProfileLegacyType(PRINTER_PROFILES[inferPrinterProfileId(printerName, 'ticket')]);
      }
    } catch {}
    return '80mm';
  }
  const globalTpl = DB?.settings?.print_template || '';
  const tpl = (typeof PLANTILLAS !== 'undefined') ? PLANTILLAS.find(p => p.id === globalTpl) : null;
  if (tpl && tpl.tipo) return tpl.tipo;
  try {
    if (typeof resolvePrinterProfile === 'function' && typeof printerProfileLegacyType === 'function') {
      return printerProfileLegacyType(resolvePrinterProfile('', 'ticket'));
    }
  } catch {}
  return '80mm';
}
// Plantillas de factura compatibles con el papel de la impresora
// (carta ↔ plantillas de hoja; térmica ↔ plantillas de ticket).
function _posTemplatesForPrinter(printerName) {
  const all = _posSaleTemplates();
  const sheet = _posPrinterType(printerName) === 'carta';
  const compat = all.filter(p => (sheet ? p.tipo === 'carta' : p.tipo !== 'carta'));
  return compat.length ? compat : all;
}
// Mejor plantilla por defecto para una impresora: la global si es compatible;
// si no, una acorde al tipo/ancho detectado.
function _posDefaultTemplateForPrinter(printerName) {
  const compat = _posTemplatesForPrinter(printerName).map(p => p.id);
  const global = DB?.settings?.print_template || '';
  if (global && compat.includes(global)) return global;
  const byType = { carta: 'carta_recibo', '58mm': 'termica_58_basica', '72mm': 'termica_72_clasica', '80mm': 'termica_80_clasica' };
  const pick = byType[_posPrinterType(printerName)];
  return (pick && compat.includes(pick)) ? pick : (compat[0] || 'termica_80_clasica');
}
function _posTemplateOptions(printerName, selectedId) {
  const sel = selectedId || _posDefaultTemplateForPrinter(printerName);
  return _posTemplatesForPrinter(printerName)
    .map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${posEscHtml(p.nombre)}</option>`).join('');
}
// Al cambiar la impresora, la plantilla se re-ajusta al papel correcto.
function posCbrPrinterChanged() {
  const printerEl = document.getElementById('cbr-printer');
  const tplEl = document.getElementById('cbr-template');
  const profileEl = document.getElementById('cbr-print-profile');
  if (!tplEl) return;
  // Una elección manual sale del perfil del canal y vuelve a detección automática.
  if (profileEl) profileEl.value = '';
  tplEl.innerHTML = _posTemplateOptions(printerEl ? printerEl.value : '', null);
  posUpdatePrintSummary();
}

function posTogglePrintOptions(force) {
  const panel = document.getElementById('cbr-print-options');
  const button = document.getElementById('cbr-print-change');
  if (!panel) return;
  const open = force !== undefined ? !!force : panel.style.display === 'none';
  panel.style.display = open ? 'block' : 'none';
  if (button) button.textContent = open ? 'Listo' : 'Cambiar';
}

function posUpdatePrintSummary() {
  const summary = document.getElementById('cbr-print-summary');
  const action = document.getElementById('cbr-print-action')?.value || 'print';
  const printer = document.getElementById('cbr-printer')?.value || '';
  const templateId = document.getElementById('cbr-template')?.value || '';
  const copies = Math.max(1, parseInt(document.getElementById('cbr-print-copies')?.value, 10) || 1);
  const template = _posSaleTemplates().find(p => p.id === templateId);
  const channel = document.getElementById('cbr-print-channel')?.value || '';
  const channelLabel = typeof PRINT_CHANNELS !== 'undefined' ? PRINT_CHANNELS[channel]?.label : '';
  if (!summary) return;
  summary.innerHTML = action === 'none'
    ? `<strong>Guardar solamente</strong><span style="color:var(--muted2)"> · no abrirá el documento</span>`
    : `<strong>Mostrar documento</strong><span style="color:var(--muted2)"> · imprimirás únicamente desde el display</span><br>
       <strong>${posEscHtml(channelLabel || printer || 'Impresora predeterminada')}</strong>
       ${channelLabel ? `<span style="color:var(--muted2)"> · ${posEscHtml(printer || 'diálogo del sistema')}</span>` : ''}
       <span style="color:var(--muted2)"> · ${posEscHtml(template?.nombre || 'Plantilla general')}${copies > 1 ? ` · ${copies} copias` : ''}</span>`;
}

async function posRenderPrintOutput(inv, isQuote) {
  const host = document.getElementById('cbr-print-output');
  if (!host) return;
  window._posPrintOutputContext = { inv, isQuote };
  const list = await _posLoadPrinters();
  if (!document.getElementById('cbr-print-output')) return;
  const category = isQuote ? 'cotizacion' : 'ticket';
  const routeCfg = typeof _getCategoryConfig === 'function'
    ? _getCategoryConfig(category) : { printer: '', template: '', copies: 1, autoPrint: false };
  const configuredPrinter = inv.printPrinterName || routeCfg.printer || DB?.settings?.printer || '';
  const configuredInfo = list.find(p => p.name === configuredPrinter);
  const configuredRuntime = configuredInfo && typeof getPrinterRuntimeState === 'function'
    ? getPrinterRuntimeState(configuredInfo) : null;
  const printerAvailable = !configuredPrinter || !!configuredInfo;
  const effectivePrinter = printerAvailable ? configuredPrinter : '';
  const compatibleIds = _posTemplatesForPrinter(effectivePrinter).map(p => p.id);
  const preferredTemplate = inv.printTemplateId || routeCfg.template || DB?.settings?.print_template || '';
  const effectiveTemplate = compatibleIds.includes(preferredTemplate)
    ? preferredTemplate : _posDefaultTemplateForPrinter(effectivePrinter);
  const action = inv.printAction || 'print';
  const copies = Math.max(1, Math.min(9, parseInt(inv.printCopies || routeCfg.copies, 10) || 1));
  const needsAttention = !!configuredPrinter &&
    (!printerAvailable || configuredRuntime?.reportedIssue);
  const effectiveProfile = inv.printProfileId || routeCfg.profileId || '';

  host.innerHTML = `
    <div class="card" style="margin-top:10px;padding:10px 12px;${needsAttention ? 'border-color:var(--amber)' : ''}">
      <div style="display:flex;align-items:center;gap:9px">
        <span style="color:${needsAttention ? 'var(--amber)' : 'var(--green)'}">${svg('print')}</span>
        <div id="cbr-print-summary" style="min-width:0;flex:1;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></div>
        <button type="button" class="btn btn-out btn-sm" id="cbr-print-change"
                onclick="posTogglePrintOptions()">${needsAttention ? 'Resolver' : 'Cambiar'}</button>
      </div>
      ${needsAttention ? `<div style="font-size:10.5px;color:var(--amber);margin:7px 0 0 27px">
        ${!printerAvailable
          ? `La impresora configurada “${posEscHtml(configuredPrinter)}” no está disponible en esta terminal.`
          : `La impresora “${posEscHtml(configuredPrinter)}” reporta: ${posEscHtml(configuredRuntime?.stateReason || 'no acepta trabajos')}.`}
      </div>` : ''}
      <div id="cbr-print-options" style="display:${needsAttention ? 'block' : 'none'};margin-top:10px;padding-top:10px;border-top:1px solid var(--line)">
        <input type="hidden" id="cbr-print-channel" value="${posEscHtml(routeCfg.channel || '')}"/>
        <input type="hidden" id="cbr-print-profile" value="${posEscHtml(effectiveProfile)}"/>
        <div class="g2">
          <div class="fg" style="margin-bottom:8px"><label class="lbl">Después de confirmar</label>
            <select class="inp" id="cbr-print-action" onchange="posUpdatePrintSummary()">
              <option value="print" ${action === 'print' ? 'selected' : ''}>Mostrar documento</option>
              <option value="none" ${action === 'none' ? 'selected' : ''}>Guardar sin abrir documento</option>
            </select>
          </div>
          <div class="fg" style="margin-bottom:8px"><label class="lbl">Impresora de documentos</label>
            <select class="inp" id="cbr-printer" onchange="posCbrPrinterChanged()">
              <option value="">Predeterminada / diálogo del sistema</option>
              ${list.map(p => `<option value="${posEscHtml(p.name)}" ${p.name === effectivePrinter ? 'selected' : ''}>
                ${posEscHtml(p.name)}${p.isDefault ? ' (predeterminada)' : ''}${typeof getPrinterRuntimeState === 'function' && getPrinterRuntimeState(p).reportedIssue ? ' · incidencia' : ''}</option>`).join('')}
            </select>
          </div>
          <div class="fg" style="margin-bottom:0"><label class="lbl">Plantilla compatible</label>
            <select class="inp" id="cbr-template" onchange="posUpdatePrintSummary()">
              ${_posTemplateOptions(effectivePrinter, effectiveTemplate)}
            </select>
          </div>
          <div class="fg" style="margin-bottom:0"><label class="lbl">Copias</label>
            <input class="inp" id="cbr-print-copies" type="number" min="1" max="9" step="1"
                   value="${copies}" oninput="posUpdatePrintSummary()"/>
          </div>
        </div>
        <div style="font-size:10.5px;color:var(--muted2);margin-top:7px">
          Las impresoras de etiquetas se administran aparte y nunca aparecen en esta lista.
        </div>
      </div>
    </div>`;
  posUpdatePrintSummary();
}

function _posCapturePrintOutput(inv) {
  if (!inv) return;
  inv.printAction = document.getElementById('cbr-print-action')?.value || inv.printAction || 'print';
  inv.printPrinterName = document.getElementById('cbr-printer')?.value || '';
  inv.printTemplateId = document.getElementById('cbr-template')?.value || inv.printTemplateId;
  inv.printCopies = Math.max(1,
    parseInt(document.getElementById('cbr-print-copies')?.value, 10) || inv.printCopies || 1);
  inv.printProfileId = document.getElementById('cbr-print-profile')?.value || '';
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('velo:printers-changed', () => {
    const context = window._posPrintOutputContext;
    if (!context?.inv || !document.getElementById('cbr-print-output')) return;
    _posCapturePrintOutput(context.inv);
    posRenderPrintOutput(context.inv, context.isQuote).catch(() => {});
  });
}

