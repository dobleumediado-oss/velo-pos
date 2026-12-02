#!/usr/bin/env node
'use strict';
require('./runner-electron-profile.cjs')();

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: Boolean(process.env.VELO_FINANCE_PREVIEW_PATH), width: 1200, height: 1100, webPreferences: { contextIsolation: false, nodeIntegration: false } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,<html><body><div id="inv-product-filters"><input id="s"></div><div id="modal-host"></div></body></html>');
    await win.webContents.insertCSS(fs.readFileSync(path.join(__dirname, '..', 'src/css/styles.css'), 'utf8'));
    await win.webContents.executeJavaScript(`
      window._currentUser = { id: 2, role: 'admin' };
      window.__calls = []; window.__found = []; window.__toasts = [];
      window.toast = (m, t) => window.__toasts.push([m, t]);
      window.fmt = n => 'RD$ ' + Number(n).toFixed(2);
      window.openModal = html => { document.getElementById('modal-host').innerHTML = '<div id="modal-ov">' + html + '</div>'; };
      window.closeModal = () => { document.getElementById('modal-host').innerHTML = ''; };
      document.getElementById('s').addEventListener('input', e => window.__found.push(e.target.value));
      const rotation = { period: { days: 90, coveredDays: 12, partial: true, since: '2026-11-20 10:00:00' }, abc: { a: 2, b: 3, c: 5, withoutSales: 7, thresholds: { a: 80, b: 95 } },
        noRotation: { count: 3, items: [{ id: 3, name: 'Funda ficticia', code: 'FU-1', stock: 4, qtySold: 0, daysSinceLastSale: 95 }] },
        highRotation: { count: 1, items: [{ id: 1, name: 'Cargador ficticio', code: 'CG-1', stock: 6, qtySold: 20, daysSinceLastSale: 1, abc: 'A' }] },
        lowCoverage: [{ id: 1, name: 'Cargador ficticio', code: 'CG-1', stock: 6, qtySold: 20, coverageDays: 5 }],
        turnover: { status: 'insufficient', reason: 'No hay inventario promedio histórico para calcular la rotación contable ni el GMROI' } };
      const aging = { serialized: { totalUnits: 3, averageDays: 63, buckets: [{ label: '0 a 30 días', units: 1, capital: 600 }, { label: 'Más de 180 días', units: 2, capital: 1500 }], withoutDate: null },
        fungible: { status: 'insufficient', reason: 'Las existencias por cantidad no se controlan por lote' } };
      const quality = { costIncomplete: { count: 1, items: [{ id: 9, name: 'Cable ficticio', code: 'CB-1' }] }, noPrice: { count: 0, items: [] } };
      window.__full = { generatedAt: '2026-12-02 09:30:00', valuation: { references: 40, physicalUnits: 210, referencesOut: 5, basis: 'Costo registrado de adquisición; no incluye reparaciones ni gastos atribuibles. El beneficio es potencial, no realizado.',
          quality: { ...quality, negativeMargin: { count: 1, items: [{ id: 2, name: 'Pantalla ficticia', code: 'PA-1' }] }, noMargin: { count: 0, items: [] }, belowTarget: { status: 'insufficient', reason: 'No hay un margen objetivo configurado' } },
          financial: { visible: true, capitalInvested: 2210, commercialValueNet: 3500, potentialProfit: 1290, marginPct: 36.86, markupPct: 58.37, byBrand: [{ brand: 'APPLE', units: 2, capital: 1400, commercialNet: 2000, capitalSharePct: 63.35 }] } },
        aging, rotation, belowCostSales: { count: 1, items: [{ number: 'B0100000001', product: 'Pantalla ficticia', qty: 1, netPrice: 50, cost: 100, loss: 50 }] } };
      window.__locked = { ...window.__full, valuation: { ...window.__full.valuation, quality: quality, financial: { visible: false } }, belowCostSales: { visible: false },
        aging: { ...aging, serialized: { ...aging.serialized, buckets: aging.serialized.buckets.map(b => ({ label: b.label, units: b.units })) } } };
      window.__mode = 'full';
      window.api = { inventoryFinance: { overview: async d => { window.__calls.push(d); return { ok: true, data: window.__mode === 'full' ? window.__full : window.__locked }; } } };
      true;`);
    await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, '..', 'src/js/inventario-inteligencia.js'), 'utf8') + '\n;true;');
    const r = await win.webContents.executeJavaScript(`(async () => {
      const wait = () => new Promise(res => setTimeout(res, 15));
      const text = () => document.getElementById('modal-ov').textContent;
      await openInventoryIntelligence(); const full = text();
      document.querySelector('[data-iip-find="FU-1"]').click();   // llevar al inventario filtrado
      const found = window.__found.slice();
      await openInventoryIntelligence();
      const sel = document.getElementById('iip-days'); sel.value = '30'; sel.dispatchEvent(new Event('change')); await wait();
      const callDays = window.__calls.map(c => c.days);
      window.__mode = 'locked'; await openInventoryIntelligence(); const locked = text();
      return { full, found, callDays, locked };
    })()`);
    assert.ok(r.full.includes('RD$ 2210.00') && r.full.includes('RD$ 3500.00') && r.full.includes('36.86%') && r.full.includes('Markup 58.37%'));
    assert.ok(r.full.includes('No es ganancia realizada') && r.full.includes('no es ganancia realizada'.slice(0, 0) + 'potencial, no realizado'));
    assert.ok(r.full.includes('Información insuficiente') && r.full.includes('GMROI') && r.full.includes('no se controlan por lote'), 'declara lo que no se puede calcular');
    assert.ok(r.full.includes('Solo hay 12 día(s) de ventas'), 'avisa cuando el período no está completo');
    assert.ok(r.full.includes('Pantalla ficticia') && r.full.includes('RD$ 50.00'), 'muestra margen negativo y venta bajo costo');
    assert.deepEqual(r.found, ['FU-1'], 'cada producto listado lleva al inventario filtrado');
    assert.deepEqual(r.callDays, [90, 90, 30], 'cambiar el período recalcula en el servidor');
    assert.ok(r.locked.includes('Ver costos y márgenes') && !/RD\\$ \\d/.test(r.locked) && !r.locked.includes('Markup') && !r.locked.includes('APPLE'), 'sin permiso no aparece ningún monto, margen ni marca');
    assert.ok(r.locked.includes('Referencias activas') && r.locked.includes('Sin rotación'), 'lo no financiero sigue visible');
    if (process.env.VELO_FINANCE_PREVIEW_PATH) {
      await win.webContents.executeJavaScript(`window.__mode = 'full'; openInventoryIntelligence()`);
      await new Promise(resolve => setTimeout(resolve, 300));
      fs.writeFileSync(process.env.VELO_FINANCE_PREVIEW_PATH, (await win.webContents.capturePage()).toPNG());
    }
    console.log('✓ Inteligencia de inventario: indicadores jerárquicos, sin montos sin permiso, información insuficiente explícita y navegación al inventario');
  } finally { win.destroy(); app.quit(); }
}).catch(error => { console.error(error); app.exit(1); });
