'use strict';

function createSuppliersRepo({ getDb }) {
  return {
    getAll() {
      return getDb().prepare(`SELECT * FROM suppliers WHERE status='activo' ORDER BY name`).all();
    },
    getById(id) {
      return getDb().prepare(`SELECT * FROM suppliers WHERE id=?`).get(id);
    },
    create(s) {
      const r = getDb().prepare(`
        INSERT INTO suppliers(name,contact,phone,email,rnc,address,notes)
        VALUES(?,?,?,?,?,?,?)
      `).run(s.name, s.contact||'', s.phone||'', s.email||'',
             s.rnc||'', s.address||'', s.notes||'');
      return r.lastInsertRowid;
    },
    update(id, s) {
      getDb().prepare(`
        UPDATE suppliers SET name=?,contact=?,phone=?,email=?,rnc=?,address=?,notes=?
        WHERE id=?
      `).run(s.name, s.contact||'', s.phone||'', s.email||'',
             s.rnc||'', s.address||'', s.notes||'', id);
    },
    delete(id) {
      getDb().prepare(`UPDATE suppliers SET status='inactivo' WHERE id=?`).run(id);
    },
  };
}

module.exports = { createSuppliersRepo };
