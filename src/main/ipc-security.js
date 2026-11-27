'use strict';

const crypto = require('crypto');
const { BOOTSTRAP, rolesFor, publicResult, bindArguments } = require('./ipc-policy');
const failure = code => Object.assign(new Error(code === 'FORBIDDEN' ? 'Sin permisos para esta operación' : 'La sesión no es válida. Vuelve a iniciar sesión.'), { code });
const safeUser = user => Object.fromEntries(Object.entries(user).filter(([key]) => !/password|secret|token/i.test(key)));
const credential = user => crypto.createHash('sha256').update(String(user.password || '')).digest('hex');

// La instancia vive exclusivamente en main/worker. No se serializa al renderer.
function createSessionAuthority({ readUser, businessId, localScope, terminalId, trustedEvent,
  verifyRemote, consolePrincipal, now = Date.now, ttlMs = 3 * 60_000,
  maxAgeMs = 12 * 60 * 60_000 } = {}) {
  const local = new Map(), remote = new Map();
  function revokeOwner(owner) { local.delete(owner); }
  function validate(record, context) {
    if (!record || record.expiresAt <= now() || record.absoluteExpiry <= now() ||
        record.businessId !== String(context.businessId) || record.terminalId !== String(context.terminalId)) throw failure('SESSION_INVALID');
    if (record.remoteToken) return record;
    const user = readUser(record.userId);
    if (!user || !Number(user.active) || credential(user) !== record.credential) throw failure('SESSION_REVOKED');
    return { ...record, actor:safeUser(user) };
  }
  function issue(user, context, remoteToken, supportExpiresAt) {
    const time = now(), token = crypto.randomBytes(32).toString('hex');
    const verifiedUser = remoteToken ? user : readUser(user.id);
    if (!verifiedUser || !Number(verifiedUser.active)) throw failure('SESSION_REVOKED');
    const record = { userId:user.id, actor:safeUser(verifiedUser), credential:credential(verifiedUser),
      businessId:String(context.businessId), terminalId:String(context.terminalId),
      expiresAt:time + ttlMs, absoluteExpiry:Math.min(time + maxAgeMs, supportExpiresAt || Infinity), sessionId:token,
      scope:context.scope, remoteToken };
    // Login y toma de control invalidan también las sesiones del otro transporte.
    for (const [key, value] of local) if (Number(value.userId) === Number(user.id)) local.delete(key);
    for (const [key, value] of remote) if (Number(value.userId) === Number(user.id)) remote.delete(key);
    if (context.transport === 'rpc') {
      remote.set(token, record);
    } else local.set(context.owner, record);
    return record;
  }
  async function begin(channel, arg, supplied) {
    const context = { ...supplied };
    if (context.transport === 'ipc') {
      if (!trustedEvent(context.event)) throw failure('UNTRUSTED_SENDER');
      context.owner = String(context.event.sender.id);
      context.terminalId = String(terminalId() || '');
      context.businessId = String(businessId() || 'principal');
      context.scope = String(localScope());
    } else if (context.transport === 'rpc') {
      context.terminalId = String(context.terminalId || '');
      context.businessId = String(context.businessId || 'principal');
      if (!context.terminalId || context.businessId !== String(businessId() || 'principal')) throw failure('SESSION_INVALID');
    } else throw failure('UNTRUSTED_SENDER');

    let record = context.transport === 'ipc' ? local.get(context.owner) : remote.get(context.sessionToken);
    if (record) {
      try {
        if (context.transport === 'ipc' && record.scope !== context.scope) throw failure('SESSION_INVALID');
        record = validate(record, context);
        if (record.remoteToken) {
          const verified = await verifyRemote(record.remoteToken);
          if (!verified?.ok || !verified.user || Number(verified.user.id) !== Number(record.userId)) throw failure('SESSION_INVALID');
          record = { ...record, actor:safeUser(verified.user) };
        }
        const current = context.transport === 'ipc' ? local.get(context.owner) : remote.get(context.sessionToken);
        if (current?.sessionId !== record.sessionId) throw failure('SESSION_INVALID');
      } catch (error) {
        const current = context.transport === 'ipc' ? local.get(context.owner) : remote.get(context.sessionToken);
        if (current?.sessionId === record.sessionId) {
          if (context.transport === 'ipc') local.delete(context.owner); else remote.delete(context.sessionToken);
        }
        if (!BOOTSTRAP.has(channel) && channel !== 'auth:logout') throw error;
        record = null;
      }
    }
    if (context.transport === 'rpc' && channel.startsWith('serverAdmin:')) {
      const actor = consolePrincipal?.(channel, arg, context);
      if (!actor) throw failure('FORBIDDEN');
      record = { actor, sessionId:context.consoleProof?.nonce, terminalId:context.terminalId };
    }
    const recoveryOnly = channel === 'connection:setMode' && arg?.mode !== 'local';
    if (!record && ((!BOOTSTRAP.has(channel) || recoveryOnly) && channel !== 'auth:logout')) throw failure('SESSION_REQUIRED');
    if (channel === 'auth:login') {
      // No se permite sustituir la terminal autenticada mediante el payload.
      if (!arg || typeof arg !== 'object') throw failure('BAD_REQUEST');
      if (arg.terminalId && String(arg.terminalId) !== context.terminalId) throw failure('IDENTITY_MISMATCH');
      return { context, args:{ ...arg, terminalId:context.terminalId }, actor:null };
    }
    if (!record) return { context, args:arg, actor:null };
    const roles = recoveryOnly ? ['superadmin'] : rolesFor(channel);
    if (roles && !roles.includes(record.actor.role)) throw failure('FORBIDDEN');
    if (['users:create','users:update'].includes(channel) && arg?.data?.role != null &&
        !['cajero','admin','superadmin'].includes(arg.data.role)) throw failure('FORBIDDEN');
    if (record.actor.role !== 'superadmin' && ['users:create','users:update','users:changePassword'].includes(channel)) {
      if (arg?.data?.role === 'superadmin') throw failure('FORBIDDEN');
      // Cliente remoto: el servidor verifica el recurso en su propia base.
      if (!record.remoteToken && arg?.id && readUser(arg.id)?.role === 'superadmin') throw failure('FORBIDDEN');
    }
    return { context, actor:record.actor, sessionId:record.sessionId, remoteToken:record.remoteToken,
      args:bindArguments(channel, arg, record.actor, context.terminalId), record };
  }
  function complete(channel, result, ticket) {
    const context = ticket.context;
    if (channel === 'auth:session') return { ok:!!ticket.actor, user:ticket.actor || null };
    if (channel === 'auth:login' && result?.ok && result.user) {
      const remoteToken = result.transportSessionToken;
      if ((ticket.remoteLogin || remoteToken) && !/^[a-f0-9]{64}$/.test(remoteToken || '')) throw failure('SESSION_INVALID');
      const record = issue(result.user, context, remoteToken, result.supportExpiresAt);
      const reply = { ...result, user:safeUser(result.user) };
      delete reply.transportSessionToken;
      delete reply.supportExpiresAt;
      if (context.transport === 'rpc') reply.transportSessionToken = record.sessionId;
      return reply;
    }
    if (channel === 'auth:heartbeat' && ticket.record && result?.ok) {
      const current = context.transport === 'rpc' ? remote.get(context.sessionToken) : local.get(context.owner);
      if (current?.sessionId !== ticket.record.sessionId || current.expiresAt <= now() || current.absoluteExpiry <= now()) throw failure('SESSION_INVALID');
      const touched = { ...current, expiresAt:Math.min(now() + ttlMs, current.absoluteExpiry) };
      if (context.transport === 'rpc') remote.set(context.sessionToken, touched);
      else local.set(context.owner, touched);
    }
    if (channel === 'auth:logout') {
      const current = context.transport === 'rpc' ? remote.get(context.sessionToken) : local.get(context.owner);
      if (ticket.record && current?.sessionId === ticket.record.sessionId) {
        if (context.transport === 'rpc') remote.delete(context.sessionToken);
        else local.delete(context.owner);
      }
    }
    if (channel === 'users:changePassword' && result?.ok) {
      const targetId = Number(ticket.args.id);
      // El cambio propio autorizado conserva la sesión del asistente inicial.
      // Las demás sesiones se revocan; un cambio externo sigue invalidando todas.
      for (const [key, value] of local) if (Number(value.userId) === targetId && value.sessionId !== ticket.sessionId) local.delete(key);
      for (const [key, value] of remote) if (Number(value.userId) === targetId && value.sessionId !== ticket.sessionId) remote.delete(key);
      const current = context.transport === 'rpc' ? remote.get(context.sessionToken) : local.get(context.owner);
      if (Number(ticket.actor.id) === targetId && current?.sessionId === ticket.sessionId && !current.remoteToken) {
        current.credential = credential(readUser(targetId));
      }
    }
    return publicResult(channel, result, !!ticket.actor);
  }
  return { begin, complete, revokeOwner };
}
module.exports = { createSessionAuthority };
