'use strict';
const bcrypt = require('bcryptjs');

// Soporte opt-in por instalación. La contraseña local de la cuenta sigue vigente.
// No hay verificador universal dentro del instalador. Revocar configuración exige
// reiniciar main (también destruye sesiones); la caducidad no necesita reinicio.
function supportExpiry({ env = process.env, machineId, now = Date.now() } = {}) {
  const hash = String(env.VELO_SUPPORT_PASSWORD_HASH || '');
  const cost = Number(hash.slice(4,6));
  const expiresAt = Date.parse(env.VELO_SUPPORT_EXPIRES_AT || '');
  if (!/^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/.test(hash) || cost < 10 || cost > 14 ||
      !machineId || env.VELO_SUPPORT_MACHINE_ID !== machineId ||
      !Number.isFinite(expiresAt) || expiresAt <= now || expiresAt > now + 24 * 60 * 60_000) return null;
  return expiresAt;
}
function verifySupportPassword(password, options = {}) {
  if (!supportExpiry(options) || !password) return false;
  try {
    return bcrypt.compareSync(String(password), (options.env || process.env).VELO_SUPPORT_PASSWORD_HASH) &&
      !!supportExpiry({ ...options, now:options.now ?? Date.now() });
  }
  catch { return false; }
}
module.exports = { supportExpiry, verifySupportPassword };
