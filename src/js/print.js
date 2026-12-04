// ══════════════════════════════════════════════
// print.js — Servicio de Impresión
//   · Tickets térmicos de ancho configurable (58/72/80/108mm y personalizados)
//   · Etiquetas mediante el controlador universal del sistema
//   · Factura A4 previsualización
//   · Reimpresión auditada
//   · Usa impresora guardada en settings
//   · Si falla impresión, NO duplica la venta
// ══════════════════════════════════════════════

// ── Utilidades de texto térmico ──────────────
const THERMAL = { cols: 42 };

const tline  = (ch = '─') => ch.repeat(THERMAL.cols);
const tlineD = ()          => '═'.repeat(THERMAL.cols);

function tCenter(text, cols = THERMAL.cols) {
  const t   = String(text || '');
  const pad = Math.max(0, Math.floor((cols - t.length) / 2));
  return ' '.repeat(pad) + t;
}

function tRow(left, right, cols = THERMAL.cols) {
  const r    = String(right || '');
  const l    = String(left  || '');
  const maxL = cols - r.length - 1;
  const lTrunc = l.length > maxL ? l.slice(0, maxL - 1) + '.' : l;
  const gap    = cols - lTrunc.length - r.length;
  return lTrunc + ' '.repeat(Math.max(1, gap)) + r;
}

function _escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function _ensureUtf8HTML(html) {
  const source = String(html || '');
  if (/<meta\s+[^>]*charset=/i.test(source)) return source;
  if (/<head[^>]*>/i.test(source)) {
    return source.replace(/<head([^>]*)>/i, '<head$1><meta charset="UTF-8"/>');
  }
  return `<meta charset="UTF-8"/>${source}`;
}

// ── Encabezado de logo(s) para documentos ─────
// Renderiza 1 o 2 logos con un layout seguro y compartido por TODOS los
// documentos imprimibles (tickets térmicos, facturas carta, conduces, etc.).
//
//  · 1 logo  → mismo tamaño/posición que antes (perW = maxW).
//  · 2 logos → fila con gap, object-fit:contain, sin deformar, sin montarse.
//              En térmica (o split:true) cada logo se limita a la mitad del
//              ancho para no salirse del área imprimible. En documentos carta
//              cada logo conserva su tamaño natural (hay ancho de sobra).
//
// opts: { unit:'px'|'mm', maxH, maxW, filter, align:'center'|'left'|'right',
//         marginBottom, split, br }
// Devuelve '' si no hay ningún logo.
function buildLogoHeader(logo1, logo2, opts = {}) {
  const unit         = opts.unit || 'px';
  // Escala opcional (Tamaño del logo en factura): 0.6 pequeño · 1 mediano · 1.4 grande.
  const scale        = Number(opts.scale) > 0 ? Number(opts.scale) : 1;
  const maxH         = Math.round((opts.maxH != null ? opts.maxH : 60) * scale);
  const maxW         = Math.round((opts.maxW != null ? opts.maxW : 180) * scale);
  const filter       = opts.filter || '';
  const align        = opts.align  || 'center';
  const marginBottom = opts.marginBottom || 0;
  const br           = !!opts.br;

  const l1   = (typeof logo1 === 'string' ? logo1 : '').trim();
  const l2   = (typeof logo2 === 'string' ? logo2 : '').trim();
  const list = [l1, l2].filter(Boolean);
  if (!list.length) return '';

  const two   = list.length === 2;
  // Por defecto se reparte el ancho solo en térmica (mm); en px (carta) los
  // logos conservan su tamaño natural salvo que se pida split explícito.
  const split = opts.split != null ? opts.split : (unit === 'mm');
  const gapN  = unit === 'mm' ? 2 : 10;
  const gap   = `${gapN}${unit}`;
  const perWn = (two && split) ? Math.max(1, (maxW - gapN) / 2) : maxW;
  const perW  = unit === 'mm' ? `${Number(perWn.toFixed(1))}mm` : `${Math.floor(perWn)}px`;
  const maxHs = `${maxH}${unit}`;
  const just  = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
  const filt  = filter ? `filter:${filter};` : '';
  const mb    = marginBottom ? `margin-bottom:${marginBottom}px;` : '';
  const auto  = align === 'center' ? 'margin-left:auto;margin-right:auto;' : '';

  const imgs = list.map(src =>
    `<img src="${src}" data-invoice-logo-scale="${scale}" style="max-height:${maxHs};max-width:100%;width:${perW};height:auto;object-fit:contain;${filt}"/>`
  ).join('');

  const html = `<div style="display:flex;align-items:center;justify-content:${just};` +
               `gap:${gap};max-width:100%;${auto}${mb}">${imgs}</div>`;
  return br ? html + '<br/>' : html;
}

// ── Obtener impresora guardada ────────────────
function _getSavedPrinter() {
  return (DB?.settings?.printer || CFG?.printer || '').trim();
}

function _getTicketPrinterProfile(printerName = _getSavedPrinter()) {
  if (typeof resolvePrinterProfile === 'function') {
    return resolvePrinterProfile(printerName, 'ticket');
  }
  const type = typeof detectPrinterType === 'function' ? detectPrinterType(printerName) : '80mm';
  const widthMm = type === '58mm' ? 58 : type === '72mm' ? 72 : type === '108mm' ? 108 : 80;
  return { id: `ticket_${widthMm}`, kind: type === 'carta' ? 'sheet' : 'continuous',
    widthMm, printableWidthMm: Math.max(20, widthMm - 4), dpi: 203 };
}

// ══════════════════════════════════════════════
// CONFIGURACIÓN DE IMPRESIÓN POR MÓDULO/DOCUMENTO
// ══════════════════════════════════════════════
// Categorías de documento — cada una puede tener su propia impresora,
// vista previa forzada, y (solo "ticket") impresión automática tras venta.
// Si una categoría no tiene override, cae a la impresora global guardada.
const PRINT_CATEGORIES = {
  ticket:       { label: 'Facturas y ventas',         autoPrintDefault: false, previewDefault: true,  media: 'any'   },
  cotizacion:   { label: 'Cotizaciones',               autoPrintDefault: false, previewDefault: true,  media: 'any'   },
  pago:         { label: 'Pagos y abonos',             autoPrintDefault: false, previewDefault: true,  media: 'any'   },
  nomina:       { label: 'Recibos de nómina',          autoPrintDefault: false, previewDefault: true,  media: 'any'   },
  ingreso:      { label: 'Recibos de ingreso',         autoPrintDefault: false, previewDefault: true,  media: 'any'   },
  egreso:       { label: 'Recibos de egreso',          autoPrintDefault: false, previewDefault: true,  media: 'any'   },
  conduce:      { label: 'Conduces y entregas',        autoPrintDefault: false, previewDefault: true,  media: 'any'   },
  caja:         { label: 'Caja, arqueos y cierres',    autoPrintDefault: false, previewDefault: true,  media: 'sheet' },
  inventario:   { label: 'Inventario y etiquetas de anaquel', autoPrintDefault: false, previewDefault: true, media: 'sheet' },
  compras:      { label: 'Compras y recepciones',      autoPrintDefault: false, previewDefault: true,  media: 'sheet' },
  servicio_etiqueta: { label: 'Etiquetas de servicio técnico', autoPrintDefault: false, previewDefault: true, media: 'label' },
  contabilidad: { label: 'Contabilidad',               autoPrintDefault: false, previewDefault: true,  media: 'sheet' },
  bancos:       { label: 'Bancos',                     autoPrintDefault: false, previewDefault: true,  media: 'sheet' },
  reporte:      { label: 'Reportes',                   autoPrintDefault: false, previewDefault: true,  media: 'sheet' },
};

const PRINT_CHANNELS = {
  ventas:    { label: 'Caja · ventas',       icon: 'cash',    accepts: 'document' },
  pagos:     { label: 'Caja · pagos',        icon: 'dollar',  accepts: 'document' },
  caja:      { label: 'Administración · caja', icon: 'ledger', accepts: 'document' },
  oficina:   { label: 'Oficina',             icon: 'print',   accepts: 'document' },
  almacen:   { label: 'Almacén y despacho',  icon: 'box',     accepts: 'document' },
  etiquetas: { label: 'Etiquetas',           icon: 'barcode', accepts: 'label' },
};

const _DEFAULT_PRINT_CHANNEL = {
  ticket: 'ventas',
  cotizacion: 'ventas',
  pago: 'pagos',
  nomina: 'oficina',
  ingreso: 'caja',
  // Los recibos de egreso salían por la impresora de ventas; se conserva.
  egreso: 'ventas',
  caja: 'caja',
  conduce: 'almacen',
  inventario: 'almacen',
  compras: 'almacen',
  servicio_etiqueta: 'etiquetas',
  contabilidad: 'oficina',
  bancos: 'oficina',
  reporte: 'oficina',
};

// jobType (el identificador interno de cada función de impresión) → categoría
const _JOB_TYPE_CATEGORY = {
  ticket: 'ticket', factura: 'ticket', test: 'ticket', prueba_plantilla: 'ticket',
  cotizacion: 'cotizacion', conduce: 'conduce',
  abono: 'pago', pago_proveedor: 'pago', pago_gasto_externo: 'pago',
  recibo_nomina: 'nomina',
  recibo_ingreso: 'ingreso',
  recibo_egreso: 'egreso',
  cierre: 'caja',
};
function _categoryForJobType(jobType) {
  return _JOB_TYPE_CATEGORY[jobType] || jobType || 'reporte';
}

function _getPrintConfig(settings = DB?.settings) {
  try {
    return JSON.parse(settings?.print_route_config || settings?.print_config || '{}');
  } catch { return {}; }
}

function _getPrinterBindings(settings = DB?.settings) {
  let saved = {};
  try { saved = JSON.parse(settings?.printer_channel_bindings || '{}') || {}; } catch {}
  const fallback = settings?.printer || '';
  const value = (channel, legacy) => Object.prototype.hasOwnProperty.call(saved, channel)
    ? String(saved[channel] || '').trim() : String(legacy || '').trim();
  return {
    ventas: value('ventas', fallback),
    pagos: value('pagos', fallback),
    caja: value('caja', fallback),
    oficina: value('oficina', fallback),
    almacen: value('almacen', fallback),
    etiquetas: value('etiquetas', settings?.barcode_printer || ''),
  };
}

function _getPrinterChannelProfiles(settings = DB?.settings) {
  let saved = {};
  try { saved = JSON.parse(settings?.printer_channel_profiles || '{}') || {}; } catch {}
  return saved && typeof saved === 'object' ? saved : {};
}

function _getCategoryConfig(category, settings = DB?.settings, all = _getPrintConfig(settings)) {
  const cat = all[category] || {};
  const channel = PRINT_CHANNELS[cat.channel] ? cat.channel : (_DEFAULT_PRINT_CHANNEL[category] || 'oficina');
  const bindings = _getPrinterBindings(settings);
  const profiles = _getPrinterChannelProfiles(settings);
  const hasExplicitProfile = Object.prototype.hasOwnProperty.call(profiles, channel);
  let hasExplicitBinding = false;
  try {
    const rawBindings = JSON.parse(settings?.printer_channel_bindings || '{}') || {};
    hasExplicitBinding = Object.prototype.hasOwnProperty.call(rawBindings, channel);
  } catch {}
  return {
    channel,
    bindingConfigured: hasExplicitBinding,
    profileConfigured: hasExplicitProfile,
    // `cat.printer` conserva rutas creadas por versiones anteriores. Al guardar
    // desde el Centro nuevo queda reemplazada por channel + binding local.
    printer:   String(hasExplicitBinding ? bindings[channel] : (cat.printer || bindings[channel] || '')).trim(),
    template:  (cat.template || '').trim(),
    options:   cat.options && typeof cat.options === 'object' && !Array.isArray(cat.options) ? cat.options : {},
    profileId: String((hasExplicitProfile ? profiles[channel] : cat.profileId) || '').trim(),
    copies:    Math.max(1, Math.min(9, parseInt(cat.copies, 10) || 1)),
    preview: true,
    autoPrint: false,
  };
}

function _printProductCode(item) {
  const direct = item?.product_code || item?.code || item?.sku;
  if (direct) return direct;
  const prod = (DB?.products || []).find(p => p.id === item?.product_id);
  return prod?.code || '';
}

// ══════════════════════════════════════════════
// MONITOR LOCAL DE IMPRESORAS
// ══════════════════════════════════════════════
// Electron no expone un evento universal de conexión/desconexión para todas las
// marcas. VELO mantiene una fotografía local, la refresca mientras la app está
// visible y también al recuperar foco o antes de imprimir.
const PRINTER_MONITOR_INTERVAL_MS = 4000;
let _printerMonitorTimer = null;
let _printerMonitorInFlight = null;
let _printerMonitorState = {
  printers: [],
  initialized: false,
  checkedAt: 0,
  error: '',
};

function printerMonitorGetState() {
  return {
    ..._printerMonitorState,
    printers: [...(_printerMonitorState.printers || [])],
  };
}

async function printerMonitorRefresh(options = {}) {
  if (_printerMonitorInFlight) return _printerMonitorInFlight;
  const run = async () => {
    try {
      const raw = await window.api?.print?.getPrinters?.();
      const next = typeof normalizePrinterSnapshot === 'function'
        ? normalizePrinterSnapshot(raw)
        : (Array.isArray(raw) ? raw : []);
      const diff = typeof diffPrinterSnapshots === 'function'
        ? diffPrinterSnapshots(_printerMonitorState.printers, next)
        : { printers: next, added: [], removed: [], updated: [], changed: true };
      const initial = !_printerMonitorState.initialized;
      _printerMonitorState = {
        printers: diff.printers,
        initialized: true,
        checkedAt: Date.now(),
        error: '',
      };
      if (initial || diff.changed || options.forceEvent === true) {
        document.dispatchEvent(new CustomEvent('velo:printers-changed', {
          detail: {
            ...diff,
            initial,
            reason: options.reason || 'monitor',
            checkedAt: _printerMonitorState.checkedAt,
          },
        }));
      }
      return [...diff.printers];
    } catch (error) {
      _printerMonitorState.error = error?.message || String(error);
      _printerMonitorState.checkedAt = Date.now();
      document.dispatchEvent(new CustomEvent('velo:printer-monitor-error', {
        detail: { error: _printerMonitorState.error, checkedAt: _printerMonitorState.checkedAt },
      }));
      return [...(_printerMonitorState.printers || [])];
    } finally {
      _printerMonitorInFlight = null;
    }
  };
  _printerMonitorInFlight = run();
  return _printerMonitorInFlight;
}

function printerMonitorStart() {
  if (_printerMonitorTimer) return;
  printerMonitorRefresh({ reason: 'startup' });
  _printerMonitorTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      printerMonitorRefresh({ reason: 'interval' });
    }
  }, PRINTER_MONITOR_INTERVAL_MS);
}

function printerMonitorStop() {
  if (_printerMonitorTimer) clearInterval(_printerMonitorTimer);
  _printerMonitorTimer = null;
}

async function printerMonitorEnsureAvailable(printerName, maxAgeMs = 1500) {
  const name = String(printerName || '').trim();
  if (!name) return { available: true, printer: null };
  if (!_printerMonitorState.initialized ||
      (Date.now() - _printerMonitorState.checkedAt) > maxAgeMs) {
    await printerMonitorRefresh({ reason: 'preflight', force: true });
  }
  if (_printerMonitorState.error) {
    return {
      available: null,
      indeterminate: true,
      printer: null,
      error: _printerMonitorState.error,
      checkedAt: _printerMonitorState.checkedAt,
    };
  }
  const printer = (_printerMonitorState.printers || []).find(item => item.name === name);
  const runtime = printer && typeof getPrinterRuntimeState === 'function'
    ? getPrinterRuntimeState(printer) : null;
  return {
    available: !!printer,
    printer: printer || null,
    runtime,
    ready: !!printer && !runtime?.reportedIssue,
    checkedAt: _printerMonitorState.checkedAt,
  };
}

window.addEventListener('focus', () => {
  printerMonitorRefresh({ reason: 'focus' });
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') printerMonitorRefresh({ reason: 'visible' });
});
window.addEventListener('beforeunload', printerMonitorStop);

// ── Guard contra impresión duplicada ──────────
// Evita reenviar el mismo documento si el usuario presiona "Imprimir"
// varias veces muy rápido mientras el trabajo anterior sigue en curso.
const _inFlightPrintKeys = new Set();

async function _printDispatch(payload) {
  payload = { ...(payload || {}), userConfirmed: true };
  const key = (payload.jobType && payload.referenceId != null)
    ? `${payload.jobType}:${payload.referenceId}` : null;
  if (key) {
    if (_inFlightPrintKeys.has(key)) {
      return Promise.resolve({ ok: false, duplicate: true, error: 'Ya hay una impresión en curso para este documento' });
    }
    _inFlightPrintKeys.add(key);
  }
  const release = () => { if (key) _inFlightPrintKeys.delete(key); };
  try {
    if (payload.printerName) {
      const check = await printerMonitorEnsureAvailable(payload.printerName);
      if (check.available === false) {
        return {
          ok: false,
          printerUnavailable: true,
          error: `La impresora “${payload.printerName}” ya no está disponible en esta terminal`,
        };
      }
      if (check.runtime?.reportedIssue) {
        return {
          ok: false,
          printerNotReady: true,
          error: `La impresora “${payload.printerName}” reporta una incidencia: ${check.runtime.stateReason || 'no acepta trabajos'}`,
        };
      }
    }
    const result = await window.api.print.html(payload);
    if (!result?.ok && !result?.cancelled && !result?.duplicate) {
      window.VeloExperience?.rememberFailure?.({
        label:'Impresión no completada',
        detail:result?.error || 'La impresora no confirmó el trabajo.',
        module:'impresion',
        retryKey:key ? `print:${key}` : '',
        payload:key ? { jobType:payload.jobType, referenceId:payload.referenceId } : null,
      });
    } else if (result?.ok && key) {
      try {
        const pending = JSON.parse(localStorage.getItem('vp_recoverable_operations_v1') || '[]')
          .find(item => item.retryKey === `print:${key}`);
        if (pending) window.VeloExperience?.resolveFailure?.(pending.id);
      } catch {}
    }
    return result;
  } catch (error) {
    window.VeloExperience?.rememberFailure?.({
      label:'Impresión interrumpida',
      detail:error?.message || 'No se pudo enviar el documento.',
      module:'impresion',
      retryKey:key ? `print:${key}` : '',
      payload:key ? { jobType:payload.jobType, referenceId:payload.referenceId } : null,
    });
    throw error;
  } finally {
    release();
  }
}

// Punto único para trabajos de etiquetas. Conserva las dimensiones exactas
// del medio, evita dobles envíos y mantiene el módulo de etiquetas desacoplado
// del transporte IPC de impresión.
function printLabelBatch({
  html, printerName = '', widthMm, heightMm, userId = null, referenceId = null
}) {
  if (!String(html || '').includes('class="vp-label"')) {
    return Promise.resolve({ ok: false, error: 'El trabajo no contiene etiquetas para imprimir' });
  }
  if (!String(printerName || '').trim()) {
    return Promise.resolve({
      ok: false,
      error: 'Selecciona una impresora de etiquetas; la impresora de documentos no se usa automáticamente',
    });
  }
  return _printDispatch({
    html,
    printerName,
    printerWidth: `${Number(widthMm)}mm`,
    printerHeight: heightMm ? `${Number(heightMm)}mm` : undefined,
    jobType: 'barcode_labels',
    referenceId: referenceId || Math.floor(Date.now() / 1000),
    userId,
    silent: true,
  });
}

// Densidad de impresión térmica (config: thermal_density). Engrosa los glifos
// para que no salgan muy claros. 'normal' no cambia nada.
function _thermalDensityCss() {
  const level = String(DB?.settings?.thermal_density || 'normal').toLowerCase();
  if (level === 'oscura' || level === 'alta') return '*{font-weight:600!important}';
  if (level === 'maxima') return '*{font-weight:700!important;-webkit-text-stroke:0.25px currentColor}';
  return '';
}
function _injectThermalDensity(html) {
  const css = _thermalDensityCss();
  if (!css || typeof html !== 'string') return html;
  const style = `<style>${css}</style>`;
  if (html.includes('</head>')) return html.replace('</head>', style + '</head>');
  if (/<body[^>]*>/.test(html)) return html.replace(/<body[^>]*>/, m => m + style);
  return style + html;
}

// Los bloques financieros y las observaciones deben quedar antes del área de
// firmas de crédito. Las plantillas insertan esa firma al final del documento;
// este helper conserva ese orden aunque printReceipt agregue información común.
function _insertBeforeCreditSignatures(html, block) {
  const marker = '<div data-credit-signatures="1"';
  const signatureAt = String(html || '').indexOf(marker);
  if (signatureAt >= 0) return html.slice(0, signatureAt) + block + html.slice(signatureAt);
  return html.includes('</body>') ? html.replace('</body>', block + '</body>') : html + block;
}

// ══════════════════════════════════════════════
// TICKET DE VENTA 80MM
// ══════════════════════════════════════════════
// Dos convenciones conviven y cada documento se imprime con la suya:
// · Vigente (charges_in_subtotal=1): el cargo adicional es una línea más. Su
//   neto ya está en el subtotal y su ITBIS en el impuesto, así que se pinta
//   entre los artículos y NO se repite como fila debajo del ITBIS.
// · Anterior (0): el subtotal excluye los cargos y se suman en su propia fila.
// Normalizar aquí, en el embudo común, cubre de una vez todas las plantillas y
// el ticket térmico.
function _printChargesAsLines(sale) {
  if (!sale || sale._chargesAsLines) return sale;
  if (Number(sale.charges_in_subtotal) !== 1) return sale;
  const charges = (Array.isArray(sale.charges) ? sale.charges : [])
    .filter(row => row && String(row.description || '').trim() && Number(row.amount) > 0);
  if (!charges.length) return sale;
  const chargeLines = charges.map(row => {
    const amount = Number(row.amount) || 0;
    const net = Number(row.net_subtotal);
    return {
      product_code: '',
      product_name: String(row.description || '').trim(),
      qty: 1,
      unit_price: amount,
      subtotal: amount,
      taxable: Number(row.taxable) === 1 ? 1 : 0,
      tax_pct: Number(row.tax_pct) || 0,
      tax_amt: Number(row.tax_amt) || 0,
      net_subtotal: Number.isFinite(net) && net > 0 ? net : amount,
      is_charge: true,
    };
  });
  return {
    ...sale,
    items: [...(Array.isArray(sale.items) ? sale.items : []), ...chargeLines],
    additional_charges_total: 0,
    _chargesAsLines: true,
  };
}

// Representación impresa del e-CF (DGII, Informe Técnico e-CF, 18.2), la misma que imprime Cloud:
// arriba a la derecha el tipo en palabras, el e-NCF y el vencimiento de la secuencia (no en consumo
// ni en nota de crédito); en las notas, el e-NCF modificado y el código en palabras; emisor con
// municipio y provincia; la «E» junto a cada línea exenta; y abajo a la izquierda el QR con el
// código de seguridad y la fecha de firma. Solo se imprime un comprobante aceptado.
const _ECF_TYPE_NAMES = {
  31: 'Factura de Crédito Fiscal Electrónica', 32: 'Factura de Consumo Electrónica',
  33: 'Nota de Débito Electrónica', 34: 'Nota de Crédito Electrónica',
  44: 'Comprobante Electrónico para Regímenes Especiales', 45: 'Comprobante Electrónico Gubernamental',
};
const _ECF_MODIFICATION_NAMES = {
  1: 'Anula el NCF modificado', 2: 'Corrige texto del comprobante fiscal modificado',
  3: 'Corrige montos del NCF modificado',
};

function _ecfPrintDocument({ ecf, url, code, signedDate, environment }) {
  let qr;
  try {
    qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
  } catch { return ''; }
  const { IdDoc, Emisor, Comprador, Totales } = ecf.Encabezado;
  const items = ecf.DetallesItems.Item;
  const reference = ecf.InformacionReferencia || null;
  const type = Number(IdDoc.TipoeCF);
  const title = _ECF_TYPE_NAMES[type] || 'Comprobante Fiscal Electrónico';
  const esc = _escHtml;
  const settings = typeof DB !== 'undefined' && DB?.settings ? DB.settings : {};
  const address = [Emisor.DireccionEmisor, settings.biz_municipio, settings.biz_provincia]
    .map(part => String(part || '').trim()).filter(Boolean).join(', ');
  const phone = String(settings.biz_phone || '').trim();
  const day = value => String(value || '').replace(/-/g, '/');
  const taxRate = { 1: 0.18, 2: 0.16 };
  const rows = items.map(row => {
    const tax = taxRate[row.IndicadorFacturacion]
      ? Math.round(Number(row.MontoItem) * taxRate[row.IndicadorFacturacion] * 100) / 100 : 0;
    return `<tr><td>${row.IndicadorFacturacion === 4 ? 'E ' : ''}${esc(row.NombreItem)}</td><td>${esc(row.CantidadItem)}</td>
      <td>${fmt(row.PrecioUnitarioItem)}</td><td>${fmt(row.DescuentoMonto || 0)}</td>
      <td>${tax ? fmt(tax) : '—'}</td><td>${fmt(row.MontoItem)}</td></tr>`;
  }).join('');
  const buyerDocument = Comprador ? String(Comprador.RNCComprador || '') : '';
  const buyer = Comprador
    ? `${esc(Comprador.RazonSocialComprador)}${buyerDocument ? ` · ${buyerDocument.length === 9 ? 'RNC' : 'Cédula'} ${esc(buyerDocument)}` : ''}`
    : 'Consumidor final';
  const expiry = IdDoc.FechaVencimientoSecuencia && ![32, 34].includes(type)
    ? `<span>Fecha de vencimiento: ${esc(day(IdDoc.FechaVencimientoSecuencia))}</span>` : '';
  const modification = reference ? `
    <span>e-NCF modificado: ${esc(reference.NCFModificado)}</span>
    <span>Fecha del e-NCF modificado: ${esc(day(reference.FechaNCFModificado))}</span>
    <span>Código de modificación: ${esc(_ECF_MODIFICATION_NAMES[reference.CodigoModificacion] || reference.CodigoModificacion)}</span>
    ${reference.RazonModificacion ? `<span>Razón: ${esc(reference.RazonModificacion)}</span>` : ''}` : '';
  const exempt = Number(Totales.MontoExento || 0);
  return `<!doctype html><html lang="es"><head><meta charset="UTF-8"><title>${esc(title)}</title>
    <style>
      body{font:11px Arial,sans-serif;margin:4mm;color:#111}
      p{margin:.3em 0} .head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
      .head .biz{flex:1} .head .doc{text-align:right;display:flex;flex-direction:column;gap:2px;max-width:55%}
      .doc b{font-size:13px}
      table{width:100%;border-collapse:collapse;margin:8px 0} th,td{padding:3px;border-bottom:1px solid #ddd;text-align:right}
      th:first-child,td:first-child{text-align:left;overflow-wrap:anywhere}
      .totals{margin-left:auto;width:55%} .totals div{display:flex;justify-content:space-between;padding:1px 0}
      footer{margin-top:10px;break-inside:avoid;display:flex;gap:10px;align-items:flex-end}
      footer figure{margin:0;display:flex;flex-direction:column;gap:2px;font-size:10px} tr{break-inside:avoid}
    </style></head><body>
    ${environment === 'test' ? '<p><strong>PRUEBA · SIN VALOR FISCAL</strong></p>' : ''}
    <div class="head">
      <div class="biz"><p><strong>${esc(Emisor.RazonSocialEmisor)}</strong></p>
        <p>RNC ${esc(Emisor.RNCEmisor)}</p>${address ? `<p>${esc(address)}</p>` : ''}${phone ? `<p>Tel. ${esc(phone)}</p>` : ''}</div>
      <div class="doc"><b>${esc(title)}</b><span>e-NCF: ${esc(IdDoc.eNCF)}</span>${expiry}${modification}
        <span>Fecha de emisión: ${esc(day(Emisor.FechaEmision))}</span></div>
    </div>
    <p>${reference ? 'Cliente' : 'Comprador'}: ${buyer}</p>
    <p>Pago ${IdDoc.TipoPago === 2 ? `a crédito · Vence ${esc(day(IdDoc.FechaLimitePago))}` : 'al contado'}</p>
    <table><thead><tr><th>Descripción</th><th>Cant.</th><th>Precio</th><th>Desc.</th><th>ITBIS</th><th>Valor</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <div class="totals">
      <div><span>Subtotal gravado</span><span>${fmt(Totales.MontoGravadoTotal || 0)}</span></div>
      ${exempt > 0 ? `<div><span>Subtotal exento</span><span>${fmt(exempt)}</span></div>` : ''}
      ${Totales.TotalITBIS !== undefined ? `<div><span>ITBIS</span><span>${fmt(Totales.TotalITBIS)}</span></div>` : ''}
      <div><strong>Total</strong><strong>${fmt(Totales.MontoTotal)}</strong></div>
    </div>
    <footer><figure>${qr.createSvgTag({ cellSize: 2, margin: 4, alt: 'Verificar e-CF en la DGII' })}
      <span>Código de seguridad: ${esc(code)}</span><span>Fecha de firma digital: ${esc(signedDate)}</span></figure></footer>
    </body></html>`;
}

function _ecfPrintGuard(status, url, code, signedDate) {
  return ['Aceptado', 'Aceptado Condicional'].includes(status) &&
    /^https:\/\/(ecf|fc)\.dgii\.gov\.do\//i.test(String(url || '')) &&
    /^[A-Za-z0-9+/]{6}$/.test(String(code || '')) && !!signedDate && typeof qrcode === 'function';
}

function _printEcfRepresentation(sale) {
  if (sale.adjusted_copy || !_ecfPrintGuard(sale.ecf_status, sale.ecf_qr, sale.ecf_security_code, sale.ecf_signed_date)) return '';
  let ecf;
  try {
    ecf = JSON.parse(sale.ecf_print_payload).ECF;
    if (ecf.Encabezado.IdDoc.eNCF !== sale.ncf) return '';
  } catch { return ''; }
  return _ecfPrintDocument({
    ecf, url: String(sale.ecf_qr), code: String(sale.ecf_security_code),
    signedDate: sale.ecf_signed_date, environment: sale.ecf_environment,
  });
}

// La nota de crédito (devolución o nota de crédito) y la de débito electrónicas se imprimen con
// el mismo formato; el documento local lleva el e-NCF de la nota.
function _printEcfNoteRepresentation(sale) {
  if (!_ecfPrintGuard(sale.ecf_note_status, sale.ecf_note_qr, sale.ecf_note_security_code, sale.ecf_note_signed_date)) return '';
  let ecf;
  try {
    ecf = JSON.parse(sale.ecf_note_payload).ECF;
    if (ecf.Encabezado.IdDoc.eNCF !== sale.ncf) return '';
  } catch { return ''; }
  return _ecfPrintDocument({
    ecf, url: String(sale.ecf_note_qr), code: String(sale.ecf_note_security_code),
    signedDate: sale.ecf_note_signed_date, environment: sale.ecf_note_environment,
  });
}

function printReceipt(sale, isReprint = false) {
  if (!sale) return;
  const electronic = Boolean(sale.ecf_environment || sale.ecf_note_environment);
  if (electronic) {
    const html = sale.ecf_note_environment ? _printEcfNoteRepresentation(sale) : _printEcfRepresentation(sale);
    if (html) {
      if (!sale.print_html_only) _openPrintWindow(html, 'ticket', sale.id, isReprint, {
        printerName: sale.print_printer_name || '',
        profileId: sale.print_profile_id || '',
        templateId: sale.print_template_id || '',
        defaultSheet: true,
        copies: sale.print_copies || 1,
        preview: sale.print_preview,
      });
      return html;
    }
    sale = { ...sale, ncf: '' };
  }
  sale = _printChargesAsLines(sale);

  // ── Usar sistema de plantillas si está configurado ──
  const jobType = sale.type === 'cotizacion'
    ? 'cotizacion'
    : sale.type === 'abono'
      ? 'abono'
      : 'ticket';
  const routeConfig = _getCategoryConfig(_categoryForJobType(jobType));
  let templateId = sale.print_template_id || routeConfig.template || DB?.settings?.print_template;
  let plantilla = templateId ? getPlantilla(templateId) : null;
  if (electronic && !plantilla) {
    templateId = 'termica_80_clasica';
    plantilla = getPlantilla(templateId);
  }

  if (plantilla) {
    // Usar plantilla seleccionada
    const cfg = {
      biz_name:    DB?.settings?.biz_name    || CFG?.biz    || 'Mi Negocio',
      biz_rnc:     DB?.settings?.biz_rnc     || CFG?.rnc    || '',
      biz_addr:    DB?.settings?.biz_addr    || CFG?.addr   || '',
      biz_phone:   DB?.settings?.biz_phone   || CFG?.phone  || '',
      biz_email:   DB?.settings?.biz_email   || '',
      biz_web:     DB?.settings?.biz_web     || '',
      biz_logo:    DB?.settings?.biz_logo    || CFG?.biz_logo || '',
      biz_logo_2:  DB?.settings?.biz_logo_2  || CFG?.biz_logo_2 || '',
      logo_size:   DB?.settings?.logo_size   || 'mediano',
      invoice_logo_scale_pct: DB?.settings?.invoice_logo_scale_pct || '',
      invoice_header_mode: DB?.settings?.invoice_header_mode || 'both',
      thermal_font_family: DB?.settings?.thermal_font_family || 'courier',
      factura_font_size: DB?.settings?.factura_font_size || 'mediano',
      factura_font_weight: DB?.settings?.factura_font_weight || 'normal',
      factura_autoajuste: DB?.settings?.factura_autoajuste ?? '1',
      factura_autoajuste_min: DB?.settings?.factura_autoajuste_min || '',
      // Firma promocional VELO POS (QR + texto). enabled por defecto salvo '0'.
      invoice_branding_enabled: DB?.settings?.invoice_branding_enabled ?? '1',
      invoice_branding_url:     DB?.settings?.invoice_branding_url  || 'https://wa.link/39cwoi',
      invoice_branding_text:    DB?.settings?.invoice_branding_text || 'Sistema de facturación impulsado por VELO POS',
      invoice_branding_cta:     DB?.settings?.invoice_branding_cta  || 'Solicita tu demostración',
      invoice_branding_phone:   DB?.settings?.invoice_branding_phone   || '',
      invoice_branding_mobile:  DB?.settings?.invoice_branding_mobile  || '',
      invoice_branding_contact: DB?.settings?.invoice_branding_contact || 'none',
      receipt_msg: DB?.settings?.receipt_msg || '¡Gracias por su compra!',
      invoice_notes: DB?.settings?.invoice_notes || '',
      // Datos bancarios del negocio (fallback si no hay cuentas registradas)
      biz_bank_name:    DB?.settings?.biz_bank_name    || '',
      biz_bank_account: DB?.settings?.biz_bank_account || '',
      biz_bank_holder:  DB?.settings?.biz_bank_holder  || '',
      biz_bank_iban:    DB?.settings?.biz_bank_iban    || '',
      // Cuentas registradas (Bancos y Cuentas) — fuente preferida para la factura:
      // transferencia → la cuenta que recibió el pago; crédito → todas, para que
      // el cliente sepa a dónde transferir. Solo banco/tarjeta activas.
      bank_accounts: (DB?.financialAccounts || []).filter(a =>
        a.is_active !== false && (a.type === 'banco' || a.type === 'tarjeta')),
      // '0' oculta la columna "Código" de artículos SOLO en la impresión
      print_item_code:  DB?.settings?.print_item_code  || '1',
    };

    const saleForPlant = {
      ...sale,
      isReprint,
      // Tipo de documento — crítico para comportamiento de plantilla
      type:          sale.type || 'recibo',
      date:          sale.date || today(),
      time:          sale.time || nowt(),
      customer_name: sale.customer_name || sale.clientName || 'Consumidor Final',
      customer_rnc:  sale.customer_rnc  || sale.clientCedula || '',
      customer_id:      sale.customer_id      || sale.clientId || null,
      customer_address: sale.customer_address || sale.cust_addr || '',
      customer_phone:   sale.customer_phone   || '',
      customer_phone_type: sale.customer_phone_type || 'telefono',
      customer_email:   sale.customer_email   || '',
      customer_type:    sale.customer_type    || 'person',
      customer_trade_name: sale.customer_trade_name || '',
      customer_contact_id: sale.customer_contact_id || null,
      customer_contact_name: sale.customer_contact_name || '',
      customer_contact_document: sale.customer_contact_document || '',
      customer_contact_role: sale.customer_contact_role || '',
      customer_contact_phone: sale.customer_contact_phone || '',
      customer_contact_email: sale.customer_contact_email || '',
      customer_branch_id: sale.customer_branch_id || null,
      customer_branch_name: sale.customer_branch_name || '',
      customer_branch_code: sale.customer_branch_code || '',
      customer_branch_address: sale.customer_branch_address || '',
      customer_branch_phone: sale.customer_branch_phone || '',
      due_date:         sale.due_date || null,
      applied_invoice:  sale.applied_invoice || null,
      financial_account_id: sale.financial_account_id || null,
      cajero:        sale.cajero || user?.name || '',
      salesperson_id:   sale.salesperson_id || null,
      salesperson_name: sale.salesperson_name || '',
      salesperson_code: sale.salesperson_code || '',
	      items: (sale.items || []).map(i => ({
	        product_code: _printProductCode(i),
	        product_name: i.product_name || i.name || '',
	        qty:          i.qty  || 1,
	        unit_price:   i.unit_price || i.price || 0,
	        subtotal:     i.subtotal,
	        taxable:      i.taxable,
	        tax_pct:      i.tax_pct,
	        tax_amt:      i.tax_amt,
	        net_subtotal: i.net_subtotal,
	        // Sin esto la plantilla no sabe que la línea es un regalo y el
	        // artículo sale en RD$0 sin explicación en la factura del cliente.
	        offer_is_gift:         Number(i.offer_is_gift) === 1 ? 1 : 0,
	        offer_original_amount: Number(i.offer_original_amount) || 0,
	      })),
      // Los cargos no se inyectan aquí: _printChargesAsLines ya decidió al
      // entrar a printReceipt. En la convención vigente llegan como líneas y
      // additional_charges_total viene en 0; en la anterior, cada plantilla los
      // muestra en su fila "Cargos adicionales". Inyectarlos dos veces los
      // duplicaría (línea + fila) y descuadraría el subtotal contra las líneas.
      subtotal:      sale.subtotal     || 0,
      discount_pct:  sale.discount_pct || sale.disc    || 0,
      discount_amt:  sale.discount_amt || sale.discAmt || 0,
      // Usar ?? para no pisar un tax_pct = 0 legítimo (recibos sin ITBIS).
      // Solo cae al valor por defecto cuando viene null/undefined.
      tax_pct:       sale.tax_pct ?? DB?.settings?.tax_pct ?? CFG?.itbis ?? 18,
      tax_amt:       sale.tax_amt      || sale.itbis   || 0,
      total:         sale.total        || 0,
      charges:       Array.isArray(sale.charges) ? sale.charges : [],
      additional_charges_total: sale.additional_charges_total || 0,
      charges_in_subtotal: Number(sale.charges_in_subtotal) === 1 ? 1 : 0,
      display_currency: sale.display_currency || 'DOP',
      display_exchange_rate: sale.display_exchange_rate || 1,
      display_amount: sale.display_amount || 0,
      payment_method: sale.payment_method || sale.pay || 'efectivo',
      payment_amount: sale.payment_amount ?? sale.paid_amount ?? null,
      paid_amount:    sale.paid_amount ?? sale.payment_amount ?? null,
      balance_after_payment: sale.balance_after_payment ?? sale.balance_after ?? null,
      receipt_number: sale.receipt_number || sale.last_receipt_number || sale.numero_recibo || '',
      receipt_numbers: sale.receipt_numbers || sale._recibos || '',
      transaction_number: sale.transaction_number || sale.transaction_id || sale.id || '',
      // La explicación y las referencias de una corrección pertenecen al
      // historial interno. La copia que recibe el cliente conserva solo las
      // observaciones comerciales de una factura normal.
      notes: sale.adjusted_copy ? '' : (sale.notes || ''),
      // NCF real de la venta — nunca inventar uno
      ncf:           sale.ncf || '',
      // Nota de crédito/débito: el NCF que modifica y el tipo de documento.
      modifies_ncf:    sale.modifies_ncf || '',
      correction_kind: sale.correction_kind || '',
      // Pago mixto
      mix_efec:      sale.mix_efec || 0,
      mix_card:      sale.mix_card || 0,
      // Devolución — referencia a la factura original (número real)
      original_sale_id: sale.original_sale_id || null,
      original_numero_factura:     sale.original_numero_factura,
      original_numero_factura_fmt: sale.original_numero_factura_fmt,
    };

    // Cargar estilos personalizados del superadmin para esta plantilla
    let _estilosReal = {};
    try {
      const _rawEstilos = DB?.settings?.[`template_opts_${templateId}`];
      if (_rawEstilos) _estilosReal = JSON.parse(_rawEstilos);
    } catch {}
    const _optsConEstilos = { ...plantilla.opciones, _estilos: _estilosReal };
    let html = plantilla.render(saleForPlant, cfg, _optsConEstilos);
    // Todas las plantillas configurables deben dejar explícito el adelanto y
    // el saldo financiado. carta_recibo ya lo integra dentro de sus totales.
    if (templateId !== 'carta_recibo' &&
        String(saleForPlant.payment_method || '').toLowerCase() === 'credito') {
      const paid = Number(saleForPlant.payment_amount || 0);
      const balance = Number(
        saleForPlant.balance_after_payment != null
          ? saleForPlant.balance_after_payment
          : Math.max(0, Number(saleForPlant.total || 0) - paid)
      );
      const paymentBlock = `<div style="margin:10px 0;padding:8px 10px;border:1px solid #d7dae3;border-radius:6px;font-family:Arial,sans-serif;font-size:11px">
        <div style="display:flex;justify-content:space-between;gap:12px"><span>Pago inicial recibido</span><strong>RD$${paid.toLocaleString('es-DO',{minimumFractionDigits:2,maximumFractionDigits:2})}</strong></div>
        <div style="display:flex;justify-content:space-between;gap:12px;margin-top:4px"><span>Balance a crédito</span><strong>RD$${balance.toLocaleString('es-DO',{minimumFractionDigits:2,maximumFractionDigits:2})}</strong></div>
      </div>`;
      html = _insertBeforeCreditSignatures(html, paymentBlock);
    }
    if (templateId !== 'carta_recibo' && saleForPlant.notes && !saleForPlant.adjusted_copy) {
      const noteBlock = `<div style="margin:8px 0;padding:7px 9px;border:1px solid #e5e7eb;border-radius:5px;font-family:Arial,sans-serif;font-size:10px"><strong>Notas:</strong> ${_escHtml(saleForPlant.notes)}</div>`;
      html = _insertBeforeCreditSignatures(html, noteBlock);
    }
    if ((saleForPlant.type === 'pago_gasto_externo' || saleForPlant.type === 'pago_proveedor') &&
        templateId !== 'carta_recibo') {
      const external = saleForPlant.type === 'pago_gasto_externo';
      const expenseBlock = `<div style="margin:10px 0;padding:9px 11px;border:1px solid #d7dae3;border-radius:6px;font-family:Arial,sans-serif;font-size:10px;break-inside:avoid">
        <div style="display:flex;justify-content:space-between;gap:12px"><span>Total del gasto</span><strong>${fmt(saleForPlant.expense_total || 0)}</strong></div>
        <div style="display:flex;justify-content:space-between;gap:12px;margin-top:4px"><span>Balance anterior</span><strong>${fmt(saleForPlant.balance_before || 0)}</strong></div>
        <div style="display:flex;justify-content:space-between;gap:12px;margin-top:4px"><span>Monto pagado</span><strong>${fmt(saleForPlant.payment_amount || saleForPlant.total || 0)}</strong></div>
        <div style="display:flex;justify-content:space-between;gap:12px;margin-top:4px;padding-top:4px;border-top:1px solid #d7dae3"><span>Balance pendiente</span><strong>${fmt(saleForPlant.balance_after_payment || 0)}</strong></div>
        <div style="text-align:center;color:#687080;margin-top:7px">Comprobante interno de pago${external ? ' · No sustituye comprobante fiscal' : ''}</div>
      </div>`;
      html = html.includes('</body>') ? html.replace('</body>', expenseBlock + '</body>') : html + expenseBlock;
    }
    if (saleForPlant.requires_recipient_signature) {
      const signatureBlock = `<div style="margin:34px 0 8px;text-align:center;font-family:Arial,sans-serif;font-size:10px;break-inside:avoid">
        <div style="width:72%;max-width:320px;margin:0 auto;border-top:1px solid #222;padding-top:5px">Firma de quien recibe</div>
        <strong>${_escHtml(saleForPlant.recipient_signature_name || '')}</strong>
        ${saleForPlant.recipient_signature_document ? `<div>${_escHtml(saleForPlant.recipient_signature_document)}</div>` : ''}
      </div>`;
      html = html.includes('</body>') ? html.replace('</body>', signatureBlock + '</body>') : html + signatureBlock;
    }
    // Copias en lote (Reportes → Comprobantes): quien llama arma un solo
    // documento con muchas facturas, así que aquí solo se devuelve el HTML.
    if (electronic) {
      const notice = `<p style="text-align:center;font:11px Arial">Copia interna · e-CF ${_escHtml(sale.ecf_status || 'pendiente')} · Sin valor fiscal</p>`;
      html = html.includes('</body>') ? html.replace('</body>', notice + '</body>') : html + notice;
    }
    if (sale.print_html_only) return html;
    _openPrintWindow(html, jobType, sale.id, isReprint, {
      printerName: sale.print_printer_name || '',
      profileId: sale.print_profile_id || '',
      templateId,
      copies: sale.print_copies || routeConfig.copies || 1,
      preview: sale.print_preview,
    });
    return html;
  }

  // ── Fallback: sistema clásico de líneas ──────
  const isFactura    = sale.type === 'factura';
  const isCotizacion = sale.type === 'cotizacion';
  const isDevolucion = sale.type === 'devolucion';

  const lines = [];
  lines.push(tCenter(CFG.biz));
  if (CFG.rnc) lines.push(tCenter(`RNC: ${CFG.rnc}`));
  if (CFG.addr)  lines.push(tCenter(CFG.addr));
  if (CFG.phone) lines.push(tCenter(`Tel: ${CFG.phone}`));
  lines.push(tline());

  let docLabel = '*** RECIBO DE COMPRA ***';
  if (isFactura)    docLabel = '*** FACTURA ***';
  if (isCotizacion) docLabel = '*** COTIZACIÓN ***';
  if (isDevolucion) docLabel = '*** NOTA DE CRÉDITO ***';
  if (sale.correction_kind === 'debit_note') docLabel = '*** NOTA DE DÉBITO ***';
  lines.push(tCenter(docLabel));
  if (isReprint)    lines.push(tCenter('--- REIMPRESIÓN ---'));
  // Los datos de ajuste y documentos relacionados se consultan únicamente en
  // Ventas. No se exponen en el comprobante entregado al cliente.

  lines.push(tline());
  lines.push(tRow(`No.: ${facturaLabel(sale)}`, `Fecha: ${sale.date || today()}`));
  lines.push(tRow(`Hora: ${sale.time || nowt()}`, `Cajero: ${(sale.cajero||'').split(' ')[0]}`));
  if (sale.salesperson_name) {
    lines.push(tRow('Vendedor:', `${sale.salesperson_code ? sale.salesperson_code + ' · ' : ''}${sale.salesperson_name}`.slice(0, 28)));
  }

  const cliName = sale.customer_name || sale.clientName || 'Consumidor Final';
  const cliRnc  = sale.customer_rnc  || sale.clientCedula || '';
  lines.push(tRow('Cliente:', cliName.slice(0, 28)));
  if (cliRnc) lines.push(tRow('RNC/Céd:', cliRnc));
  if (sale.customer_phone) {
    const phoneLabel = sale.customer_phone_type === 'celular' ? 'Celular:'
      : sale.customer_phone_type === 'flota' ? 'Flota:' : 'Teléfono:';
    lines.push(tRow(phoneLabel, String(sale.customer_phone).slice(0, 24)));
  }
  if (sale.customer_contact_name) lines.push(tRow('Solicitado por:', String(sale.customer_contact_name).slice(0, 26)));
  if (sale.customer_branch_name) lines.push(tRow('Entregar en:', String(sale.customer_branch_name).slice(0, 26)));

  lines.push(tline());
  lines.push(tRow('DESCRIPCIÓN', 'TOTAL'));
  lines.push(tline('-'));

  const items = sale.items || [];
  items.forEach(item => {
    const name  = item.product_name || item.name || '';
    const price = item.unit_price   || item.price || 0;
    const qty   = item.qty || 1;
    const trunc = name.length > THERMAL.cols - 2
      ? name.slice(0, THERMAL.cols - 5) + '...' : name;
    lines.push(trunc);
    lines.push(tRow(`  ${qty} x ${fmt(price)}`, fmt(qty * price)));
  });

  lines.push(tline());
  const subtotal = sale.subtotal   || 0;
  const discAmt  = sale.discount_amt || sale.discAmt || 0;
  // Un descuento en RD$ guarda el porcentaje exacto; se muestra con 2 decimales.
  const discPct  = Math.round(Number(sale.discount_pct || sale.disc || 0) * 100) / 100;
  const itbis    = sale.tax_amt    || sale.itbis     || 0;
  const total    = sale.total      || 0;

    lines.push(tRow('Subtotal sin ITBIS:', fmt(subtotal)));
  if (discPct > 0) lines.push(tRow(`Descuento (${discPct}%):`, `-${fmt(discAmt)}`));
  if ((isFactura || isDevolucion) && itbis > 0) lines.push(tRow(`ITBIS (${sale.tax_pct ?? CFG?.itbis ?? 18}%):`, fmt(itbis)));
  if (Number(sale.additional_charges_total || 0) > 0) {
    lines.push(tRow('Cargos adicionales:', fmt(sale.additional_charges_total)));
  }
  lines.push(tlineD());
  lines.push(tRow('TOTAL:', fmt(total)));
  if (String(sale.display_currency || '').toUpperCase() === 'USD' &&
      Number(sale.display_exchange_rate) > 0) {
    const usd = Number(sale.display_amount || (total / Number(sale.display_exchange_rate)));
    lines.push(tRow('Equivalente USD:', `US$${usd.toFixed(2)}`));
  }
  lines.push(tlineD());
  lines.push('');

  const metodo = (sale.payment_method || sale.pay || 'efectivo').toUpperCase();
  if (metodo === 'MIXTO') {
    lines.push(tRow('Método:', 'PAGO MIXTO'));
    if (sale.mix_efec > 0) lines.push(tRow('  Efectivo:', fmt(sale.mix_efec)));
    if (sale.mix_card > 0) lines.push(tRow('  Tarjeta/Trans.:', fmt(sale.mix_card)));
  } else {
    const cardBrand = String(sale.card_brand || '').trim();
    const cardLast4 = String(sale.card_last4 || '').replace(/\D/g, '').slice(-4);
    const methodText = metodo === 'TARJETA'
      ? `TARJETA${cardBrand ? ' ' + cardBrand.toUpperCase() : ''}`
      : metodo;
    lines.push(tRow('Método de pago:', methodText));
    if (metodo === 'TARJETA' && cardLast4) lines.push(tRow('Últimos dígitos:', `**** ${cardLast4}`));
    if (sale.payment_reference) {
      lines.push(tRow(metodo === 'TARJETA' ? 'Autorización:' : 'Referencia:', String(sale.payment_reference)));
    }
  }

  if (String(sale.payment_currency || '').toUpperCase() === 'USD' && Number(sale.account_amount) > 0) {
    const usd = `US$${Number(sale.account_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    lines.push(tRow('Pagado en USD:', usd));
    lines.push(tRow('Tasa USD:', `RD$${Number(sale.exchange_rate || 0).toFixed(2)}`));
    lines.push(tRow('Base factura:', fmt(total)));
  }
  if (sale.notes && !sale.adjusted_copy) {
    lines.push('');
    lines.push('NOTA:');
    String(sale.notes).match(new RegExp(`.{1,${Math.max(12, THERMAL.cols - 2)}}`, 'g'))
      ?.forEach(line => lines.push(line));
  }

  if (isFactura && !isDevolucion && sale.ncf && sale.ncf.trim()) {
    // Usar el NCF real guardado en la venta — nunca fabricar uno.
    // El NCF real se asigna y registra en ncf_log al crear la venta;
    // si no está guardado, no se imprime ninguno.
    lines.push('');
    lines.push(tCenter('Documento con validez fiscal'));
    lines.push(tCenter(`NCF: ${sale.ncf}`));
    if (sale.correction_kind === 'debit_note' && sale.modifies_ncf) {
      lines.push(tCenter(`Modifica NCF: ${sale.modifies_ncf}`));
    }
  }

  if (isDevolucion) {
    if (sale.correction_kind === 'monetary_credit') {
      lines.push(tCenter('AJUSTE MONETARIO — SIN DEVOLUCIÓN DE PRODUCTOS'));
    }
    // Nota de crédito fiscal: si la devolución tiene un B04 asignado, imprimirlo
    // junto con el NCF de la factura que modifica (requisito DGII). Nunca fabricar
    // uno: solo se imprime el B04 realmente guardado en la devolución.
    if (sale.ncf && String(sale.ncf).trim()) {
      lines.push('');
      lines.push(tCenter('NOTA DE CRÉDITO — validez fiscal'));
      lines.push(tCenter(`NCF: ${sale.ncf}`));
      const modNcf = sale.modifies_ncf || sale.original_ncf || '';
      if (modNcf) lines.push(tCenter(`Modifica NCF: ${modNcf}`));
    }
    if (sale.original_sale_id) {
      lines.push('');
      lines.push(tCenter(`Ref. venta original: ${facturaLabelOriginal(sale)}`));
    }
  }

  if (isFactura && String(sale.payment_method || sale.pay || '').toLowerCase() === 'credito') {
    const cashierName = String(sale.cajero || user?.name || '—');
    const customerName = String(sale.customer_name || sale.clientName || 'Consumidor Final');
    lines.push('');
    lines.push(tCenter('____________________________'));
    lines.push(tCenter('Entregado por'));
    lines.push(tCenter(cashierName.slice(0, THERMAL.cols)));
    lines.push('');
    lines.push(tCenter('____________________________'));
    lines.push(tCenter('Recibido por'));
    lines.push(tCenter(customerName.slice(0, THERMAL.cols)));
  }

  lines.push('');
  lines.push(tCenter(DB?.settings?.receipt_msg || CFG?.receipt_msg || '¡Gracias por su compra!'));
  lines.push(tCenter('Conserve su comprobante'));
  lines.push(tline());
  lines.push('');
  lines.push('');

  // Se pasa `sale` para que el fallback clásico (sin plantilla) también lleve la
  // firma promocional, gateada por el MISMO criterio que el path de plantillas.
  return _sendToPrinter(lines, 'ticket', sale.id, isReprint, sale);
}

// ══════════════════════════════════════════════
// CONDUCE 80MM (nota de entrega, SIN precios)
// ──────────────────────────────────────────────
// Misma información que la factura pero solo descripción y cantidades —
// nunca precios ni totales. Se imprime opcionalmente después de la factura
// cuando el usuario marca la casilla en el modal de cobro. Documento sin
// valor fiscal; referencia el NCF de la factura si existe.
// ══════════════════════════════════════════════
function printConduce(sale) {
  if (!sale) return;

  const lines = [];
  lines.push(tCenter(CFG.biz));
  if (CFG.rnc)   lines.push(tCenter(`RNC: ${CFG.rnc}`));
  if (CFG.addr)  lines.push(tCenter(CFG.addr));
  if (CFG.phone) lines.push(tCenter(`Tel: ${CFG.phone}`));
  lines.push(tline());

  lines.push(tCenter('*** CONDUCE ***'));
  lines.push(tCenter('(Documento sin valor fiscal)'));
  lines.push(tline());

  lines.push(tRow(`No.: ${facturaLabel(sale)}`, `Fecha: ${sale.date || today()}`));
  lines.push(tRow(`Hora: ${sale.time || nowt()}`, `Cajero: ${(sale.cajero || '').split(' ')[0]}`));

  const cliName = sale.customer_name || sale.clientName || 'Consumidor Final';
  const cliRnc  = sale.customer_rnc  || sale.clientCedula || '';
  lines.push(tRow('Cliente:', cliName.slice(0, 28)));
  if (cliRnc) lines.push(tRow('RNC/Céd:', cliRnc));
  if (sale.customer_contact_name) lines.push(tRow('Solicitado por:', String(sale.customer_contact_name).slice(0, 26)));
  if (sale.customer_branch_name) lines.push(tRow('Entregar en:', String(sale.customer_branch_name).slice(0, 26)));
  // Enlaza el conduce con la factura fiscal, si tiene NCF.
  if (sale.ncf && String(sale.ncf).trim()) lines.push(tRow('Ref. NCF:', String(sale.ncf).trim()));

  lines.push(tline());
  lines.push(tRow('CANT', 'DESCRIPCIÓN'));
  lines.push(tline('-'));

  const items = sale.items || [];
  items.forEach(item => {
    const name = item.product_name || item.name || '';
    const qty  = item.qty || 1;
    const qtyStr  = String(qty);
    const maxName = THERMAL.cols - qtyStr.length - 4;   // "N x  " prefijo
    const nm = name.length > maxName ? name.slice(0, maxName - 1) + '…' : name;
    lines.push(`${qtyStr} x  ${nm}`);   // SIN precios — solo cantidad y descripción
  });

  lines.push(tline());
  const totalUnid = items.reduce((a, i) => a + (i.qty || 1), 0);
  lines.push(tRow('Total de artículos:', String(totalUnid)));
  const charges = (sale.charges || []).filter(row => row.description && Number(row.amount) > 0);
  if (charges.length) {
    lines.push(tline('-'));
    charges.forEach(row => lines.push(tRow(String(row.description).slice(0, 24), fmt(Number(row.amount) || 0))));
    lines.push(tRow('Total cargos:', fmt(charges.reduce((sum, row) => sum + Number(row.amount || 0), 0))));
  }
  lines.push('');
  lines.push('');
  lines.push(tCenter('___________________________'));
  lines.push(tCenter('Recibí conforme'));
  lines.push('');
  lines.push(tCenter('Entregado por / Firma'));
  lines.push(tline());
  lines.push('');
  lines.push('');

  _sendToPrinter(lines, 'conduce', sale.id, false);
}

// ══════════════════════════════════════════════
// CONDUCE FORMAL — documento de entrega (del módulo de Conduces)
// ──────────────────────────────────────────────
// Documento profesional para firmar en la entrega. NO fiscal: sin NCF, sin
// ITBIS, sin total a pagar, sin forma de pago, sin balance. Lleva la leyenda
// obligatoria "NO VÁLIDO COMO FACTURA". Precios de referencia: solo si
// conduce_show_prices='1' (apagado por defecto). Pasa por _openPrintWindow,
// así respeta la impresora configurada y la intercepción de "Guardar PDF".
// ══════════════════════════════════════════════
function printConduceDoc(dn) {
  if (!dn) return;
  const s = (typeof DB !== 'undefined' && DB.settings) || {};
  const biz   = s.biz_name || (typeof CFG !== 'undefined' && CFG.biz)   || 'Mi Negocio';
  const rnc   = s.biz_rnc  || (typeof CFG !== 'undefined' && CFG.rnc)   || '';
  const addr  = s.biz_addr || (typeof CFG !== 'undefined' && CFG.addr)  || '';
  const phone = s.biz_phone|| (typeof CFG !== 'undefined' && CFG.phone) || '';
  const logo  = s.biz_logo || '';
  const logo2 = s.biz_logo_2 || '';
  const showPrices = s.conduce_show_prices === '1';
  const esc = _escHtml;

  const itemsRows = (dn.items || []).map((it, i) => `
    <tr>
      <td style="text-align:center">${i + 1}</td>
      <td class="mono">${esc(it.sku || '')}</td>
      <td>${esc(it.description || '')}${it.notes ? `<div class="obs">${esc(it.notes)}</div>` : ''}</td>
      <td style="text-align:center">${it.requested_qty}${(it.delivered_qty && it.delivered_qty !== it.requested_qty) ? ` <span class="obs">(entreg. ${it.delivered_qty})</span>` : ''}</td>
      <td style="text-align:center">${esc(it.unit || 'und')}</td>
      ${showPrices ? `<td style="text-align:right">—</td>` : ''}
    </tr>`).join('');
  const charges = (dn.charges || []).filter(row => row.description && Number(row.amount) > 0);
  const chargesTotal = charges.reduce((sum, row) => sum + Number(row.amount || 0), 0);

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<title>Conduce ${esc(dn.number || '')}</title>
<style>
  @page { size: letter; margin: 12mm; }
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color:#111; font-size:12px; }
  .head { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:2px solid #111; padding-bottom:8px; margin-bottom:10px; }
  .biz { font-size:17px; font-weight:800; }
  .muted { color:#555; font-size:11px; }
  .mono { font-family:'Courier New',monospace; font-size:11px; }
  .doc-title { text-align:right; }
  .doc-title .t { font-size:16px; font-weight:800; letter-spacing:.5px; }
  .doc-title .n { font-size:14px; font-weight:700; }
  .legend { background:#fff7ed; border:1.5px solid #f59e0b; color:#92400e; text-align:center;
            font-weight:800; font-size:12px; padding:7px; border-radius:6px; margin-bottom:12px; letter-spacing:.3px; }
  .grid { display:grid; grid-template-columns:1fr 1fr; gap:4px 18px; margin-bottom:12px; font-size:12px; }
  .grid .k { color:#555; }
  .grid .row { display:flex; gap:6px; }
  .grid .row b { min-width:auto; }
  table.items { width:100%; border-collapse:collapse; margin-bottom:8px; }
  table.items th { background:#f3f4f6; text-align:left; padding:6px 8px; font-size:11px; border-bottom:1px solid #d1d5db; }
  table.items td { padding:6px 8px; border-bottom:1px solid #eee; vertical-align:top; }
  .obs { color:#777; font-size:10px; }
  .notes { min-height:54px; border:1px solid #d1d5db; border-radius:5px; padding:7px 9px; margin:0 0 16px; }
  .charges { margin:4px 0 12px auto; width:52%; border:1px solid #d1d5db; border-radius:5px; padding:6px 9px; }
  .charge-row { display:flex; justify-content:space-between; gap:12px; padding:3px 0; }
  .charge-total { border-top:1px solid #d1d5db; margin-top:3px; padding-top:5px; font-weight:800; }
  .notes .k { color:#555; font-size:11px; }
  .notes .text { margin-top:5px; font-size:11px; font-weight:600; line-height:1.35; white-space:pre-wrap; }
  .signs { display:flex; gap:40px; margin-top:28px; }
  .sign { flex:1; text-align:center; }
  .sign .line { border-top:1px solid #111; margin-top:26px; padding-top:5px; font-size:11px; color:#333; }
  .received-document { display:flex; justify-content:center; align-items:flex-end; gap:7px; margin-top:32px; font-size:11px; color:#333; }
  .received-document .document-line { flex:0 0 150px; min-height:17px; border-bottom:1px solid #111; padding:0 4px 2px; }
  .foot { margin-top:18px; text-align:center; color:#888; font-size:10px; }
</style></head>
<body>
  <div class="head">
    <div style="display:flex; gap:10px; align-items:flex-start">
      ${buildLogoHeader(logo, logo2, { unit:'px', maxW:70, maxH:60, align:'left' })}
      <div>
        <div class="biz">${esc(biz)}</div>
        ${rnc ? `<div class="muted">RNC: ${esc(rnc)}</div>` : ''}
        ${addr ? `<div class="muted">${esc(addr)}</div>` : ''}
        ${phone ? `<div class="muted">Tel: ${esc(phone)}</div>` : ''}
      </div>
    </div>
    <div class="doc-title">
      <div class="t">CONDUCE</div>
      <div class="muted">NOTA DE ENTREGA</div>
      <div class="n">${esc(dn.number || '')}</div>
      <div class="muted">${esc(dn.issue_date || '')}</div>
    </div>
  </div>

  <div class="legend">CONDUCE / NOTA DE ENTREGA — NO VÁLIDO COMO FACTURA. ESTE DOCUMENTO NO TIENE VALOR FISCAL.</div>

  <div class="grid">
    <div class="row"><span class="k">Cliente:</span> <b>${esc(dn.customer_name || 'Consumidor Final')}</b></div>
    ${dn.customer_rnc ? `<div class="row"><span class="k">RNC/Céd.:</span> <b>${esc(dn.customer_rnc)}</b></div>` : '<div></div>'}
    ${dn.customer_contact_name ? `<div class="row"><span class="k">Representante:</span> <b>${esc(dn.customer_contact_name)}${dn.customer_contact_role ? ` · ${esc(dn.customer_contact_role)}` : ''}</b></div>` : '<div></div>'}
    ${dn.customer_branch_name ? `<div class="row"><span class="k">Entregar en:</span> <b>${esc(dn.customer_branch_name)}${dn.customer_branch_code ? ` (Est. ${esc(dn.customer_branch_code)})` : ''}</b></div>` : ''}
    ${dn.delivery_address ? `<div class="row" style="grid-column:1/3"><span class="k">Dirección de entrega:</span> <b>${esc(dn.delivery_address)}</b></div>` : ''}
    ${dn.driver_name ? `<div class="row"><span class="k">Chofer:</span> <b>${esc(dn.driver_name)}</b></div>` : ''}
    ${dn.vehicle_plate ? `<div class="row"><span class="k">Vehículo:</span> <b>${esc(dn.vehicle_plate)}</b></div>` : ''}
  </div>

  <table class="items">
    <thead><tr>
      <th style="width:28px">#</th><th style="width:90px">Código</th><th>Descripción</th>
      <th style="width:70px;text-align:center">Cantidad</th><th style="width:56px;text-align:center">Unidad</th>
      ${showPrices ? '<th style="width:80px;text-align:right">Ref.</th>' : ''}
    </tr></thead>
    <tbody>${itemsRows || `<tr><td colspan="${showPrices ? 6 : 5}" style="text-align:center;color:#888;padding:16px">Sin artículos</td></tr>`}</tbody>
  </table>

  ${charges.length ? `<div class="charges">
    <div class="muted" style="font-weight:700;margin-bottom:3px">Cargos adicionales</div>
    ${charges.map(row => `<div class="charge-row"><span>${esc(row.description)}</span><strong>${fmt(Number(row.amount) || 0)}</strong></div>`).join('')}
    <div class="charge-row charge-total"><span>Total cargos</span><span>${fmt(chargesTotal)}</span></div>
  </div>` : ''}

  <div class="notes">
    <div class="k">Observaciones:</div>
    <div class="text">${esc(dn.notes || '')}</div>
  </div>

  <div class="signs">
    <div class="sign"><div class="line">Entregado por</div></div>
    <div class="sign">
      <div class="line">Recibido por${dn.received_by_name ? ': ' + esc(dn.received_by_name) : ''}</div>
      <div class="received-document"><span>Cédula:</span><span class="document-line">${esc(dn.received_by_document || '')}</span></div>
    </div>
  </div>

  <div class="foot">Documento de entrega — sin valor fiscal · Generado por ${esc(biz)}</div>
</body></html>`;

  _openPrintWindow(html, 'conduce', dn.id, false);
}

// ══════════════════════════════════════════════
// RECIBO DE ABONO — usa la MISMA plantilla e impresora configuradas para las
// facturas. Solo Ventas puede cambiar la salida cuando existen varias impresoras.
// ══════════════════════════════════════════════
function printAbono({ payment, customer, cajero, isReprint = false }) {
  if (!payment || !customer) return;
  const paymentNumber = typeof reciboLabel === 'function'
    ? reciboLabel(payment)
    : String(payment.id).padStart(5, '0');
  const amount = Number(payment.amount || 0);
  const cancelled = String(payment.status || 'active').toLowerCase() === 'cancelled';
  const allocations = typeof paymentAllocationsOf === 'function'
    ? paymentAllocationsOf(payment) : [];
  const allocatedAmount = allocations.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const receiptItems = allocations.map(row => {
    const label = typeof paymentAllocationLabel === 'function'
      ? paymentAllocationLabel(row) : `#${row.sale_id}`;
    return {
      product_code: 'ABONO',
      product_name: `Abono a ${label}${row.ncf ? ` · NCF ${row.ncf}` : ''}`,
      qty: 1, unit_price: Number(row.amount || 0), subtotal: Number(row.amount || 0),
      taxable: 0, tax_pct: 0, tax_amt: 0, net_subtotal: Number(row.amount || 0),
    };
  });
  const historicalAmount = Math.max(0, Math.round((amount - allocatedAmount) * 100) / 100);
  if (historicalAmount > 0.005 || !receiptItems.length) {
    receiptItems.push({
      product_code: 'ABONO',
      product_name: 'Aplicación a saldo histórico sin factura identificada',
      qty: 1, unit_price: historicalAmount || amount, subtotal: historicalAmount || amount,
      taxable: 0, tax_pct: 0, tax_amt: 0, net_subtotal: historicalAmount || amount,
    });
  }
  return printReceipt({
    id: payment.id,
    type: 'abono',
    document_kind: payment.document_kind || 'abono',
    document_number: payment.document_number,
    document_number_fmt: payment.document_number_fmt || paymentNumber,
    receipt_number: paymentNumber,
    transaction_number: paymentNumber,
    date: (payment.created_at || today()).split('T')[0].split(' ')[0],
    customer_id: payment.customer_id || customer.id || null,
    customer_name: customer.name || payment.customer_name || '',
    customer_rnc: customer.rnc || payment.customer_rnc || '',
    customer_phone: customer.phone || payment.customer_phone || '',
    customer_contact_id: payment.customer_contact_id || null,
    customer_contact_name: payment.customer_contact_name || '',
    customer_contact_document: payment.customer_contact_document || '',
    customer_contact_role: payment.customer_contact_role || '',
    customer_contact_phone: payment.customer_contact_phone || '',
    cajero: cajero || payment.cajero || '',
    applied_invoice: payment.applied_invoice ||
      (typeof paymentInvoiceSummary === 'function' ? paymentInvoiceSummary(payment) : ''),
    payment_allocations: allocations,
    original_sale_id: payment.sale_id || null,
    items: receiptItems,
    subtotal: amount,
    tax_pct: 0,
    tax_amt: 0,
    total: amount,
    payment_method: payment.method || 'efectivo',
    payment_amount: amount,
    paid_amount: amount,
    balance_before: Number(payment.balance_before || 0),
    balance_after: Number(payment.balance_after || 0),
    balance_after_payment: Number(payment.balance_after || 0),
    status: cancelled ? 'cancelled' : 'completed',
    cancel_reason: cancelled ? (payment.void_reason || 'Abono anulado') : '',
    notes: [
      cancelled ? `ANULADO — ${payment.void_reason || 'Sin motivo registrado'}` : '',
      !cancelled && payment.replaces_payment_id
        ? `Corrige recibo ${payment.replaces_payment_document_number_fmt || '#' + payment.replaces_payment_id}`
        : '',
      payment.note && payment.note !== 'Abono' ? payment.note : '',
    ].filter(Boolean).join(' · '),
    print_template_id: DB?.settings?.print_template || '',
    print_printer_name: DB?.settings?.printer || '',
  }, isReprint);
}

// ══════════════════════════════════════════════
// RECIBO DE EGRESO (PAGO DE GASTO)
// ══════════════════════════════════════════════
// Todo pago de gasto se imprime como Recibo de egreso (diseño en caja.js). El
// formato anterior, con la plantilla de Facturas y ventas, sigue disponible
// eligiendo «Formato anterior» en el Centro de impresión.
function printPagoProveedor({ payment, expense, cajero, isReprint = false }) {
  if (!payment || !expense) return;

  const beneficiaryName = String(
    payment.beneficiary_name || expense.beneficiary_name || ''
  ).trim();
  const beneficiaryDocument = String(
    payment.beneficiary_document || expense.beneficiary_document || ''
  ).trim();
  const beneficiaryPhone = String(
    payment.beneficiary_phone || expense.beneficiary_phone || ''
  ).trim();
  const isExternal = payment.document_kind === 'pago_gasto_externo' || !!beneficiaryName;
  const prefix = isExternal ? 'RGE' : 'PPR';
  const paymentNumber = payment.document_number_fmt
    || (payment.document_number ? `${prefix}-${String(payment.document_number).padStart(6, '0')}` : '')
    || `${prefix}-${String(payment.id).padStart(6,'0')}`;
  const created = String(payment.created_at || '').replace(' ', 'T');
  const date = created ? created.slice(0, 10) : today();
  const time = created && created.length >= 16 ? created.slice(11, 16) : nowt();
  const partyName = isExternal ? beneficiaryName : String(expense.supplier_name || 'N/A');
  const partyDocument = isExternal ? beneficiaryDocument : String(expense.supplier_rnc || '');
  const ticketRoute = _getCategoryConfig('ticket');
  const amount = Number(payment.amount || 0);
  const paymentMethod = payment.method || payment.payment_method || expense.payment_method || 'efectivo';

  if (typeof cajaExpenseReceiptTemplate === 'function' && typeof printExpenseReceipt === 'function'
      && cajaExpenseReceiptTemplate() !== 'egreso_ticket_pos') {
    // created_at llega en UTC (ISO de quien imprime o datetime('now') de
    // SQLite): el recibo de egreso muestra el día local del negocio.
    const rawCreated = String(payment.created_at || '').trim();
    const stamp = rawCreated
      ? new Date(/[zZ]$|[+-]\d\d:?\d\d$/.test(rawCreated) ? rawCreated : `${rawCreated.replace(' ', 'T')}Z`)
      : new Date();
    const local = Number.isNaN(stamp.getTime()) ? new Date() : stamp;
    const pad = value => String(value).padStart(2, '0');
    return printExpenseReceipt({
      document_number_fmt: paymentNumber,
      created_at: `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())} ${pad(local.getHours())}:${pad(local.getMinutes())}`,
      paid_to_name: partyName === 'N/A' ? '' : partyName,
      paid_to_document: partyDocument,
      paid_to_phone: isExternal ? beneficiaryPhone : String(expense.supplier_phone || ''),
      method: paymentMethod,
      category_name: expense.category_name || '',
      concept: expense.description || 'Pago de gasto',
      reference: payment.reference || '',
      invoice_number: expense.invoice_number || '',
      amount,
      expense_total: Number(expense.total || amount),
      balance_after: Number(payment.balance_after || 0),
      notes: payment.notes || expense.notes || '',
      user_name: cajero || '',
      is_reprint: !!isReprint,
    });
  }

  return printReceipt({
    id: payment.id,
    type: isExternal ? 'pago_gasto_externo' : 'pago_proveedor',
    document_kind: isExternal ? 'pago_gasto_externo' : 'pago_proveedor',
    document_number: payment.document_number,
    document_number_fmt: paymentNumber,
    date,
    time,
    cajero: cajero || '',
    customer_name: partyName,
    customer_rnc: partyDocument,
    customer_phone: isExternal ? beneficiaryPhone : String(expense.supplier_phone || ''),
    items: [{
      product_code: '',
      product_name: expense.description || 'Pago de gasto',
      qty: 1,
      unit_price: amount,
      subtotal: amount,
      taxable: 0,
      tax_pct: 0,
      tax_amt: 0,
      net_subtotal: amount,
    }],
    subtotal: amount,
    tax_pct: 0,
    tax_amt: 0,
    total: amount,
    expense_total: Number(expense.total || amount),
    payment_amount: amount,
    paid_amount: amount,
    balance_before: Number(payment.balance_before || 0),
    balance_after: Number(payment.balance_after || 0),
    balance_after_payment: Number(payment.balance_after || 0),
    payment_method: paymentMethod,
    payment_reference: payment.reference || '',
    transaction_number: paymentNumber,
    notes: [expense.invoice_number ? `Factura del proveedor: ${expense.invoice_number}` : '', payment.notes || '']
      .filter(Boolean).join(' · '),
    requires_recipient_signature: isExternal,
    recipient_signature_name: beneficiaryName,
    recipient_signature_document: beneficiaryDocument,
    print_template_id: ticketRoute.template || DB?.settings?.print_template || 'termica_80_clasica',
    print_printer_name: ticketRoute.printer || DB?.settings?.printer || '',
    print_profile_id: ticketRoute.profileId || '',
    print_copies: ticketRoute.copies || 1,
    print_preview: true,
  }, isReprint);
}

// ══════════════════════════════════════════════
// CIERRE DE CAJA 80MM
// ══════════════════════════════════════════════
function printCierreCaja(data) {
  if (!data) return;

  const {
    cajero, openDate, openTime, closeTime,
    openAmount, totalEfec, totalCard, totalTrans,
    totalCred, totalAbonos, totalIngresos, totalDevolucion,
    expected, counted, diff,
    salesCount, salesTotal,
  } = data;

  const lines = [];
  lines.push(tCenter(CFG.biz));
  if (CFG.rnc) lines.push(tCenter(`RNC: ${CFG.rnc}`));
  lines.push(tline());
  lines.push(tCenter('*** CIERRE DE CAJA ***'));
  lines.push(tline());
  lines.push(tRow('Cajero:', (cajero || '').slice(0, 28)));
  lines.push(tRow('Apertura:', `${openDate || ''} ${openTime || ''}`));
  lines.push(tRow('Cierre:', `${openDate || ''} ${closeTime || nowt()}`));
  lines.push(tline());
  lines.push(tCenter('RESUMEN DE VENTAS'));
  lines.push(tline('-'));
  lines.push(tRow('Total facturas:', String(salesCount || 0)));
  lines.push(tRow('Total vendido:', fmt(salesTotal || 0)));
  lines.push('');
  lines.push(tRow('Ventas efectivo:', fmt(totalEfec || 0)));
  lines.push(tRow('Ventas tarjeta:', fmt(totalCard || 0)));
  lines.push(tRow('Ventas transferencia:', fmt(totalTrans || 0)));
  lines.push(tRow('Ventas crédito:', fmt(totalCred || 0)));
  if (totalAbonos > 0)
    lines.push(tRow('Abonos recibidos:', fmt(totalAbonos)));
  if (totalIngresos > 0)
    lines.push(tRow('Otros ingresos:', fmt(totalIngresos)));
  if (totalDevolucion > 0)
    lines.push(tRow('Devoluciones:', `-${fmt(totalDevolucion)}`));
  lines.push(tline());
  lines.push(tCenter('CUADRE DE CAJA'));
  lines.push(tline('-'));
  lines.push(tRow('Fondo inicial:', fmt(openAmount || 0)));
  lines.push(tRow('Efectivo esperado:', fmt(expected || 0)));
  lines.push(tRow('Efectivo contado:', fmt(counted || 0)));
  lines.push(tlineD());
  const diffAbs = Math.abs(diff || 0);
  const diffLabel = (diff || 0) >= 0 ? 'SOBRANTE:' : 'FALTANTE:';
  lines.push(tRow(diffLabel, fmt(diffAbs)));
  lines.push(tlineD());
  lines.push('');
  lines.push(tCenter(
    (diff || 0) === 0 ? '✓ CAJA CUADRADA'
    : (diff || 0) > 0  ? '▲ SOBRANTE EN CAJA'
                       : '▼ FALTANTE EN CAJA'
  ));
  lines.push('');
  lines.push(tCenter('Firma: _____________________'));
  lines.push(tline());
  lines.push('');
  lines.push('');

  _sendToPrinter(lines, 'cierre', null);
}

// ══════════════════════════════════════════════
// MOTOR INTERNO — ENVIAR A IMPRESORA
// ══════════════════════════════════════════════
function _sendToPrinter(lines, jobType = '', referenceId = null, isReprint = false, brandingSale = null) {
  const categoryPrinter = _getCategoryConfig(_categoryForJobType(jobType)).printer || _getSavedPrinter();
  // Si la impresora es de cartuchos/carta y no se llegó acá desde una plantilla,
  // usar plantilla carta_recibo automáticamente (el contenido de líneas no se adapta bien a carta)
  const _printerTypeCheck = typeof detectPrinterType === 'function'
    ? detectPrinterType(categoryPrinter) : 'unknown';
  if (_printerTypeCheck === 'carta' && typeof getPlantilla === 'function') {
    const _cartaPlant = getPlantilla(DB?.settings?.print_template || 'carta_recibo');
    if (_cartaPlant && _cartaPlant.tipo === 'carta') {
      // Ya hay una plantilla carta activa — no hacer nada, dejar flujo normal
      // (esta función solo se llama desde fallback clásico sin plantilla)
    }
    // No interrumpir — continuar con el HTML adaptado abajo
  }

  const logoB64  = DB?.settings?.biz_logo   || CFG?.biz_logo   || '';
  const logoB64b = DB?.settings?.biz_logo_2 || CFG?.biz_logo_2 || '';
  const headerMode = DB?.settings?.invoice_header_mode || 'both';
  const logoScale = Math.min(150, Math.max(50, Number(DB?.settings?.invoice_logo_scale_pct) || 100)) / 100;

  const logoInner = headerMode === 'name' ? '' : buildLogoHeader(logoB64, logoB64b, {
    unit: 'px', maxW: Math.round(160 * logoScale), maxH: Math.round(60 * logoScale), align: 'center', split: true,
    filter: 'grayscale(100%) contrast(150%)',
  });
  const logoHtml = logoInner
    ? `<div style="margin-bottom:6px">${logoInner}</div>`
    : '';

  const content = (jobType === 'ticket' && headerMode === 'logo' && logoInner ? lines.slice(1) : lines)
    .map(l => `<div class="ln">${_escHtml(l)}</div>`)
    .join('');

  const profile = _getTicketPrinterProfile(categoryPrinter);
  const isThermal = profile.kind !== 'sheet';
  const paperWidth = profile.widthMm || 80;
  const printableWidth = Math.min(paperWidth, profile.printableWidthMm || paperWidth - 4);

  // Firma promocional VELO POS también en el ticket clásico (sin plantilla).
  // Mismo gate que el path de plantillas (renderInvoiceBranding → _esFacturaOficial):
  // solo facturas/devoluciones/abonos, nunca cotización/conduce/reporte. Si la
  // librería o el QR fallan, devuelve '' y el ticket se imprime igual.
  let brandingHtml = '';
  if (brandingSale && typeof renderInvoiceBranding === 'function') {
    try {
      brandingHtml = renderInvoiceBranding(
        {
          invoice_branding_enabled: DB?.settings?.invoice_branding_enabled ?? '1',
          invoice_branding_url:     DB?.settings?.invoice_branding_url  || 'https://wa.link/39cwoi',
          invoice_branding_text:    DB?.settings?.invoice_branding_text || 'Sistema de facturación impulsado por VELO POS',
          invoice_branding_cta:     DB?.settings?.invoice_branding_cta  || 'Solicita tu demostración',
      invoice_branding_phone:   DB?.settings?.invoice_branding_phone   || '',
      invoice_branding_mobile:  DB?.settings?.invoice_branding_mobile  || '',
      invoice_branding_contact: DB?.settings?.invoice_branding_contact || 'none',
        },
        brandingSale,
        isThermal ? 'termica' : 'a4',
        printableWidth
      ) || '';
    } catch (_e) { brandingHtml = ''; }
  }
  const sideMargin = Math.max(0, (paperWidth - printableWidth) / 2);
  const pageCSS = isThermal
    ? `@page { size: ${paperWidth}mm auto; margin: 2mm ${sideMargin}mm 4mm ${sideMargin}mm; }`
    : '@page { size: letter; margin: 15mm 15mm 15mm 15mm; }';
  const bodyCSS = isThermal
    ? `width: ${printableWidth}mm; max-width: ${printableWidth}mm; font-family: ${typeof _thermalFont === 'function' ? _thermalFont(DB?.settings) : "Menlo,Consolas,'Lucida Console',monospace"}; font-size: 11.5px; line-height: 1.4;`
    : 'width: 100%; max-width: 180mm; font-family: Arial, sans-serif; font-size: 12px; line-height: 1.5;';
  const mediaCSS = isThermal
    ? `html { width: ${paperWidth}mm; } body { width: ${printableWidth}mm; }`
    : 'html, body { width: 100%; }';

  const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"/>
<title>Ticket</title>
<style>
  ${pageCSS}
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    ${bodyCSS}
    color: #000; background: #fff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .ln { white-space: pre; word-break: break-all; display: block; width: 100%; }
  img { display: block; margin: 0 auto; }
  @media print {
    ${mediaCSS}
    * { -webkit-print-color-adjust: exact !important; }
  }
</style>
</head>
<body>${logoHtml}${content}${brandingHtml}
</body></html>`;

  _openPrintWindow(html, jobType, referenceId, isReprint);
  return html;
}

// ── Abrir ventana de impresión ────────────────
// Cuando está activo, el próximo documento que pase por _openPrintWindow se
// GUARDA como PDF en vez de imprimirse. Es un punto único: cubre factura,
// cotización, conduce, abono, reportes, etc. sin duplicar lógica.
// Se guarda en window.* para compartir un binding único entre todos los scripts.
window._pdfSaveRequest = null;
window._pdfWhatsAppRequest = null;
window._printPreviewJob = null;
window._printPreviewBypass = false;

// Envuelve la llamada de impresión de cualquier documento para guardarlo en PDF.
// Uso: guardarDocumentoPDF(() => printReceipt(sale, true), 'Factura-00123')
function guardarDocumentoPDF(buildAndPrintFn, suggestedName) {
  const request = { name: suggestedName || 'documento' };
  window._pdfSaveRequest = request;

  const finishWithHTML = (html) => {
    // Normalmente _openPrintWindow consume esta solicitud y abre el preview.
    // Si una ruta solo retorna HTML, lo usamos como respaldo para que PDF e
    // impresión siempre partan del mismo documento.
    if (typeof html === 'string' && html.trim() && window._pdfSaveRequest === request) {
      window._pdfSaveRequest = null;
      _openPrintPreview(html, {
        jobType: 'documento',
        mode: 'pdf',
        suggestedName: request.name,
        source: 'html',
      });
      return;
    }
    if (window._pdfSaveRequest === request) window._pdfSaveRequest = null;
  };

  try {
    const result = (typeof buildAndPrintFn === 'function') ? buildAndPrintFn() : buildAndPrintFn;
    if (result && typeof result.then === 'function') {
      if (window._pdfSaveRequest !== request) return result;
      window._pdfSaveRequest = null;
      return result.then(html => {
        if (typeof html === 'string' && html.trim()) printHTML(html, 'documento', { mode: 'pdf', suggestedName: request.name });
      }).catch(error => toast(error?.message || 'No se pudo preparar el PDF', 'err'));
    }
    finishWithHTML(result);
  } catch (e) {
    if (window._pdfSaveRequest === request) window._pdfSaveRequest = null;
    toast(e?.message || 'No se pudo preparar el PDF', 'err');
  }
}

// Genera el mismo PDF que se imprime, lo deja temporalmente disponible y abre
// el flujo universal de WhatsApp. WhatsApp Web/Desktop no permite a una URL
// adjuntar archivos automáticamente; por eso se revela el PDF listo para
// arrastrar/adjuntar, sin fingir que fue enviado.
function enviarDocumentoPDFWhatsApp(buildAndPrintFn, suggestedName, options = {}) {
  const request = {
    name: suggestedName || 'documento',
    message: options.message || '',
    phone: options.phone || '',
    clientName: options.clientName || 'cliente',
  };
  window._pdfWhatsAppRequest = request;

  const finishWithHTML = (html) => {
    if (typeof html === 'string' && html.trim() && window._pdfWhatsAppRequest === request) {
      window._pdfWhatsAppRequest = null;
      _prepareWhatsAppPDF(html, request);
      return;
    }
    if (window._pdfWhatsAppRequest === request) window._pdfWhatsAppRequest = null;
  };
  try {
    const result = typeof buildAndPrintFn === 'function' ? buildAndPrintFn() : buildAndPrintFn;
    if (result && typeof result.then === 'function') {
      result.then(finishWithHTML).catch(e => {
        if (window._pdfWhatsAppRequest === request) window._pdfWhatsAppRequest = null;
        toast(e?.message || 'No se pudo preparar el PDF', 'err');
      });
      return;
    }
    finishWithHTML(result);
  } catch (e) {
    if (window._pdfWhatsAppRequest === request) window._pdfWhatsAppRequest = null;
    toast(e?.message || 'No se pudo preparar el PDF', 'err');
  }
}

async function _prepareWhatsAppPDF(html, request) {
  if (!window.api?.print?.toPDF) {
    toast('Generación de PDF no disponible', 'err');
    return;
  }
  const result = await window.api.print.toPDF({
    html,
    suggestedName: request.name,
    temporary: true,
  });
  if (!result?.ok || !result.path) {
    toast(result?.error || 'No se pudo preparar el PDF', 'err');
    return;
  }
  openWhatsAppModal(
    request.message,
    request.phone,
    request.clientName,
    {
      attachmentPath: result.path,
      attachmentName: result.name || (
        String(request.name || 'Documento').toLowerCase().endsWith('.pdf')
          ? request.name : `${request.name}.pdf`
      )
    }
  );
}

async function _guardarPDF(html, suggestedName, { printerWidth, pageHint } = {}) {
  if (!window.api?.print?.toPDF) { toast('Guardar PDF no disponible', 'err'); return; }
  const raw = String(html || '');
  const visibleText = raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .trim();
  if (!visibleText && !/<img\b/i.test(raw)) {
    toast('El documento no tiene contenido para guardar', 'err');
    return { ok: false, error: 'Documento vacío' };
  }
  const r = await window.api.print.toPDF({ html, suggestedName, open: true, printerWidth, pageHint });
  if (r?.ok && r?.openError) toast(`PDF guardado, pero no pudo abrirse: ${r.openError}`, 'warn');
  else if (r?.ok) toast('✓ PDF guardado y abierto');
  else if (!r?.canceled) toast(r?.error || 'No se pudo guardar el PDF', 'err');
  return r;
}

function _printPreviewLabel(jobType, mode) {
  const category = _categoryForJobType(jobType);
  const label = PRINT_CATEGORIES[category]?.label || 'Documento';
  return mode === 'pdf' ? `Guardar PDF · ${label}` : `Vista previa · ${label}`;
}

function _suggestedPrintName(jobType, referenceId) {
  const base = String(jobType || _categoryForJobType(jobType) || 'documento')
    .replace(/[^\w\-. ]/g, '_') || 'documento';
  return referenceId ? `${base}-${String(referenceId).padStart(5, '0')}` : base;
}

function _htmlForPreview(html) {
  html = _ensureUtf8HTML(html);
  const previewStyle = `
    <style>
      @media screen {
        .no-print, #_velo_toolbar { display:none !important; }
        html { background:#f3f4f6 !important; }
        body { margin-left:auto !important; margin-right:auto !important; }
      }
    </style>`;
  return html.includes('</head>')
    ? html.replace('</head>', `${previewStyle}</head>`)
    : previewStyle + html;
}

function _openPrintPreview(html, opts = {}) {
  if (!html) { toast('No hay contenido para mostrar', 'err'); return; }
  if (typeof openModal !== 'function') {
    if (opts.mode === 'pdf') _guardarPDF(html, opts.suggestedName);
    else _dispatchPrintWindow(html, opts.jobType, opts.referenceId, opts.isReprint, opts.printOptions || {});
    return;
  }

  const job = {
    html,
    jobType: opts.jobType || '',
    referenceId: opts.referenceId ?? null,
    isReprint: !!opts.isReprint,
    suggestedName: opts.suggestedName || _suggestedPrintName(opts.jobType, opts.referenceId),
    mode: opts.mode || 'print',
    source: opts.source || 'document',
    printOptions: { ...opts.printOptions },
  };
  window._printPreviewJob = job;

  const primaryLabel = job.mode === 'pdf' ? 'Guardar PDF' : 'Imprimir';
  const primaryAction = job.mode === 'pdf' ? '_printPreviewSavePDF()' : '_printPreviewPrint()';
  openModal(`
    <div class="modal-title">${_escHtml(_printPreviewLabel(job.jobType, job.mode))}</div>
    <div class="modal-sub">Revisa el documento antes de imprimir o guardar.</div>
    <div class="fg"><label class="lbl" for="_print_preview_printer">Impresora para esta impresión</label>
      <select class="inp" id="_print_preview_printer" onchange="_printPreviewSelectPrinter(this.value)">
        <option value="__route__">Usar la ruta configurada</option>
        <option value="">Elegir en el diálogo del sistema</option>
      </select>
      <div class="muted">Esta selección no cambia las impresoras guardadas del negocio.</div>
    </div>
    <div id="_print_preview_note" class="muted" style="margin:0 0 6px">Preparando la vista previa…</div>
    <div style="border:1px solid var(--line);border-radius:10px;background:#fff;overflow:hidden">
      <iframe id="_print_preview_frame"
        title="Vista previa de impresión"
        style="width:100%;height:min(68vh,720px);border:0;background:#fff;display:block"></iframe>
    </div>
    <div id="_print_preview_actions" class="modal-foot" style="flex-wrap:wrap">
      <button class="btn btn-out" onclick="_printPreviewClose()">Cerrar</button>
      ${job.mode === 'pdf'
        ? `<button class="btn btn-out" onclick="_printPreviewPrint()">${svg('print')} Imprimir</button>`
        : `<button class="btn btn-out" onclick="_printPreviewSavePDF()">${svg('pdf')} Guardar PDF</button>`}
      <button class="btn btn-dark" onclick="${primaryAction}">
        ${job.mode === 'pdf' ? svg('pdf') : svg('print')} ${primaryLabel}
      </button>
    </div>
  `, 'modal-xl');

  _printPreviewLoadPrinters(job);
  _printPreviewShowPdf(job);
}

function _resolvePrintPreviewOutput(job) {
  return job.source === 'html'
    ? _resolvePrintHtmlOutput(_categoryForJobType(job.jobType), job.printOptions)
    : _resolvePrintDocumentOutput(job.jobType, job.printOptions);
}

async function _printPreviewShowPdf(job) {
  const frame = document.getElementById('_print_preview_frame');
  const note = document.getElementById('_print_preview_note');
  if (!frame) return;
  const request = (job.previewRequest || 0) + 1;
  job.previewRequest = request;
  const isCurrent = () => window._printPreviewJob === job && job.previewRequest === request;
  const html = _printNeedsReportNumber(job) && !job.documentNumber
    ? _injectPrintedDocumentNumber(job.html, null, true) : job.html;
  const output = _resolvePrintPreviewOutput(job);
  const destination = output.printerName || 'Diálogo del sistema';
  const widthMm = Number(output.printerWidth) / 1000;
  frame.style.maxWidth = widthMm > 0 ? `${widthMm}mm` : '';
  frame.style.margin = widthMm > 0 ? '0 auto' : '';
  frame.removeAttribute('src');
  frame.srcdoc = _htmlForPreview(output.printerWidth && job.source !== 'html' ? _injectThermalDensity(html) : html);
  if (note) note.textContent = `Preparando vista previa · ${destination}`;
  try {
    const res = await window.api?.print?.previewPdf?.({
      html: _ensureUtf8HTML(html),
      printerWidth: output.printerWidth,
      pageHint: output.pageHint,
    });
    if (!isCurrent()) return;
    if (res?.ok) {
      frame.style.maxWidth = '';
      frame.style.margin = '';
      frame.removeAttribute('srcdoc');
      frame.src = `${res.url}#toolbar=0&navpanes=0&view=FitH`;
      if (note) note.textContent = `Vista PDF · ${res.pages} hoja${res.pages === 1 ? '' : 's'} · ${destination}`;
    } else if (note) {
      note.textContent = res?.reason === 'roll'
        ? `Vista de rollo${widthMm > 0 ? ` · ${widthMm} mm` : ''} · ${destination}`
        : `Vista HTML · ${destination}`;
    }
  } catch {
    if (note && isCurrent()) note.textContent = `Vista HTML · ${destination}`;
  }
}

async function _printPreviewLoadPrinters(job) {
  try {
    const printers = await window.api?.print?.getPrinters?.();
    if (window._printPreviewJob !== job) return;
    const select = document.getElementById('_print_preview_printer');
    if (!select || !Array.isArray(printers)) return;
    const isReport = _categoryForJobType(job.jobType) === 'reporte';
    select.innerHTML += printers.filter(p => p?.name && (!isReport ||
      typeof printerAcceptsReportSheets !== 'function' || printerAcceptsReportSheets(p, '', DB?.settings))).map(p =>
      `<option value="${_escHtml(p.name).replace(/"/g, '&quot;')}">${_escHtml(p.name)}</option>`).join('');
    const selected = job.printOptions.printerName;
    if (Object.prototype.hasOwnProperty.call(job.printOptions, 'printerName')) {
      if (selected && !printers.some(p => p.name === selected)) {
        select.innerHTML += `<option value="${_escHtml(selected).replace(/"/g, '&quot;')}">${_escHtml(selected)} (no disponible)</option>`;
      }
      select.value = selected || '';
    }
  } catch { /* El diálogo del sistema sigue disponible si falla la consulta. */ }
}

function _printPreviewSelectPrinter(value) {
  const job = window._printPreviewJob;
  if (!job || job.confirming) return;
  if (value === '__route__') {
    delete job.printOptions.printerName;
    delete job.printOptions.profileId;
  } else {
    job.printOptions.printerName = value;
    // Una selección puntual no hereda el perfil de otra impresora.
    job.printOptions.profileId = '';
  }
  return _printPreviewShowPdf(job);
}

function _printPreviewClose() {
  window._printPreviewJob = null;
  window._printAfter = null;   // cerró sin imprimir → cancelar el encadenado (ej. conduce)
  if (typeof closeModal === 'function') closeModal();
}

function _printNeedsReportNumber(job) {
  const category = _categoryForJobType(job?.jobType);
  return ['reporte', 'contabilidad', 'bancos', 'caja'].includes(category);
}

function _injectPrintedDocumentNumber(html, number, pending = false) {
  if ((!number && !pending) || String(html).includes('data-velo-document-number=')) return html;
  const label = pending ? 'Se asigna al confirmar' : _escHtml(number);
  const stamp = `<div data-velo-document-number="${pending ? '' : label}"
    style="font:9px/12px Arial,sans-serif;color:#6b7280;text-align:right;height:12px;
           white-space:nowrap;overflow:hidden;max-width:100%;margin:0 0 6px;padding:0 2px">
    Documento: <strong>${label}</strong>
  </div>`;
  return /<body(?:\s|>)/i.test(html)
    ? String(html).replace(/(<body[^>]*>)/i, (_match, body) => body + stamp)
    : stamp + String(html);
}

async function _ensurePrintDocumentNumber(job) {
  if (!job || !_printNeedsReportNumber(job) || job.documentNumber) return job;
  if (!window.api?.documents?.issue) return job;
  job.numberSourceId ||= `print:${Date.now()}:${Math.random().toString(36).slice(2)}`;
  const result = await window.api.documents.issue({
    kind: 'reporte',
    sourceType: 'print_job',
    sourceId: job.numberSourceId,
  });
  if (!result?.ok || !result.data?.formatted_number) {
    throw new Error(result?.error || 'No se pudo asignar el número del reporte');
  }
  job.documentNumber = result.data.formatted_number;
  if (job.referenceId == null) job.referenceId = result.data.sequence_number;
  job.html = _injectPrintedDocumentNumber(job.html, job.documentNumber);
  job.suggestedName = `${job.suggestedName || 'Reporte'}-${job.documentNumber}`;
  return job;
}

async function _printPreviewConfirm(mode) {
  const job = window._printPreviewJob;
  if (!job || job.confirming) return;
  job.confirming = true;
  const actions = document.getElementById('_print_preview_actions');
  const printerSelect = document.getElementById('_print_preview_printer');
  actions?.querySelectorAll('button').forEach(button => { button.disabled = true; });
  if (printerSelect) printerSelect.disabled = true;
  try {
    await _ensurePrintDocumentNumber(job);
    if (window._printPreviewJob !== job) return;
    if (mode === 'pdf') {
      if (job.documentNumber) _printPreviewShowPdf(job);
      const output = _resolvePrintPreviewOutput(job);
      const html = output.printerWidth && job.source !== 'html' ? _injectThermalDensity(job.html) : job.html;
      await _guardarPDF(html, job.suggestedName, output);
      return;
    }

    window._printPreviewJob = null;
    if (typeof closeModal === 'function') closeModal();
    window._printPreviewBypass = true;
    try {
      if (job.source === 'html') {
        _dispatchPrintHTML(job.html, job.jobType || 'reporte', { ...job.printOptions, referenceId: job.referenceId });
      } else {
        _openPrintWindow(job.html, job.jobType, job.referenceId, job.isReprint, job.printOptions || {});
      }
    } finally {
      window._printPreviewBypass = false;
    }
    const after = window._printAfter;
    window._printAfter = null;
    if (typeof after === 'function') setTimeout(after, 250);
  } catch (error) {
    toast(error?.message || 'No se pudo preparar el documento', 'err');
  } finally {
    job.confirming = false;
    actions?.querySelectorAll('button').forEach(button => { button.disabled = false; });
    if (printerSelect) printerSelect.disabled = false;
  }
}

function _printPreviewSavePDF() { return _printPreviewConfirm('pdf'); }
function _printPreviewPrint() { return _printPreviewConfirm('print'); }

// ── Multi-terminal: elección de destino de impresión ─────────────────────────
// Solo aplica a una terminal CLIENTE sin impresora local. En local/servidor o con
// impresora configurada devuelve false → flujo de impresión normal (sin cambios).
function _shouldOfferServerPrint(jobType = 'ticket') {
  const mode = (typeof CFG !== 'undefined' && CFG.connectionMode) || 'local';
  const category = _categoryForJobType(jobType);
  const route = _getCategoryConfig(category);
  return mode === 'client' && !route.printer;
}

function _offerPrintTarget(html, jobType, referenceId) {
  window._pendingPrint = { html, jobType, referenceId };
  if (typeof openModal !== 'function') { _openPrintWindowFallback(html); return; }
  openModal(`
    <div class="modal-title">¿Dónde imprimir?</div>
    <div class="modal-sub">Esta terminal no tiene impresora configurada.</div>
    <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px">
      <button class="btn btn-dark"  onclick="_printTargetServer()">🖨️ Imprimir en el mostrador (servidor)</button>
      <button class="btn btn-out"   onclick="_printTargetHere()">Imprimir aquí (elegir impresora)</button>
      <button class="btn btn-ghost" onclick="window._pendingPrint=null;closeModal()">Cancelar</button>
    </div>
  `);
}

function _printTargetServer() {
  const pj = window._pendingPrint; window._pendingPrint = null;
  if (typeof closeModal === 'function') closeModal();
  if (!pj) return;
  const route = _getCategoryConfig(_categoryForJobType(pj.jobType));
  window.api.print.onServer({
    html: pj.html,
    jobType: pj.jobType,
    referenceId: pj.referenceId,
    userId: (typeof user !== 'undefined' && user?.id) || null,
    channel: route.channel || '',
    copies: route.copies || 1,
    userConfirmed: true,
  })
    .then(r => toast(r && r.ok ? '✓ Enviado a la impresora del mostrador' : (r && r.error) || 'No se pudo imprimir en el servidor', r && r.ok ? 's' : 'err'))
    .catch(() => toast('Sin conexión al servidor', 'err'));
}

function _printTargetHere() {
  const pj = window._pendingPrint; window._pendingPrint = null;
  if (typeof closeModal === 'function') closeModal();
  if (pj) _openPrintWindowFallback(pj.html);   // flujo normal: ventana con diálogo/impresora
}

function _openPrintWindow(html, jobType = '', referenceId = null, isReprint = false, printOptions = {}) {
  if (window._excelSaveRequest && typeof _excelConsumeHTML === 'function') {
    const request = window._excelSaveRequest;
    _excelConsumeHTML(html, request);
    return;
  }
  if (window._pdfWhatsAppRequest) {
    const request = window._pdfWhatsAppRequest;
    window._pdfWhatsAppRequest = null;
    _prepareWhatsAppPDF(html, request);
    return;
  }
  // Intercepción: si se pidió guardar en PDF, mostrar preview y guardar desde ahí.
  if (window._pdfSaveRequest) {
    const name = window._pdfSaveRequest.name;
    window._pdfSaveRequest = null;
    _openPrintPreview(html, { jobType, referenceId, isReprint, mode: 'pdf', suggestedName: name, printOptions });
    return;
  }
  const category = _categoryForJobType(jobType);
  const categoryConfig = _getCategoryConfig(category);
  // Política global: ningún documento se envía automáticamente al spooler.
  // Confirmar una operación solo abre el display; imprimir exige el botón
  // explícito del usuario dentro de esa vista previa.
  const shouldPreview = true;
  if (!window._printPreviewBypass && shouldPreview) {
    _openPrintPreview(html, { jobType, referenceId, isReprint, mode: 'print', printOptions });
    return;
  }

  _dispatchPrintWindow(html, jobType, referenceId, isReprint, printOptions);
  // En el flujo VELO directo no hay modal que dispare el documento encadenado.
  // Dar tiempo al spooler antes de enviar, por ejemplo, el conduce posterior.
  const after = window._printAfter;
  window._printAfter = null;
  if (typeof after === 'function') setTimeout(after, 1200);
}

function _resolvePrintDocumentOutput(jobType, printOptions = {}) {
  const category = _categoryForJobType(jobType);
  const catCfg = _getCategoryConfig(category);

  let printerName = Object.prototype.hasOwnProperty.call(printOptions, 'printerName')
    ? printOptions.printerName : (catCfg.printer || (catCfg.bindingConfigured ? '' : _getSavedPrinter()));
  const selectedProfileId = Object.prototype.hasOwnProperty.call(printOptions, 'profileId')
    ? printOptions.profileId : (catCfg.profileId || '');
  const manualPrinter = Object.prototype.hasOwnProperty.call(printOptions, 'printerName');
  const profile = manualPrinter && !selectedProfileId && typeof resolvePrinterProfile === 'function'
    ? resolvePrinterProfile(printerName, 'ticket', { printer_profile: '', printer_type: '' })
    : selectedProfileId && typeof resolvePrinterProfile === 'function'
    ? resolvePrinterProfile(printerName, 'ticket', {
        ...(DB?.settings || {}),
        printer_profile: selectedProfileId,
      })
    : (catCfg.profileConfigured && typeof resolvePrinterProfile === 'function'
      ? resolvePrinterProfile(printerName, 'ticket', {
          ...(DB?.settings || {}),
          printer_profile: '',
          printer_type: '',
        })
      : _getTicketPrinterProfile(printerName));
  let incompatible = false;
  let printerType = typeof printerProfileLegacyType === 'function'
    ? printerProfileLegacyType(profile)
    : (typeof detectPrinterType === 'function' ? detectPrinterType(printerName) : 'unknown');

  // Si el cobro fijó una plantilla explícita, el PAPEL lo manda la plantilla
  // (carta vs térmica), no el perfil adivinado de la impresora. Evita mandar
  // una factura de hoja a una térmica (o al revés) al elegir salida en el POS.
  if (printOptions.templateId && typeof getPlantilla === 'function') {
    const _tpl = getPlantilla(printOptions.templateId);
    if (_tpl) {
      const wantsSheet = _tpl.tipo === 'carta';
      if (printerName && wantsSheet !== (printerType === 'carta')) {
        printerName = '';
        incompatible = true;
      }
      printerType = wantsSheet ? 'carta' : 'thermal';
    }
  }

  if (printOptions.defaultSheet && !printerName && !printOptions.templateId && !selectedProfileId) printerType = 'carta';
  if (printerType === 'unknown' && typeof getPlantilla === 'function' &&
      DB?.settings?.print_template && getPlantilla(DB.settings.print_template)?.tipo === 'carta') printerType = 'carta';
  const templateId = printOptions.templateId || (printOptions.defaultSheet ? '' : DB?.settings?.print_template) || '';
  const pageHint = printerType === 'carta' && templateId === 'media_carta' ? 'half-letter' : undefined;
  const printerWidth = !['carta', 'unknown'].includes(printerType)
    ? Math.round((profile.widthMm || 80) * 1000) : undefined;
  return { printerName, printerType, printerWidth, pageHint, incompatible, copies: catCfg.copies };
}

function _dispatchPrintWindow(html, jobType = '', referenceId = null, isReprint = false, printOptions = {}) {
  // Multi-terminal: terminal cliente SIN impresora física → ofrecer imprimir en
  // el servidor (mostrador) o aquí eligiendo impresora. En local/servidor o con
  // impresora configurada, no aplica (flujo normal).
  if (!Object.prototype.hasOwnProperty.call(printOptions, 'printerName') && _shouldOfferServerPrint(jobType)) {
    _offerPrintTarget(html, jobType, referenceId);
    return;
  }

  const { printerName, printerType, printerWidth, pageHint, incompatible, copies } =
    _resolvePrintDocumentOutput(jobType, printOptions);
  if (incompatible) toast('Selecciona en el diálogo una impresora compatible con el papel elegido.', 'w');
  if (printerWidth) html = _injectThermalDensity(html);
  if (printerType === 'unknown' || !window.api?.print?.html) {
    _openPrintWindowFallback(html);
    return;
  }
  _printDispatch({
    html,
    printerName: printerName || undefined,
    printerWidth,
    pageHint,
    jobType,
    referenceId,
    userId: user?.id || null,
    copies: Math.max(1, parseInt(printOptions.copies || copies, 10) || 1),
  }).then(result => {
    if (!result?.ok && !result?.duplicate && !result?.cancelled) {
      if (result?.error && result.error !== 'Impresión cancelada o fallida') toast(`Error de impresión: ${result.error}`, 'err');
      _openPrintWindowFallback(html);
    }
  }).catch(() => _openPrintWindowFallback(html));
}

function _openPrintWindowFallback(html) {
  html = _ensureUtf8HTML(html);
  // Inyectar botones de control en el HTML.
  //  · Barra fija ABAJO-derecha para no tapar el encabezado del documento
  //    (la caja "FACTURA N." / número vive arriba-derecha).
  //  · @media print → la barra NUNCA se imprime ni se hornea al "Guardar PDF"
  //    desde el diálogo de impresión del sistema.
  const toolbar = `
    <style>
      #_velo_toolbar { position:fixed; bottom:14px; left:14px; z-index:2147483647;
        display:flex; gap:8px; }
      #_velo_toolbar button { border:none; padding:9px 18px; border-radius:8px;
        font-size:13px; font-weight:700; cursor:pointer; font-family:Arial,sans-serif;
        box-shadow:0 4px 14px rgba(0,0,0,.22); }
      @media print { #_velo_toolbar { display:none !important; } }
    </style>
    <div id="_velo_toolbar">
      <button onclick="window.print()" style="background:#16a34a;color:#fff">🖨️ Imprimir</button>
      <button onclick="window.close()" style="background:#6b7280;color:#fff">Cerrar</button>
    </div>`;
  const htmlConBoton = html.includes('</body>')
    ? html.replace('</body>', `${toolbar}</body>`)
    : html + toolbar;

  // window.open estándar — abre ventana visible con botón Imprimir/Cerrar
  try {
    const win = window.open('', '_blank',
      'width=794,height=900,scrollbars=yes,resizable=yes');
    if (win) {
      win.document.open('text/html', 'replace');
      win.document.write(htmlConBoton);
      win.document.close();
      win.focus();
      return;
    }
  } catch(e) { console.warn('[print] window.open falló, usando iframe:', e.message); }

  // Último recurso: crear iframe oculto y imprimir
  _printViaIframe(htmlConBoton);
}

function _printViaIframe(html) {
  // Eliminar iframe previo si existe
  const prev = document.getElementById('_velo_print_frame');
  if (prev) prev.remove();

  const iframe = document.createElement('iframe');
  iframe.id = '_velo_print_frame';
  iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:794px;height:900px;border:none;';
  document.body.appendChild(iframe);

  iframe.onload = () => {
    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch(e) {
        toast('Error al imprimir. Intenta de nuevo.', 'err');
      }
    }, 300);
  };

  const doc = iframe.contentDocument || iframe.contentWindow.document;
  doc.open();
  doc.write(html);
  doc.close();
}

// ══════════════════════════════════════════════
// printHTML — Para reportes A4 (se mantiene igual)
// ══════════════════════════════════════════════
function printHTML(html, category = 'reporte', options = {}) {
  html = _ensureUtf8HTML(html);
  if (options.mode) {
    return _openPrintPreview(html, {
      jobType: category,
      mode: options.mode,
      suggestedName: options.suggestedName,
      source: 'html',
    });
  }
  if (window._excelSaveRequest && typeof _excelConsumeHTML === 'function') {
    const request = window._excelSaveRequest;
    _excelConsumeHTML(html, request);
    return;
  }
  if (window._pdfWhatsAppRequest) {
    const request = window._pdfWhatsAppRequest;
    window._pdfWhatsAppRequest = null;
    _prepareWhatsAppPDF(html, request);
    return;
  }
  // Intercepción para "Guardar PDF" (mismo mecanismo que _openPrintWindow).
  if (window._pdfSaveRequest) {
    const name = window._pdfSaveRequest.name;
    window._pdfSaveRequest = null;
    _openPrintPreview(html, { jobType: category, mode: 'pdf', suggestedName: name, source: 'html' });
    return;
  }
  const resolvedCategory = _categoryForJobType(category);
  // Los reportes, estados y cierres obedecen la misma política que facturas:
  // primero se muestran; solo el botón Imprimir del display despacha el trabajo.
  if (!window._printPreviewBypass) {
    _openPrintPreview(html, { jobType: category, mode: 'print', source: 'html' });
    return;
  }

  _dispatchPrintHTML(html, resolvedCategory);
}

function _resolvePrintHtmlOutput(category, printOptions = {}) {
  const catCfg = _getCategoryConfig(category);

  const manual = Object.hasOwn(printOptions, 'printerName');
  let printerName = manual ? printOptions.printerName : (catCfg.printer || (catCfg.bindingConfigured ? '' : _getSavedPrinter()));
  const incompatible = category === 'reporte' && printerName && typeof printerAcceptsReportSheets === 'function' &&
    !printerAcceptsReportSheets(printerName, manual ? '' : catCfg.profileId, DB?.settings);
  if (incompatible) printerName = '';
  const printerWidth = category === 'servicio_etiqueta' ? 62000 : undefined;
  return { printerName, incompatible, copies: catCfg.copies, printerWidth };
}

function _dispatchPrintHTML(html, category = 'reporte', printOptions = {}) {
  category = _categoryForJobType(category);
  // Multi-terminal: reportes también respetan la elección de destino (cliente sin
  // impresora → servidor / aquí).
  if (!Object.prototype.hasOwnProperty.call(printOptions, 'printerName') && _shouldOfferServerPrint(category)) { _offerPrintTarget(html, category, printOptions.referenceId ?? null); return; }
  const { printerName, incompatible, copies } = _resolvePrintHtmlOutput(category, printOptions);
  if (incompatible) toast('El reporte requiere una impresora de hojas. Elige una en el diálogo.', 'w');
  if (window.api?.print?.html) {
    _printDispatch({
      html,
      printerName: printerName || undefined,
      printerWidth: category === 'servicio_etiqueta' ? '62mm' : undefined,
      printerHeight: category === 'servicio_etiqueta' ? '40mm' : undefined,
      jobType: category,
      referenceId: printOptions.referenceId ?? null,
      userId: user?.id,
      copies: copies || 1,
    })
      .then(result => {
        if (!result?.ok && !result?.duplicate && !result?.cancelled) _openPrintWindowFallback(html);
      })
      .catch(() => _openPrintWindowFallback(html));
    return;
  }
  _openPrintWindowFallback(html);
}

// ══════════════════════════════════════════════
// CONFIGURACIÓN DE IMPRESORA — UI helper
// ══════════════════════════════════════════════
async function openPrinterConfig() {
  let printers = [];
  try {
    printers = await window.api.print.getPrinters();
  } catch {}
  const documentPrinters = printers.filter(p => {
    if (p?.name && p.name === DB?.settings?.barcode_printer) return false;
    if (typeof detectLabelPrinter !== 'function') return true;
    return !['high', 'medium'].includes(detectLabelPrinter(p, {}).confidence);
  });

  const saved = _getSavedPrinter();
  const currentProfile = _getTicketPrinterProfile(saved);
  const savedProfile = DB?.settings?.printer_profile || '';

  const options = documentPrinters.length
    ? documentPrinters.map(p => `
        <option value="${_escHtml(p.name)}" ${p.name === saved ? 'selected' : ''}>
          ${_escHtml(p.name)}${p.isDefault ? ' (predeterminada)' : ''}
        </option>`).join('')
    : `<option value="">Sin impresoras de documentos detectadas</option>`;

  openModal(`
    <div class="modal-title">Configurar impresora de documentos</div>
    <div class="modal-sub">Aplica a facturas, recibos y reportes. Las etiquetas se configuran por separado.</div>

    <div class="fg">
      <label class="lbl">Impresora instalada</label>
      <select class="inp" id="sel-printer">${options}</select>
      <div style="font-size:11px;color:var(--muted);margin-top:5px">
        La impresora debe aparecer instalada en el sistema. Esta selección nunca
        cambia la impresora dedicada del módulo Etiquetas.
      </div>
    </div>

    <div class="fg">
      <label class="lbl">Perfil de papel</label>
      <select class="inp" id="sel-printer-profile" onchange="printerProfileFormChanged()">
        <option value="" ${!savedProfile?'selected':''}>Detectar automáticamente</option>
        <option value="ticket_58" ${savedProfile==='ticket_58'?'selected':''}>Ticket térmico · 58 mm</option>
        <option value="ticket_72" ${savedProfile==='ticket_72'?'selected':''}>Ticket térmico · 72 mm</option>
        <option value="ticket_80" ${savedProfile==='ticket_80'?'selected':''}>Ticket térmico · 80 mm</option>
        <option value="continuous_custom" ${savedProfile==='continuous_custom'?'selected':''}>Rollo continuo · ancho personalizado</option>
        <option value="sheet" ${savedProfile==='sheet'?'selected':''}>Carta / A4 · láser o tinta</option>
      </select>
      <div style="font-size:11px;color:var(--muted);margin-top:5px">
        Para rollos de etiquetas usa el módulo <strong>Etiquetas</strong>, donde
        se seleccionan su impresora, medidas, sensor y calibración independientes.
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
      <div class="fg">
        <label class="lbl">Ancho del medio (mm)</label>
        <input class="inp" id="sel-printer-width" type="number" min="20" max="150" step="0.1"
               value="${savedProfile === 'continuous_custom' ? (DB?.settings?.printer_width_mm || 80) : (currentProfile.widthMm || 80)}"
               ${savedProfile && savedProfile !== 'continuous_custom' ? 'disabled' : ''}/>
      </div>
      <div class="fg">
        <label class="lbl">Resolución (DPI)</label>
        <input class="inp" id="sel-printer-dpi" type="number" min="100" max="1200"
               value="${currentProfile.dpi || DB?.settings?.printer_dpi || 203}"/>
      </div>
    </div>

    ${!documentPrinters.length ? `
      <div class="alrt w" style="margin-top:8px">
        <div class="alrt-dot w"></div>
        <div>
          <div class="alrt-title">No se detectó una impresora de documentos</div>
          <div class="alrt-sub">Las impresoras reconocidas como etiquetadoras se configuran únicamente en Etiquetas.</div>
        </div>
      </div>` : ''}

    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn btn-out" onclick="testPrint()">
        ${svg('print')} Prueba de impresión
      </button>
      <button class="btn btn-dark" onclick="savePrinterConfig()">
        ${svg('check')} Guardar
      </button>
    </div>
  `);
}

async function savePrinterConfig() {
  const sel = document.getElementById('sel-printer');
  if (!sel) return;
  const name = sel.value.trim();
  const profileId = document.getElementById('sel-printer-profile')?.value || '';
  const widthMm = document.getElementById('sel-printer-width')?.value || '';
  const dpi = document.getElementById('sel-printer-dpi')?.value || '203';
  const resolved = typeof resolvePrinterProfile === 'function'
    ? resolvePrinterProfile(name, 'ticket', { printer_profile: profileId, printer_width_mm: widthMm, printer_dpi: dpi })
    : null;
  const ptype = resolved && typeof printerProfileLegacyType === 'function'
    ? printerProfileLegacyType(resolved) : '';
  const result = await window.api.print.savePrinter({
    printerName: name,
    requestUserId: user?.id,
  });
  if (result?.ok) {
    // Guardar también el tipo forzado (override de detectPrinterType)
    try {
      await Promise.all([
        window.api.settings.set({ key: 'printer_profile', value: profileId, requestUserId: user?.id }),
        window.api.settings.set({ key: 'printer_width_mm', value: widthMm, requestUserId: user?.id }),
        window.api.settings.set({ key: 'printer_dpi', value: dpi, requestUserId: user?.id }),
        window.api.settings.set({ key: 'printer_type', value: ptype, requestUserId: user?.id }),
      ]);
    } catch {}
    if (DB.settings) Object.assign(DB.settings, { printer: name, printer_profile: profileId,
      printer_width_mm: widthMm, printer_dpi: dpi, printer_type: ptype });
    if (CFG) Object.assign(CFG, { printer: name, printer_profile: profileId,
      printer_width_mm: widthMm, printer_dpi: dpi, printer_type: ptype });
    toast(name ? `Impresora guardada: ${name}` : 'Impresora limpiada');
    closeModal();
  } else {
    toast(result?.error || 'Error al guardar', 'err');
  }
}

function printerProfileFormChanged() {
  const id = document.getElementById('sel-printer-profile')?.value || '';
  const profile = (typeof PRINTER_PROFILES !== 'undefined' && PRINTER_PROFILES[id]) || null;
  const width = document.getElementById('sel-printer-width');
  const dpi = document.getElementById('sel-printer-dpi');
  if (profile && width) width.value = profile.widthMm;
  if (profile && dpi) dpi.value = profile.dpi;
  if (width) width.disabled = !!profile && id !== 'continuous_custom';
}

function testPrint() {
  // Usar plantilla activa si está configurada
  const templateId = DB?.settings?.print_template;
  const plantilla  = templateId ? getPlantilla(templateId) : null;

  if (plantilla) {
    const cfg = {
      biz_name:    DB?.settings?.biz_name    || CFG?.biz    || 'Mi Negocio',
      biz_rnc:     DB?.settings?.biz_rnc     || CFG?.rnc    || '101-00000-0',
      biz_addr:    DB?.settings?.biz_addr    || CFG?.addr   || 'Calle Principal #1',
      biz_phone:   DB?.settings?.biz_phone   || CFG?.phone  || '809-555-0000',
      biz_email:   DB?.settings?.biz_email   || '',
      biz_web:     DB?.settings?.biz_web     || '',
      biz_logo:    DB?.settings?.biz_logo    || '',
      biz_logo_2:  DB?.settings?.biz_logo_2  || '',
      logo_size:   DB?.settings?.logo_size   || 'mediano',
      invoice_logo_scale_pct: DB?.settings?.invoice_logo_scale_pct || '',
      invoice_header_mode: DB?.settings?.invoice_header_mode || 'both',
      thermal_font_family: DB?.settings?.thermal_font_family || 'courier',
      factura_font_size: DB?.settings?.factura_font_size || 'mediano',
      factura_font_weight: DB?.settings?.factura_font_weight || 'normal',
      factura_autoajuste: DB?.settings?.factura_autoajuste ?? '1',
      factura_autoajuste_min: DB?.settings?.factura_autoajuste_min || '',
      // Firma promocional VELO POS (QR + texto). enabled por defecto salvo '0'.
      invoice_branding_enabled: DB?.settings?.invoice_branding_enabled ?? '1',
      invoice_branding_url:     DB?.settings?.invoice_branding_url  || 'https://wa.link/39cwoi',
      invoice_branding_text:    DB?.settings?.invoice_branding_text || 'Sistema de facturación impulsado por VELO POS',
      invoice_branding_cta:     DB?.settings?.invoice_branding_cta  || 'Solicita tu demostración',
      invoice_branding_phone:   DB?.settings?.invoice_branding_phone   || '',
      invoice_branding_mobile:  DB?.settings?.invoice_branding_mobile  || '',
      invoice_branding_contact: DB?.settings?.invoice_branding_contact || 'none',
      receipt_msg: DB?.settings?.receipt_msg || '¡Gracias por su compra!',
      invoice_notes: DB?.settings?.invoice_notes || '',
      biz_bank_name:    DB?.settings?.biz_bank_name    || 'BANCO DEMO, S.A.',
      biz_bank_account: DB?.settings?.biz_bank_account || '010-000000-0-0',
      biz_bank_holder:  DB?.settings?.biz_bank_holder  || '',
      biz_bank_iban:    DB?.settings?.biz_bank_iban    || 'DO00 0000 0000 0000 0000 0000',
      print_item_code:  DB?.settings?.print_item_code  || '1',
    };
    const sale = getSampleSale(cfg);
    const html = plantilla.render(sale, cfg, plantilla.opciones);
    _openPrintWindow(html, 'test', 0, false);
    return;
  }

  // Fallback: ticket de prueba clásico
  const testProfile = _getTicketPrinterProfile();
  const testLines = [
    tCenter(CFG.biz || 'Mi Negocio'),
    tline(),
    tCenter('*** PRUEBA DE IMPRESIÓN ***'),
    tline(),
    tRow('Impresora:', (_getSavedPrinter() || 'predeterminada').slice(0, 22)),
    tRow('Perfil:', testProfile.label || testProfile.id || 'Automático'),
    tRow('Ancho papel:', `${testProfile.widthMm || 80}mm`),
    tRow('Resolución:', `${testProfile.dpi || 203} DPI`),
    tRow('Columnas:', String(THERMAL.cols)),
    tline('-'),
    tCenter('Texto de prueba'),
    '1234567890123456789012345678901234567890ab',
    tlineD(),
    tCenter('Si lees esto correctamente'),
    tCenter('la impresora funciona bien'),
    tline(),
    '',
    '',
  ];
  _sendToPrinter(testLines, 'test', 0);
}

// ── fin de print.js ──────────────────────────
