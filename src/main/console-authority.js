'use strict';
const crypto = require('crypto');
const { rolesFor } = require('./ipc-policy');
function digest(args) { return crypto.createHash('sha256').update(JSON.stringify(args ?? null)).digest('hex'); }
function signature(proof, secret) {
  return crypto.createHmac('sha256', secret).update(JSON.stringify([
    proof.channel,proof.body,proof.terminalId,proof.businessId,proof.actor,
    proof.expiresAt,proof.nonce,
  ])).digest('hex');
}
function signConsoleRequest({ channel, args, terminalId, actor, secret, sourceBusinessId = 'principal', remote = false, now = Date.now() }) {
  if ((remote && sourceBusinessId !== 'principal') || (!remote && actor?.role !== 'superadmin')) throw new Error('FORBIDDEN');
  if (!/^[a-f0-9]{64}$/.test(secret || '') || !rolesFor(channel)?.includes(actor?.role)) throw new Error('FORBIDDEN');
  const proof = { channel,body:digest(args),terminalId,businessId:'principal',
    actor:{ id:actor.id,name:actor.name,role:actor.role,active:1 },
    expiresAt:now + 30_000,nonce:crypto.randomBytes(24).toString('hex') };
  return { ...proof, signature:signature(proof, secret) };
}
function createConsoleVerifier({ secret, now = Date.now }) {
  const used = new Map();
  return function verify(channel, args, context) {
    const proof = context.consoleProof, key = secret();
    if (!proof || !/^[a-f0-9]{64}$/.test(key || '') || !/^[a-f0-9]{64}$/.test(proof.signature || '') ||
        proof.channel !== channel || proof.body !== digest(args) || proof.businessId !== 'principal' ||
        context.businessId !== 'principal' || proof.terminalId !== context.terminalId ||
        !rolesFor(channel)?.includes(proof.actor?.role) || !Number.isInteger(proof.actor?.id) ||
        !Number.isFinite(proof.expiresAt) || proof.expiresAt <= now() || proof.expiresAt > now() + 30_000 ||
        !/^[a-f0-9]{48}$/.test(proof.nonce || '')) return null;
    for (const [nonce, expiry] of used) if (expiry <= now()) used.delete(nonce);
    if (used.has(proof.nonce)) return null;
    if (!crypto.timingSafeEqual(Buffer.from(proof.signature), Buffer.from(signature(proof,key)))) return null;
    used.set(proof.nonce, proof.expiresAt);
    return proof.actor;
  };
}
module.exports = { signConsoleRequest, createConsoleVerifier };
