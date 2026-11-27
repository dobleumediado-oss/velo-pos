#!/usr/bin/env node
'use strict';

// Caracterización del repositorio de activos fijos extraído de database.js.
// No abre Electron ni SQLite: usa un doble de la base para congelar la
// aritmética de depreciación y el contrato de la fábrica.

const assert = require('assert');
const { createFixedAssetsRepo } = require('../src/main/repos/fixed-assets-repo');

const asset = {
  id: 7,
  name: 'Camioneta',
  cost: 120000,
  salvage_value: 0,
  useful_life_months: 60,
  accumulated: 20000,
  acquisition_date: '2025-01-15',
  status: 'activo',
};

const calls = [];
const fakeDb = {
  prepare(sql) {
    return {
      all(...args) {
        calls.push({ sql, args });
        if (/^SELECT \* FROM fixed_assets/.test(sql)) return [asset];
        return [];
      },
      get() { return undefined; },
      run() { return { changes: 0 }; },
    };
  },
};

const repo = createFixedAssetsRepo({
  getDb: () => fakeDb,
  audit: () => {},
  accountingRepo: { createEntry: () => ({ entryId: 1 }) },
});

// ── Aritmética de depreciación ─────────────────────────────────────────────
assert.strictEqual(repo.monthlyAmount(asset), 2000, 'cuota mensual lineal');
assert.strictEqual(repo.monthlyAmount({ cost: 1000, salvage_value: 1000, useful_life_months: 12 }), 0,
  'sin base depreciable no hay cuota');
assert.strictEqual(repo.monthlyAmount({ cost: 1000, salvage_value: 0, useful_life_months: 0 }), 0,
  'vida útil cero no divide');
assert.strictEqual(repo.remaining(asset), 100000, 'saldo por depreciar');
assert.strictEqual(repo.bookValue(asset), 100000, 'valor en libros');

// ── Último día del período ─────────────────────────────────────────────────
assert.strictEqual(repo._lastDayOfMonth('2026-02'), '2026-02-28');
assert.strictEqual(repo._lastDayOfMonth('2024-02'), '2024-02-29', 'año bisiesto');
assert.strictEqual(repo._lastDayOfMonth('2026-12'), '2026-12-31');

// ── Filtro por estado y campos derivados ───────────────────────────────────
const activos = repo.getAll({ status: 'activo' });
assert.strictEqual(activos.length, 1);
assert.strictEqual(activos[0].monthly, 2000);
assert.strictEqual(activos[0].remaining, 100000);
assert.strictEqual(activos[0].book_value, 100000);
assert.ok(/WHERE status=\?/.test(calls.at(-1).sql), 'el estado se filtra en SQL, no en JS');
assert.deepStrictEqual(calls.at(-1).args, ['activo']);

// ── Resumen y redondeo ─────────────────────────────────────────────────────
const resumen = repo.summary();
assert.deepStrictEqual(resumen, {
  count: 1,
  totalCost: 120000,
  totalAccum: 20000,
  totalBook: 100000,
});

// ── Validaciones de entrada ────────────────────────────────────────────────
assert.throws(() => repo.runDepreciation({ period: 'abc' }), /Período inválido/);
assert.throws(() => repo.dispose({ id: 999 }), /Activo no encontrado/);

console.log('✓ Activos fijos: aritmética, filtro y validaciones conservadas tras la extracción');
