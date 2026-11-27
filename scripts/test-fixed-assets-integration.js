#!/usr/bin/env node
'use strict';

// Integración del repositorio de activos fijos extraído de database.js.
// Usa una base temporal desechable: nunca toca data/velo.db ni datos reales.
// Verifica contra el esquema real (versioning) que crear, consultar, depreciar,
// actualizar y dar de baja siguen funcionando tras la extracción.

const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert');

const tmpDir = path.join(os.tmpdir(), `velo_fixed_assets_${Date.now()}`);
const DB = require('../database');

let closed = false;
try {
  DB.initDB(tmpDir);
  const versioning = require('../versioning');
  versioning.initVersioning(DB.getDB(), tmpDir);
  try { versioning.seedAccountingCatalog(DB.getDB()); } catch { /* ya sembrado por migraciones */ }

  const repo = DB.fixedAssetsRepo;

  // Alta y campos derivados.
  const { id } = repo.create({
    name: 'Camioneta de prueba',
    cost: 120000,
    salvage_value: 0,
    useful_life_months: 60,
    acquisition_date: '2026-01-01',
  });
  const created = repo.getById(id);
  assert.ok(created, 'el activo creado se consulta por id');
  assert.strictEqual(created.monthly, 2000, 'cuota mensual calculada');
  assert.strictEqual(created.book_value, 120000, 'valor en libros inicial');

  // Resumen.
  assert.strictEqual(repo.summary().count, 1, 'el resumen cuenta el activo activo');

  // Corrida de depreciación: postea asiento y acumula.
  const run = repo.runDepreciation({ period: '2026-01', userId: 1 });
  assert.strictEqual(run.failed, 0, 'la corrida no falla');
  assert.ok(run.posted + run.skipped > 0, 'la corrida procesa el activo');
  const afterRun = repo.getById(id);
  assert.strictEqual(Number(afterRun.accumulated), 2000, 'acumula la cuota del período');

  // Actualización.
  repo.update(id, { notes: 'actualizado en prueba' });
  assert.strictEqual(repo.getById(id).notes, 'actualizado en prueba');

  // Baja.
  repo.dispose({ id, reason: 'prueba automática', userId: 1 });
  assert.strictEqual(repo.getById(id).status, 'dado_de_baja', 'la baja cambia el estado');

  console.log('✓ Activos fijos: integración contra SQLite temporal (alta, resumen, depreciación, baja)');
} finally {
  try { if (!closed && DB.getDB()) { DB.getDB().close(); closed = true; } } catch {}
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
}
