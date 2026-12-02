#!/usr/bin/env node
'use strict';
require('./runner-electron-profile.cjs')();

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: Boolean(process.env.VELO_IMPORT_PREVIEW_PATH), width: 1100, height: 900, webPreferences: { contextIsolation: false, nodeIntegration: false } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,<html><body><div id="modal-host"></div></body></html>');
    await win.webContents.insertCSS(fs.readFileSync(path.join(__dirname, '..', 'src/css/styles.css'), 'utf8'));
    await win.webContents.executeJavaScript(`
      window._currentUser = { id: 4, role: 'admin' }; window.__calls = []; window.__toasts = []; window.__mode = 'errors'; window.__confirmFail = null;
      window.toast = (m, t) => window.__toasts.push([m, t]); window.reloadProducts = async () => { window.__calls.push(['reload']); };
      window.openModal = html => { document.getElementById('modal-host').innerHTML = '<div id="modal-ov">' + html + '</div>'; }; window.closeModal = () => { document.getElementById('modal-host').innerHTML = ''; };
      const row = (line, status, errors, warnings, extra = {}) => ({ line, status, errors, warnings, marca: 'APPLE', modelo: 'IPHONE 14', imei: '49015420323751' + line, serial: '', newModel: false, ...extra });
      const previews = {
        errors: { token: 'tok1', file: 'equipos.xlsx', createModels: false, columns: { recognized: ['marca'], unknown: ['Color favorito'], notes: ['La columna de costo se ignoró: tu usuario no puede ver ni registrar costos.'] }, counts: { total: 4, ok: 1, warning: 1, error: 2, newModels: 1 },
          rows: [row(2, 'ok', [], []), row(3, 'warning', [], ['El proveedor «X» no existe; se importa sin proveedor'], { newModel: true }), row(4, 'error', ['IMEI no válido (15 dígitos con dígito verificador correcto)'], []), row(5, 'error', ['«490154203237185» ya está registrado'], [])] },
        clean: { token: 'tok2', file: 'limpio.csv', createModels: true, columns: { recognized: ['marca'], unknown: [], notes: [] }, counts: { total: 2, ok: 2, warning: 0, error: 0, newModels: 0 }, rows: [row(2, 'ok', [], []), row(3, 'ok', [], [])] },
      };
      window.api = { unitImport: {
        template: async d => { window.__calls.push(['template', d.requestUserId]); return { ok: true, path: '/tmp/x.xlsx' }; },
        preview: async d => { window.__calls.push(['preview', d.createModels]); return window.__mode === 'cancel' ? { ok: false, canceled: true } : window.__mode === 'bad' ? { ok: false, error: 'Faltan columnas obligatorias: Marca' } : { ok: true, data: previews[window.__mode] }; },
        confirm: async d => { window.__calls.push(['confirm', d]); return window.__confirmFail ? { ok: false, error: window.__confirmFail } : { ok: true, data: { created: d.onlyValid ? 2 : 2, modelsCreated: 1, skipped: d.onlyValid ? 2 : 0 } }; },
      } };
      true;`);
    await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, '..', 'src/js/inventario-importar.js'), 'utf8') + '\n;true;');
    const r = await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 25) => new Promise(res => setTimeout(res, ms)); const text = () => document.getElementById('modal-ov').textContent; const $ = id => document.getElementById(id);
      openUnitImport(); const start = text();
      $('ui-template').click(); await wait();
      $('ui-models').checked = true; $('ui-models').dispatchEvent(new Event('change'));
      window.__mode = 'bad'; $('ui-pick').click(); await wait(); const badRead = text();
      window.__mode = 'cancel'; $('ui-pick').click(); await wait(); const afterCancel = !!$('ui-pick') && !text().includes('fila(s)');
      window.__mode = 'errors'; $('ui-pick').click(); await wait(); const preview = text(); const previewCall = window.__calls.filter(c => c[0] === 'preview').pop();
      const defaultFilter = $('ui-filter').value; const disabledWithErrors = $('ui-go').disabled; const goLabel = $('ui-go').textContent;
      $('ui-filter').value = 'ok'; $('ui-filter').dispatchEvent(new Event('change')); const okOnly = text().includes('Listo') && !text().includes('ya está registrado');
      $('ui-only').click(); const enabledAfter = !$('ui-go').disabled; const goLabel2 = $('ui-go').textContent;
      window.__confirmFail = 'La vista previa venció; vuelve a elegir el archivo'; $('ui-go').click(); await wait(); const failText = text(); const stillPreview = !!$('ui-go');
      window.__confirmFail = null; $('ui-go').click(); await wait(40); const done = text(); const confirmCall = window.__calls.filter(c => c[0] === 'confirm').pop()[1]; const reloaded = window.__calls.some(c => c[0] === 'reload');
      // Archivo limpio: se importa todo sin la casilla de omitir.
      openUnitImport(); window.__mode = 'clean'; $('ui-pick').click(); await wait(); const clean = { onlyBox: !!$('ui-only'), label: $('ui-go').textContent, enabled: !$('ui-go').disabled };
      $('ui-back').click(); const backToStart = !!$('ui-pick');
      return { start, badRead, afterCancel, preview, previewCall, defaultFilter, disabledWithErrors, goLabel, okOnly, enabledAfter, goLabel2, failText, stillPreview, done, confirmCall, reloaded, clean, backToStart, calls: window.__calls.map(c => c[0]) };
    })()`);
    assert.ok(r.start.includes('nada se guarda hasta confirmar') || r.start.includes('nada se guarda'), 'avisa que no se guarda nada antes de confirmar'); assert.ok(r.start.includes('Descargar plantilla') && r.start.includes('nunca se modifican'));
    assert.ok(r.badRead.includes('Faltan columnas obligatorias: Marca'), 'muestra el error de lectura'); assert.ok(r.afterCancel, 'cancelar el selector no cambia nada');
    assert.deepEqual(r.previewCall, ['preview', true], 'envía si se autorizó crear modelos');
    assert.ok(r.preview.includes('4 fila(s)') && r.preview.includes('Listas: 1') && r.preview.includes('Con error: 2') && r.preview.includes('Color favorito') && r.preview.includes('ignoró'), 'resume y avisa de columnas ignoradas');
    assert.equal(r.defaultFilter, 'error', 'con errores muestra primero los errores'); assert.ok(r.preview.includes('IMEI no válido') && r.preview.includes('ya está registrado'));
    assert.equal(r.disabledWithErrors, true); assert.ok(r.goLabel.includes('Corrige los errores'), 'con errores no se puede importar todo'); assert.ok(r.okOnly); assert.equal(r.enabledAfter, true); assert.ok(r.goLabel2.includes('Importar 2 equipo(s)'));
    assert.ok(r.failText.includes('venció') && r.stillPreview, 'si el servidor falla, se queda en la vista previa con el mensaje');
    assert.deepEqual(r.confirmCall, { requestUserId: 4, token: 'tok1', onlyValid: true }); assert.ok(r.done.includes('2 equipo(s)') && r.done.includes('2 fila(s) omitida(s)') && r.done.includes('auditoría')); assert.ok(r.reloaded, 'recarga el catálogo');
    assert.deepEqual(r.clean, { onlyBox: false, label: 'Importar 2 equipo(s)', enabled: true }); assert.ok(r.backToStart);
    if (process.env.VELO_IMPORT_PREVIEW_PATH) {
      await win.webContents.executeJavaScript(`openUnitImport(); window.__mode = 'errors'; document.getElementById('ui-pick').click();`);
      await new Promise(resolve => setTimeout(resolve, 400));
      fs.writeFileSync(process.env.VELO_IMPORT_PREVIEW_PATH, (await win.webContents.capturePage()).toPNG());
    }
    console.log('✓ Importación de equipos: plantilla, vista previa por fila, errores, importar solo válidas, confirmación y resultado');
  } finally { win.destroy(); app.quit(); }
}).catch(error => { console.error(error); app.exit(1); });
