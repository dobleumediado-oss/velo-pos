'use strict';

// SQLite no deja cambiar un CHECK con ALTER TABLE, así que ampliar los tipos de
// ecf_sequences (E33, E34, E44 y E45 además de E31 y E32) obliga a recrear la tabla.
// Se conservan los mismos id, para que ecf_documents.sequence_id siga apuntando
// al rango correcto, y se verifica la integridad antes de confirmar.
const SALE_TYPES = ['E31', 'E32', 'E44', 'E45'];
const NOTE_TYPES = ['E33', 'E34'];
const ALL_TYPES = [...SALE_TYPES, ...NOTE_TYPES];

function ensureSequenceTypes(db) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='ecf_sequences'").get();
  if (!row || /E45/.test(row.sql)) return { rebuilt: false };
  const columns = db.prepare('PRAGMA table_info(ecf_sequences)').all().map(col => col.name);
  const hasActive = columns.includes('active');
  const list = ALL_TYPES.map(type => `'${type}'`).join(',');
  if (!db.inTransaction) throw new Error('ensureSequenceTypes debe correr dentro de una transacción.');
  // Las claves foráneas se verifican al confirmar, no al soltar la tabla vieja.
  db.pragma('defer_foreign_keys = ON');
  // Se respalda en una tabla temporal, se recrea con el mismo nombre (así las claves foráneas de
  // ecf_documents siguen apuntando a ella) y se reinsertan las filas con su mismo id.
  db.exec(`
    CREATE TEMP TABLE ecf_sequences_backup AS SELECT * FROM ecf_sequences;
    DROP TABLE ecf_sequences;
    CREATE TABLE ecf_sequences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      environment TEXT NOT NULL CHECK(environment IN ('test','production')),
      type TEXT NOT NULL CHECK(type IN (${list})),
      issuer_rnc TEXT NOT NULL,
      first_ncf TEXT NOT NULL,
      last_ncf TEXT NOT NULL,
      next_number INTEGER NOT NULL,
      expiry_date TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );
    INSERT INTO ecf_sequences(id,environment,type,issuer_rnc,first_ncf,last_ncf,next_number,expiry_date,active)
      SELECT id,environment,type,issuer_rnc,first_ncf,last_ncf,next_number,expiry_date,${hasActive ? 'active' : '1'}
      FROM ecf_sequences_backup;
    DROP TABLE ecf_sequences_backup;
  `);
  const broken = db.prepare('PRAGMA foreign_key_check').all();
  if (broken.length) throw new Error('La verificación de claves foráneas de e-CF falló tras ampliar los tipos.');
  return { rebuilt: true };
}

module.exports = { SALE_TYPES, NOTE_TYPES, ALL_TYPES, ensureSequenceTypes };
