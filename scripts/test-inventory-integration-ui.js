#!/usr/bin/env node
'use strict';
require('./runner-electron-profile.cjs')();

// Integración real: carga el inventario.js verdadero con los módulos nuevos y lo monta en TECH y en VELO POS.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');

const SRC = name => fs.readFileSync(path.join(__dirname, '..', 'src/js', name), 'utf8');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: Boolean(process.env.VELO_INTEGRATION_PREVIEW_PATH), width: 1400, height: 900, webPreferences: { contextIsolation: false, nodeIntegration: false } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3) errors.push(message); });
  try {
    await win.loadURL('data:text/html;charset=utf-8,<html><body><div id="page"></div><div id="modal-host"></div></body></html>');
    await win.webContents.insertCSS(fs.readFileSync(path.join(__dirname, '..', 'src/css/styles.css'), 'utf8'));
    await win.webContents.executeJavaScript(`
      window._currentUser = { id: 1, role: 'admin', name: 'Admin' }; window.user = window._currentUser;
      window.DB = { products: [] }; window.CFG = { itbis: 18, biz: 'Prueba' }; window.CATS = ['Accesorios']; window.fmt = n => 'RD$ ' + Number(n).toFixed(2);
      window.searchNorm = v => String(v || '').toLowerCase(); window.matchText = (a, b) => String(a || '').toLowerCase().includes(b); window.vterm = (k, d) => d;
      window.toast = () => {}; window.openModal = () => {}; window.closeModal = () => {}; window.reloadProducts = async () => {}; window.today = () => '2026-12-02';
      window.__api = []; window.__routes = []; window.routeTo = key => window.__routes.push(key);
      window.h = function (tag, props, ...kids) { const el = document.createElement(tag); for (const [k, v] of Object.entries(props || {})) { if (v == null || v === false) continue; if (k === 'style') Object.assign(el.style, v); else if (k === 'html') el.innerHTML = v; else if (k.startsWith('on') && typeof v === 'function') el[k.toLowerCase()] = v; else el.setAttribute(k, v === true ? '' : v); } for (const kid of kids.flat(Infinity)) { if (kid == null || kid === false) continue; el.append(kid.nodeType ? kid : String(kid)); } return el; };
      const respond = (ns, fn) => {
        if (ns === 'inventoryTable' && fn === 'meta') return { ok: true, data: { views: ['productos', 'equipos', 'agrupada'], pageSizes: [25, 50, 100, 200], canViewCosts: true, columns: { productos: [{ id: 'producto', label: 'Producto', sort: 'name', default: true }], equipos: [{ id: 'equipo', label: 'Equipo', sort: 'name', default: true }], agrupada: [{ id: 'modelo', label: 'Modelo', sort: 'name', default: true }] }, brands: [], categories: [], conditions: [], states: [], branches: [], prefs: null, savedViews: [] } };
        if (ns === 'inventoryTable' && fn === 'query') return { ok: true, data: { total: 0, page: 1, pages: 1, pageSize: 50, rows: [], columns: [] } };
        if (ns === 'inventoryLedger') return { ok: true, data: { total: 0, page: 1, pages: 1, pageSize: 50, rows: [], meta: { types: [], actions: [], pageSizes: [25, 50, 100, 200] } } };
        if (ns === 'inventoryRecs' && fn === 'replenishment') return { ok: true, data: { status: 'ok', period: { days: 90, coveredDays: 90, partial: false }, leadTime: { reason: 'x' }, items: [] } };
        if (ns === 'inventoryRecs') return { ok: true, data: { items: [], counts: { high: 0, medium: 0, low: 0 } } };
        if (ns === 'inventoryFinance') return { ok: true, data: { generatedAt: '2026-12-02 09:00:00', valuation: { references: 1, physicalUnits: 5, referencesOut: 0, basis: 'Costo registrado.', quality: { costIncomplete: { count: 0, items: [] }, noPrice: { count: 0, items: [] } }, financial: { visible: false } },
          aging: { serialized: { totalUnits: 0, averageDays: null, buckets: [], withoutDate: null }, fungible: { reason: 'sin lotes' } }, rotation: { status: 'insufficient', reason: 'Todavía no hay ventas registradas' }, belowCostSales: { visible: false } } };
        if (ns === 'inventoryBranch') return { ok: true, data: { active: false } };
        return { ok: true, data: [] };
      };
      window.api = new Proxy({}, { get: (t, ns) => new Proxy({}, { get: (t2, fn) => async d => { window.__api.push(ns + ':' + fn); return respond(ns, fn, d); } }) });
      true;`);
    for (const f of ['icons.js', 'device-reference.js', 'inventory-intelligence.js', 'inventario.js', 'inventario-sucursales.js', 'inventario-ciclo.js', 'inventario-ficha.js', 'inventario-inteligencia.js', 'inventario-recomendaciones.js', 'inventario-reservas.js', 'inventario-etiquetas.js', 'inventario-importar.js', 'inventario-avanzado.js', 'inventario-tabla.js', 'inventario-areas.js'])
      await win.webContents.executeJavaScript(SRC(f) + '\n;true;');
    const r = await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 40) => new Promise(res => setTimeout(res, ms)); const el = document.getElementById('page');
      const labels = () => [...el.querySelectorAll('.mobile-module-actions button, .mobile-module-actions summary')].map(b => b.textContent.trim());
      // ── VELO TECH ──
      window._vertical = { id: 'tech', serialized: true, modules: { service_orders: true } };
      DB.products = [{ id: 1, name: 'Cargador', code: 'CG', stock: 5, price: 10, cost: 5, active: 1, category: 'Accesorios' }];
      renderInventario(el); await wait();
      const tech = { areas: [...el.querySelectorAll('[data-area]')].map(b => b.textContent), labels: labels(), hasQuick: !!document.getElementById('inv-quick-search'), legacyTabs: !!document.getElementById('inv-tabs'), table: !!el.querySelector('#inv-table-wrap') };
      const click = async key => { el.querySelector('[data-area="' + key + '"]').click(); await wait(80); };
      window.__api.length = 0;
      await click('dispositivos'); const disp = { api: window.__api.slice(), tabs: document.getElementById('inv-tabs').parentElement.style.display, filtersHidden: document.getElementById('inv-product-filters').style.display, text: document.getElementById('inv-table-wrap').textContent.includes('Equipos individuales') };
      await click('accesorios'); const acc = document.getElementById('it-views') ? [...document.querySelectorAll('#it-views .on')].map(b => b.textContent) : [];
      window.__api.length = 0; await click('movimientos'); const mov = { api: window.__api.slice(), text: document.getElementById('inv-table-wrap').textContent.includes('Movimientos') };
      window.__api.length = 0; await click('auditoria'); const aud = { api: window.__api.slice(), hasCount: !!document.getElementById('aud-count') };
      window.__api.length = 0; await click('reposicion'); const repl = { api: window.__api.slice(), text: document.getElementById('inv-table-wrap').textContent.includes('Reposición') };
      await click('inteligencia'); const intel = document.getElementById('inv-table-wrap').textContent.includes('Inteligencia de inventario');
      await click('servicios'); const routes = window.__routes.slice();
      await click('resumen'); const back = { tabs: document.getElementById('inv-tabs').parentElement.style.display, rows: el.querySelectorAll('#inv-table-wrap tbody tr').length };
      // ── VELO POS (auto repuestos): el encabezado de siempre ──
      window._vertical = { id: 'auto_parts', serialized: false, modules: {} }; el.innerHTML = '';
      renderInventario(el); await wait();
      const auto = { areas: el.querySelectorAll('[data-area]').length, labels: labels(), hasQuick: !!document.getElementById('inv-quick-search') };
      return { tech, disp, acc, mov, aud, repl, intel, routes, back, auto };
    })()`);
    if (process.env.VELO_DEBUG) console.log(JSON.stringify(r));
    assert.deepEqual(r.tech.areas, ['Resumen', 'Dispositivos', 'Accesorios e insumos', 'Servicios', 'Movimientos', 'Reposición', 'Auditoría', 'Inteligencia']);
    assert.ok(r.tech.hasQuick && r.tech.labels.includes('Más operaciones') && r.tech.labels.includes('Ingresar dispositivo') && r.tech.labels.includes('Accesorio o insumo'), 'encabezado compacto de TECH');
    assert.ok(!r.tech.labels.includes('Conteo físico') && !r.tech.labels.includes('Mover Categoría'), 'las acciones secundarias ya no saturan el encabezado');
    assert.ok(r.disp.api.includes('inventoryTable:meta') && r.disp.api.includes('inventoryTable:query'), 'Dispositivos usa la consulta de servidor');
    assert.equal(r.disp.tabs, 'none'); assert.equal(r.disp.filtersHidden, 'none'); assert.ok(r.disp.text, 'Dispositivos abre la vista de equipos');
    assert.deepEqual(r.acc, ['Productos'], 'Accesorios abre productos por cantidad');
    assert.ok(r.mov.api.includes('inventoryLedger:query') && r.mov.text); assert.ok(r.aud.api.includes('inventoryLedger:query') && r.aud.hasCount);
    assert.ok(r.repl.api.includes('inventoryRecs:replenishment') && r.repl.text); assert.ok(r.intel); assert.deepEqual(r.routes, ['servicio']);
    assert.equal(r.back.tabs, 'flex'); assert.equal(r.back.rows, 1, 'Resumen conserva la tabla clásica');
    assert.equal(r.auto.areas, 0, 'VELO POS no tiene áreas'); assert.ok(r.auto.labels.includes('Conteo físico') && r.auto.labels.includes('Mover Categoría') && !r.auto.hasQuick, 'VELO POS conserva su encabezado');
    assert.deepEqual(errors, [], 'sin errores en consola');
    if (process.env.VELO_INTEGRATION_PREVIEW_PATH) {
      await win.webContents.executeJavaScript(`window._vertical = { id: 'tech', serialized: true, modules: { service_orders: true } }; document.getElementById('page').innerHTML = ''; renderInventario(document.getElementById('page'));`);
      await new Promise(resolve => setTimeout(resolve, 400));
      fs.writeFileSync(process.env.VELO_INTEGRATION_PREVIEW_PATH, (await win.webContents.capturePage()).toPNG());
    }
    console.log('✓ Integración del inventario: TECH con 8 áreas y encabezado compacto; VELO POS sin cambios');
  } finally { win.destroy(); app.quit(); }
}).catch(error => { console.error(error); app.exit(1); });
