'use strict';

// `canViewCosts(requestUserId)` decide en el servidor: sin identidad válida o sin
// permiso, los costos viajan como null.
function registerCatalogReadHandlers({ ipcMain, productsRepo, productUnitsRepo, getDb, canViewCosts = () => true }) {
  const redaction = require('../../../../lib/cost-redaction');
  const allowed = data => !!canViewCosts(data?.requestUserId);
  ipcMain.handle('products:getAll', async (_, data) => {
    const rows = productsRepo.getAll();
    return allowed(data) ? rows : redaction.redactProducts(rows);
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

  ipcMain.handle('productUnits:listForProduct', async (_, { productId, status, requestUserId, customerId } = {}) => {
    try {
      const lifecycle = require('../../../../lib/unit-lifecycle');
      // El POS ofrece, junto a los disponibles, los equipos que ESTE cliente reservó.
      const mine = status === 'en_stock' && customerId ? require('../../../../lib/unit-reservations').reservedForCustomer(getDb(), { productId, customerId }).map(r => ({ ...r, reserved_for_you: 1 })) : [];
      const rows = [...productUnitsRepo.listForProduct(productId, status || null), ...mine]
        .map(row => { const state = lifecycle.effectiveState(row); return { ...row, lifecycle: state, lifecycle_label: lifecycle.STATES[state] }; });
      return { ok: true, data: allowed({ requestUserId }) ? rows : redaction.redactUnits(rows) };
    }
    catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('productUnits:overview', async (_, { productId } = {}) => {
    try { return { ok: true, data: productUnitsRepo.overview(productId) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('productUnits:findByImei', async (_, { imei, requestUserId } = {}) => {
    try {
      const unit = productUnitsRepo.findByImei(imei);
      if (!unit) return { ok: true, found: false, data: null };
      const product = productsRepo && unit.product_id
        ? getDb().prepare('SELECT id,name,code FROM products WHERE id=?').get(unit.product_id) : null;
      // `data` es la forma canónica que consumen las vistas. Se conservan `unit`
      // y `product` para compatibilidad con terminales de versiones anteriores.
      const visible = allowed({ requestUserId }) ? unit : redaction.redactUnit(unit);
      return { ok: true, found: true, data: visible, unit: visible, product };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('products:getMovements', async (_, { productId }) => {
    return productsRepo.getMovements(productId);
  });

  ipcMain.handle('products:getPriceHistory', async (_, { productId, limit, requestUserId } = {}) => {
    const rows = productsRepo.getPriceHistory(productId, limit);
    return allowed({ requestUserId }) ? rows : redaction.redactHistory(rows);
  });

  ipcMain.handle('categories:getAll', async () => {
    try {
      const dbInst = getDb();
      return { ok: true, data: dbInst.prepare('SELECT * FROM categories ORDER BY name').all() };
    } catch(e) { return { ok: false, error: e.message }; }
  });
}

module.exports = { registerCatalogReadHandlers };
