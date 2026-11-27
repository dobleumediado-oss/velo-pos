#!/usr/bin/env node
'use strict';

// Caracteriza Envíos sobre SQLite temporal. Nunca abre una base de clientes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const DB = require('../database');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'velo_deliveries_repo_'));
try {
  DB.initDB(dir);
  const repo = DB.deliveriesRepo;
  const db = DB.getDB();
  const empty = { pendiente: 0, en_camino: 0, entregado: 0, fuel_cost: 0 };
  assert.deepEqual(repo.getSummary(), empty);
  const create = (status, fuelCost) => repo.create({
    dest_address: 'Destino sintético', status, fuel_cost: fuelCost,
  });
  const pending = create('pendiente', 20);
  create('en_camino', 17);
  create('entregado', 12.5);
  create('entregado', 0);
  create('cancelado', 90);
  assert.deepEqual(repo.getSummary(), {
    pendiente: 1, en_camino: 1, entregado: 2, fuel_cost: 12.5,
  });
  assert.equal(repo.getAll().length, 5);
  assert.equal(repo.getAll({ status: 'pendiente' })[0].id, pending);
  db.prepare("UPDATE deliveries SET created_at='2026-01-02 12:00:00' WHERE id=?").run(pending);
  assert.equal(repo.getAll({ from: '2026-01-02', to: '2026-01-02 23:59:59' }).length, 1);
  assert.throws(() => repo.updateStatus(pending, 'entregado', 1), /No se puede cambiar/);
  repo.updateStatus(pending, 'en_camino', 1);
  repo.updateStatus(pending, 'entregado', 1);
  assert.ok(repo.getById(pending).delivered_at);
  assert.equal(repo.getSummary().fuel_cost, 32.5);
  repo.updateStatus(pending, 'cancelado', 1);
  assert.equal(repo.getById(pending).delivered_at, null);
  assert.equal(repo.getSummary().fuel_cost, 12.5);
  assert.throws(() => repo.updateStatus(pending, 'en_camino', 1), /No se puede cambiar/);
  const before = repo.getById(pending);
  const updated = repo.update(pending, { delivery_fee: 0, carrier_tracking: 'QA-1' });
  assert.equal(updated.delivery_fee, 0);
  assert.equal(updated.carrier_tracking, 'QA-1');
  assert.equal(updated.dest_address, before.dest_address);
  assert.equal(updated.status, 'cancelado');
  repo.setExpense(pending, null);
  assert.equal(repo.getById(pending).expense_id, null);
  assert.throws(() => repo.update(-1), /Envío no encontrado/);
  assert.throws(() => repo.updateStatus(-1, 'en_camino', 1), /Envío no encontrado/);
  assert.throws(() => repo.create({ customer_id: 999, customer_contact_id: 999 }), /representante/);
  assert.throws(() => repo.create({ customer_id: 999, customer_branch_id: 999 }), /sucursal/);

  // Verifica la reducción de consultas sin cambiar el resultado público.
  let queries = 0;
  const prepare = db.prepare;
  db.prepare = function(sql) { queries++; return prepare.call(this, sql); };
  try {
    assert.deepEqual(repo.getSummary(), { pendiente: 0, en_camino: 1, entregado: 2, fuel_cost: 12.5 });
  } finally { db.prepare = prepare; }
  assert.equal(queries, Number(process.env.VELO_EXPECT_SUMMARY_QUERIES || 1));

  // Una fábrica ya creada debe consultar el negocio vigente, no capturar el anterior.
  const { createDeliveriesRepo } = require('../src/main/repos/deliveries-repo');
  const Database = require('better-sqlite3');
  const second = new Database(':memory:');
  try {
    second.exec('CREATE TABLE deliveries (status TEXT, fuel_cost REAL)');
    let active = db;
    let getterCalls = 0;
    const isolated = createDeliveriesRepo({ getDb: () => { getterCalls++; return active; } });
    assert.equal(getterCalls, 0, 'crear el repositorio no abre la conexión');
    assert.equal(isolated.getSummary().entregado, 2);
    active = second;
    assert.deepEqual(isolated.getSummary(), empty, 'no mezcla datos de negocios');
    active = db;
    assert.equal(isolated.getSummary().entregado, 2);
    assert.equal(getterCalls, 3);
  } finally { second.close(); }
  console.log(`✓ Envíos: filtros, edición, transiciones, validaciones y resumen; ${queries} consulta(s) de resumen`);
} finally {
  try { DB.getDB().close(); } catch {}
  fs.rmSync(dir, { recursive: true, force: true });
}
