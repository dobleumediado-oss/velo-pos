'use strict';

function createMaintenanceRepo({ getDb, todayStr }) {
  return {
    getTypes() { return getDb().prepare('SELECT * FROM vehicle_maintenance_types WHERE active=1 ORDER BY name').all(); },
    getByVehicle(vehicleId) {
      return getDb().prepare(`SELECT m.*, u.name as user_name FROM vehicle_maintenance m
        LEFT JOIN users u ON m.user_id=u.id WHERE m.vehicle_id=? ORDER BY m.date_done DESC`).all(vehicleId);
    },
    getPending() {
      return getDb().prepare(`SELECT m.*, v.brand, v.model, v.plate FROM vehicle_maintenance m
        JOIN vehicles v ON m.vehicle_id=v.id
        WHERE m.next_date IS NOT NULL AND m.next_date <= date('now','+30 days')
        ORDER BY m.next_date ASC`).all();
    },
    create(data) {
      return getDb().prepare(`INSERT INTO vehicle_maintenance(vehicle_id,type,description,odometer_at,next_odometer,date_done,next_date,cost,workshop,notes,user_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(
        data.vehicle_id, data.type, data.description||'',
        data.odometer_at||null, data.next_odometer||null,
        data.date_done||todayStr(), data.next_date||null,
        data.cost||0, data.workshop||'', data.notes||'', data.user_id||null).lastInsertRowid;
    },
    getById(id) { return getDb().prepare('SELECT * FROM vehicle_maintenance WHERE id=?').get(id); },
    setExpense(id, expenseId) {
      getDb().prepare('UPDATE vehicle_maintenance SET expense_id=? WHERE id=?').run(expenseId, id);
    },
    delete(id) { getDb().prepare('DELETE FROM vehicle_maintenance WHERE id=?').run(id); },
  };
}

module.exports = { createMaintenanceRepo };
