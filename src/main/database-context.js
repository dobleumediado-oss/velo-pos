'use strict';
// Un contexto fija la conexión; la fachada mutable solo se enlaza en un ámbito síncrono.
function createDatabaseContext({ getState, setState }) {
  let transactionDepth = 0;
  const metadata = new WeakMap();
  const snapshot = () => Object.freeze({ ...getState() });
  function ready(context) {
    if (!context?.db || context.db.open === false) throw new Error('Contexto de base de datos no disponible o cerrado');
    return context;
  }
  function capture() {
    const state = ready(snapshot()), connection = state.db;
    return Object.freeze({ ...state, businessKey: String(state.dbPath || ''), hasTable(name) {
      let tables = metadata.get(connection); if (!tables) metadata.set(connection, tables = new Set());
      if (tables.has(name)) return true;
      const exists = !!connection.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name);
      if (exists) tables.add(name);
      return exists;
    } });
  }
  function sync(operation, context) {
    if (typeof operation !== 'function' || operation.constructor?.name === 'AsyncFunction') throw new Error('La unidad de trabajo requiere una función síncrona');
    const result = operation(context);
    if (result && typeof result.then === 'function') throw new Error('La unidad de trabajo debe ser síncrona');
    return result;
  }
  function assertCanSwitch() {
    if (transactionDepth) throw new Error('No se puede cambiar el contexto durante una unidad de trabajo');
  }
  function unitOfWork(operation, context = capture()) {
    ready(context);
    if (transactionDepth && context.db !== getState().db) throw new Error('No se puede cambiar el contexto durante una unidad de trabajo');
    // Rechazar async antes de ejecutar un solo efecto.
    if (typeof operation !== 'function' || operation.constructor?.name === 'AsyncFunction') throw new Error('La unidad de trabajo requiere una función síncrona');
    const previous = snapshot();
    setState(context);
    try {
      return context.db.transaction(() => {
        transactionDepth++;
        try { return sync(operation, context); } finally { transactionDepth--; }
      })();
    } finally { setState(previous); }
  }
  return Object.freeze({ snapshot, capture, restore: setState, unitOfWork, assertCanSwitch });
}
module.exports = { createDatabaseContext };
