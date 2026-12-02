'use strict';

// Etiquetas de equipos con QR interno (individual y por lote) y lectura del QR. Reutiliza el motor de
// etiquetas existente (diseño, perfil de impresora, calibración y printLabelBatch); aquí solo se arma
// el contenido de cada etiqueta. El QR contiene un identificador firmado, nunca IMEI, costos ni clientes.
(function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const user = () => window._currentUser || JSON.parse(sessionStorage.getItem('vp_user') || 'null');
  const money = n => (typeof fmt === 'function' ? fmt(Number(n)) : `RD$ ${Number(n).toFixed(2)}`);
  const QR_PATTERN = /^\s*VELO-U1-\d{1,9}-[0-9A-F]{8}\s*$/i;

  // QR como vector (nítido a cualquier DPI), sin depender de imágenes externas.
  function qrSvg(value, sizeMm) {
    if (typeof qrcode !== 'function') return '';
    const qr = qrcode(0, 'M'); qr.addData(value); qr.make();
    const n = qr.getModuleCount(); let path = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c} ${r}h1v1h-1z`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${n + 4} ${n + 4}" width="${sizeMm}mm" height="${sizeMm}mm" shape-rendering="crispEdges" style="flex:none"><path d="${path}" fill="#000"/></svg>`;
  }

  function labelMarkup(item, layout, d, options) {
    const pad = Number(d.paddingMm) || 1; const side = Math.max(8, Math.min(layout.labelH - 2 * pad, layout.labelW * 0.42));
    const name = [item.brand, item.model].filter(Boolean).join(' ') || item.name;
    const line1 = item.variant; const line2 = [item.condition, item.battery != null ? `Batería ${item.battery}%` : ''].filter(Boolean).join(' · ');
    return `<div class="vp-label" style="width:${layout.labelW}mm;height:${layout.labelH}mm;overflow:hidden;box-sizing:border-box;padding:${pad}mm;display:flex;align-items:center;gap:1.2mm;
        background:#fff;color:#000;font-family:Arial,sans-serif;transform:translate(${Number(d.offsetXmm) || 0}mm,${Number(d.offsetYmm) || 0}mm)">
      <div style="display:flex;flex-direction:column;align-items:center;gap:0.4mm;flex:none">${qrSvg(item.qr, side)}<span style="font-size:4.5pt;font-family:monospace">#${esc(item.unitId)}</span></div>
      <div style="min-width:0;flex:1;display:flex;flex-direction:column;justify-content:center;gap:0.5mm;line-height:1.1">
        <div style="font-size:6.5pt;font-weight:700;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical">${esc(name)}</div>
        ${line1 ? `<div style="font-size:5.5pt;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${esc(line1)}</div>` : ''}
        ${line2 ? `<div style="font-size:5.5pt;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${esc(line2)}</div>` : ''}
        ${item.imei || item.serial ? `<div style="font-size:5.5pt;font-family:monospace;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${item.imei ? 'IMEI ' + esc(item.imei) : 'S/N ' + esc(item.serial)}</div>` : ''}
        ${item.sku ? `<div style="font-size:5pt;color:#444;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${esc(item.sku)}</div>` : ''}
        ${options.showPrice && item.price != null ? `<div style="font-size:9pt;font-weight:700;line-height:1">${esc(money(item.price))}</div>` : ''}
      </div></div>`;
  }

  // Un HTML por lote usando el motor de etiquetas existente (filas, columnas, separación y medio).
  window.buildUnitLabelsHtml = function buildUnitLabelsHtml(items, { design, profile, copies = 1, showPrice = true, preview = false } = {}) {
    const d = design || _bcEffectiveDesign(); const p = profile || _bcPrinterProfile();
    const layout = typeof calculateLabelLayout === 'function' ? calculateLabelLayout(d, p) : { labelW: d.labelW || 50, labelH: d.labelH || 25, mediaWidthMm: p.widthMm || d.labelW || 50, rowHeightMm: (d.labelH || 25) + (d.gapMm || 2) };
    const html = _bcBuildLabelsHTML(items.map(item => ({ product: item, qty: Math.max(1, Math.min(10, Number(copies) || 1)) })), { design: d, profile: p, preview, markup: item => labelMarkup(item, layout, d, { showPrice }) });
    return { html, layout };
  };

  async function labelState() {
    const u = user();
    const canOperate = ['admin', 'superadmin'].includes(u?.role) || (u?.role === 'cajero' && window._bcEnabled && String(window.CFG?.barcode_enabled_roles || 'admin').includes('cajero'));
    if (!canOperate) throw new Error('Tu usuario no tiene acceso a las etiquetas (Centro de impresión)');
    // Carga el diseño, la impresora y la calibración guardados, igual que el módulo de etiquetas.
    await renderBarcode(document.createElement('div'), { embedded: true });
    if (!_bcState.selPrinter) throw new Error('Selecciona la impresora de etiquetas en el Centro de impresión. Velo no usa la impresora de facturas.');
    if (!_bcState.printers.some(printer => printer.name === _bcState.selPrinter)) throw new Error('La impresora de etiquetas guardada ya no está instalada. Selecciona otra.');
  }

  function previewModal(ctx, items) {
    const state = { copies: 1, showPrice: true };
    const render = () => {
      const { html, layout } = window.buildUnitLabelsHtml(items, { copies: state.copies, showPrice: state.showPrice, preview: true });
      document.getElementById('ul-frame').srcdoc = html; ctx._layout = layout;
      document.getElementById('ul-total').textContent = `${items.length} equipo(s) × ${state.copies} = ${items.length * state.copies} etiqueta(s)`;
    };
    openModal(`<div class="modal-title">Etiquetas de equipos</div><div class="modal-sub">Cada etiqueta lleva un QR interno: al escanearlo se abre la ficha del equipo (requiere sesión y permiso). No contiene costos ni datos del cliente.</div>
      <div class="flex" style="gap:12px;align-items:center;margin:10px 0;flex-wrap:wrap"><label class="lbl" style="margin:0">Copias por equipo <input class="inp" id="ul-copies" type="number" min="1" max="10" value="1" style="width:70px"></label>
        <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="ul-price" checked> Incluir precio de venta</label><span class="ts" id="ul-total"></span></div>
      <iframe id="ul-frame" title="Vista previa de las etiquetas" style="width:100%;height:300px;border:1px solid var(--line);border-radius:10px;background:#eef1f4"></iframe>
      <div id="ul-msg" class="ts" style="min-height:18px"></div>
      <div class="modal-foot"><button class="btn btn-out" id="ul-cancel">Cancelar</button><button class="btn btn-dark" id="ul-print">Imprimir</button></div>`, 'inv-mobile-modal');
    document.getElementById('ul-copies').addEventListener('input', e => { state.copies = Math.max(1, Math.min(10, Math.floor(Number(e.target.value)) || 1)); render(); });
    document.getElementById('ul-price').addEventListener('change', e => { state.showPrice = e.target.checked; render(); });
    document.getElementById('ul-cancel').addEventListener('click', () => { closeModal(); ctx.onClose?.(); });
    document.getElementById('ul-print').addEventListener('click', async () => {
      const msg = document.getElementById('ul-msg'); const btn = document.getElementById('ul-print');
      const { html, layout } = window.buildUnitLabelsHtml(items, { copies: state.copies, showPrice: state.showPrice });
      if (layout.fitsMedia === false) { msg.style.color = 'var(--red)'; msg.textContent = `La etiqueta de ${layout.labelW} mm no cabe en los ${Number(layout.availableWidthMm).toFixed(1)} mm útiles del medio. Corrige el diseño en el Centro de impresión.`; return; }
      if ((html.match(/<svg\b/g) || []).length < items.length * state.copies) { msg.style.color = 'var(--red)'; msg.textContent = 'No se pudieron generar todos los QR; no se envió nada a imprimir.'; return; }
      btn.disabled = true; msg.style.color = ''; msg.textContent = 'Enviando…';
      try {
        const result = await printLabelBatch({ html, printerName: _bcState.selPrinter, widthMm: layout.mediaWidthMm, heightMm: _bcState.mediaMode === 'continuous' ? null : layout.rowHeightMm, userId: user()?.id, referenceId: Math.floor(Date.now() / 1000) });
        if (result?.ok === false) throw new Error(result.error || 'desconocido');
        const total = items.length * state.copies;
        if (typeof toast === 'function') toast(`✓ ${total} etiqueta(s) enviadas a imprimir`, 'ok');
        window.api.audit?.log?.({ action: 'barcode_print', entity: 'product_units', entityId: null, detail: `${total} etiquetas de equipos con QR (${items.length} equipo(s))`, userId: user()?.id })?.catch?.(() => {});
        closeModal(); ctx.onClose?.();
      } catch (e) { btn.disabled = false; msg.style.color = 'var(--red)'; msg.textContent = `Error de impresión: ${e.message}`; }
    });
    render();
  }

  // ctx: { onClose }. Pide al servidor los datos (sin costos) y abre la vista previa antes de imprimir.
  window.printUnitLabels = async function printUnitLabels(unitIds, ctx = {}) {
    const ids = [...new Set((unitIds || []).map(Number).filter(n => Number.isInteger(n) && n > 0))];
    if (!ids.length) { if (typeof toast === 'function') toast('Selecciona al menos un equipo', 'w'); return; }
    if (ids.length > 200) { if (typeof toast === 'function') toast('Imprime hasta 200 equipos por lote', 'w'); return; }
    try { await labelState(); } catch (e) { if (typeof toast === 'function') toast(e.message, 'err'); return; }
    const res = await window.api.unitQr.labelData({ requestUserId: user()?.id, unitIds: ids }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok || !res.data.length) { if (typeof toast === 'function') toast(res?.error || 'No se encontraron los equipos', 'err'); return; }
    previewModal(ctx, res.data);
  };

  // Lectura: un lector físico escribe el código; también se puede pegar o teclear a mano.
  window.isUnitQr = code => QR_PATTERN.test(String(code || ''));
  window.resolveUnitQr = async function resolveUnitQr(code) {
    const res = await window.api.unitQr.resolve({ requestUserId: user()?.id, code: String(code || '').trim() }).catch(() => null);
    return res?.ok ? res.data.unitId : null;
  };
  // Abre la ficha desde un código escaneado; si no es válido lo dice sin dar pistas.
  window.openUnitFromQr = async function openUnitFromQr(code, ctx = {}) {
    const unitId = await window.resolveUnitQr(code);
    if (!unitId) { if (typeof toast === 'function') toast('Código no reconocido', 'err'); return false; }
    window.openUnitProfile?.({ unitId, title: `Equipo #${unitId}`, onClose: ctx.onClose });
    return true;
  };
})();
