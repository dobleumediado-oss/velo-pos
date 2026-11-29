#!/usr/bin/env node
'use strict';

// Velo Experience (F9): Desktop adopta lo que Cloud ya tiene. Tanda 1:
// avisos anunciados con salida, foco del panel lateral y «Saltar al contenido».
// El comportamiento visual se comprueba además en la app real (docs de F9).

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const data = read('src/js/data.js');
const experience = read('src/js/experience.js');
const app = read('src/js/app.js');
const ves = read('src/css/ves.css');

// ── Toast: mismo aspecto, región anunciada, salida animada ──────────────
function fakeDocument() {
  const byId = new Map();
  const make = tag => {
    const el = {
      tagName: tag.toUpperCase(), children: [], attributes: {}, dataset: {}, style: {}, listeners: {},
      parent: null, removed: false, className: '', textContent: '', offsetHeight: 40,
      set id(value) { this._id = value; byId.set(value, this); }, get id() { return this._id; },
      get isConnected() { return !!this.parent && !this.removed; },
      setAttribute(name, value) { this.attributes[name] = String(value); },
      appendChild(child) { child.parent = this; this.children.push(child); return child; },
      addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
      remove() {
        this.removed = true;
        if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this);
      },
    };
    return el;
  };
  const body = make('body');
  // Solo el selector que usa _toastRestack(): avisos dentro de las dos regiones.
  const querySelectorAll = selector => {
    assert.strictEqual(selector, '#ves-toast-status > .toast, #ves-toast-alert > .toast');
    return ['ves-toast-status', 'ves-toast-alert'].flatMap(id => byId.get(id)?.children || []);
  };
  return { body, createElement: make, getElementById: id => byId.get(id) || null, querySelectorAll };
}

const toastFrom = data.indexOf('// Toast\n');
const toastTo = data.indexOf('// ── Alertas de crédito');
assert.ok(toastFrom > 0 && toastTo > toastFrom, 'se localiza toast() en data.js');
const timers = [];
const doc = fakeDocument();
const context = { document: doc, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; } };
vm.runInNewContext(data.slice(toastFrom, toastTo), context);

context.toast('Guardado');
context.toast('No se pudo guardar', 'err');
context.toast('Revisa el monto', 'w');
const status = doc.getElementById('ves-toast-status');
const alert = doc.getElementById('ves-toast-alert');
assert.ok(status && alert, 'existen las dos regiones anunciadas');
assert.deepStrictEqual(status.attributes, { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'false' });
assert.deepStrictEqual(alert.attributes, { role: 'alert', 'aria-live': 'assertive', 'aria-atomic': 'false' });
assert.strictEqual(doc.body.children.length, 2, 'las regiones se crean una sola vez, en body');
assert.deepStrictEqual(status.children.map(t => [t.className, t.textContent, t.style.background]),
  [['toast', 'Guardado', 'var(--ink)'], ['toast', 'Revisa el monto', 'var(--amber)']], 'aviso normal y de advertencia: mismo aspecto');
assert.deepStrictEqual(alert.children.map(t => [t.className, t.textContent, t.style.background]),
  [['toast', 'No se pudo guardar', 'var(--red)']], 'el error se anuncia como alerta, en rojo');
assert.deepStrictEqual(timers.map(t => t.ms), [3500, 3500, 3500], 'el aviso sigue visible 3,5 s');

// Apilados: el más nuevo junto al borde; cada uno sube lo que miden los más
// nuevos más 8 px, en las dos regiones (margen arriba y abajo: vale anclado
// abajo o arriba).
const margins = () => ['Guardado', 'No se pudo guardar', 'Revisa el monto']
  .map(text => [...status.children, ...alert.children].find(t => t.textContent === text))
  .map(t => [t.style.marginBottom, t.style.marginTop]);
assert.deepStrictEqual(margins(), [['96px', '96px'], ['48px', '48px'], ['', '']], 'tres avisos seguidos no se tapan');

const [first] = status.children;
timers[0].fn();
assert.strictEqual(first.dataset.leaving, 'true', 'al vencer, el aviso marca su salida');
assert.ok(!first.removed, 'no se quita antes de la animación');
assert.strictEqual(timers.at(-1).ms, 400, 'respaldo por si la animación no termina');
first.listeners.animationend[0]();
assert.ok(first.removed, 'se quita al terminar la animación de salida');
assert.deepStrictEqual(alert.children[0].style.marginBottom, '48px', 'al salir uno, los demás se reacomodan');
assert.deepStrictEqual(status.children[0].style.marginBottom, '', 'el más nuevo sigue junto al borde');
timers.at(-1).fn();
assert.ok(first.removed, 'el respaldo no falla si ya se quitó');
assert.ok(ves.includes('.toast[data-leaving="true"]'), 'ves.css trae la salida del aviso');

// ── Panel lateral (drawer): foco ────────────────────────────────────────
assert.ok(/function closeDrawer\(\) \{\s*const layer = openDrawerLayer\(\);/.test(experience),
  'cerrar busca el panel abierto, no uno que ya se está cerrando');
assert.ok(experience.includes("returnTo?.isConnected && (!active || active === document.body || layer.contains(active))"),
  'el foco vuelve al botón que abrió el panel solo si seguía en el panel');
assert.ok(/closeDrawer\(\);\s*const opener = document\.activeElement;/.test(experience),
  'al pasar de un panel a otro se conserva el botón original');
assert.ok(experience.includes("if (!layer || document.getElementById('modal-ov')) return;"),
  'con una ventana encima, el panel no retiene el foco');
assert.ok(experience.includes("if (e.key === 'Tab') trapDrawerTab(e);"), 'Tab da la vuelta dentro del panel');
assert.ok(experience.includes('layer.contains(document.activeElement)) return;'),
  'si el contenido ya enfocó un campo propio, no se le quita');
assert.ok(experience.includes("if (e.key === 'Escape' && document.getElementById('ux-drawer-layer')) closeDrawer();"),
  'Escape sigue cerrando el panel');

// ── Saltar al contenido ─────────────────────────────────────────────────
assert.ok(app.includes("const pageEl = h('div', { class: 'page fi', id: 'page', tabindex: '-1' });"),
  '#page puede recibir el foco del salto');
assert.ok(/root\.appendChild\(skipLink\);\s*shell\.appendChild\(sb\);/.test(app),
  'el salto es lo primero que se enfoca con el teclado');
assert.ok(app.includes("onclick: e => { e.preventDefault(); document.getElementById('page')?.focus(); }"),
  'el salto lleva el foco sin cambiar la dirección de la ventana');
assert.ok(ves.includes('.ves-skip-link:focus { transform: none; }') && ves.includes('.page[tabindex="-1"]:focus-visible { outline: none !important; }'),
  'ves.css esconde el salto hasta el foco y no dibuja un anillo alrededor de la página');

// ── Tanda 2: menú por grupos ────────────────────────────────────────────
const tour = read('src/js/tour.js');
const groupsFrom = app.indexOf('const VES_NAV_GROUPS');
const groupsTo = app.indexOf('function vesNavGroupLabel');
assert.ok(groupsFrom > 0 && groupsTo > groupsFrom, 'se localiza la tabla de grupos');
const nav = {};
vm.runInNewContext(`${app.slice(groupsFrom, groupsTo)}\nthis.out = { VES_NAV_GROUPS, VES_NAV_GROUP_OF, VES_NAV_ORDER, vesNavGroups };`, nav);
// Los objetos creados dentro de vm son de otro «reino»: se pasan a datos simples para comparar.
const plain = value => JSON.parse(JSON.stringify(value));
const VES_NAV_GROUPS = plain(nav.out.VES_NAV_GROUPS);
const VES_NAV_GROUP_OF = plain(nav.out.VES_NAV_GROUP_OF);
const VES_NAV_ORDER = plain(nav.out.VES_NAV_ORDER);
const vesNavGroups = list => plain(nav.out.vesNavGroups(list));

assert.deepStrictEqual(VES_NAV_GROUPS.map(g => g.label),
  ['Espacio de trabajo', 'Comercial', 'Operaciones', 'Finanzas', 'Equipo y empresa', 'Herramientas'],
  'los mismos seis grupos que Cloud, en el mismo orden');

// Las listas que deciden quién ve cada módulo no cambian (test-sidebar.js las
// vigila); aquí: cada módulo posible tiene su grupo.
const navRegion = app.slice(app.indexOf('const adminNavItems'), app.indexOf("const items = ['admin'"));
const possibleKeys = [...new Set([...navRegion.matchAll(/key:\s*'([^']+)'/g)].map(m => m[1]))];
assert.strictEqual(possibleKeys.length, 26, 'los 26 módulos posibles del menú');
for (const key of possibleKeys) {
  assert.ok(VES_NAV_GROUPS.some(g => g.id === VES_NAV_GROUP_OF[key]), `${key} tiene un grupo válido`);
}
assert.deepStrictEqual([...VES_NAV_ORDER].sort(), [...possibleKeys].sort(), 'la tabla no inventa ni olvida módulos');

// Agrupar no pierde, no repite ni agrega módulos; respeta el orden de la tabla
// (el de Cloud) y omite los grupos vacíos. Se prueba con todas las entradas y
// con 2000 subconjuntos (roles, permisos y módulos activos distintos).
const items = keys => keys.map(key => ({ key, label: key }));
const flat = groups => groups.flatMap(g => g.items.map(it => it.key));
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let round = 0; round < 2000; round++) {
  const subset = round === 0 ? possibleKeys : possibleKeys.filter(() => random() < 0.5);
  const groups = vesNavGroups(items(subset));
  assert.deepStrictEqual([...flat(groups)].sort(), [...subset].sort(), 'mismos módulos antes y después de agrupar');
  assert.ok(groups.every(g => g.items.length > 0), 'sin grupos vacíos');
  for (const g of groups) {
    const ranks = g.items.map(it => VES_NAV_ORDER.indexOf(it.key));
    assert.deepStrictEqual(ranks, [...ranks].sort((a, b) => a - b), `orden de Cloud en ${g.group.label}`);
    assert.ok(g.items.every(it => VES_NAV_GROUP_OF[it.key] === g.group.id), `cada módulo en su grupo (${g.group.label})`);
  }
}
assert.deepStrictEqual(flat(vesNavGroups(items(['pos', 'caja', 'ventas', 'clientes']))), ['pos', 'ventas', 'clientes', 'caja'],
  'un cajero ve sus módulos en el orden de Cloud');
assert.deepStrictEqual(vesNavGroups(items(['sin-grupo'])).map(g => g.group.id), ['tools'], 'un módulo sin grupo no se pierde');

// Comportamiento del menú.
assert.ok(app.includes('const collapsible = !sbSm && visible.length > 8;'), 'con 8 módulos o menos los grupos no se pliegan');
assert.ok(app.includes("return `velo.ves.nav-open.${business}.${user?.id || 'terminal'}`;"), 'grupos abiertos por negocio y usuario');
assert.ok(app.includes("'aria-expanded': String(open), 'aria-controls': bodyId,"), 'encabezado de grupo con estado para el lector');
assert.ok(app.includes('inner.inert = !open;'), 'lo plegado no recibe el foco');
assert.ok(app.includes("'aria-current': page === it.key ? 'page' : null,"), 'el módulo activo se anuncia');
assert.ok(/ni\.setAttribute\('aria-current', 'page'\);[\s\S]{0,140}vesNavReveal\(page\);/.test(app),
  'al cambiar de pantalla se marca el módulo y se abre su grupo');
assert.ok(app.includes("crumb ? h('nav', { class: 'ves-crumbs', 'aria-label': 'Ubicación' }"), 'la ruta va encima del título');
assert.ok(app.includes("'aria-label': sbSm ? 'Expandir menú lateral' : 'Contraer menú lateral',"), 'el botón del menú dice qué hace');
assert.ok(tour.includes("if (navKey) window.veloNavReveal?.(navKey);"), 'el recorrido guiado abre el grupo del módulo que señala');

console.log('✓ Velo Experience Desktop: avisos anunciados, foco del panel lateral, «Saltar al contenido» y menú por grupos');
