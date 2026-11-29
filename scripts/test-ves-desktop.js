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

console.log('✓ Velo Experience Desktop: avisos anunciados, foco del panel lateral y «Saltar al contenido»');
