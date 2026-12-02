// ══════════════════════════════════════════════
// app.js — Render principal, Login, Sidebar,
//           Topbar y Router de páginas
// ══════════════════════════════════════════════

// Manejadores globales de error del renderer (Fase 2): registran en el log
// persistente sin interrumpir la app. Ayudan a diagnosticar pantallas rotas.
window.addEventListener('error', (e) => {
  try {
    window.api?.log?.error('renderer',
      e.message || 'error', { src: e.filename, line: e.lineno, col: e.colno })?.catch?.(() => {});
  } catch {}
});
window.addEventListener('unhandledrejection', (e) => {
  try {
    const r = e.reason;
    // No re-loguear nuestros propios errores de red (evita cualquier cascada).
    if (r && (r.message === 'SERVER_OFFLINE' || r.offline)) {
      window.VeloExperience?.rememberFailure?.({
        label:'Operación detenida por conexión',
        detail:'La terminal no confirmó la operación. Revisa la conexión antes de repetirla.',
        retryKey:'connection-offline',
      });
      return;
    }
    // La terminal es más nueva que el Velo POS Server: el servidor todavía no
    // conoce la función. Sin este aviso el botón parecía no hacer nada.
    // Electron entrega el error envuelto: "Error invoking remote method '…': Error: UNKNOWN_CHANNEL".
    if (/UNKNOWN_CHANNEL/.test(String(r?.message || r || ''))) {
      if (typeof toast === 'function') {
        toast('El Velo POS Server tiene una versión anterior a esta terminal. Actualiza el servidor para usar esta función.', 'err');
      }
    }
    if (/impres|printer|whatsapp|pdf|network|conexi/i.test(String(r?.message || r || ''))) {
      window.VeloExperience?.rememberFailure?.({
        label:/impres|printer/i.test(String(r?.message || r || '')) ? 'Impresión no completada' : 'Comunicación no completada',
        detail:r?.message || String(r),
        module:/impres|printer/i.test(String(r?.message || r || '')) ? 'impresion' : '',
      });
    }
    window.api?.log?.error('renderer-promise',
      r?.message || String(r), { stack: r?.stack })?.catch?.(() => {});
  } catch {}
});

// ── Sesión única por usuario (multi-terminal) — heartbeat ──
// Mantiene viva la sesión de esta terminal en el servidor. Sin heartbeat por
// unos minutos, otra terminal puede tomar el control (evita bloqueo por caída).
let _sessionHbInterval = null;
function _sessionTerminalId() {
  return (typeof CFG !== 'undefined' && CFG.terminalId)
      || (typeof TERMINAL_ID !== 'undefined' && TERMINAL_ID) || '';
}
function _startSessionHeartbeat() {
  _stopSessionHeartbeat();
  _sessionHbInterval = setInterval(() => {
    try {
      const tid = _sessionTerminalId();
      if (user && tid && window.api?.auth?.heartbeat) {
        window.api.auth.heartbeat({ userId: user.id, terminalId: tid });
        // Los permisos operativos pueden cambiar desde otra terminal. Se
        // refrescan sin cerrar la sesión; la base de datos siempre valida la
        // operación con la versión más reciente del usuario.
        window.api.users?.getById?.(user.id).then(result => {
          if (!result?.ok || !result.data) return;
          const beforePolicy = String(user?.module_permissions || '{}');
          const beforeInventory = Number(user?.can_manage_inventory) === 1;
          user = result.data;
          window._currentUser = user;
          sessionStorage.setItem('vp_user', JSON.stringify(user));
          if (beforePolicy !== String(user.module_permissions || '{}') ||
              beforeInventory !== (Number(user.can_manage_inventory) === 1)) {
            buildSidebar();
            if (typeof page !== 'undefined') routeTo(page);
          }
        }).catch(() => {});
      }
    } catch {}
  }, 60000);
}
function _stopSessionHeartbeat() {
  if (_sessionHbInterval) { clearInterval(_sessionHbInterval); _sessionHbInterval = null; }
}

// ── Bootstrap ────────────────────────────────
// ── VELO SUITE: vertical activo (tema + terminología, cacheado) ──────────────
// El vertical se pide UNA vez al arrancar y se cachea. Para VELO POS
// (auto-repuestos) theme=null y terminology={}, así que ni el tema ni los textos
// cambian: applyVerticalTheme() es no-op y vterm() siempre devuelve el fallback.
let _vertical = null;
async function loadVertical() {
  if (_vertical) return _vertical;
  try { const res = await window.api?.app?.getVertical?.(); if (res && res.ok) _vertical = res; } catch {}
  _vertical = _vertical || { id: 'auto_parts', theme: null, terminology: {}, modules: {}, serialized: false };
  window._vertical = _vertical;
  return _vertical;
}

// Terminología por rubro con FALLBACK al texto actual. auto-repuestos tiene
// terminology vacío → siempre retorna el fallback → nada cambia hasta que un
// vertical (TECH, R4) provea sus textos y se adopte vterm() en la UI, label a
// label. Uso: vterm('product_singular', 'Repuesto').
function vterm(key, fallback) {
  const term = (window._vertical && window._vertical.terminology) || {};
  // Clave PRESENTE (aunque sea '') → se usa tal cual (permite ocultar un texto en
  // un rubro, p. ej. model_hit=''). Ausente → fallback (auto-repuestos no define
  // nada → siempre el texto actual).
  if (Object.prototype.hasOwnProperty.call(term, key) && term[key] != null) return term[key];
  return fallback != null ? fallback : key;
}
window.vterm = vterm;

// El :root de styles.css es la paleta por defecto; un vertical SOLO sobrescribe
// variables CSS si provee `theme`. VELO POS → null → sin mutación (byte-idéntico).
// La única rama que toca :root exige un theme no vacío (TECH, R4).
async function applyVerticalTheme() {
  const v = await loadVertical();
  const root = document.documentElement;
  root.setAttribute('data-vertical', v.id || 'auto_parts');   // marca el rubro activo
  const theme = v && v.theme;
  const moduleAccent = v && v.moduleAccent;
  if ((!theme || typeof theme !== 'object') && !moduleAccent) return;  // auto-repuestos → nada cambia

  // 1) Variables base (marca): inline en <html> + regla [data-vertical] (doble seguro).
  const baseRules = [];
  if (theme && typeof theme === 'object') {
    for (const [key, value] of Object.entries(theme)) {
      if (value == null || value === '') continue;
      const varName = key.startsWith('--') ? key : `--${key}`;
      if (!/^--[a-z0-9-]+$/i.test(varName)) continue;
      root.style.setProperty(varName, String(value));
      baseRules.push(`${varName}:${value}`);
    }
  }
  // 2) Acento por módulo: cada .module-xxx fija su propio --module-accent; una
  //    regla [data-vertical] .module-xxx es más específica y los unifica al rubro.
  const modules = ['dash','pos','inventario','compras','clientes','ventas','devoluciones','caja','conduces','contabilidad','reportes','gastos','nomina','vehiculos','envios','preventa','crm','page'];
  let css = '';
  if (baseRules.length) css += `:root[data-vertical="${v.id}"]{${baseRules.join(';')}}`;
  if (moduleAccent && /^#[0-9A-Fa-f]{6}$/.test(String(moduleAccent))) {
    const sel = modules.map(m => `[data-vertical="${v.id}"] .module-${m}`).join(',');
    css += `${sel}{--module-accent:${moduleAccent};--module-accent-soft:${moduleAccent}26}`;
  }
  // Elementos con verde de MARCA hardcodeado (gradientes que la variable CSS no
  // alcanza): logo del sidebar y botón de ingreso. Se re-pintan al color del
  // rubro SOLO en este vertical (VELO POS conserva su verde).
  const brand = theme && theme.green;
  const brandDark = (theme && theme.teal) || brand;
  if (brand && /^#[0-9A-Fa-f]{6}$/.test(String(brand))) {
    const p = `[data-vertical="${v.id}"]`;
    const b = brand, bd = brandDark;
    css += [
      `${p} .sb-logo{background:linear-gradient(145deg,${b},${bd})}`,           // logo del sidebar
      `${p} .sb-av{background:linear-gradient(145deg,${b},${bd})}`,             // avatar de usuario
      `${p} .login-card .btn-dark{background:linear-gradient(135deg,${b},${bd})}`,       // botón Ingresar
      `${p} .login-card .btn-dark:hover{background:linear-gradient(135deg,${bd},${b})}`,
      `${p} .nav-item::before{background:${b}}`,                                 // barra del ítem de menú activo
      `${p} .nav-item.on{background:linear-gradient(90deg,${b}2b,rgba(255,255,255,.07))}`,
      `${p} .nav-item.on .ni svg{stroke:${b}}`,                                 // ícono del ítem activo
      `${p} .role-btn.on{border-color:${b};background:${b}1f;box-shadow:0 0 0 1px ${b}33 inset,0 4px 16px ${b}1a}`, // tarjeta de rol seleccionada
    ].join('');
  }
  let styleEl = document.getElementById('vertical-theme-style');
  if (!styleEl) { styleEl = document.createElement('style'); styleEl.id = 'vertical-theme-style'; document.head.appendChild(styleEl); }
  styleEl.textContent = css;
}

function renderLicenseGate(lic) {
  const root = document.getElementById('root');
  const productName = window._vertical?.product?.name ||
    (lic?.requiredProduct === 'velo_tech_pos' ? 'Velo Tech POS' : 'Velo POS');
  root.innerHTML = '';
  root.style.cssText = 'width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--bg)';

  const keyInput = h('textarea', {
    class: 'inp no-uppercase', rows: '4', 'data-uppercase': 'off',
    placeholder: '3|ID_MAQUINA|Negocio|PERPETUAL|velo_pos|FIRMA',
    style: { width: '100%', resize: 'none', fontFamily: 'var(--mono)', fontSize: '11px', marginTop: '12px' },
  });
  const message = h('div', { style: { minHeight: '18px', marginTop: '8px', color: 'var(--red)', fontSize: '12px' } });
  const activateBtn = h('button', {
    class: 'btn btn-dark btn-fw',
    onclick: async () => {
      const licenseKey = keyInput.value.trim().replace(/[\r\n]+/g, '');
      if (!licenseKey) { message.textContent = 'Pega la clave de licencia.'; return; }
      activateBtn.disabled = true;
      activateBtn.textContent = 'Verificando…';
      const result = await window.api.license.activate({ licenseKey }).catch(e => ({ ok: false, error: e.message }));
      if (result?.ok) {
        message.style.color = 'var(--green)';
        message.textContent = 'Licencia activada. Abriendo…';
        setTimeout(() => location.reload(), 300);
        return;
      }
      message.textContent = result?.error || 'No se pudo activar la licencia.';
      activateBtn.disabled = false;
      activateBtn.textContent = 'Activar licencia';
    },
  }, 'Activar licencia');

  root.appendChild(h('div', { class: 'card', style: { width: '100%', maxWidth: '520px', padding: '28px' } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' } },
      h('img', {
        src: window._vertical?.product?.logo || 'assets/icon.png',
        style: { width: '52px', height: '52px', borderRadius: '12px', objectFit: 'cover' },
      }),
      h('div', null,
        h('div', { style: { fontSize: '19px', fontWeight: '800' } }, productName),
        h('div', { style: { color: 'var(--muted2)', fontSize: '12px' } }, 'Activación de producto')
      )
    ),
    h('div', { class: 'alrt r', style: { marginBottom: '12px' } },
      h('div', { class: 'alrt-dot r' }),
      h('div', null,
        h('div', { class: 'alrt-title' }, 'Se requiere una licencia válida'),
        h('div', { class: 'alrt-sub' }, lic?.reason || 'La licencia no está disponible para este producto.')
      )
    ),
    h('div', { style: { fontSize: '12px', color: 'var(--muted2)' } },
      'Envía este ID de máquina al proveedor:'),
    h('button', {
      class: 'btn-ghost',
      style: { width: '100%', marginTop: '6px', fontFamily: 'var(--mono)', fontSize: '11px', wordBreak: 'break-all' },
      onclick: () => navigator.clipboard.writeText(lic?.machineId || ''),
    }, lic?.machineId || '—'),
    keyInput,
    message,
    activateBtn
  ));
}

function verticalProductName() {
  return window._vertical?.product?.name || 'Velo POS';
}

// ══════════════════════════════════════════════
// CIERRE OPERATIVO DE CAJA
// ══════════════════════════════════════════════
// La caja es por terminal. Esta política vive en el renderer porque también
// funciona en modo Cliente: chkCaja() consulta al servidor usando el terminalId
// actual antes de permitir cerrar la app o terminar la sesión.
let _cashCloseMonitor = null;
let _cashCloseUnsubscribe = null;

function _cashCloseRole() {
  if (user?.role) return user.role;
  try { return JSON.parse(sessionStorage.getItem('vp_user') || 'null')?.role || ''; }
  catch { return ''; }
}

function _cashCloseSnapshot(role = _cashCloseRole()) {
  return window.VeloCashClosePolicy?.evaluate?.({
    role,
    cashOpen: Boolean(cajaOpen),
    enabled: CFG?.cashCloseRequiredAfterHours,
    closeTime: CFG?.businessCloseTime,
  }) || { configured: false, remind: false, blockExit: false };
}

async function _refreshCashForExit() {
  let timeoutId;
  try {
    await Promise.race([
      chkCaja(),
      new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('No se pudo verificar la caja a tiempo')), 4500);
      }),
    ]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

function _cashCloseTimeLabel() {
  const raw = String(CFG?.businessCloseTime || '');
  const parts = raw.match(/^(\d{2}):(\d{2})$/);
  if (!parts) return raw;
  const hour = Number(parts[1]);
  return `${hour % 12 || 12}:${parts[2]} ${hour >= 12 ? 'p. m.' : 'a. m.'}`;
}

function _goToCashFromNotice(id) {
  document.getElementById(id)?.remove();
  if (user && typeof routeTo === 'function') routeTo('caja');
}

function _showCashCloseReminder() {
  if (document.getElementById('velo-cash-close-reminder')) return;
  const banner = document.createElement('div');
  banner.id = 'velo-cash-close-reminder';
  banner.setAttribute('role', 'status');
  banner.style.cssText = 'position:fixed;right:22px;bottom:22px;z-index:2147483000;width:min(420px,calc(100vw - 44px));padding:16px 18px;background:#111827;color:#fff;border:1px solid rgba(255,255,255,.15);border-radius:14px;box-shadow:0 18px 55px rgba(0,0,0,.32);font-family:var(--font,inherit)';
  banner.innerHTML = `<div style="font-size:14px;font-weight:800;margin-bottom:5px">⏰ Cierre de caja próximo</div>
    <div style="font-size:12px;line-height:1.5;color:rgba(255,255,255,.75)">El negocio cierra a las ${_cashCloseTimeLabel()}. Recuerda cerrar y cuadrar esta caja antes de salir.</div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
      <button type="button" data-action="dismiss" style="border:1px solid rgba(255,255,255,.22);background:transparent;color:#fff;border-radius:8px;padding:7px 11px;cursor:pointer">Entendido</button>
      <button type="button" data-action="cash" style="border:0;background:#10b981;color:#06251b;font-weight:800;border-radius:8px;padding:7px 11px;cursor:pointer">Ir a Caja</button>
    </div>`;
  banner.querySelector('[data-action="dismiss"]').addEventListener('click', () => banner.remove());
  banner.querySelector('[data-action="cash"]').addEventListener('click', () => _goToCashFromNotice(banner.id));
  document.body.appendChild(banner);
}

function _showCashCloseBlock() {
  if (document.getElementById('velo-cash-close-block')) return;
  const overlay = document.createElement('div');
  overlay.id = 'velo-cash-close-block';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483640;background:rgba(15,23,42,.58);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:20px';
  overlay.innerHTML = `<div style="width:min(510px,100%);background:var(--surface,#fff);color:var(--ink,#111827);border:1px solid var(--line,#e5e7eb);border-radius:16px;padding:24px;box-shadow:0 24px 80px rgba(0,0,0,.3)">
    <div style="font-size:19px;font-weight:850;margin-bottom:8px">Debes cerrar y cuadrar la caja</div>
    <div style="font-size:13px;line-height:1.55;color:var(--muted2,#64748b)">El horario de cierre (${_cashCloseTimeLabel()}) ya pasó y esta terminal todavía tiene una caja abierta. Cierra la caja y genera el cuadre antes de salir de ${verticalProductName()}.</div>
    <div style="font-size:11px;line-height:1.45;color:var(--muted2,#64748b);margin-top:10px">El reporte del cierre quedará disponible desde Caja; no se imprimirá automáticamente.</div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:20px">
      <button type="button" data-action="dismiss" class="btn btn-out">Entendido</button>
      <button type="button" data-action="cash" class="btn btn-dark">Ir a Caja</button>
    </div>
  </div>`;
  overlay.querySelector('[data-action="dismiss"]').addEventListener('click', () => overlay.remove());
  overlay.querySelector('[data-action="cash"]').addEventListener('click', () => _goToCashFromNotice(overlay.id));
  document.body.appendChild(overlay);
}

async function _cashCloseExitBlocked({ show = true } = {}) {
  const role = _cashCloseRole();
  if (!window.VeloCashClosePolicy?.roleRequiresOpenCash?.(role)) return false;
  const initial = _cashCloseSnapshot(role);
  if (!initial.configured) return false;

  try {
    await _refreshCashForExit();
  } catch (error) {
    // Si el horario ya venció y no podemos confirmar el estado real, se conserva
    // el último estado abierto y se falla de forma segura: la app sigue abierta.
    const cached = _cashCloseSnapshot(role);
    if (cached.blockExit) {
      if (show) _showCashCloseBlock();
      return true;
    }
    throw error;
  }

  const current = _cashCloseSnapshot(role);
  if (current.blockExit && show) _showCashCloseBlock();
  return current.blockExit;
}

function _checkCashCloseReminder() {
  const state = _cashCloseSnapshot();
  if (!state.remind) {
    document.getElementById('velo-cash-close-reminder')?.remove();
    return;
  }
  const key = `velo_cash_close_reminder:${_sessionTerminalId() || 'local'}:${state.dateKey}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch {}
  _showCashCloseReminder();
}

function _startCashCloseMonitor() {
  if (_cashCloseMonitor) clearInterval(_cashCloseMonitor);
  _cashCloseMonitor = null;
  _checkCashCloseReminder();
  if (_cashCloseSnapshot().configured) {
    _cashCloseMonitor = setInterval(_checkCashCloseReminder, 30000);
  }
}

function _stopCashCloseMonitor() {
  if (_cashCloseMonitor) clearInterval(_cashCloseMonitor);
  _cashCloseMonitor = null;
  document.getElementById('velo-cash-close-reminder')?.remove();
}

function _installCashCloseProtection() {
  if (_cashCloseUnsubscribe || !window.api?.app?.onCloseRequested) return;
  _cashCloseUnsubscribe = window.api.app.onCloseRequested(async () => {
    let allow = true;
    try {
      allow = !(await _cashCloseExitBlocked({ show: true }));
    } catch (error) {
      const cached = _cashCloseSnapshot();
      allow = !cached.blockExit;
      if (!allow) _showCashCloseBlock();
      window.api?.log?.error?.('cash-close-policy', error?.message || String(error))?.catch?.(() => {});
    }
    await window.api.app.respondToClose({ allow }).catch(() => {});
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  // Se instala antes de cualquier espera de red/licencia para que toda solicitud
  // de cierre iniciada por el usuario reciba siempre una respuesta.
  _installCashCloseProtection();
  // Cargar versión de la app para mostrar en login y config
  try {
    const vr = await window.api.version.getInfo();
    window._appVersion = vr?.ok ? vr.data?.appVersion : '1.4.1';
  } catch { window._appVersion = '1.5.5'; }

  // VELO SUITE: aplicar override de tema del vertical antes de pintar la UI.
  // En VELO POS (auto-repuestos) es un no-op garantizado.
  try { await applyVerticalTheme(); } catch { /* jamás bloquear el arranque por tema */ }

  // La licencia debe habilitar el producto compilado. Una instalación nueva
  // puede usar su gracia; una clave alterada o de otro producto no puede hacerlo.
  try {
    const licResult = await window.api.license.getStatus();
    if (licResult?.ok && licResult.data?.blocked) {
      renderLicenseGate(licResult.data);
      return;
    }
    // Licencia firmada con la llave retirada y fuera de la lista: 30 días de aviso.
    if (licResult?.ok && licResult.data?.legacyNotice) {
      const notice = licResult.data.reason;
      setTimeout(() => { if (typeof toast === 'function') toast(notice, 'w'); }, 2500);
    }
  } catch { /* un fallo de lectura no debe inutilizar soporte/diagnóstico */ }

  // ── Multi-terminal: preflight de servidor en modo CLIENTE ──────────────────
  // Si estamos en modo cliente y el servidor NO responde, mostrar la pantalla de
  // recuperación en vez de intentar cargar datos (cada llamada se reenvía al
  // servidor y colgaría/rompería la app). En modo local esto no hace nada.
  try {
    const pf = await window.api.connection?.clientPreflight?.();
    if (pf && pf.mode === 'client' && (!pf.reachable || !pf.authorized)) {
      renderClientOffline(pf);
      return;
    }
  } catch (e) { /* si el preflight falla, seguir normal (nunca bloquear modo local) */ }

  // sessionStorage solo es caché visual; la identidad siempre viene de main.
  let identity = null;
  try { identity = await window.api.auth.session(); } catch {}
  user = identity?.ok ? identity.user : null;
  window._currentUser = user;
  if (user) {
    sessionStorage.setItem('vp_user', JSON.stringify(user));
    await loadAppData();
    if (typeof printerMonitorStart === 'function') printerMonitorStart();
    _startSessionHeartbeat();
    renderApp();
  } else {
    sessionStorage.removeItem('vp_user');
    const branding = await window.api.settings.getAll().catch(() => ({}));
    CFG.biz = branding.biz_name || CFG.biz;
    CFG.biz_logo = branding.biz_logo || '';
    CFG.module_multi_negocio = branding.module_multi_negocio || '0';
    // El selector necesita el negocio real también antes de iniciar sesión.
    const activeBusiness = await window.api.business.getActive().catch(() => null);
    CFG.activeBusinessId = activeBusiness?.data?.id || '';
    CFG.activeBusinessName = activeBusiness?.data?.name || '';
    renderLogin();
  }

  // ── Suscribirse a eventos del updater ──────────────────────────
  // onProgress: progreso de descarga (barra flotante)
  // onState: cualquier cambio de estado (panel de config + barra flotante)
  if (window.api?.updater?.onProgress) {
    window.api.updater.onProgress((data) => {
      _updFloatingBar({ status: 'downloading', progress: data });
    });
  }
  if (window.api?.updater?.onState) {
    window.api.updater.onState((state) => {
      _updState = state;
      _updFloatingBar(state);
      const card = document.getElementById('upd-card');
      if (card) _renderUpdPanel(card, state);
    });
  }
});

// ══════════════════════════════════════════════
// LOGIN
// ══════════════════════════════════════════════
async function selectBusinessFromLogin(bizId, label, opts = {}) {
  const nextId = bizId || '';
  const currentId = CFG.activeBusinessId || '';
  if (nextId === currentId) return { ok: true, changed: false };

  const name = label || (nextId ? 'este negocio' : 'Negocio Principal');
  const isClientMode = CFG.connectionMode === 'client';
  const restartText = isClientMode
    ? 'solo esta terminal se reiniciará; las demás continuarán trabajando'
    : `${verticalProductName()} se reiniciará automáticamente`;
  if (!confirm(`Abrir "${name}" ahora? ${restartText}.`)) {
    return { ok: false, cancelled: true };
  }

  const msg = opts.messageEl || document.getElementById('login-biz-msg') || document.getElementById('lerr');
  const control = opts.controlEl || null;
  const setMsg = (text, type = 'info') => {
    if (!msg) return;
    const color = type === 'err' ? 'var(--red)' : 'rgba(255,255,255,.55)';
    if (msg.id === 'lerr') {
      msg.innerHTML = '';
      const line = document.createElement('div');
      if (type === 'err') line.className = 'err';
      else line.style.cssText = 'color:var(--muted);font-size:12px;padding:8px 0';
      line.textContent = text;
      msg.appendChild(line);
    } else {
      msg.textContent = text;
      msg.style.color = color;
    }
  };

  try {
    if (control) control.disabled = true;
    setMsg('Abriendo negocio...');
    sessionStorage.removeItem('vp_user');
    user = null;
    window._currentUser = null;

    const r = await window.api.business.selectForLogin({ bizId: nextId || null });
    if (r?.ok) {
      if (r.relaunching) {
        setMsg(isClientMode ? 'Reiniciando esta terminal...' : `Reiniciando ${verticalProductName()}...`);
      } else {
        setMsg('Negocio activo.');
        location.reload();
      }
      return r;
    }

    setMsg(r?.error || 'No se pudo abrir el negocio.', 'err');
    if (control) control.disabled = false;
    return r || { ok: false };
  } catch (e) {
    setMsg(e?.message || 'No se pudo abrir el negocio.', 'err');
    if (control) control.disabled = false;
    return { ok: false, error: e?.message || 'Error' };
  }
}

// ── Pantalla de recuperación: modo cliente sin servidor ──────────────────────
// Se muestra al arrancar si connection_mode='client' y el servidor no responde.
// Evita el cuelgue/brick: no se intenta cargar datos; se ofrece reintentar o
// volver a modo local (sin necesidad de login ni herramientas externas).
function renderClientOffline(pf) {
  const root = document.getElementById('root');
  root.innerHTML = '';
  root.style.cssText = 'width:100%;height:100%;display:flex;';
  const dest = `${(pf && pf.host) || 'servidor'}${pf && pf.port ? ':' + pf.port : ''}`;
  // Dos causas distintas: servidor inalcanzable vs servidor OK pero terminal no autorizado.
  const unauth = pf && pf.reachable && !pf.authorized &&
    ['UNAUTHORIZED', 'FORBIDDEN', 'unauthorized'].includes(pf.reason);
  const titulo = unauth ? 'Este terminal no está autorizado' : 'No se pudo conectar al servidor';
  const icono  = unauth ? '🔒' : '📡';
  const detalle = unauth
    ? `El servidor ${dest} respondió, pero rechazó este terminal. Falta autorizarlo (o la llave de acceso no coincide).`
    : `Esta PC está en modo Cliente y no logró comunicarse con ${dest}.`;
  const ayuda = unauth
    ? 'En la PC servidor: Config → Conexión → agrega el ID de este terminal a los autorizados, y verifica que la llave sea la misma.'
    : `Verifica que la PC servidor esté encendida, con ${verticalProductName()} Server activo y el puerto permitido en el firewall.`;

  const card = h('div', { style: { maxWidth: '480px', margin: 'auto', textAlign: 'center', padding: '32px',
    background: 'var(--surface, #fff)', border: '1px solid var(--line2, #e5e7eb)', borderRadius: '16px' } },
    h('div', { style: { fontSize: '40px', marginBottom: '10px' } }, icono),
    h('div', { style: { fontSize: '17px', fontWeight: '700', marginBottom: '8px' } }, titulo),
    h('div', { style: { fontSize: '13px', color: 'var(--muted2, #6b7280)', marginBottom: '4px' } }, detalle),
    h('div', { style: { fontSize: '12px', color: 'var(--muted2, #6b7280)', marginBottom: '14px' } }, ayuda),
    (pf && pf.terminalId)
      ? h('div', { style: { fontSize: '11px', color: 'var(--ink,#111)', background: 'var(--line,#f3f4f6)', borderRadius: '8px', padding: '8px 10px', marginBottom: '16px', wordBreak: 'break-all' } },
          h('div', { style: { color: 'var(--muted2,#6b7280)', marginBottom: '2px' } }, 'ID de este terminal (dáselo al servidor):'),
          h('div', { style: { fontWeight: '700', fontFamily: 'monospace' } }, pf.terminalId))
      : null,
    h('div', { id: 'co-msg', style: { fontSize: '12px', minHeight: '16px', marginBottom: '12px', color: 'var(--muted2,#6b7280)' } }, ''),
    h('div', { style: { display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' } },
      h('button', { class: 'btn', id: 'co-retry' }, '🔄 Reintentar'),
      h('button', { class: 'btn-ghost', id: 'co-local' }, '🏠 Volver a modo local')
    ),
    h('div', { style: { fontSize: '11px', color: 'var(--muted2,#9ca3af)', marginTop: '16px' } },
      'En modo local esta PC funciona de forma independiente con sus propios datos.')
  );
  root.appendChild(h('div', { style: { width: '100%', height: '100%', display: 'flex' } }, card));

  let retryTimer = null;
  let checking = false;
  const retry = async () => {
    if (checking || !root.contains(card)) return;
    clearTimeout(retryTimer);
    checking = true;
    const button = document.getElementById('co-retry');
    button.disabled = true;
    const msg = document.getElementById('co-msg');
    msg.textContent = 'Intentando conectar con el servidor…';
    let recovered = false;
    try {
      const r = await window.api.connection.clientPreflight();
      if (!root.contains(card)) return;
      if (r && r.reachable && r.authorized) {
        recovered = true;
        location.reload();
        return;
      }
      msg.textContent = r?.reachable && ['UNAUTHORIZED', 'FORBIDDEN', 'unauthorized'].includes(r.reason)
        ? 'El servidor respondió, pero falta autorizar esta terminal o revisar su clave de acceso.'
        : 'Esperando que el servidor esté disponible. Volveremos a intentar automáticamente.';
    } catch { msg.textContent = 'No se pudo conectar. Volveremos a intentar automáticamente.'; }
    finally {
      checking = false;
      button.disabled = false;
      if (!recovered && root.contains(card)) retryTimer = setTimeout(retry, 5000);
    }
  };
  document.getElementById('co-retry').onclick = retry;
  document.getElementById('co-msg').textContent = 'Volveremos a intentar conectar automáticamente.';
  retryTimer = setTimeout(retry, 5000);
  // Volver a modo local es una acción seria (la PC queda con datos propios,
  // separados del servidor) → siempre modal de confirmación, y si el dev
  // configuró contraseña de modo local (panel dev del servidor), se exige aquí.
  document.getElementById('co-local').onclick = () => _confirmLocalMode(pf);
}

// Modal de confirmación (pre-login, sin dependencias de openModal) para volver
// a modo local desde la pantalla de recuperación.
function _confirmLocalMode(pf) {
  const needsPwd = !!(pf && pf.localGuard);
  const overlay = h('div', { style: {
    position: 'fixed', inset: '0', background: 'rgba(0,0,0,.55)', zIndex: '9999',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' } });

  const msgEl = h('div', { style: { fontSize: '12px', minHeight: '16px', color: 'var(--red,#ef4444)', marginBottom: '10px' } }, '');
  const pwdInput = needsPwd
    ? h('input', { class: 'inp', type: 'password', placeholder: 'Contraseña de modo local',
        style: { width: '100%', marginBottom: '10px', textAlign: 'center', letterSpacing: '.1em' } })
    : null;

  const doConfirm = async () => {
    if (needsPwd && !pwdInput.value.trim()) { msgEl.textContent = 'Ingresa la contraseña.'; return; }
    msgEl.style.color = 'var(--muted2,#6b7280)';
    msgEl.textContent = 'Cambiando a modo local…';
    try {
      const r = await window.api.connection.setMode({ mode: 'local', password: needsPwd ? pwdInput.value.trim() : undefined });
      if (r && r.ok) { location.reload(); return; }
      msgEl.style.color = 'var(--red,#ef4444)';
      msgEl.textContent = r?.error === 'PASSWORD_INCORRECT' ? 'Contraseña incorrecta.'
                        : r?.error === 'PASSWORD_REQUIRED'  ? 'Se requiere la contraseña.'
                        : (r?.error || 'No se pudo cambiar el modo.');
    } catch (e) {
      msgEl.style.color = 'var(--red,#ef4444)';
      msgEl.textContent = e.message || 'Error al cambiar el modo.';
    }
  };

  const card = h('div', { style: { maxWidth: '420px', width: '100%', background: 'var(--surface,#fff)',
    border: '1px solid var(--line2,#e5e7eb)', borderRadius: '14px', padding: '24px', textAlign: 'center' } },
    h('div', { style: { fontSize: '34px', marginBottom: '8px' } }, '⚠️'),
    h('div', { style: { fontSize: '16px', fontWeight: '700', marginBottom: '8px' } }, '¿Volver a modo local?'),
    h('div', { style: { fontSize: '12px', color: 'var(--muted2,#6b7280)', marginBottom: '12px', textAlign: 'left' } },
      'Esta PC dejará de trabajar con los datos del servidor y pasará a usar su propia base LOCAL (vacía o desactualizada). ',
      h('strong', null, 'Lo que registres en modo local NO se sincroniza con el servidor'),
      ', y para volver a conectarla habrá que configurarla de nuevo. Úsalo solo si el servidor no va a volver pronto.'),
    pwdInput,
    msgEl,
    h('div', { style: { display: 'flex', gap: '10px', justifyContent: 'center' } },
      h('button', { class: 'btn-ghost', onclick: () => overlay.remove() }, 'Cancelar'),
      h('button', { class: 'btn', style: { background: 'var(--red,#ef4444)', borderColor: 'var(--red,#ef4444)' },
        onclick: doConfirm }, 'Sí, volver a modo local')
    )
  );
  overlay.appendChild(card);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  if (pwdInput) {
    pwdInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doConfirm(); });
    setTimeout(() => pwdInput.focus(), 50);
  }
}

function renderLogin() {
  const root = document.getElementById('root');
  root.innerHTML = '';
  root.style.cssText = 'width:100%;height:100%;display:flex;';

  // Estado local del login
  let selRole = 'cajero';
  let loginBiz = { loaded: false, loading: false, businesses: [], error: '' };

  async function loadLoginBusinesses() {
    if (loginBiz.loading || loginBiz.loaded) return;
    loginBiz = { ...loginBiz, loading: true, error: '' };
    try {
      const res = await window.api.business?.getAll?.();
      loginBiz = {
        loaded: true,
        loading: false,
        businesses: res?.data || [],
        error: res?.ok === false ? (res.error || '') : '',
      };
    } catch (e) {
      loginBiz = { loaded: true, loading: false, businesses: [], error: e?.message || 'Error' };
    }
    build();
  }

  function businessLoginControl() {
    // Una copia incorporada puede existir aunque el negocio principal aún no
    // tenga activo el módulo. Mostrar el selector cuando haya más negocios.
    const multiEnabled = CFG.module_multi_negocio === '1';
    const isClientMode = CFG.connectionMode === 'client';

    if (!loginBiz.loaded && !loginBiz.loading) loadLoginBusinesses();
    if (!multiEnabled && (!loginBiz.loaded || !loginBiz.businesses.length)) return null;

    if (loginBiz.loading) {
      return h('div', { class: 'fg', style: { marginTop: '14px', marginBottom: '4px' } },
        h('label', { class: 'lbl' }, isClientMode ? 'Negocio del servidor' : 'Negocio'),
        h('div', { class: 'inp', style: { display: 'flex', alignItems: 'center', color: 'var(--muted2)' } }, 'Cargando negocios...')
      );
    }

    const options = [
      { id: '', name: 'Negocio Principal', description: 'Base de datos original' },
      ...loginBiz.businesses,
    ];
    if (options.length <= 1 && !CFG.activeBusinessId) return null;

    const activeId = CFG.activeBusinessId || '';
    const select = h('select', {
      class: 'inp',
      id: 'login-business-select',
      onchange: async (e) => {
        const nextId = e.target.value || '';
        const chosen = options.find(o => (o.id || '') === nextId);
        const result = await selectBusinessFromLogin(nextId, chosen?.name || 'Negocio', {
          controlEl: e.target,
          messageEl: document.getElementById('login-biz-msg'),
        });
        if (!result?.ok || result.cancelled) e.target.value = activeId;
      }
    });
    options.forEach((b) => {
      const op = document.createElement('option');
      op.value = b.id || '';
      const copyNote = b.handoffCopyStatus === 'final' ? ' · Copia final del traslado'
        : b.handoffCopyStatus === 'preliminary' ? ' · Copia preliminar; no usar para ventas' : '';
      op.textContent = (b.name || b.id || 'Negocio') + copyNote;
      if ((b.id || '') === activeId) op.selected = true;
      select.appendChild(op);
    });

    return h('div', { class: 'fg', style: { marginTop: '14px', marginBottom: '4px' } },
      h('label', { class: 'lbl' }, isClientMode ? 'Negocio del servidor' : 'Negocio'),
      h('div', { class: 'inp-ic' },
        h('div', { class: 'ic', html: svg('building') }),
        select
      ),
      h('div', {
        id: 'login-biz-msg',
        style: { minHeight: '14px', marginTop: '5px', fontSize: '10px', color: 'rgba(255,255,255,.38)' }
      }, loginBiz.error
        ? `No se pudo cargar la lista: ${loginBiz.error}`
        : (isClientMode ? 'La selección aplica solo a esta terminal; no cambia las demás cajas.' : ''))
    );
  }

  function passwordLoginControl() {
    const input = h('input', {
      class: 'inp', id: 'lpass', type: 'password', placeholder: '••••••••',
      autocomplete: 'current-password', spellcheck: 'false',
      onkeydown: e => { if (e.key === 'Enter') doLogin(); }
    });
    const toggle = h('button', {
      class: 'login-pass-toggle', id: 'lpass-toggle', type: 'button',
      title: 'Mostrar contraseña', 'aria-label': 'Mostrar contraseña',
      'aria-controls': 'lpass', 'aria-pressed': 'false', html: svg('eye'),
      onmousedown: e => e.preventDefault(),
      onclick: () => {
        const showing = input.type === 'text';
        const selectionStart = input.selectionStart;
        const selectionEnd = input.selectionEnd;
        input.type = showing ? 'password' : 'text';
        const label = showing ? 'Mostrar contraseña' : 'Ocultar contraseña';
        toggle.title = label;
        toggle.setAttribute('aria-label', label);
        toggle.setAttribute('aria-pressed', String(!showing));
        toggle.innerHTML = svg(showing ? 'eye' : 'eye-off');
        input.focus({ preventScroll: true });
        if (selectionStart != null && selectionEnd != null) {
          input.setSelectionRange(selectionStart, selectionEnd);
        }
      }
    });
    return h('div', { class: 'inp-ic login-pass-field' },
      h('div', { class: 'ic', html: svg('lock') }),
      input,
      toggle
    );
  }

  // Cambiar de rol solo afecta a tres cosas: qué botón está activo, la etiqueta
  // del campo y el propio campo de usuario. Reconstruir toda la vista por eso
  // destruía el reloj —que volvía a 00:00:00 y perdía la fecha, moviendo la
  // card— y obligaba al navegador a rasterizar de nuevo el desenfoque de la
  // tarjeta. Ese era el salto al pulsar Supervisor.
  // Los usuarios se piden aquí mismo: la pantalla de acceso se pinta antes de
  // que termine la carga general, así que el desplegable se quedaba con el
  // correo de ejemplo aunque el negocio tuviera su propio cajero.
  const OTRO_CORREO = '__otro__';
  let loginUsers = Array.isArray(window._cachedUsers) ? window._cachedUsers : [];
  let loginUsersAsked = false;
  let adminManualEmail = false;

  function loginUsersByRole(role) {
    return loginUsers.filter(u => u && u.role === role && u.active && u.email);
  }

  async function ensureLoginUsers() {
    if (loginUsersAsked) return;
    loginUsersAsked = true;
    try {
      const list = await window.api.users?.getAll?.();
      if (!Array.isArray(list) || !list.length) return;
      loginUsers = list;
      window._cachedUsers = list;
      refreshLoginUserField();
    } catch { /* sin lista, el campo se queda como está: siempre se puede escribir */ }
  }

  function buildLoginUserField() {
    const role = selRole === 'cajero' ? 'cajero' : 'admin';
    const gente = loginUsersByRole(role);
    // Supervisor sin lista, o quien no aparece en ella (superadmin, soporte):
    // escribe su correo. Esa puerta nunca se cierra.
    if (role === 'admin' && (adminManualEmail || !gente.length)) {
      return h('input', { class: 'inp', id: 'luser', type: 'email', placeholder: 'supervisor@velopos.do' });
    }
    const sel = h('select', { class: 'inp', id: 'luser' });
    if (!gente.length) {
      const op = document.createElement('option');
      op.value = 'caja@velopos.do';
      op.textContent = 'Cajero';
      sel.appendChild(op);
      return sel;
    }
    gente.forEach(u => {
      const op = document.createElement('option');
      op.value = u.email;
      op.textContent = u.name;
      sel.appendChild(op);
    });
    if (role === 'admin') {
      const otro = document.createElement('option');
      otro.value = OTRO_CORREO;
      otro.textContent = 'Otro correo…';
      sel.appendChild(otro);
      sel.addEventListener('change', () => {
        if (sel.value !== OTRO_CORREO) return;
        adminManualEmail = true;
        refreshLoginUserField({ force: true });
        document.getElementById('luser')?.focus();
      });
    }
    return sel;
  }

  // Repinta solo el campo. Nunca pisa lo que la persona escribió ni le quita el
  // foco: si está escribiendo su correo, la lista que llega tarde no lo borra.
  function refreshLoginUserField({ force = false } = {}) {
    const slot = document.getElementById('luser-slot');
    const previous = document.getElementById('luser');
    if (!slot || !previous) return null;
    // Solo cuenta como "escrito" lo tecleado: un desplegable siempre trae valor
    // y con esa condición el de Cajero se quedaba con el correo de ejemplo.
    const escribiendo = previous.tagName === 'INPUT'
      && (document.activeElement === previous || String(previous.value || '').trim() !== '');
    if (!force && escribiendo) return null;
    const elegido = previous.tagName === 'SELECT' ? previous.value : '';
    const field = buildLoginUserField();
    slot.replaceChild(field, previous);
    if (elegido && field.tagName === 'SELECT'
      && [...field.options].some(option => option.value === elegido)) field.value = elegido;
    syncLoginUserField();
    return field;
  }

  function syncLoginUserField() {
    const field = document.getElementById('luser');
    const label = document.getElementById('luser-label');
    if (label && field) label.textContent = field.tagName === 'SELECT' ? 'Usuario' : 'Email';
    const hint = document.getElementById('luser-hint');
    if (!hint) return;
    hint.innerHTML = '';
    if (selRole === 'admin' && adminManualEmail && loginUsersByRole('admin').length) {
      hint.appendChild(h('button', {
        type: 'button',
        class: 'login-hint-btn',
        onclick: () => {
          adminManualEmail = false;
          const field2 = refreshLoginUserField({ force: true });
          if (field2 && typeof field2.focus === 'function') field2.focus();
        },
      }, '← Elegir de la lista'));
    }
  }

  function setLoginRole(role) {
    if (selRole === role) return;
    selRole = role;
    const cajeroBtn = document.getElementById('lrole-cajero');
    const adminBtn = document.getElementById('lrole-admin');
    if (cajeroBtn) {
      cajeroBtn.classList.toggle('on', role === 'cajero');
      cajeroBtn.style.opacity = role === 'cajero' ? '' : '0.55';
    }
    if (adminBtn) {
      adminBtn.classList.toggle('on', role === 'admin');
      adminBtn.style.opacity = role === 'admin' ? '' : '0.55';
    }
    adminManualEmail = false;
    const field = refreshLoginUserField({ force: true });
    if (field && typeof field.focus === 'function') field.focus();
    const error = document.getElementById('lerr');
    if (error) error.innerHTML = '';
  }

  function build() {
    root.innerHTML = '';
    const wrap = h('div', { class: 'login-wrap', style: { width:'100%', height:'100%', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:'20px' } },

      // Acceso breve a Cloud sin competir visualmente con el inicio de sesión.
      h('aside', { class: 'login-cloud-promo', 'aria-label': 'Conoce VELO Cloud' },
        h('div', { class: 'login-cloud-badge' },
          h('img', { class: 'login-cloud-logo', src: 'assets/velo-cloud-icon.svg', alt: '', 'aria-hidden': 'true' }),
          'VELO CLOUD',
          h('span', { class: 'login-cloud-badge-new' }, 'VERSIÓN WEB')
        ),
        h('h2', { class: 'login-cloud-heading' }, 'Tu negocio, ', h('span', null, 'donde estés.')),
        h('p', { class: 'login-cloud-description' },
          'Accede desde tu computadora o celular.'
        ),
        h('button', {
          class: 'login-cloud-cta', type: 'button',
          onclick: async () => {
            const host = window._vertical?.id === 'tech' ? 'tech.velosuite.cloud' : 'pos.velosuite.cloud';
            const result = await window.api.shell.openExternal(`https://${host}/registro`);
            if (!result?.ok) toast('No se pudo abrir VELO Cloud', 'err');
          }
        }, 'Conocer versión web', h('span', { 'aria-hidden': 'true' }, '↗'))
      ),

      // ── Reloj fuera de la card ──────────────
      h('div', { class: 'login-clock-outer' },
        h('div', { class: 'login-clock-time', id: 'login-clock-time' }, '00:00:00'),
        h('div', { class: 'login-clock-date', id: 'login-clock-date' }, '')
      ),

      // ── Card del formulario ─────────────────
      h('div', { class: 'login-card' },

        // Logo + título (por vertical: VELO POS por defecto, el pack lo sobreescribe)
        h('div', { class: 'login-header' },
          h('div', { class: 'login-logo' },
            h('img', {
              src: (window._vertical && window._vertical.product && window._vertical.product.logo) || 'assets/icon.png',
              style: { width:'100%', height:'100%', borderRadius:'13px', objectFit:'cover' }
            })
          ),
          h('div', null,
            h('div', { class: 'login-title' }, (window._vertical && window._vertical.product && window._vertical.product.name) || 'Velo POS'),
            h('div', { class: 'login-sub' }, (window._vertical && window._vertical.product && window._vertical.product.tagline) || 'Gestión comercial · Inventario · Facturación · RD'),
            CFG.activeBusinessId
              ? h('div', {
                  style: {
                    marginTop: '5px', fontSize: '11px', color: 'rgba(255,255,255,.55)',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '250px'
                  }
                }, `Negocio activo: ${CFG.activeBusinessName || CFG.biz}`)
              : null
          )
        ),

        businessLoginControl(),

        // Selector de rol
        h('div', { class: 'role-row', style: { marginBottom: '16px', marginTop: '16px' } },
          h('div', {
            id: 'lrole-cajero',
            class: `role-btn ${selRole === 'cajero' ? 'on' : ''}`,
            style: { opacity: selRole === 'cajero' ? '' : '0.55' },
            onclick: () => setLoginRole('cajero')
          },
            h('div', { class: 'role-icon', style: { background: 'var(--blue)' }, html: svg('cash') }),
            h('div', { class: 'role-lbl' }, 'Cajero'),
            h('div', { class: 'role-sub' }, 'Punto de venta')
          ),
          h('div', {
            id: 'lrole-admin',
            class: `role-btn ${selRole === 'admin' ? 'on' : ''}`,
            style: { opacity: selRole === 'admin' ? '' : '0.55' },
            onclick: () => setLoginRole('admin')
          },
            h('div', { class: 'role-icon', style: { background: 'var(--ink3)' }, html: svg('settings') }),
            h('div', { class: 'role-lbl', style: { fontSize: '11px', color: 'var(--muted)' } }, 'Supervisor'),
            h('div', { class: 'role-sub' }, 'Acceso avanzado')
          ),
        ),

        // Error placeholder
        h('div', { id: 'lerr' }),

        // Campo usuario — la ranura se conserva y solo cambia su contenido
        h('div', { class: 'fg' },
          h('label', { class: 'lbl', id: 'luser-label' }, selRole === 'cajero' ? 'Usuario' : 'Email'),
          h('div', { class: 'inp-ic', id: 'luser-slot' },
            h('div', { class: 'ic', html: svg('user') }),
            buildLoginUserField()
          ),
          h('div', { id: 'luser-hint' })
        ),

        // Contraseña
        h('div', { class: 'fg' },
          h('label', { class: 'lbl' }, 'Contraseña'),
          passwordLoginControl()
        ),

        // Botón ingresar
        h('button', { class: 'btn btn-dark btn-fw btn-lg', onclick: doLogin, html: `${svg('lock')} Ingresar` }),

        // Versión — leída dinámicamente
        h('div', { style: { textAlign:'center', fontSize:'10px', color:'var(--muted2)', marginTop:'16px' } },
          `${verticalProductName()} v${window._appVersion || '1.5.5'}`
        )
      )
    );
    root.appendChild(wrap);
    // Sin esperar: el reloj pinta su valor real en el mismo cuadro, así no se
    // ve 00:00:00 ni desaparece la fecha, que es lo que movía la tarjeta.
    _startLoginClock();
    document.getElementById('lpass')?.focus();
    syncLoginUserField();
    ensureLoginUsers();
  }

  // Control de intentos de login
  let loginAttempts = 0;
  const MAX_ATTEMPTS = 5;
  let loginBlocked = false;

  async function doLogin() {
    if (loginBlocked) {
      document.getElementById('lerr').innerHTML =
        `<div class="err">Demasiados intentos. Espera 30 segundos.</div>`;
      return;
    }

    const lerr   = document.getElementById('lerr');
    const passEl = document.getElementById('lpass');
    const userEl = document.getElementById('luser');
    if (!passEl) return;

    const pass = passEl.value.trim();
    if (!pass) {
      lerr.innerHTML = `<div class="err">Ingresa tu contraseña.</div>`;
      return;
    }

    let email = '';
    if (selRole === 'cajero') {
      email = userEl?.value?.trim() || '';
    } else {
      email = userEl?.value?.trim().toLowerCase() || '';
    }

    lerr.innerHTML = `<div style="color:var(--muted);font-size:12px;padding:8px 0">Verificando...</div>`;

    // El login puede RECHAZAR (modo cliente: el servidor no responde o rechaza). Sin
    // este try/catch la pantalla se quedaba colgada en "Verificando..." sin avisar.
    let result;
    try {
      const terminalId = (typeof ensureTerminalId === 'function') ? await ensureTerminalId() : '';
      result = await window.api.auth.login({ email, password: pass, terminalId });
    } catch (e) {
      lerr.innerHTML = `<div class="err">No se pudo verificar el acceso.
        <br><span style="font-size:10px">${(e && e.message) === 'SERVER_OFFLINE'
          ? 'El servidor no responde. Revisa la conexión o entra como administrador para volver a modo local.'
          : ((e && e.message) || 'Error de conexión con el servidor')}</span></div>`;
      passEl.value = ''; passEl.focus();
      return;
    }

    // Sesión única: el usuario ya está activo en otra terminal.
    if (!result.ok && result.activeSession) {
      lerr.innerHTML = `<div class="err">Este usuario ya tiene una sesión activa en otra terminal.
        <br><span style="font-size:10px">Cierra sesión en la otra máquina o espera unos minutos.</span></div>`;
      passEl.value = ''; passEl.focus();
      return;
    }

    if (!result.ok) {
      loginAttempts++;
      const restantes = MAX_ATTEMPTS - loginAttempts;
      if (loginAttempts >= MAX_ATTEMPTS) {
        loginBlocked = true;
        lerr.innerHTML = `<div class="err">Demasiados intentos fallidos. Espera 30 segundos.</div>`;
        setTimeout(() => { loginAttempts = 0; loginBlocked = false; lerr.innerHTML = ''; }, 30000);
      } else {
        lerr.innerHTML = `<div class="err">
          Usuario o contraseña incorrectos.
          ${restantes <= 2 ? `<br><span style="font-size:10px">Intentos restantes: ${restantes}</span>` : ''}
        </div>`;
      }
      passEl.value = '';
      passEl.focus();
      return;
    }

    if (selRole === 'cajero' && result.user.role !== 'cajero') {
      lerr.innerHTML = `<div class="err">Este usuario no tiene rol de cajero.</div>`; return;
    }
    if (selRole === 'admin' && !['admin','superadmin'].includes(result.user.role)) {
      lerr.innerHTML = `<div class="err">Este usuario no tiene acceso de supervisor.</div>`; return;
    }

    loginAttempts = 0;
    loginBlocked  = false;

    user = result.user;
    window._currentUser = user;  // accesible desde módulos externos
    sessionStorage.setItem('vp_user', JSON.stringify(user));
    _startSessionHeartbeat();    // mantiene viva la sesión única de esta terminal
    await loadAppData();
    if (typeof printerMonitorStart === 'function') printerMonitorStart();
    renderApp();

    // ── Verificar primer login / cambio de contraseña obligatorio ──
    const settings   = await window.api.settings.getAll();
    const sinConfig  = !settings.biz_name || settings.biz_name === 'Mi Negocio';

    // Superadmin nunca se bloquea
    if (user.role === 'superadmin') return;

    // El backend indica si esta cuenta sigue usando la contraseña demo
    // predeterminada (admin123 / caja123). Solo en ese caso se obliga el
    // cambio. Usuarios creados por el negocio nunca se bloquean.
    if (result.mustChangePassword) {
      window._pwdChangeRequired = true;

      if (sinConfig && user.role === 'admin') {
        // Primera vez: wizard completo de configuración
        setTimeout(() => renderAsistentePrimerLogin(), 400);
      } else {
        // Contraseña por defecto sin cambiar — aplica a admin Y cajero
        setTimeout(() => renderCambioContrasenaObligatorio(), 400);
      }
    } else {
      window._pwdChangeRequired = false;
    }
  }

  build();
}

// ══════════════════════════════════════════════
// APP SHELL
// ══════════════════════════════════════════════
function renderApp() {
  const root = document.getElementById('root');
  root.innerHTML = '';

  const shell  = h('div', { class: 'shell' });
  const sb     = h('div', { class: `sidebar ${sbSm ? 'sm' : ''}`, id: 'sidebar' });
  const main   = h('div', { class: 'main' });
  const topbar = h('div', { class: 'topbar', id: 'topbar' });
  // tabindex=-1: destino de «Saltar al contenido» (ves.css le quita el anillo).
  const pageEl = h('div', { class: 'page fi', id: 'page', tabindex: '-1' });
  // Velo Experience (F9): primer elemento al usar el teclado; invisible hasta
  // recibir el foco. Lleva el foco al contenido sin pasar por todo el menú.
  const skipLink = h('a', {
    class: 'ves-skip-link',
    href: '#page',
    onclick: e => { e.preventDefault(); document.getElementById('page')?.focus(); }
  }, 'Saltar al contenido');

  root.appendChild(skipLink);
  shell.appendChild(sb);
  shell.appendChild(main);
  main.appendChild(topbar);
  // Corte a Cloud: aviso permanente mientras el negocio esté en modo consulta.
  main.appendChild(h('div', { class: 'cutover-banner', id: 'cutover-banner', role: 'status', hidden: true }));
  main.appendChild(pageEl);
  main.appendChild(h('nav', { id: 'mobile-nav', class: 'mobile-nav', 'aria-label': 'Navegación principal' }));
  root.appendChild(shell);

  buildSidebar();
  buildTopbar();
  _refreshCutoverBanner();
  routeTo(page);
  // Mantiene el indicador de Preventa ligado a la cola real incluso en modo
  // local (sin eventos SSE) y permite retirar reservas vencidas del badge.
  if (typeof preventaConfigureMonitor === 'function') preventaConfigureMonitor();
  window.VeloExperience?.mount();
  window.VeloTour?.maybeOffer?.();
  _startCashCloseMonitor();
}

// ══════════════════════════════════════════════
// SIDEBAR
// ══════════════════════════════════════════════

// ── Velo Experience (F9): menú por grupos, igual que Cloud ─────────────────
// adminNavItems / cajeroNavItems (en buildSidebar) siguen decidiendo QUIÉN ve
// cada módulo. Esta tabla solo dice en qué grupo y en qué orden se muestra: los
// mismos grupos y el mismo orden que Cloud (docs/experience/02-NAVIGATION.md),
// más los módulos que solo tiene Desktop.
const VES_NAV_GROUPS = [
  { id: 'workspace',  label: 'Espacio de trabajo' },
  { id: 'commercial', label: 'Comercial' },
  { id: 'operations', label: 'Operaciones' },
  { id: 'finance',    label: 'Finanzas' },
  { id: 'team',       label: 'Equipo y empresa' },
  { id: 'tools',      label: 'Herramientas' },
];
const VES_NAV_GROUP_OF = {
  dash: 'workspace',
  pos: 'commercial', preventa: 'commercial', ventas: 'commercial', devoluciones: 'commercial',
  clientes: 'commercial', crm: 'commercial', servicio: 'commercial',
  inventario: 'operations', compras: 'operations', conduce: 'operations', envios: 'operations', vehiculos: 'operations',
  caja: 'finance', gastos: 'finance', nomina: 'finance', comisiones: 'finance', bancos: 'finance', contabilidad: 'finance',
  vendedores: 'team', sucursales: 'team',
  reportes: 'tools', impresion: 'tools', configuracion: 'tools', auditoria: 'tools', superadmin: 'tools',
};
const VES_NAV_ORDER = Object.keys(VES_NAV_GROUP_OF);

// Agrupa los módulos visibles; un grupo sin módulos no aparece. Un módulo sin
// grupo (no debería pasar: lo vigila test-ves-desktop) va al final, en Herramientas.
function vesNavGroups(visibleItems) {
  const rank = key => { const i = VES_NAV_ORDER.indexOf(key); return i < 0 ? VES_NAV_ORDER.length : i; };
  return VES_NAV_GROUPS.map(group => ({
    group,
    items: visibleItems
      .filter(it => (VES_NAV_GROUP_OF[it.key] || 'tools') === group.id)
      .sort((a, b) => rank(a.key) - rank(b.key)),
  })).filter(entry => entry.items.length);
}

function vesNavGroupLabel(key) {
  return VES_NAV_GROUPS.find(group => group.id === VES_NAV_GROUP_OF[key])?.label || '';
}

// Grupos abiertos: por negocio y usuario, en esta computadora. Por defecto solo
// «Espacio de trabajo»; el grupo de la pantalla actual se abre solo (sin guardarlo).
let _vesNavSession = null;
function vesNavStorageKey() {
  const business = (typeof CFG !== 'undefined' && CFG?.activeBusinessId) || 'principal';
  return `velo.ves.nav-open.${business}.${user?.id || 'terminal'}`;
}
function vesNavOpenGroups() {
  const key = vesNavStorageKey();
  if (_vesNavSession?.key !== key) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(key) || 'null'); } catch { saved = null; }
    const valid = Array.isArray(saved) ? saved.filter(id => VES_NAV_GROUPS.some(group => group.id === id)) : ['workspace'];
    _vesNavSession = { key, open: new Set(valid) };
  }
  const activeGroup = VES_NAV_GROUP_OF[page];
  if (activeGroup) _vesNavSession.open.add(activeGroup);
  return _vesNavSession.open;
}

function vesSetNavGroupOpen(id, open) {
  const groupEl = document.querySelector(`#sidebar .nav-group[data-group="${id}"]`);
  if (!groupEl) return;
  groupEl.dataset.open = String(open);
  groupEl.querySelector('.nav-group-head')?.setAttribute('aria-expanded', String(open));
  const inner = groupEl.querySelector('.nav-group-inner');
  if (inner) inner.inert = !open;
}

// Se pliega sin reconstruir el menú: el acordeón de ves.css anima la apertura.
function vesToggleNavGroup(id) {
  const open = vesNavOpenGroups();
  if (open.has(id)) open.delete(id); else open.add(id);
  try { localStorage.setItem(vesNavStorageKey(), JSON.stringify([...open])); } catch { /* se recuerda solo en esta sesión */ }
  vesSetNavGroupOpen(id, open.has(id));
}

// Abre el grupo de un módulo (pantalla actual, recorrido guiado). No se guarda.
function vesNavReveal(key) {
  const id = VES_NAV_GROUP_OF[key];
  if (!id) return;
  vesNavOpenGroups().add(id);
  vesSetNavGroupOpen(id, true);
}
window.veloNavReveal = vesNavReveal;

function buildSidebar() {
  const sb = document.getElementById('sidebar');
  if (!sb) return;
  sb.className = `sidebar ${sbSm ? 'sm' : ''}`;
  sb.innerHTML = '';

  // Brand
  const bizName = DB?.settings?.biz_name || CFG?.biz || '';
  const techLogo = window._vertical?.product?.logo;
  const brand = h('div', { class: 'sb-brand' },
    techLogo
      ? h('div', { class:'sb-logo' }, h('img', { src:techLogo, alt:verticalProductName(), style:{ width:'100%', height:'100%', borderRadius:'12px', display:'block' } }))
      : h('div', { class: 'sb-logo', html: svg('wrench') }),
    h('div', { style: { display: 'flex', flexDirection: 'column', gap: '1px', overflow: 'hidden' } },
      h('div', { class: 'sb-name' }, verticalProductName()),
      h('div', { class: 'sb-tag', style: { opacity: '.7', fontSize: '10px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } },
        bizName || 'v1.0.0')
    )
  );
  sb.appendChild(brand);

  // Navegación según rol
  const nav = h('div', { class: 'sb-nav' });

  const creditAlerts = getCreditAlerts();
  const alertBadge   = creditAlerts.length;

  const adminNavItems = [
    { key: 'dash',      icon: 'grid',     label: 'Dashboard',   badge: alertBadge > 0 ? alertBadge : null },
    { key: 'pos',       icon: 'monitor',  label: 'Punto de Venta' },
    ...(preventaCanAccess() ? [{ key: 'preventa', icon: 'cash', label: 'Preventa y Despacho', badge: window._preventaPendingCount || null }] : []),
    { sep: 'Gestión' },
    { key: 'inventario',icon: 'box',      label: 'Inventario' },
    ...(window._vertical?.modules?.service_orders ? [{ key:'servicio', icon:'settings', label:'Servicio técnico' }] : []),
    { key: 'compras',   icon: 'truck',    label: 'Compras' },
    { key: 'clientes',  icon: 'users',    label: 'Clientes' },
    ...(_adminPuede('module_crm') ? [{ key: 'crm', icon: 'trend', label: 'CRM Cerebro' }] : []),
    { key: 'ventas',    icon: 'list',     label: 'Ventas' },
    { key: 'devoluciones', icon: 'return', label: 'Devoluciones' },
    ...(_adminPuede('module_vendedores') ? [{ key: 'vendedores', icon: 'users', label: 'Colaboradores' }] : []),
    ...(_adminPuede('module_vendedores') ? [{ key: 'comisiones', icon: 'trend', label: 'Comisiones' }] : []),
    { sep: 'Finanzas' },
    { key: 'caja',      icon: 'cash',     label: 'Caja' },
    ...(_adminPuede('module_gastos') ? [{ key: 'gastos', icon: 'dollar', label: 'Gastos' }] : []),
    ...(_adminPuede('module_vendedores') ? [{ key: 'nomina', icon: 'calendar', label: 'Nómina' }] : []),
    ...(_adminPuede('module_contabilidad') ? [
      { key: 'bancos',       icon: 'bank',    label: 'Bancos y Cuentas' },
      { key: 'contabilidad', icon: 'ledger',  label: 'Contabilidad' },
    ] : []),
    ...(_adminPuede('module_sucursales')    ? [{ key: 'sucursales', icon: 'building', label: 'Sucursales'    }] : []),
    ...((window._vertical?.modules?.vehicles !== false && (_adminPuede('module_vehiculos') || _adminPuede('module_mantenimiento'))) ? [{ key: 'vehiculos', icon: 'car', label: 'Vehículos' }] : []),
    ...(_adminPuede('module_envios')        ? [{ key: 'envios',     icon: 'truck',    label: 'Envíos'        }] : []),
    ...(window._vertical?.id !== 'tech' && _adminPuede('module_conduce') ? [{ key: 'conduce', icon: 'pkg', label: 'Conduces' }] : []),
    { key: 'reportes',  icon: 'chart',    label: 'Reportes' },
    { sep: 'Sistema' },
    { key: 'impresion', icon: 'print', label: 'Centro de impresión' },
    { key: 'configuracion', icon: 'settings', label: 'Configuración' },
    ...(user?.role === 'superadmin'
      ? [{ key: 'auditoria', icon: 'alert',  label: 'Auditoría' },
         { sep: 'Desarrollador' },
         { key: 'superadmin', icon: 'code',  label: 'Panel Dev' }]
      : []),
  ];

  // Verifica si un módulo está activo Y el rol tiene permiso
  function _adminPuede(modKey) {
    return CFG[modKey] === '1' && (CFG[modKey + '_roles'] || 'admin').includes('admin');
  }
  function _cajeroPuede(modKey) {
    const accessKeys = {
      module_gastos:'gastos', module_vendedores:'vendedores', module_envios:'envios',
      module_conduce:'conduce', module_sucursales:'sucursales', module_vehiculos:'vehiculos',
      module_mantenimiento:'mantenimiento', module_preventa:'preventa',
      module_contabilidad:'contabilidad', module_crm:'crm', barcode_enabled:'impresion',
    };
    const accessKey = accessKeys[modKey] || modKey.replace(/^module_/, '');
    return typeof window.veloCanAccessModule === 'function'
      ? window.veloCanAccessModule(accessKey, user)
      : CFG[modKey] === '1' && (CFG[modKey + '_roles'] || 'admin').includes('cajero');
  }

  const cajeroNavItems = [
    ...(window.veloCanAccessModule?.('dash', user) ? [{ key:'dash', icon:'grid', label:'Dashboard' }] : []),
    ...(window.veloCanAccessModule?.('pos', user) !== false ? [{ key: 'pos', icon: 'monitor', label: 'Punto de Venta' }] : []),
    ...(preventaCanAccess() ? [{ key: 'preventa', icon: 'cash', label: 'Preventa y Despacho', badge: window._preventaPendingCount || null }] : []),
    ...(window.veloCanAccessModule?.('inventario', user)
      ? [{ key: 'inventario', icon: 'box', label: 'Inventario' }]
      : []),
    ...(window.veloCanAccessModule?.('servicio', user) ? [{ key:'servicio', icon:'settings', label:'Servicio técnico' }] : []),
    ...(window.veloCanAccessModule?.('compras', user) ? [{ key:'compras', icon:'truck', label:'Compras' }] : []),
    ...(window.veloCanAccessModule?.('clientes', user) !== false ? [{ key:'clientes', icon:'users', label:'Clientes', badge:alertBadge > 0 ? alertBadge : null }] : []),
    ...(window.veloCanAccessModule?.('crm', user) ? [{ key:'crm', icon:'trend', label:'CRM Cerebro' }] : []),
    ...(window.veloCanAccessModule?.('ventas', user) !== false ? [{ key:'ventas', icon:'list', label:'Ventas' }] : []),
    ...(window.veloCanAccessModule?.('devoluciones', user) ? [{ key:'devoluciones', icon:'return', label:'Devoluciones' }] : []),
    ...(window.veloCanAccessModule?.('caja', user) !== false ? [{ key:'caja', icon:'cash', label:'Caja' }] : []),
    ...(_cajeroPuede('module_gastos')     ? [{ key: 'gastos',     icon: 'dollar',  label: 'Gastos' }]      : []),
    ...(_cajeroPuede('module_vendedores') ? [{ key: 'vendedores', icon: 'users',   label: 'Colaboradores' }]   : []),
    ...(window.veloCanAccessModule?.('comisiones', user) ? [{ key:'comisiones', icon:'trend', label:'Comisiones' }] : []),
    ...(window.veloCanAccessModule?.('nomina', user) ? [{ key:'nomina', icon:'calendar', label:'Nómina' }] : []),
    ...(window.veloCanAccessModule?.('bancos', user) ? [{ key:'bancos', icon:'bank', label:'Bancos y Cuentas' }] : []),
    ...(window.veloCanAccessModule?.('contabilidad', user) ? [{ key:'contabilidad', icon:'ledger', label:'Contabilidad' }] : []),
    ...(_cajeroPuede('module_envios')     ? [{ key: 'envios',     icon: 'truck',   label: 'Envíos' }]      : []),
    ...(window._vertical?.id !== 'tech' && _cajeroPuede('module_conduce') ? [{ key: 'conduce', icon: 'pkg', label: 'Conduces' }] : []),
    ...(_cajeroPuede('module_sucursales') ? [{ key: 'sucursales', icon: 'building',label: 'Sucursales' }]  : []),
                    ...((window._vertical?.modules?.vehicles !== false
                        && (_cajeroPuede('module_vehiculos') || _cajeroPuede('module_mantenimiento')))
                        ? [{ key: 'vehiculos', icon: 'car', label: 'Vehículos' }]
                        : []),
    ...(window.veloCanAccessModule?.('impresion', user)
                                          ? [{ key: 'impresion', icon: 'print', label: 'Centro de impresión' }] : []),
    ...(window.veloCanAccessModule?.('reportes', user) ? [{ key:'reportes', icon:'chart', label:'Reportes' }] : []),
  ];

  const items = ['admin','superadmin'].includes(user?.role) ? adminNavItems : cajeroNavItems;
  buildMobileNav(items);

  // Velo Experience (F9): los módulos visibles se agrupan como en Cloud. Las
  // listas de arriba siguen decidiendo quién ve cada uno; aquí solo se acomodan.
  const visible = items.filter(it => it.key && !it.hidden);
  const groups = vesNavGroups(visible);
  // Con pocos módulos (cajero típico) o el menú compacto, los grupos no se pliegan.
  const collapsible = !sbSm && visible.length > 8;
  const openGroups = vesNavOpenGroups();
  groups.forEach(({ group, items: groupItems }) => {
    const open = !collapsible || openGroups.has(group.id);
    const bodyId = `nav-group-${group.id}`;
    const head = collapsible
      ? h('button', {
          type: 'button', class: 'nav-lbl nav-group-head', 'data-group-head': group.id,
          'aria-expanded': String(open), 'aria-controls': bodyId,
          onclick: () => vesToggleNavGroup(group.id)
        }, h('span', null, group.label), h('span', { class: 'nav-chevron', 'aria-hidden': 'true' }))
      : h('span', { class: 'nav-lbl' }, group.label);
    const inner = h('div', { class: 'nav-group-inner' }, groupItems.map(it => h('button', {
      type: 'button',
      class: `nav-item ${page === it.key ? 'on' : ''}`,
      'data-key': it.key,
      'aria-current': page === it.key ? 'page' : null,
      // Menú compacto: solo se ve el ícono; el nombre queda para el lector y al pasar el mouse.
      'aria-label': sbSm ? it.label : null,
      title: sbSm ? it.label : null,
      onclick: () => routeTo(it.key)
    },
      S(it.icon),
      h('span', { class: 'nav-txt' }, it.label),
      ...(it.badge ? [h('span', { class: 'nav-badge' }, it.badge)] : [])
    )));
    inner.inert = !open;
    nav.appendChild(h('div', { class: 'nav-group', 'data-group': group.id, 'data-open': String(open) },
      head,
      h('div', { class: 'nav-group-body', id: bodyId }, inner)
    ));
  });

  sb.appendChild(nav);

  // Footer usuario
  const foot = h('div', { class: 'sb-foot' },
    h('div', { class: 'sb-user' },
      h('div', { class: 'sb-av' }, user?.avatar || 'U'),
      h('div', { class: 'sb-meta' },
        h('div', { class: 'sb-uname' }, user?.name || 'Usuario'),
        h('div', { class: 'sb-urole' }, user?.role || '')
      )
    ),
    h('div', {
      class: 'nav-item logout',
      onclick: doLogout
    },
      S('logout'),
      h('span', { class: 'nav-txt' }, 'Cerrar sesión')
    )
  );
  sb.appendChild(foot);
}

// ── Modo consulta del corte a Cloud ───────────
// El estado lo da la PC donde vive la base (local o el Servidor). Si no
// responde, no se inventa nada: el aviso solo aparece con el estado confirmado.
async function _refreshCutoverBanner() {
  let status = null;
  try { status = (await window.api.cloudCutover?.getStatus())?.data || null; } catch { status = null; }
  window.VeloCutover = status;
  const el = document.getElementById('cutover-banner');
  if (!el) return status;
  el.hidden = !status?.frozen;
  const cloudState = status?.cloud?.state;
  el.textContent = !status?.frozen ? ''
    : ['sending', 'converting', 'activating'].includes(cloudState) ? 'Pasando el negocio a VELO Cloud: Desktop no guarda cambios mientras tanto.'
    : cloudState === 'verify' ? 'Corte a VELO Cloud por comprobar: Desktop no guarda cambios hasta confirmarlo (Configuración → Backups → Pasar a VELO Cloud).'
    : `Modo consulta: este negocio ya opera en VELO Cloud. Desktop no guarda cambios desde el ${new Date(status.frozenAt).toLocaleString('es-DO')}`;
  return status;
}

function buildMobileNav(items) {
  const nav = document.getElementById('mobile-nav');
  if (!nav) return;
  const allowed = items.filter(item => item.key && !item.hidden);
  const routeButton = (item, label) => h('button', {
    type: 'button',
    'data-mobile-route': item.key,
    'aria-current': page === item.key ? 'page' : null,
    onclick: () => routeTo(item.key)
  }, S(item.icon), h('span', null, label),
    item.badge ? h('span', { class: 'nav-badge' }, item.badge) : null);

  const menu = h('div', { id: 'mobile-module-menu', popover: 'auto', class: 'mobile-module-menu' },
    h('h2', null, 'Menú'),
    h('div', { class: 'mobile-module-links' },
      allowed.map(item => routeButton(item, item.label)),
      h('button', { type: 'button', onclick: () => { menu.hidePopover(); doLogout(); } },
        S('logout'), h('span', null, 'Cerrar sesión'))
    )
  );
  const shortcuts = [
    ['dash', 'Inicio'],
    ['inventario', 'Inventario'],
    ['pos', 'Vender'],
    ['clientes', 'Clientes'],
  ].map(([key, label]) => {
    const item = allowed.find(item => item.key === key);
    return item && routeButton(item, label);
  }).filter(Boolean);

  nav.replaceChildren(...shortcuts,
    h('button', { type: 'button', popovertarget: 'mobile-module-menu', class: 'mobile-menu-trigger' },
      S('menu'), h('span', null, 'Más')),
    menu
  );
}

// ══════════════════════════════════════════════
// TOPBAR
// ══════════════════════════════════════════════
function buildTopbar() {
  const tb = document.getElementById('topbar');
  if (!tb) return;
  tb.innerHTML = '';

  const titles = {
    dash:          'Dashboard',
    pos:           'Punto de Venta',
    preventa:      'Preventa y Despacho',
    inventario:    'Inventario',
    servicio:      'Servicio técnico',
    compras:       'Compras',
    clientes:      'Clientes',
    ventas:        'Ventas',
    devoluciones:  'Devoluciones',
    vendedores:    'Colaboradores',
    comisiones:     'Comisiones',
    nomina:        'Nómina',
    caja:          'Caja',
    gastos:        'Gastos y Cuentas por Pagar',
    vehiculos:     'Vehículos y Mantenimiento',
    envios:        'Envíos y Despachos',
    sucursales:    'Sucursales',
    conduce:       'Conduces y Entregas',
    reportes:      'Reportes',
    auditoria:     'Auditoría del Sistema',
    configuracion: 'Configuración',
    impresion:     'Centro de impresión',
    etiquetas:     'Etiquetas de Código de Barras',
    bancos:        'Bancos y Cuentas Financieras',
    contabilidad:  'Contabilidad',
    superadmin:    'Panel de Desarrollador',
  };

  // ── Izquierda: toggle + título ───────────────
  const left = h('div', { class: 'tb-left' });
  left.appendChild(h('button', {
    class: 'tb-toggle',
    'aria-label': sbSm ? 'Expandir menú lateral' : 'Contraer menú lateral',
    'aria-expanded': String(!sbSm),
    'aria-controls': 'sidebar',
    onclick: () => { sbSm = !sbSm; buildSidebar(); buildTopbar(); },
    html: svg('menu')
  }));
  // Velo Experience (F9): el grupo del menú encima del título, como en Cloud.
  const crumb = vesNavGroupLabel(page);
  left.appendChild(h('div', { class: 'tb-heading' },
    crumb ? h('nav', { class: 'ves-crumbs', 'aria-label': 'Ubicación' }, h('span', null, crumb)) : null,
    h('span', { class: 'tb-title' }, titles[page] || 'Velo POS')
  ));

  // ── Centro: reloj digital + banner de tasas ──
  // El .tb-clock trae flex:1 del CSS (era el centro elástico del topbar);
  // aquí el elástico pasa a ser centerWrap y el reloj vuelve a tamaño natural.
  const clockWrap = h('div', { class: 'tb-clock', id: 'tb-clock-wrap', style: { flex: '0 0 auto' } });
  const clockTime = h('div', { class: 'tb-clock-time', id: 'tb-clock-time' });
  const clockDate = h('div', { class: 'tb-clock-date', id: 'tb-clock-date' });
  clockWrap.appendChild(clockTime);
  clockWrap.appendChild(clockDate);

  // Banner multifuncional: tasa del dólar (Banreservas) + combustible a elegir,
  // con flechas de variación vs el valor anterior (▲ verde subió · ▼ roja bajó)
  const ratesWrap = h('div', {
    id: 'tb-rates',
    style: { display: 'flex', alignItems: 'center', gap: '8px' }
  });
  const centerWrap = h('div', {
    id: 'tb-center',
    style: { display: 'flex', alignItems: 'center', gap: '16px', justifyContent: 'safe center', flex: '1', minWidth: '0' }
  });
  centerWrap.appendChild(clockWrap);
  centerWrap.appendChild(ratesWrap);

  // ── Derecha: pills + bell ────────────────────
  const right = h('div', { class: 'tb-right' });

  if (CFG.activeBusinessId) {
    right.appendChild(h('div', {
      class: 'pill',
      title: `Negocio activo: ${CFG.activeBusinessName || CFG.biz}`,
      style: { maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
    }, `Negocio: ${CFG.activeBusinessName || CFG.biz}`));
  }

  const otherOpenCashSessions = (DB.caja || []).filter(session =>
    session.status === 'open' && Number(session.id) !== Number(cajaSession?.id)
  );
  const cashPill = cajaOpen
    ? {
        className: 'open',
        html: `${svg('check')} Caja<span class="tb-pill-detail"> Abierta</span>`,
        title: otherOpenCashSessions.length
          ? `Caja abierta en esta terminal y ${otherOpenCashSessions.length} en otra terminal`
          : 'Caja abierta en esta terminal',
      }
    : otherOpenCashSessions.length
      ? {
          className: 'other-open',
          html: `${svg('warn')} ${otherOpenCashSessions.length === 1 ? 'Otra caja abierta' : `${otherOpenCashSessions.length} cajas abiertas`}`,
          title: 'Esta terminal está cerrada, pero existe una caja abierta en otra terminal',
        }
      : {
          className: 'closed',
          html: `${svg('xmark')} Caja<span class="tb-pill-detail"> Cerrada</span>`,
          title: 'No hay caja abierta en esta terminal',
        };
  right.appendChild(h('div', {
    class: `pill ${cashPill.className}`,
    title: cashPill.title,
    html: cashPill.html,
  }));

  // ── Acciones rápidas globales ────────────────
  right.appendChild(h('button', {
    class: 'ib ux-top-action',
    'aria-label': 'Crear rápidamente',
    title: 'Crear rápidamente (⌘J / Ctrl+J)',
    onclick: () => window.experienceOpenQuickActions?.(),
    html: svg('plus')
  }));

  // ── Buscador global ⌘K ─────────────────────
  right.appendChild(h('button', {
    class: 'btn btn-ghost',
    'aria-label': 'Buscar en todo el sistema',
    title: 'Búsqueda global (⌘K / Ctrl+K)',
    style: { fontSize: '12px', padding: '5px 10px', gap: '5px',
             border: '1px solid var(--line)', borderRadius: '8px' },
    onclick: _openGSearch,
    html: `${svg('search')} <span class="tb-search-hint" style="font-size:11px;color:var(--muted)">⌘K</span>`
  }));

  right.appendChild(h('button', {
    class: 'ib ux-command-trigger',
    'aria-label': 'Abrir centro de mando',
    title: 'Centro de mando (⌘⇧P / Ctrl+Shift+P)',
    onclick: () => window.experienceOpenCommandCenter?.(),
    html: svg('chart')
  }));

  right.appendChild(h('button', {
    class: 'ib ux-recovery-trigger',
    'data-ux-recovery': '',
    'aria-label': 'Recuperación de operaciones',
    title: 'Recuperación de operaciones',
    onclick: () => window.experienceOpenRecovery?.(),
    html: svg('refresh')
  }));

  const alerts = getCreditAlerts();
  const experienceAlerts = window.VeloExperience?.notificationCount?.() || alerts.length;
  const bell = h('button', {
    class: 'ib', title: 'Centro de notificaciones',
    'aria-label': 'Abrir centro de notificaciones',
    onclick: () => window.experienceOpenNotifications?.()
  },
    h('div', { html: svg('bell') })
  );
  if (experienceAlerts) bell.appendChild(h('span', { class: 'ib-badge' }, experienceAlerts > 99 ? '99+' : String(experienceAlerts)));
  right.appendChild(bell);

  right.appendChild(h('button', {
    class: 'ib', title: 'Apariencia y densidad',
    'aria-label': 'Cambiar apariencia y densidad',
    onclick: () => window.experienceOpenAppearance?.(),
    html: svg('half')
  }));

  right.appendChild(h('button', {
    class: 'ib ux-guide-trigger', title: 'Guía y recorridos',
    'aria-label': 'Abrir guía y recorridos',
    onclick: () => window.experienceOpenGuide?.(),
    html: svg('help')
  }));

  tb.appendChild(left);
  tb.appendChild(centerWrap);
  tb.appendChild(right);
  window.VeloExperience?.refreshShell?.();

  // Iniciar/reiniciar el ticker del reloj y el banner de tasas
  _startTopbarClock();
  _startTopbarRates();
  fitTopbar();
}

// La barra superior se mide sola y se compacta por pasos hasta caber, sin
// ocultar nunca un indicador. Un corte fijo por ancho no sirve: cada negocio
// elige cuántos combustibles mostrar, puede sumar la etiqueta de su empresa, y
// sin internet Windows cae a su fuente del sistema, que tiene otros anchos.
// Por eso se compara lo que realmente se pintó contra el espacio disponible.
const TOPBAR_FIT_LEVELS = 5;
function fitTopbar() {
  const bar = document.getElementById('topbar');
  const center = document.getElementById('tb-center');
  if (!bar || !center) return;
  for (let level = 1; level <= TOPBAR_FIT_LEVELS; level += 1) bar.classList.remove(`tb-fit-${level}`);
  const overflows = () => center.scrollWidth > center.clientWidth + 1;
  for (let level = 1; level <= TOPBAR_FIT_LEVELS && overflows(); level += 1) {
    bar.classList.add(`tb-fit-${level}`);
  }
}

let _topbarFitFrame = 0;
function scheduleTopbarFit() {
  if (_topbarFitFrame) cancelAnimationFrame(_topbarFitFrame);
  _topbarFitFrame = requestAnimationFrame(() => { _topbarFitFrame = 0; fitTopbar(); });
}
window.addEventListener('resize', scheduleTopbarFit);
// Al terminar de cargar la fuente cambian los anchos: se vuelve a medir.
try {
  document.fonts?.ready?.then(scheduleTopbarFit);
  document.fonts?.addEventListener?.('loadingdone', scheduleTopbarFit);
} catch {}

// ── Banner de tasas del topbar ────────────────
// Dólar Banreservas (compra/venta) + un combustible a elegir (clic para
// cambiar), ambos con flecha de variación respecto al valor anterior:
// subió → ▲ verde +X · bajó → ▼ roja −X. Datos vía IPC (caché en main).
let _ratesData = null;
let _ratesTs   = 0;
let _ratesInterval = null;
const _RATES_TTL = 30 * 60 * 1000; // refresco cada 30 min

const _BANNER_FUELS = ['premium', 'regular', 'diesel', 'gasoil_regular', 'glp', 'gnv', 'kerosene'];
const _BANNER_FUEL_LABEL = {
  premium: 'G. Premium', regular: 'G. Regular', diesel: 'Gasoil Ópt.',
  gasoil_regular: 'Gasoil Reg.', glp: 'GLP', gnv: 'GNV', kerosene: 'Kerosene',
};

function _bannerArrow(delta) {
  if (!delta) return '';
  const up  = delta > 0;
  const val = Math.abs(delta).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return up
    ? `<span style="color:var(--green,#00c07a);font-weight:700;font-size:10px"> ▲ +${val}</span>`
    : `<span style="color:var(--red,#ef4444);font-weight:700;font-size:10px"> ▼ -${val}</span>`;
}

function _bannerNum(v) {
  return Number(v || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function _renderTopbarRates() {
  const wrap = document.getElementById('tb-rates');
  if (!wrap) return;
  const d = _ratesData;
  if (!d) { wrap.innerHTML = ''; return; }

  // El estilo vive en CSS (.tb-rate-chip) para que la barra pueda compactarlo
  // por pasos cuando no cabe. Ningún indicador se oculta.
  const parts = [];

  // ── Dólar Banreservas: compra y venta, cada una con su flecha ──
  if (d.usd?.compra && d.usd?.venta) {
    parts.push(`
      <div class="tb-rate-chip" title="Tasa del dólar — Banreservas (${d.usd.source})">
        <div class="tb-rate-label">💵 US$ BANRESERVAS</div>
        <div class="tb-rate-value">
          <span class="tb-rate-pair"><b>C:</b> ${_bannerNum(d.usd.compra.value)}${_bannerArrow(d.usd.compra.delta)}</span><span
            class="tb-rate-dot"> · </span><span class="tb-rate-pair"><b>V:</b> ${_bannerNum(d.usd.venta.value)}${_bannerArrow(d.usd.venta.delta)}</span>
        </div>
      </div>`);
  }

  // ── Combustibles a mostrar ──
  // Fuente: setting banner_fuels (JSON array), configurable desde Configuración
  // → un chip por combustible seleccionado, mostrados lado a lado. Si no hay
  // configuración todavía, se cae al modo legacy: un solo chip (localStorage,
  // clic para rotar). Se filtra a los que realmente traen precio.
  const grades = _bannerSelectedFuels().filter(g => d.fuel?.[g]);
  const legacyMode = grades.length === 0;
  let showGrades = grades;
  if (legacyMode) {
    let g = localStorage.getItem('vp_banner_fuel') || 'premium';
    if (!d.fuel?.[g]) g = _BANNER_FUELS.find(x => d.fuel?.[x]) || null;
    showGrades = g ? [g] : [];
  }

  showGrades.forEach((grade, i) => {
    const f = d.fuel[grade];
    if (!f) return;
    const clickable = legacyMode; // en modo legacy el chip rota; configurado no
    parts.push(`
      <div ${clickable ? 'id="tb-rate-fuel"' : `data-fuel-chip="${grade}"`} class="tb-rate-chip" style="${clickable ? 'cursor:pointer' : ''}" title="${clickable ? 'Clic para cambiar de combustible · ' : ''}RD$/galón">
        <div class="tb-rate-label">⛽ ${_BANNER_FUEL_LABEL[grade] || grade}</div>
        <div class="tb-rate-value"><b>RD$${_bannerNum(f.value)}</b>${_bannerArrow(f.delta)}</div>
      </div>`);
  });

  wrap.innerHTML = parts.join('');
  // Los indicadores llegan después de construir la barra: se vuelve a medir.
  fitTopbar();

  // Modo legacy: clic en el chip único → rotar al siguiente disponible
  document.getElementById('tb-rate-fuel')?.addEventListener('click', () => {
    const avail = _BANNER_FUELS.filter(g => _ratesData?.fuel?.[g]);
    if (!avail.length) return;
    const cur = localStorage.getItem('vp_banner_fuel') || 'premium';
    const next = avail[(avail.indexOf(cur) + 1) % avail.length];
    localStorage.setItem('vp_banner_fuel', next);
    _renderTopbarRates();
  });
}

// Combustibles elegidos para el banner (desde el setting banner_fuels). Devuelve
// [] si no hay configuración → el render usa el modo legacy de un solo chip.
function _bannerSelectedFuels() {
  try {
    const raw = (typeof CFG !== 'undefined' && CFG.banner_fuels) || '';
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter(g => _BANNER_FUELS.includes(g)) : [];
  } catch { return []; }
}

async function _fetchTopbarRates() {
  if (!window.api?.banner?.getRates) return;
  try {
    const res = await window.api.banner.getRates();
    if (res?.ok && res.data) { _ratesData = res.data; _ratesTs = Date.now(); }
  } catch { /* sin internet: se mantiene el último valor */ }
  _renderTopbarRates();
}

function _startTopbarRates() {
  // Pintar de inmediato con lo cacheado; refetch solo si está viejo
  _renderTopbarRates();
  if (!_ratesData || (Date.now() - _ratesTs) > _RATES_TTL) _fetchTopbarRates();
  if (_ratesInterval) clearInterval(_ratesInterval);
  _ratesInterval = setInterval(_fetchTopbarRates, _RATES_TTL);
}

// ── Reloj del topbar ──────────────────────────
// Un solo intervalo global que actualiza solo el texto, sin reconstruir el DOM
let _clockInterval = null;

function _startTopbarClock() {
  // Limpiar intervalo anterior si existía
  if (_clockInterval) clearInterval(_clockInterval);

  function _tick() {
    const timeEl = document.getElementById('tb-clock-time');
    const dateEl = document.getElementById('tb-clock-date');
    if (!timeEl || !dateEl) { clearInterval(_clockInterval); return; }

    const now  = new Date();
    const h24  = now.getHours();
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12  = h24 % 12 || 12;
    const hh   = String(h12).padStart(2, '0');
    const mm   = String(now.getMinutes()).padStart(2, '0');
    const ss   = String(now.getSeconds()).padStart(2, '0');
    const dias = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
    const meses= ['Ene','Feb','Mar','Abr','May','Jun',
                  'Jul','Ago','Sep','Oct','Nov','Dic'];
    const dia  = dias[now.getDay()];
    const d    = now.getDate();
    const mes  = meses[now.getMonth()];

    timeEl.innerHTML =
      `${hh}<span class="tb-clock-sep">:</span>${mm}` +
      `<span class="tb-clock-sep tb-clock-sep-sec">:</span>` +
      `<span class="tb-clock-sec">${ss}</span>` +
      `<span class="tb-clock-ampm">${ampm}</span>`;
    dateEl.textContent = `${dia} ${d} ${mes}`;
  }

  _tick(); // inmediato para evitar el primer segundo en blanco
  _clockInterval = setInterval(_tick, 1000);
}

// ── Reloj del login ───────────────────────────
let _loginClockInterval = null;

function _startLoginClock() {
  if (_loginClockInterval) clearInterval(_loginClockInterval);

  function _tick() {
    const timeEl = document.getElementById('login-clock-time');
    const dateEl = document.getElementById('login-clock-date');
    if (!timeEl || !dateEl) { clearInterval(_loginClockInterval); return; }

    const now  = new Date();
    const h24  = now.getHours();
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12  = h24 % 12 || 12;
    const hh   = String(h12).padStart(2, '0');
    const mm   = String(now.getMinutes()).padStart(2, '0');
    const ss   = String(now.getSeconds()).padStart(2, '0');
    const dias = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
    const meses= ['Enero','Febrero','Marzo','Abril','Mayo','Junio',
                  'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

    timeEl.innerHTML =
      `${hh}<span class="lc-sep">:</span>${mm}` +
      `<span class="lc-sep">:</span>` +
      `<span class="lc-sec">${ss}</span>` +
      `<span class="lc-ampm">${ampm}</span>`;
    dateEl.textContent =
      `${dias[now.getDay()]}, ${now.getDate()} de ${meses[now.getMonth()]} ${now.getFullYear()}`;
  }

  _tick();
  _loginClockInterval = setInterval(_tick, 1000);
}

// ══════════════════════════════════════════════
// FLUIDEZ: swap de vista sin pestañeo (Q1)
// ══════════════════════════════════════════════
// Renderiza el contenido nuevo en un contenedor TEMPORAL fuera de pantalla (pero
// dentro del documento, para que getElementById de los sub-renders siga funcionando),
// y hace un SWAP ATÓMICO al final. El usuario ve el contenido anterior hasta que el
// nuevo está listo → sin destello en blanco durante la carga async.
// `buildFn(tmp)` debe rellenar `tmp` (async). Los listeners y nodos se preservan.
async function _swapView(body, buildFn) {
  if (!body) return;
  const tmp = document.createElement('div');
  tmp.style.cssText = `position:absolute;left:-99999px;top:0;width:${body.clientWidth || body.offsetWidth || 900}px`;
  document.body.appendChild(tmp);
  try {
    await buildFn(tmp);
    body.replaceChildren(...Array.from(tmp.childNodes));
  } catch (e) {
    console.error('[swapView]', e);
    // Fallback: si algo falla, renderizar directo (comportamiento anterior).
    body.innerHTML = '';
    try { await buildFn(body); } catch (_) {}
  } finally {
    tmp.remove();
  }
}

// ══════════════════════════════════════════════
// ROUTER
// ══════════════════════════════════════════════
function routeTo(p) {
  // Limpiar auto-refresh si salimos del dashboard
  if (p !== 'dash' && window._dashRefreshInterval) {
    clearInterval(window._dashRefreshInterval);
    window._dashRefreshInterval = null;
  }
  if (p !== 'preventa' && window._preventaRefreshTimer) {
    clearInterval(window._preventaRefreshTimer);
    window._preventaRefreshTimer = null;
  }
  // Bloquear navegación si hay cambio de contraseña obligatorio pendiente
  if (window._pwdChangeRequired && p !== 'configuracion') {
    toast('Debes cambiar tu contraseña antes de continuar', 'w');
    renderCambioContrasenaObligatorio();
    return;
  }
  if (p === 'preventa' && !preventaCanAccess()) {
    p = user?.role === 'cajero' ? 'pos' : 'dash';
  }
  if (p === 'conduce' && window._vertical?.id === 'tech') {
    p = user?.role === 'cajero' ? 'pos' : 'dash';
  }
  if (p === 'impresion' && page !== 'impresion' && ['admin','superadmin'].includes(user?.role)) {
    if (!window._pcPreserveTabOnce) _pcActiveTab = 'devices';
    window._pcPreserveTabOnce = false;
  }
  page = p;

  // Admin: rutas base + módulos opcionales con permiso admin
  if (user?.role === 'admin') {
    const baseAdmin = ['dash','pos','inventario','compras','clientes','ventas','devoluciones','caja','reportes','configuracion','impresion'];
    const modRoutesAdmin = {
      crm:          ['module_crm'],
      gastos:       ['module_gastos'],
      bancos:       ['module_contabilidad'],
      contabilidad: ['module_contabilidad'],
      sucursales:   ['module_sucursales'],
      vehiculos:    ['module_vehiculos', 'module_mantenimiento'],
      envios:       ['module_envios'],
      conduce:      ['module_conduce'],
      etiquetas:    ['barcode_enabled'],
      vendedores:   ['module_vendedores'],
      comisiones:    ['module_vendedores'],
      nomina:       ['module_vendedores'],
      preventa:     ['module_preventa'],
    };
    const allowedAdmin = [...baseAdmin];
    Object.entries(modRoutesAdmin).forEach(([route, keys]) => {
      const active  = keys.some(k => CFG[k] === '1' || (k === 'barcode_enabled' && window._bcEnabled));
      const permit  = keys.some(k => (CFG[k + '_roles'] || 'admin').includes('admin'));
      if (active && permit) allowedAdmin.push(route);
    });
    // VELO TECH: el menú del administrador muestra Servicio técnico cuando el
    // producto tiene órdenes de servicio; la ruta debe permitir lo mismo.
    if (window._vertical?.modules?.service_orders) allowedAdmin.push('servicio');
    if (!allowedAdmin.includes(p)) { page = 'dash'; }
  }

  // Cajero: rutas base + módulos con permiso cajero
  if (user?.role === 'cajero') {
    const allowed = [...new Set((window.VELO_MODULE_CATALOG || [])
      .filter(def => def.route && window.veloCanAccessModule?.(def.key, user))
      .map(def => def.route))];
    if (!allowed.includes(p)) page = window.veloFirstAccessibleRoute?.(user) || 'sin-acceso';
  }

  // Actualizar solo el item activo sin reconstruir todo el sidebar
  document.querySelectorAll('.nav-item').forEach(ni => {
    ni.classList.remove('on');
    ni.removeAttribute('aria-current');
    if (ni.dataset.key === page) { ni.classList.add('on'); ni.setAttribute('aria-current', 'page'); }
  });
  // El grupo de la pantalla actual se abre solo (p. ej. al llegar por ⌘K).
  vesNavReveal(page);
  const mobileNav = document.getElementById('mobile-nav');
  mobileNav?.querySelector('#mobile-module-menu:popover-open')?.hidePopover();
  mobileNav?.querySelectorAll('[data-mobile-route]').forEach(button => {
    if (button.dataset.mobileRoute === page) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  buildTopbar();

  const el = document.getElementById('page');
  if (!el) return;
  // La ruta queda expuesta como clase y atributo semántico. El sistema visual
  // usa este contrato para dar identidad a cada módulo sin acoplar estilos a
  // su lógica interna ni depender de selectores frágiles por posición.
  el.className = `page fi module-page module-${page}`;
  el.dataset.module = page;
  // Reset estilos inline que el POS establece (padding:0, overflow:hidden)
  // Sin esto, todos los módulos que vienen después del POS pierden su padding
  el.style.cssText = '';

  // Los abonos solo se recargan para las pantallas que los muestran. Si
  // quedaron pendientes mientras el usuario estaba en otro módulo, se recuperan
  // aquí y la pantalla se vuelve a pintar con el dato ya fresco.
  if (typeof ensurePaymentsFresh === 'function' &&
      ['ventas', 'clientes', 'caja'].includes(page)) {
    const routedPage = page;
    ensurePaymentsFresh().then(() => {
      if (page !== routedPage) return;
      const target = document.getElementById('page');
      if (!target) return;
      if (routedPage === 'ventas' && typeof renderVentasTable === 'function') renderVentasTable();
      else if (routedPage === 'clientes' && typeof renderCliTable === 'function') renderCliTable();
      else if (routedPage === 'caja' && typeof renderCaja === 'function') veloRepaint(() => renderCaja(target));
    }).catch(() => {});
  }

  switch (page) {
    case 'dash':         renderDash(el);          break;
    case 'pos':          renderPOS(el);            break;
    case 'preventa':     renderPreventa(el);       break;
    case 'inventario':   renderInventario(el);     break;
    case 'servicio':     renderServicio(el);       break;
    case 'compras':      renderCompras(el);         break;
    case 'clientes':     renderClientes(el);       break;
    case 'crm':          renderCRM(el);            break;
    case 'ventas':       renderVentas(el);         break;
    case 'devoluciones': renderDevoluciones(el);   break;
    case 'vendedores':   renderVendedores(el);     break;
    case 'comisiones':    renderComisiones(el);     break;
    case 'nomina':       renderNomina(el);         break;
    case 'caja':         cajaInvalidateSessionSales(); renderCaja(el); break;
    case 'reportes':     renderReportes(el);       break;
    case 'auditoria':
      if (user?.role !== 'superadmin') { renderDash(el); break; }
      renderAuditoria(el); break;
    case 'gastos':       renderGastos(el);         break;
    case 'bancos':       renderBancos(el);         break;
    case 'contabilidad': renderContabilidad(el);   break;
    case 'vehiculos':    renderVehiculos(el);      break;
    case 'envios':       renderEnvios(el);         break;
    case 'conduce':      renderConduce(el);        break;
    case 'sucursales':   renderSucursales(el);     break;
    case 'configuracion':renderConfiguracion(el);  break;
    case 'impresion':    renderPrintingCenter(el); break;
    case 'etiquetas':
      if (!window._bcEnabled && user?.role !== 'superadmin') { renderDash(el); break; }
      _pcActiveTab = 'labels';
      renderPrintingCenter(el); break;
    case 'superadmin':   renderSuperAdmin(el);     break;
    case 'sin-acceso':
      el.innerHTML = `<div class="card" style="max-width:620px;margin:60px auto;text-align:center;padding:36px">
        <div style="font-size:32px;margin-bottom:12px">🔒</div>
        <div class="sec-title" style="margin-bottom:8px">Sin módulos asignados</div>
        <div class="sec-sub">Solicita al superadministrador que configure tus accesos desde Módulos del sistema.</div>
      </div>`;
      break;
    default:             renderDash(el);
  }
  // Los módulos asíncronos se observan automáticamente; este pase cubre las
  // vistas sincrónicas y habilita orden/columnas desde el primer fotograma.
  requestAnimationFrame(() => window.VeloExperience?.enhancePage?.(el));
  window.VeloExperience?.onRoute?.(page);
}

// ══════════════════════════════════════════════
// LOGOUT
// ══════════════════════════════════════════════
async function doLogout() {
  // Después del horario configurado, cerrar sesión también sería una vía para
  // abandonar una caja abierta. Se valida en vivo antes de limpiar la sesión.
  try {
    if (await _cashCloseExitBlocked({ show: true })) return;
  } catch (error) {
    toast(error?.message || 'No se pudo verificar el estado de la caja', 'e');
    return;
  }
  if (window._preventaBadgeTimer) {
    clearInterval(window._preventaBadgeTimer);
    window._preventaBadgeTimer = null;
  }
  // Limpiar auto-refresh del dashboard
  if (window._dashRefreshInterval) {
    clearInterval(window._dashRefreshInterval);
    window._dashRefreshInterval = null;
  }
  _stopSessionHeartbeat();
  _stopCashCloseMonitor();
  if (user) {
    try {
      await window.api.auth.logout({ userId: user.id, userName: user.name, terminalId: _sessionTerminalId() });
    } catch {}
  }
  user = null;
  window._currentUser = null;
  page = 'dash';
  resetInvoices();
  sessionStorage.removeItem('vp_user');

  await loadAppData();
  renderLogin();
}

// ══════════════════════════════════════════════
// MODAL HELPERS (usados por todos los módulos)
// ══════════════════════════════════════════════
const _modalStack = [];

function openModal(html, cls = '', { replace = false } = {}) {
  const current = document.getElementById('modal-ov');
  if (current) {
    const currentText = String(current.textContent || '').trim();
    const transient = /(?:cargando|preparando|procesando|consultando)(?:\s|…|\.)/i.test(currentText)
      || Boolean(current.querySelector('[aria-busy="true"]'));
    current.remove();
    current.removeAttribute('id');
    if (!replace && !transient) {
      _modalStack.push(current);
      // Evita conservar una cadena ilimitada de pantallas en sesiones largas.
      if (_modalStack.length > 8) _modalStack.shift()?.remove();
    }
  }
  const ov = h('div', { class: 'ov', id: 'modal-ov',
    // Click en el backdrop: solo cierra si el modal está LIMPIO. Si el usuario
    // ya escribió/cambió algo, NO se cierra (protege su trabajo) y hace un shake.
    onclick: e => {
      if (e.target !== ov) return;
      if (_formIsDirty(ov._snap)) { _shakeEl(m); return; }
      closeModal();
    }
  });
  const m = h('div', {
    class: `modal ${cls}`,
    style: { maxHeight: 'calc(100vh - 60px)', overflowY: 'auto' },
    html
  });
  ov.appendChild(m);
  document.body.appendChild(ov);

  // Los modales abiertos desde otro modal reciben navegación real hacia atrás.
  // Se conserva el DOM anterior (incluidos campos y listeners), no se reconstruye
  // desde datos ni se ejecutan consultas otra vez.
  if (_modalStack.length) {
    let foot = m.querySelector('.modal-foot');
    const alreadyHasBack = [...m.querySelectorAll('button')].some(button =>
      /(?:atr[aá]s|volver)/i.test(button.textContent || '')
    );
    if (!alreadyHasBack) {
      if (!foot) {
        foot = h('div', { class: 'modal-foot' });
        m.appendChild(foot);
      }
      const back = h('button', {
        class: 'btn btn-dark',
        type: 'button',
        html: '← Atrás',
        onclick: () => modalBack(),
      });
      foot.prepend(back);
    }
  }
  _bindModalSafeActions(m);
  // Snapshot del estado inicial de los campos para detectar cambios ("sucio").
  ov._snap = _snapshotForm(m);
}

function closeModal() {
  document.getElementById('modal-ov')?.remove();
  while (_modalStack.length) _modalStack.pop()?.remove();
}

function modalBack(force = false) {
  const current = document.getElementById('modal-ov');
  if (!current || !_modalStack.length) return false;
  if (!force && _formIsDirty(current._snap)) {
    _shakeEl(current.querySelector('.modal'));
    return null;
  }
  current.remove();
  const previous = _modalStack.pop();
  previous.id = 'modal-ov';
  document.body.appendChild(previous);
  requestAnimationFrame(() => previous.querySelector('input:not([type="hidden"]),select,button')?.focus());
  return true;
}

// Reemplazo de prompt(): Electron NO implementa window.prompt (lanza error y el
// flujo muere en silencio). Modal propio → Promise<string|null> (null = canceló).
// Overlay independiente de openModal para poder pedir texto encima de un modal.
function askText(message, { title = 'Confirmar', defaultValue = '', placeholder = '' } = {}) {
  return new Promise((resolve) => {
    let ov;
    let stopWinFocus = () => {};
    const done = (val) => { stopWinFocus(); ov.remove(); resolve(val); };
    const input = h('input', { class: 'inp', value: defaultValue, placeholder,
      style: { width: '100%', marginTop: '12px' } });
    ov = h('div', {
      style: { position: 'fixed', inset: '0', background: 'rgba(0,0,0,.55)', zIndex: '10000',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' },
      onclick: (e) => { if (e.target === ov) done(null); } },
      h('div', { style: { maxWidth: '420px', width: '100%', background: 'var(--surface,#fff)',
        border: '1px solid var(--line2,#e5e7eb)', borderRadius: '14px', padding: '22px' } },
        h('div', { style: { fontSize: '15px', fontWeight: '700', marginBottom: '6px' } }, title),
        h('div', { style: { fontSize: '12.5px', color: 'var(--muted2,#6b7280)', whiteSpace: 'pre-line' } }, message),
        input,
        h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '14px' } },
          h('button', { class: 'btn-ghost', onclick: () => done(null) }, 'Cancelar'),
          h('button', { class: 'btn', onclick: () => done(input.value) }, 'Aceptar'))));
    document.body.appendChild(ov);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done(input.value);
      if (e.key === 'Escape') done(null);
    });
    // Foco robusto: si este modal se abre justo después de un diálogo nativo
    // (confirm/alert), la ventana recupera el foco de forma asíncrona y un solo
    // `focus()` temprano se pierde —el usuario tenía que hacer clic fuera y
    // volver para poder escribir—. Reintentamos en varios cuadros y, sobre todo,
    // volvemos a enfocar cuando la ventana recupera el foco.
    const focusInput = () => {
      if (!ov.isConnected) return;
      try { input.focus(); input.select?.(); } catch {}
    };
    requestAnimationFrame(focusInput);
    setTimeout(focusInput, 30);
    setTimeout(focusInput, 120);
    const onWinFocus = () => { focusInput(); window.removeEventListener('focus', onWinFocus); };
    window.addEventListener('focus', onWinFocus);
    stopWinFocus = () => window.removeEventListener('focus', onWinFocus);
  });
}

// ══════════════════════════════════════════════
// LÓGICA DE MODALES "SUCIOS" (protección de datos sin guardar)
// Genérico: sirve tanto para openModal como para overlays propios (envíos).
// ══════════════════════════════════════════════
function _fieldSig(el) {
  return (el.type === 'checkbox' || el.type === 'radio') ? (el.checked ? '1' : '0') : (el.value ?? '');
}

// Captura el valor inicial de todos los campos editables del modal.
function _snapshotForm(root) {
  const map = new Map();
  if (!root) return map;
  root.querySelectorAll('input, textarea, select').forEach(el => {
    if (el.type === 'hidden' || el.disabled || el.readOnly) return;
    map.set(el, _fieldSig(el));
  });
  return map;
}

// ¿Algún campo cambió respecto al snapshot inicial? ("algo escrito, aunque sea una letra")
function _formIsDirty(snapshot) {
  if (!snapshot || !snapshot.size) return false;
  for (const [el, sig] of snapshot) {
    if (!document.body.contains(el)) continue;  // campo removido dinámicamente
    if (_fieldSig(el) !== sig) return true;
  }
  return false;
}

// Sacudida sutil para dar feedback cuando se ignora un click fuera con datos.
function _shakeEl(el) {
  try {
    el.animate(
      [{ transform:'translateX(0)' }, { transform:'translateX(-6px)' }, { transform:'translateX(6px)' },
       { transform:'translateX(-4px)' }, { transform:'translateX(4px)' }, { transform:'translateX(0)' }],
      { duration: 250, easing: 'ease-in-out' }
    );
  } catch {}
}

// Confirmación "¿Descartar cambios?" que se dibuja ENCIMA sin destruir el modal
// actual (openModal sí destruiría el modal, perdiendo lo escrito). Devuelve Promise<bool>.
function _confirmDiscard() {
  return new Promise(resolve => {
    const ov = h('div', { class: 'ov', style: { zIndex: '10001' },
      onclick: e => { if (e.target === ov) { ov.remove(); resolve(false); } } });
    const box = h('div', { class: 'modal', style: { maxWidth: '380px' }, html: `
      <div class="modal-title">¿Descartar cambios?</div>
      <div class="modal-sub">Tienes información sin guardar en este formulario. Si cierras, se perderá.</div>
      <div class="modal-foot">
        <button class="btn btn-out" id="_dc-no">Seguir editando</button>
        <button class="btn btn-red" id="_dc-yes">Descartar y cerrar</button>
      </div>` });
    ov.appendChild(box);
    document.body.appendChild(ov);
    box.querySelector('#_dc-no') .addEventListener('click', () => { ov.remove(); resolve(false); });
    box.querySelector('#_dc-yes').addEventListener('click', () => { ov.remove(); resolve(true);  });
  });
}

// Cierre solicitado por el usuario (botón Cancelar): si hay cambios, pregunta.
async function _requestCloseModal() {
  const ov = document.getElementById('modal-ov');
  if (ov && _formIsDirty(ov._snap)) {
    const ok = await _confirmDiscard();
    if (!ok) return;   // "Seguir editando" → no cerrar
  }
  closeModal();
}

function _bindModalSafeActions(root) {
  if (!root) return;

  const bind = (el, handler) => {
    el.removeAttribute('onclick');
    el.addEventListener('click', async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      try { await handler(ev); }
      catch (e) { toast(e?.message || 'No se pudo completar la acción', 'err'); }
    });
  };

  root.querySelectorAll('[onclick]').forEach(el => {
    const raw = (el.getAttribute('onclick') || '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/;+$/, '');

    if (raw === 'closeModal()') {
      // Botón Cancelar: pasa por el cierre inteligente (pregunta si hay cambios).
      bind(el, () => _requestCloseModal());
      return;
    }

    if (raw === 'closeModal();delete window._convEstado;delete window._convSale') {
      bind(el, () => {
        closeModal();
        delete window._convEstado;
        delete window._convSale;
      });
      return;
    }

    const fallback = raw.match(/^closeModal\(\);window\._fallbackResolve\((true|false)\)$/);
    if (fallback) {
      bind(el, () => {
        closeModal();
        if (typeof window._fallbackResolve === 'function') {
          window._fallbackResolve(fallback[1] === 'true');
          delete window._fallbackResolve;
        }
      });
      return;
    }

    const cancelarOrdenMatch = raw.match(/^cancelarOrden\((\d+)\)$/);
    if (cancelarOrdenMatch && typeof window.cancelarOrden === 'function') {
      bind(el, () => window.cancelarOrden(Number(cancelarOrdenMatch[1])));
      return;
    }

    const recibirOrdenMatch = raw.match(/^closeModal\(\);recibirOrden\((\d+)\)$/);
    if (recibirOrdenMatch && typeof window.recibirOrden === 'function') {
      bind(el, () => {
        closeModal();
        return window.recibirOrden(Number(recibirOrdenMatch[1]));
      });
      return;
    }

    // Caso genérico seguro: onclick que llama a UNA función global sin argumentos
    // (ej. "confirmarApertura()", "confirmarCierre()"). Estos botones antes
    // quedaban muertos porque no estaban en la lista blanca y se les quitaba el
    // onclick sin re-enganchar nada. Solo se permite el patrón `nombreFn()` puro
    // — nada con argumentos, punto y coma, ni expresiones — para no ejecutar
    // código arbitrario.
    const simpleCall = raw.match(/^([a-zA-Z_$][\w$]*)\(\)$/);
    if (simpleCall && typeof window[simpleCall[1]] === 'function') {
      bind(el, () => window[simpleCall[1]]());
      return;
    }
  });
}

// ── Render un modal de confirmación genérico ──
function confirmModal(msg, onOk, okLabel = 'Confirmar', okClass = 'btn-red') {
  openModal(`
    <div class="modal-title">Confirmar acción</div>
    <div class="modal-sub">${msg}</div>
    <div class="modal-foot">
      <button class="btn btn-out" id="cm-cancel">Cancelar</button>
      <button class="btn ${okClass}" id="cm-ok">${okLabel}</button>
    </div>
  `);
  document.getElementById('cm-cancel')?.addEventListener('click', closeModal);
  document.getElementById('cm-ok')?.addEventListener('click', () => { closeModal(); onOk(); });
}

// ══════════════════════════════════════════════
// CONFIGURACIÓN DEL NEGOCIO
// ══════════════════════════════════════════════

// ══════════════════════════════════════════════
// NOTA: Las siguientes funciones están en módulos separados:
//   config.js      — renderConfiguracion y toda la configuración
//   wizard.js      — wizard de primer login y cambio de contraseña
//   superadmin.js  — panel del super administrador
//   updater-ui.js  — panel de actualizaciones y plantillas de impresión
// ══════════════════════════════════════════════

// ══════════════════════════════════════════════
// BUSCADOR GLOBAL ⌘K / Ctrl+K
// Busca simultáneamente en productos, facturas
// y clientes. Resultados navegables con clic.
// ══════════════════════════════════════════════
let _gSearchOpen = false;

document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
    e.preventDefault();
    _gSearchOpen ? _closeGSearch() : _openGSearch();
  }
  if (e.key === 'Escape' && _gSearchOpen) _closeGSearch();
});

function _openGSearch() {
  if (_gSearchOpen) return;
  _gSearchOpen = true;

  const ov = h('div', {
    id: 'gsearch-ov',
    class: 'ux-search-overlay',
    style: {
      position: 'fixed', inset: 0, zIndex: 9999,
      background: 'rgba(0,0,0,.55)',
      display: 'flex', alignItems: 'flex-start',
      justifyContent: 'center', paddingTop: '80px',
    },
    onclick: e => { if (e.target === ov) _closeGSearch(); }
  });

  const box = h('div', {
    class: 'ux-search-box',
    style: {
      width: '600px', maxWidth: '95vw',
      background: 'var(--surface)', borderRadius: '14px',
      boxShadow: '0 24px 64px rgba(0,0,0,.4)',
      overflow: 'hidden',
      border: '1px solid var(--line)',
    }
  });

  // Input
  const inp = h('input', {
    class: 'inp',
    type: 'text',
    placeholder: '🔍  Buscar producto, modelo, código, cliente o factura...',
    style: {
      width: '100%', fontSize: '16px', padding: '16px 20px',
      border: 'none', borderBottom: '1px solid var(--line)',
      borderRadius: 0, background: 'transparent',
    },
    oninput: e => _queueGSearch(e.target.value, results),
    onkeydown: e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); _moveGSearch(1); }
      if (e.key === 'ArrowUp') { e.preventDefault(); _moveGSearch(-1); }
      if (e.key === 'Enter') {
        const active = document.querySelector('#gsearch-results [data-gsearch-item].active') || document.querySelector('#gsearch-results [data-gsearch-item]');
        if (active) { e.preventDefault(); active.click(); }
      }
    },
  });

  const results = h('div', {
    id: 'gsearch-results',
    class: 'ux-search-results',
    style: { maxHeight: '420px', overflowY: 'auto', padding: '8px 0' }
  });

  const footer = h('div', {
    style: {
      padding: '8px 16px', fontSize: '11px', color: 'var(--muted2)',
      borderTop: '1px solid var(--line)',
      display: 'flex', gap: '16px',
    },
    html: '<span>↵ Abrir</span><span>Esc Cerrar</span><span>⌘K Alternar</span>'
  });

  results.innerHTML = `<div class="ux-search-empty">Empieza a escribir para buscar en todo el sistema</div>`;

  box.appendChild(inp);
  box.appendChild(results);
  box.appendChild(footer);
  ov.appendChild(box);
  document.body.appendChild(ov);
  inp.focus();
  // El cuadro aparece primero; favoritos y accesos recientes se completan en el
  // siguiente frame para que ningún cálculo de inicio retrase el teclado.
  requestAnimationFrame(() => {
    if (!document.getElementById('gsearch-ov')) return;
    if (inp.value.trim()) return;
    results.innerHTML = window.VeloExperience?.searchHome?.() || `<div class="ux-search-empty">Empieza a escribir para buscar en todo el sistema</div>`;
    window.VeloExperience?.bindSearchHome?.(results);
  });
}

function _closeGSearch() {
  clearTimeout(_gSearchTimer);
  ++_gSearchSeq;
  document.getElementById('gsearch-ov')?.remove();
  _gSearchOpen = false;
  _gSearchIndex = -1;
}

let _gSearchSeq = 0;
let _gSearchIndex = -1;
let _gSearchTimer = null;

// Evita lanzar una consulta pesada por cada tecla. Los catálogos en memoria se
// filtran después de una pausa breve y solo la última búsqueda llega al
// historial completo del servidor.
function _queueGSearch(q, resultsEl) {
  clearTimeout(_gSearchTimer);
  const value = String(q || '');
  if (value.trim().length < 2) {
    _runGSearch(value, resultsEl);
    return;
  }
  const requestSeq = ++_gSearchSeq;
  resultsEl.innerHTML = `<div class="ux-search-empty">Buscando en inventario, ventas y clientes…</div>`;
  _gSearchTimer = setTimeout(() => {
    if (requestSeq !== _gSearchSeq) return;
    _runGSearch(value, resultsEl, requestSeq);
  }, 50);
}
function _moveGSearch(delta) {
  const items = [...document.querySelectorAll('#gsearch-results [data-gsearch-item]')];
  if (!items.length) return;
  _gSearchIndex = (_gSearchIndex + delta + items.length) % items.length;
  items.forEach((item,index) => item.classList.toggle('active',index === _gSearchIndex));
  items[_gSearchIndex].scrollIntoView({ block:'nearest' });
}
async function _runGSearch(q, resultsEl, queuedSeq = null) {
  if (!q || q.trim().length < 2) {
    ++_gSearchSeq;
    _gSearchIndex = -1;
    resultsEl.innerHTML = window.VeloExperience?.searchHome?.() || `<div class="ux-search-empty">Empieza a escribir para buscar en todo el sistema</div>`;
    window.VeloExperience?.bindSearchHome?.(resultsEl);
    return;
  }
  const ql = q.trim();
  const qNorm   = searchNorm(ql);
  const qDigits = digitsOf(ql);
  const seq = queuedSeq == null ? ++_gSearchSeq : queuedSeq;

  // ── Comandos operativos — la búsqueda también ejecuta acciones ──
  const commandCatalog = [
    { label:'Salud del sistema', detail:'Diagnosticar datos, caja, respaldos e impresión', terms:'salud diagnostico sistema respaldo impresora',
      show:['admin','superadmin'].includes(user?.role), run:'window.experienceOpenSystemHealth?.()' },
    { label:'Recuperación de operaciones', detail:'Revisar impresiones o conexiones pendientes', terms:'recuperar reintentar pendiente fallo conexion impresion',
      show:true, run:'window.experienceOpenRecovery?.()' },
    { label:'Crear rápidamente', detail:'Venta, cliente, producto, gasto o envío', terms:'crear nuevo venta cliente producto gasto envio',
      show:true, run:'window.experienceOpenQuickActions?.()' },
    { label:'Centro de impresión', detail:'Impresoras, plantillas, etiquetas y diagnóstico', terms:'imprimir impresora plantilla etiqueta calibrar',
      show:true, route:'impresion' },
  ];
  const commands = commandCatalog.filter(command => command.show &&
    (matchText(command.label, qNorm) || matchText(command.detail, qNorm) || matchText(command.terms, qNorm))
  ).slice(0,3);

  // ── Productos (en memoria, catálogo completo) ──
  const prods = (DB.products || []).filter(p => p.active !== 0 && (
    matchText(p.name, qNorm) ||
    matchText(p.code, qNorm) ||
    matchText(p.barcode, qNorm) ||
    matchText(p.model, qNorm) ||
    matchText(p.brand, qNorm) ||
    matchText(p.category, qNorm)
  )).slice(0, 5);

  // ── Clientes (en memoria, lista completa) ──
  const clientes = (DB.customers || []).filter(c => c.id !== 1 && c.active !== 0 && (
    matchText(c.name, qNorm) ||
    matchText(c.phone, qNorm) ||
    matchDigits(c.phone, qDigits) ||
    matchText(c.rnc, qNorm) ||
    matchDigits(c.rnc, qDigits) ||
    matchText(c.trade_name, qNorm) ||
    (c.contacts || []).some(contact =>
      matchText(contact.name, qNorm) || matchText(contact.role, qNorm) ||
      matchDigits(contact.phone, qDigits) || matchDigits(contact.document, qDigits)
    )
  )).slice(0, 3);

  // ── Facturas: búsqueda en TODO el historial vía backend ──
  // Incluye ventas históricas y de importación, no solo las de hoy en memoria.
  let facturas = [];
  try {
    facturas = await window.api.sales.search({
      q: ql,
      limit: 8,
      // Si el término ya identificó artículos del catálogo, el backend usa sus
      // ids indexados en vez de recorrer todos los renglones históricos.
      productIds: prods.map(product => product.id),
    }) || [];
  } catch (e) {
    // Respaldo: si el backend no responde, busca en lo que haya en memoria.
    facturas = (DB.sales || []).filter(s =>
      s.status !== 'cancelled' && s.type !== 'devolucion' && (
        String(s.id).includes(ql) ||
        matchText(s.customer_name, qNorm) ||
        matchText(s.items_summary, qNorm)
      )
    ).slice(0, 4);
  }

  // Si el usuario siguió escribiendo, descartar este resultado (llegó tarde).
  if (seq !== _gSearchSeq) return;

  const total = commands.length + prods.length + facturas.length + clientes.length;

  if (!total) {
    _gSearchIndex = -1;
    resultsEl.innerHTML = `<div style="text-align:center;padding:32px;color:var(--muted2)">
      Sin resultados para "<strong>${_escHtml(q)}</strong>"</div>`;
    return;
  }

  const sections = [];

  if (commands.length) {
    sections.push(`<div class="ux-search-section-label">Acciones (${commands.length})</div>`);
    commands.forEach(command => sections.push(`
      <button class="ux-search-result ux-search-command" data-gsearch-item
        onclick="_closeGSearch();${command.route ? `routeTo('${command.route}')` : command.run}">
        <span>${svg(command.route === 'impresion' ? 'print' : command.label.includes('Salud') ? 'check' : command.label.includes('Recuperación') ? 'refresh' : 'plus')}</span>
        <span><strong>${_escHtml(command.label)}</strong><small>${_escHtml(command.detail)}</small></span><b>›</b>
      </button>`));
  }

  if (prods.length) {
    sections.push(`<div style="padding:6px 16px 2px;font-size:10px;font-weight:700;
                               color:var(--muted);text-transform:uppercase;letter-spacing:.06em">
      Inventario (${prods.length})</div>`);
    prods.forEach(p => {
      sections.push(`
        <div class="ux-search-result" data-gsearch-item tabindex="-1" onclick="closeModal&&closeModal();_closeGSearch();routeTo('inventario');setTimeout(()=>openProductoModal(DB.products.find(x=>x.id===${p.id})),300)"
             style="padding:10px 16px;cursor:pointer;display:flex;justify-content:space-between;
                    align-items:center;transition:background .1s"
             onmouseenter="this.style.background='var(--surface2)'"
             onmouseleave="this.style.background=''">
          <div>
            <div style="font-weight:600;font-size:13px">${_escHtml(p.name)}</div>
            <div style="font-size:11px;color:var(--muted)">
              ${_escHtml(p.code)}${p.model?` · <span style="color:var(--blue);font-weight:600">${_escHtml(p.model)}</span>`:''}
              ${p.brand?` · ${_escHtml(p.brand)}`:''}
            </div>
          </div>
          <div style="text-align:right;flex-shrink:0;margin-left:12px">
            <div style="font-weight:700">${typeof fmt==='function'?fmt(p.price):p.price}</div>
            <div style="font-size:11px;color:${p.stock===0?'var(--red)':'var(--muted2)'}">
              Stock: ${p.stock} ${p.unit||'und'}
            </div>
          </div>
        </div>`);
    });
  }

  if (facturas.length) {
    sections.push(`<div style="padding:6px 16px 2px;font-size:10px;font-weight:700;
                               color:var(--muted);text-transform:uppercase;letter-spacing:.06em;
                               border-top:1px solid var(--line);margin-top:4px">
      Historial de ventas (${facturas.length})</div>`);
    facturas.forEach(s => {
      const fecha = (s.sale_date||'').split('T')[0].split(' ')[0];
      // Modelos: si la venta trae items los usa; si no, intenta del summary.
      const models = [...new Set((s.items||[])
        .map(i => DB.products?.find(p=>p.id===i.product_id)?.model)
        .filter(Boolean))];
      sections.push(`
        <div class="ux-search-result" data-gsearch-item tabindex="-1" onclick="_closeGSearch();_openVentaGlobal(${s.id})"
             style="padding:10px 16px;cursor:pointer;display:flex;justify-content:space-between;
                    align-items:center"
             onmouseenter="this.style.background='var(--surface2)'"
             onmouseleave="this.style.background=''">
          <div>
            <div style="font-weight:600;font-size:13px">
              ${_escHtml(typeof facturaLabel === 'function' ? facturaLabel(s) : (s.numero_factura_fmt ? '#'+s.numero_factura_fmt : '#'+String(s.id).padStart(5,'0')))} · ${_escHtml(s.customer_name||'Consumidor Final')}
            </div>
            <div style="font-size:11px;color:var(--muted)">
              ${typeof fdate==='function'?fdate(fecha):fecha}
              ${s.ncf?`<span style="color:var(--muted2);margin-left:4px">NCF: ${_escHtml(s.ncf)}</span>`:''}
              ${models.map(m=>`<span style="color:var(--blue);font-weight:600;margin-left:4px">${_escHtml(m)}</span>`).join('')}
            </div>
          </div>
          <div style="font-weight:700;flex-shrink:0;margin-left:12px">
            ${typeof fmt==='function'?fmt(s.total):s.total}
          </div>
        </div>`);
    });
  }

  if (clientes.length) {
    sections.push(`<div style="padding:6px 16px 2px;font-size:10px;font-weight:700;
                               color:var(--muted);text-transform:uppercase;letter-spacing:.06em;
                               border-top:1px solid var(--line);margin-top:4px">
      Clientes (${clientes.length})</div>`);
    clientes.forEach(c => {
      const matchedContact = (c.contacts || []).find(contact =>
        matchText(contact.name, qNorm) || matchText(contact.role, qNorm) ||
        matchDigits(contact.phone, qDigits) || matchDigits(contact.document, qDigits));
      sections.push(`
        <div class="ux-search-result" data-gsearch-item tabindex="-1" onclick="_closeGSearch();routeTo('clientes');setTimeout(()=>openEstadoCuentaModal&&openEstadoCuentaModal(DB.customers.find(x=>x.id===${c.id})),300)"
             style="padding:10px 16px;cursor:pointer;display:flex;justify-content:space-between;
                    align-items:center"
             onmouseenter="this.style.background='var(--surface2)'"
             onmouseleave="this.style.background=''">
          <div>
            <div style="font-weight:600;font-size:13px">${_escHtml(c.name)}</div>
            <div style="font-size:11px;color:var(--muted)">${matchedContact ? `${_escHtml(matchedContact.name)}${matchedContact.role ? ' · '+_escHtml(matchedContact.role) : ''} · ` : ''}${_escHtml(c.phone||'')} ${c.rnc?'· '+_escHtml(c.rnc):''}</div>
          </div>
          ${c.balance>0?`<div style="font-weight:700;color:var(--red);flex-shrink:0;margin-left:12px">
            ${typeof fmt==='function'?fmt(c.balance):c.balance}</div>`:''}
        </div>`);
    });
  }

  _gSearchIndex = -1;
  resultsEl.innerHTML = sections.join('');
}

// Abre el detalle de una venta desde el buscador global. Si la venta no está
// en memoria (es histórica o de otra fecha), la carga del backend por id.
async function _openVentaGlobal(id) {
  let sale = (DB.sales || []).find(x => x.id === id);
  if (!sale) {
    try {
      sale = await window.api.sales.getById({ id });
    } catch (e) {
      sale = null;
    }
  }
  if (!sale) {
    if (typeof toast === 'function') toast('No se pudo cargar la venta', 'err');
    return;
  }
  routeTo('ventas');
  setTimeout(() => {
    if (typeof openDetalleVentaModal === 'function') openDetalleVentaModal(sale);
  }, 300);
}
