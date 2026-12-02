#!/usr/bin/env node
'use strict';
require('./runner-electron-profile.cjs')();

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: Boolean(process.env.VELO_LABELS_PREVIEW_PATH), width: 1000, height: 900, webPreferences: { contextIsolation: false, nodeIntegration: false } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,<html><body><div id="modal-host"></div></body></html>');
    await win.webContents.insertCSS(fs.readFileSync(path.join(__dirname, '..', 'src/css/styles.css'), 'utf8'));
    await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, '..', 'src/vendor/qrcode/qrcode.js'), 'utf8') + '\n;true;');
    await win.webContents.executeJavaScript(`
      window._currentUser = { id: 2, role: 'admin' }; window.CFG = {}; window.fmt = n => 'RD$ ' + Number(n).toFixed(2);
      window.__calls = []; window.__printed = []; window.__toasts = []; window.__closed = 0; window.__profiles = []; window.__audit = []; window.__resolve = { 'VELO-U1-5-ABCDEF12': 5 };
      window.toast = (m, t) => window.__toasts.push([m, t]);
      window.openModal = html => { document.getElementById('modal-host').innerHTML = '<div id="modal-ov">' + html + '</div>'; }; window.closeModal = () => { document.getElementById('modal-host').innerHTML = ''; };
      // Motor de etiquetas existente (simulado con su misma interfaz): diseño, perfil, medidas y armado por filas.
      window._bcState = { selPrinter: 'ZDesigner ZD220', printers: [{ name: 'ZDesigner ZD220' }], mediaMode: 'gap' }; window.__fits = true;
      window.renderBarcode = async () => {}; window._bcEffectiveDesign = () => ({ labelW: 50, labelH: 30, paddingMm: 1, offsetXmm: 0, offsetYmm: 0 }); window._bcPrinterProfile = () => ({ widthMm: 100 });
      window.calculateLabelLayout = () => ({ labelW: 50, labelH: 30, gapMm: 2, mediaWidthMm: 100, rowHeightMm: 32, fitsMedia: window.__fits, availableWidthMm: 40 });
      window._bcBuildLabelsHTML = (items, o) => '<!DOCTYPE html><html><body style="margin:0;display:flex;flex-wrap:wrap;gap:6px;padding:8px;background:#eee">' + items.flatMap(i => Array.from({ length: i.qty }, () => o.markup(i.product))).join('') + '</body></html>';
      window.printLabelBatch = async d => { window.__printed.push(d); return { ok: true }; };
      window.openUnitProfile = d => window.__calls.push(['profile', d.unitId]);
      window.api = { audit: { log: async d => { window.__audit.push(d); } }, unitQr: {
        labelData: async d => { window.__calls.push(['data', d.unitIds]); return { ok: true, data: d.unitIds.map(id => ({ unitId: id, qr: 'VELO-U1-' + id + '-ABCDEF1' + id, name: 'iPhone ficticio', brand: 'APPLE', model: 'iPhone 14 Pro', sku: 'IP14', variant: '256 GB · Morado', condition: 'usado · Grado A', battery: 91, imei: '35000000000000' + id, serial: '', price: 25000 })) }; },
        resolve: async d => (window.__resolve[d.code] ? { ok: true, data: { unitId: window.__resolve[d.code] } } : { ok: false, error: 'Código no reconocido' }) } };
      true;`);
    await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, '..', 'src/js/inventario-etiquetas.js'), 'utf8') + '\n;true;');
    const r = await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 30) => new Promise(res => setTimeout(res, ms)); const frame = () => document.getElementById('ul-frame').srcdoc;
      await printUnitLabels([5, 5, 6, 'x', -1], { onClose: () => { window.__closed++; } }); await wait();
      const asked = window.__calls.find(c => c[0] === 'data')[1]; const html1 = frame(); const total1 = document.getElementById('ul-total').textContent;
      const copies = document.getElementById('ul-copies'); copies.value = '3'; copies.dispatchEvent(new Event('input')); const total3 = document.getElementById('ul-total').textContent; const labels3 = (frame().match(/class="vp-label"/g) || []).length;
      const price = document.getElementById('ul-price'); price.checked = false; price.dispatchEvent(new Event('change')); const noPrice = !frame().includes('RD$');
      price.checked = true; price.dispatchEvent(new Event('change'));
      // No cabe en el medio: no imprime.
      window.__fits = false; document.getElementById('ul-print').click(); const noFit = document.getElementById('ul-msg').textContent; const printedNoFit = window.__printed.length; window.__fits = true;
      document.getElementById('ul-print').click(); await wait(60);
      const job = window.__printed[0]; const qrs = (job.html.match(/<svg/g) || []).length;
      // Permiso y estado de la impresora.
      window._currentUser = { id: 9, role: 'cajero' }; await printUnitLabels([5]); const noPerm = window.__toasts[window.__toasts.length - 1][0];
      window._currentUser = { id: 2, role: 'admin' }; window._bcState.printers = []; await printUnitLabels([5]); const noPrinter = window.__toasts[window.__toasts.length - 1][0]; window._bcState.printers = [{ name: 'ZDesigner ZD220' }];
      // Lectura del QR.
      const patterns = [isUnitQr('VELO-U1-5-ABCDEF12'), isUnitQr(' velo-u1-12-0a1b2c3d '), isUnitQr('350000000000001'), isUnitQr('VELO-U1-5-XYZ'), isUnitQr(''), isUnitQr(null)];
      const okOpen = await openUnitFromQr('VELO-U1-5-ABCDEF12'); const badOpen = await openUnitFromQr('VELO-U1-6-ABCDEF12'); const profileCalls = window.__calls.filter(c => c[0] === 'profile');
      const a = buildUnitLabelsHtml([{ unitId: 1, qr: 'VELO-U1-1-AAAAAAAA', name: 'x' }], { copies: 1 }).html, b = buildUnitLabelsHtml([{ unitId: 1, qr: 'VELO-U1-1-AAAAAAAA', name: 'x' }], { copies: 1 }).html, c = buildUnitLabelsHtml([{ unitId: 2, qr: 'VELO-U1-2-BBBBBBBB', name: 'x' }], { copies: 1 }).html;
      return { asked, html1, total1, total3, labels3, noPrice, noFit, printedNoFit, job: { printer: job.printerName, width: job.widthMm, height: job.heightMm, userId: job.userId, labels: (job.html.match(/class="vp-label"/g) || []).length, qrs, hasCost: /costo|cost/i.test(job.html) }, closed: window.__closed, audit: window.__audit[0], toast: window.__toasts.find(t => String(t[0]).includes('enviadas')), noPerm, noPrinter, patterns, okOpen, badOpen, profileCalls, badToast: window.__toasts[window.__toasts.length - 1][0], stable: a === b && a !== c };
    })()`);
    assert.deepEqual(r.asked, [5, 6], 'pide solo equipos válidos y sin repetir');
    assert.ok(r.html1.includes('IMEI 350000000000005') && r.html1.includes('iPhone 14 Pro') && r.html1.includes('256 GB · Morado') && r.html1.includes('Batería 91%') && r.html1.includes('RD$ 25000.00') && r.html1.includes('<svg'));
    assert.equal(r.total1, '2 equipo(s) × 1 = 2 etiqueta(s)'); assert.equal(r.total3, '2 equipo(s) × 3 = 6 etiqueta(s)'); assert.equal(r.labels3, 6); assert.ok(r.noPrice, 'se puede ocultar el precio');
    assert.ok(r.noFit.includes('no cabe') && r.printedNoFit === 0, 'si no cabe en el medio no imprime');
    assert.deepEqual(r.job, { printer: 'ZDesigner ZD220', width: 100, height: 32, userId: 2, labels: 6, qrs: 6, hasCost: false }, 'usa la impresora de etiquetas, el medio calibrado y un QR por etiqueta, sin costos');
    assert.equal(r.closed, 1); assert.equal(r.audit.action, 'barcode_print'); assert.ok(r.audit.detail.includes('6 etiquetas de equipos con QR')); assert.ok(r.toast);
    assert.ok(r.noPerm.includes('no tiene acceso a las etiquetas')); assert.ok(r.noPrinter.includes('ya no está instalada'));
    assert.deepEqual(r.patterns, [true, true, false, false, false, false]); assert.equal(r.okOpen, true); assert.equal(r.badOpen, false); assert.deepEqual(r.profileCalls, [['profile', 5]]); assert.equal(r.badToast, 'Código no reconocido');
    assert.ok(r.stable, 'el QR es determinista y distinto por equipo');
    if (process.env.VELO_LABELS_PREVIEW_PATH) {
      await win.webContents.executeJavaScript(`printUnitLabels([5, 6], {})`);
      await new Promise(resolve => setTimeout(resolve, 600));
      fs.writeFileSync(process.env.VELO_LABELS_PREVIEW_PATH, (await win.webContents.capturePage()).toPNG());
    }
    console.log('✓ Etiquetas de equipos: QR firmado, vista previa, copias y precio opcional, impresión con el motor existente y lectura del código');
  } finally { win.destroy(); app.quit(); }
}).catch(error => { console.error(error); app.exit(1); });
