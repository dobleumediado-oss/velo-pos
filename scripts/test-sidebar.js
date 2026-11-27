#!/usr/bin/env node
'use strict';

// Protege las reglas del sidebar observadas en 1.66.6:
//   · 26 entradas posibles; 23 para cajero (sin Configuración/Auditoría/Panel Dev).
//   · Toda entrada tiene su `case` en el router.
//   · Auditoría y Panel Dev siguen siendo exclusivos del superadmin.
//   · TECH y los flags de módulo siguen condicionando lo que corresponde.
// Es una prueba estática: no evalúa DOM ni sesión real.

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const app = fs.readFileSync(path.join(__dirname, '../src/js/app.js'), 'utf8');
const from = app.indexOf('const adminNavItems');
const to = app.indexOf("const items = ['admin'");
assert.ok(from > 0 && to > from, 'se localizan los arreglos del sidebar');

const region = app.slice(from, to);
const cajeroStart = region.indexOf('const cajeroNavItems');
assert.ok(cajeroStart > 0, 'se localiza el arreglo del cajero');
const adminRegion = region.slice(0, cajeroStart);
const cajeroRegion = region.slice(cajeroStart);
const adminKeys = [...adminRegion.matchAll(/key:\s*'([^']+)'/g)].map(m => m[1]);
const cajeroKeys = [...cajeroRegion.matchAll(/key:\s*'([^']+)'/g)].map(m => m[1]);

const unique = list => [...new Set(list)];
const admin = unique(adminKeys);
const cajero = unique(cajeroKeys);

assert.strictEqual(adminKeys.length, admin.length, 'el sidebar admin no repite claves');
assert.strictEqual(cajeroKeys.length, cajero.length, 'el sidebar cajero no repite claves');
assert.strictEqual(admin.length, 26, 'el admin puede ver 26 entradas');
assert.strictEqual(cajero.length, 23, 'el cajero puede ver 23 entradas');

// Toda entrada del sidebar tiene ruta en el router.
const cases = new Set([...app.matchAll(/case '([^']+)':/g)].map(m => m[1]));
const withoutRoute = [...new Set([...admin, ...cajero])].filter(key => !cases.has(key));
assert.deepStrictEqual(withoutRoute, [], `entradas sin ruta: ${withoutRoute.join(', ')}`);

// Auditoría y Panel Dev solo dentro del bloque de superadmin.
const superBlock = adminRegion.slice(adminRegion.indexOf("user?.role === 'superadmin'"));
assert.ok(superBlock.includes("key: 'auditoria'"), 'auditoría vive en el bloque superadmin');
assert.ok(superBlock.includes("key: 'superadmin'"), 'panel dev vive en el bloque superadmin');
assert.ok(!adminRegion.slice(0, adminRegion.indexOf("user?.role === 'superadmin'")).includes("key: 'auditoria'"),
  'auditoría no se muestra antes del guard de superadmin');

// Condiciones de vertical y módulos que no deben perderse.
assert.ok(/window\._vertical\?\.modules\?\.service_orders[\s\S]*key:'servicio'/.test(adminRegion),
  'servicio técnico depende de la capacidad TECH');
assert.ok(/window\._vertical\?\.id !== 'tech'[\s\S]*key: 'conduce'/.test(adminRegion),
  'conduces se oculta en TECH');
assert.ok(adminRegion.includes("_adminPuede('module_gastos')") &&
  adminRegion.includes("_adminPuede('module_contabilidad')") &&
  adminRegion.includes("_adminPuede('module_vendedores')"),
  'los módulos configurables conservan su condición');
assert.ok(cajeroRegion.includes('veloCanAccessModule'),
  'el cajero conserva la política central de acceso por usuario');

// La visibilidad no es autorización: el backend debe validar aparte.
const main = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8');
assert.ok(/requestUserId|_moduleAuthorizedUser|hasPermission/.test(main),
  'main conserva validación de permisos independiente del sidebar');

console.log('✓ Sidebar: 26 entradas admin / 23 cajero, rutas completas y guards de superadmin/TECH intactos');
