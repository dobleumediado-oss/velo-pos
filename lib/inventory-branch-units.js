'use strict';
// Sucursal de cada equipo serializado (IMEI/serial). La fila nace en la apertura o
// al ingresar el equipo; nunca se deduce para equipos históricos sin ubicación.
function unitBranch(db, unitId) {
  const row = db.prepare('SELECT branch_id FROM inventory_branch_opening_unit WHERE unit_id=?').get(Number(unitId));
  return row ? Number(row.branch_id) : null;
}
function assignUnitBranch(db, unitId, branchId) {
  if (!Number.isInteger(Number(unitId)) || Number(unitId) <= 0 || !Number.isInteger(branchId) || branchId <= 0) throw new Error('Equipo o sucursal inválidos');
  if (!db.prepare('SELECT id FROM branches WHERE id=? AND active=1').get(branchId)) throw new Error('Sucursal no disponible');
  const current = unitBranch(db, unitId);
  if (current && current !== branchId) throw new Error('El equipo ya pertenece a otra sucursal');
  if (!current) db.prepare('INSERT INTO inventory_branch_opening_unit(unit_id,branch_id) VALUES(?,?)').run(Number(unitId), branchId);
}
// El equipo debe estar en la sucursal de la terminal para venderse o moverse.
function requireUnitInBranch(db, unitId, branchId) {
  const current = unitBranch(db, unitId);
  if (!current) throw new Error('El equipo no tiene sucursal de inventario verificable');
  if (current !== Number(branchId)) throw new Error('El equipo está en otra sucursal');
}
module.exports = { unitBranch, assignUnitBranch, requireUnitInBranch };
