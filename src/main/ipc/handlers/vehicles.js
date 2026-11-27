'use strict';

function registerVehiclesHandlers({ _moduleAuthorizedUser, audit, getFuelPricesCached, ipcMain, vehiclesRepo }) {
  ipcMain.handle('vehicles:getAll', async () => {
    try { return { ok:true, data: vehiclesRepo.getAll() }; } catch(e) { return { ok:false, error:e.message }; }
  });

  ipcMain.handle('vehicles:create', async (_, { data, requestUserId }) => {
    try {
      const u = _moduleAuthorizedUser(requestUserId, 'vehiculos');
      data.user_id = requestUserId;
      const id = vehiclesRepo.create(data);
      audit(requestUserId, u.name, 'vehiculo_creado', 'vehicles', id, `${data.brand} ${data.model}`);
      return { ok:true, id };
    } catch(e) { return { ok:false, error:e.message }; }
  });

  ipcMain.handle('vehicles:update', async (_, { id, data, requestUserId }) => {
    try {
      const u = _moduleAuthorizedUser(requestUserId, 'vehiculos');
      vehiclesRepo.update(id, data);
      return { ok:true };
    } catch(e) { return { ok:false, error:e.message }; }
  });

  ipcMain.handle('vehicles:delete', async (_, { id, requestUserId }) => {
    try {
      const u = _moduleAuthorizedUser(requestUserId, 'vehiculos');
      vehiclesRepo.delete(id);
      return { ok:true };
    } catch(e) { return { ok:false, error:e.message }; }
  });

  ipcMain.handle('vehicles:calcFuel', async (_, { vehicleId, distanceKm, requestUserId }) => {
    try {
      // Fuente única: precio real de Presto (caché 6h). Antes usaba settings viejos.
      const fuelPrices = (await getFuelPricesCached()).data;
      const result = vehiclesRepo.calcFuelCost(vehicleId, distanceKm, fuelPrices);
      return { ok:true, data: result };
    } catch(e) { return { ok:false, error:e.message }; }
  });
}

module.exports = { registerVehiclesHandlers };
