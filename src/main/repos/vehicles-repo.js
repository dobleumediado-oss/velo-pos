'use strict';

function createVehiclesRepo({ getDb, round2 }) {
  return {
    getAll() {
      return getDb().prepare(`SELECT v.*, u.name as user_name FROM vehicles v
        LEFT JOIN users u ON v.user_id=u.id ORDER BY v.brand, v.model`).all();
    },
    getById(id) { return getDb().prepare('SELECT * FROM vehicles WHERE id=?').get(id); },
    create(data) {
      const r = getDb().prepare(`INSERT INTO vehicles(type,brand,model,year,plate,color,fuel_type,fuel_grade,km_per_gallon,odometer,notes,user_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        data.type||'carro', data.brand, data.model, data.year||null,
        data.plate||'', data.color||'', data.fuel_type||'gasolina',
        data.fuel_grade||'premium', data.km_per_gallon||35,
        data.odometer||0, data.notes||'', data.user_id||null);
      return r.lastInsertRowid;
    },
    update(id, data) {
      getDb().prepare(`UPDATE vehicles SET type=?,brand=?,model=?,year=?,plate=?,color=?,
        fuel_type=?,fuel_grade=?,km_per_gallon=?,odometer=?,status=?,notes=?,updated_at=datetime('now') WHERE id=?`)
        .run(data.type||'carro', data.brand, data.model, data.year||null,
             data.plate||'', data.color||'', data.fuel_type||'gasolina',
             data.fuel_grade||'premium', data.km_per_gallon||35,
             data.odometer||0, data.status||'activo', data.notes||'', id);
    },
    delete(id) {
      // FK ON: primero el historial de mantenimiento (sus gastos quedan como
      // registro histórico) y desasignar envíos; luego el vehículo.
      getDb().transaction(() => {
        getDb().prepare('DELETE FROM vehicle_maintenance WHERE vehicle_id=?').run(id);
        getDb().prepare('UPDATE deliveries SET vehicle_id=NULL WHERE vehicle_id=?').run(id);
        getDb().prepare('DELETE FROM vehicles WHERE id=?').run(id);
      })();
    },

    // Calcular costo estimado de combustible para una distancia
    calcFuelCost(vehicleId, distanceKm, fuelPrices) {
      const v = this.getById(vehicleId);
      if (!v) return null;
      // Eléctrico: no consume combustible — costo 0 (no se estima electricidad)
      if (v.fuel_type === 'electrico' || v.fuel_grade === 'ninguno') {
        return { gallons: 0, cost: 0, fuel_grade: v.fuel_grade,
                 km_per_gallon: v.km_per_gallon, electric: true };
      }
      const gallons = distanceKm / (v.km_per_gallon || 35);
      const pricePerGallon = parseFloat(fuelPrices[v.fuel_grade] ?? fuelPrices.premium ?? 293);
      const cost = gallons * pricePerGallon;
      return { gallons: round2(gallons), cost: round2(cost),
               fuel_grade: v.fuel_grade, km_per_gallon: v.km_per_gallon };
    },
  };
}

module.exports = { createVehiclesRepo };
