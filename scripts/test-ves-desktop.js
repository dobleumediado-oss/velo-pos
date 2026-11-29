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
// Saltos de línea normalizados: en Windows Git puede bajar los archivos con \r\n.
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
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

// ── Tanda 3: destellos del POS ──────────────────────────────────────────
const pulseSource = read('src/js/pos/pulse.js');
const cartView = read('src/js/pos/cart-view.js');
const pos = read('src/js/pos.js');
const customerSelection = read('src/js/pos/customer-selection.js');
const html = read('src/index.html');
const pulseCtx = { window: {} };
vm.runInNewContext(pulseSource, pulseCtx);
const P = pulseCtx.window.VeloPOSPulse;
assert.strictEqual(P.ARM_DELAY_MS, 700, 'aprende 700 ms, igual que Cloud');
assert.ok(ves.includes('--ves-dur-emphasis: 700ms;'), 'el destello dura lo mismo que HOLD_MS');
assert.strictEqual(P.HOLD_MS, 700);

let clock = 1000;
const t = P.createTracker(() => clock);
const fired = values => plain(t.update(values, 'inv:1'));
t.reset();
assert.deepStrictEqual(fired({ 'line:5:0': '1|100|0', 'keep:total': 'RD$100.00' }), {}, 'al abrir el POS no destella nada');
clock += 300;
assert.deepStrictEqual(fired({ 'line:5:0': '2|100|0', 'keep:total': 'RD$200.00' }), {}, 'mientras aprende, un cambio tampoco destella');
clock += 500;
assert.deepStrictEqual(fired({ 'line:5:0': '2|100|0', 'keep:total': 'RD$200.00' }), {}, 'sin cambios, sin destello');
assert.deepStrictEqual(fired({ 'line:5:0': '3|100|0', 'keep:total': 'RD$300.00' }), { 'line:5:0': 0, 'keep:total': 0 }, 'cambio real: destella la línea y el TOTAL');
clock += 250;
assert.deepStrictEqual(fired({ 'line:5:0': '3|100|0', 'keep:total': 'RD$300.00' }), { 'line:5:0': 250, 'keep:total': 250 },
  'si el carrito se redibuja a mitad, el destello sigue donde iba');
clock += 500;
assert.deepStrictEqual(fired({ 'line:5:0': '3|100|0', 'keep:total': 'RD$300.00' }), {}, 'terminado, ya no se repone');
assert.deepStrictEqual(fired({ 'line:5:0': '3|100|0', 'line:9:0': '1|50|0', 'keep:total': 'RD$350.00' }), { 'line:9:0': 0, 'keep:total': 0 },
  'una línea nueva destella');
// Cambio de factura: el cliente llega primero (touch) y el carrito después (update);
// nada destella aunque sean llamadas distintas.
assert.strictEqual(t.touch('keep:customer', '7||', 'inv:2'), null, 'cliente de la otra factura: se aprende');
assert.deepStrictEqual(plain(t.update({ 'line:7:0': '1|10|0', 'keep:total': 'RD$10.00' }, 'inv:2')), {}, 'cambiar de factura no destella');
clock += 800;
assert.deepStrictEqual(plain(t.update({ 'line:5:0': '3|100|0', 'line:9:0': '1|50|0', 'keep:total': 'RD$350.00' }, 'inv:1')), {},
  'volver a la otra factura tampoco');
assert.deepStrictEqual(plain(t.update({ 'line:7:0': '2|10|0', 'keep:total': 'RD$20.00' }, 'inv:2')), { 'line:7:0': 0, 'keep:total': 0 },
  'en la factura nueva, ya aprendida, un cambio real destella');
clock += 10;
assert.strictEqual(t.touch('keep:total', 'RD$9.00', 'inv:1'), 0, 'TOTAL escrito aparte (descuento): destella');
// Factura nueva: el carrito se dibuja antes que el cliente; el cliente que
// aparece por primera vez (Consumidor Final) no destella (QA en la app real).
assert.deepStrictEqual(plain(t.update({ 'keep:total': 'RD$0.00' }, 'inv:3')), {}, 'factura nueva: el carrito se aprende');
assert.strictEqual(t.touch('keep:customer', '1||', 'inv:3'), null, 'factura nueva: el cliente que aparece no destella');
assert.strictEqual(t.touch('keep:customer', '1||', 'inv:1'), null, 'el cliente aparece por primera vez en una factura dibujada: no destella');
assert.strictEqual(t.touch('keep:customer', '2||', 'inv:1'), 0, 'cambiar de cliente: destella');
assert.strictEqual(t.touch('keep:customer', '2||', 'inv:1'), 0, 'mismo instante: sigue siendo el mismo destello');
clock += 50;
assert.strictEqual(t.touch('keep:customer', '2||', 'inv:1'), 50, 'sin cambio no vuelve a empezar');
t.reset();
assert.strictEqual(t.touch('keep:customer', '1||', 'inv:1'), null, 'al volver a abrir el POS, se aprende de nuevo');
assert.deepStrictEqual(plain(P.lineKeys([{ pid: 5 }, { pid: 9 }, { pid: 5 }])), ['line:5:0', 'line:9:0', 'line:5:1'],
  'dos líneas del mismo producto tienen claves distintas');
assert.strictEqual(P.span('ves-pulse', null), '', 'sin destello, nada');
assert.strictEqual(P.span('ves-pulse', 0), '<span class="ves-pulse" aria-hidden="true"></span>');
assert.strictEqual(P.span('ves-pulse', 250), '<span class="ves-pulse" aria-hidden="true" style="animation-delay:-250ms"></span>');
assert.deepStrictEqual(plain(P.forCart(null, null, 'x')), {}, 'si algo falla, forCart no rompe el carrito');
assert.doesNotThrow(() => { P.refreshTotal({ id: 1 }, 'RD$1.00'); P.customer({ id: 1 }); }, 'sin DOM, no rompe nada');

// Integración: la cifra no se anima; el destello va como primer hijo (ves.css usa :has(> .ves-pulse)).
assert.ok(cartView.includes('<div class="cart-item">${pulse.line(idx)}'), 'destello en la línea');
assert.ok(cartView.includes('<div class="tr grand">${pulse.total()}<span>TOTAL</span><span id="pos-total-value">${fmt(total)}</span></div>'),
  'destello detrás del TOTAL; la cifra sigue igual');
assert.ok(pos.includes("setText('pos-total-value', fmt(total));\n  window.VeloPOSPulse?.refreshTotal(inv, fmt(total));"), 'el TOTAL que cambia sin redibujar también destella');
assert.ok(customerSelection.includes('window.VeloPOSPulse?.customer(inv);'), 'aro al cambiar de cliente');
assert.ok(html.indexOf('js/pos/pulse.js') > 0 && html.indexOf('js/pos/pulse.js') < html.indexOf('js/pos/cart-view.js'), 'pulse.js se carga antes del carrito');

// ── F10: contrato compartido con Cloud (src/ves-contract.json) ─────────
const contract = JSON.parse(read('src/ves-contract.json'));
assert.deepStrictEqual(VES_NAV_GROUPS, contract.navGroups, 'grupos del menú = contrato');
const contractGroupOf = Object.fromEntries(contract.navModules.map(m => [m.key, m.group]));
const contractOrder = contract.navModules.map(m => m.key);
for (const key of VES_NAV_ORDER) assert.strictEqual(VES_NAV_GROUP_OF[key], contractGroupOf[key], `grupo de ${key} = contrato`);
const positions = VES_NAV_ORDER.map(key => contractOrder.indexOf(key));
assert.ok(positions.every(p => p >= 0), 'todo módulo de Desktop está en el contrato');
assert.deepStrictEqual(positions, [...positions].sort((a, b) => a - b), 'el orden de Desktop sigue el del contrato');
assert.ok(app.includes(`const collapsible = !sbSm && visible.length > ${contract.navCollapseAbove};`), 'pliega con más de N módulos, como el contrato');
assert.ok(data.includes(`}, ${contract.toast.visibleMs});`) && data.includes(`setTimeout(remove, ${contract.toast.leaveFallbackMs});`)
  && data.includes(`offset += el.offsetHeight + ${contract.toast.stackGapPx};`), 'tiempos y separación de avisos = contrato');
assert.strictEqual(P.ARM_DELAY_MS, contract.pulse.armDelayMs, 'aprendizaje de destellos = contrato');
assert.strictEqual(P.HOLD_MS, contract.pulse.holdMs, 'duración de destellos = contrato');

// ── F10: una sola regla de Tab en Desktop (panel lateral y recorrido) ───
const wrapFrom = experience.indexOf('  function wrapTab(');
const wrapTo = experience.indexOf('  // Tab en el borde del panel da la vuelta.');
assert.ok(wrapFrom > 0 && wrapTo > wrapFrom, 'se localiza wrapTab');
const focusDoc = { activeElement: null };
const wrapCtx = { document: focusDoc };
vm.runInNewContext(`${experience.slice(wrapFrom, wrapTo)}\nthis.wrapTab = wrapTab;`, wrapCtx);
const el = name => ({ name, focus() { focusDoc.activeElement = this; } });
const [b1, b2, b3, outside] = [el('cerrar'), el('tema'), el('densidad'), el('fuera')];
const box = { contains: node => [b1, b2, b3].includes(node) };
const key = (shiftKey = false) => { const e = { key: 'Tab', shiftKey, prevented: false, preventDefault() { this.prevented = true; } }; return e; };
const tab = (shift, opts) => { const e = key(shift); const moved = wrapCtx.wrapTab(e, [b1, b2, b3], box, opts); return [moved, e.prevented, focusDoc.activeElement?.name]; };
focusDoc.activeElement = b3; assert.deepStrictEqual(tab(false), [true, true, 'cerrar'], 'Tab en el último vuelve al primero');
focusDoc.activeElement = b1; assert.deepStrictEqual(tab(true), [true, true, 'densidad'], 'Mayús+Tab en el primero va al último');
focusDoc.activeElement = b2; assert.deepStrictEqual(tab(false), [false, false, 'tema'], 'en medio, Tab sigue normal');
focusDoc.activeElement = outside; assert.deepStrictEqual(tab(false), [false, false, 'fuera'], 'recorrido: con el foco fuera no actúa');
focusDoc.activeElement = outside; assert.deepStrictEqual(tab(false, { pullIn: true }), [true, true, 'cerrar'], 'panel: con el foco fuera, lo regresa');
assert.strictEqual(wrapCtx.wrapTab({ key: 'Enter' }, [b1], box), false, 'solo Tab');
assert.ok(experience.includes("wrapTab(e, drawerFocusable(layer), layer, { pullIn: true });"), 'el panel usa la regla común');
assert.ok(experience.includes('openDrawer, closeDrawer, wrapTab,'), 'la regla se expone para el recorrido');
assert.ok(tour.includes("window.VeloExperience?.wrapTab?.(event,[...(card?.querySelectorAll('button:not([disabled])') || [])],card);"), 'el recorrido usa la regla común');
assert.ok(!/document\.activeElement===first/.test(tour), 'sin copia vieja de la regla en el recorrido');

console.log('✓ Velo Experience Desktop: avisos anunciados, foco del panel lateral, «Saltar al contenido», menú por grupos, destellos del POS, contrato con Cloud y una sola regla de Tab');
