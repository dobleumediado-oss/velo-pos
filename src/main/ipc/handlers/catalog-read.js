'use strict';

function registerCatalogReadHandlers({ ipcMain, productsRepo, productUnitsRepo, getDb }) {
  ipcMain.handle('products:getAll', async () => {
    return productsRepo.getAll();
  });

  // Retorna lista de modelos únicos registrados (para autocompletado)
  ipcMain.handle('products:getModels', async () => {
    try {
      const db = getDb();
      const rows = db.prepare(
        "SELECT DISTINCT model FROM products WHERE active=1 AND model!='' ORDER BY model ASC"
      ).all();
      return { ok: true, models: rows.map(r => r.model) };
    } catch(e) {
      return { ok: false, models: [] };
    }
  });

  ipcMain.handle('productUnits:listForProduct', async (_, { productId, status } = {}) => {
    try { return { ok: true, data: productUnitsRepo.listForProduct(productId, status || null) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('productUnits:overview', async (_, { productId } = {}) => {
    try { return { ok: true, data: productUnitsRepo.overview(productId) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('productUnits:findByImei', async (_, { imei } = {}) => {
    try {
      const unit = productUnitsRepo.findByImei(imei);
      if (!unit) return { ok: true, found: false, data: null };
      const product = productsRepo && unit.product_id
        ? getDb().prepare('SELECT id,name,code FROM products WHERE id=?').get(unit.product_id) : null;
      // `data` es la forma canónica que consumen las vistas. Se conservan `unit`
      // y `product` para compatibilidad con terminales de versiones anteriores.
      return { ok: true, found: true, data: unit, unit, product };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('products:getMovements', async (_, { productId }) => {
    return productsRepo.getMovements(productId);
  });

  ipcMain.handle('products:getPriceHistory', async (_, { productId, limit } = {}) => {
    return productsRepo.getPriceHistory(productId, limit);
  });

  ipcMain.handle('categories:getAll', async () => {
    try {
      const dbInst = getDb();
      return { ok: true, data: dbInst.prepare('SELECT * FROM categories ORDER BY name').all() };
    } catch(e) { return { ok: false, error: e.message }; }
  });
}

module.exports = { registerCatalogReadHandlers };
