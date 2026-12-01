'use strict';

const assert = require('node:assert/strict');
const { buildInventoryIntelligence } = require('../src/js/inventory-intelligence');

const result = buildInventoryIntelligence([
  { id: 1, stock: 0, stock_min: 3 },
  { id: 2, stock: 2, stock_min: 4 },
  { id: 3, stock: 8, stock_min: 4 },
  { id: 4, stock: 9, stock_min: 0 },
  { id: 5, stock: -2, stock_min: 5 },
  { id: 6, stock: 7, effective_stock: 0, stock_min: 3 },
]);
assert.equal(result.references, 6);
assert.equal(result.physicalUnits, 19);
assert.deepEqual(result.lowStock.map(row => row.id), [2]);
assert.deepEqual(result.outOfStock.map(row => row.id), [1, 5, 6]);
assert.deepEqual(result.recommendations.map(row => row.action), ['sin_stock', 'bajo']);
assert.equal(buildInventoryIntelligence([]).recommendations.length, 0);
console.log('OK Inventory intelligence');
