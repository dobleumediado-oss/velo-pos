// ══════════════════════════════════════════════
// ipc-bridge.js — Puente de handlers mode-aware (Fase 2b)
//   Un handler se registra UNA vez y queda disponible según el modo:
//     · local / server → ipcMain.handle ejecuta el handler LOCAL (BD local).
//     · client         → ipcMain.handle REENVÍA la llamada al servidor por red.
//     · dispatch()     → lo usa el servidor de red: SIEMPRE ejecuta local
//                        (el servidor es la fuente de verdad).
//   Migración incremental: los handlers pasan a registerHandler() poco a poco;
//   los no migrados siguen funcionando local igual (no se exponen por red aún).
//   Ver docs/multi-terminal-sync.md
// ══════════════════════════════════════════════
const { rpcCall } = require('./net-client');
const cutover = require('../../lib/cloud-cutover-freeze');

// Corte a Cloud: un negocio congelado responde siempre el mismo mensaje claro,
// tanto al operador de esta PC como a una terminal servida por red.
async function _withCutoverMessage(run) {
  try { return cutover.friendlyResult(await run()); }
  catch (error) {
    if (cutover.isFrozenFailure(error)) { const friendly = new Error(cutover.FROZEN_MESSAGE); friendly.code = cutover.FROZEN_CODE; throw friendly; }
    throw error;
  }
}
const { AsyncLocalStorage } = require('async_hooks');

// Contexto por-petición: cuando el servidor despacha una petición de un cliente,
// guarda el terminalId del cliente (del sobre auth) para que los handlers de
// dinero (venta, abono, gasto…) aten a la caja de ESA terminal. Seguro ante
// concurrencia (cada dispatch corre en su propio contexto async).
const _als = new AsyncLocalStorage();
function currentTerminalId() { const s = _als.getStore(); return s && s.terminalId; }
function currentBusinessId() { const s = _als.getStore(); return s && s.businessId; }

// ipcMain solo existe dentro de Electron; en pruebas con node puro no está.
let _ipcMain = null;
try { const e = require('electron'); if (e && e.ipcMain) _ipcMain = e.ipcMain; } catch { /* node puro */ }

const _handlers = new Map();
let _security = null;
function currentActor() { return _als.getStore()?.ticket?.actor || null; }
function currentSessionId() { return _als.getStore()?.ticket?.sessionId || null; }
async function _execute(channel, arg, context, run) {
  const ticket = _security ? await _security.begin(channel, arg, context) : { args:arg, context };
  return _als.run({ ...context, ticket }, async () => {
    const result = channel === 'auth:session' || (channel === 'auth:logout' && _security && !ticket.actor)
      ? { ok:true } : await run(ticket.args);
    return _security ? _security.complete(channel, result, ticket) : result;
  });
}
function _forwardCredentials(channel, args, cfg) {
  const ticket = _als.getStore()?.ticket;
  if (channel.startsWith('serverAdmin:') && _security) {
    const actor = ticket?.actor;
    const proof = _consoleProof?.({ channel, args, terminalId:cfg.terminalId, actor,
      sourceBusinessId:ticket?.context?.businessId, remote:!!ticket?.remoteToken });
    if (!proof) throw new Error('FORBIDDEN');
    return { ...cfg, businessId:'principal', consoleProof:proof };
  }
  return { ...cfg, sessionToken:ticket?.remoteToken };
}
let _consoleProof = null;

// Contexto de modo/conexión, inyectado en el arranque (main.js). Por defecto
// 'local' → comportamiento actual intacto aunque no se configure nada.
let _ctx = {
  mode:   () => 'local',
  client: () => ({}),   // { host, port, accessKey, terminalId }
};
function rpcTimeoutFor(channel) {
  // Importar miles de ventas incluye validación, backup y una transacción
  // completa. El timeout general de 8 s hacía que el cliente mostrara
  // SERVER_OFFLINE aunque el servidor siguiera trabajando y pudiera confirmar.
  if (channel === 'importar:allInOneEquiparts') return 10 * 60 * 1000;
  // Incluye backup consistente y una transacción fiscal auditada. En una base
  // grande puede superar el timeout interactivo normal sin que el servidor se
  // haya desconectado.
  if (['ecf:emit', 'ecf:getStatus', 'ecf:testConnection', 'ecf:noteEmit', 'ecf:noteStatus'].includes(channel)) return 40000;
  if (channel === 'ncf:recoverMalformedDocuments') return 2 * 60 * 1000;
  // Pasar a VELO Cloud desde la consola del Servidor corre en el servicio: el ensayo
  // envía la copia y convierte 20 pasos, y el corte además congela y activa (minutos).
  if (/^serverAdmin:cloudDirect:(prepareRehearsal|runRehearsal|cutover)$/.test(channel)) return 45 * 60 * 1000;
  if (channel.startsWith('serverAdmin:cloudDirect:')) return 90 * 1000;
  // Una base grande puede tardar varios minutos en crear el snapshot,
  // cifrarlo o ejecutar integrity_check. No reportar SERVER_OFFLINE mientras
  // el Servidor continúa trabajando y podría completar el archivo.
  if (channel === 'backup:createEncrypted' || channel === 'backup:verifyEncrypted' ||
      channel === 'backup:recoverComplete' || channel === 'backup:importComplete' ||
      channel === 'backup:prepareCloud') return 10 * 60 * 1000;
  // El conteo completo revisa todos los artículos e IMEI antes de aplicar una
  // única transacción; en catálogos grandes puede superar los 8 s generales.
  if (channel === 'inventoryCount:start' || channel === 'inventoryCount:refresh' ||
      channel === 'inventoryCount:apply' || channel === 'inventoryCount:getDraft') return 2 * 60 * 1000;
  // La prueba pública es manual y su timeout HTTPS es de 8 s; dejar margen al
  // transporte RPC evita convertir una demora DNS normal en SERVER_OFFLINE.
  if (channel === 'serviceOrders:testPublicAccess') return 15 * 1000;
  // Lecturas analíticas recorren historiales grandes en instalaciones que
  // vienen de importaciones. Ocho segundos convertía una consulta aún activa
  // en un falso SERVER_OFFLINE y dejaba el módulo en blanco.
  if (channel === 'crm:inventoryOverview' || channel === 'crm:overview' ||
      channel === 'sales:search' || channel === 'customers:getFacturasPendientes') {
    return 30 * 1000;
  }
  return 8000;
}
function configureBridge({ mode, client } = {}) {
  if (typeof mode === 'function')   _ctx.mode = mode;
  if (typeof client === 'function') _ctx.client = client;
}
function _rpcErrorMessage(res) {
  if (res?.offline) return 'SERVER_OFFLINE';
  if (res?.error === 'SERVER_EN_TRASLADO') {
    return 'El Server está en traslado. No se pueden guardar cambios por ahora.';
  }
  return res?.error || 'RPC_ERROR';
}

// ── Hook de mutación (Fase C — push tiempo real) ──────────────────────────────
// Se invoca tras ejecutar un handler LOCAL con éxito (tanto los que despacha el
// servidor para un cliente como los del operador del servidor). Solo el servidor
// registra un sink; en modo local/client queda null → cero efecto. El sink decide
// (por el mapa de scopes) si el canal difunde algo. Nunca debe lanzar.
let _afterMutation = null;
function setAfterMutation(fn) { _afterMutation = (typeof fn === 'function') ? fn : null; }
function _notifyMutation(channel) {
  if (!_afterMutation) return;
  try { _afterMutation(channel); } catch { /* jamás tumba el handler */ }
}

// Enrutado mode-aware de una llamada (lo usa el wrapper de ipcMain).
// - client: reenvía al servidor; devuelve el resultado real o LANZA en error/offline
//   (el reject llega al renderer, que puede avisar y bloquear la venta).
// - local/server: ejecuta el handler registrado.
async function routeCall(channel, arg) {
  if (_ctx.mode() === 'client') {
    const cfg = _forwardCredentials(channel, arg, _ctx.client() || {});
    const res = await rpcCall({ ...cfg, channel, args: arg, timeoutMs: rpcTimeoutFor(channel) });
    if (res && res.ok === true) return res.data;
    const err = new Error(_rpcErrorMessage(res));
    err.offline = !!(res && res.offline);
    err.rpc = res && res.error;
    throw err;
  }
  const fn = _handlers.get(channel);
  if (!fn) throw new Error('UNKNOWN_CHANNEL:' + channel);
  return await _withCutoverMessage(() => fn(arg));
}

// Registra un handler. `fn` recibe SOLO el argumento (sin el event de IPC).
function registerHandler(channel, fn) {
  if (typeof channel !== 'string' || !channel) throw new Error('canal inválido');
  if (typeof fn !== 'function') throw new Error('handler inválido');
  _handlers.set(channel, fn);
  if (_ipcMain && typeof _ipcMain.handle === 'function') {
    _ipcMain.handle(channel, (_event, arg) => routeCall(channel, arg));
  }
}

// Despacho del lado SERVIDOR (red): siempre local. { __unknown:true } si no existe.
// `ctx.terminalId` (del sobre auth) queda disponible para los handlers vía
// currentTerminalId() durante toda la ejecución del handler.
function dispatch(channel, args, ctx) {
  const fn = _handlers.get(channel);
  if (!fn) return Promise.resolve({ __unknown: true });
  // JSON no transporta `undefined`: una llamada sin argumentos viaja como `null`
  // (makeRequest lo convierte). Muchos handlers usan la firma `(_, { x } = {})`,
  // cuyo valor por defecto SOLO aplica a `undefined`, no a `null` → desestructurar
  // `null` lanza TypeError ANTES del try/catch y el servidor responde HANDLER_ERROR.
  // Restaurar `undefined` hace que el modo cliente se comporte igual que el local.
  const normArgs = args === null ? undefined : args;
  return _execute(channel, normArgs, { ...ctx, transport:'rpc' }, normalized =>
    _withCutoverMessage(() => fn(normalized)).then((r) => { _notifyMutation(channel); return r; }));
}

// ── Interceptor de ipcMain.handle (migración centralizada) ────────────────────
// Envuelve ipcMain.handle UNA vez: cada handler que se registre después queda
//   (1) disponible para dispatch de red (el servidor puede servirlo), y
//   (2) mode-aware en el lado renderer: en modo 'client' (y si no es local-only)
//       reenvía al servidor; en 'local'/'server' ejecuta el handler local.
// La autoridad configurada en main valida sesión/emisor antes de toda ejecución.
// Los handlers de este proyecto usan la firma (event, arg) e ignoran event, así
// que el dispatch de red pasa event=null sin problema.
// `localOnly`: canales que NUNCA se reenvían (identidad, conexión, licencia,
// updater, settings) porque son propios de la máquina.
function installIpcInterceptor(ipcMainRef, { localOnly, security, consoleProof } = {}) {
  if (!ipcMainRef || typeof ipcMainRef.handle !== 'function' || ipcMainRef.__veloBridgeWrapped) return false;
  _security = security || null;
  _consoleProof = consoleProof || null;
  const localSet = localOnly instanceof Set ? localOnly : new Set(localOnly || []);
  const orig = ipcMainRef.handle.bind(ipcMainRef);
  ipcMainRef.handle = (channel, fn) => {
    _handlers.set(channel, (arg) => fn(null, arg));
    orig(channel, (event, arg) => _execute(channel, arg, { transport:'ipc', event }, async normalized => {
      if (_ctx.mode() === 'client' && !localSet.has(channel)) {
        const cfg = _forwardCredentials(channel, normalized, _ctx.client() || {});
        const res = await rpcCall({ ...cfg, channel, args:normalized, timeoutMs:rpcTimeoutFor(channel) });
        if (res?.ok === true) return res.data;
        const err = new Error(_rpcErrorMessage(res));
        err.offline = !!res?.offline; err.rpc = res?.error;
        throw err;
      }
      const out = await _withCutoverMessage(() => fn(event, normalized));
      _notifyMutation(channel);
      return out;
    }));
  };
  ipcMainRef.__veloBridgeWrapped = true;
  return true;
}

// Modo actual y reenvío puntual al servidor (lo usan handlers que hacen split
// por clave, p.ej. settings). Devuelve la data real o LANZA con offline.
function getMode() { return _ctx.mode(); }
async function forwardToServer(channel, args) {
  if (channel === 'auth:login' && _security) {
    const ticket = _als.getStore()?.ticket;
    if (!ticket) throw new Error('SESSION_REQUIRED');
    ticket.remoteLogin = true;
  }
  const cfg = _forwardCredentials(channel, args, _ctx.client() || {});
  const res = await rpcCall({ ...cfg, channel, args, timeoutMs: rpcTimeoutFor(channel) });
  if (res && res.ok === true) return res.data;
  const err = new Error(res && res.offline ? 'SERVER_OFFLINE' : ((res && res.error) || 'RPC_ERROR'));
  err.offline = !!(res && res.offline);
  err.rpc = res && res.error;
  throw err;
}

function hasChannel(channel) { return _handlers.has(channel); }
function channelCount() { return _handlers.size; }

module.exports = {
  configureBridge,
  setAfterMutation,
  registerHandler,
  routeCall,
  dispatch,
  installIpcInterceptor,
  getMode,
  forwardToServer,
  currentTerminalId,
  currentBusinessId,
  currentActor,
  currentSessionId,
  rpcTimeoutFor,
  hasChannel,
  channelCount,
};
