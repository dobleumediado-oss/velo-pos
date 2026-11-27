'use strict';

function createProductCatalogReadRepo({ getDb, tableExists }) {
  return {
    getAll() {
      const hasAccountingEntries = tableExists('accounting_entries');
      const hasProductUnits = tableExists('product_units');
      const availableUnit = tableExists('inventory_unit_missing')
        ? ' AND NOT EXISTS (SELECT 1 FROM inventory_unit_missing im WHERE im.unit_id=pu.id AND im.active=1)'
        : '';
      const accountingSelect = hasAccountingEntries
        ? `h.accounting_entry_id   AS last_price_change_accounting_entry_id,
               ae.number               AS last_price_change_accounting_number,
               ae.status               AS last_price_change_accounting_status,`
        : `h.accounting_entry_id   AS last_price_change_accounting_entry_id,
               NULL                    AS last_price_change_accounting_number,
               NULL                    AS last_price_change_accounting_status,`;
      const accountingJoin = hasAccountingEntries
        ? 'LEFT JOIN accounting_entries ae ON ae.id = h.accounting_entry_id'
        : '';
      // Stock EFECTIVO: para productos serializados (VELO TECH POS) es el conteo de
      // unidades en stock; para fungibles (auto-repuestos) es el campo numérico.
      const effectiveStockSelect = hasProductUnits
        ? `CASE WHEN COALESCE(p.serialized,0)=1
                 THEN COALESCE((SELECT COUNT(*) FROM product_units pu WHERE pu.product_id=p.id AND pu.status='en_stock'${availableUnit}),0)
                 ELSE p.stock END      AS effective_stock,`
        : `p.stock AS effective_stock,`;
      // En equipos serializados el costo pertenece a cada IMEI/serial. El modelo
      // puede conservar costo 0 porque cada unidad entra con un valor diferente.
      const effectiveCostSelect = hasProductUnits
        ? `CASE WHEN COALESCE(p.serialized,0)=1
                 THEN COALESCE((SELECT AVG(pu.unit_cost) FROM product_units pu WHERE pu.product_id=p.id AND pu.status='en_stock'${availableUnit}),p.cost)
                 ELSE p.cost END       AS effective_cost,
           CASE WHEN COALESCE(p.serialized,0)=1
                 THEN COALESCE((SELECT SUM(pu.unit_cost) FROM product_units pu WHERE pu.product_id=p.id AND pu.status='en_stock'${availableUnit}),0)
                 ELSE p.stock*p.cost END AS effective_inventory_value,`
        : `p.cost AS effective_cost, p.stock*p.cost AS effective_inventory_value,`;
      return getDb().prepare(`
        SELECT p.*,
               ${effectiveStockSelect}
               ${effectiveCostSelect}
               (COALESCE((
                 SELECT SUM(coi.qty)
                 FROM checkout_order_items coi
                 JOIN checkout_orders co ON co.id=coi.order_id
                 WHERE coi.product_id=p.id AND co.status='pending'
                   AND co.expires_at > datetime('now','localtime')
               ),0) + COALESCE((
                 SELECT SUM(soi.qty_reserved)
                 FROM service_order_items soi
                 WHERE soi.product_id=p.id AND soi.reservation_status='reserved'
               ),0)) AS reserved_stock,
               h.id                    AS last_price_change_id,
               h.cost_before           AS last_cost_before,
               h.cost_after            AS last_cost_after,
               h.price_before          AS last_price_before,
               h.price_after           AS last_price_after,
               h.wholesale_before      AS last_wholesale_before,
               h.wholesale_after       AS last_wholesale_after,
               h.stock_at_change       AS last_stock_at_change,
               h.cost_delta            AS last_cost_delta,
               h.price_delta           AS last_price_delta,
               h.wholesale_delta       AS last_wholesale_delta,
               h.stock_value_delta     AS last_stock_value_delta,
               h.retail_value_delta    AS last_retail_value_delta,
               h.wholesale_value_delta AS last_wholesale_value_delta,
               h.source                AS last_price_change_source,
               h.reason                AS last_price_change_reason,
               ${accountingSelect}
               h.created_at            AS last_price_changed_at
        FROM products p
        LEFT JOIN product_price_history h ON h.id = (
          SELECT id FROM product_price_history
          WHERE product_id = p.id
          ORDER BY created_at DESC, id DESC
          LIMIT 1
        )
        ${accountingJoin}
        WHERE p.active=1
        ORDER BY p.name
      `).all().map(product => ({
        ...product,
        // Un consumidor que lea stock también debe ver las unidades físicas.
        stock: Number(product.serialized) === 1 ? Number(product.effective_stock) || 0 : product.stock,
      }));
    },
    getById(id) {
      return getDb().prepare('SELECT * FROM products WHERE id=?').get(id);
    },
    getMovements(productId) {
      return getDb().prepare(`
        SELECT m.*, u.name as user_name
        FROM inventory_movements m
        LEFT JOIN users u ON m.user_id = u.id
        WHERE m.product_id=?
        ORDER BY m.created_at DESC
      `).all(productId);
    },
    getPriceHistory(productId, limit = 100) {
      const safeLimit = Math.max(1, Math.min(500, Number.parseInt(limit, 10) || 100));
      const hasAccountingEntries = tableExists('accounting_entries');
      const accountingSelect = hasAccountingEntries
        ? ', ae.number as accounting_entry_number, ae.status as accounting_entry_status'
        : ', NULL as accounting_entry_number, NULL as accounting_entry_status';
      const accountingJoin = hasAccountingEntries
        ? 'LEFT JOIN accounting_entries ae ON ae.id = h.accounting_entry_id'
        : '';
      return getDb().prepare(`
        SELECT h.*, u.name as user_name${accountingSelect}
        FROM product_price_history h
        LEFT JOIN users u ON u.id = h.user_id
        ${accountingJoin}
        WHERE h.product_id=?
        ORDER BY h.created_at DESC, h.id DESC
        LIMIT ?
      `).all(productId, safeLimit);
    }
  };
}

module.exports = { createProductCatalogReadRepo };
