'use strict';

// Indicadores deterministas a partir de la existencia registrada. No modifica
// datos ni presenta costos, precios o ganancias a usuarios sin permiso.
(function (root) {
  function buildInventoryIntelligence(products) {
    const rows = Array.isArray(products) ? products : [];
    const stockOf = product => Math.max(0, Number(product?.effective_stock ?? product?.stock) || 0);
    const lowStock = rows.filter(product => {
      const stock = stockOf(product);
      const minimum = Number(product?.stock_min);
      return stock > 0 && stock <= (Number.isFinite(minimum) && minimum > 0 ? minimum : 5);
    });
    const outOfStock = rows.filter(product => stockOf(product) === 0);
    const recommendations = [];
    if (outOfStock.length) recommendations.push({
      key: 'out_of_stock', severity: 'high', count: outOfStock.length,
      title: 'Referencias agotadas',
      detail: `${outOfStock.length} producto(s) no tienen unidades disponibles.`,
      action: 'sin_stock',
    });
    if (lowStock.length) recommendations.push({
      key: 'low_stock', severity: 'medium', count: lowStock.length,
      title: 'Stock por debajo del mínimo',
      detail: `${lowStock.length} producto(s) están en o por debajo de su mínimo.`,
      action: 'bajo',
    });
    return {
      references: rows.length,
      physicalUnits: rows.reduce((sum, product) => sum + stockOf(product), 0),
      lowStock,
      outOfStock,
      recommendations,
    };
  }

  const api = { buildInventoryIntelligence };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.VELOInventoryIntelligence = api;
})(typeof window !== 'undefined' ? window : globalThis);
