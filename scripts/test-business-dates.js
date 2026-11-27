#!/usr/bin/env node
'use strict';

// Fecha de negocio (America/Santo_Domingo) para Desktop 1.66.6.
// Congela el defecto DC-1: en RD (UTC-4), de 20:00 a medianoche, toISOString()
// devolvía el día siguiente y el POS/fiscal fechaban el documento en el futuro.
// No depende de la zona horaria de la máquina: usa instantes UTC fijos.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const {
  BUSINESS_TIME_ZONE,
  localDateStr,
  localMonthStr,
  localTimeStr,
  addDaysStr,
  daysBetween,
} = require('../src/js/business-dates');
const dates = require('../lib/dates');

assert.strictEqual(BUSINESS_TIME_ZONE, 'America/Santo_Domingo', 'zona única del negocio');

// El caso que fallaba en la compuerta: 22:00 en RD ya es el día siguiente en UTC.
assert.strictEqual(localDateStr(new Date('2026-11-24T02:00:00Z')), '2026-11-23');
assert.strictEqual(localDateStr(new Date('2026-11-24T03:59:59Z')), '2026-11-23');
assert.strictEqual(localDateStr(new Date('2026-11-24T04:00:00Z')), '2026-11-24');
assert.strictEqual(localDateStr(new Date('2026-11-24T13:00:00Z')), '2026-11-24');

assert.strictEqual(localMonthStr(new Date('2026-11-24T02:00:00Z')), '2026-11');
assert.strictEqual(localTimeStr(new Date('2026-11-24T02:00:00Z')), '22:00:00');
assert.strictEqual(localTimeStr(new Date('2026-11-24T04:00:00Z')), '00:00:00');

assert.strictEqual(addDaysStr('2026-11-30', 1), '2026-12-01');
assert.strictEqual(addDaysStr('2026-12-31', 1), '2027-01-01');
assert.strictEqual(addDaysStr('2024-02-28', 1), '2024-02-29');
assert.strictEqual(addDaysStr('2026-03-01', -1), '2026-02-28');
assert.strictEqual(daysBetween('2026-11-23', '2026-11-30'), 7);
assert.strictEqual(daysBetween('2026-11-30', '2026-12-01'), 1);
assert.throws(() => addDaysStr('23/11/2026', 1), /Fecha inválida/);

assert.strictEqual(dates.todayStr(), localDateStr(), 'todayStr() del main = fecha de negocio');
assert.match(dates.nowStr(), /^\d{2}:\d{2}:\d{2}$/);
assert.strictEqual(dates.addDaysStr('2026-11-30', 1), '2026-12-01');
assert.strictEqual(dates.BUSINESS_TIME_ZONE, BUSINESS_TIME_ZONE);

// El renderer recibe el mismo motor por la vía UMD.
const source = fs.readFileSync(path.join(__dirname, '../src/js/business-dates.js'), 'utf8');
const browser = { window: {}, Intl, Date };
vm.createContext(browser);
vm.runInContext(source, browser);
assert.ok(browser.VeloBusinessDates, 'el navegador recibe VeloBusinessDates');
assert.strictEqual(
  browser.VeloBusinessDates.localDateStr(new Date('2026-11-24T02:00:00Z')),
  '2026-11-23'
);

// Las fuentes de fecha de negocio ya no usan UTC.
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
assert.ok(/const today = \(\) => localDateStr\(\);/.test(read('src/js/data.js')),
  'data.js define today() con fecha de negocio');
assert.ok(!/new Date\(\)\.toISOString/.test(read('src/js/pos.js')),
  'pos.js no usa toISOString para la fecha de venta');
assert.ok(!/new Date\(\)\.toISOString\(\)\.split\('T'\)\[0\]/.test(read('database.js')),
  'database.js no usa UTC para fechas de negocio');
assert.ok(/const \{ todayStr, addDaysStr \} = require\('\.\/lib\/dates'\)/.test(read('main.js')),
  'el main usa la fecha de negocio compartida');
const html = read('src/index.html');
assert.ok(html.indexOf('js/business-dates.js') < html.indexOf('js/data.js'),
  'business-dates.js se carga antes que data.js');

console.log('✓ Fecha de negocio 1.66.6: 22:00 RD sigue siendo el mismo día; main y renderer comparten motor');
