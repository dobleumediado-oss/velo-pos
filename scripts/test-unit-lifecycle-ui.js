#!/usr/bin/env node
'use strict';
require('./runner-electron-profile.cjs')();

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: Boolean(process.env.VELO_LIFECYCLE_PREVIEW_PATH), width: 1000, height: 800, webPreferences: { contextIsolation: false, nodeIntegration: false } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,<html><body><div id="modal-host"></div></body></html>');
    await win.webContents.insertCSS(fs.readFileSync(path.join(__dirname, '..', 'src/css/styles.css'), 'utf8'));
    await win.webContents.executeJavaScript(`
      window._currentUser = { id: 3, role: 'cajero' };
      window.__calls = []; window.__toasts = []; window.__closed = 0;
      window.toast = (m, t) => window.__toasts.push([m, t]);
      window.reloadProducts = async () => {};
      window.openModal = html => { document.getElementById('modal-host').innerHTML = '<div id="modal-ov">' + html + '</div>'; };
      window.closeModal = () => { document.getElementById('modal-host').innerHTML = ''; };
      window.__data = { unitId: 8, state: 'disponible', label: 'Disponible', blockedBy: null,
        allowed: [{ key: 'en_diagnostico', label: 'En diagnóstico', adminOnly: false }, { key: 'dado_de_baja', label: 'Dado de baja', adminOnly: true }],
        timeline: [{ id: 1, created_at: '2026-12-01 10:00:00', from_label: null, to_label: 'Disponible', reason: 'Ingreso del equipo', user_name: 'Ana' }] };
      window.api = { productUnitLifecycle: {
        get: async () => ({ ok: true, data: window.__data }),
        transition: async d => { window.__calls.push(d);
          return { ok: true, data: { ...window.__data, state: d.toState, label: 'En diagnóstico', allowed: [],
            timeline: [{ id: 2, created_at: '2026-12-01 11:00:00', from_label: 'Disponible', to_label: 'En diagnóstico', reason: d.reason, user_name: 'Ana' }, ...window.__data.timeline] } }; },
      } };
      true;`);
    await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, '..', 'src/js/inventario-ciclo.js'), 'utf8') + '\n;true;');
    const r = await win.webContents.executeJavaScript(`(async () => {
      const wait = () => new Promise(res => setTimeout(res, 15));
      await openUnitLifecycle({ unitId: 8, title: '350000000000001', onClose: () => { window.__closed++; } });
      const options = [...document.querySelectorAll('#ulc-to option')].map(o => o.textContent);   // cajero: sin «Dado de baja»
      const hint = document.getElementById('modal-ov').textContent.includes('requiere un administrador');
      const timeline = document.getElementById('modal-ov').textContent.includes('Ingreso del equipo');
      document.getElementById('ulc-go').click();
      const noReason = document.getElementById('ulc-msg').textContent; const callsNoReason = window.__calls.length;
      document.getElementById('ulc-reason').value = 'Pasa a revisión técnica'; document.getElementById('ulc-go').click(); await wait(); await wait();
      const after = document.getElementById('modal-ov').textContent;
      const call = window.__calls[0];
      document.getElementById('ulc-close').click();
      // Bloqueado por una orden de servicio abierta: sin acciones.
      window.__data = { ...window.__data, label: 'En reparación', allowed: [], blockedBy: 'La orden de servicio SRV-000001 sigue abierta', timeline: [] };
      await openUnitLifecycle({ unitId: 8, title: 'X' });
      const blocked = { text: document.getElementById('modal-ov').textContent, go: !!document.getElementById('ulc-go') };
      return { options, hint, timeline, noReason, callsNoReason, call, after, closed: window.__closed, blocked, toasts: window.__toasts };
    })()`);
    assert.deepEqual(r.options, ['En diagnóstico'], 'un cajero no ve cambios solo para administradores');
    assert.ok(r.hint && r.timeline, 'avisa que la baja requiere administrador y muestra la línea de tiempo');
    assert.ok(r.noReason.includes('motivo') && r.callsNoReason === 0, 'exige motivo antes de llamar al servidor');
    assert.deepEqual(r.call, { requestUserId: 3, unitId: 8, toState: 'en_diagnostico', reason: 'Pasa a revisión técnica' });
    assert.ok(r.after.includes('En diagnóstico') && r.after.includes('Pasa a revisión técnica'), 'repinta el estado y la línea de tiempo nuevos');
    assert.equal(r.closed, 1, 'al cerrar regresa al listado de equipos');
    assert.ok(r.blocked.text.includes('SRV-000001') && r.blocked.go === false, 'sin acciones si hay una orden de servicio abierta');
    if (process.env.VELO_LIFECYCLE_PREVIEW_PATH) {
      await win.webContents.executeJavaScript(`openUnitLifecycle({ unitId: 8, title: '350000000000001' })`);
      await new Promise(resolve => setTimeout(resolve, 300));
      fs.writeFileSync(process.env.VELO_LIFECYCLE_PREVIEW_PATH, (await win.webContents.capturePage()).toPNG());
    }
    console.log('✓ Interfaz de estado del equipo: opciones por permiso, motivo obligatorio, línea de tiempo y bloqueo por servicio');
  } finally { win.destroy(); app.quit(); }
}).catch(error => { console.error(error); app.exit(1); });
