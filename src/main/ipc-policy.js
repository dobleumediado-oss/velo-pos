'use strict';

// Excepciones de arranque deliberadas. Ningún canal de negocio es público.
const BOOTSTRAP = new Set([
  'auth:login', 'auth:session', 'app:getTerminalInfo', 'app:getVertical',
  'app:respondToClose', 'version:getInfo', 'version:getAppVersion',
  'connection:clientPreflight', 'connection:localGuardHash', 'connection:setMode',
  'settings:getAll', 'users:getAll', 'business:getAll', 'business:getActive',
  'business:selectForLogin', 'license:getStatus', 'license:getMachineId',
  'license:activate', 'log:error', 'update:getState',
]);
const ADMINS = new Set([
  'users:create', 'users:update', 'auth:setPriceChangePassword',
  'print:savePrinter', 'print:saveConfig', 'license:controlConnect',
  'importar:readSQLite', 'importar:readPDF', 'importar:readZIP',
  'importar:pickEquipartsCsvSet', 'importar:analyzeWithAI',
  'backup:getList', 'backup:pickExternalDirectory', 'backup:pickEncryptedFile',
]);
const SUPERADMINS = new Set([
  'users:setModulePolicy', 'auth:getSuperPass', 'license:revoke',
  'business:create', 'business:delete', 'business:switch', 'business:resetData',
]);
function rolesFor(channel) {
  if (channel.startsWith('serverAdmin:cloudDirect:') || channel.startsWith('cloudDirect:')) return ['admin', 'superadmin'];
  if (channel.startsWith('serverAdmin:') || channel.startsWith('providerLicenses:') ||
      (channel.startsWith('connection:') && !BOOTSTRAP.has(channel)) || SUPERADMINS.has(channel)) return ['superadmin'];
  if (ADMINS.has(channel)) return ['admin', 'superadmin'];
  return null; // Los permisos operativos y por módulo siguen en su handler.
}
function publicResult(channel, result, authenticated) {
  if (channel === 'settings:getAll' && result && typeof result === 'object') {
    const allowed = new Set(['biz_name','biz_logo','biz_logo_2','module_multi_negocio','connection_mode']);
    return Object.fromEntries(Object.entries(result).filter(([key]) =>
      authenticated ? !/(?:password|access_key|api_key|secret|private_key|token)(?:_|$)/i.test(key) || /_set$/.test(key) : allowed.has(key)));
  }
  if (channel === 'users:getAll' && !authenticated && Array.isArray(result)) {
    return result.filter(user => user.active).map(({ id, name, email, role, avatar, active }) => ({ id, name, email, role, avatar, active }));
  }
  return result;
}
function isActorUserId(channel) {
  return ['auth:logout','auth:heartbeat','audit:log','print:html','print:onServer',
    'purchases:create','purchases:receive','purchases:cancel'].includes(channel);
}
function bindArguments(channel, value, actor, terminalId) {
  // No confundir IDs de recursos (usuario editado, vendedor, cliente) con actor.
  function copy(item, depth = 0) {
    if (depth > 64) throw Object.assign(new Error('Solicitud demasiado anidada'), { code:'BAD_REQUEST' });
    if (!item || typeof item !== 'object') return item;
    if (item instanceof Date || ArrayBuffer.isView(item) || item instanceof ArrayBuffer) return item;
    if (Array.isArray(item)) return item.map(child => copy(child, depth + 1));
    const next = {};
    for (const [key, child] of Object.entries(item)) {
      if (['__proto__','prototype','constructor'].includes(key)) throw Object.assign(new Error('Solicitud inválida'), { code:'BAD_REQUEST' });
      if (key === 'requestUserId' && child != null && child !== '' && Number(child) !== Number(actor.id)) {
        throw Object.assign(new Error('La identidad no corresponde a la sesión'), { code:'IDENTITY_MISMATCH' });
      }
      next[key] = copy(child, depth + 1);
    }
    return next;
  }
  const arg = copy(value);
  if (arg == null) return { requestUserId:actor.id };
  if (typeof arg !== 'object' || Array.isArray(arg)) return arg;
  arg.requestUserId = actor.id;
  if (isActorUserId(channel)) {
    if (arg.userId != null && Number(arg.userId) !== Number(actor.id)) {
      throw Object.assign(new Error('La identidad no corresponde a la sesión'), { code:'IDENTITY_MISMATCH' });
    }
    arg.userId = actor.id;
    if ('userName' in arg) arg.userName = actor.name;
  }
  if (channel === 'auth:heartbeat' || channel === 'auth:logout') arg.terminalId = terminalId;
  return arg;
}
module.exports = { BOOTSTRAP, rolesFor, publicResult, bindArguments };
