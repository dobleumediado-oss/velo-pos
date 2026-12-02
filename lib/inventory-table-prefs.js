'use strict';
// Preferencias de la tabla de inventario y vistas guardadas, por usuario. Nada de esto es
// confiable para seguridad: el servidor vuelve a validar columnas, filtros y permisos en cada consulta.
const { COLUMNS, PAGE_SIZES, sanitizeParams } = require('./inventory-query');

function ensureSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS inventory_table_prefs (user_id INTEGER PRIMARY KEY REFERENCES users(id), config TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    CREATE TABLE IF NOT EXISTS inventory_saved_views (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, config TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), UNIQUE(user_id,name));`);
}

// Configuración válida: solo claves conocidas, columnas del catálogo y valores primitivos.
function sanitizeConfig(raw = {}) {
  const base = sanitizeParams({ ...raw, page: 1 }, true);   // se conservan filtros por costo; la consulta los ignora sin permiso
  const columns = {};
  for (const view of Object.keys(COLUMNS)) {
    const known = new Set(COLUMNS[view].map(c => c.id)); const given = raw.columns && Array.isArray(raw.columns[view]) ? raw.columns[view] : null;
    if (given) columns[view] = [...new Set(given.map(String).filter(id => known.has(id)))];
  }
  return { view: base.view, columns, density: raw.density === 'compacta' ? 'compacta' : 'detallada', pageSize: PAGE_SIZES.includes(Number(raw.pageSize)) ? Number(raw.pageSize) : 50,
    sort: base.sort, filters: base.filters, search: base.search };
}

const parse = text => { try { return JSON.parse(text); } catch { return {}; } };
function getPrefs(db, userId) { const row = db.prepare('SELECT config FROM inventory_table_prefs WHERE user_id=?').get(Number(userId)); return row ? sanitizeConfig(parse(row.config)) : null; }
function setPrefs(db, userId, config) {
  const clean = sanitizeConfig(config);
  db.prepare("INSERT INTO inventory_table_prefs(user_id,config) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET config=excluded.config,updated_at=datetime('now','localtime')").run(Number(userId), JSON.stringify(clean));
  return clean;
}
function listViews(db, userId) { return db.prepare('SELECT id,name,config,updated_at FROM inventory_saved_views WHERE user_id=? ORDER BY name COLLATE NOCASE').all(Number(userId)).map(r => ({ id: r.id, name: r.name, config: sanitizeConfig(parse(r.config)), updatedAt: r.updated_at })); }
function saveView(db, userId, { name, config }) {
  const clean = String(name || '').trim();
  if (clean.length < 2 || clean.length > 60) throw new Error('El nombre de la vista debe tener entre 2 y 60 letras');
  if (db.prepare('SELECT COUNT(*) n FROM inventory_saved_views WHERE user_id=?').get(Number(userId)).n >= 30 && !db.prepare('SELECT 1 FROM inventory_saved_views WHERE user_id=? AND name=?').get(Number(userId), clean)) throw new Error('Ya tienes 30 vistas guardadas; elimina alguna primero');
  db.prepare(`INSERT INTO inventory_saved_views(user_id,name,config) VALUES(?,?,?) ON CONFLICT(user_id,name) DO UPDATE SET config=excluded.config,updated_at=datetime('now','localtime')`).run(Number(userId), clean, JSON.stringify(sanitizeConfig(config)));
  return listViews(db, userId);
}
function deleteView(db, userId, id) {
  const r = db.prepare('DELETE FROM inventory_saved_views WHERE id=? AND user_id=?').run(Number(id), Number(userId)); // solo las propias
  if (!r.changes) throw new Error('Vista no encontrada');
  return listViews(db, userId);
}

module.exports = { ensureSchema, sanitizeConfig, getPrefs, setPrefs, listViews, saveView, deleteView };
