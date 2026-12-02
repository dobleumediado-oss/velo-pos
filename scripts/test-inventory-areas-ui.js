#!/usr/bin/env node
'use strict';
require('./runner-electron-profile.cjs')();

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: Boolean(process.env.VELO_AREAS_PREVIEW_PATH), width: 1400, height: 900, webPreferences: { contextIsolation: false, nodeIntegration: false } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,<html><body><div id="head"></div><div id="inv-tabs-row" style="display:flex"><div class="tabs" id="inv-tabs"></div></div><div id="inv-table-wrap"></div></body></html>');
    await win.webContents.insertCSS(fs.readFileSync(path.join(__dirname, '..', 'src/css/styles.css'), 'utf8'));
    await win.webContents.executeJavaScript(`
      window._currentUser = { id: 3, role: 'admin' }; window._vertical = { id: 'tech', modules: { service_orders: true } };
      let invTab = 'todos'; let invPage = 5;
      window.__rendered = []; window.__routes = []; window.__ledger = []; window.__counts = 0; window.__calls = []; window.__toasts = [];
      function renderInvTable() { window.__rendered.push(invTab); const wrap = document.getElementById('inv-table-wrap'); window.invRepaintAreas?.(); if (['movimientos', 'auditoria', 'reposicion', 'inteligencia'].includes(invTab)) window.renderInvArea(wrap, invTab); }
      function routeTo(key) { window.__routes.push(key); }
      function openInvCountWindow() { window.__counts++; }
      function openProductoModal(p, o) { window.__calls.push(['producto', !!(o && o.accessory)]); }
      function openBuscarImeiModal() { window.__calls.push(['imei']); }
      function vterm(k, d) { return d; }
      window.toast = (m, t) => window.__toasts.push([m, t]);
      window.renderInventoryReplenishment = async w => { w.textContent = 'REPOSICION'; }; window.renderInventoryIntelligence = async w => { w.textContent = 'INTELIGENCIA'; };
      window.openInventoryRecommendations = () => window.__calls.push(['recs']); window.openInvBranchPanel = () => window.__calls.push(['sucursales']);
      function h(tag, props, ...kids) { const el = document.createElement(tag); for (const [k, v] of Object.entries(props || {})) { if (v == null || v === false) continue; if (k === 'style') Object.assign(el.style, v); else if (k.startsWith('on') && typeof v === 'function') el[k.toLowerCase()] = v; else el.setAttribute(k, v === true ? '' : v); } for (const kid of kids.flat()) el.append(kid); return el; }
      window.h = h;
      window.api = {
        inventoryBranch: { current: async () => ({ ok: true, data: { active: true, branchId: 1, branchName: 'Principal ficticia' } }) },
        inventoryRecs: { list: async () => ({ ok: true, data: { items: [], counts: { high: 2, medium: 1, low: 0 } } }) },
        inventoryLedger: { query: async d => { window.__ledger.push(d.params); const mov = d.params.kind === 'movimientos'; return { ok: true, data: { total: 3, page: d.params.page, pages: 1, pageSize: d.params.pageSize, meta: { types: [{ key: 'entrada', label: 'Entrada' }, { key: 'estado', label: 'Cambio de estado de equipo' }], actions: [{ key: 'ajuste_inventario', label: 'Ajuste de inventario' }], pageSizes: [25, 50, 100, 200] },
          rows: mov ? [{ id: 'm1', date: '2026-12-02 09:00:00', kind: 'stock', type: 'entrada', typeLabel: 'Entrada', product: 'Cargador ficticio', code: 'CG-1', qty: 5, before: 10, after: 15, reason: 'Compra ficticia', user: 'Ana', branch: 'Principal ficticia', saleId: null },
                        { id: 'e1', date: '2026-12-02 08:00:00', kind: 'equipo', type: 'estado', typeLabel: 'Disponible → En diagnóstico', product: 'Teléfono', code: 'TF', imei: '350000000000001', qty: null, before: null, after: null, reason: 'Revisión', user: 'Ana', saleId: 9 }]
                      : [{ id: 'a1', date: '2026-12-02 07:00:00', action: 'conteo_inventario_aplicado', actionLabel: 'Conteo físico aplicado', detail: '(oculto: incluye costos o importes)', user: 'Ana' }] } }; } },
      };
      true;`);
    await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, '..', 'src/js/inventario-areas.js'), 'utf8') + '\n;true;');
    const r = await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 30) => new Promise(res => setTimeout(res, ms)); const nav = h => h;
      document.getElementById('head').append(window.invAreaNav(window.h), ...window.invTechHeaderActions(window.h)); await wait();
      const areas = [...document.querySelectorAll('[data-area]')].map(b => b.textContent); const first = document.querySelector('[data-area].on')?.dataset.area;
      const click = key => { document.querySelector('[data-area="' + key + '"]').click(); };
      click('dispositivos'); const disp = { tab: invTab, preset: window.__smartPreset, active: document.querySelector('[data-area].on').dataset.area, legacyHidden: document.getElementById('inv-tabs').parentElement.style.display };
      click('accesorios'); const acc = { preset: window.__smartPreset, active: document.querySelector('[data-area].on').dataset.area };
      click('servicios'); const routed = window.__routes.slice();
      click('movimientos'); await wait(); const mov = { tab: invTab, text: document.getElementById('inv-table-wrap').textContent, q: window.__ledger[0], active: document.querySelector('[data-area].on').dataset.area };
      // Búsqueda, tipo, fechas y orden: se piden al servidor.
      const s = document.getElementById('lg-search'); s.value = 'cargador'; s.dispatchEvent(new Event('input')); await wait(350);
      const t = document.getElementById('lg-type'); t.value = 'estado'; t.dispatchEvent(new Event('change')); await wait();
      const f = document.getElementById('lg-from'); f.value = '2026-12-01'; f.dispatchEvent(new Event('change')); await wait();
      document.querySelector('[data-lsort="qty"]').click(); await wait();
      const movQ = window.__ledger[window.__ledger.length - 1];
      click('auditoria'); await wait(); const aud = { text: document.getElementById('inv-table-wrap').textContent, active: document.querySelector('[data-area].on').dataset.area };
      document.getElementById('aud-count').click();
      click('reposicion'); await wait(); const repl = document.getElementById('inv-table-wrap').textContent;
      click('inteligencia'); await wait(); const intel = document.getElementById('inv-table-wrap').textContent;
      click('resumen'); const back = { tab: invTab, legacyShown: document.getElementById('inv-tabs').parentElement.style.display, page: invPage };
      // Encabezado compacto.
      const badge = document.getElementById('inv-branch-badge'); const alerts = document.getElementById('inv-alerts-btn');
      const menu = [...document.querySelectorAll('details button')].map(b => b.textContent);
      const q = document.getElementById('inv-quick-search');
      q.value = '350 000 000 000 001'; q.dispatchEvent(Object.assign(new KeyboardEvent('keydown', { key: 'Enter' }))); const imeiPreset = window.__smartPreset;
      q.value = 'cargador'; q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); const namePreset = window.__smartPreset;
      const primary = [...document.querySelectorAll('#head > button')].map(b => b.textContent);
      return { areas, first, disp, acc, routed, mov, movQ, aud, repl, intel, back, badge: { text: badge.textContent, shown: badge.style.display }, alerts: alerts.textContent, menu, imeiPreset, namePreset, primary };
    })()`);
    assert.deepEqual(r.areas, ['Resumen', 'Dispositivos', 'Accesorios e insumos', 'Servicios', 'Movimientos', 'Reposición', 'Auditoría', 'Inteligencia']);
    assert.equal(r.first, 'resumen');
    assert.deepEqual(r.disp.preset, { view: 'equipos' }); assert.equal(r.disp.tab, 'avanzada'); assert.equal(r.disp.active, 'dispositivos'); assert.equal(r.disp.legacyHidden, 'none', 'las pestañas clásicas solo viven en Resumen');
    assert.deepEqual(r.acc.preset, { view: 'productos', filters: { type: 'cantidad' } }); assert.equal(r.acc.active, 'accesorios');
    assert.deepEqual(r.routed, ['servicio'], 'Servicios lleva al módulo de taller');
    assert.equal(r.mov.tab, 'movimientos'); assert.equal(r.mov.active, 'movimientos'); assert.ok(r.mov.text.includes('Cargador ficticio') && r.mov.text.includes('Disponible → En diagnóstico') && r.mov.text.includes('venta #9'));
    assert.equal(r.mov.q.kind, 'movimientos'); assert.equal(r.movQ.search, 'cargador'); assert.deepEqual(r.movQ.filters.types, ['estado']); assert.equal(r.movQ.filters.from, '2026-12-01'); assert.deepEqual(r.movQ.sort, { key: 'qty', dir: 'desc' });
    assert.ok(r.aud.text.includes('Conteo físico aplicado') && r.aud.text.includes('(oculto: incluye costos o importes)') && r.aud.active === 'auditoria'); 
    assert.equal(r.repl, 'REPOSICION'); assert.equal(r.intel, 'INTELIGENCIA');
    assert.equal(r.back.tab, 'todos'); assert.equal(r.back.legacyShown, 'flex'); assert.equal(r.back.page, 1, 'cambiar de área vuelve a la página 1');
    assert.equal(r.badge.text, 'Sucursal: Principal ficticia'); assert.equal(r.alerts, 'Alertas (3)');
    assert.deepEqual(r.menu.slice(0, 3), ['Buscar IMEI', 'Descripciones guardadas', 'Entrada de mercancía']); assert.ok(r.menu.includes('Sucursales y traslados') && r.menu.includes('Exportar Excel'), 'las operaciones existentes siguen disponibles');
    assert.deepEqual(r.imeiPreset, { view: 'equipos', search: '350 000 000 000 001' }); assert.deepEqual(r.namePreset, { view: 'productos', search: 'cargador' });
    assert.deepEqual(r.primary.slice(-2), ['Accesorio o insumo', 'Ingresar dispositivo']);
    if (process.env.VELO_AREAS_PREVIEW_PATH) {
      await win.webContents.executeJavaScript(`document.querySelector('[data-area="movimientos"]').click()`);
      await new Promise(resolve => setTimeout(resolve, 400));
      fs.writeFileSync(process.env.VELO_AREAS_PREVIEW_PATH, (await win.webContents.capturePage()).toPNG());
    }
    console.log('✓ Áreas del inventario: navegación, encabezado compacto, Movimientos y Auditoría con consulta de servidor');
  } finally { win.destroy(); app.quit(); }
}).catch(error => { console.error(error); app.exit(1); });
