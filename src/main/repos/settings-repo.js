'use strict';

function createSettingsRepo({ getDb }) {
  return {
    getAll() {
      const rows = getDb().prepare('SELECT key,value FROM settings').all();
      const obj  = {};
      rows.forEach(r => { obj[r.key] = r.value; });
      return obj;
    },
    get(key) {
      const r = getDb().prepare('SELECT value FROM settings WHERE key=?').get(key);
      return r ? r.value : null;
    },
    set(key, value) {
      getDb().prepare(`
        INSERT INTO settings(key,value,updated_at)
        VALUES(?,?,datetime('now'))
        ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at
      `).run(key, String(value));
    },
  };
}

module.exports = { createSettingsRepo };
