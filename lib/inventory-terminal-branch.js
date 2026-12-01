'use strict';
// Solo invocar desde el servidor después de autenticar y autorizar al usuario.
function assignTerminalBranch(db, { terminalId, branchId, userId }) {
  const terminal = typeof terminalId === 'string' ? terminalId.trim() : '';
  if (terminal.length < 8 || terminal.length > 128 || !Number.isInteger(branchId) || branchId <= 0 || !Number.isInteger(userId) || userId <= 0) throw new Error('Datos de asignación inválidos');
  return db.transaction(() => {
    const actor = db.prepare('SELECT role,active FROM users WHERE id=?').get(userId);
    if (!actor || Number(actor.active) !== 1 || !['admin','superadmin'].includes(actor.role)) throw new Error('No tienes permiso para asignar sucursales');
    if (!db.prepare('SELECT id FROM branches WHERE id=? AND active=1').get(branchId)) throw new Error('La sucursal no está activa');
    const previous = db.prepare('SELECT branch_id FROM inventory_terminal_branch WHERE terminal_id=?').get(terminal);
    if (previous?.branch_id === branchId) return { changed:false, branchId };
    db.prepare("INSERT INTO inventory_terminal_branch(terminal_id,branch_id,assigned_by) VALUES(?,?,?) ON CONFLICT(terminal_id) DO UPDATE SET branch_id=excluded.branch_id,assigned_by=excluded.assigned_by,assigned_at=datetime('now','localtime')").run(terminal,branchId,userId);
    db.prepare('INSERT INTO inventory_terminal_branch_audit(terminal_id,previous_branch_id,branch_id,assigned_by) VALUES(?,?,?,?)').run(terminal,previous?.branch_id ?? null,branchId,userId);
    return { changed:true, branchId };
  })();
}
function resolveTerminalBranch(db, terminalId) {
  if (typeof terminalId !== 'string' || !terminalId.trim()) throw new Error('La terminal no tiene identidad');
  const row = db.prepare('SELECT t.branch_id FROM inventory_terminal_branch t JOIN branches b ON b.id=t.branch_id WHERE t.terminal_id=? AND b.active=1').get(terminalId.trim());
  if (!row) throw new Error('Esta terminal no tiene una sucursal activa asignada');
  return Number(row.branch_id);
}
// El modelo por sucursal se activa solo cuando existe la apertura verificada.
function branchModeActive(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='inventory_branch_opening_state'").get()) return false;
  return !!db.prepare('SELECT 1 FROM inventory_branch_opening_state WHERE id=1').get();
}
// {} si el modelo no está activo; si lo está, la sucursal de la terminal o error.
function branchOptionsForTerminal(db, terminalId) {
  return branchModeActive(db) ? { branchId: resolveTerminalBranch(db, terminalId) } : {};
}
module.exports = { assignTerminalBranch, resolveTerminalBranch, branchModeActive, branchOptionsForTerminal };
