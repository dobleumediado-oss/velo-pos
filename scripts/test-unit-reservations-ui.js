#!/usr/bin/env node
'use strict';
require('./runner-electron-profile.cjs')();

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: Boolean(process.env.VELO_RESERV_PREVIEW_PATH), width: 1100, height: 900, webPreferences: { contextIsolation: false, nodeIntegration: false } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,<html><body><div id="modal-host"></div></body></html>');
    await win.webContents.insertCSS(fs.readFileSync(path.join(__dirname, '..', 'src/css/styles.css'), 'utf8'));
    await win.webContents.executeJavaScript(`
      window._currentUser = { id: 4, role: 'cajero' }; window.__calls = []; window.__closed = 0; window.__toasts = []; window.__fail = null;
      window.toast = (m, t) => window.__toasts.push([m, t]); window.reloadProducts = async () => {};
      window.openModal = html => { document.getElementById('modal-host').innerHTML = '<div id="modal-ov">' + html + '</div>'; }; window.closeModal = () => { document.getElementById('modal-host').innerHTML = ''; };
      window.DB = { customers: [{ id: 1, name: 'Consumidor Final', active: 1 }, { id: 7, name: 'Ana Pérez', rnc: '00112345678', active: 1 }, { id: 8, name: 'Anabel Inactiva', active: 0 }, { id: 9, name: 'Ana Caminante', active: 1, is_walk_in: 1 }] };
      const active = { id: 31, unitId: 5, customerId: 7, customer: 'Ana Pérez', status: 'activa', expiresAt: '2026-12-05 10:00:00', notes: 'Pasa el viernes', createdAt: '2026-12-02 09:00:00', createdBy: 'Vendedor', imei: '350000000000001', product: 'iPhone ficticio', hoursLeft: 4 };
      window.api = { unitReservations: {
        create: async d => { window.__calls.push(['create', d]); return window.__fail ? { ok: false, error: window.__fail } : { ok: true, data: active }; },
        cancel: async d => { window.__calls.push(['cancel', d]); return { ok: true, data: { ...active, status: 'cancelada' } }; },
        list: async d => { window.__calls.push(['list', d.status]); return { ok: true, data: d.status === 'activa' ? [active] : [{ ...active, id: 32, status: 'cancelada', cancelReason: 'Cliente desistió' }] }; },
      } };
      true;`);
    await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, '..', 'src/js/inventario-reservas.js'), 'utf8') + '\n;true;');
    const r = await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 20) => new Promise(res => setTimeout(res, ms)); const text = () => document.getElementById('modal-ov').textContent;
      openUnitReservation({ unitId: 5, title: '350000000000001', onClose: () => { window.__closed++; } });
      const noteShown = text().includes('no registra depósitos');
      const search = document.getElementById('rv-search'); search.value = 'a'; search.dispatchEvent(new Event('input')); const tooShort = document.querySelectorAll('[data-rv-pick]').length;
      search.value = 'ana'; search.dispatchEvent(new Event('input')); const matches = [...document.querySelectorAll('[data-rv-pick]')].map(b => b.dataset.rvName);   // sin consumidor final, inactivos ni cliente de paso
      document.getElementById('rv-go').click(); const noCustomer = document.getElementById('rv-msg').textContent;
      document.querySelector('[data-rv-pick="7"]').click();
      document.getElementById('rv-days').value = '45'; document.getElementById('rv-go').click(); const badDays = document.getElementById('rv-msg').textContent; const callsBefore = window.__calls.length;
      document.getElementById('rv-days').value = '2'; document.getElementById('rv-notes').value = 'Pasa el viernes';
      window.__fail = 'El equipo ya tiene una reserva activa'; document.getElementById('rv-go').click(); await wait(); const serverError = document.getElementById('rv-msg').textContent; const stillOpen = !!document.getElementById('rv-go') && !document.getElementById('rv-go').disabled;
      window.__fail = null; document.getElementById('rv-go').click(); await wait(40);
      const created = window.__calls.filter(c => c[0] === 'create').map(c => c[1]); const closedAfterCreate = window.__closed;
      // Ver y cancelar una reserva activa.
      openUnitReservation({ unitId: 5, title: 'x', reservation: { id: 31, unitId: 5, customer: 'Ana Pérez', expiresAt: '2026-12-05 10:00:00', hoursLeft: 4, createdBy: 'Vendedor', createdAt: '2026-12-02 09:00:00', notes: 'Pasa el viernes' }, onClose: () => { window.__closed++; } });
      const view = text(); document.getElementById('rv-cancel').click(); const noReason = document.getElementById('rv-msg').textContent;
      document.getElementById('rv-reason').value = 'Cliente desistió'; document.getElementById('rv-cancel').click(); await wait(40);
      // Lista de reservas.
      openReservationsList(); await wait(); const list = text();
      const sel = document.getElementById('rvl-status'); sel.value = 'cancelada'; sel.dispatchEvent(new Event('change')); await wait(); const canceled = text();
      return { noteShown, tooShort, matches, noCustomer, badDays, callsBefore, serverError, stillOpen, created, closedAfterCreate, view, noReason, calls: window.__calls, list, canceled, closed: window.__closed };
    })()`);
    assert.ok(r.noteShown, 'aclara que no registra depósitos'); assert.equal(r.tooShort, 0); assert.deepEqual(r.matches, ['Ana Pérez'], 'solo clientes registrados y activos');
    assert.ok(r.noCustomer.includes('cliente')); assert.ok(r.badDays.includes('1 a 30') && r.callsBefore === 0, 'valida antes de llamar al servidor');
    assert.ok(r.serverError.includes('ya tiene una reserva activa') && r.stillOpen, 'muestra el error del servidor y deja reintentar');
    assert.equal(r.created.length, 2); assert.deepEqual(r.created[1], { requestUserId: 4, unitId: 5, customerId: 7, days: 2, notes: 'Pasa el viernes' }); assert.equal(r.closedAfterCreate, 1, 'al reservar regresa a la ficha');
    assert.ok(r.view.includes('Ana Pérez') && r.view.includes('4 h') && r.view.includes('Solo este cliente puede facturar'));
    assert.ok(r.noReason.includes('motivo')); assert.deepEqual(r.calls.find(c => c[0] === 'cancel')[1], { requestUserId: 4, id: 31, reason: 'Cliente desistió' });
    assert.ok(r.list.includes('iPhone ficticio') && r.list.includes('Ver / cancelar')); assert.ok(r.canceled.includes('Cliente desistió') && !r.canceled.includes('Ver / cancelar'));
    if (process.env.VELO_RESERV_PREVIEW_PATH) {
      await win.webContents.executeJavaScript(`openUnitReservation({ unitId: 5, title: '350000000000001' }); (() => { const s = document.getElementById('rv-search'); s.value = 'ana'; s.dispatchEvent(new Event('input')); document.querySelector('[data-rv-pick="7"]').click(); })()`);
      await new Promise(resolve => setTimeout(resolve, 300));
      fs.writeFileSync(process.env.VELO_RESERV_PREVIEW_PATH, (await win.webContents.capturePage()).toPNG());
    }
    console.log('✓ Reservas de equipos: elegir cliente registrado, validar, reservar, ver y cancelar con motivo, y lista por estado');
  } finally { win.destroy(); app.quit(); }
}).catch(error => { console.error(error); app.exit(1); });
