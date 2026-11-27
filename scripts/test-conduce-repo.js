#!/usr/bin/env node
'use strict';

// Caracterización del repositorio de conduces extraído de database.js.
// Usa una base temporal: nunca toca data/velo.db.
// Verifica numeración, estados, lectura y anulación sin cambiar reglas.

const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert');

const tmpDir = path.join(os.tmpdir(), `velo_conduce_${Date.now()}`);
const DB = require('../database');

try {
  DB.initDB(tmpDir);
  require('../versioning').initVersioning(DB.getDB(), tmpDir);

  const repo = DB.conduceRepo;
  assert.ok(repo, 'database.js re-exporta conduceRepo');

  // Base vacía.
  assert.deepStrictEqual(repo.getAll(), [], 'sin conduces al inicio');

  // Vista previa del número y creación real consumen el mismo correlativo.
  const preview = repo.generateNumber();
  assert.match(preview, /^[A-Z]+-\d+$/, 'número con prefijo y ceros');

  const id = repo.create({ header: { customer_name: 'Cliente de prueba', notes: 'prueba' }, items: [], charges: [], userId: 1 });
  const created = repo.getById(id);
  assert.ok(created, 'el conduce se consulta por id');
  assert.strictEqual(created.number, preview, 'el número creado coincide con la vista previa');
  assert.strictEqual(created.status, 'borrador');
  assert.deepStrictEqual(created.items, [], 'sin artículos');
  assert.deepStrictEqual(repo.invoiceableLines(id), [], 'sin líneas facturables');

  // Transiciones documentales.
  assert.strictEqual(repo.canTransition('borrador', 'preparado'), true);
  assert.strictEqual(repo.canTransition('borrador', 'entregado'), false);
  assert.strictEqual(repo.canTransition('anulado', 'despachado'), false);

  const prepared = repo.setStatus(id, 'preparado', { userId: 1 });
  assert.strictEqual(prepared.status, 'preparado');

  // Anulación exige motivo y no permite repetir.
  assert.throws(() => repo.cancel(id, { reason: '' }), /motivo/i);
  const cancelled = repo.cancel(id, { userId: 1, reason: 'prueba de anulación' });
  assert.strictEqual(cancelled.status, 'anulado');
  assert.throws(() => repo.cancel(id, { reason: 'otra vez' }), /ya está anulado/i);

  // Errores de entrada.
  assert.ok(!repo.getById(999999), 'un id inexistente no devuelve fila');
  assert.throws(() => repo.invoiceFromConduce({ conduceId: 999999 }), /no encontrado/i);

  // Los anulados no aparecen en el listado normal; siguen consultables por id.
  assert.ok(!repo.getAll().some(row => row.id === id), 'el anulado no se lista');
  assert.strictEqual(repo.getById(id).status, 'anulado', 'el anulado se consulta por id');
  assert.ok(!repo.getAll({ status: 'anulado' }).some(row => row.id === id),
    'el listado excluye anulados incluso con filtro (comportamiento existente)');

  console.log('✓ Conduces: numeración, estados, anulación y filtros conservados tras la extracción');
} finally {
  try { DB.getDB()?.close(); } catch {}
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
}
