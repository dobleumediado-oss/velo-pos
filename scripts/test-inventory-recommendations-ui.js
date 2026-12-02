#!/usr/bin/env node
'use strict';
require('./runner-electron-profile.cjs')();

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: Boolean(process.env.VELO_RECS_PREVIEW_PATH), width: 1150, height: 1000, webPreferences: { contextIsolation: false, nodeIntegration: false } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,<html><body><div id="inv-product-filters"><input id="s"></div><div id="modal-host"></div></body></html>');
    await win.webContents.insertCSS(fs.readFileSync(path.join(__dirname, '..', 'src/css/styles.css'), 'utf8'));
    await win.webContents.executeJavaScript(`
      window._currentUser = { id: 6, role: 'admin' };
      window.__updates = []; window.__orders = []; window.__found = []; window.__toasts = []; window.__canBuy = true;
      window.toast = (m, t) => window.__toasts.push([m, t]);
      window.fmt = n => 'RD$ ' + Number(n).toFixed(2);
      window.openModal = html => { document.getElementById('modal-host').innerHTML = '<div id="modal-ov">' + html + '</div>'; };
      window.closeModal = () => { document.getElementById('modal-host').innerHTML = ''; };
      window.veloCanAccessModule = key => key === 'compras' && window.__canBuy;
      document.getElementById('s').addEventListener('input', e => window.__found.push(e.target.value));
      window.__recs = [
        { id: 1, kind: 'price_below_cost', severity: 'high', title: 'Precio por debajo del costo: Pantalla ficticia', reason: 'El precio neto de lista (50) es menor que el costo registrado (100).', impact: 250, impactLabel: 'Pérdida potencial si se vende todo', action: 'Revisar el precio o el costo del producto.', records: [{ type: 'product', id: 4, name: 'Pantalla ficticia', code: 'PA-1' }], status: 'abierta', date: '2026-12-02 08:00:00', note: '' },
        { id: 2, kind: 'overstock', severity: 'low', title: 'Exceso de inventario: Funda ficticia', reason: 'Cobertura de 400 días.', impact: null, action: 'Evaluar promoción.', records: [{ type: 'product', id: 5, name: 'Funda ficticia', code: 'FU-1' }], status: 'abierta', date: '2026-12-02 08:00:00', note: '' }];
      window.__repl = { status: 'ok', coverageDays: 30, period: { days: 90, coveredDays: 90, partial: false }, leadTime: { status: 'insufficient', reason: 'El tiempo de entrega del proveedor no se registra; la sugerencia usa la cobertura deseada' },
        items: [{ productId: 7, name: 'Cargador ficticio', code: 'CG-1', stock: 0, reserved: 0, available: 0, incoming: 0, minimum: 5, qtySold: 30, coverageDays: null, kind: 'agotado_con_demanda', suggestedQty: 35, lastCost: 150 },
                { productId: 8, name: 'Cable ficticio', code: 'CB-1', stock: 0, reserved: 0, available: 0, incoming: 0, minimum: 0, qtySold: 0, coverageDays: null, kind: 'agotado_sin_ventas', suggestedQty: 0, lastCost: 20 }] };
      window.api = {
        inventoryRecs: {
          list: async d => ({ ok: true, data: { items: window.__recs.filter(r => r.status === (d.status || 'abierta')), counts: { high: 1, medium: 0, low: 1 }, sync: null } }),
          update: async d => { window.__updates.push(d); const r = window.__recs.find(x => x.id === d.id); r.status = d.status; r.note = d.note; return { ok: true, data: r }; },
          replenishment: async () => ({ ok: true, data: window.__repl }),
        },
        suppliers: { getAll: async () => ({ ok: true, data: [{ id: 3, name: 'Proveedor ficticio' }] }) },
        purchases: { create: async d => { window.__orders.push(d); return { ok: true, poId: 77 }; } },
      };
      true;`);
    await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, '..', 'src/js/inventario-recomendaciones.js'), 'utf8') + '\n;true;');
    const r = await win.webContents.executeJavaScript(`(async () => {
      const wait = () => new Promise(res => setTimeout(res, 20));
      const text = () => document.getElementById('modal-ov').textContent;
      await openInventoryRecommendations(); const recs = text();
      document.querySelector('[data-rec-find="PA-1"]').click(); const found = window.__found.slice();
      await openInventoryRecommendations();
      document.querySelector('[data-rec-act="descartada"][data-id="2"]').click();
      document.querySelector('[data-rec-confirm="2"]').click(); const callsNoReason = window.__updates.length;
      document.querySelector('[data-rec-input="2"]').value = 'Ya hay una promoción planificada'; document.querySelector('[data-rec-confirm="2"]').click(); await wait();
      document.querySelector('[data-rec-act="pospuesta"][data-id="1"]').click(); await wait();
      const afterActions = text();
      document.querySelector('[data-rec-tab="repl"]').click(); await wait(); await wait();
      const repl = text();
      const boxes = document.querySelectorAll('[data-buy]').length;   // solo el que tiene demanda
      document.getElementById('repl-po').click(); const noSupplier = document.getElementById('repl-msg').textContent;
      document.getElementById('repl-supplier').value = '3'; document.querySelector('[data-qty="7"]').value = '40'; document.getElementById('repl-po').click(); await wait(); await wait();
      window.__canBuy = false; await openInventoryRecommendations(); document.querySelector('[data-rec-tab="repl"]').click(); await wait(); await wait();
      return { recs, found, callsNoReason, updates: window.__updates, afterActions, repl, boxes, noSupplier, order: window.__orders[0], noBuy: { buttons: !!document.getElementById('repl-po'), boxes: document.querySelectorAll('[data-buy]').length }, toasts: window.__toasts };
    })()`);
    assert.ok(r.recs.includes('Pérdida potencial') && r.recs.includes('RD$ 250.00') && r.recs.includes('Alta'), 'muestra severidad, motivo e impacto');
    assert.ok(r.recs.includes('Acción sugerida') && r.recs.includes('2026-12-02'), 'muestra acción y fecha');
    assert.deepEqual(r.found, ['PA-1'], 'el registro afectado lleva al inventario filtrado');
    assert.equal(r.callsNoReason, 0, 'descartar sin motivo no llama al servidor');
    assert.deepEqual(r.updates.map(u => [u.id, u.status]), [[2, 'descartada'], [1, 'pospuesta']]);
    assert.equal(r.updates[0].note, 'Ya hay una promoción planificada');
    assert.ok(!r.afterActions.includes('Funda ficticia') && !r.afterActions.includes('Pantalla ficticia'), 'lo descartado y lo pospuesto salen de la lista de abiertas');
    assert.ok(r.repl.includes('Agotado con demanda') && r.repl.includes('Agotado sin ventas') && r.repl.includes('no se recomienda comprar') && r.repl.includes('tiempo de entrega'), 'explica las reglas y la información que falta');
    assert.equal(r.boxes, 1, 'solo se puede comprar lo que tiene demanda comprobada');
    assert.ok(r.noSupplier.includes('proveedor'), 'pide proveedor');
    assert.deepEqual(r.order, { supplierId: 3, supplierName: 'Proveedor ficticio', items: [{ product_id: 7, product_code: 'CG-1', product_name: 'Cargador ficticio', unit_cost: 150, qty_ordered: 40 }], notes: 'Creada desde sugerencias de reposición (revisar antes de enviar)', userId: 6 });
    assert.deepEqual(r.noBuy, { buttons: false, boxes: 0 }, 'sin acceso a Compras solo se consulta');
    if (process.env.VELO_RECS_PREVIEW_PATH) {
      await win.webContents.executeJavaScript(`window.__recs.forEach(x => { x.status = 'abierta'; }); window.__canBuy = true; openInventoryRecommendations()`);
      await new Promise(resolve => setTimeout(resolve, 300));
      fs.writeFileSync(process.env.VELO_RECS_PREVIEW_PATH, (await win.webContents.capturePage()).toPNG());
    }
    console.log('✓ Recomendaciones y reposición: estados, descarte con motivo, solo demanda comprobada y orden de compra con permisos');
  } finally { win.destroy(); app.quit(); }
}).catch(error => { console.error(error); app.exit(1); });
