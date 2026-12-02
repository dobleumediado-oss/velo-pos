'use strict';
// Oculta costos, márgenes y valores de inventario en lecturas del catálogo.
// Un valor nulo significa «no autorizado/desconocido»; nunca se sustituye por cero.
const PRODUCT_COST_FIELDS = [
  'cost', 'effective_cost', 'effective_inventory_value',
  'last_cost_before', 'last_cost_after', 'last_cost_delta',
  'last_stock_value_delta', 'last_retail_value_delta', 'last_wholesale_value_delta',
];
const UNIT_COST_FIELDS = ['unit_cost'];
const HISTORY_COST_FIELDS = ['cost_before', 'cost_after', 'cost_delta', 'stock_value_delta', 'retail_value_delta', 'wholesale_value_delta'];

function strip(row, fields) {
  if (!row || typeof row !== 'object') return row;
  const copy = { ...row };
  for (const field of fields) if (field in copy) copy[field] = null;
  return copy;
}
const redactProducts = rows => Array.isArray(rows) ? rows.map(row => strip(row, PRODUCT_COST_FIELDS)) : rows;
const redactUnit = row => strip(row, UNIT_COST_FIELDS);
const redactUnits = rows => Array.isArray(rows) ? rows.map(redactUnit) : rows;
const redactHistory = rows => Array.isArray(rows) ? rows.map(row => strip(row, HISTORY_COST_FIELDS)) : rows;
// Sin permiso para ver costos tampoco se cambia el costo: se conserva el actual.
function guardCostUpdate(canView, before, data) {
  return before && !canView ? { ...data, cost: before.cost } : data;
}
module.exports = { guardCostUpdate, redactProducts, redactUnit, redactUnits, redactHistory, PRODUCT_COST_FIELDS, UNIT_COST_FIELDS, HISTORY_COST_FIELDS };
