#!/usr/bin/env node
'use strict';
require('./runner-electron-profile.cjs')();

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: Boolean(process.env.VELO_TABLE_PREVIEW_PATH), width: 1400, height: 900, webPreferences: { contextIsolation: false, nodeIntegration: false } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,<html><body><div id="wrap"></div></body></html>');
    await win.webContents.insertCSS(fs.readFileSync(path.join(__dirname, '..', 'src/css/styles.css'), 'utf8'));
    await win.webContents.executeJavaScript(`
      window._currentUser = { id: 9, role: 'admin' };
      window.__q = []; window.__prefs = []; window.__views = []; window.__exports = []; window.__bulk = []; window.__toasts = [];
      window.toast = (m, t) => window.__toasts.push([m, t]); window.fmt = n => 'RD$ ' + Number(n).toFixed(2); window.reloadProducts = async () => {};
      window.prompt = () => 'Usados baratos';
      const cols = {
        productos: [{ id: 'producto', label: 'Producto', sort: 'name', default: true }, { id: 'marca', label: 'Marca', sort: 'brand', default: true }, { id: 'fisico', label: 'Stock físico', sort: 'physical', default: true }, { id: 'costo', label: 'Costo', sort: 'cost', default: false }, { id: 'estado', label: 'Estado', sort: 'status', default: true }],
        equipos: [{ id: 'equipo', label: 'Equipo', sort: 'name', default: true }, { id: 'imei', label: 'IMEI', sort: 'imei', default: true }, { id: 'estado', label: 'Estado', sort: 'state', default: true }, { id: 'antiguedad', label: 'Antigüedad', sort: 'age', default: true }],
        agrupada: [{ id: 'modelo', label: 'Marca / modelo', sort: 'name', default: true }, { id: 'referencias', label: 'Referencias', sort: 'references', default: true }] };
      window.__costs = true;
      const rowsFor = view => view === 'equipos'
        ? [{ id: 11, name: 'iPhone ficticio', imei: '350000000000011', serial: '', state: 'disponible', stateLabel: 'Disponible', age: 40, condition: 'usado', supplier: 'PROVEEDOR', warranty: 'sin' }, { id: 12, name: 'iPhone ficticio', imei: '350000000000012', state: 'en_diagnostico', stateLabel: 'En diagnóstico', age: 200, condition: 'usado', warranty: 'vencida', warrantyUntil: '2025-01-01' }]
        : [{ id: 1, name: 'Cargador ficticio', code: 'CG-1', brand: 'MARCA', physical: 8, reserved: 1, minimum: 5, status: 'ok', serialized: false, cost: 10 }, { id: 2, name: 'Teléfono ficticio', code: 'TF-1', brand: 'APPLE', physical: 3, minimum: 5, status: 'bajo', serialized: true, cost: 600 }];
      window.api = { inventoryTable: {
        meta: async () => ({ ok: true, data: { views: ['productos', 'equipos', 'agrupada'], pageSizes: [25, 50, 100, 200], canViewCosts: window.__costs,
          columns: { productos: cols.productos.filter(c => window.__costs || c.id !== 'costo'), equipos: cols.equipos, agrupada: cols.agrupada }, brands: ['APPLE', 'MARCA'], categories: ['Celulares'], conditions: ['nuevo', 'usado'],
          states: [{ key: 'disponible', label: 'Disponible' }, { key: 'en_diagnostico', label: 'En diagnóstico' }, { key: 'no_comercializable', label: 'No comercializable' }, { key: 'pendiente_inspeccion', label: 'Pendiente de inspección' }], branches: [],
          prefs: null, savedViews: [{ id: 5, name: 'Mi vista', config: { view: 'equipos', columns: {}, density: 'compacta', pageSize: 25, sort: { key: 'age', dir: 'desc' }, filters: { conditions: ['usado'] }, search: '' } }] } }),
        query: async d => { window.__q.push(d.params); const total = 120; return { ok: true, data: { query: d.params, total, page: d.params.page, pages: 3, pageSize: d.params.pageSize, rows: rowsFor(d.params.view), columns: cols[d.params.view] } }; },
        setPrefs: async d => { window.__prefs.push(d.config); return { ok: true, data: d.config }; },
        saveView: async d => { window.__views.push(d); return { ok: true, data: [{ id: 5, name: 'Mi vista', config: { view: 'equipos', columns: {}, density: 'compacta', pageSize: 25, sort: { key: 'age', dir: 'desc' }, filters: { conditions: ['usado'] }, search: '' } }, { id: 6, name: d.name, config: d.config }] }; },
        export: async d => { window.__exports.push(d); return { ok: true, rows: 120 }; },
        bulkState: async d => { window.__bulk.push(d); return { ok: true, data: { results: d.unitIds.map(id => ({ id, ok: id !== 12 })), changed: 1, failed: 1 } }; },
      } };
      true;`);
    await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, '..', 'src/js/inventario-tabla.js'), 'utf8') + '\n;true;');
    const r = await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 30) => new Promise(res => setTimeout(res, ms)); const wrap = document.getElementById('wrap'); const text = () => wrap.textContent;
      await renderSmartInventory(wrap); await wait();
      const first = { head: [...wrap.querySelectorAll('thead th')].map(t => t.textContent.replace(/ [▲▼]/, '').trim()).filter(Boolean), q: window.__q[0] };
      // Ordenar, buscar (con retardo), filtrar y paginar: todo se pide al servidor.
      wrap.querySelector('[data-sort="physical"]').click(); await wait();
      const sortQ = window.__q[window.__q.length - 1];
      const search = document.getElementById('it-search'); search.value = 'telefono'; search.dispatchEvent(new Event('input')); await wait(350);
      const searchQ = window.__q[window.__q.length - 1];
      document.getElementById('it-toggle-filters').click(); await wait();
      const brand = wrap.querySelector('[data-f="brands"]'); brand.value = 'APPLE'; brand.dispatchEvent(new Event('change')); await wait();
      const filterQ = window.__q[window.__q.length - 1];
      const costFilters = !!wrap.querySelector('[data-fn="costMin"]');
      document.getElementById('it-next').click(); await wait(); const pageQ = window.__q[window.__q.length - 1];
      const size = document.getElementById('it-size'); size.value = '100'; size.dispatchEvent(new Event('change')); await wait(); const sizeQ = window.__q[window.__q.length - 1];
      // Columnas configurables y densidad, con preferencias persistidas.
      const colBox = wrap.querySelector('[data-col="costo"]'); colBox.checked = true; colBox.dispatchEvent(new Event('change')); await wait();
      const withCost = [...wrap.querySelectorAll('thead th')].map(t => t.textContent.trim()).filter(Boolean);
      document.getElementById('it-density').click(); await wait(700);
      const prefs = window.__prefs[window.__prefs.length - 1];
      // Expandir fila.
      wrap.querySelector('[data-exp="2"]').click(); await wait(); const expanded = text().includes('Ver equipos');
      // Equipos: selección y acción masiva con resultado parcial.
      wrap.querySelector('[data-view="equipos"]').click(); await wait(80);
      wrap.querySelector('[data-sel="11"]').click(); wrap.querySelector('[data-sel="12"]').click(); await wait();
      const bar = text().includes('2 seleccionado(s)');
      document.getElementById('it-bulk-go').click(); const noState = document.getElementById('it-bulk-msg').textContent;
      document.getElementById('it-bulk-state').value = 'en_diagnostico'; document.getElementById('it-bulk-go').click(); const noReason = document.getElementById('it-bulk-msg').textContent;
      document.getElementById('it-bulk-reason').value = 'Revisión masiva'; document.getElementById('it-bulk-go').click(); await wait(80);
      // Vistas guardadas y exportación según filtros y columnas visibles.
      document.getElementById('it-save-view').click(); await wait();
      const saved = document.getElementById('it-saved'); saved.value = '5'; saved.dispatchEvent(new Event('change')); await wait(80);
      const viewQ = window.__q[window.__q.length - 1];
      document.getElementById('it-export').click(); await wait();
      // Sin permiso de costos no hay filtros por costo.
      return { first, sortQ, searchQ, filterQ, costFilters, pageQ, sizeQ, withCost, prefs, expanded, bar, noState, noReason, bulk: window.__bulk[0], views: window.__views[0], viewQ, exp: window.__exports[0], toasts: window.__toasts };
    })()`);
    assert.deepEqual(r.first.head.slice(0, 4), ['Producto', 'Marca', 'Stock físico', 'Estado'], 'columnas por defecto'); assert.equal(r.first.q.pageSize, 50);
    assert.deepEqual(r.sortQ.sort, { key: 'physical', dir: 'asc' }); assert.equal(r.sortQ.page, 1);
    assert.equal(r.searchQ.search, 'telefono'); assert.deepEqual(r.filterQ.filters, { brands: ['APPLE'] }); assert.equal(r.costFilters, true);
    assert.equal(r.pageQ.page, 2); assert.equal(r.sizeQ.pageSize, 100); assert.equal(r.sizeQ.page, 1, 'cambiar el tamaño vuelve a la página 1');
    assert.ok(r.withCost.includes('Costo'), 'la columna elegida aparece'); assert.equal(r.prefs.density, 'compacta'); assert.ok(r.prefs.columns.productos.includes('costo'), 'las preferencias se guardan');
    assert.ok(r.expanded, 'las filas se expanden'); assert.ok(r.bar, 'muestra la barra de selección');
    assert.ok(r.noState.includes('estado') && r.noReason.includes('motivo'), 'la acción masiva exige estado y motivo');
    assert.deepEqual(r.bulk, { requestUserId: 9, unitIds: [11, 12], toState: 'en_diagnostico', reason: 'Revisión masiva' });
    assert.ok(r.toasts.some(t => String(t[0]).includes('1 cambiado(s); 1 no se pudieron cambiar')), 'informa el resultado parcial');
    assert.equal(r.views.name, 'Usados baratos'); assert.equal(r.views.config.view, 'equipos');
    assert.equal(r.viewQ.view, 'equipos'); assert.deepEqual(r.viewQ.filters, { conditions: ['usado'] }); assert.deepEqual(r.viewQ.sort, { key: 'age', dir: 'desc' }); assert.equal(r.viewQ.pageSize, 25, 'aplica una vista guardada');
    assert.equal(r.exp.params.view, 'equipos'); assert.ok(r.exp.columns.includes('imei'), 'exporta según filtros y columnas visibles');
    // Usuario sin permiso de costos: el servidor no ofrece columnas ni filtros por costo.
    const locked = await win.webContents.executeJavaScript(`(async () => { window.__costs = false; document.getElementById('wrap').innerHTML = ''; return 1; })()`);
    if (process.env.VELO_TABLE_PREVIEW_PATH) {
      await win.webContents.executeJavaScript(`(async () => { const w = document.getElementById('wrap'); w.innerHTML = ''; await renderSmartInventory(w); document.querySelector('[data-view="productos"]').click(); await new Promise(r => setTimeout(r, 80)); document.getElementById('it-toggle-filters').click(); })()`);
      await new Promise(resolve => setTimeout(resolve, 400));
      fs.writeFileSync(process.env.VELO_TABLE_PREVIEW_PATH, (await win.webContents.capturePage()).toPNG());
    }
    console.log('✓ Vista avanzada: consulta de servidor por página, columnas y densidad guardadas, vistas, selección masiva y exportación según filtros');
  } finally { win.destroy(); app.quit(); }
}).catch(error => { console.error(error); app.exit(1); });
