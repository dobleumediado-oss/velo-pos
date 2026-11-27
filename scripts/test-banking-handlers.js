#!/usr/bin/env node
'use strict';

// Ejecuta los handlers reales con dependencias en memoria: no abre SQLite ni Electron.
const assert = require('node:assert/strict');
const { registerBankingHandlers } = require('../src/main/ipc/handlers/banking');

async function run() {
  const handlers = new Map();
  const queries = [];
  let summary = { total: 600, byCaja: 100, byBank: 500 };
  let getterCalls = 0;
  let income = 120;
  let expense = -30;
  let connectionError = null;
  const denied = { ok: false, error: 'Sin permiso' };
  registerBankingHandlers({
    ipcMain: { handle(channel, handler) {
      assert.ok(!handlers.has(channel), `canal duplicado: ${channel}`);
      handlers.set(channel, handler);
    } },
    financialAccountsRepo: { getSummary: () => summary },
    getDb() {
      getterCalls++;
      if (connectionError) throw connectionError;
      return { prepare(sql) { return { get(month) {
        queries.push({ sql, month });
        assert.match(sql, /financial_movements/);
        assert.match(sql, /status='activo'/);
        assert.match(sql, /strftime\('%Y-%m',created_at\)=\?/);
        if (sql.includes("'deposito'")) return income === undefined ? undefined : { v: income };
        assert.ok(sql.includes("'retiro'"));
        return expense === undefined ? undefined : { v: expense };
      } }; } };
    },
    requireAccountingRole: () => null,
    noAcctRole: denied,
  });
  assert.equal(handlers.size, 17);
  assert.equal(getterCalls, 0, 'registrar no abre la conexión');
  const result = await handlers.get('financial:getSummary')();
  assert.deepEqual(result, { ok: true, data: {
    total_active: 600, total_caja: 100, total_banco: 500,
    total_income_month: 120, total_expenses_month: -30,
  } });
  assert.equal(getterCalls, 1);
  assert.equal(queries.length, 2);
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  assert.ok(queries.every(q => q.month === month), 'conserva el período local vigente');

  summary = {};
  income = undefined;
  expense = undefined;
  assert.deepEqual(await handlers.get('financial:getSummary')(), { ok: true, data: {
    total_active: 0, total_caja: 0, total_banco: 0,
    total_income_month: 0, total_expenses_month: 0,
  } });
  assert.equal(getterCalls, 2, 'obtiene la conexión vigente en cada llamada');
  connectionError = new Error('Base no disponible');
  assert.deepEqual(await handlers.get('financial:getSummary')(), {
    ok: false, error: 'Base no disponible',
  });

  // Rechaza mutaciones antes de acceder a repositorios o auditoría.
  for (const channel of [
    'financial:create', 'financial:update', 'financial:toggleActive',
    'financial:addMovement', 'financial:transfer', 'financial:cancelMovement',
    'bank:importStatement', 'bank:autoMatch', 'bank:manualMatch',
    'bank:unmatch', 'bank:ignoreLine', 'bank:clearBatch',
  ]) {
    assert.deepEqual(await handlers.get(channel)(null, { requestUserId: 9 }), denied, channel);
  }
  console.log('✓ Bancos: resumen real, conexión diferida, ceros, errores y 12 mutaciones protegidas');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
