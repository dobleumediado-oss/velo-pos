#!/usr/bin/env node
'use strict';
require('./runner-electron-profile.cjs')();

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: Boolean(process.env.VELO_PROFILE_PREVIEW_PATH), width: 1100, height: 860, webPreferences: { contextIsolation: false, nodeIntegration: false } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,<html><body><div id="modal-host"></div></body></html>');
    await win.webContents.insertCSS(fs.readFileSync(path.join(__dirname, '..', 'src/css/styles.css'), 'utf8'));
    await win.webContents.executeJavaScript(`
      window._currentUser = { id: 4, role: 'admin' };
      window.__toasts = []; window.__calls = []; window.__closed = 0; window.__lifecycle = 0;
      window.toast = (m, t) => window.__toasts.push([m, t]);
      window.fmt = n => 'RD$ ' + Number(n).toFixed(2);
      window.openModal = html => { document.getElementById('modal-host').innerHTML = '<div id="modal-ov">' + html + '</div>'; };
      window.closeModal = () => { document.getElementById('modal-host').innerHTML = ''; };
      window.openUnitLifecycle = ctx => { window.__lifecycle++; ctx.onClose && ctx.onClose(); };
      window.__profile = { unit: { id: 5, imei: '350000000000001', imei2: '350000000000099', serial: null, receivedAt: '2026-11-20 09:00:00', missing: false, blockedBy: null, state: 'disponible', stateLabel: 'Disponible',
          product: { id: 2, name: 'iPhone ficticio', code: 'IP-1', brand: 'Marca', model: 'M1' }, location: { branchId: 1, branch: 'Principal ficticia' } },
        specs: { condition: 'usado', grade: 'A', color: 'Negro', capacity: '128 GB', batteryHealth: 88, batteryCapacityMah: null, refurbStatus: null, saleDescription: null, notes: null, advanced: [{ label: 'Tipo de SIM', value: 'Dual SIM' }, { label: 'Ubicación física', value: 'Vitrina 2' }] },
        repairs: [{ number: 'SRV-000007', workflow_status: 'entregado', problem: 'No carga', diagnosis: 'Puerto sucio', created_at: '2026-11-25 10:00:00', parent_order_id: null }],
        costs: { visible: true, unitCost: 600, listPriceGross: 1180, listPriceNet: 1000, potentialProfit: 400, marginPct: 40, markupPct: 66.67, note: 'Beneficio potencial sobre el precio de lista sin impuestos. No es una ganancia realizada.' },
        movements: { events: [{ created_at: '2026-11-20 09:00:00', from_label: null, to_label: 'Disponible', reason: 'Ingreso del equipo', user_name: 'Ana' }], transfers: [] },
        warranty: { supplierUntil: '2099-01-01', supplierState: 'vigente', customerUntil: null, customerState: null, claims: 0 },
        commercial: { purchase: { orderId: 12, supplier: 'PROVEEDOR FICTICIO', date: '2026-11-19 08:00:00' }, sales: [], tradeIn: null },
        audit: [], sections: { photosAndDocuments: false } };
      window.api = { productUnitProfile: { get: async d => { window.__calls.push(d); return { ok: true, data: window.__profile }; } } };
      true;`);
    await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, '..', 'src/js/inventario-ficha.js'), 'utf8') + '\n;true;');
    const r = await win.webContents.executeJavaScript(`(async () => {
      const text = () => document.getElementById('modal-ov').textContent;
      await openUnitProfile({ unitId: 5, title: '350000000000001', onClose: () => { window.__closed++; } });
      const tabs = [...document.querySelectorAll('[data-ficha-tab]')].map(b => b.textContent);
      const resumen = text();
      const go = key => document.querySelector('[data-ficha-tab="' + key + '"]').click();
      go('especificaciones'); const specs = text();
      go('costos'); const costosVisible = text();
      go('reparaciones'); const reparaciones = text();
      go('garantia'); const garantia = text();
      go('comercial'); const comercial = text();
      go('auditoria'); const auditoria = text();
      // Sin permiso: el servidor no manda costos y la pantalla lo explica sin mostrar ceros.
      window.__profile = { ...window.__profile, costs: { visible: false } };
      await openUnitProfile({ unitId: 5, title: 'x', tab: 'costos', onClose: () => { window.__closed++; } });
      const costosLocked = text();
      go('resumen'); document.getElementById('uf-state').click();   // abre el estado y vuelve a la ficha
      const afterState = text();
      document.getElementById('uf-close').click();
      return { tabs, resumen, specs, costosVisible, reparaciones, garantia, comercial, auditoria, costosLocked, afterState, closed: window.__closed, lifecycle: window.__lifecycle, call: window.__calls[0] };
    })()`);
    assert.deepEqual(r.tabs, ['Resumen', 'Especificaciones', 'Diagnóstico y reparaciones', 'Costos y rentabilidad', 'Movimientos', 'Garantía', 'Historial comercial', 'Auditoría']);
    assert.ok(!r.tabs.some(t => /foto|document/i.test(t)), 'no hay pestaña de fotos mientras no exista la función');
    assert.ok(r.resumen.includes('iPhone ficticio') && r.resumen.includes('Principal ficticia') && r.resumen.includes('350000000000001'));
    assert.ok(r.resumen.includes('IMEI secundario') && r.resumen.includes('350000000000099'), 'el resumen muestra el IMEI secundario');
    assert.ok(r.specs.includes('Registro avanzado') && r.specs.includes('Tipo de SIM') && r.specs.includes('Dual SIM') && r.specs.includes('Vitrina 2'), 'las especificaciones muestran el registro avanzado');
    assert.ok(r.costosVisible.includes('RD$ 400.00') && r.costosVisible.includes('40%') && r.costosVisible.includes('No es una ganancia realizada'));
    assert.ok(r.reparaciones.includes('SRV-000007') && r.reparaciones.includes('Puerto sucio'));
    assert.ok(r.garantia.includes('Vigente') && r.garantia.includes('Sin garantía registrada') && r.garantia.includes('nunca en la compra'));
    assert.ok(r.comercial.includes('OC #12') && r.comercial.includes('no se ha vendido'));
    assert.ok(r.auditoria.includes('Sin acciones auditadas'));
    assert.ok(r.costosLocked.includes('Ver costos y márgenes') && !r.costosLocked.includes('RD$'), 'sin permiso no se muestra ningún monto');
    assert.equal(r.lifecycle, 1); assert.ok(r.afterState.includes('Ficha del equipo'), 'al cerrar el estado regresa a la ficha');
    assert.equal(r.closed, 1); assert.deepEqual(r.call, { requestUserId: 4, unitId: 5 });
    if (process.env.VELO_PROFILE_PREVIEW_PATH) {
      await win.webContents.executeJavaScript(`openUnitProfile({ unitId: 5, title: '350000000000001' }).then(() => document.querySelector('[data-ficha-tab="comercial"]').click())`);
      await new Promise(resolve => setTimeout(resolve, 300));
      fs.writeFileSync(process.env.VELO_PROFILE_PREVIEW_PATH, (await win.webContents.capturePage()).toPNG());
    }
    console.log('✓ Ficha 360°: pestañas reales, costos solo con permiso, sin montos ni ceros inventados y navegación de regreso');
  } finally { win.destroy(); app.quit(); }
}).catch(error => { console.error(error); app.exit(1); });
