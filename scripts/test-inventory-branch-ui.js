#!/usr/bin/env node
'use strict';
require('./runner-electron-profile.cjs')();

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1280, height: 860, webPreferences: { contextIsolation: false, nodeIntegration: false } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,<html><body><div id="modal-host"></div></body></html>');
    await win.webContents.insertCSS(fs.readFileSync(path.join(__dirname, '..', 'src/css/styles.css'), 'utf8'));
    await win.webContents.executeJavaScript(`
      window._currentUser = { id: 7, role: 'admin' };
      window.DB = { products: [{ id: 5, name: 'Cargador ficticio' }] };
      window.__toasts = []; window.__calls = [];
      window.toast = (m, t) => window.__toasts.push([m, t]);
      window.reloadProducts = async () => {};
      window.openModal = html => { document.getElementById('modal-host').innerHTML = '<div id="modal-ov">' + html + '</div>'; };
      window.closeModal = () => { document.getElementById('modal-host').innerHTML = ''; };
      window.__status = { active: false, openedBranchId: null, canOpen: true,
        branches: [{ id: 1, name: 'Principal ficticia', active: true }, { id: 2, name: 'Cerrada', active: false }],
        terminals: [{ terminalId: 'terminal-ficticia-1', branchId: null, current: true }],
        reconciliation: { ok: true, issues: [] }, reservations: [{ kind: 'checkout', id: 1 }], totals: { productsWithStock: 3, unitsInStock: 2 } };
      window.api = { inventoryBranch: {
        status: async () => ({ ok: true, data: window.__status }),
        activate: async data => { window.__calls.push(['activate', data]); return { ok: true, data: { backupFile: 'respaldo-ficticio.db' } }; },
        assignTerminal: async data => { window.__calls.push(['assign', data]); return { ok: true }; },
      } };
      true;`);
    await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, '..', 'src/js/inventario-sucursales.js'), 'utf8') + '\n;true;');
    const result = await win.webContents.executeJavaScript(`(async () => {
      await openInvBranchPanel();
      const text = document.getElementById('modal-ov').textContent;
      const options = [...document.querySelectorAll('#ibr-branch option')].map(o => o.textContent);
      const wrong = (() => { document.getElementById('ibr-confirm').value = 'si'; document.getElementById('ibr-go').click(); return document.getElementById('ibr-msg').textContent; })();
      const callsAfterWrong = window.__calls.length;
      document.getElementById('ibr-confirm').value = 'ACTIVAR'; document.getElementById('ibr-go').click();
      await new Promise(r => setTimeout(r, 10));
      const activated = window.__calls.find(c => c[0] === 'activate')?.[1];
      // Con inconsistencias el botón queda bloqueado y se explican.
      window.__status = { ...window.__status, canOpen: false, reconciliation: { ok: false, issues: [{ productId: 5, reason: 'reservations_exceed_stock', physical: 1, checkoutReserved: 3, serviceReserved: 0 }] } };
      await openInvBranchPanel();
      const blocked = { disabled: document.getElementById('ibr-go').disabled, mentions: document.getElementById('modal-ov').textContent.includes('Cargador ficticio') };
      // Activo: terminales reasignables.
      window.__status = { active: true, openedBranchId: 1, branches: window.__status.branches, terminals: [{ terminalId: 'terminal-ficticia-1', branchId: 1, current: true }] };
      await openInvBranchPanel();
      const select = document.querySelector('select[data-terminal]'); select.value = '1'; select.dispatchEvent(new Event('change'));
      await new Promise(r => setTimeout(r, 10));
      return { text, options, wrong, callsAfterWrong, activated, blocked, assigned: window.__calls.find(c => c[0] === 'assign')?.[1], toasts: window.__toasts };
    })()`);
    assert.ok(result.text.includes('no se deshace') && result.text.includes('respaldo completo'), 'explica que es irreversible y que hay respaldo');
    assert.deepEqual(result.options, ['Principal ficticia'], 'solo ofrece sucursales activas');
    assert.ok(result.wrong.includes('ACTIVAR') && result.callsAfterWrong === 0, 'sin confirmación exacta no llama al servidor');
    assert.deepEqual(result.activated, { requestUserId: 7, branchId: 1, confirm: 'ACTIVAR' });
    assert.equal(result.blocked.disabled, true, 'bloquea la activación si hay inconsistencias');
    assert.ok(result.blocked.mentions, 'nombra el producto con inconsistencia');
    assert.deepEqual(result.assigned, { requestUserId: 7, terminalId: 'terminal-ficticia-1', branchId: 1 });
    assert.ok(result.toasts.some(t => String(t[0]).includes('respaldo-ficticio.db')), 'informa el respaldo creado');
    console.log('✓ Interfaz de sucursales: activación con confirmación, bloqueo por inconsistencias y asignación de terminales');
  } finally {
    win.destroy();
    app.quit();
  }
}).catch(error => { console.error(error); app.exit(1); });
