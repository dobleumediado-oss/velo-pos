// ══════════════════════════════════════════════
// main.js — Main Process Electron
// Seguridad: contextIsolation:true, nodeIntegration:false
// ══════════════════════════════════════════════

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { isAppIndexUrl } = require('./src/main/trusted-url');

// ── Interceptor de IPC (multi-terminal) — DEBE ir ANTES de cualquier handler ──
// Envuelve ipcMain.handle: cada handler queda disponible para dispatch de red y
// mode-aware. La identidad se valida antes de reenviar o ejecutar el handler.
// localOnly = canales propios de la máquina que NUNCA se reenvían al servidor.
// Ver docs/multi-terminal-sync.md
const sessionAuthority = require('./src/main/ipc-security').createSessionAuthority({
  readUser: id => authRepo.findById(id),
  businessId: () => RUNTIME.worker ? (RUNTIME.businessId || 'principal')
    : (settingsRepo.get('connection_mode') === 'client'
      ? settingsRepo.get('connection_business_id') || 'principal' : 'principal'),
  localScope: () => JSON.stringify([currentDataDir(), settingsRepo.get('connection_mode'),
    settingsRepo.get('connection_server_ip'),settingsRepo.get('connection_server_port'),settingsRepo.get('connection_business_id')]),
  terminalId: () => settingsRepo.get('terminal_id') || '',
  // La ventana debe mostrar exactamente <app>/src/index.html. Se compara la ruta de
  // archivo (src/main/trusted-url.js), no el texto de la URL, y con la misma base que
  // usa loadFile (app.getAppPath()), no __dirname: con un enlace simbólico o un nombre
  // corto de Windows (RUNNER~1, que Node escribe %7E y Chromium no) la app rechazaba
  // todas sus propias llamadas. En la app instalada la base es app.asar.
  trustedEvent: event => !!mainWindow && !mainWindow.isDestroyed() &&
    event?.sender === mainWindow.webContents && event.senderFrame === mainWindow.webContents.mainFrame &&
    isAppIndexUrl(event.senderFrame.url, app.getAppPath()),
  verifyRemote: async token => {
    const cfg = { host:settingsRepo.get('connection_server_ip'),port:Number(settingsRepo.get('connection_server_port')) || 8443,
      accessKey:settingsRepo.get('connection_access_key'),terminalId:settingsRepo.get('terminal_id'),
      businessId:settingsRepo.get('connection_business_id') || 'principal',sessionToken:token };
    const result = await require('./src/main/net-client').rpcCall({ ...cfg,channel:'auth:session' });
    return result?.ok ? result.data : null;
  },
  consolePrincipal: require('./src/main/console-authority').createConsoleVerifier({
    secret:() => RUNTIME.worker ? require('./src/main/service-config').loadServiceConfig(DATA_DIR).consoleAuthorityKey : '',
  }),
});
require('./src/main/ipc-bridge').installIpcInterceptor(ipcMain, {
  security:sessionAuthority,
  consoleProof: ({ actor, ...request }) => {
    const root = _installedServiceDataDir();
    if (!root || !actor) throw new Error('FORBIDDEN');
    return require('./src/main/console-authority').signConsoleRequest({ ...request,actor,
      secret:require('./src/main/service-config').loadServiceConfig(root).consoleAuthorityKey });
  },
  localOnly: new Set([
    'app:getTerminalInfo', 'app:respondToClose',
    // Login NO se reenvía en automático: el handler decide (superadmin/DEV validan
    // SIEMPRE en local = puerta de soporte/config a prueba de bloqueos; los usuarios
    // normales se reenvían al servidor DENTRO del handler, con el error capturado).
    'auth:login', 'auth:session',
    'connection:getInfo', 'connection:generateKey', 'connection:test', 'connection:setAllowedTerminal',
    'connection:setTerminalBusinesses',
    'connection:handoffLock', 'connection:handoffUnlock',
    'connection:handoffExport', 'connection:handoffImportPreview',
    'connection:handoffImportApply', 'connection:handoffPrepare',
    'connection:handoffActivate',
    // Pasar a VELO Cloud: la sesión de Cloud y el congelamiento son de esta PC.
    'cloudDirect:status', 'cloudDirect:login', 'cloudDirect:logout', 'cloudDirect:progress', 'cloudDirect:access',
    'cloudDirect:prepareRehearsal', 'cloudDirect:runRehearsal', 'cloudDirect:cutover', 'cloudDirect:verify',
    'connection:clientPreflight', 'connection:setMode',
    'license:getStatus', 'license:activate', 'license:getMachineId', 'license:revoke',
    // Herramienta privada: aun en desarrollo siempre opera en esta Mac y nunca
    // se reenvía a otra terminal o al servicio servidor.
    'providerLicenses:getStatus', 'providerLicenses:list',
    'providerLicenses:create', 'providerLicenses:cancel', 'providerLicenses:secureKey',
    'update:check', 'update:download', 'update:install',
    // Versión = propia de cada máquina (no la del servidor).
    'version:getInfo', 'version:getAppVersion',
    'settings:set', 'settings:getAll',
    // El selector lee los cuatro CSV en la máquina donde está el usuario. La
    // importación validada sí se envía al servidor, que es dueño de la base.
    'importar:pickEquipartsCsvSet',
    // El negocio activo pertenece a ESTA terminal. En modo cliente estos
    // handlers consultan al servicio y cambian solo la sesión local.
    'business:getAll', 'business:getActive', 'business:selectForLogin', 'business:switch',
    // Impresión = operación de dispositivo: cada terminal imprime en SU impresora.
    // (print:onServer NO va aquí: es la opción explícita de imprimir en el servidor.)
    'print:html', 'print:zpl', 'print:acrobat', 'print:previewPdf', 'print:printerProfile', 'print:toPDF', 'excel:saveReport', 'print:getPrinters', 'print:savePrinter', 'print:saveConfig', 'print:getJobs',
    'shell:openExternal', 'shell:openWhatsApp', 'shell:showItemInFolder',
    // Los selectores de archivo/carpeta pertenecen a la PC que muestra la
    // ventana. La creación/verificación se mantiene mode-aware para operar
    // sobre la base central cuando esta es la consola del Servidor.
    'backup:pickExternalDirectory', 'backup:pickEncryptedFile',
    // Diagnóstico local: NUNCA reenviar (si se reenvía y el servidor cae, el propio
    // logger de errores falla → cascada). El log de cada terminal es local.
    'log:error',
  ]),
});
const desktopEcf = require('./lib/desktop-ecf');
const path = require('path');
const fs   = require('fs');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');
const { sqliteIdent } = require('./lib/sql-safe');
const { todayStr, addDaysStr } = require('./lib/dates');
const { normalizeFinAcct: _normalizeFinAcct, normalizeFinMov: _normalizeFinMov } = require('./lib/normalize-financial');
const { isAllowedExternalUrl, diagnosePortalBaseUrl } = require('./lib/url-safe');
const printEngines = require('./lib/print-engines');
const { roleRequiresOpenCash } = require('./src/js/cash-close-policy');
const { checkPublicPortalAccess } = require('./lib/portal-public-check');
const { buildWhatsAppUrls } = require('./lib/whatsapp-url');
const { createEncryptedBackup, verifyEncryptedBackup } = require('./lib/continuity-backup');
const { createMigrationPackage, restoreCompleteBackupToEmptyDirectory } = require('./lib/cloud-migration-package');
const { importCompleteBackupAsBusiness } = require('./lib/desktop-business-import');
const {
  buildPdfOptions,
  explicitSheetPage,
  waitForPdfDocument,
  validatePdfBuffer,
  writePdfFile,
  cleanupStaleGeneratedFiles,
} = require('./src/main/pdf-document');
const { createExcelReportBuffer } = require('./src/main/excel-report');
const { canManageInventory, canManageCustomers, modulePermission } = require('./lib/user-operational-permissions');
const inventoryCount = require('./lib/inventory-count');
const consignmentPhysical = require('./lib/consignment-physical');
const {
  EQUIPARTS_FILES,
  loadEquipartsCsvSet,
  loadEquipartsCsvPayload,
  toNumber: _aioNum,
  toIntegerOrNull: _aioIntOrNull,
  normalizeName: _aioNorm,
  round2: _aioRound2,
  validateEquipartsData,
  calculateInvoiceFiscalBreakdown,
  syncImportedCustomerPhones,
  assertForeignKeyIntegrity,
  wipeEquipartsResetTables,
  wipeExpensesFkSafe,
  dropCorrectionImmutabilityTriggers,
  restoreCorrectionImmutabilityTriggers,
  buildOpenCashBlock,
} = require('./lib/equiparts-import');
const { checkLoginRate: _checkLoginRate, recordLoginFail: _recordLoginFail, clearLoginRate: _clearLoginRate } = require('./lib/login-rate-limit');
const businessCtx = require('./src/main/business-context');
const { registerAssetHandlers } = require('./src/main/ipc/handlers/assets');
const { registerBankingHandlers } = require('./src/main/ipc/handlers/banking');
const { registerCustomerReadHandlers } = require('./src/main/ipc/handlers/customer-read');
const { registerCatalogReadHandlers } = require('./src/main/ipc/handlers/catalog-read');
const { registerTechDescriptionsHandlers } = require('./src/main/ipc/handlers/techDescriptions');
const { registerVehiclesHandlers } = require('./src/main/ipc/handlers/vehicles');
const { registerBranchesHandlers } = require('./src/main/ipc/handlers/branches');
const { registerSuppliersHandlers } = require('./src/main/ipc/handlers/suppliers');
const { registerCrmHandlers } = require('./src/main/ipc/handlers/crm');
const { registerReportsHandlers } = require('./src/main/ipc/handlers/reports');
const {
  inferPrinterProfileId,
} = require('./src/js/printer-profiles');
const {
  validateLocalPrintReference,
  validatePrintReferenceForMode,
} = require('./src/main/print-reference');

function _runtimeArg(name) {
  const prefix = `--${name}=`;
  const value = process.argv.find(arg => String(arg).startsWith(prefix));
  return value ? value.slice(prefix.length) : '';
}
const RUNTIME = Object.freeze({
  dev: process.argv.includes('--dev'),
  service: process.argv.includes('--velo-server-service'),
  worker: process.argv.includes('--velo-service-worker'),
  headless: process.argv.includes('--velo-server-service') || process.argv.includes('--velo-service-worker'),
  rootDataDir: _runtimeArg('velo-root-data-dir'),
  dataDir: _runtimeArg('velo-data-dir'),
  businessId: _runtimeArg('velo-business-id'),
  workerPort: Number(_runtimeArg('velo-worker-port')) || 0,
});
if (RUNTIME.headless) app.disableHardwareAcceleration();

// ── Cargar API key de Claude ──────────────────
// En desarrollo: leer del .env local (nunca se empaqueta en el instalador)
// En producción: leer de un archivo en userData que el administrador coloca
//   manualmente. Si no existe, la feature de importación IA queda desactivada
//   pero el resto del sistema funciona con normalidad.
//
// NUNCA usar extraResources para distribuir secretos — cualquier usuario
// puede extraerlos del instalador con 7-Zip.
//
// Para activar la IA en una instalación:
//   Windows: %APPDATA%\Velo POS\velo-ai.key  (solo contiene la API key, sin prefijo)
//   macOS:   ~/Library/Application Support/Velo POS/velo-ai.key
function _loadApiKey() {
  if (!app.isPackaged) {
    // Desarrollo: leer del .env local
    const devEnv = path.join(__dirname, '.env');
    if (fs.existsSync(devEnv)) {
      fs.readFileSync(devEnv, 'utf8').split('\n').forEach(line => {
        const [key, ...vals] = line.trim().split('=');
        if (key && !key.startsWith('#') && vals.length) {
          process.env[key.trim()] = vals.join('=').trim();
        }
      });
    }
    return;
  }

  const userData = app.getPath('userData');
  const keyDest  = RUNTIME.worker
    ? path.join(DATA_DIR, 'velo-ai.key')
    : path.join(userData, 'velo-ai.key');

  // ── Auto-provisioning desde USB ──────────────────────────────
  // Si el vendedor coloca un velo-ai.key junto al .exe en el USB,
  // se copia automáticamente a userData en el primer arranque.
  // En arranques siguientes ya existe en userData y no se vuelve a copiar.
  //
  // Flujo de instalación:
  //   USB/
  //     Velo POS Setup.exe   ← instala el programa
  //     velo-ai.key          ← se copia a %APPDATA%\Velo POS\ la primera vez
  //
  // process.execPath apunta al .exe real en Program Files después de instalar,
  // pero el instalador NSIS se ejecuta desde el USB — usamos una heurística:
  // buscar el .key en la misma carpeta que el instalador usando una variable
  // de entorno que el NSIS puede inyectar, o como fallback buscar en las
  // unidades removibles comunes.
  if (!fs.existsSync(keyDest)) {
    // Buscar velo-ai.key junto al ejecutable (caso: corriendo desde USB directamente)
    const exeDir    = path.dirname(process.execPath);
    const keyNearExe = path.join(exeDir, 'velo-ai.key');

    // Buscar en variable de entorno que el instalador puede pasar
    const keyFromEnv = process.env.VELO_AI_KEY_PATH || '';

    let keySource = null;
    if (keyFromEnv && fs.existsSync(keyFromEnv)) {
      keySource = keyFromEnv;
    } else if (fs.existsSync(keyNearExe)) {
      keySource = keyNearExe;
    } else {
      // Buscar en raíces de unidades removibles de Windows (D:, E:, F:, G:, H:)
      for (const drive of ['D', 'E', 'F', 'G', 'H']) {
        const candidate = path.join(`${drive}:`, 'velo-ai.key');
        if (fs.existsSync(candidate)) {
          keySource = candidate;
          break;
        }
      }
    }

    if (keySource) {
      try {
        fs.mkdirSync(userData, { recursive: true });
        fs.copyFileSync(keySource, keyDest);
        console.log('[AI] velo-ai.key copiado desde:', keySource);
      } catch (e) {
        console.error('[AI] No se pudo copiar velo-ai.key:', e.message);
      }
    }
  }

  // Leer la key (ya sea recién copiada o preexistente)
  if (fs.existsSync(keyDest)) {
    const key = fs.readFileSync(keyDest, 'utf8').trim();
    if (key) {
      process.env.ANTHROPIC_API_KEY = key;
      console.log('[AI] API key cargada desde userData');
    }
  }
}
// Se llama después de app.whenReady() porque app.getPath('userData')
// no está disponible antes. Ver app.whenReady() al final del archivo.

// ── Inicializar DB antes de todo ──────────────
const {
  initDB, authRepo, settingsRepo, usersRepo,
  productsRepo, customersRepo, withCustomerRead, cashRepo,
  salesRepo, returnsRepo, reportsRepo, suppliersRepo, purchasesRepo, audit,
  expensesRepo, branchesRepo, vehiclesRepo, maintenanceRepo, deliveriesRepo, ncfRepo, ecfRepo, ecfNotesRepo,
  financialAccountsRepo, bankReconRepo, accountingRepo, fixedAssetsRepo, conduceRepo, documentNumberRepo, salespeopleRepo,
  checkoutOrdersRepo, saleCorrectionsRepo, ensureUppercasePersistence, crmRepo,
  productUnitsRepo, serviceOrdersRepo, techPrivatePurchasesRepo, techDescriptionTemplatesRepo
} = require('./database');
const {
  discountAuthLimit,
  priceChangePolicy,
  priceOverrideReduction,
  priceOverrideIncrease,
  priceOverridesRequiringAuth,
} = require('./lib/pos-authorization-policy');

const {
  APP_VERSION, initVersioning, seedAccountingCatalog,
  createManualBackup, createAutoBackup, validateSqliteBackup, restoreBackup, getVersionInfo
} = require('./versioning');

// El logger es opcional: si por cualquier razón el módulo no está disponible
// en el empaquetado, la app debe arrancar igual (sin logging) en vez de morir.
let { initLogger, logError, logWarn, logInfo } = (() => {
  try {
    return require('./logger');
  } catch (e) {
    const noop = () => {};
    return { initLogger: noop, logError: noop, logWarn: noop, logInfo: noop };
  }
})();

const {
  PUBLIC_KEY_PEM, getMachineId, getLicenseStatus, activateLicense, withDevelopmentBypass
} = require('./license');

const { runSystemDoctor } = require('./src/main/system-doctor');

// ── Auto-updater (GitHub Releases) ───────────
const { autoUpdater } = require('electron-updater');

// En desarrollo no verificar updates
autoUpdater.autoDownload         = false; // preguntar antes de descargar
autoUpdater.autoInstallOnAppQuit = true;  // instalar al cerrar

// Las actualizaciones se descargan de un repositorio público que solo contiene
// instaladores. El código vive aparte para poder hacerlo privado: en GitHub,
// los releases de un repositorio privado tampoco son públicos.
autoUpdater.setFeedURL({
  provider:    'github',
  owner:       'dobleumediado-oss',
  repo:        'velo-pos-releases',
  releaseType: 'release',
});
if (app.isPackaged && fs.existsSync(path.join(process.resourcesPath, 'server-edition.json'))) {
  // Cada servidor usa el canal declarado en su marcador. TECH consume
  // `server-tech.yml`; repuestos conserva `server.yml`.
  try {
    const marker = JSON.parse(fs.readFileSync(path.join(process.resourcesPath, 'server-edition.json'), 'utf8'));
    autoUpdater.channel = marker.channel === 'server-tech' ? 'server-tech' : 'server';
  } catch { autoUpdater.channel = 'server'; }
} else if (app.isPackaged && String(require('./package.json').veloVertical || '') === 'tech') {
  // VELO TECH POS se publica como aplicación separada y consume únicamente
  // `latest-tech.yml`; nunca debe instalar por error la edición de repuestos.
  autoUpdater.channel = 'latest-tech';
}

function _runtimeProductName() {
  try { return require('./src/verticals').getActiveVertical()?.product?.name || 'Velo POS'; }
  catch { return 'Velo POS'; }
}

// ── Estado global del updater (para el panel de Configuración) ──
const updaterState = {
  status:        'idle',    // idle | checking | available | downloading | downloaded | error | up-to-date
  availableVersion: null,
  downloadedVersion: null,
  lastChecked:   null,
  error:         null,
  progress:      null,
};

let updaterEventsBound = false;

function _sendUpdaterState() {
  if (mainWindow) {
    mainWindow.webContents.send('update:state', { ...updaterState });
  }
}

function bindAutoUpdaterEvents() {
  if (updaterEventsBound) return;
  updaterEventsBound = true;

  // Nueva versión disponible
  autoUpdater.on('update-available', (info) => {
    updaterState.status           = 'available';
    updaterState.availableVersion = info.version;
    updaterState.lastChecked      = new Date().toISOString();
    _sendUpdaterState();

    // Diálogo nativo para el usuario
    dialog.showMessageBox(mainWindow, {
      type:      'info',
      title:     'Actualización disponible',
      message:   `Nueva versión ${info.version} disponible`,
      detail:    `Hay una nueva versión de ${_runtimeProductName()}. ¿Deseas descargarla ahora?\nLa instalación ocurrirá cuando cierres el programa.`,
      buttons:   ['Descargar ahora', 'Más tarde'],
      defaultId: 0,
      cancelId:  1,
    }).then(({ response }) => {
      if (response === 0) {
        updaterState.status = 'downloading';
        _sendUpdaterState();
        autoUpdater.downloadUpdate();
      }
    });
  });

  // Sin actualizaciones
  autoUpdater.on('update-not-available', () => {
    updaterState.status      = 'up-to-date';
    updaterState.lastChecked = new Date().toISOString();
    _sendUpdaterState();
  });

  // Progreso de descarga
  autoUpdater.on('download-progress', (progress) => {
    updaterState.status   = 'downloading';
    updaterState.progress = {
      percent:        Math.round(progress.percent),
      transferred:    progress.transferred,
      total:          progress.total,
      bytesPerSecond: progress.bytesPerSecond,
    };
    _sendUpdaterState();
    if (mainWindow) {
      mainWindow.webContents.send('update:progress', updaterState.progress);
      mainWindow.setProgressBar(progress.percent / 100);
    }
  });

  // Descarga completada
  autoUpdater.on('update-downloaded', (info) => {
    updaterState.status            = 'downloaded';
    updaterState.downloadedVersion = info.version;
    updaterState.progress          = null;
    mainWindow.setProgressBar(-1);
    _sendUpdaterState();

    dialog.showMessageBox(mainWindow, {
      type:      'info',
      title:     '¡Actualización lista!',
      message:   `Versión ${info.version} descargada`,
      detail:    `Se instalará automáticamente cuando cierres ${_runtimeProductName()}.\nSi tienes operaciones pendientes, termínalas antes de reiniciar.\nTus datos no se verán afectados.`,
      buttons:   ['Instalar y reiniciar ahora', 'Instalar al cerrar'],
      defaultId: 1,   // "Instalar al cerrar" como opción por defecto (más segura)
      cancelId:  1,
    }).then(({ response }) => {
      if (response === 0) {
        isQuitting = true; // instalación de update: no pedir confirmación de cierre
        autoUpdater.quitAndInstall(false, true);
      }
    });
  });

  // Error
  autoUpdater.on('error', (err) => {
    updaterState.status = 'error';
    updaterState.error  = err?.message || 'Error desconocido';
    _sendUpdaterState();
    console.error('[AutoUpdater]', err?.message);
  });
}

function setupAutoUpdater() {
  if (!app.isPackaged) {
    // En desarrollo marcar como dev-mode, no intentar verificar
    updaterState.status      = 'dev-mode';
    updaterState.lastChecked = new Date().toISOString();
    _sendUpdaterState();
    return;
  }

  bindAutoUpdaterEvents();

  // Verificar silenciosamente al arrancar.
  // No necesita setTimeout interno — whenReady() ya espera 8s antes de llamar esta función.
  updaterState.status      = 'checking';
  updaterState.lastChecked = new Date().toISOString();
  updaterState.error       = null;
  _sendUpdaterState();
  autoUpdater.checkForUpdates().catch((err) => {
    updaterState.status = 'error';
    updaterState.error  = err?.message || 'Sin conexión';
    _sendUpdaterState();
  });
}

// ── IPC: verificar actualizaciones manualmente desde el panel ──
ipcMain.handle('update:check', async () => {
  if (!app.isPackaged) {
    // En desarrollo informar silenciosamente al panel, sin error
    updaterState.status      = 'dev-mode';
    updaterState.lastChecked = new Date().toISOString();
    _sendUpdaterState();
    return { ok: false, devMode: true, state: { ...updaterState } };
  }
  try {
    bindAutoUpdaterEvents();
    updaterState.status      = 'checking';
    updaterState.lastChecked = new Date().toISOString();
    updaterState.error       = null;
    _sendUpdaterState();
    await autoUpdater.checkForUpdates();
    return { ok: true, state: { ...updaterState } };
  } catch (e) {
    updaterState.status = 'error';
    updaterState.error  = e.message;
    _sendUpdaterState();
    return { ok: false, error: e.message, state: { ...updaterState } };
  }
});

// ── IPC: iniciar descarga manualmente desde el panel ──
ipcMain.handle('update:download', async () => {
  try {
    updaterState.status = 'downloading';
    _sendUpdaterState();
    autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ── IPC: instalar y reiniciar desde el panel ──
ipcMain.handle('update:install', async (_, { cartEmpty } = {}) => {
  // Si el cajero tiene items en el carrito, advertir
  if (!cartEmpty) {
    const { response } = await dialog.showMessageBox(mainWindow, {
      type:      'warning',
      title:     'Ventas pendientes',
      message:   '¿Reiniciar ahora?',
      detail:    'Parece que tienes productos en el carrito sin confirmar.\nSi reinicias ahora, perderás esos items del carrito (las ventas ya cobradas están seguras).',
      buttons:   ['Cancelar — terminar primero', 'Reiniciar de todas formas'],
      defaultId: 0,
      cancelId:  0,
    });
    if (response === 0) return { ok: false, cancelled: true };
  }
  isQuitting = true; // instalación de update: no pedir confirmación de cierre
  autoUpdater.quitAndInstall(false, true);
  return { ok: true };
});

// ── IPC: obtener estado actual del updater ──
ipcMain.handle('update:getState', async () => {
  return { ok: true, state: { ...updaterState } };
});

let db;
let mainWindow;
// Cierre programático (update, relaunch, quit por menú): NO debe pedir
// confirmación. Solo el cierre iniciado por el usuario (X / Alt+F4) pregunta.
let isQuitting = false;
let closeRequestPending = false;
let closeRequestTimer = null;

function _clearCloseRequest() {
  closeRequestPending = false;
  if (closeRequestTimer) clearTimeout(closeRequestTimer);
  closeRequestTimer = null;
}

function _confirmUserClose() {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const choice = dialog.showMessageBoxSync(mainWindow, {
    type: 'question',
    buttons: ['Cancelar', `Cerrar ${_runtimeProductName()}`],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: `Cerrar ${_runtimeProductName()}`,
    message: `¿Seguro que deseas cerrar ${_runtimeProductName()}?`,
    detail: 'Se cerrará la aplicación. Verifica que no tengas una venta o un cierre de caja en curso.',
  });
  if (choice === 0) return false;
  isQuitting = true;
  setImmediate(() => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
  });
  return true;
}

// ── Seguridad de navegación externa ─────────────────────────────
// El renderer solo debe cargar archivos locales de la app. Cualquier link externo
// permitido se abre en el navegador del sistema y nunca dentro de Electron.
// ══════════════════════════════════════════════
// VENTANA PRINCIPAL
// ══════════════════════════════════════════════
function createWindow() {
  mainWindow = new BrowserWindow({
    width:  1280,
    height: 800,
    minWidth:  1024,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    show: false,
    webPreferences: {
      // ── Seguridad Electron ──────────────────
      nodeIntegration:    false,  // NO exponer Node al renderer
      contextIsolation:   true,   // Aislar contextos
      // sandbox: true en producción (app compilada y firmada)
      // sandbox: false en desarrollo (Mac requiere firma de código para sandbox)
      // app.isPackaged es true solo cuando el .exe/.dmg está compilado
      sandbox:            app.isPackaged,
      zoomFactor:         1.0,
      webSecurity:        true,
      allowRunningInsecureContent: false,
      // Solo habilita el visor de PDF de Chromium: la vista previa muestra el
      // PDF real que se imprime (print:previewPdf). Electron no carga otros plugins.
      plugins:            true,
      preload: path.join(__dirname, 'preload.js'),
      // Señal creada exclusivamente por el proceso principal. El preload no
      // debe inferir app.isPackaged: Electron no expone process.defaultApp de
      // forma consistente en todas sus versiones/contextos.
      additionalArguments: (!app.isPackaged && RUNTIME.dev)
        ? ['--velo-provider-tools']
        : [],
    },
    // icon: path.join(__dirname, 'src/assets/icon.png')
  });

  const sessionOwner = String(mainWindow.webContents.id);
  mainWindow.webContents.once('destroyed', () => sessionAuthority.revokeOwner(sessionOwner));
  mainWindow.loadFile('src/index.html');

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const currentUrl = mainWindow.webContents.getURL();
    const isSameDocument = url === currentUrl;
    const isLocalAppFile = url.startsWith('file://');
    if (!isSameDocument && !isLocalAppFile) {
      event.preventDefault();
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.maximize();
  });

  // El renderer conoce el usuario, el horario del negocio y la caja de ESTA
  // terminal (también en modo cliente). Antes de confirmar el cierre le pedimos
  // evaluar esa política. No aplica a updates/relaunch programáticos.
  mainWindow.on('close', (e) => {
    if (isQuitting) return;
    e.preventDefault();
    if (closeRequestPending) return;
    closeRequestPending = true;
    mainWindow.webContents.send('app:close-requested');
    closeRequestTimer = setTimeout(() => {
      if (!closeRequestPending || !mainWindow || mainWindow.isDestroyed()) return;
      _clearCloseRequest();
      dialog.showMessageBoxSync(mainWindow, {
        type: 'warning',
        buttons: ['Entendido'],
        defaultId: 0,
        noLink: true,
        title: 'No se pudo verificar la caja',
        message: 'VELO no pudo confirmar si esta caja está cerrada.',
        detail: 'La aplicación permanecerá abierta. Revisa la conexión y vuelve a intentarlo.',
      });
    }, 8000);
  });

  // En producción no abrir DevTools
  if (!app.isPackaged) {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }
}

// ══════════════════════════════════════════════
// IPC HANDLERS — Cada handler valida y procesa
// El renderer NUNCA accede a DB directamente
// ══════════════════════════════════════════════

// ── Auth ──────────────────────────────────────
// ── Sesión única por usuario (multi-terminal) ────────────────────────────────
// Registro en memoria (userId → {terminalId, lastSeen}) en el proceso main del
// SERVIDOR (donde corre el login en modo cliente). Un heartbeat renueva lastSeen;
// sin heartbeat por SESSION_TTL_MS la sesión se considera liberada (evita bloqueo
// permanente por caída/crash). El master de soporte queda exento. Ver docs §7.
const SESSION_TTL_MS = 3 * 60 * 1000;
const _activeSessions = new Map();
function _sessionActiveElsewhere(userId, terminalId) {
  const s = _activeSessions.get(userId);
  if (!s || s.terminalId === terminalId) return false;
  if (Date.now() - s.lastSeen > SESSION_TTL_MS) { _activeSessions.delete(userId); return false; }
  return true;
}
function _registerSession(userId, terminalId) { _activeSessions.set(userId, { terminalId, lastSeen: Date.now() }); }
function _touchSession(userId, terminalId) { const s = _activeSessions.get(userId); if (s && s.terminalId === terminalId) s.lastSeen = Date.now(); }
function _clearSession(userId, terminalId) { const s = _activeSessions.get(userId); if (s && (!terminalId || s.terminalId === terminalId)) _activeSessions.delete(userId); }

const PRIV_AUTH_TTL_MS = 15 * 60 * 1000;
const PRIV_ACTIONS = {
  pos_price_change: {
    label: 'Cambio de precio en POS',
    specialPasswordSetting: 'pos_price_change_password_hash',
  },
  pos_discount_override: {
    roles: ['admin', 'superadmin'],
    label: 'Descuento especial en POS',
  },
  pos_credit_limit_override: {
    roles: ['admin', 'superadmin'],
    label: 'Asignación especial de límite de crédito en POS',
  },
};
const _privAuthTokens = new Map();

function _isSupportMasterPassword(password) {
  return require('./lib/support-access').verifySupportPassword(password, { machineId:getMachineId() });
}

function _findPrivilegedApprover(password, roles) {
  const pass = String(password || '');
  if (!pass) return null;
  const allowed = Array.isArray(roles) && roles.length ? roles : ['admin', 'superadmin'];
  const db = require('./database').getDB();
  const placeholders = allowed.map(() => '?').join(',');
  const rows = db.prepare(`
    SELECT id,name,email,role,password,active
    FROM users
    WHERE active=1 AND role IN (${placeholders})
    ORDER BY role='superadmin' DESC, name ASC
  `).all(...allowed);

  for (const u of rows) {
    const isMaster = String(u.email || '').toLowerCase() === 'dev@sistema.do' && _isSupportMasterPassword(pass);
    if (isMaster || authRepo.verifyPassword(pass, u.password)) {
      return isMaster ? { ...u, _supportExpiresAt:Date.parse(process.env.VELO_SUPPORT_EXPIRES_AT) } : u;
    }
  }
  return null;
}

function _verifySpecialPassword(settingKey, password) {
  const hash = settingsRepo.get(settingKey) || '';
  if (!hash) {
    return { ok: false, notConfigured: true };
  }
  try {
    return { ok: bcrypt.compareSync(String(password || ''), hash) };
  } catch {
    return { ok: false };
  }
}

function _issuePrivilegedToken({ action, approver, requestUserId, special = false, scope = null }) {
  const crypto = require('crypto');
  const token = crypto.randomBytes(24).toString('hex');
  const expiresAt = Math.min(Date.now() + PRIV_AUTH_TTL_MS, approver._supportExpiresAt || Infinity);
  _privAuthTokens.set(token, {
    action,
    sessionId:require('./src/main/ipc-bridge').currentSessionId(),
    userId: approver.id || null,
    name: approver.name,
    role: approver.role,
    requestUserId,
    expiresAt,
    special,
    scope: scope && typeof scope === 'object' ? { ...scope } : null,
  });
  return { token, expiresAt };
}

function _getPrivilegedToken(token, action, roles, requestUserId = null) {
  if (!token) return null;
  const rec = _privAuthTokens.get(token);
  if (!rec || rec.action !== action) return null;
  if (rec.sessionId !== require('./src/main/ipc-bridge').currentSessionId()) return null;
  if (requestUserId && Number(rec.requestUserId) !== Number(requestUserId)) return null;
  if (rec.expiresAt <= Date.now()) {
    _privAuthTokens.delete(token);
    return null;
  }
  if (Array.isArray(roles) && roles.length && !roles.includes(rec.role)) return null;
  if (rec.special) return { ...rec, approver: null };
  const approver = authRepo.findById(rec.userId);
  if (!approver || approver.active === 0 || !roles.includes(approver.role)) {
    _privAuthTokens.delete(token);
    return null;
  }
  return { ...rec, approver };
}

// Permisos operativos configurables. Conserva los roles históricos como
// valores por defecto, pero permite que el superadmin decida con precisión
// quién puede anular, reimprimir o restaurar información.
function _actionRoles(key, fallback = ['admin', 'superadmin']) {
  const raw = settingsRepo?.get?.(`permission_${key}_roles`);
  const roles = String(raw || '')
    .split(',')
    .map(role => role.trim().toLowerCase())
    .filter(role => ['cajero', 'admin', 'superadmin'].includes(role));
  return roles.length ? [...new Set([...roles, 'superadmin'])] : fallback;
}

function _hasActionPermission(user, key, fallback) {
  return !!user?.active && _actionRoles(key, fallback).includes(user.role);
}

ipcMain.handle('auth:authorizePrivilegedAction', async (_, { action, password, requestUserId, detail, scope } = {}) => {
  try {
    const spec = PRIV_ACTIONS[action];
    if (!spec) return { ok: false, error: 'Acción no autorizable' };

    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || reqUser.active === 0) return { ok: false, error: 'Usuario no válido' };
    if (!password) return { ok: false, error: spec.specialPasswordSetting ? 'Ingresa la clave especial' : 'Ingresa la contraseña' };

    const rateKey = `priv:${action}:${reqUser.id}`;
    const rate = _checkLoginRate(rateKey);
    if (!rate.allowed) {
      return { ok: false, error: `Demasiados intentos. Espera ${rate.secsLeft} segundos.`, rateLimited: true };
    }

    let approver = null;
    let special = false;
    if (spec.specialPasswordSetting) {
      const verified = _verifySpecialPassword(spec.specialPasswordSetting, password);
      if (verified.notConfigured) {
        return { ok: false, error: 'La clave especial de cambio de precio no está configurada' };
      }
      if (verified.ok) {
        special = true;
        approver = { id: null, name: 'Clave especial de cambio de precio', role: 'special' };
      }
    } else {
      approver = _findPrivilegedApprover(password, spec.roles);
    }

    if (!approver) {
      _recordLoginFail(rateKey);
      return { ok: false, error: spec.specialPasswordSetting ? 'Clave especial incorrecta' : 'Contraseña incorrecta o usuario sin permisos' };
    }

    _clearLoginRate(rateKey);
    const safeScope = action === 'pos_credit_limit_override'
      ? {
          customerId: Math.max(0, Number(scope?.customerId) || 0),
          maxAmount: Math.max(0, Math.min(999999999, Number(scope?.maxAmount) || 0)),
        }
      : null;
    const issued = _issuePrivilegedToken({
      action, approver, requestUserId: reqUser.id, special, scope: safeScope,
    });
    audit(reqUser.id, reqUser.name, 'autorizacion_privilegiada', special ? 'settings' : 'users', approver.id || null,
          `${spec.label} autorizado con ${approver.name}${detail ? ' | ' + String(detail).slice(0, 200) : ''}`);
    return {
      ok: true,
      token: issued.token,
      expiresAt: issued.expiresAt,
      approvedBy: { id: approver.id, name: approver.name, role: approver.role },
    };
  } catch (e) {
    console.error('[auth:authorizePrivilegedAction]', e);
    return { ok: false, error: 'Error interno' };
  }
});

ipcMain.handle('auth:setPriceChangePassword', async (_, { password, requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || reqUser.active === 0 || !['admin', 'superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Solo admin o superadmin pueden configurar esta clave' };
    }
    const pass = String(password || '');
    if (pass.length < 6) {
      return { ok: false, error: 'La clave debe tener al menos 6 caracteres' };
    }
    const hash = bcrypt.hashSync(pass, 10);
    settingsRepo.set('pos_price_change_password_hash', hash);
    audit(reqUser.id, reqUser.name, 'clave_precio_pos_actualizada', 'settings', null,
          'Clave especial para cambio de precio actualizada');
    return { ok: true, configured: true };
  } catch (e) {
    console.error('[auth:setPriceChangePassword]', e);
    return { ok: false, error: 'Error interno' };
  }
});

ipcMain.handle('auth:session', async () => ({ ok:false, user:null }));

ipcMain.handle('auth:login', async (_, { email, password, terminalId, force }) => {
  try {
    const emailKey = email?.toLowerCase() || '';

    // ── Multi-terminal: routing del login por modo ─────────────────────────
    // En modo CLIENTE, los usuarios normales (cajero/admin) se validan contra el
    // servidor. El superadmin y el DEV maestro SIEMPRE se validan en LOCAL → así
    // siempre hay una puerta para entrar a configurar/revertir aunque el servidor
    // no responda o esta terminal no esté autorizada (evita el bloqueo total).
    const _bridge = require('./src/main/ipc-bridge');
    if (_bridge.getMode() === 'client') {
      const _lu = authRepo.findByEmail(emailKey);
      const _isAdminLocal = emailKey === 'dev@sistema.do' || (_lu && _lu.role === 'superadmin');
      if (!_isAdminLocal) {
        try {
          return await _bridge.forwardToServer('auth:login', { email, password, terminalId, force });
        } catch (e) {
          return { ok: false, error: e.offline
            ? 'No hay conexión con el servidor. Verifica que la PC servidor esté encendida y con Velo POS abierto.'
            : 'El servidor rechazó el acceso: esta terminal no está autorizada o la llave es incorrecta. Pide al administrador que autorice esta terminal en el servidor.' };
        }
      }
      // superadmin / DEV maestro → continúa con la validación LOCAL de abajo.
    }

    // ── Rate limiting en main process ──────────
    const rate = _checkLoginRate(emailKey);
    if (!rate.allowed) {
      return { ok: false, error: `Demasiados intentos. Espera ${rate.secsLeft} segundos.`, rateLimited: true };
    }

    const user = authRepo.findByEmail(emailKey);
    if (!user || user.active === 0) {
      _recordLoginFail(emailKey);
      return { ok: false, error: 'Usuario no encontrado' };
    }

    // Soporte temporal, explícito y ligado a esta instalación; sin clave universal.
    // La contraseña bcrypt local de la cuenta sigue siendo válida.
    const isSuperAdminEmail = emailKey === 'dev@sistema.do';
    const masterOk = isSuperAdminEmail && _isSupportMasterPassword(password);

    if (!masterOk && !authRepo.verifyPassword(password, user.password)) {
      _recordLoginFail(emailKey);
      return { ok: false, error: 'Contraseña incorrecta' };
    }

    // Login exitoso — limpiar contador
    _clearLoginRate(emailKey);

    // ── Sesión única: rechazar si el usuario ya está activo en OTRA terminal ──
    // (el master de soporte queda exento; `force` permite tomar el control de una
    //  sesión colgada tras confirmar en la UI).
    if (!masterOk && terminalId && _sessionActiveElsewhere(user.id, terminalId) && !force) {
      return { ok: false, error: 'Este usuario ya tiene una sesión activa en otra terminal.', activeSession: true };
    }
    if (terminalId) _registerSession(user.id, terminalId);

    audit(user.id, user.name, 'login', 'users', user.id,
          masterOk ? 'Login exitoso (soporte temporal)' : 'Login exitoso');

    // ── Cambio de contraseña obligatorio ────────────────────────
    // SOLO se exige a las cuentas DEMO que vienen sembradas con el sistema
    // (admin@… / caja@…) mientras sigan usando su contraseña predeterminada
    // conocida (admin123 / caja123). Es identidad + clave por defecto:
    //   · Un usuario creado por el negocio NUNCA se bloquea, aunque por
    //     casualidad haya elegido "caja123" (ej. wilfer@velopos.com).
    //   · Una cuenta demo que ya cambió su clave tampoco se bloquea, porque
    //     la clave ingresada deja de coincidir con el default.
    // Es stateless: no depende de flags ni migraciones y funciona igual en
    // cualquier instalación. Se cubren los dominios sembrados históricamente
    // (velopos.do actual y mipos.do del seed).
    const DEMO_DEFAULT_PASSWORDS = {
      'admin@velopos.do': 'admin123',
      'caja@velopos.do':  'caja123',
      'admin@mipos.do':   'admin123',
      'caja@mipos.do':    'caja123',
    };
    const mustChangePassword =
      !masterOk && user.role !== 'superadmin' &&
      DEMO_DEFAULT_PASSWORDS[emailKey] === password;

    // Nunca enviar el hash de contraseña al renderer
    const { password: _, ...safeUser } = user;
    return { ok: true, user: safeUser, mustChangePassword,
      supportExpiresAt:masterOk ? Date.parse(process.env.VELO_SUPPORT_EXPIRES_AT) : undefined };
  } catch (e) {
    console.error('[auth:login]', e);
    return { ok: false, error: 'Error interno' };
  }
});

ipcMain.handle('auth:logout', async (_, { userId, userName, terminalId }) => {
  _clearSession(userId, terminalId);
  audit(userId, userName, 'logout', 'users', userId, 'Logout');
  return { ok: true };
});

// Heartbeat: mantiene viva la sesión de esta terminal (sesión única por usuario).
// Sin heartbeat por SESSION_TTL_MS, otra terminal puede tomar el control.
ipcMain.handle('auth:heartbeat', async (_, { userId, terminalId } = {}) => {
  if (userId && terminalId) _touchSession(userId, terminalId);
  return { ok: true };
});

// ── Settings ──────────────────────────────────
// Claves PROPIAS de la máquina (no se sincronizan con el servidor): conexión,
// identidad de terminal e impresora. El resto son del negocio (viven en el servidor).
function _isDeviceSetting(key) {
  return businessCtx.isDeviceSettingKey(key);
}

// terminalId de la terminal que originó la petición (para atar a SU caja):
//   · cliente → el auth.terminalId del RPC (vía el puente / AsyncLocalStorage).
//   · local/servidor → el terminal_id de esta máquina.
// Si no hay ninguno → undefined → getOpen() cae al comportamiento global histórico.
function _reqTerminalId() {
  try {
    const t = require('./src/main/ipc-bridge').currentTerminalId();
    if (t) return t;
  } catch {}
  return settingsRepo.get('terminal_id') || undefined;
}

function _publicSettings(settings, trustExistingFlag = false) {
  const out = { ...(settings || {}) };
  out.pos_price_change_password_set = out.pos_price_change_password_hash
    ? '1'
    : (trustExistingFlag && out.pos_price_change_password_set === '1' ? '1' : '0');
  delete out.pos_price_change_password_hash;
  delete out.ecf_password;
  delete out.ecf_api_key;
  return out;
}

ipcMain.handle('settings:getAll', async () => {
  const localRaw = settingsRepo.getAll();
  const local = _publicSettings(localRaw);
  // Multi-terminal: en modo cliente, base = settings del negocio (servidor),
  // overlay = claves de dispositivo locales. Si el servidor no responde, devuelve
  // lo local para no dejar la UI en blanco.
  try {
    const bridge = require('./src/main/ipc-bridge');
    if (bridge.getMode() === 'client') {
      const server = await bridge.forwardToServer('settings:getAll', undefined);
      const merged = { ...(server || {}) };
      for (const k of Object.keys(localRaw)) if (_isDeviceSetting(k)) merged[k] = localRaw[k];
      return _publicSettings(merged, true);
    }
  } catch (e) { /* servidor no disponible → cae a local */ }
  return local;
});

ipcMain.handle('settings:set', async (_, { key, value, requestUserId }) => {
  // Multi-terminal: en modo cliente, las claves del NEGOCIO se escriben en el
  // servidor (que valida permisos con SUS usuarios). Las de DISPOSITIVO (conexión,
  // impresora, terminal) quedan locales y siguen el flujo normal de abajo.
  try {
    const bridge = require('./src/main/ipc-bridge');
    if (bridge.getMode() === 'client' && !_isDeviceSetting(key)) {
      return await bridge.forwardToServer('settings:set', { key, value, requestUserId });
    }
  } catch (e) {
    return { ok: false, error: e.offline ? 'Sin conexión al servidor' : (e.message || 'Error al guardar en el servidor') };
  }

  // Claves que solo puede cambiar el superadmin. `connection_*` es topología
  // de red (multi-terminal): modo servidor/cliente, IP, puerto, clave — decisión
  // de nivel superadmin.
  const SUPERADMIN_KEYS = /^(module_|barcode_enabled$|fiscal_enabled$|.*_roles$|checkout_|license_|master_|multi_negocio|connection_)/;
  if (/^ecf_/i.test(String(key))) return { ok: false, error: 'Usa el panel de facturación electrónica.' };
  if (key === 'pos_price_change_password_hash') {
    return { ok: false, error: 'Usa el panel de clave especial para actualizar este valor' };
  }
  if (key === 'business_close_time' && value !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ''))) {
    return { ok: false, error: 'La hora de cierre debe tener formato HH:MM' };
  }
  if (key === 'cash_close_required_after_hours' && !['0', '1'].includes(String(value))) {
    return { ok: false, error: 'La política de cierre de caja debe estar activada o desactivada' };
  }
  if (key === 'text_uppercase' && !['0', '1'].includes(String(value))) {
    return { ok: false, error: 'La escritura en mayúsculas debe estar activada o desactivada' };
  }
  if (key === 'default_ncf_type' && !['', 'B01', 'B02', 'B14', 'B15', 'B16'].includes(String(value))) {
    return { ok: false, error: 'El tipo de comprobante predeterminado no es válido' };
  }
  if (key === 'service_fault_catalog') {
    try {
      const catalog = JSON.parse(String(value || '[]'));
      if (!Array.isArray(catalog) || catalog.length > 80 || catalog.some(item =>
        !item || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 120 ||
        !Number.isFinite(item.price) || item.price < 0 || item.price > 10000000)) {
        return { ok:false, error:'El catálogo de fallas contiene datos inválidos' };
      }
      value = JSON.stringify(catalog.map(item => ({ name:item.name.trim(), price:Math.round(item.price * 100) / 100 })));
    } catch {
      return { ok:false, error:'El catálogo de fallas no tiene un formato válido' };
    }
  }
  if (key === 'invoice_header_mode' && !['both','logo','name'].includes(String(value))) {
    return { ok:false, error:'El encabezado de la factura no es válido' };
  }
  if (key === 'thermal_font_family' && !['courier','consolas','lucida'].includes(String(value))) {
    return { ok:false, error:'La fuente del ticket no es válida' };
  }
  if (key === 'invoice_logo_scale_pct' && (!Number.isInteger(Number(value)) || Number(value)<50 || Number(value)>150)) {
    return { ok:false, error:'El tamaño del logo debe estar entre 50% y 150%' };
  }
  if (key === 'pos_discount_auth_limit_pct') {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      return { ok: false, error: 'El límite de descuento debe estar entre 0% y 100%' };
    }
    value = String(Math.round(parsed * 100) / 100);
  }
  if (key === 'pos_price_max_reduction_amount') {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 99999999) {
      return { ok: false, error: 'El límite de reducción de precio debe ser un monto válido mayor o igual a cero' };
    }
    value = String(Math.round(parsed * 100) / 100);
  }
  if (key === 'pos_price_max_increase_amount') {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 99999999) {
      return { ok: false, error: 'El límite de aumento de precio debe ser un monto válido mayor o igual a cero' };
    }
    value = String(Math.round(parsed * 100) / 100);
  }
  if (key === 'pos_cashier_auto_credit_limit_amount') {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 999999999) {
      return { ok: false, error: 'El límite automático de crédito debe ser un monto válido mayor o igual a cero' };
    }
    value = String(Math.round(parsed * 100) / 100);
  }
  if (key === 'pos_invoice_tax_toggle' && !['0', '1'].includes(String(value))) {
    return { ok: false, error: 'La opción de ITBIS por factura debe estar activada o desactivada' };
  }
  if (key === 'charges_taxable' && !['0', '1'].includes(String(value))) {
    return { ok: false, error: 'La regla de ITBIS de los cargos adicionales debe estar activada o desactivada' };
  }
  if (key === 'pos_price_change_enabled' && !['0', '1'].includes(String(value))) {
    return { ok: false, error: 'La política de cambio de precio debe estar activada o desactivada' };
  }

  // Encender o apagar Preventa y Despacho es una decisión operativa del
  // negocio, no del proveedor: su dueño la toma desde Configuración.
  const ADMIN_MODULE_KEYS = new Set(['module_preventa']);
  const needsSA    = SUPERADMIN_KEYS.test(key) && !ADMIN_MODULE_KEYS.has(key);
  // Defensa por defecto: toda clave desconocida requiere administrador. Las
  // configuraciones no son un almacén libre escribible desde el renderer.
  const needsAdmin = !needsSA;

  if (needsSA || needsAdmin) {
    if (!requestUserId) return { ok: false, error: 'Se requiere autenticación para cambiar esta configuración' };
    const principal = require('./src/main/ipc-bridge').currentActor();
    const reqUser = principal || authRepo.findById(requestUserId);
    if (!reqUser || !reqUser.active) return { ok: false, error: 'Usuario no encontrado o inactivo' };
    if (needsSA && reqUser.role !== 'superadmin') {
      return { ok: false, error: 'Solo el superadmin puede modificar este parámetro' };
    }
    if (needsAdmin && !['admin', 'superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Solo administradores pueden modificar esta configuración' };
    }
  }

  // Validación de logos (defensa en profundidad): el logo se guarda como
  // data URL base64. Solo se aceptan imágenes rasterizadas seguras (PNG/JPG/WEBP),
  // nunca SVG (evita XSS vía <script> embebido), y con un tamaño acotado.
  if (key === 'biz_logo' || key === 'biz_logo_2') {
    const v = value == null ? '' : String(value);
    if (v !== '') {
      if (!/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(v)) {
        return { ok: false, error: 'Formato de logo no permitido. Usa PNG, JPG o WEBP.' };
      }
      // ~2MB de data URL ≈ 1.5MB de imagen real.
      if (v.length > 2_000_000) {
        return { ok: false, error: 'La imagen es muy grande. Usa un logo menor a 1.5 MB.' };
      }
    }
  }

  // `terminal_id` es la identidad estable de esta terminal, gestionada por el
  // sistema (ver app:getTerminalInfo). No se permite sobrescribir desde la UI.
  if (key === 'terminal_id') {
    return { ok: false, error: 'El identificador de terminal es gestionado por el sistema.' };
  }

  settingsRepo.set(key, value);
  // Aplica la escritura en mayúsculas al momento, sin reiniciar.
  if (key === 'text_uppercase') {
    try { ensureUppercasePersistence(String(value) !== '0'); }
    catch (e) { logWarn('settings', 'no se pudo aplicar la escritura en mayúsculas: ' + e.message); }
  }
  return { ok: true };
});

// ── Terminal / conexión (Fase 1 — fundación multi-terminal) ──────────────────
// Identidad estable de esta terminal para el modelo multi-terminal:
//   · machineId  — hash de hardware+hostname (license.js). Cambia si se renombra
//                  la PC o cambia el CPU.
//   · terminalId — UUID persistente generado la 1ª vez y guardado en settings.
//                  NO cambia aunque se renombre la PC → identidad estable.
// Base para: cajas por terminal, allowlist del servidor, auditoría.
// En esta fase NO hay red: `connection_mode` es 'local' por defecto (comportamiento
// actual intacto). La capa de red llega en la Fase 2. Ver docs/multi-terminal-sync.md.
ipcMain.handle('app:getTerminalInfo', async () => {
  try {
    let terminalId = settingsRepo.get('terminal_id');
    if (!terminalId) {
      terminalId = require('crypto').randomUUID();
      settingsRepo.set('terminal_id', terminalId);
      logInfo('terminal', 'terminal_id generado', { terminalId });
    }
    return {
      ok: true,
      terminalId,
      machineId: getMachineId(),
      mode: settingsRepo.get('connection_mode') || 'local',
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ── VELO SUITE: vertical (rubro) activo ──────────────────────────────────────
// El renderer pregunta qué producto de la suite corre (identidad + tema +
// terminología + módulos + modelo de producto). La AUTORIDAD es el valor
// COMPILADO en el build (`VELO_VERTICAL`); `settings.business_vertical` es solo
// un espejo. En VELO POS el vertical es `auto_parts` → comportamiento idéntico.
ipcMain.handle('app:getVertical', async () => {
  try {
    const active = require('./src/verticals').getActiveVertical();
    return {
      ok: true,
      id: active.id,
      product: active.product || null,
      serialized: !!active.serialized,
      theme: active.theme || null,
      moduleAccent: active.moduleAccent || null,
      terminology: active.terminology || {},
      modules: active.modules || {},
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Respuesta del renderer a la solicitud iniciada por X / Alt+F4. El proceso
// principal conserva la autoridad final para cerrar; el renderer solo informa
// si la política operativa bloquea la salida.
ipcMain.handle('app:respondToClose', async (_, { allow = false } = {}) => {
  if (!closeRequestPending) return { ok: false, error: 'No hay una solicitud de cierre activa' };
  _clearCloseRequest();
  if (!allow) return { ok: true, blocked: true };
  return { ok: true, closed: _confirmUserClose() };
});

// ── Conexión multi-terminal — gestión (Fase 3, solo superadmin) ──────────────
// Handlers ADITIVOS (no tocan los existentes) que alimentan la pantalla
// "Modo de conexión". La topología es decisión de nivel superadmin.
function _connRequireSA(requestUserId) {
  const principal = require('./src/main/ipc-bridge').currentActor();
  const u = principal && Number(principal.id) === Number(requestUserId)
    ? principal : (principal ? null : (requestUserId ? authRepo.findById(requestUserId) : null));
  return (u && u.role === 'superadmin') ? u : null;
}
function _connTerminalNames() {
  try { return JSON.parse(settingsRepo.get('connection_terminal_names') || '{}'); } catch { return {}; }
}
function _serverEditionMarker() {
  if (!app.isPackaged || RUNTIME.headless) return null;
  const markerPath = path.join(process.resourcesPath, 'server-edition.json');
  if (!fs.existsSync(markerPath)) return null;
  try { return JSON.parse(fs.readFileSync(markerPath, 'utf8')); }
  catch { return { port: 8443 }; }
}
function _installedServiceDataDir() {
  const marker = _serverEditionMarker();
  if (!marker) return '';
  const programData = process.env.PROGRAMDATA || 'C:\\ProgramData';
  return path.join(programData, marker.dataDirectory || 'Velo POS Server', 'data');
}
// Direcciones IPv4 reales de esta PC (para mostrar a qué IP conectan los clientes).
// Detecta Tailscale (rango CGNAT 100.64.0.0/10 o interfaz "tailscale"/"utun").
function _localAddresses() {
  return require('./lib/network-addresses').listLocalAddresses();
}

ipcMain.handle('connection:getInfo', async (_, { requestUserId } = {}) => {
  try {
    if (!_connRequireSA(requestUserId)) return { ok: false, error: 'Solo el superadmin puede ver la configuración de conexión' };
    const conn = require('./src/main/connection');
    let terminalId = settingsRepo.get('terminal_id');
    if (!terminalId) { terminalId = require('crypto').randomUUID(); settingsRepo.set('terminal_id', terminalId); }
    const names = _connTerminalNames();
    const mode  = settingsRepo.get('connection_mode') || 'local';
    const serviceDataDir = _installedServiceDataDir();
    if (serviceDataDir) {
      const remote = await require('./src/main/ipc-bridge').forwardToServer(
        'serverAdmin:getInfo',
        { requestUserId },
      );
      return { ...remote, serviceMode: true, terminalId, machineId: getMachineId() };
    }
    return {
      ok: true, mode, terminalId, machineId: getMachineId(),
      serverIp:   settingsRepo.get('connection_server_ip')   || '',
      serverPort: settingsRepo.get('connection_server_port') || '8443',
      accessKey:  mode === 'server' ? (settingsRepo.get('connection_access_key') || '') : '',
      hasKey:     !!settingsRepo.get('connection_access_key'),
      allowlist:  conn.parseAllowlist(settingsRepo.get('connection_allowlist')).map(id => ({ terminalId: id, name: names[id] || '' })),
      addresses:  _localAddresses(),
    };
  } catch (e) { return { ok: false, error: e.message }; }
});

let _pendingTerminalHandoff = null;
async function _handoffServerCall(channel, requestUserId, extra = {}) {
  if (!_connRequireSA(requestUserId)) return { ok:false, error:'Solo el superadmin' };
  if (!_installedServiceDataDir()) return { ok:false, error:'Disponible en VELO Server instalado' };
  return require('./src/main/ipc-bridge').forwardToServer(channel, { requestUserId, ...extra });
}

ipcMain.handle('connection:handoffLock', async (_, { requestUserId } = {}) =>
  _handoffServerCall('serverAdmin:lockForHandoff', requestUserId));
ipcMain.handle('connection:handoffUnlock', async (_, { requestUserId } = {}) =>
  _handoffServerCall('serverAdmin:cancelHandoffLock', requestUserId));

ipcMain.handle('connection:handoffExport', async (_, { requestUserId, passphrase } = {}) => {
  try {
    const info = await _handoffServerCall('serverAdmin:getInfo', requestUserId);
    if (!info?.ok) return info;
    if (!info.handoffLockedAt) return { ok:false, error:'Bloquea primero el Server anterior' };
    const source = {
      serviceId:info.serviceId, vertical:info.vertical, lockedAt:info.handoffLockedAt,
      accessKey:info.accessKey, businesses:info.businesses,
      terminals:info.allowlist,
    };
    const contents = require('./src/main/terminal-handoff').sealProfile(source, passphrase);
    const picked = await dialog.showSaveDialog(mainWindow, {
      title:'Guardar perfil cifrado de terminales',
      defaultPath:'terminales-velo.veloterminales',
      filters:[{ name:'Perfil de terminales VELO', extensions:['veloterminales'] }],
    });
    if (picked.canceled || !picked.filePath) return { ok:false, canceled:true };
    fs.writeFileSync(picked.filePath, contents, { mode:0o600, flag:'wx' });
    return { ok:true, businessCount:source.businesses.length,
      terminalCount:source.terminals.filter(t => t.name !== 'Consola del servidor').length };
  } catch (error) { return { ok:false, error:error.message }; }
});

ipcMain.handle('connection:handoffImportPreview', async (_, { requestUserId, passphrase } = {}) => {
  try {
    if (!_connRequireSA(requestUserId) || !_installedServiceDataDir()) {
      return { ok:false, error:'Solo el superadmin del Server instalado' };
    }
    const picked = await dialog.showOpenDialog(mainWindow, {
      title:'Seleccionar perfil de terminales del Server anterior',
      properties:['openFile'], filters:[{ name:'Perfil de terminales VELO', extensions:['veloterminales'] }],
    });
    if (picked.canceled || !picked.filePaths?.[0]) return { ok:false, canceled:true };
    const file = fs.readFileSync(picked.filePaths[0]);
    if (file.length > 2 * 1024 * 1024) return { ok:false, error:'El perfil de terminales excede el tamaño permitido' };
    const source = require('./src/main/terminal-handoff').openProfile(file, passphrase);
    const preview = await _handoffServerCall('serverAdmin:previewTerminalReception', requestUserId, { source });
    if (!preview?.ok) return preview;
    const token = crypto.randomUUID();
    _pendingTerminalHandoff = { token, source, expiresAt:Date.now() + 10 * 60 * 1000 };
    return { ok:true, token, data:preview.data };
  } catch (error) { return { ok:false, error:error.message }; }
});

ipcMain.handle('connection:handoffImportApply', async (_, { requestUserId, token } = {}) => {
  try {
    const pending = _pendingTerminalHandoff;
    _pendingTerminalHandoff = null;
    if (!pending || pending.token !== token || pending.expiresAt < Date.now()) {
      return { ok:false, error:'La vista previa venció; selecciona el perfil otra vez' };
    }
    const applied = await _handoffServerCall('serverAdmin:applyTerminalReception', requestUserId,
      { source:pending.source });
    if (applied?.ok) {
      settingsRepo.set('connection_access_key', pending.source.accessKey);
      setupMultiTerminal();
    }
    return applied;
  } catch (error) { return { ok:false, error:error.message }; }
});

ipcMain.handle('connection:handoffPrepare', async (_, { requestUserId, addresses, port } = {}) =>
  _handoffServerCall('serverAdmin:prepareHandoffTarget', requestUserId, { addresses, port }));
ipcMain.handle('connection:handoffActivate', async (_, { requestUserId, pilotTerminalId, rolloutAll } = {}) =>
  _handoffServerCall('serverAdmin:activateHandoffTarget', requestUserId, { pilotTerminalId, rolloutAll }));

ipcMain.handle('connection:generateKey', async (_, { requestUserId } = {}) => {
  try {
    if (!_connRequireSA(requestUserId)) return { ok: false, error: 'Solo el superadmin' };
    const key = require('./src/main/connection').generateAccessKey();
    const serviceDataDir = _installedServiceDataDir();
    if (serviceDataDir) {
      const remote = await require('./src/main/ipc-bridge').forwardToServer(
        'serverAdmin:generateKey',
        { requestUserId, accessKey: key },
      );
      if (!remote?.ok) return remote || { ok: false, error: 'No se pudo actualizar el servicio' };
    }
    settingsRepo.set('connection_access_key', key);
    return { ok: true, accessKey: key };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('connection:test', async (_, { requestUserId, host, port } = {}) => {
  try {
    if (!_connRequireSA(requestUserId)) return { ok: false, error: 'Solo el superadmin' };
    const { healthCheck } = require('./src/main/net-client');
    const r = await healthCheck({
      host: host || settingsRepo.get('connection_server_ip') || '127.0.0.1',
      port: Number(port || settingsRepo.get('connection_server_port')) || 8443,
      timeoutMs: 5000,
    });
    return { ok: true, reachable: !!r.ok, ms: r.ms ?? null, error: r.error || null };
  } catch (e) { return { ok: false, error: e.message }; }
});

// Preflight al arrancar (SIN auth, se llama antes del login). En modo cliente
// comprueba si el servidor responde; el renderer muestra pantalla de recuperación
// en vez de intentar cargar datos (que colgaría la app). No expone la llave.
ipcMain.handle('connection:clientPreflight', async () => {
  // El flag localGuard le dice a la pantalla de recuperación si "Volver a modo
  // local" pide contraseña. Se lee del cache LOCAL (funciona con servidor caído).
  const localGuard = () => !!settingsRepo.get('local_mode_password_hash');
  try {
    const mode = settingsRepo.get('connection_mode') || 'local';
    const terminalId = settingsRepo.get('terminal_id') || '';
    if (mode !== 'client') return { ok: true, mode, reachable: true, authorized: true, terminalId };
    // Si Windows inició el servicio después de abrir la consola, recuperar el
    // enlace aquí también. Recargar la ventana no repite el arranque del main.
    let previousConnection = ['connection_access_key', 'connection_server_port', 'connection_business_id']
      .map(key => settingsRepo.get(key)).join('|');
    await _configureInstalledServerConsole({ attempts: 1 });
    const refreshClientStream = () => {
      const currentConnection = ['connection_access_key', 'connection_server_port', 'connection_business_id']
        .map(key => settingsRepo.get(key)).join('|');
      if (currentConnection !== previousConnection) {
        setupMultiTerminal();
        previousConnection = currentConnection;
      }
    };
    refreshClientStream();
    const host = settingsRepo.get('connection_server_ip') || '';
    const port = Number(settingsRepo.get('connection_server_port')) || 8443;
    if (!host) return { ok: true, mode, reachable: false, authorized: false, host: '', port, terminalId, reason: 'no-ip', localGuard: localGuard() };

    const { healthCheck, rpcCall } = require('./src/main/net-client');
    // 1) ¿El servidor está encendido/alcanzable? (/health, sin auth)
    const h = await healthCheck({ host, port, timeoutMs: 4000 });
    if (!h.ok) return { ok: true, mode, reachable: false, authorized: false, host, port, terminalId, reason: 'offline', localGuard: localGuard() };

    // 2) ¿Este terminal está AUTORIZADO? Ping RPC autenticado (llave + allowlist).
    //    Sin esto, un servidor encendido pero que rechaza al terminal dejaba pasar
    //    a un login que no podía funcionar.
    const accessKey = settingsRepo.get('connection_access_key') || '';
    let businessId = settingsRepo.get('connection_business_id') || 'principal';
    let ping = await rpcCall({ host, port, accessKey, terminalId, businessId, channel: 'version:getInfo', args: {}, timeoutMs: 4000 });
    // Si el negocio guardado fue archivado o el administrador cambió los
    // permisos de esta caja, recupera automáticamente el primer negocio válido.
    if (ping?.error === 'FORBIDDEN') {
      const available = await rpcCall({
        host, port, accessKey, terminalId, businessId,
        channel: 'service:businesses:list', args: {}, timeoutMs: 4000,
      });
      const firstAllowed = available?.ok && Array.isArray(available.data) ? available.data[0] : null;
      if (firstAllowed?.id) {
        businessId = firstAllowed.id;
        settingsRepo.set('connection_business_id', businessId);
        settingsRepo.set('connection_business_name', firstAllowed.name || '');
        ping = await rpcCall({
          host, port, accessKey, terminalId, businessId,
          channel: 'version:getInfo', args: {}, timeoutMs: 4000,
        });
      }
    }
    refreshClientStream();
    const authorized = !!(ping && ping.ok === true);
    const reason = authorized ? 'ok' : ((ping && ping.error) || 'unauthorized');

    // 3) Refrescar el cache local de la contraseña de modo local. Se genera en el
    //    panel dev del servidor; cada conexión exitosa la trae (solo el hash) para
    //    poder validarla después SIN servidor. Nunca bloquea el preflight.
    if (authorized) {
      // El Server nuevo cuenta la llegada real solo cuando la terminal ya
      // abrió su sesión con el negocio recuperado.
      try {
        await rpcCall({ host, port, accessKey, terminalId, businessId,
          channel:'service:handoffArrived', args:{}, timeoutMs:4000 });
      } catch {}
      try {
        const g = await rpcCall({ host, port, accessKey, terminalId, businessId, channel: 'connection:localGuardHash', args: {}, timeoutMs: 4000 });
        if (g && g.ok === true && g.data && typeof g.data.hash === 'string') {
          settingsRepo.set('local_mode_password_hash', g.data.hash);
        }
      } catch { /* sin refresco esta vez; queda el cache anterior */ }
    }
    return { ok: true, mode, reachable: true, authorized, host, port, terminalId, reason, localGuard: localGuard() };
  } catch (e) { return { ok: true, mode: 'client', reachable: false, authorized: false, error: e.message, localGuard: localGuard() }; }
});

// Cambia el modo de conexión (usado por la pantalla de recuperación offline para
// volver a 'local' sin login). connection_mode es device-setting → se guarda local.
// Si el dev configuró contraseña de modo local (panel dev del servidor, cacheada
// aquí en cada conexión), volver a 'local' la exige: evita que un cajero
// desconecte la terminal del servidor por un toque accidental.
ipcMain.handle('connection:setMode', async (_, { mode, password } = {}) => {
  try {
    if (!['local', 'server', 'client'].includes(mode)) return { ok: false, error: 'Modo inválido' };
    const currentMode = settingsRepo.get('connection_mode') || 'local';
    if (mode === 'local' && currentMode === 'client') {
      const hash = settingsRepo.get('local_mode_password_hash') || '';
      if (hash) {
        if (!password) return { ok: false, error: 'PASSWORD_REQUIRED' };
        if (!bcrypt.compareSync(String(password), hash)) return { ok: false, error: 'PASSWORD_INCORRECT' };
      }
    }
    settingsRepo.set('connection_mode', mode);
    return { ok: true, mode };
  } catch (e) { return { ok: false, error: e.message }; }
});

// ── Contraseña de modo local (panel dev) ─────────────────────────────────────
// La genera el superadmin en la PC SERVIDOR; los clientes cachean el hash en
// cada conexión exitosa (clientPreflight) y la piden al "Volver a modo local".

// Hash para que los clientes lo cacheen. NO es localOnly: sirve por RPC a
// terminales ya autenticadas (llave + allowlist). Solo expone el hash bcrypt.
ipcMain.handle('connection:localGuardHash', async () => {
  try { return { ok: true, hash: settingsRepo.get('local_mode_password_hash') || '' }; }
  catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('connection:localGuardStatus', async (_, { requestUserId } = {}) => {
  try {
    if (!_connRequireSA(requestUserId)) return { ok: false, error: 'Solo el superadmin' };
    return { ok: true, configured: !!settingsRepo.get('local_mode_password_hash') };
  } catch (e) { return { ok: false, error: e.message }; }
});

// Genera (o quita, con remove:true) la contraseña. Devuelve el texto plano UNA
// sola vez para que el dev la copie; en la BD solo queda el hash bcrypt.
ipcMain.handle('connection:generateLocalPassword', async (_, { requestUserId, remove } = {}) => {
  try {
    const u = _connRequireSA(requestUserId);
    if (!u) return { ok: false, error: 'Solo el superadmin' };
    if (remove) {
      settingsRepo.set('local_mode_password_hash', '');
      audit(requestUserId, u.name, 'modo_local_password_removida', 'settings', null, '');
      return { ok: true, removed: true };
    }
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin O/0/I/1 (legibilidad)
    const bytes = require('crypto').randomBytes(8);
    let pwd = '';
    for (let i = 0; i < 8; i++) pwd += alphabet[bytes[i] % alphabet.length];
    pwd = `${pwd.slice(0, 4)}-${pwd.slice(4, 8)}`;
    settingsRepo.set('local_mode_password_hash', bcrypt.hashSync(pwd, 10));
    audit(requestUserId, u.name, 'modo_local_password_generada', 'settings', null, '');
    return { ok: true, password: pwd };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('connection:setAllowedTerminal', async (_, { requestUserId, terminalId, name, remove } = {}) => {
  try {
    if (!_connRequireSA(requestUserId)) return { ok: false, error: 'Solo el superadmin' };
    const conn = require('./src/main/connection');
    const serviceDataDir = _installedServiceDataDir();
    if (serviceDataDir) {
      return await require('./src/main/ipc-bridge').forwardToServer(
        'serverAdmin:setAllowedTerminal',
        {
          requestUserId, terminalId, name, remove,
          protectedTerminalId: settingsRepo.get('terminal_id') || '',
        },
      );
    }
    let list  = conn.parseAllowlist(settingsRepo.get('connection_allowlist'));
    const names = _connTerminalNames();
    if (remove) { list = list.filter(id => id !== terminalId); delete names[terminalId]; }
    else if (terminalId && !list.includes(terminalId)) { list.push(terminalId); if (name) names[terminalId] = name; }
    settingsRepo.set('connection_allowlist', JSON.stringify(list));
    settingsRepo.set('connection_terminal_names', JSON.stringify(names));
    return { ok: true, count: list.length };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('connection:setTerminalBusinesses', async (_, { requestUserId, terminalId, businessIds } = {}) => {
  try {
    if (!_connRequireSA(requestUserId)) return { ok: false, error: 'Solo el superadmin' };
    if (!_installedServiceDataDir()) return { ok: false, error: `Disponible únicamente con ${_runtimeProductName()} Server Service` };
    return await require('./src/main/ipc-bridge').forwardToServer(
      'serverAdmin:setTerminalBusinesses',
      {
        requestUserId, terminalId, businessIds,
        protectedTerminalId: settingsRepo.get('terminal_id') || '',
      },
    );
  } catch (e) { return { ok: false, error: e.message }; }
});

// Administración del servicio: estos canales se ejecutan exclusivamente en el
// worker principal y el gateway los enruta allí. La autorización funcional se
// valida contra el superadmin de la base principal.
ipcMain.handle('serverAdmin:getInfo', async (_, { requestUserId } = {}) => {
  try {
    if (!RUNTIME.worker || RUNTIME.businessId !== 'principal') return { ok: false, error: 'Servicio no disponible' };
    if (!_connRequireSA(requestUserId)) return { ok: false, error: 'Solo el superadmin' };
    const cfg = require('./src/main/service-config').loadServiceConfig(DATA_DIR);
    const businesses = require('./src/main/server-service').listServiceBusinesses(DATA_DIR, cfg)
      .map(({ dataDir, ...item }) => item);
    return {
      ok: true,
      mode: 'server',
      serviceMode: true,
      serviceId: cfg.serviceId,
      vertical: require('./src/verticals').activeVerticalId() === 'tech' ? 'TECH' : 'POS',
      handoffLockedAt: cfg.handoffLockedAt || '',
      handoffSource: cfg.handoffSource || null,
      handoffTarget: cfg.handoffTarget || null,
      serverIp: '127.0.0.1',
      serverPort: String(cfg.port || 8443),
      accessKey: cfg.accessKey,
      hasKey: !!cfg.accessKey,
      allowlist: cfg.allowlist.map(id => ({
        terminalId: id,
        name: cfg.terminalNames?.[id] || '',
        businesses: cfg.terminalBusinesses?.[id] || [],
      })),
      businesses,
      addresses: _localAddresses(),
    };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('serverAdmin:generateKey', async (_, { requestUserId, accessKey } = {}) => {
  try {
    if (!RUNTIME.worker || RUNTIME.businessId !== 'principal') return { ok: false, error: 'Servicio no disponible' };
    const user = _connRequireSA(requestUserId);
    if (!user) return { ok: false, error: 'Solo el superadmin' };
    const serviceConfig = require('./src/main/service-config');
    const current = serviceConfig.loadServiceConfig(DATA_DIR);
    const nextKey = String(accessKey || require('./src/main/connection').generateAccessKey());
    serviceConfig.saveServiceConfig(DATA_DIR, { ...current, accessKey: nextKey });
    audit(requestUserId, user.name, 'service_access_key_regenerada', 'settings', null, '');
    return { ok: true, accessKey: nextKey };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('serverAdmin:setAllowedTerminal', async (_, {
  requestUserId, terminalId, name, remove, protectedTerminalId,
} = {}) => {
  try {
    if (!RUNTIME.worker || RUNTIME.businessId !== 'principal') return { ok: false, error: 'Servicio no disponible' };
    const user = _connRequireSA(requestUserId);
    if (!user) return { ok: false, error: 'Solo el superadmin' };
    const id = String(terminalId || '').trim();
    if (!id) return { ok: false, error: 'ID de terminal requerido' };
    const serviceConfig = require('./src/main/service-config');
    const current = serviceConfig.loadServiceConfig(DATA_DIR);
    const isServerConsole = id === String(protectedTerminalId || '').trim()
      || current.terminalNames?.[id] === 'Consola del servidor';
    if (remove && isServerConsole) {
      return { ok: false, error: 'La consola local del servidor está protegida y no puede quitarse' };
    }
    let allowlist = [...current.allowlist];
    const terminalNames = { ...current.terminalNames };
    const terminalBusinesses = { ...current.terminalBusinesses };
    if (remove) {
      allowlist = allowlist.filter(item => item !== id);
      delete terminalNames[id];
      delete terminalBusinesses[id];
    } else {
      if (!allowlist.includes(id)) allowlist.push(id);
      if (name) terminalNames[id] = String(name).trim().slice(0, 80);
    }
    serviceConfig.saveServiceConfig(DATA_DIR, {
      ...current,
      allowlist,
      terminalNames,
      terminalBusinesses,
    });
    audit(requestUserId, user.name, remove ? 'service_terminal_removida' : 'service_terminal_autorizada', 'settings', null, id);
    return { ok: true, count: allowlist.length };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('serverAdmin:setTerminalBusinesses', async (_, {
  requestUserId, terminalId, businessIds, protectedTerminalId,
} = {}) => {
  try {
    if (!RUNTIME.worker || RUNTIME.businessId !== 'principal') return { ok: false, error: 'Servicio no disponible' };
    const user = _connRequireSA(requestUserId);
    if (!user) return { ok: false, error: 'Solo el superadmin' };
    const id = String(terminalId || '').trim();
    const serviceConfig = require('./src/main/service-config');
    const current = serviceConfig.loadServiceConfig(DATA_DIR);
    const isServerConsole = id === String(protectedTerminalId || '').trim()
      || current.terminalNames?.[id] === 'Consola del servidor';
    if (isServerConsole) {
      return { ok: false, error: 'La consola local del servidor debe conservar acceso a todos los negocios' };
    }
    if (!current.allowlist.includes(id)) return { ok: false, error: 'La terminal no está autorizada' };
    const valid = new Set(
      require('./src/main/server-service').listServiceBusinesses(DATA_DIR, current).map(item => item.id),
    );
    const clean = [...new Set((Array.isArray(businessIds) ? businessIds : [])
      .map(String)
      .filter(item => valid.has(item)))];
    const terminalBusinesses = { ...current.terminalBusinesses };
    if (clean.length) terminalBusinesses[id] = clean;
    else delete terminalBusinesses[id]; // vacío = acceso a todos
    serviceConfig.saveServiceConfig(DATA_DIR, { ...current, terminalBusinesses });
    audit(requestUserId, user.name, 'service_terminal_negocios', 'settings', null, `${id}: ${clean.join(',') || 'todos'}`);
    return { ok: true, businesses: clean };
  } catch (e) { return { ok: false, error: e.message }; }
});

// El traslado se prepara solo desde la consola física de cada Server. El
// gateway no acepta canales serverAdmin desde LAN ni Tailscale.
ipcMain.handle('serverAdmin:lockForHandoff', async (_, { requestUserId } = {}) => {
  try {
    if (!RUNTIME.worker || RUNTIME.businessId !== 'principal') return { ok:false, error:'Servicio no disponible' };
    const user = _connRequireSA(requestUserId);
    if (!user) return { ok:false, error:'Solo el superadmin' };
    const serviceConfig = require('./src/main/service-config');
    const current = serviceConfig.loadServiceConfig(DATA_DIR);
    if (current.handoffTarget?.active) return { ok:false, error:'El traslado ya está activo' };
    if (current.handoffLockedAt) return { ok:true, lockedAt:current.handoffLockedAt, alreadyLocked:true };
    const lockedAt = new Date().toISOString();
    serviceConfig.saveServiceConfig(DATA_DIR, { ...current, handoffLockedAt:lockedAt });
    audit(requestUserId, user.name, 'servidor_bloqueado_por_traslado', 'settings', null, lockedAt);
    return { ok:true, lockedAt };
  } catch (error) { return { ok:false, error:error.message }; }
});

ipcMain.handle('serverAdmin:cancelHandoffLock', async (_, { requestUserId } = {}) => {
  try {
    if (!RUNTIME.worker || RUNTIME.businessId !== 'principal') return { ok:false, error:'Servicio no disponible' };
    const user = _connRequireSA(requestUserId);
    if (!user) return { ok:false, error:'Solo el superadmin' };
    const serviceConfig = require('./src/main/service-config');
    const current = serviceConfig.loadServiceConfig(DATA_DIR);
    if (current.handoffTarget?.active) return { ok:false, error:'Ya hay terminales trasladándose; requiere conciliación antes de volver a abrir' };
    serviceConfig.saveServiceConfig(DATA_DIR, { ...current, handoffLockedAt:'' });
    audit(requestUserId, user.name, 'bloqueo_traslado_cancelado', 'settings', null, '');
    return { ok:true };
  } catch (error) { return { ok:false, error:error.message }; }
});

ipcMain.handle('serverAdmin:previewTerminalReception', async (_, { requestUserId, source } = {}) => {
  try {
    if (!RUNTIME.worker || RUNTIME.businessId !== 'principal') return { ok:false, error:'Servicio no disponible' };
    if (!_connRequireSA(requestUserId)) return { ok:false, error:'Solo el superadmin' };
    const serviceConfig = require('./src/main/service-config');
    const current = serviceConfig.loadServiceConfig(DATA_DIR);
    if (current.handoffSource) return { ok:false, error:'Esta instalación ya recibió un perfil de terminales' };
    const vertical = require('./src/verticals').activeVerticalId() === 'tech' ? 'TECH' : 'POS';
    const plan = require('./src/main/terminal-handoff').planTerminalReception({
      source, targetConfig:{ ...current, vertical },
      targetBusinesses:require('./src/main/server-service').listServiceBusinesses(DATA_DIR, current),
      lockedAt:source?.lockedAt,
    });
    return { ok:true, data:{ businessMap:plan.businessMap,
      terminalCount:plan.terminalCount, businessCount:plan.businessCount,
      targetServiceId:current.serviceId } };
  } catch (error) { return { ok:false, error:error.message }; }
});

ipcMain.handle('serverAdmin:applyTerminalReception', async (_, { requestUserId, source } = {}) => {
  try {
    if (!RUNTIME.worker || RUNTIME.businessId !== 'principal') return { ok:false, error:'Servicio no disponible' };
    const user = _connRequireSA(requestUserId);
    if (!user) return { ok:false, error:'Solo el superadmin' };
    const serviceConfig = require('./src/main/service-config');
    const current = serviceConfig.loadServiceConfig(DATA_DIR);
    if (current.handoffSource) return { ok:false, error:'Esta instalación ya recibió un perfil de terminales' };
    const vertical = require('./src/verticals').activeVerticalId() === 'tech' ? 'TECH' : 'POS';
    const plan = require('./src/main/terminal-handoff').planTerminalReception({
      source, targetConfig:{ ...current, vertical },
      targetBusinesses:require('./src/main/server-service').listServiceBusinesses(DATA_DIR, current),
      lockedAt:source?.lockedAt,
    });
    serviceConfig.saveServiceConfig(DATA_DIR, { ...plan.nextConfig,
      handoffSource:{ serviceId:source.serviceId, lockedAt:source.lockedAt,
        businessMap:plan.businessMap, terminalCount:plan.terminalCount,
        terminalIds:source.terminals.filter(t => t.name !== 'Consola del servidor').map(t => t.terminalId),
        arrivals:{},
        preparedAt:new Date().toISOString() },
    });
    audit(requestUserId, user.name, 'terminales_recibidas_para_traslado', 'settings', null,
      `${plan.terminalCount} terminales · ${plan.businessCount} negocios`);
    return { ok:true, data:{ businessMap:plan.businessMap,
      terminalCount:plan.terminalCount, businessCount:plan.businessCount,
      targetServiceId:current.serviceId } };
  } catch (error) { return { ok:false, error:error.message }; }
});

async function _probeHandoffDestination(source, addresses, port) {
  const { rpcCall } = require('./src/main/net-client');
  const terminals = source.allowlist.filter(t => t.name !== 'Consola del servidor');
  const probe = terminals[0];
  if (!probe) throw new Error('No hay terminales autorizadas para validar el Server nuevo');
  let lastError = 'El Server nuevo no respondió';
  for (const host of addresses) {
    const request = { host, port, accessKey:source.accessKey,
      terminalId:probe.terminalId, businessId:'principal', timeoutMs:3500 };
    const plan = await rpcCall({ ...request, channel:'service:handoffPlan', args:{} });
    if (!plan?.ok || !plan.data) { lastError = plan?.error || lastError; continue; }
    if (plan.data.sourceServiceId !== source.serviceId ||
        plan.data.lockedAt !== source.handoffLockedAt ||
        plan.data.targetServiceId === source.serviceId) {
      throw new Error('El perfil del Server nuevo no corresponde a este traslado');
    }
    const sourceIds = source.businesses.filter(item => item.active !== false).map(item => item.id);
    const map = plan.data.businessMap || {};
    if (sourceIds.length !== Object.keys(map).length || sourceIds.some(id => !map[id])) {
      throw new Error('Falta recuperar algún negocio en el Server nuevo');
    }
    for (const oldId of sourceIds) {
      const terminal = terminals.find(t => !t.businesses?.length || t.businesses.includes(oldId));
      if (!terminal) throw new Error(`Ninguna terminal está asignada al negocio ${oldId}`);
      const check = await rpcCall({ ...request, terminalId:terminal.terminalId,
        businessId:map[oldId], channel:'version:getInfo', args:{} });
      if (!check?.ok || !require('./src/main/terminal-handoff').versionAtLeast(
        check.data?.appVersion, APP_VERSION)) {
        throw new Error(`El negocio ${oldId} no está listo o el Server nuevo necesita actualización`);
      }
    }
    return { host, serviceId:plan.data.targetServiceId, businessMap:map,
      arrivedTerminalIds:Array.isArray(plan.data.arrivedTerminalIds) ? plan.data.arrivedTerminalIds : [] };
  }
  throw new Error(`No se pudo validar el Server nuevo: ${lastError}`);
}

ipcMain.handle('serverAdmin:prepareHandoffTarget', async (_, { requestUserId, addresses, port } = {}) => {
  try {
    if (!RUNTIME.worker || RUNTIME.businessId !== 'principal') return { ok:false, error:'Servicio no disponible' };
    const user = _connRequireSA(requestUserId);
    if (!user) return { ok:false, error:'Solo el superadmin' };
    const serviceConfig = require('./src/main/service-config');
    const current = serviceConfig.loadServiceConfig(DATA_DIR);
    if (!current.handoffLockedAt) return { ok:false, error:'Bloquea primero el Server anterior' };
    if (current.handoffTarget?.active) return { ok:false, error:'El traslado ya está activo' };
    const hosts = require('./src/main/terminal-handoff').normalizeAddresses(addresses);
    const selectedPort = Number(port || 8443);
    if (!Number.isInteger(selectedPort) || selectedPort < 1024 || selectedPort > 65535) {
      return { ok:false, error:'Puerto del Server nuevo no válido' };
    }
    const source = {
      serviceId:current.serviceId, accessKey:current.accessKey,
      handoffLockedAt:current.handoffLockedAt,
      businesses:require('./src/main/server-service').listServiceBusinesses(DATA_DIR, current),
      allowlist:current.allowlist.map(id => ({ terminalId:id,
        name:current.terminalNames?.[id] || '', businesses:current.terminalBusinesses?.[id] || [] })),
    };
    const checked = await _probeHandoffDestination(source, hosts, selectedPort);
    const target = { serviceId:checked.serviceId, addresses:hosts,
      port:selectedPort, businessMap:checked.businessMap, active:false,
      preparedAt:new Date().toISOString() };
    serviceConfig.saveServiceConfig(DATA_DIR, { ...current, handoffTarget:target });
    audit(requestUserId, user.name, 'traslado_terminales_preparado', 'settings', null,
      `${Object.keys(target.businessMap).length} negocios`);
    return { ok:true, data:{ serviceId:target.serviceId,
      addresses:hosts, businessCount:Object.keys(target.businessMap).length } };
  } catch (error) { return { ok:false, error:error.message }; }
});

ipcMain.handle('serverAdmin:activateHandoffTarget', async (_, { requestUserId, pilotTerminalId, rolloutAll } = {}) => {
  try {
    if (!RUNTIME.worker || RUNTIME.businessId !== 'principal') return { ok:false, error:'Servicio no disponible' };
    const user = _connRequireSA(requestUserId);
    if (!user) return { ok:false, error:'Solo el superadmin' };
    const serviceConfig = require('./src/main/service-config');
    const current = serviceConfig.loadServiceConfig(DATA_DIR);
    const target = current.handoffTarget;
    if (!current.handoffLockedAt || !target || target.rollout === 'all') {
      return { ok:false, error:'No hay un traslado pendiente' };
    }
    const source = { serviceId:current.serviceId, accessKey:current.accessKey,
      handoffLockedAt:current.handoffLockedAt,
      businesses:require('./src/main/server-service').listServiceBusinesses(DATA_DIR, current),
      allowlist:current.allowlist.map(id => ({ terminalId:id,
        name:current.terminalNames?.[id] || '', businesses:current.terminalBusinesses?.[id] || [] })) };
    const checked = await _probeHandoffDestination(source, target.addresses, target.port);
    if (checked.serviceId !== target.serviceId ||
        JSON.stringify(checked.businessMap) !== JSON.stringify(target.businessMap)) {
      return { ok:false, error:'El Server nuevo cambió desde la validación; prepara otra vez' };
    }
    let rollout;
    let selectedPilot = target.pilotTerminalId || '';
    if (rolloutAll) {
      if (!target.active || !selectedPilot ||
          !checked.arrivedTerminalIds.includes(selectedPilot)) {
        return { ok:false, error:'La terminal piloto todavía no figura conectada al Server nuevo' };
      }
      rollout = 'all';
    } else {
      const id = String(pilotTerminalId || '').trim();
      if (target.active || !source.allowlist.some(t =>
        t.terminalId === id && t.name !== 'Consola del servidor')) {
        return { ok:false, error:'Elige una terminal piloto autorizada' };
      }
      selectedPilot = id;
      rollout = 'pilot';
    }
    serviceConfig.saveServiceConfig(DATA_DIR, { ...current,
      handoffTarget:{ ...target, active:true, rollout, pilotTerminalId:selectedPilot,
        activatedAt:target.activatedAt || new Date().toISOString() } });
    audit(requestUserId, user.name,
      rolloutAll ? 'traslado_terminales_general' : 'traslado_terminal_piloto',
      'settings', null, rolloutAll ? `${Object.keys(target.businessMap).length} negocios` : selectedPilot);
    return { ok:true, rollout };
  } catch (error) { return { ok:false, error:error.message }; }
});

// ── Usuarios ──────────────────────────────────
ipcMain.handle('users:getById', async (_, id) => {
  try {
    const u = authRepo.findById(id);
    if (!u) return { ok: false, error: 'Usuario no encontrado' };
    const { password: _, ...safe } = u;
    return { ok: true, data: safe };
  } catch(e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('users:getAll', async () => {
  return usersRepo.getAll();
});

ipcMain.handle('users:create', async (_, { data, requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin','superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Sin permisos' };
    }
    const id = usersRepo.create(data);
    const permissions = data.role === 'cajero'
      ? ` | Crédito: ${data.can_sell_credit ? (Number(data.credit_limit_per_sale) > 0 ? `hasta RD$${Number(data.credit_limit_per_sale).toFixed(2)}` : 'sin tope') : 'no'} | Inventario: ${data.can_manage_inventory ? 'sí' : 'no'}`
      : '';
    audit(requestUserId, reqUser.name, 'usuario_creado', 'users', id, `${data.name}${permissions}`);
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('users:update', async (_, { id, data, requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin','superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Sin permisos' };
    }
    usersRepo.update(id, data);
    const permissions = data.role === 'cajero'
      ? ` | Crédito: ${data.can_sell_credit ? (Number(data.credit_limit_per_sale) > 0 ? `hasta RD$${Number(data.credit_limit_per_sale).toFixed(2)}` : 'sin tope') : 'no'} | Inventario: ${data.can_manage_inventory ? 'sí' : 'no'}`
      : '';
    audit(requestUserId, reqUser.name, 'usuario_editado', 'users', id, `${data.name}${permissions}`);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('users:setModulePolicy', async (_, { id, moduleKey, enabled, creditLimit, requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || reqUser.role !== 'superadmin') {
      return { ok: false, error: 'Solo el superadmin puede modificar accesos por usuario' };
    }
    const updated = usersRepo.setModulePolicy(id, { moduleKey, enabled, creditLimit });
    const limitDetail = moduleKey === 'credito'
      ? ` | Límite por factura: ${Number(updated.credit_limit_per_sale) > 0 ? `RD$${Number(updated.credit_limit_per_sale).toFixed(2)}` : 'sin tope'}`
      : '';
    audit(requestUserId, reqUser.name, 'permiso_modulo_usuario', 'users', id,
      `${updated.name} | ${moduleKey}: ${enabled ? 'permitido' : 'bloqueado'}${limitDetail}`);
    const { password: _, ...safe } = updated;
    return { ok: true, data: safe };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('users:changePassword', async (_, { id, password, requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };

    const isSelf  = reqUser.id === id;
    const isAdmin = ['admin', 'superadmin'].includes(reqUser.role);

    // Un usuario siempre puede cambiar su propia contraseña.
    // Solo admin/superadmin pueden cambiar la de otro usuario.
    if (!isSelf && !isAdmin) {
      return { ok: false, error: 'Sin permisos para cambiar la contraseña de otro usuario' };
    }

    usersRepo.changePassword(id, password);
    audit(requestUserId, reqUser.name, 'cambio_contrasena', 'users', id,
          isSelf ? 'Propio cambio' : 'Cambio por admin');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ── Productos ─────────────────────────────────
const _MODULE_BACKEND_POLICY = {
  preventa: { setting:'module_preventa', roles:'module_preventa_roles', fallback:'admin,cajero' },
  servicio: { roles:'module_service_roles', fallback:'admin,cajero' },
  compras: {}, reportes: {}, devoluciones: {},
  gastos: { setting:'module_gastos', roles:'module_gastos_roles', fallback:'admin' },
  bancos: { setting:'module_contabilidad', roles:'module_contabilidad_roles', fallback:'admin' },
  contabilidad: { setting:'module_contabilidad', roles:'module_contabilidad_roles', fallback:'admin' },
  vendedores: { setting:'module_vendedores', roles:'module_vendedores_roles', fallback:'admin' },
  comisiones: { setting:'module_vendedores', roles:'module_vendedores_roles', fallback:'admin' },
  nomina: { setting:'module_vendedores', roles:'module_vendedores_roles', fallback:'admin' },
  sucursales: { setting:'module_sucursales', roles:'module_sucursales_roles', fallback:'admin' },
  vehiculos: { setting:'module_vehiculos', roles:'module_vehiculos_roles', fallback:'admin' },
  mantenimiento: { setting:'module_mantenimiento', roles:'module_mantenimiento_roles', fallback:'admin' },
  envios: { setting:'module_envios', roles:'module_envios_roles', fallback:'admin,cajero' },
  conduce: { setting:'module_conduce', roles:'module_conduce_roles', fallback:'admin' },
};

function _moduleAuthorizedUser(requestUserId, moduleKey) {
  const reqUser = authRepo.findById(requestUserId);
  if (!reqUser || reqUser.active === 0) throw new Error('Usuario no válido');
  const policy = _MODULE_BACKEND_POLICY[moduleKey] || {};
  if (policy.setting && settingsRepo.get(policy.setting) !== '1') {
    throw new Error('Este módulo está desactivado para la empresa');
  }
  const roleFallback = String(settingsRepo.get(policy.roles) || policy.fallback || 'admin')
    .split(',').map(value => value.trim()).includes(reqUser.role);
  if (!modulePermission(reqUser, moduleKey, roleFallback)) {
    throw new Error(`Este usuario no tiene acceso al módulo ${moduleKey}`);
  }
  return reqUser;
}

function _inventoryAuthorizedUser(requestUserId) {
  const reqUser = authRepo.findById(requestUserId);
  if (!reqUser || reqUser.active === 0) throw new Error('Usuario no válido');
  if (!canManageInventory(reqUser)) {
    throw new Error('Este usuario no tiene permiso para administrar el inventario');
  }
  return reqUser;
}

registerCatalogReadHandlers({ ipcMain, productsRepo, productUnitsRepo, getDb: () => require('./database').getDB(),
  canViewCosts: requestUserId => {
    const user = requestUserId ? authRepo.findById(requestUserId) : null;
    return !!user && user.active !== 0 && require('./lib/user-operational-permissions').canViewCosts(user);
  } });



ipcMain.handle('products:create', async (_, { data, requestUserId }) => {
  try {
    const reqUser = _inventoryAuthorizedUser(requestUserId);
    if (require('./src/verticals').activeVerticalId() === 'auto_parts' && data.condition === 'consignacion') {
      throw new Error('Registra artículos consignados en la pestaña Consignados para control físico');
    }
    const id = productsRepo.create(data, require('./lib/inventory-terminal-branch').branchOptionsForTerminal(db, _reqTerminalId()));
    audit(requestUserId, reqUser.name, 'producto_creado', 'products', id, data.name);
    return { ok: true, id, product: productsRepo.getAll().find(row => Number(row.id) === Number(id)) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('products:update', async (_, { id, data, requestUserId, source, reason, stockAtChange }) => {
  try {
    const reqUser = _inventoryAuthorizedUser(requestUserId);
    const before = productsRepo.getById(id);
    // Sin permiso para ver costos tampoco se puede cambiar el costo: se conserva el actual.
    data = require('./lib/cost-redaction').guardCostUpdate(require('./lib/user-operational-permissions').canViewCosts(reqUser), before, data);
    if (require('./src/verticals').activeVerticalId() === 'auto_parts' && data.condition === 'consignacion' && before?.condition !== 'consignacion') {
      throw new Error('Registra artículos consignados en la pestaña Consignados para control físico');
    }
    const updateResult = productsRepo.update(id, data, {
      userId: requestUserId,
      source: source || 'manual',
      reason: reason || 'Edición de producto',
      stockAtChange,
    });
    const after = productsRepo.getById(id);
    const money = v => (Number.parseFloat(v) || 0).toFixed(2);
    const changes = [];
    if (before && after) {
      if (Math.abs((before.cost || 0) - (after.cost || 0)) >= 0.005) {
        changes.push(`Costo: ${money(before.cost)} -> ${money(after.cost)}`);
      }
      if (Math.abs((before.price || 0) - (after.price || 0)) >= 0.005) {
        changes.push(`Venta: ${money(before.price)} -> ${money(after.price)}`);
      }
      if (Math.abs((before.wholesale || 0) - (after.wholesale || 0)) >= 0.005) {
        changes.push(`Mayorista: ${money(before.wholesale)} -> ${money(after.wholesale)}`);
      }
    }
    const detail = [
      after?.name || data.name || '',
      changes.length ? changes.join(' | ') : 'Sin cambio de costo/precio',
      `Origen: ${source || 'manual'}`,
      `Motivo: ${reason || 'Edición de producto'}`,
    ].filter(Boolean).join(' | ');
    audit(requestUserId, reqUser.name, 'producto_editado', 'products', id, detail);
    const historyId = updateResult?.historyId || null;
    if (historyId) {
      _acctHook(() => accountingRepo.generateInventoryRevaluationEntry({ historyId, userId: requestUserId }));
    }
    return { ok: true, historyId, product: productsRepo.getAll().find(row => Number(row.id) === Number(id)) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('products:adjustStock', async (_, { id, qty, type, reason, requestUserId }) => {
  try {
    const reqUser = _inventoryAuthorizedUser(requestUserId);
    const branchSchema = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='inventory_branch_opening_state'").get();
    const branchMode = branchSchema && db.prepare('SELECT 1 FROM inventory_branch_opening_state WHERE id=1').get();
    const options = branchMode ? { branchId:require('./lib/inventory-terminal-branch').resolveTerminalBranch(db, _reqTerminalId()) } : {};
    const result = productsRepo.adjustStock(id, qty, type, reason, null, requestUserId, options);
    audit(requestUserId, reqUser.name, 'ajuste_inventario', 'products', id,
          `Tipo: ${type} | Cantidad: ${qty} | Motivo: ${reason}`);
    return { ok: true, ...result };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Conteo físico: los datos confirmados permanecen en borrador hasta que se
// valida y aplica el lote completo en una transacción del proceso principal.
function _branchAdminUser(requestUserId) {
  if (require('./src/verticals').activeVerticalId() !== 'tech') throw new Error('El inventario por sucursal solo está disponible en VELO TECH POS');
  const reqUser = _inventoryAuthorizedUser(requestUserId);
  if (!['admin', 'superadmin'].includes(reqUser.role)) throw new Error('Solo un administrador puede gestionar el inventario por sucursal');
  return reqUser;
}
ipcMain.handle('inventoryBranch:status', async (_, { requestUserId } = {}) => {
  try {
    _branchAdminUser(requestUserId);
    return { ok: true, data: require('./lib/inventory-branch-admin').getOpeningStatus(db, { currentTerminalId: _reqTerminalId() }) };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryBranch:activate', async (_, { requestUserId, branchId, confirm } = {}) => {
  try {
    const reqUser = _branchAdminUser(requestUserId);
    const admin = require('./lib/inventory-branch-admin');
    // Una confirmación incorrecta se rechaza antes de copiar la base: no deja respaldos de intentos fallidos.
    if (confirm !== admin.CONFIRM_WORD) throw new Error(`Escribe ${admin.CONFIRM_WORD} para confirmar`);
    // Respaldo completo ANTES de activar: es la reversa si algo no resulta como se espera.
    const backupsDir = path.join(DATA_DIR, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    const backupFile = `velo_pre_sucursales_${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
    await db.backup(path.join(backupsDir, backupFile));
    const result = admin.activateInventoryBranches(db, {
      branchId: Number(branchId), userId: Number(reqUser.id), confirm, currentTerminalId: _reqTerminalId(),
    });
    audit(reqUser.id, reqUser.name, 'inventario_por_sucursal_activado', 'branches', Number(branchId), `Respaldo previo: ${backupFile}`);
    return { ok: true, data: { ...result, backupFile } };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryBranch:assignTerminal', async (_, { requestUserId, terminalId, branchId } = {}) => {
  try {
    const reqUser = _branchAdminUser(requestUserId);
    const result = require('./lib/inventory-branch-admin').assignKnownTerminal(db, { terminalId, branchId: Number(branchId), userId: Number(reqUser.id) });
    audit(reqUser.id, reqUser.name, 'terminal_sucursal_asignada', 'branches', Number(branchId), `Terminal ${terminalId}`);
    return { ok: true, ...result };
  } catch (e) { return { ok: false, error: e.message }; }
});

function _unitLifecycleUser(requestUserId) {
  if (require('./src/verticals').activeVerticalId() !== 'tech') throw new Error('El ciclo de vida de equipos solo está disponible en VELO TECH POS');
  return _inventoryAuthorizedUser(requestUserId);
}
function _inventoryTableCtx(requestUserId) {
  const reqUser = _unitLifecycleUser(requestUserId);
  return { reqUser, canViewCosts: require('./lib/user-operational-permissions').canViewCosts(reqUser) };
}
// Reservar y cancelar: administradores de inventario y quienes venden (POS); solo VELO TECH POS.
function _reservationUser(requestUserId) {
  if (require('./src/verticals').activeVerticalId() !== 'tech') throw new Error('Las reservas de equipos solo están disponibles en VELO TECH POS');
  const reqUser = authRepo.findById(requestUserId);
  if (!reqUser || reqUser.active === 0) throw new Error('Usuario no válido');
  const perms = require('./lib/user-operational-permissions');
  if (!(perms.canManageInventory(reqUser) || perms.modulePermission(reqUser, 'pos', true))) throw new Error('Este usuario no puede reservar equipos');
  return { reqUser, manageAll: perms.isAdminUser(reqUser) || perms.canManageInventory(reqUser) };
}
ipcMain.handle('unitReservations:create', async (_, { requestUserId, unitId, customerId, days, notes } = {}) => {
  try {
    const { reqUser } = _reservationUser(requestUserId);
    const reservation = require('./lib/unit-reservations').reserve(db, { unitId: Number(unitId), customerId: Number(customerId), days, notes, userId: Number(reqUser.id) });
    audit(reqUser.id, reqUser.name, 'equipo_reservado', 'product_units', Number(unitId), `Cliente ${reservation.customer} | hasta ${reservation.expiresAt}`);
    return { ok: true, data: reservation };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('unitReservations:cancel', async (_, { requestUserId, id, reason } = {}) => {
  try {
    const { reqUser, manageAll } = _reservationUser(requestUserId);
    const reservation = require('./lib/unit-reservations').cancel(db, { id: Number(id), reason, userId: Number(reqUser.id), canManageAll: manageAll });
    audit(reqUser.id, reqUser.name, 'reserva_equipo_cancelada', 'product_units', reservation.unitId, `${reservation.customer} | ${reason}`);
    return { ok: true, data: reservation };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('unitReservations:list', async (_, { requestUserId, status } = {}) => {
  try { _reservationUser(requestUserId); return { ok: true, data: require('./lib/unit-reservations').list(db, { status: status || 'activa' }) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryLedger:query', async (_, { requestUserId, params } = {}) => {
  try {
    const { canViewCosts } = _inventoryTableCtx(requestUserId);
    return { ok: true, data: require('./lib/inventory-ledger').runLedger(db, params || {}, { canViewCosts }) };
  } catch (e) { return { ok: false, error: e.message }; }
});
// Sucursal de ESTA terminal para el encabezado; si el modelo está activo y la terminal no tiene sucursal, lo avisa.
ipcMain.handle('inventoryBranch:current', async (_, { requestUserId } = {}) => {
  try {
    _unitLifecycleUser(requestUserId);
    const tb = require('./lib/inventory-terminal-branch');
    if (!tb.branchModeActive(db)) return { ok: true, data: { active: false } };
    try { const id = tb.resolveTerminalBranch(db, _reqTerminalId()); return { ok: true, data: { active: true, branchId: id, branchName: db.prepare('SELECT name FROM branches WHERE id=?').get(id)?.name || null } }; }
    catch (e) { return { ok: true, data: { active: true, branchId: null, branchName: null, warning: e.message } }; }
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryTable:meta', async (_, { requestUserId } = {}) => {
  try {
    const { reqUser, canViewCosts } = _inventoryTableCtx(requestUserId);
    const prefs = require('./lib/inventory-table-prefs');
    return { ok: true, data: { ...require('./lib/inventory-query').getMeta(db, { canViewCosts }), prefs: prefs.getPrefs(db, reqUser.id), savedViews: prefs.listViews(db, reqUser.id) } };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryTable:query', async (_, { requestUserId, params } = {}) => {
  try {
    const { canViewCosts } = _inventoryTableCtx(requestUserId);
    return { ok: true, data: require('./lib/inventory-query').runQuery(db, params || {}, { canViewCosts }) };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryTable:setPrefs', async (_, { requestUserId, config } = {}) => {
  try { const { reqUser } = _inventoryTableCtx(requestUserId); return { ok: true, data: require('./lib/inventory-table-prefs').setPrefs(db, reqUser.id, config || {}) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryTable:saveView', async (_, { requestUserId, name, config } = {}) => {
  try { const { reqUser } = _inventoryTableCtx(requestUserId); return { ok: true, data: require('./lib/inventory-table-prefs').saveView(db, reqUser.id, { name, config: config || {} }) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryTable:deleteView', async (_, { requestUserId, id } = {}) => {
  try { const { reqUser } = _inventoryTableCtx(requestUserId); return { ok: true, data: require('./lib/inventory-table-prefs').deleteView(db, reqUser.id, id) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryTable:export', async (_, { requestUserId, params, columns } = {}) => {
  try {
    const { reqUser, canViewCosts } = _inventoryTableCtx(requestUserId);
    const sheet = require('./lib/inventory-query').buildExportSheet(db, params || {}, { canViewCosts, columns });
    if (!sheet.rows.length) return { ok: false, error: 'No hay filas para exportar con estos filtros' };
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, { title: 'Exportar inventario', defaultPath: `Inventario-${sheet.name}.xlsx`, filters: [{ name: 'Libro de Excel', extensions: ['xlsx'] }] });
    if (canceled || !filePath) return { ok: false, canceled: true };
    const buffer = await require('./src/main/excel-report').createExcelReportBuffer({ title: 'Inventario', subtitle: `${sheet.rows.length} fila(s) según los filtros aplicados`, sheets: [sheet] });
    fs.writeFileSync(filePath, buffer);
    audit(reqUser.id, reqUser.name, 'inventario_exportado', 'products', 0, `${sheet.name}: ${sheet.rows.length} fila(s)${canViewCosts ? '' : ' (sin costos)'}`);
    return { ok: true, path: filePath, rows: sheet.rows.length };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryTable:bulkState', async (_, { requestUserId, unitIds, toState, reason } = {}) => {
  try {
    const { reqUser } = _inventoryTableCtx(requestUserId);
    const ids = [...new Set((Array.isArray(unitIds) ? unitIds : []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 200);
    if (!ids.length) return { ok: false, error: 'Selecciona al menos un equipo' };
    const lifecycle = require('./lib/unit-lifecycle'); const results = [];
    for (const id of ids) {
      try { lifecycle.transition(db, { unitId: id, toState, reason, userId: Number(reqUser.id) }); results.push({ id, ok: true }); audit(reqUser.id, reqUser.name, 'equipo_cambio_estado', 'product_units', id, `${toState} | ${reason} (masivo)`); }
      catch (e) { results.push({ id, ok: false, error: e.message }); }
    }
    return { ok: true, data: { results, changed: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length } };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryRecs:list', async (_, { requestUserId, status, refresh } = {}) => {
  try {
    const reqUser = _unitLifecycleUser(requestUserId);
    const recs = require('./lib/inventory-recommendations');
    const canViewCosts = require('./lib/user-operational-permissions').canViewCosts(reqUser);
    const sync = refresh ? recs.refresh(db, {}) : null;
    return { ok: true, data: { items: recs.list(db, { status: status || 'abierta', canViewCosts }), counts: recs.counts(db, { canViewCosts }), sync } };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryRecs:update', async (_, { requestUserId, id, status, note, snoozeDays } = {}) => {
  try {
    const reqUser = _unitLifecycleUser(requestUserId);
    const canViewCosts = require('./lib/user-operational-permissions').canViewCosts(reqUser);
    const updated = require('./lib/inventory-recommendations').setStatus(db, { id, status, note, snoozeDays, userId: Number(reqUser.id), canViewCosts });
    audit(reqUser.id, reqUser.name, 'recomendacion_inventario', 'inventory_recommendations', Number(id), `${status}${note ? ' | ' + note : ''}`);
    return { ok: true, data: updated };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryRecs:replenishment', async (_, { requestUserId, days, coverageDays } = {}) => {
  try {
    const reqUser = _unitLifecycleUser(requestUserId);
    const canViewCosts = require('./lib/user-operational-permissions').canViewCosts(reqUser);
    const data = require('./lib/inventory-replenishment').getReplenishment(db, { days: Number(days) || 90, coverageDays: Number(coverageDays) || 30 });
    if (!canViewCosts) data.items = data.items.map(({ lastCost, ...rest }) => rest);
    return { ok: true, data };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryFinance:overview', async (_, { requestUserId, days, branchId } = {}) => {
  try {
    const reqUser = _unitLifecycleUser(requestUserId);
    const canViewCosts = require('./lib/user-operational-permissions').canViewCosts(reqUser);
    const scope = branchId ? Number(branchId) : null;
    return { ok: true, data: require('./lib/inventory-finance').getOverview(db, { canViewCosts, branchId: scope, days: Number(days) || 90 }) };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('productUnits:profile', async (_, { requestUserId, unitId } = {}) => {
  try {
    const reqUser = _unitLifecycleUser(requestUserId);
    const canViewCosts = require('./lib/user-operational-permissions').canViewCosts(reqUser);
    return { ok: true, data: require('./lib/unit-profile').getUnitProfile(db, { unitId: Number(unitId), canViewCosts }) };
  } catch (e) { return { ok: false, error: e.message }; }
});
// QR interno y etiquetas de equipos: solo administradores de inventario (TECH); sin costos.
// Importación de equipos desde CSV/Excel: la vista previa no escribe nada; confirmar usa EXACTAMENTE lo previsualizado.
const _unitImportPreviews = new Map();   // token → { userId, preview, file, createdAt }
const _importPreviewTTL = 15 * 60 * 1000;
ipcMain.handle('unitImport:template', async (_, { requestUserId } = {}) => {
  try {
    const { canViewCosts } = _inventoryTableCtx(requestUserId);
    const imp = require('./lib/unit-import');
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, { title: 'Guardar plantilla de importación', defaultPath: 'Plantilla-importacion-equipos.xlsx', filters: [{ name: 'Libro de Excel', extensions: ['xlsx'] }] });
    if (canceled || !filePath) return { ok: false, canceled: true };
    fs.writeFileSync(filePath, await require('./src/main/excel-report').createExcelReportBuffer({ title: 'Plantilla de importación de equipos', sheets: imp.templateSheets({ canViewCosts }) }));
    return { ok: true, path: filePath };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('unitImport:preview', async (_, { requestUserId, createModels } = {}) => {
  try {
    const { reqUser, canViewCosts } = _inventoryTableCtx(requestUserId);
    const imp = require('./lib/unit-import');
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, { title: 'Elegir archivo de equipos', properties: ['openFile'], filters: [{ name: 'Excel o CSV', extensions: ['xlsx', 'csv'] }] });
    if (canceled || !filePaths?.length) return { ok: false, canceled: true };
    const file = filePaths[0]; const size = fs.statSync(file).size;
    if (size > imp.MAX_BYTES) throw new Error('El archivo supera 5 MB');
    const table = await imp.readTable(fs.readFileSync(file), path.extname(file));
    const preview = imp.validate(db, table, { createModels: createModels === true, canViewCosts, findUnit: id => productUnitsRepo.findByImei(id) });
    for (const [token, p] of _unitImportPreviews) if (Date.now() - p.createdAt > _importPreviewTTL) _unitImportPreviews.delete(token);
    const token = require('crypto').randomBytes(16).toString('hex');
    _unitImportPreviews.set(token, { userId: reqUser.id, preview, file: path.basename(file), createdAt: Date.now() });
    return { ok: true, data: { token, file: path.basename(file), columns: preview.columns, counts: preview.counts, createModels: createModels === true,
      rows: preview.rows.map(r => ({ line: r.line, status: r.status, errors: r.errors, warnings: r.warnings, marca: r.data.marca, modelo: r.data.modelo, imei: r.data.imei, serial: r.data.serial, newModel: !!r.product?.isNew })) } };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('unitImport:confirm', async (_, { requestUserId, token, onlyValid } = {}) => {
  try {
    const { reqUser, canViewCosts } = _inventoryTableCtx(requestUserId);
    const entry = _unitImportPreviews.get(String(token || ''));
    if (!entry || entry.userId !== reqUser.id || Date.now() - entry.createdAt > _importPreviewTTL) throw new Error('La vista previa venció; vuelve a elegir el archivo');
    const result = require('./lib/unit-import').execute(db, entry.preview, {
      repos: { productsRepo, productUnitsRepo }, userId: Number(reqUser.id), onErrors: onlyValid === true ? 'omitir' : 'cancelar', canViewCosts,
      branchOptions: require('./lib/inventory-terminal-branch').branchOptionsForTerminal(db, _reqTerminalId()), defaultTax: Number(settingsRepo.get('itbis')) || 18 });
    _unitImportPreviews.delete(String(token));
    audit(reqUser.id, reqUser.name, 'inventario_importado', 'product_units', 0, `${result.created} equipo(s), ${result.modelsCreated} modelo(s) nuevo(s), ${result.skipped} fila(s) omitida(s) | ${entry.file}`);
    return { ok: true, data: { created: result.created, modelsCreated: result.modelsCreated, skipped: result.skipped } };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('unitQr:labelData', async (_, { requestUserId, unitIds } = {}) => {
  try {
    _unitLifecycleUser(requestUserId);
    return { ok: true, data: require('./lib/unit-qr').labelData(db, unitIds, { showPrice: true }) };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('unitQr:resolve', async (_, { requestUserId, code } = {}) => {
  try {
    _unitLifecycleUser(requestUserId);
    const found = require('./lib/unit-qr').resolve(db, code);
    return found ? { ok: true, data: found } : { ok: false, error: 'Código no reconocido' };   // sin pistas sobre por qué falló
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('productUnits:lifecycle', async (_, { requestUserId, unitId } = {}) => {
  try {
    _unitLifecycleUser(requestUserId);
    const lifecycle = require('./lib/unit-lifecycle');
    return { ok: true, data: { ...lifecycle.describe(db, unitId), timeline: lifecycle.getTimeline(db, unitId) } };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('productUnits:transition', async (_, { requestUserId, unitId, toState, reason } = {}) => {
  try {
    const reqUser = _unitLifecycleUser(requestUserId);
    const lifecycle = require('./lib/unit-lifecycle');
    const result = lifecycle.transition(db, { unitId: Number(unitId), toState, reason, userId: Number(reqUser.id) });
    audit(reqUser.id, reqUser.name, 'equipo_cambio_estado', 'product_units', Number(unitId), `${toState} | ${reason}`);
    return { ok: true, data: { ...result, timeline: lifecycle.getTimeline(db, unitId) } };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryBranch:productStock', async (_, { requestUserId, productId } = {}) => {
  try {
    _branchAdminUser(requestUserId);
    return { ok: true, data: require('./lib/inventory-branch-admin').getProductBranchStock(db, { productId }) };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryBranch:transfers', async (_, { requestUserId, limit } = {}) => {
  try {
    _branchAdminUser(requestUserId);
    return { ok: true, data: require('./lib/inventory-branch-admin').listTransfers(db, { limit }) };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('inventoryBranch:transfer', async (_, data = {}) => {
  try {
    const reqUser = _branchAdminUser(data.requestUserId);
    const result = require('./lib/inventory-branch-transfer').transferStock(db, {
      operationId: data.operationId, productId: Number(data.productId),
      unitId: data.unitId ? Number(data.unitId) : null, quantity: Number(data.quantity) || 1,
      fromBranchId: Number(data.fromBranchId), toBranchId: Number(data.toBranchId),
      reason: data.reason, userId: Number(reqUser.id),
    });
    if (!result.repeated) audit(reqUser.id, reqUser.name, 'traslado_inventario', 'products', Number(data.productId),
      `De sucursal ${data.fromBranchId} a ${data.toBranchId} | Cantidad: ${data.unitId ? 1 : data.quantity} | Motivo: ${data.reason}`);
    return { ok: true, ...result };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('inventoryCount:getDraft', async (_, { requestUserId } = {}) => {
  try {
    _inventoryAuthorizedUser(requestUserId);
    return { ok: true, data: inventoryCount.getDraft(db, require('./lib/inventory-terminal-branch').branchOptionsForTerminal(db, _reqTerminalId())) };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('inventoryCount:start', async (_, { requestUserId } = {}) => {
  try {
    _inventoryAuthorizedUser(requestUserId);
    return { ok: true, data: inventoryCount.startCount(db, requestUserId, require('./lib/inventory-terminal-branch').branchOptionsForTerminal(db, _reqTerminalId())) };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('inventoryCount:confirmLine', async (_, data = {}) => {
  try {
    _inventoryAuthorizedUser(data.requestUserId);
    return { ok: true, data: inventoryCount.confirmLine(db, { ...data, userId: data.requestUserId }) };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('inventoryCount:refresh', async (_, { countId, requestUserId } = {}) => {
  try {
    _inventoryAuthorizedUser(requestUserId);
    return { ok: true, data: inventoryCount.refreshCount(db, countId, require('./lib/inventory-terminal-branch').branchOptionsForTerminal(db, _reqTerminalId())) };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('inventoryCount:cancel', async (_, { countId, requestUserId } = {}) => {
  try {
    const reqUser = _inventoryAuthorizedUser(requestUserId);
    const result = db.transaction(() => {
      const cancelled = inventoryCount.cancelCount(db, countId);
      audit(requestUserId, reqUser.name, 'conteo_inventario_descartado', 'inventory_counts', countId, 'Borrador descartado');
      return cancelled;
    })();
    return { ok: true, data: result };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('inventoryCount:apply', async (_, { countId, reason, requestUserId } = {}) => {
  try {
    const reqUser = _inventoryAuthorizedUser(requestUserId);
    return { ok: true, data: inventoryCount.applyCount(db, {
      countId, reason, userId: requestUserId, userName: reqUser.name, audit, accountingRepo,
      ...require('./lib/inventory-terminal-branch').branchOptionsForTerminal(db, _reqTerminalId()),
    }) };
  } catch (e) { return { ok: false, error: e.message }; }
});

function _consignmentUser(requestUserId, write = false) {
  if (require('./src/verticals').activeVerticalId() !== 'auto_parts') {
    throw new Error('Este registro físico solo está disponible en VELO POS');
  }
  return write ? _inventoryAuthorizedUser(requestUserId) : _moduleAuthorizedUser(requestUserId, 'inventario');
}

ipcMain.handle('consignmentPhysical:list', async (_, { requestUserId } = {}) => {
  try {
    _consignmentUser(requestUserId);
    return { ok: true, data: consignmentPhysical.list(db) };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('consignmentPhysical:movements', async (_, { lotId, requestUserId } = {}) => {
  try {
    _consignmentUser(requestUserId);
    return { ok: true, data: consignmentPhysical.movements(db, lotId) };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('consignmentPhysical:create', async (_, data = {}) => {
  try {
    const reqUser = _consignmentUser(data.requestUserId, true);
    const id = db.transaction(() => {
      const createdId = consignmentPhysical.create(db, data, reqUser.id);
      audit(reqUser.id, reqUser.name, 'consignado_recibido', 'consignment_lots', createdId,
        `${data.itemName || ''} · ${data.qty || ''} unidades`);
      return createdId;
    })();
    return { ok: true, id };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('consignmentPhysical:move', async (_, data = {}) => {
  try {
    const reqUser = _consignmentUser(data.requestUserId, true);
    const result = db.transaction(() => {
      const moved = consignmentPhysical.move(db, data, reqUser.id);
      audit(reqUser.id, reqUser.name, data.kind === 'devolucion' ? 'consignado_devuelto' : 'consignado_recibido',
        'consignment_lots', data.lotId, `${data.qty} unidades · ${data.reason || ''}`);
      return moved;
    })();
    return { ok: true, data: result };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('products:delete', async (_, { id, requestUserId }) => {
  try {
    const reqUser = _inventoryAuthorizedUser(requestUserId);
    productsRepo.delete(id);
    audit(requestUserId, reqUser.name, 'producto_inactivado', 'products', id, '');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ── Inventario serializado (VELO TECH POS) ───────────────────────────────────
// Gestión de unidades físicas por IMEI/serial. Handlers ADITIVOS: auto-repuestos
// (serialized=0) nunca los invoca y el flujo de venta no cambia. La venta por
// unidad y la UI del POS llegan en fases siguientes (R5b/R5c).






ipcMain.handle('productUnits:setSerialized', async (_, { productId, on, requestUserId } = {}) => {
  try {
    const reqUser = _inventoryAuthorizedUser(requestUserId);
    const r = productUnitsRepo.setSerialized(productId, !!on);
    audit(requestUserId, reqUser.name, 'producto_serializado', 'products', productId, `serializado=${on ? 1 : 0}`);
    return r;
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('productUnits:create', async (_, { productId, units, requestUserId } = {}) => {
  try {
    const reqUser = _inventoryAuthorizedUser(requestUserId);
    const prod = db.prepare('SELECT id,COALESCE(serialized,0) AS serialized FROM products WHERE id=?').get(productId);
    if (!prod) return { ok: false, error: 'Producto no encontrado' };
    // El alta del lote y la activación por IMEI se confirman juntas en el repositorio.
    const list = (Array.isArray(units) ? units : [units]).filter(Boolean);
    const created = productUnitsRepo.createMany(productId, list, require('./lib/inventory-terminal-branch').branchOptionsForTerminal(db, _reqTerminalId()));
    audit(requestUserId, reqUser.name, 'equipos_registrados', 'products', productId, `${created.length} unidad(es)`);
    return { ok: true, created: created.length, ids: created };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('productUnits:updateWarranty', async (_, { unitId, warrantyUntil, requestUserId } = {}) => {
  try {
    const reqUser = _inventoryAuthorizedUser(requestUserId);
    const unit = productUnitsRepo.updateWarranty(unitId, warrantyUntil);
    audit(reqUser.id, reqUser.name, 'garantia_imei_actualizada', 'product_units', unit.id,
      `${unit.imei || unit.serial || '#' + unit.id} · ${unit.warranty_until || 'sin garantía'}`);
    return { ok:true, data:unit };
  } catch (e) { return { ok:false, error:e.message }; }
});

ipcMain.handle('productUnits:updateDetails', async (_, { unitId, data, requestUserId } = {}) => {
  try {
    const reqUser = _inventoryAuthorizedUser(requestUserId);
    const unit = productUnitsRepo.updateDetails(unitId, data || {});
    audit(reqUser.id, reqUser.name, 'equipo_detalle_actualizado', 'product_units', unit.id,
      `${unit.imei || unit.serial || '#' + unit.id} · batería ${unit.battery_health ?? 'N/D'}%`);
    return { ok:true, data:unit };
  } catch (e) { return { ok:false, error:e.message }; }
});

// ── Órdenes de servicio / reparación (VELO TECH POS R6) ────────────────────
function _serviceOrdersEnabled() {
  const active = require('./src/verticals').getActiveVertical();
  return active.id === 'tech' && active.modules?.service_orders === true;
}
function _serviceUser(requestUserId) {
  const reqUser = _moduleAuthorizedUser(requestUserId, 'servicio');
  if (!_serviceOrdersEnabled()) throw new Error('Servicio técnico solo está disponible en VELO TECH POS');
  return reqUser;
}

ipcMain.handle('serviceOrders:list', async (_, data = {}) => {
  try {
    _serviceUser(data.requestUserId);
    return { ok: true, data: serviceOrdersRepo.list(data) };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('serviceOrders:getIntakeConfig', async (_, data = {}) => {
  try {
    _serviceUser(data.requestUserId);
    return { ok:true,data:{
      default_warranty_days:Math.max(0, Math.min(3650,
        Number(settingsRepo.get('service_default_warranty_days')) || 0)),
    }};
  } catch (e) { return { ok:false,error:e.message }; }
});
ipcMain.handle('serviceOrders:getById', async (_, data = {}) => {
  try {
    _serviceUser(data.requestUserId);
    return { ok: true, data: serviceOrdersRepo.getById(data.id) };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('serviceOrders:create', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    const order = serviceOrdersRepo.create(data.data || {}, reqUser);
    audit(reqUser.id, reqUser.name, 'servicio_creado', 'service_orders', order.id, `${order.number} · ${order.device_desc}`);
    return { ok: true, data: order };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('serviceOrders:update', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    const order = serviceOrdersRepo.update(data.id, { ...(data.data || {}), user:reqUser });
    audit(reqUser.id, reqUser.name, 'servicio_actualizado', 'service_orders', order.id, order.number);
    return { ok: true, data: order };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('serviceOrders:advance', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    const order = serviceOrdersRepo.advance(data.id, data.status, reqUser);
    audit(reqUser.id, reqUser.name, `servicio_${order.status}`, 'service_orders', order.id, order.number);
    return { ok: true, data: order };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('serviceOrders:deliver', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    const method = String(data.payment?.method || 'efectivo');
    const session = cashRepo.getOpen(_reqTerminalId());
    const pendingOrder = serviceOrdersRepo.getById(data.id);
    const serviceTotal = (pendingOrder?.items || []).reduce((sum, item) => sum + Number(item.qty || 0) * Number(item.unit_price || 0), 0);
    const remainingToCollect = Math.max(0, serviceTotal - Number(pendingOrder?.deposit_active || 0));
    if (reqUser.role === 'cajero' && method !== 'credito' && remainingToCollect > 0.005 && !session) {
      return { ok: false, error: 'Debes abrir la caja antes de entregar y cobrar' };
    }
    const result = serviceOrdersRepo.deliver(data.id, data.payment || {}, reqUser, session, { terminalId:_reqTerminalId() });
    const saleId = result.saleResult?.saleId || result.order?.sale_id;
    if (saleId && !result.saleResult?.idempotent) {
      _acctHook(() => accountingRepo.generateSaleEntry({ saleId, userId: reqUser.id }));
      audit(reqUser.id, reqUser.name, 'servicio_entregado', 'service_orders', result.order.id,
        `${result.order.number} → venta #${saleId}`);
    }
    return { ok: true, data: result.order, sale: saleId ? salesRepo.getById(saleId) : null };
  } catch (e) {
    console.error('[serviceOrders:deliver]', e);
    return { ok: false, error: e.message };
  }
});
ipcMain.handle('serviceOrders:cancel', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    const order = serviceOrdersRepo.cancel(data.id, data.reason || '', reqUser);
    audit(reqUser.id, reqUser.name, 'servicio_cancelado', 'service_orders', order.id, `${order.number} · ${data.reason || ''}`);
    return { ok: true, data: order };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('serviceOrders:decideEstimate', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    return { ok:true, data:serviceOrdersRepo.decideEstimate(data.id, data.decision || {}, reqUser, { terminalId:_reqTerminalId() }) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:reopenEstimate', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    return { ok:true, data:serviceOrdersRepo.reopenEstimate(data.id, reqUser) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:retryReservations', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    return { ok:true, data:serviceOrdersRepo.retryReservations(data.id, reqUser, { terminalId:_reqTerminalId() }) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:saveQuality', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    return { ok:true, data:serviceOrdersRepo.saveQuality(data.id, data.data || {}, reqUser) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:addDeposit', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    const session = cashRepo.getOpen(_reqTerminalId());
    const order = serviceOrdersRepo.addDeposit(data.id, data.data || {}, reqUser, session);
    const depositId = order.deposits?.[order.deposits.length - 1]?.id;
    if (depositId) _acctHook(() => accountingRepo.generateServiceDepositEntry({ depositId, userId:reqUser.id }));
    audit(reqUser.id, reqUser.name, 'servicio_anticipo', 'service_orders', order.id,
      `${order.number} · RD$${Number(data.data?.amount || 0).toFixed(2)}`);
    return { ok:true, data:order };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:refundDeposit', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    if (!['admin','superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede devolver anticipos');
    const session = cashRepo.getOpen(_reqTerminalId());
    const order = serviceOrdersRepo.refundDeposit(data.id, data.deposit_id, data.reason, reqUser, session);
    _acctHook(() => accountingRepo.reverseSourceEntry('servicio_anticipo', data.deposit_id, reqUser.id, data.reason));
    audit(reqUser.id, reqUser.name, 'servicio_anticipo_devuelto', 'service_orders', order.id, data.reason || '');
    return { ok:true, data:order };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:registerPickupNotice', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    return { ok:true, data:serviceOrdersRepo.registerPickupNotice(data.id, data.data || {}, reqUser) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:markAbandoned', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    if (!['admin','superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede marcar equipos no reclamados');
    return { ok:true, data:serviceOrdersRepo.markAbandoned(data.id, data.data || {}, reqUser) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:identifierHistory', async (_, data = {}) => {
  try {
    _serviceUser(data.requestUserId);
    return { ok:true, data:serviceOrdersRepo.identifierHistory(data.identifier) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:createWarrantyReturn', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    const order = serviceOrdersRepo.createWarrantyReturn(data.id, data.problem, reqUser, data.item_id);
    audit(reqUser.id, reqUser.name, 'servicio_reingreso_garantia', 'service_orders', order.id, order.number);
    return { ok:true, data:order };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:technicians', async (_, data = {}) => {
  try { _serviceUser(data.requestUserId); return { ok:true, data:serviceOrdersRepo.technicians() }; }
  catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:saveTechnician', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    if (!['admin','superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede gestionar técnicos');
    const id = serviceOrdersRepo.saveTechnician(data.data || {});
    audit(reqUser.id, reqUser.name, 'servicio_tecnico_guardado', 'service_technicians', id, data.data?.name || '');
    return { ok:true, id, data:serviceOrdersRepo.technicians() };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:report', async (_, data = {}) => {
  try { _serviceUser(data.requestUserId); return { ok:true, data:serviceOrdersRepo.report() }; }
  catch (e) { return { ok:false, error:e.message }; }
});

ipcMain.handle('serviceOrders:addEvidence', async (_, data = {}) => {
  let temporaryPath = '';
  try {
    const reqUser = _serviceUser(data.requestUserId);
    const match = String(data.data_url || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!match) throw new Error('La evidencia debe ser una imagen JPG, PNG o WEBP');
    const bytes = Buffer.from(match[2], 'base64');
    const maxBytes = Math.max(1, Math.min(25, Number(settingsRepo.get('service_evidence_max_mb')) || 8)) * 1024 * 1024;
    if (!bytes.length || bytes.length > maxBytes) throw new Error(`La imagen supera el límite de ${Math.round(maxBytes / 1024 / 1024)} MB`);
    const order = serviceOrdersRepo.getById(data.id);
    if (!order) throw new Error('Orden de servicio no encontrada');
    const extension = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp' }[match[1]];
    // Las órdenes de negocios distintos pueden compartir el mismo ID local.
    // Las evidencias nuevas se guardan en una carpeta exclusiva por negocio;
    // las rutas antiguas quedan intactas y siguen leyéndose desde la base.
    const folder = path.join(DATA_DIR, 'service-evidence', currentBusinessId() || 'principal', String(order.id));
    fs.mkdirSync(folder, { recursive:true });
    const fileName = `${Date.now()}-${crypto.randomUUID()}.${extension}`;
    const finalPath = path.join(folder, fileName);
    temporaryPath = `${finalPath}.tmp`;
    fs.writeFileSync(temporaryPath, bytes, { flag:'wx', mode:0o600 });
    fs.renameSync(temporaryPath, finalPath);
    temporaryPath = finalPath;
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const evidence = serviceOrdersRepo.addEvidenceMetadata(order.id, {
      evidence_type:data.evidence_type,
      storage_path:path.relative(DATA_DIR, finalPath),
      mime_type:match[1], sha256,
      original_name:data.original_name,
      note:data.note,
    }, reqUser);
    temporaryPath = '';
    audit(reqUser.id, reqUser.name, 'servicio_evidencia_agregada', 'service_orders', order.id,
      `${evidence.evidence_type} · ${sha256.slice(0,12)}`);
    return { ok:true, data:evidence };
  } catch (e) {
    if (temporaryPath) { try { fs.unlinkSync(temporaryPath); } catch {} }
    return { ok:false, error:e.message };
  }
});
ipcMain.handle('serviceOrders:getEvidenceData', async (_, data = {}) => {
  try {
    _serviceUser(data.requestUserId);
    const order = serviceOrdersRepo.getById(data.id);
    const evidence = order?.evidence?.find(item => Number(item.id) === Number(data.evidence_id));
    if (!evidence) throw new Error('Evidencia no encontrada');
    const root = path.resolve(DATA_DIR, 'service-evidence');
    const filePath = path.resolve(DATA_DIR, evidence.storage_path);
    if (!filePath.startsWith(`${root}${path.sep}`)) throw new Error('Ruta de evidencia no válida');
    const bytes = fs.readFileSync(filePath);
    const checksum = crypto.createHash('sha256').update(bytes).digest('hex');
    if (checksum !== evidence.sha256) throw new Error('La evidencia no superó la verificación de integridad');
    return { ok:true, data_url:`data:${evidence.mime_type};base64,${bytes.toString('base64')}` };
  } catch (e) { return { ok:false, error:e.message }; }
});

ipcMain.handle('serviceOrders:appointments', async (_, data = {}) => {
  try { _serviceUser(data.requestUserId); return { ok:true, data:serviceOrdersRepo.listAppointments(data) }; }
  catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:saveAppointment', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    const id = serviceOrdersRepo.saveAppointment(data.data || {}, reqUser);
    audit(reqUser.id, reqUser.name, 'servicio_cita_guardada', 'service_appointments', id, '');
    return { ok:true, id, data:serviceOrdersRepo.listAppointments(data.range || {}) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:startTimer', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    return { ok:true, data:serviceOrdersRepo.startTimer(data.id, data.technician_id, data.notes, reqUser) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:stopTimer', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    return { ok:true, data:serviceOrdersRepo.stopTimer(data.entry_id, reqUser) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:requestPart', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    const result = serviceOrdersRepo.requestPart(data.id, data.item_id, data.supplier_id, reqUser);
    audit(reqUser.id, reqUser.name, 'servicio_pieza_solicitada', 'service_orders', data.id,
      result.purchaseOrderId ? `OC #${result.purchaseOrderId}` : 'Solicitud pendiente');
    return { ok:true, data:result };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:techCatalog', async (_, data = {}) => {
  try { _serviceUser(data.requestUserId); return { ok:true, data:serviceOrdersRepo.techCatalog() }; }
  catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:saveDeviceModel', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    if (!['admin','superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede gestionar el catálogo tecnológico');
    const id = serviceOrdersRepo.saveDeviceModel(data.data || {});
    audit(reqUser.id, reqUser.name, 'modelo_tecnologico_guardado', 'tech_device_models', id,
      `${data.data?.brand || ''} ${data.data?.model || ''}`.trim());
    return { ok:true, id, data:serviceOrdersRepo.techCatalog() };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:saveCompatibility', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    if (!['admin','superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede gestionar compatibilidades');
    const result = serviceOrdersRepo.saveCompatibility(data.data || {});
    audit(reqUser.id, reqUser.name, 'compatibilidad_tecnologica_guardada', 'tech_product_compatibility', null,
      `producto=${data.data?.product_id || ''} modelo=${data.data?.device_model_id || ''}`);
    return { ok:true, data:result };
  } catch (e) { return { ok:false, error:e.message }; }
});

function _servicePortalBusinessId() {
  return String(RUNTIME.businessId || currentBusinessId() || 'principal');
}

function _checkServicePortalHealth(port) {
  const started = Date.now();
  return new Promise(resolve => {
    let finished = false;
    const finish = (online, detail = '') => {
      if (finished) return;
      finished = true;
      resolve({
        online,
        detail,
        response_ms: Date.now() - started,
        checked_at: new Date().toISOString(),
      });
    };
    const req = http.get({
      host:'127.0.0.1', port:Number(port) || 8787, path:'/health', timeout:1500,
      headers:{ Accept:'application/json' },
    }, res => {
      res.resume();
      res.on('end', () => finish(res.statusCode === 200, `HTTP ${res.statusCode || 0}`));
    });
    req.on('timeout', () => req.destroy(new Error('TIMEOUT')));
    req.on('error', error => finish(false,
      error.code === 'ECONNREFUSED' ? 'No está escuchando' : error.message));
  });
}
ipcMain.handle('serviceOrders:getPublicAccess', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    return { ok:true, data:serviceOrdersRepo.getPublicAccess(data.id,
      { businessId:_servicePortalBusinessId() }, reqUser) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:regeneratePublicAccess', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    const result = serviceOrdersRepo.getPublicAccess(data.id,
      { businessId:_servicePortalBusinessId(), regenerate:true }, reqUser);
    audit(reqUser.id, reqUser.name, 'servicio_portal_regenerado', 'service_orders', data.id, result.number);
    return { ok:true, data:result };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:revokePublicAccess', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    const result = serviceOrdersRepo.revokePublicAccess(data.id, reqUser);
    audit(reqUser.id, reqUser.name, 'servicio_portal_revocado', 'service_orders', data.id, 'Enlace revocado');
    return { ok:true, data:result };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:preparePublicApproval', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    return { ok:true, data:serviceOrdersRepo.preparePublicApproval(data.id,
      { businessId:_servicePortalBusinessId() }, reqUser) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:getSharePayload', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    return { ok:true, data:serviceOrdersRepo.getSharePayload(data.id, data.type || 'estado',
      { businessId:_servicePortalBusinessId() }, reqUser) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:markNotificationSent', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    return { ok:true, data:serviceOrdersRepo.markNotificationSent(data.id, data.type, reqUser) };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:getPortalConfig', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    const portalPort = Number(settingsRepo.get('service_public_port')) || 8787;
    const localStatus = await _checkServicePortalHealth(portalPort);
    return { ok:true, data:{
      enabled:String(settingsRepo.get('service_public_portal_enabled') || '1') === '1',
      base_url:String(settingsRepo.get('service_public_base_url') || ''),
      port:portalPort,
      link_days:Number(settingsRepo.get('service_public_link_days')) || 365,
      pickup_grace_days:Number(settingsRepo.get('service_pickup_grace_days')) || 7,
      storage_fee_per_day:Number(settingsRepo.get('service_storage_fee_per_day')) || 0,
      unclaimed_terms:String(settingsRepo.get('service_unclaimed_terms') || 'El cliente debe retirar el equipo dentro del plazo indicado. Cualquier cargo de almacenamiento o disposición posterior se aplicará únicamente conforme a los términos firmados y la normativa vigente.'),
      business_id:_servicePortalBusinessId(),
      can_manage:['admin','superadmin'].includes(reqUser.role),
      local_status:localStatus,
      funnel_command:`tailscale funnel --bg ${portalPort}`,
    }};
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:testPublicAccess', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    if (!['admin','superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede probar el acceso público');
    const baseUrl = String(settingsRepo.get('service_public_base_url') || '').trim().replace(/\/+$/, '');
    const validation = diagnosePortalBaseUrl(baseUrl);
    if (!validation.allowed) throw new Error(validation.error || 'Configura primero la URL pública de Tailscale Funnel');
    const result = await checkPublicPortalAccess(baseUrl);
    audit(reqUser.id, reqUser.name, 'servicio_portal_publico_probado', 'settings', 0,
      `${baseUrl} · ${result.detail} · ${result.response_ms} ms`);
    return { ok:true, data:result };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:savePortalConfig', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    if (!['admin','superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede configurar el portal');
    const submittedBaseUrl = String(data.base_url || '').trim();
    const validation = diagnosePortalBaseUrl(submittedBaseUrl, { allowLocal:true });
    if (submittedBaseUrl && !validation.allowed) {
      throw new Error(validation.error || 'Usa la dirección HTTPS entregada por Tailscale Funnel');
    }
    const baseUrl = submittedBaseUrl.replace(/\/+$/, '');
    const days = Math.max(1, Math.min(3650, Number.parseInt(data.link_days, 10) || 365));
    const pickupGraceDays = Math.max(0, Math.min(3650, Number.parseInt(data.pickup_grace_days,10) || 0));
    const storageFeePerDay = Math.max(0, Math.min(999999, Number(data.storage_fee_per_day) || 0));
    const unclaimedTerms = String(data.unclaimed_terms || '').trim().slice(0,3000);
    settingsRepo.set('service_public_base_url', baseUrl);
    settingsRepo.set('service_public_link_days', String(days));
    settingsRepo.set('service_public_portal_enabled', data.enabled === false ? '0' : '1');
    settingsRepo.set('service_pickup_grace_days', String(pickupGraceDays));
    settingsRepo.set('service_storage_fee_per_day', String(storageFeePerDay));
    settingsRepo.set('service_unclaimed_terms', unclaimedTerms);
    audit(reqUser.id, reqUser.name, 'servicio_portal_configurado', 'settings', 0, baseUrl || 'sin URL pública');
    return { ok:true, data:{ base_url:baseUrl,link_days:days,enabled:data.enabled !== false } };
  } catch (e) { return { ok:false, error:e.message }; }
});

function _whatsAppTokenPath() {
  return path.join(currentDataDir(), 'whatsapp-cloud.token');
}

function _sendWhatsAppCloud({ version, phoneNumberId, token, to, message }) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      messaging_product:'whatsapp', recipient_type:'individual', to,
      type:'text', text:{ preview_url:true, body:message },
    });
    const request = https.request({
      hostname:'graph.facebook.com', port:443, method:'POST',
      path:`/${encodeURIComponent(version)}/${encodeURIComponent(phoneNumberId)}/messages`,
      headers:{ Authorization:`Bearer ${token}`, 'Content-Type':'application/json', 'Content-Length':Buffer.byteLength(body) },
      timeout:15000,
    }, response => {
      let raw=''; response.setEncoding('utf8'); response.on('data', chunk => { raw += chunk; });
      response.on('end', () => {
        let parsed={}; try { parsed=JSON.parse(raw || '{}'); } catch { parsed={ raw:raw.slice(0,2000) }; }
        if (response.statusCode >= 200 && response.statusCode < 300) {
          resolve({ ok:true, status:String(response.statusCode), messageId:parsed.messages?.[0]?.id || '', response:parsed });
        } else {
          resolve({ ok:false, status:String(response.statusCode), error:parsed.error?.message || `Meta respondió ${response.statusCode}`, response:parsed });
        }
      });
    });
    request.on('timeout', () => request.destroy(new Error('WhatsApp Cloud no respondió a tiempo')));
    request.on('error', reject); request.end(body);
  });
}

ipcMain.handle('serviceOrders:getMessagingConfig', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    return { ok:true, data:{
      mode:String(settingsRepo.get('service_messaging_mode') || 'assisted'),
      phone_number_id:String(settingsRepo.get('service_whatsapp_phone_number_id') || ''),
      graph_version:String(settingsRepo.get('service_whatsapp_graph_version') || ''),
      has_token:fs.existsSync(_whatsAppTokenPath()),
      can_manage:['admin','superadmin'].includes(reqUser.role),
    } };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:saveMessagingConfig', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    if (!['admin','superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede configurar mensajería');
    const mode = data.mode === 'whatsapp_cloud' ? 'whatsapp_cloud' : 'assisted';
    const phoneNumberId = String(data.phone_number_id || '').trim();
    const graphVersion = String(data.graph_version || '').trim();
    const token = String(data.access_token || '').trim();
    if (mode === 'whatsapp_cloud') {
      if (!/^\d{5,30}$/.test(phoneNumberId)) throw new Error('Phone Number ID de Meta no válido');
      if (!/^v\d{1,2}\.\d$/.test(graphVersion)) throw new Error('Indica la versión Graph provista por Meta, por ejemplo v23.0');
      if (!token && !fs.existsSync(_whatsAppTokenPath())) throw new Error('Falta el token permanente de WhatsApp Cloud');
    }
    if (token) fs.writeFileSync(_whatsAppTokenPath(), token, { mode:0o600 });
    settingsRepo.set('service_messaging_mode', mode);
    settingsRepo.set('service_whatsapp_phone_number_id', phoneNumberId);
    settingsRepo.set('service_whatsapp_graph_version', graphVersion);
    audit(reqUser.id, reqUser.name, 'servicio_mensajeria_configurada', 'settings', 0, mode);
    return { ok:true };
  } catch (e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('serviceOrders:sendNotification', async (_, data = {}) => {
  try {
    const reqUser = _serviceUser(data.requestUserId);
    if (String(settingsRepo.get('service_messaging_mode') || 'assisted') !== 'whatsapp_cloud') {
      throw new Error('WhatsApp Cloud no está activado; usa el envío asistido');
    }
    const phone = String(data.phone || '').replace(/\D/g,'');
    const normalizedPhone = phone.length === 10 ? `1${phone}` : phone;
    if (normalizedPhone.length < 11 || normalizedPhone.length > 15) throw new Error('Teléfono de WhatsApp no válido');
    const message = String(data.message || '').trim();
    if (!message || message.length > 4096) throw new Error('Mensaje vacío o demasiado largo');
    const token = fs.readFileSync(_whatsAppTokenPath(), 'utf8').trim();
    const provider = await _sendWhatsAppCloud({
      version:String(settingsRepo.get('service_whatsapp_graph_version') || ''),
      phoneNumberId:String(settingsRepo.get('service_whatsapp_phone_number_id') || ''),
      token, to:normalizedPhone, message,
    }).catch(error => ({ ok:false,status:'network_error',error:error.message,response:{} }));
    const notification = serviceOrdersRepo.recordNotificationProvider(data.id, data.type, provider, reqUser);
    if (!provider.ok) return { ok:false, error:provider.error, data:notification };
    return { ok:true, data:notification };
  } catch (e) { return { ok:false, error:e.message }; }
});





// ── Clientes ──────────────────────────────────
ipcMain.handle('customers:getWalkInPurchases', async () => customersRepo.getWalkInPurchases());
ipcMain.handle('customers:promoteWalkIn', async (_, { id, requestUserId }) => {
  try {
    const actor = authRepo.findById(requestUserId);
    if (!canManageCustomers(actor)) return { ok: false, error: 'Sin permisos para registrar clientes' };
    const customer = customersRepo.promoteWalkIn(id);
    audit(actor.id, actor.name, 'compra_paso_convertida_cliente', 'customers', id, customer.name);
    return { ok: true, customer };
  } catch (e) { return { ok: false, error: e.message }; }
});

registerCustomerReadHandlers({ ipcMain, withCustomerRead });

ipcMain.handle('customers:create', async (_, { data, requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };

    // Un cajero sin acceso al módulo aún puede registrar el cliente mínimo
    // requerido por el POS, pero no asignarle crédito ni administrarlo.
    const safeData = { ...data };
    if (!canManageCustomers(reqUser)) safeData.credit_limit = 0;

    const id = customersRepo.create(safeData);
    audit(requestUserId, reqUser.name, 'cliente_creado', 'customers', id, data.name);
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('customers:update', async (_, { id, data, requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!canManageCustomers(reqUser)) {
      return { ok: false, error: 'Sin permisos' };
    }
    customersRepo.update(id, data);
    audit(requestUserId, reqUser.name, 'cliente_editado', 'customers', id, data.name);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});



// ── CRM Cerebro (F0) ──────────────────────────
// Solo admin/superadmin. El módulo se activa en superadmin (module_crm).
registerCrmHandlers({
  audit,
  authRepo,
  crmRepo,
  ipcMain,
});























function _customerManager(requestUserId) {
  const reqUser = authRepo.findById(requestUserId);
  if (!canManageCustomers(reqUser)) {
    throw new Error('Este usuario no tiene permiso para administrar clientes');
  }
  return reqUser;
}

ipcMain.handle('customers:createContact', async (_, { customerId, data, requestUserId }) => {
  try {
    const reqUser = _customerManager(requestUserId);
    const id = customersRepo.createContact(customerId, data || {});
    audit(reqUser.id, reqUser.name, 'representante_creado', 'customer_contacts', id, data?.name || '');
    return { ok: true, id, contacts: customersRepo.getContacts(customerId) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('customers:updateContact', async (_, { id, data, requestUserId }) => {
  try {
    const reqUser = _customerManager(requestUserId);
    const contacts = customersRepo.updateContact(id, data || {});
    audit(reqUser.id, reqUser.name, 'representante_editado', 'customer_contacts', id, data?.name || '');
    return { ok: true, contacts };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('customers:deleteContact', async (_, { id, requestUserId }) => {
  try {
    const reqUser = _customerManager(requestUserId);
    const result = customersRepo.deleteContact(id);
    audit(reqUser.id, reqUser.name, 'representante_desactivado', 'customer_contacts', id, result.name);
    return { ok: true, ...result };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ── Sucursales del cliente empresa ──


ipcMain.handle('customers:createBranch', async (_, { customerId, data, requestUserId }) => {
  try {
    const reqUser = _customerManager(requestUserId);
    const id = customersRepo.createBranch(customerId, data || {});
    audit(reqUser.id, reqUser.name, 'sucursal_cliente_creada', 'customer_branches', id, data?.name || '');
    return { ok: true, id, branches: customersRepo.getBranches(customerId) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('customers:updateBranch', async (_, { id, data, requestUserId }) => {
  try {
    const reqUser = _customerManager(requestUserId);
    const branches = customersRepo.updateBranch(id, data || {});
    audit(reqUser.id, reqUser.name, 'sucursal_cliente_editada', 'customer_branches', id, data?.name || '');
    return { ok: true, branches };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('customers:deleteBranch', async (_, { id, requestUserId }) => {
  try {
    const reqUser = _customerManager(requestUserId);
    const result = customersRepo.deleteBranch(id);
    audit(reqUser.id, reqUser.name, 'sucursal_cliente_desactivada', 'customer_branches', id, result.name);
    return { ok: true, ...result };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ── Contabilidad en vivo ──────────────────────────────────────────────────
// Ejecuta un hook contable DESPUÉS de que la operación commiteó (better-sqlite3
// no permite transacciones anidadas) y NUNCA rompe la operación si falla. Las
// funciones generate*/reverse* ya se auto-guardan por módulo e idempotencia.
function _acctHook(fn) {
  try { fn(); } catch (e) { try { logError('accounting', 'hook falló', { error: e.message }); } catch {} }
}

function _auditAfterCommit(args, context = {}) {
  try {
    audit(...args);
    return true;
  } catch (error) {
    try {
      logError('audit', 'operación confirmada; auditoría secundaria falló', {
        ...context, error: error.message,
      });
    } catch {}
    return false;
  }
}

ipcMain.handle('customers:addPayment', async (_, { data, requestUserId }) => {
  const startedAt = Date.now();
  let stage = 'validar_usuario';
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };
    // VALIDACIÓN: monto debe ser positivo
    if (!data?.amount || parseFloat(data.amount) <= 0) {
      return { ok: false, error: 'El monto del abono debe ser mayor a cero' };
    }
    // Obtener sesión de caja activa
    stage = 'consultar_caja';
    const session = cashRepo.getOpen(_reqTerminalId());
    if (!session && String(data?.method || 'efectivo').toLowerCase() !== 'descuento') {
      return { ok: false, error: 'Abre la caja antes de registrar un abono' };
    }
    stage = 'guardar_abono';
    const result  = customersRepo.addPayment({
      ...data,
      cajero:    reqUser?.name,
      userId:    requestUserId,
      sessionId: session?.id || null,
    });
    // El abono ya fue confirmado atómicamente. Un fallo secundario de auditoría
    // no puede convertir una operación cobrada en un "error" para la interfaz,
    // porque el cajero podría reintentar y duplicarla.
    stage = 'tareas_posteriores';
    if (!result.idempotent) {
      _auditAfterCommit([
        requestUserId, reqUser?.name || '', 'abono_registrado', 'customers',
        data.customerId,
        `Monto: ${data.amount}${result.replaces_payment_id
          ? ` | Corrige abono #${result.replaces_payment_id}`
          : ''}`,
      ], { paymentId: result.paymentId, operationId: result.operation_id || '' });
    }
    // Contabilidad en vivo: Débito Caja/Banco · Crédito Cuentas por Cobrar.
    _acctHook(() => accountingRepo.generatePaymentEntry({ paymentId: result.paymentId, userId: requestUserId }));
    const durationMs = Date.now() - startedAt;
    if (durationMs > 1500) {
      try { logWarn('payments', 'abono confirmado con latencia alta', {
        paymentId: result.paymentId, durationMs, idempotent: !!result.idempotent,
      }); } catch {}
    }
    return { ok: true, ...result };
  } catch (e) {
    try { logError('payments', 'no se pudo confirmar el abono', {
      operationId: data?.operationId || '', customerId: data?.customerId || null,
      durationMs: Date.now() - startedAt, stage,
      businessId: currentBusinessId() || RUNTIME.businessId || 'principal',
      dataDir: currentDataDir(),
      error: e.message, code: e.code || '', errno: e.errno ?? null,
      stack: e.stack || '',
    }); } catch {}
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('customers:getPaymentByOperation', async (_, {
  operationId, customerId, requestUserId
}) => {
  const reqUser = authRepo.findById(requestUserId);
  if (!reqUser) return { ok: false, error: 'Usuario no válido' };
  const payment = customersRepo.getPaymentByOperationId(operationId, customerId);
  if (!payment) return { ok: true, found: false };
  if (payment.status !== 'active') {
    return { ok: false, found: true, error: 'El abono fue confirmado, pero ya se encuentra anulado' };
  }
  return { ok: true, found: true, ...payment };
});

ipcMain.handle('customers:getPaymentStatus', async (_, { id, requestUserId }) => {
  const reqUser = authRepo.findById(requestUserId);
  if (!_hasActionPermission(reqUser, 'cancel_payment', ['admin', 'superadmin'])) {
    return { ok: false, error: 'No tienes permiso para consultar esta anulación' };
  }
  const payment = customersRepo.getPaymentStatus(id);
  return payment ? { ok: true, found: true, ...payment } : { ok: true, found: false };
});

ipcMain.handle('customers:cancelPayment', async (_, { id, reason, requestUserId }) => {
  const startedAt = Date.now();
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!_hasActionPermission(reqUser, 'cancel_payment', ['admin', 'superadmin'])) {
      return { ok: false, error: 'No tienes permiso para anular abonos' };
    }
    const cleanReason = String(reason || '').replace(/\s+/g, ' ').trim();
    if (cleanReason.length < 5) {
      return { ok: false, error: 'Escribe un motivo de anulación de al menos 5 caracteres' };
    }
    const session = cashRepo.getOpen(_reqTerminalId());
    const result = customersRepo.cancelPayment({
      id,
      reason: cleanReason,
      userId: reqUser.id,
      userName: reqUser.name,
      sessionId: session?.id || null,
    });
    _auditAfterCommit([
      reqUser.id, reqUser.name, 'abono_anulado', 'payments', Number(id),
      JSON.stringify({
        document: result.documentNumber || '',
        amount: result.amount,
        method: result.method,
        restoredBalance: result.restoredBalance,
        cashSessionId: result.cashSessionId,
        financialAccountId: result.financialAccountId,
        allocations: result.allocations || [],
        reason: cleanReason,
      }),
    ], { paymentId: Number(id), durationMs: Date.now() - startedAt });
    return { ok: true, ...result };
  } catch (e) {
    try { logError('payments', 'no se pudo anular el abono', {
      paymentId: Number(id) || null, durationMs: Date.now() - startedAt, error: e.message,
    }); } catch {}
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('customers:delete', async (_, { id, requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin','superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Sin permisos' };
    }
    const result = customersRepo.delete(id);
    audit(requestUserId, reqUser.name, 'cliente_eliminado', 'customers', id,
          `${result.name} | Balance liberado de CxC: ${result.balance}`);
    return { ok: true, ...result };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('customers:deleteAll', async (_, { requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin','superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Sin permisos' };
    }
    const result = customersRepo.deleteAll();
    audit(requestUserId, reqUser.name, 'clientes_eliminados_todos', 'customers', null,
          `${result.count} clientes | Balance liberado de CxC: ${result.totalBalance}`);
    return { ok: true, ...result };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('customers:getPayments', async (_, {
  customerId, includeCancelled = false, requestUserId = null
}) => {
  if (!customerId || customerId === 0) return [];
  if (includeCancelled === true) {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin', 'superadmin'].includes(reqUser.role)) {
      throw new Error('Solo administradores pueden consultar abonos anulados');
    }
  }
  return customersRepo.getPayments(customerId, { includeCancelled: includeCancelled === true });
});

ipcMain.handle('customers:getCancellationCredits', async (_, { customerId } = {}) => {
  if (!customerId || Number(customerId) === 1) return [];
  return customersRepo.getCancellationCredits(customerId);
});

// Ruta ligera para estado de cuenta. `sales:getAll` arma resúmenes de artículos
// y totales correlacionados que son útiles en Ventas, pero innecesarios para el
// modal del cliente y muy costosos con importaciones históricas grandes.
ipcMain.handle('customers:getAccountSales', async (_, { customerId }) => {
  if (!customerId || customerId === 0) return [];
  const db = require('./database').getDB();
  return db.prepare(`
    SELECT s.*,
           sp.name AS salesperson_name,
           sp.code AS salesperson_code,
           EXISTS(
             SELECT 1
             FROM sale_correction_documents scd
             JOIN sale_corrections sc ON sc.id=scd.correction_id
             WHERE scd.sale_id=s.id AND sc.action='correct_products'
           ) AS correction_artifact
    FROM sales s
    LEFT JOIN salespeople sp ON sp.id = s.salesperson_id
    WHERE s.customer_id = ?
      AND COALESCE(s.status, '') != 'cancelled'
    ORDER BY COALESCE(NULLIF(s.sale_date, ''), s.created_at) ASC, s.id ASC
  `).all(customerId);
});

ipcMain.handle('customers:getAllPayments', async (_, {
  includeCancelled = false, requestUserId = null, limit = 0
} = {}) => {
  if (includeCancelled === true) {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin', 'superadmin'].includes(reqUser.role)) {
      throw new Error('Solo administradores pueden consultar abonos anulados');
    }
  }
  return customersRepo.getAllPayments({ includeCancelled: includeCancelled === true, limit });
});

ipcMain.handle('customers:getHistory', async (_, { customerId }) => {
  try {
    const db = require('./database').getDB();
    const sales = db.prepare(`
      SELECT s.*, GROUP_CONCAT(si.product_name || ' x' || si.qty, ', ') as items_summary
      FROM sales s
      LEFT JOIN sale_items si ON s.id = si.sale_id
      WHERE s.customer_id = ? AND s.status != 'cancelled'
      GROUP BY s.id
      ORDER BY s.id DESC
      LIMIT 100
    `).all(customerId);
    return sales;
  } catch (e) {
    return [];
  }
});

// ── Caja ──────────────────────────────────────
ipcMain.handle('cash:getOpen', async (_, arg) => {
  // terminalId opcional: sin él = caja abierta global (histórico); con él = la de
  // esta terminal (multi-terminal). El renderer lo pasa cuando lo conoce.
  return cashRepo.getOpen(arg && arg.terminalId);
});

ipcMain.handle('cash:open', async (_, { openAmount, openBills, requestUserId, terminalId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };
    const existing = cashRepo.getOpen(terminalId);
    if (existing) return { ok: false, error: 'Ya hay una caja abierta' };
    const id = cashRepo.open({
      userId: requestUserId, cajero: reqUser.name,
      openAmount, openBills, terminalId
    });
    return { ok: true, id, session: cashRepo.getOpen(terminalId) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('cash:close', async (_, { sessionId, closeAmount, closeBills, expected, notes, requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };
    // VALIDACIÓN: closeAmount no puede ser negativo
    if (closeAmount === undefined || closeAmount === null || parseFloat(closeAmount) < 0) {
      return { ok: false, error: 'El monto de cierre no puede ser negativo' };
    }
    if (!sessionId) return { ok: false, error: 'ID de sesión requerido' };
    const result = cashRepo.close({
      sessionId, closeAmount: parseFloat(closeAmount) || 0,
      closeBills, expected: parseFloat(expected) || 0,
      notes, userId: requestUserId, cajero: reqUser.name
    });
    const closedSession = cashRepo.getSessions(100)
      .find(row => Number(row.id) === Number(sessionId)) || null;
    return { ok: true, ...result, session: closedSession };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('cash:closePending', async (_, { sessionId, confirmation, requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin', 'superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Solo un administrador puede conciliar una caja pendiente' };
    }
    if (confirmation !== 'CASH_ALREADY_CLOSED') {
      return { ok: false, error: 'Debes confirmar que la caja física ya fue cerrada' };
    }
    const db = require('./database').getDB();
    const pending = db.prepare(`
      SELECT id,user_id,cajero,status,terminal_id FROM cash_sessions WHERE id=?
    `).get(Number(sessionId));
    if (!pending || pending.status !== 'open') {
      return { ok: false, error: 'La sesión pendiente ya no está abierta' };
    }
    const currentTerminalId = String(_reqTerminalId() || '');
    if (pending.terminal_id && pending.terminal_id === currentTerminalId) {
      return { ok: false, error: 'Esta caja pertenece a la terminal actual. Ciérrala desde el módulo Caja para realizar el cuadre normal.' };
    }
    if (_sessionActiveElsewhere(pending.user_id, currentTerminalId)) {
      return { ok: false, error: 'La terminal de esa caja todavía está conectada. Debe cerrarse desde allí para conservar el cuadre.' };
    }
    const result = cashRepo.closePending({
      sessionId: pending.id,
      confirmation,
      userId: reqUser.id,
      cajero: reqUser.name,
    });
    const closedSession = cashRepo.getSessions(100)
      .find(row => Number(row.id) === Number(pending.id)) || null;
    return { ok: true, ...result, session: closedSession };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('cash:getSessions', async () => {
  const terminalNames = _connTerminalNames();
  const currentTerminalId = String(_reqTerminalId() || '');
  return cashRepo.getSessions().map(session => ({
    ...session,
    terminal_name: session.terminal_id ? (terminalNames[session.terminal_id] || '') : '',
    is_current_terminal: !!session.terminal_id && session.terminal_id === currentTerminalId,
  }));
});

ipcMain.handle('cash:getSessionSales', async (_, { sessionId }) => {
  return cashRepo.getSessionSales(sessionId);
});

ipcMain.handle('cash:getSessionPayments', async (_, { sessionId, includeCancelled = false } = {}) => {
  try {
    return { ok: true, data: cashRepo.getSessionPayments(sessionId, { includeCancelled }) };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('cash:getSessionCashSummary', async (_, { sessionId }) => {
  try {
    return cashRepo.getSessionCashSummary(sessionId);
  } catch (e) {
    console.error('[cash:getSessionCashSummary]', e);
    return null;
  }
});

ipcMain.handle('cash:getSessionReport', async (_, { sessionId }) => {
  try {
    return cashRepo.getSessionReport(sessionId);
  } catch (e) {
    console.error('[cash:getSessionReport]', e);
    return null;
  }
});

ipcMain.handle('cash:getIncomeReceipts', async (_, { sessionId, includeCancelled = false } = {}) => {
  try {
    return { ok: true, data: cashRepo.getIncomeReceipts(sessionId, { includeCancelled }) };
  } catch (e) { return { ok: false, error: e.message }; }
});

// Historial de recibos de ingreso por fecha, independiente de la caja abierta.
ipcMain.handle('cash:searchIncomeReceipts', async (_, options = {}) => {
  try {
    const reqUser = authRepo.findById(options.requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };
    return { ok: true, data: cashRepo.searchIncomeReceipts(options) };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('cash:createIncomeReceipt', async (_, { data, requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };
    const receipt = cashRepo.createIncomeReceipt(data, { id:reqUser.id, name:reqUser.name });
    return { ok: true, data: receipt };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('cash:updateIncomeReceipt', async (_, { id, data, cashSessionId, requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin','superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Solo un administrador puede modificar recibos de ingreso' };
    }
    const receipt = cashRepo.updateIncomeReceipt(id, data, { id:reqUser.id, name:reqUser.name }, cashSessionId);
    return { ok: true, data: receipt };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('cash:cancelIncomeReceipt', async (_, { id, reason, cashSessionId, requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin','superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Solo un administrador puede anular recibos de ingreso' };
    }
    return cashRepo.cancelIncomeReceipt(id, reason, { id:reqUser.id, name:reqUser.name }, cashSessionId);
  } catch (e) { return { ok: false, error: e.message }; }
});

// ── Ventas ────────────────────────────────────
function _salePriceOverrides(saleData) {
  const out = [];
  const sameMoney = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.005;

  for (const item of saleData?.items || []) {
    if (!item?.product_id) continue;
    const prod = productsRepo.getById(item.product_id);
    if (!prod) continue;

    const unitPrice = Math.round((Number(item.unit_price) || 0) * 100) / 100;
    const retail = Math.round((Number(prod.price) || 0) * 100) / 100;
    const wholesaleRaw = Number(prod.wholesale) || 0;
    const wholesale = Math.round((wholesaleRaw > 0 ? wholesaleRaw : retail) * 100) / 100;
    const allowed = sameMoney(retail, wholesale) ? [retail] : [retail, wholesale];

    if (!allowed.some(p => sameMoney(unitPrice, p))) {
      const override = {
        productId: prod.id,
        productName: item.product_name || prod.name || `Producto ${prod.id}`,
        unitPrice,
        retail,
        wholesale,
      };
      override.reductionAmount = priceOverrideReduction(override);
      override.increaseAmount = priceOverrideIncrease(override);
      out.push(override);
    }
  }

  return out;
}

function _priceOverrideDetail(overrides) {
  const money = v => (Number(v) || 0).toFixed(2);
  const rows = overrides.slice(0, 5).map(o =>
    `${o.productName}: ${money(o.retail)}${Math.abs(o.retail - o.wholesale) >= 0.005 ? '/' + money(o.wholesale) : ''} -> ${money(o.unitPrice)}`
  );
  if (overrides.length > 5) rows.push(`+${overrides.length - 5} más`);
  return rows.join(' | ');
}

function _resolveDiscountApproval(reqUser, discountPct, token) {
  const pct = Math.max(0, Math.min(100, Number(discountPct) || 0));
  const limit = discountAuthLimit(settingsRepo.get('pos_discount_auth_limit_pct'));
  if (pct <= limit) return null;
  if (['admin', 'superadmin'].includes(reqUser.role)) {
    return { userId: reqUser.id, name: reqUser.name, role: reqUser.role, token: null };
  }
  const auth = _getPrivilegedToken(
    token, 'pos_discount_override', ['admin', 'superadmin'], reqUser.id
  );
  if (!auth) {
    throw new Error(`Los descuentos mayores al ${limit}% requieren la contraseña de un administrador o superadministrador`);
  }
  return { userId: auth.userId, name: auth.name, role: auth.role, token };
}

function _resolveCreditLimitApproval(reqUser, token, customerId) {
  if (!token) return null;
  const auth = _getPrivilegedToken(
    token, 'pos_credit_limit_override', ['admin', 'superadmin'], reqUser.id
  );
  if (!auth) {
    throw new Error('La asignación del límite de crédito requiere la contraseña de un administrador o superadministrador');
  }
  if (Number(auth.scope?.customerId || 0) !== Number(customerId || 0)
      || !(Number(auth.scope?.maxAmount || 0) > 0)) {
    throw new Error('La autorización de crédito no corresponde a este cliente o monto');
  }
  return {
    userId: auth.userId, name: auth.name, role: auth.role, token,
    maxAmount: Number(auth.scope.maxAmount),
  };
}

function _resolvePriceChangeApproval(reqUser, overrides, token) {
  if (!overrides?.length) return null;
  const policy = priceChangePolicy(settingsRepo.getAll());
  if (['admin', 'superadmin'].includes(reqUser.role)) {
    return {
      userId: reqUser.id,
      name: reqUser.name,
      role: reqUser.role,
      token: null,
      protectedOverrides: [],
    };
  }
  if (!policy.enabled) {
    throw new Error('El cambio manual de precio está desactivado en Configuración');
  }

  const protectedOverrides = priceOverridesRequiringAuth(overrides, policy);
  if (!protectedOverrides.length) {
    return {
      userId: reqUser.id,
      name: reqUser.name,
      role: reqUser.role,
      token: null,
      protectedOverrides,
    };
  }

  const auth = _getPrivilegedToken(token, 'pos_price_change', null, reqUser.id);
  if (!auth) {
    const reduction = policy.maxReductionAmount.toFixed(2);
    const increase = policy.maxIncreaseAmount.toFixed(2);
    throw new Error(
      `Cambiar un precio fuera de los límites por unidad (bajar RD$${reduction} / subir RD$${increase}) requiere la clave especial configurada`
    );
  }
  return {
    userId: auth.userId,
    name: auth.name,
    role: auth.role,
    token,
    protectedOverrides,
  };
}

ipcMain.handle('sales:create', async (_, { saleData, requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };
    if (
      Number(saleData?.payment?.replacesSaleId || 0) &&
      !saleCorrectionsRepo.hasPermission(reqUser, 'sales.cancel')
    ) {
      return {
        ok: false,
        error: 'Permiso requerido para registrar nuevamente una factura anulada',
      };
    }
    if (!['factura', 'cotizacion'].includes(saleData?.type || 'factura')) {
      return { ok: false, error: 'Tipo de documento no soportado' };
    }
    if (Number(saleData?.payment?.reuseNcfOfSaleId || 0) &&
        !saleCorrectionsRepo.hasPermission(reqUser, 'sales.replace_invoice')) {
      return { ok: false, error: 'Permiso requerido para registrar una factura con el NCF de otra anulada' };
    }

    // Resolver reintentos ANTES de volver a exigir tokens de autorización que
    // ya fueron consumidos por la primera confirmación.
    const confirmed = salesRepo.getConfirmedOperation({
      operationId: saleData?.operationId,
      customer: saleData?.customer,
      items: saleData?.items,
      payment: saleData?.payment,
      type: saleData?.type || 'factura',
    });
    if (confirmed) {
      return { ok: true, ...confirmed, sale: salesRepo.getById(confirmed.saleId) };
    }

    // ── Validación básica de integridad (segunda línea de defensa tras el renderer) ──
    // Un taller puede cobrar solo mano de obra o un flete: la venta vale si
    // tiene artículos O cargos adicionales.
    // El POS los manda dentro de payment; otras rutas los pasan en la raíz.
    const _cargosVenta = Array.isArray(saleData?.payment?.charges) ? saleData.payment.charges
      : Array.isArray(saleData?.charges) ? saleData.charges : [];
    if (!saleData?.items?.length && !_cargosVenta.length) {
      return { ok: false, error: 'La venta debe tener al menos un producto o un cargo adicional' };
    }
    for (const item of saleData.items) {
      if (!item.qty || item.qty <= 0) {
        return { ok: false, error: `Cantidad inválida en "${item.product_name || 'producto'}"` };
      }
      if (item.qty > 99999) {
        return { ok: false, error: `Cantidad excesiva en "${item.product_name || 'producto'}" — máximo 99,999` };
      }
      if (typeof item.unit_price !== 'number' || item.unit_price < 0) {
        return { ok: false, error: `Precio inválido en "${item.product_name || 'producto'}"` };
      }
      if (item.unit_price > 99999999) {
        return { ok: false, error: `Precio excesivo en "${item.product_name || 'producto'}"` };
      }
    }

    // Verificar caja abierta. Todo cobro real necesita una sesión, incluido el
    // pago inicial de una factura a crédito.
    if (roleRequiresOpenCash(reqUser.role) && (saleData?.type || 'factura') === 'factura') {
      const session = cashRepo.getOpen(_reqTerminalId());
      if (!session) return { ok: false, error: 'Debes abrir la caja antes de vender' };
      saleData.session = session;
    }
    if (reqUser.role !== 'superadmin' &&
        (saleData?.type || 'factura') === 'factura' &&
        saleData?.payment?.method === 'credito' &&
        Number(saleData?.payment?.initialPaymentAmount || 0) > 0) {
      const session = cashRepo.getOpen(_reqTerminalId());
      if (!session) return { ok: false, error: 'Abre la caja antes de recibir el pago inicial' };
      saleData.session = session;
    }

    const priceOverrides = _salePriceOverrides(saleData);
    let priceApproval = null;
    let discountApproval = null;
    let creditLimitApproval = null;
    try {
      discountApproval = _resolveDiscountApproval(
        reqUser,
        saleData?.payment?.disc,
        saleData?.payment?.discountAuthToken
      );
    } catch (e) {
      return { ok: false, error: e.message };
    }
    if (discountApproval) {
      saleData.payment = {
        ...(saleData.payment || {}),
        discApprovedBy: discountApproval.userId,
      };
    }
    try {
      creditLimitApproval = _resolveCreditLimitApproval(
        reqUser, saleData?.payment?.creditLimitAuthToken, saleData?.customer?.id
      );
    } catch (e) {
      return { ok: false, error: e.message };
    }
    saleData.payment = {
      ...(saleData.payment || {}),
      creditLimitApprovedBy: creditLimitApproval?.userId || null,
      creditLimitApprovedMaxAmount: creditLimitApproval?.maxAmount || 0,
    };
    if (priceOverrides.length) {
      try {
        priceApproval = _resolvePriceChangeApproval(
          reqUser,
          priceOverrides,
          saleData?.payment?.priceChangeAuthToken
        );
      } catch (e) {
        return { ok: false, error: e.message };
      }
      saleData.payment = {
        ...(saleData.payment || {}),
        priceChangeApprovedBy: priceApproval.userId,
      };
    }

    // La nota de débito solo nace del flujo de correcciones, con sus permisos.
    const { debitNote: _ignoredDebitNote, ...posSaleData } = saleData || {};
    // Sustituir factura: la factura nueva y la nota de crédito de la original
    // se registran juntas en el repositorio de correcciones.
    const substitutesSaleId = Number(posSaleData?.payment?.substitutesSaleId || 0);
    if (substitutesSaleId && (posSaleData?.type || 'factura') !== 'factura') {
      return { ok: false, error: 'La sustitución debe emitirse como factura' };
    }
    const result = substitutesSaleId
      ? saleCorrectionsRepo.substituteInvoice({
          originalSaleId: substitutesSaleId,
          reason: posSaleData.payment.substitutionReason,
          saleData: posSaleData,
          userId: reqUser.id,
          terminalId: _reqTerminalId(),
        })
      : salesRepo.create({ ...posSaleData, user: reqUser });
    if (!result.idempotent) {
      for (const applicationId of result.favorApplication?.applicationIds || []) {
        _acctHook(() => accountingRepo.generateFavorApplicationEntry({ applicationId, userId: requestUserId }));
      }
    }
    if (substitutesSaleId && !result.idempotent) {
      for (const returnId of result.substitution?.creditNoteIds || []) {
        _acctHook(() => accountingRepo.generateReturnEntry({ returnSaleId: returnId, userId: requestUserId }));
      }
    }
    if (!result.idempotent && priceApproval?.token) _privAuthTokens.delete(priceApproval.token);
    if (!result.idempotent && discountApproval?.token) _privAuthTokens.delete(discountApproval.token);
    if (!result.idempotent && creditLimitApproval?.token) _privAuthTokens.delete(creditLimitApproval.token);
    if (!result.idempotent && priceOverrides.length) {
      audit(requestUserId, reqUser.name, 'precio_venta_autorizado', 'sales', result.saleId,
            `Autorizado por ${priceApproval.name} (${priceApproval.role}) | ${_priceOverrideDetail(priceOverrides)}`);
    }
    if (!result.idempotent && discountApproval) {
      audit(requestUserId, reqUser.name, 'descuento_venta_autorizado', 'sales', result.saleId,
            `${Number(saleData.payment.disc).toFixed(2)}% autorizado por ${discountApproval.name}`);
    }
    if (!result.idempotent && Number(result.autoCreditLimitAssigned || 0) > 0) {
      audit(requestUserId, reqUser.name, 'limite_credito_asignado_desde_pos', 'customers', result.customerId || saleData?.customer?.id,
            `Límite RD$${Number(result.autoCreditLimitAssigned).toFixed(2)}${creditLimitApproval ? ` autorizado por ${creditLimitApproval.name}` : ''}`);
    }
    // Contabilidad en vivo: asiento de venta (Débito Caja/Banco/CxC · Crédito
    // Ingresos + ITBIS · Costo/Inventario). Se auto-guarda por tipo/idempotencia.
    if ((saleData?.type || 'factura') === 'factura') {
      _acctHook(() => accountingRepo.generateSaleEntry({ saleId: result.saleId, userId: requestUserId }));
      if (result.convertedQuoteId) {
        _acctHook(() => accountingRepo.reverseSourceEntry(
          'venta', result.convertedQuoteId, requestUserId, 'Cotización convertida desde Punto de Venta'
        ));
      }
      if (result.initialPaymentId) {
        _acctHook(() => accountingRepo.generatePaymentEntry({
          paymentId: result.initialPaymentId, userId: requestUserId,
        }));
      }
      if (result.convertedConduceId) {
        audit(requestUserId, reqUser.name, 'conduce_facturado_desde_pos', 'delivery_notes', result.convertedConduceId,
          `${result.convertedConduceNumber || '#' + result.convertedConduceId} → ${result.documentNumberFmt || '#' + result.saleId}`);
      }
    }
    return { ok: true, ...result, sale: salesRepo.getById(result.saleId) };
  } catch (e) {
    console.error('[sales:create]', e);
    return { ok: false, error: e.message };
  }
});

// ── Preventa y despacho: órdenes compartidas entre terminales ─────────────
function _checkoutAuthorizedUser(requestUserId) {
  return _moduleAuthorizedUser(requestUserId, 'preventa');
}

ipcMain.handle('checkout:create', async (_, { orderData, requestUserId } = {}) => {
  try {
    const reqUser = _checkoutAuthorizedUser(requestUserId);
    if (!orderData?.items?.length) return { ok: false, error: 'La orden debe tener productos' };

    const overrides = _salePriceOverrides({ items: orderData.items });
    let priceApprovedBy = null;
    let priceApproval = null;
    let discountApproval = null;
    try {
      discountApproval = _resolveDiscountApproval(
        reqUser, orderData.discountPct, orderData.discountAuthToken
      );
    } catch (e) {
      return { ok: false, error: e.message };
    }
    if (overrides.length) {
      try {
        priceApproval = _resolvePriceChangeApproval(
          reqUser,
          overrides,
          orderData.priceChangeAuthToken
        );
        priceApprovedBy = priceApproval.userId;
      } catch (e) {
        return { ok: false, error: e.message };
      }
    }

    const order = checkoutOrdersRepo.create({
      ...orderData,
      createdBy: reqUser.id,
      createdByName: reqUser.name,
      terminalId: _reqTerminalId(),
      priceApprovedBy,
      discountApprovedBy: discountApproval?.userId || null,
      reservationMinutes: Number(settingsRepo.get('checkout_reservation_minutes')) || 30,
    });
    if (priceApproval?.token) _privAuthTokens.delete(priceApproval.token);
    if (discountApproval?.token) _privAuthTokens.delete(discountApproval.token);
    return { ok: true, data: order };
  } catch (e) {
    console.error('[checkout:create]', e);
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('checkout:list', async (_, { statuses, limit, requestUserId } = {}) => {
  try {
    _checkoutAuthorizedUser(requestUserId);
    return { ok: true, data: checkoutOrdersRepo.list({ statuses, limit }) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('checkout:getById', async (_, { id, requestUserId } = {}) => {
  try {
    _checkoutAuthorizedUser(requestUserId);
    const order = checkoutOrdersRepo.getById(id);
    return order ? { ok: true, data: order } : { ok: false, error: 'Orden no encontrada' };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('checkout:cancel', async (_, { id, reason, requestUserId } = {}) => {
  try {
    const reqUser = _checkoutAuthorizedUser(requestUserId);
    const order = checkoutOrdersRepo.cancel({ id, reason, user: reqUser });
    return { ok: true, data: order };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('checkout:dispatch', async (_, { id, requestUserId } = {}) => {
  try {
    const reqUser = _checkoutAuthorizedUser(requestUserId);
    const order = checkoutOrdersRepo.markDispatched({ id, user: reqUser });
    return { ok: true, data: order };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('checkout:pay', async (_, { id, payment, requestUserId } = {}) => {
  try {
    const reqUser = _checkoutAuthorizedUser(requestUserId);
    const terminalId = _reqTerminalId();
    const session = cashRepo.getOpen(terminalId);
    const method = payment?.method || 'efectivo';
    const pendingOrder = checkoutOrdersRepo.getById(id);
    if (!pendingOrder) return { ok: false, error: 'Orden no encontrada' };
    if (['paid', 'dispatched'].includes(pendingOrder.status) && pendingOrder.sale_id) {
      const confirmed = salesRepo.getConfirmationById(pendingOrder.sale_id, { idempotent: true });
      if (!confirmed) return { ok: false, error: 'La orden cobrada no tiene una venta recuperable' };
      return {
        ok: true,
        ...confirmed,
        order: pendingOrder,
        sale: salesRepo.getById(confirmed.saleId),
      };
    }
    const requestedDiscount = payment?.disc !== undefined
      ? Number(payment.disc) : Number(pendingOrder.discount_pct || 0);
    const keepsAuthorizedDiscount = requestedDiscount > 10
      && Math.abs(requestedDiscount - Number(pendingOrder.discount_pct || 0)) < 0.0001
      && Number(pendingOrder.discount_approved_by || 0) > 0;
    let discountApproval = null;
    let creditLimitApproval = null;
    if (!keepsAuthorizedDiscount) {
      try {
        discountApproval = _resolveDiscountApproval(
          reqUser, requestedDiscount, payment?.discountAuthToken
        );
      } catch (e) {
        return { ok: false, error: e.message };
      }
    }
    try {
      creditLimitApproval = _resolveCreditLimitApproval(
        reqUser, payment?.creditLimitAuthToken, pendingOrder.customer_id
      );
    } catch (e) {
      return { ok: false, error: e.message };
    }
    payment = {
      ...(payment || {}),
      creditLimitApprovedBy: creditLimitApproval?.userId || null,
      creditLimitApprovedMaxAmount: creditLimitApproval?.maxAmount || 0,
    };
    if (reqUser.role === 'cajero' && !session) {
      return { ok: false, error: 'Debes abrir la caja de esta terminal antes de cobrar' };
    }
    if (method !== 'credito' && !session) {
      return { ok: false, error: 'Abre la caja de esta terminal para registrar el cobro' };
    }
    const result = checkoutOrdersRepo.pay({
      id, payment: payment || {}, session, user: reqUser, terminalId,
    });
    if (discountApproval?.token) _privAuthTokens.delete(discountApproval.token);
    if (creditLimitApproval?.token) _privAuthTokens.delete(creditLimitApproval.token);
    if (discountApproval) {
      audit(requestUserId, reqUser.name, 'descuento_orden_autorizado', 'sales', result.saleId,
            `${requestedDiscount.toFixed(2)}% autorizado por ${discountApproval.name}`);
    }
    if (Number(result.autoCreditLimitAssigned || 0) > 0) {
      audit(requestUserId, reqUser.name, 'limite_credito_asignado_desde_pos', 'customers', pendingOrder.customer_id,
            `Límite RD$${Number(result.autoCreditLimitAssigned).toFixed(2)}${creditLimitApproval ? ` autorizado por ${creditLimitApproval.name}` : ''}`);
    }
    _acctHook(() => accountingRepo.generateSaleEntry({ saleId: result.saleId, userId: requestUserId }));
    if (result.initialPaymentId) {
      _acctHook(() => accountingRepo.generatePaymentEntry({
        paymentId: result.initialPaymentId, userId: requestUserId,
      }));
    }
    return { ok: true, ...result, sale: salesRepo.getById(result.saleId) };
  } catch (e) {
    console.error('[checkout:pay]', e);
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('sales:getById', async (_, { id }) => {
  return salesRepo.getById(id);
});

ipcMain.handle('sales:getAll', async (_, filters) => {
  return salesRepo.getAll(filters);
});

ipcMain.handle('sales:count', async (_, filters) => {
  try {
    return salesRepo.countAll(filters || {});
  } catch (e) {
    console.error('[sales:count]', e);
    return 0;
  }
});

// Canal para que el renderer registre errores en el log persistente (Fase 2)
ipcMain.handle('log:error', async (_, { tag, message, extra } = {}) => {
  try { logError(tag || 'renderer', message || '', extra); } catch {}
  return true;
});

ipcMain.handle('sales:search', async (_, { q, limit, productIds } = {}) => {
  try {
    return salesRepo.search(q, limit || 8, productIds || []);
  } catch (e) {
    console.error('[sales:search]', e);
    return [];
  }
});

ipcMain.handle('sales:getByOperation', async (_, { saleData, requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };
    const confirmed = salesRepo.getConfirmedOperation({
      operationId: saleData?.operationId,
      customer: saleData?.customer,
      items: saleData?.items,
      payment: saleData?.payment,
      type: saleData?.type || 'factura',
    });
    return confirmed
      ? { ok: true, found: true, ...confirmed, sale: salesRepo.getById(confirmed.saleId) }
      : { ok: true, found: false };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('sales:corrections:getImpact', async (_, { id, saleDate, requestUserId } = {}) => {
  try {
    return { ok: true, data: saleCorrectionsRepo.impact(id, saleDate, requestUserId) };
  } catch (e) {
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

ipcMain.handle('sales:corrections:changeDate', async (_, data = {}) => {
  try {
    const result = saleCorrectionsRepo.changeDate({
      saleId: data.id,
      newSaleDate: data.saleDate,
      reason: data.reason,
      userId: data.requestUserId,
      authorizedByUserId: data.authorizedByUserId || data.requestUserId,
      expectedRevision: data.expectedRevision,
      idempotencyKey: data.idempotencyKey,
      terminalId: data.terminalId || '',
      ipAddress: data.ipAddress || '',
    });
    return { ok: true, ...result };
  } catch (e) {
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

// Compatibilidad con renderers anteriores: conserva el canal, pero lo dirige
// al servicio seguro y exige motivo/idempotencia; nunca vuelve a tocar created_at.
ipcMain.handle('sales:updateDate', async (_, data = {}) => {
  try {
    const result = saleCorrectionsRepo.changeDate({
      saleId: data.id,
      newSaleDate: data.saleDate,
      reason: data.reason,
      userId: data.requestUserId,
      authorizedByUserId: data.authorizedByUserId || data.requestUserId,
      expectedRevision: data.expectedRevision,
      idempotencyKey: data.idempotencyKey,
      terminalId: data.terminalId || '',
    });
    return { ok: true, ...result };
  } catch (e) {
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

ipcMain.handle('sales:corrections:updateAdministrative', async (_, data = {}) => {
  try {
    const result = saleCorrectionsRepo.updateAdministrativeData({
      saleId: data.id,
      values: data.values,
      reason: data.reason,
      userId: data.requestUserId,
      expectedRevision: data.expectedRevision,
      idempotencyKey: data.idempotencyKey,
      terminalId: data.terminalId || '',
    });
    return { ok: true, ...result };
  } catch (e) {
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

ipcMain.handle('sales:corrections:getProductModel', async (_, { id, requestUserId } = {}) => {
  try {
    return { ok: true, data: saleCorrectionsRepo.productCorrectionModel(id, requestUserId) };
  } catch (e) {
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

ipcMain.handle('sales:corrections:correctProducts', async (_, data = {}) => {
  try {
    const reqUser = authRepo.findById(data.requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };
    const session = cashRepo.getOpen(_reqTerminalId());
    const result = saleCorrectionsRepo.correctProducts({
      saleId: data.id,
      lines: data.lines,
      addedItems: data.addedItems,
      reason: data.reason,
      userId: data.requestUserId,
      expectedRevision: data.expectedRevision,
      idempotencyKey: data.idempotencyKey,
      terminalId: data.terminalId || _reqTerminalId(),
      session,
      additionPaymentMethod: data.additionPaymentMethod,
      correctionIntent: data.correctionIntent,
    });
    for (const returnId of result.returnIds || []) {
      _acctHook(() => accountingRepo.generateReturnEntry({
        returnSaleId: returnId,
        userId: data.requestUserId,
      }));
    }
    if (result.additionSaleId) {
      _acctHook(() => accountingRepo.generateSaleEntry({
        saleId: result.additionSaleId,
        userId: data.requestUserId,
      }));
    }
    if (result.directAmendment && !result.idempotent) {
      _acctHook(() => accountingRepo.regenerateSaleEntry({
        saleId: result.data?.id || data.id,
        userId: data.requestUserId,
        reason: `Corrección directa: ${String(data.reason || '').trim()}`,
      }));
    }
    return { ok: true, ...result };
  } catch (e) {
    console.error('[sales:corrections:correctProducts]', e);
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

ipcMain.handle('sales:corrections:getMonetaryCreditModel', async (_, { id, requestUserId } = {}) => {
  try {
    return { ok: true, data: saleCorrectionsRepo.monetaryCreditModel(id, requestUserId) };
  } catch (e) {
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

ipcMain.handle('sales:corrections:createMonetaryCredit', async (_, data = {}) => {
  try {
    const reqUser = authRepo.findById(data.requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };
    const session = cashRepo.getOpen(_reqTerminalId());
    const result = saleCorrectionsRepo.createMonetaryCredit({
      saleId: data.id,
      amount: data.amount,
      reason: data.reason,
      userId: data.requestUserId,
      expectedRevision: data.expectedRevision,
      idempotencyKey: data.idempotencyKey,
      terminalId: data.terminalId || _reqTerminalId(),
      session,
    });
    for (const returnId of result.returnIds || []) {
      _acctHook(() => accountingRepo.generateReturnEntry({
        returnSaleId: returnId,
        userId: data.requestUserId,
      }));
    }
    // Sobre un e-CF aceptado, la nota de crédito monetaria es una E34 (código 3).
    let ecfNote = { ecfNote: null, ecfNoteError: '' };
    for (const returnId of result.returnIds || []) {
      const credit = require('./database').getDB().prepare('SELECT original_sale_id,total FROM sales WHERE id=?').get(returnId);
      if (credit?.original_sale_id) {
        ecfNote = reserveEcfNote({
          saleId: credit.original_sale_id, sourceKind: 'return', sourceSaleId: returnId, code: 3,
          amount: credit.total, reason: 'Nota de crédito: ' + String(data.reason || ''), userId: data.requestUserId,
        });
      }
    }
    return { ok: true, ...result, ...ecfNote };
  } catch (e) {
    console.error('[sales:corrections:createMonetaryCredit]', e);
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

ipcMain.handle('sales:corrections:getPaymentMethodModel', async (_, { id, requestUserId } = {}) => {
  try {
    return { ok: true, data: saleCorrectionsRepo.paymentMethodChangeModel(id, requestUserId) };
  } catch (e) {
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

ipcMain.handle('sales:corrections:changePaymentMethod', async (_, data = {}) => {
  try {
    const reqUser = authRepo.findById(data.requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };
    const result = saleCorrectionsRepo.changePaymentMethod({
      saleId: data.id,
      newMethod: data.newMethod,
      financialAccountId: data.financialAccountId,
      cardBrand: data.cardBrand,
      cardLast4: data.cardLast4,
      reference: data.reference,
      reason: data.reason,
      userId: data.requestUserId,
      expectedRevision: data.expectedRevision,
      idempotencyKey: data.idempotencyKey,
      terminalId: data.terminalId || _reqTerminalId(),
    });
    if (!result.idempotent) {
      _acctHook(() => accountingRepo.regenerateSaleEntry({
        saleId: data.id,
        userId: data.requestUserId,
        reason: `Cambio de método de pago: ${String(data.reason || '').trim()}`,
      }));
    }
    return { ok: true, ...result };
  } catch (e) {
    console.error('[sales:corrections:changePaymentMethod]', e);
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

ipcMain.handle('sales:corrections:getDebitNoteModel', async (_, { id, requestUserId } = {}) => {
  try {
    return { ok: true, data: saleCorrectionsRepo.debitNoteModel(id, requestUserId) };
  } catch (e) {
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

ipcMain.handle('sales:corrections:createDebitNote', async (_, data = {}) => {
  try {
    const reqUser = authRepo.findById(data.requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };
    const session = cashRepo.getOpen(_reqTerminalId());
    const result = saleCorrectionsRepo.createDebitNote({
      saleId: data.id,
      amount: data.amount,
      concept: data.concept,
      taxable: data.taxable !== false,
      settlement: data.settlement,
      financialAccountId: data.financialAccountId,
      cardBrand: data.cardBrand,
      cardLast4: data.cardLast4,
      reference: data.reference,
      reason: data.reason,
      userId: data.requestUserId,
      idempotencyKey: data.idempotencyKey,
      terminalId: data.terminalId || _reqTerminalId(),
      session,
    });
    if (!result.idempotent && result.debitNoteId) {
      _acctHook(() => accountingRepo.generateSaleEntry({
        saleId: result.debitNoteId,
        userId: data.requestUserId,
      }));
    }
    // Sobre un e-CF aceptado, la nota de débito es una E33 (código 3) con el neto y el ITBIS del documento local.
    // Es idempotente por origen, así que un reintento con la misma clave devuelve la misma nota.
    let ecfNote = { ecfNote: null, ecfNoteError: '' };
    if (result.debitNoteId) {
      ecfNote = reserveEcfNote({
        saleId: data.id, sourceKind: 'debit', sourceSaleId: result.debitNoteId, type: 'E33', code: 3,
        amount: result.debitTotal, parts: { net: Math.round((result.debitTotal - result.taxAmount) * 100) / 100, tax: result.taxAmount },
        reason: 'Nota de débito: ' + String(data.reason || ''), userId: data.requestUserId,
      });
    }
    return { ok: true, ...result, ...ecfNote };
  } catch (e) {
    console.error('[sales:corrections:createDebitNote]', e);
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

ipcMain.handle('sales:corrections:getReplacementModel', async (_, { id, requestUserId } = {}) => {
  try {
    return { ok: true, data: saleCorrectionsRepo.replacementModel(id, requestUserId) };
  } catch (e) {
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

ipcMain.handle('sales:reuseNcfModel', async (_, { id, requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !saleCorrectionsRepo.hasPermission(reqUser, 'sales.replace_invoice')) {
      return { ok: false, error: 'Permiso requerido: sales.replace_invoice' };
    }
    return { ok: true, data: salesRepo.reuseNcfModel(id) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('sales:corrections:getHistory', async (_, { id, requestUserId } = {}) => {
  try {
    return { ok: true, data: saleCorrectionsRepo.history(id, requestUserId) };
  } catch (e) {
    return { ok: false, error: e.message, code: e.code || 'VALIDATION_ERROR' };
  }
});

ipcMain.handle('sales:getCancellationOptions', async (_, { id, requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !saleCorrectionsRepo.hasPermission(reqUser, 'sales.cancel')) {
      return { ok: false, error: 'Permiso requerido: sales.cancel' };
    }
    return { ok: true, data: salesRepo.getCancellationOptions(id) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('sales:cancel', async (_, {
  id, reason, requestUserId, reuseNcf, paymentDisposition, targetSaleId, operationId
}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !saleCorrectionsRepo.hasPermission(reqUser, 'sales.cancel')) {
      return { ok: false, error: 'Permiso requerido: sales.cancel' };
    }
    const sale = salesRepo.getById(id);
    if (!sale) return { ok: false, error: 'Venta no encontrada' };
    // Reintento seguro: si la BD confirmó la anulación pero la respuesta IPC se
    // perdió, no se repite inventario, caja ni contabilidad.
    if (sale.status === 'cancelled') {
      const resolution = salesRepo.getCancellationResolution(id);
      if (resolution && operationId && resolution.operationId !== operationId) {
        return { ok: false, error: 'Esta factura ya fue anulada con otra operación' };
      }
      if (resolution && paymentDisposition && resolution.disposition !== paymentDisposition) {
        return { ok: false, error: 'La clave de operación ya fue usada con otra decisión sobre los abonos' };
      }
      if (resolution && paymentDisposition === 'reapply' &&
          Number(resolution.targetSaleId || 0) !== Number(targetSaleId || 0)) {
        return { ok: false, error: 'La clave de operación ya fue usada con otra factura de destino' };
      }
      // Recuperación tras cierre inesperado: ambos hooks son idempotentes. Si
      // la venta se confirmó pero la app cerró antes del asiento, el reintento
      // termina la contabilidad sin volver a tocar caja, balance o inventario.
      if (resolution?.resolutionId) {
        _acctHook(() => accountingRepo.generateSaleCancellationPaymentEntry({
          resolutionId: resolution.resolutionId,
          userId: requestUserId,
        }));
      }
      _acctHook(() => accountingRepo.reverseSourceEntry(
        'venta', id, requestUserId, 'Venta anulada: ' + (reason || '')
      ));
      return {
        ok: true,
        idempotent: true,
        isReturn: sale.type === 'devolucion',
        originalSaleId: sale.original_sale_id || null,
        overpayment: 0,
        ...(resolution || {}),
        ...(sale.type === 'devolucion' ? {} : reserveEcfNote({
          saleId: id, sourceKind: 'void', code: 1, reason: 'Anulación: ' + (reason || ''), userId: requestUserId,
        })),
      };
    }

    // Una nota de crédito no puede anularse con las reglas de una venta normal:
    // debe retirar el inventario repuesto y restaurar la CxC cuando corresponda.
    if (sale.type === 'devolucion') {
      const result = returnsRepo.cancel(id, reason, requestUserId, reqUser.name);
      _acctHook(() => accountingRepo.reverseSourceEntry(
        'devolucion', id, requestUserId, 'Devolución anulada: ' + (reason || '')
      ));
      return { ok: true, isReturn: true, originalSaleId: result.originalSaleId, overpayment: 0 };
    }

    const session = cashRepo.getOpen(_reqTerminalId());
    const cancelResult = salesRepo.cancel(id, reason, requestUserId, reqUser.name, {
      reuseNcf: !!reuseNcf,
      paymentDisposition,
      targetSaleId,
      operationId,
      reversalSessionId: session?.id || null,
    });
    if (cancelResult?.resolutionId) {
      _acctHook(() => accountingRepo.generateSaleCancellationPaymentEntry({
        resolutionId: cancelResult.resolutionId,
        userId: requestUserId,
      }));
    }
    // Contabilidad en vivo: reversar el asiento de la venta anulada.
    _acctHook(() => accountingRepo.reverseSourceEntry('venta', id, requestUserId, 'Venta anulada: ' + (reason || '')));
    // Un e-CF aceptado se anula con su nota de crédito E34 (código 1). Se reserva aquí y se envía
    // desde la pantalla; si no se pudo reservar, la anulación queda hecha y se avisa.
    const ecfNote = reserveEcfNote({
      saleId: id, sourceKind: 'void', code: 1, reason: 'Anulación: ' + (reason || ''), userId: requestUserId,
    });
    return { ok: true, ...(cancelResult || {}), overpayment: cancelResult?.overpayment || 0, ...ecfNote };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('sales:deleteQuote', async (_, { id, requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !reqUser.active) return { ok: false, error: 'Usuario no válido' };
    const sale = salesRepo.getById(id);
    if (!sale || sale.type !== 'cotizacion') {
      return { ok: false, error: 'Cotización no encontrada' };
    }
    // Versiones anteriores podían generar por error un asiento para cotizaciones.
    accountingRepo.reverseSourceEntry(
      'venta', id, requestUserId, 'Cotización eliminada'
    );
    return { ok: true, ...salesRepo.deleteQuote(id, requestUserId, reqUser.name) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('documents:issue', async (_, { kind, sourceType, sourceId } = {}) => {
  try {
    const issued = documentNumberRepo.issue(kind, sourceType || '', sourceId || '');
    return { ok: true, data: issued };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('documents:getSequences', async (_, { requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin', 'superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Sin permisos' };
    }
    return {
      ok: true,
      data: documentNumberRepo.getSequences(),
      activeInvoiceKind: documentNumberRepo.activeInvoiceKind(),
    };
  } catch (e) { return { ok: false, error: e.message }; }
});

// Próximo número de factura, solo lectura. El cajero necesita verlo en el POS
// antes de cobrar y no puede abrir Configuración; este número aparecerá impreso
// en su propia factura, así que no revela nada que no vaya a ver igual.
ipcMain.handle('documents:peekNextInvoice', async () => {
  try {
    const kind = documentNumberRepo.activeInvoiceKind();
    const sequence = documentNumberRepo.getSequences().find(row => row.kind === kind) || {};
    const next = Number(sequence.current || 0) + 1;
    const pad = Math.max(1, Math.min(12, Number(sequence.pad_length || 8)));
    const prefix = String(sequence.prefix || '');
    return { ok: true, kind, number: next, formatted: `${prefix}${String(next).padStart(pad, '0')}` };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('documents:updateSequence', async (_, { kind, data, requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin', 'superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Sin permisos' };
    }
    const updated = documentNumberRepo.updateSequence(kind, data || {});
    audit(requestUserId, reqUser.name, 'secuencia_documental_actualizada', 'document_sequences', null,
      `${kind}: próximo ${Number(updated.current || 0) + 1}`);
    return { ok: true, data: updated };
  } catch (e) { return { ok: false, error: e.message }; }
});

// ── Devoluciones ──────────────────────────────
ipcMain.handle('sales:return', async (_, { originalSaleId, items, reason, requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser) return { ok: false, error: 'Usuario no válido' };
    if (!saleCorrectionsRepo.hasPermission(reqUser, 'sales.request_return')) {
      return { ok: false, error: 'Permiso requerido: sales.request_return' };
    }
    if (String(reason || '').trim().length < 5) {
      return { ok: false, error: 'El motivo de la devolución es obligatorio y debe ser específico' };
    }

    // Verificar caja abierta
    const session = cashRepo.getOpen(_reqTerminalId());
    if (!session) return { ok: false, error: 'Debes tener la caja abierta para procesar devoluciones' };

    const result = returnsRepo.create({
      originalSaleId,
      items,
      session,
      user: reqUser,
      reason,
      allowEcfNote: true,
    });

    // Contabilidad en vivo: asiento de devolución (nota de crédito).
    _acctHook(() => accountingRepo.generateReturnEntry({ returnSaleId: result.returnId, userId: requestUserId }));
    // Sobre un e-CF aceptado, la devolución lleva su nota E34 (código 3 por lo devuelto).
    const ecfNote = reserveEcfNote({
      saleId: originalSaleId, sourceKind: 'return', sourceSaleId: result.returnId, code: 3,
      amount: result.total, reason: 'Devolución: ' + reason, userId: requestUserId,
    });
    return { ok: true, ...result, ...ecfNote };
  } catch (e) {
    console.error('[sales:return]', e);
    return { ok: false, error: e.message };
  }
});

// ── Reportes ──────────────────────────────────
registerReportsHandlers({
  _moduleAuthorizedUser,
  authRepo,
  ipcMain,
  reportsRepo,
});









// ── Auditoría ─────────────────────────────────
function _auditReader(requestUserId) {
  const reqUser = authRepo.findById(requestUserId);
  if (!reqUser || reqUser.active === 0 ||
      !['admin', 'superadmin'].includes(reqUser.role)) {
    throw new Error('Solo administradores pueden consultar Auditoría');
  }
  return reqUser;
}

function _auditPage({ limit = 100, offset = 0, action, entity } = {}) {
  const dbInst = require('./database').getDB();
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 100));
  const safeOffset = Math.max(0, Number(offset) || 0);
  let whereSql = '';
  const params = [];
  const where = [];
  if (action) { where.push('action LIKE ?'); params.push(`%${String(action).slice(0, 80)}%`); }
  if (entity) { where.push('entity=?'); params.push(String(entity).slice(0, 80)); }
  if (where.length) whereSql = ' WHERE ' + where.join(' AND ');
  const total = dbInst.prepare(`SELECT COUNT(*) count FROM audit_logs${whereSql}`)
    .get(...params)?.count || 0;
  const rows = dbInst.prepare(`
    SELECT * FROM audit_logs${whereSql}
    ORDER BY id DESC LIMIT ? OFFSET ?
  `).all(...params, safeLimit, safeOffset);
  return {
    rows,
    total,
    offset: safeOffset,
    nextOffset: safeOffset + rows.length < total ? safeOffset + rows.length : null,
  };
}

ipcMain.handle('audit:getLogs', async (_, {
  limit = 200, offset = 0, action, entity, requestUserId
} = {}) => {
  try {
    _auditReader(requestUserId);
    return _auditPage({ limit, offset, action, entity }).rows;
  } catch (e) {
    return [];
  }
});

ipcMain.handle('audit:getLogsPage', async (_, {
  limit = 100, offset = 0, action, entity, requestUserId
} = {}) => {
  try {
    _auditReader(requestUserId);
    return { ok: true, data: _auditPage({ limit, offset, action, entity }) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('audit:log', async (_, {
  action, entity, entityId, detail, userId, requestUserId
} = {}) => {
  try {
    if (!action) return { ok: false, error: 'action requerida' };
    const actorId = Number(requestUserId || userId) || null;
    const reqUser = actorId ? authRepo.findById(actorId) : null;
    if (!reqUser || reqUser.active === 0) {
      return { ok: false, error: 'Usuario no válido para registrar Auditoría' };
    }
    const allowedRendererActions = new Set([
      'barcode_printer_calibrated', 'barcode_print',
      'barcode_design_saved', 'barcode_module_enabled',
      'barcode_module_disabled', 'module_toggled',
    ]);
    if (!allowedRendererActions.has(String(action))) {
      return { ok: false, error: 'La acción de auditoría debe registrarse desde su módulo de origen' };
    }
    audit(reqUser.id, reqUser.name, String(action).slice(0, 80),
      String(entity || '').slice(0, 80), entityId || null,
      String(detail || '').slice(0, 2000));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ── Categorías ────────────────────────────────


ipcMain.handle('categories:create', async (_, { name, requestUserId }) => {
  try {
    if (!name?.trim()) return { ok: false, error: 'El nombre es requerido' };
    const reqUser = _inventoryAuthorizedUser(requestUserId);
    const dbInst = require('./database').getDB();
    const r = dbInst.prepare('INSERT INTO categories(name) VALUES(?)').run(name.trim());
    audit(requestUserId, reqUser.name, 'categoria_creada', 'categories', r.lastInsertRowid, name);
    return { ok: true, id: r.lastInsertRowid };
  } catch(e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('categories:delete', async (_, { id, requestUserId }) => {
  try {
    const reqUser = _inventoryAuthorizedUser(requestUserId);
    const dbInst = require('./database').getDB();
    dbInst.prepare('DELETE FROM categories WHERE id=?').run(id);
    audit(requestUserId, reqUser.name, 'categoria_eliminada', 'categories', id, '');
    return { ok: true };
  } catch(e) { return { ok: false, error: e.message }; }
});


ipcMain.handle('db:vacuum', async (_, { requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || reqUser.role !== 'superadmin') {
      return { ok: false, error: 'Solo el Super Admin puede ejecutar VACUUM' };
    }
    const dbInst = require('./database').getDB();
    dbInst.exec('VACUUM');
    audit(requestUserId, reqUser.name, 'db_vacuum', 'system', null, 'VACUUM ejecutado');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('license:revoke', async (_, { requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || reqUser.role !== 'superadmin') {
      return { ok: false, error: 'Solo el Super Admin puede revocar licencias' };
    }
    const licensePath   = path.join(DATA_DIR, 'license.key');
    if (fs.existsSync(licensePath))   fs.unlinkSync(licensePath);
    // Revocar no reinicia la fecha de instalación: de lo contrario se podría
    // obtener un período de gracia nuevo en cada ciclo de revocación.
    audit(requestUserId, reqUser.name, 'licencia_revocada', 'license', null, '');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ── Impresión ─────────────────────────────────

async function _assertPrinterQueueAvailable(webContents, printerName) {
  const requested = String(printerName || '').trim();
  if (!requested) return null;
  const printers = await webContents.getPrintersAsync();
  const match = (printers || []).find(printer => printer.name === requested);
  if (!match) {
    const error = new Error(
      `La impresora “${requested}” ya no está disponible. Revisa la conexión o selecciona otra impresora.`
    );
    error.code = 'PRINTER_UNAVAILABLE';
    throw error;
  }
  try {
    const { getPrinterRuntimeState } = require('./src/js/printer-profiles');
    const runtime = getPrinterRuntimeState(match);
    if (runtime.reportedIssue) {
      const detail = runtime.stateReason || 'el controlador no está aceptando trabajos';
      const error = new Error(`La impresora “${requested}” reporta una incidencia: ${detail}.`);
      error.code = 'PRINTER_NOT_READY';
      throw error;
    }
  } catch (error) {
    if (error?.code === 'PRINTER_NOT_READY') throw error;
  }
  return match;
}

/**
 * Imprime HTML en la impresora seleccionada.
 * - Si se pasa printerName, la preselecciona en el diálogo
 * - Registra el trabajo en print_jobs para auditoría y reimpresión
 */
// «Al terminar el ticket» (Centro de impresión → Calidad de impresión): en
// térmicas ESC/POS, avanza el papel hasta la cuchilla y corta. Por defecto lo
// hace el driver, como hasta ahora; mismo comportamiento que VELO Bridge.
async function _thermalFeedCut(printerName, isThermal) {
  const mode = settingsRepo.get('thermal_cut_mode') || 'driver';
  if (!isThermal || !printerName || mode === 'driver' || mode === 'none' || printEngines.isZebra(printerName)) return;
  if (mode === 'auto' && !/pos[- ]?\d{2}|\b(?:58|72|80) ?mm\b|xprinter|epson tm|\btm-?[tm]\d|bixolon|3nstar|rongta|gprinter|thermal|termica|receipt/i.test(printerName)) return;
  const lines = Math.max(0, Math.min(15, Number(settingsRepo.get('thermal_feed_lines') ?? 4)));
  await printEngines.printRaw({ printerName, data: printEngines.escposFeedCut(lines), userData: app.getPath('userData') })
    .catch(error => logWarn('print', 'No se pudo enviar el avance y corte', { printer: printerName, error: error.message }));
}

async function _attemptPrintHTML({ html, printerName, printerWidth, printerHeight, pageHint, copies = 1 }) {
  // isSizedMedia: rollos/etiquetas con tamaño explícito, incluso si se abre el
  // diálogo del sistema porque aún no hay una impresora seleccionada.
  // Para carta usamos 816px (≈ 8.5" a 96dpi) para que el layout renderice correcto
  // Para térmica 480px es suficiente — papel angosto
  const isThermal  = !!printerWidth;
  const printWin = new BrowserWindow({
    width:  isThermal ? 480 : 816,
    height: isThermal ? 700 : 1056,
    show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  });

  // Cargar desde ARCHIVO TEMPORAL, no desde data: URL. Los data: URLs son una
  // causa conocida de impresión en blanco en Electron/Chromium: el documento de
  // impresión no siempre recibe el frame renderizado. Un archivo local se imprime
  // de forma fiable en todas las plataformas.
  const printTempDir = path.join(app.getPath('userData'), 'print-temp');
  const tmpFile = path.join(printTempDir, `velo_print_${Date.now()}_${Math.random().toString(36).slice(2)}.html`);
  const cleanupTmp = () => { try { fs.unlinkSync(tmpFile); } catch {} };
  try {
    fs.mkdirSync(printTempDir, { recursive: true });
    fs.writeFileSync(tmpFile, html, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    await new Promise((resolve, reject) => {
      const loadTimeout = setTimeout(() => reject(new Error('Tiempo agotado cargando el documento de impresión')), 12000);
      printWin.webContents.once('did-finish-load', () => { clearTimeout(loadTimeout); resolve(); });
      printWin.webContents.once('did-fail-load', (_, __, errDesc) => {
        clearTimeout(loadTimeout);
        reject(new Error(errDesc || 'No se pudo cargar el documento'));
      });
      printWin.loadFile(tmpFile);
    });

    // Esperar a que la página realmente PINTE (dos frames), no solo un delay fijo.
    try {
      await printWin.webContents.executeJavaScript(
        'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))'
      );
    } catch {}
    await new Promise(r => setTimeout(r, isThermal ? 250 : 500));
    // Térmica: negro puro y logos en blanco y negro (la impresora no tiene grises).
    if (isThermal) await printWin.webContents.executeJavaScript(printEngines.BLACK_WHITE_SCRIPT).catch(() => {});
    // Segunda barrera, ejecutada en el proceso principal inmediatamente antes
    // de imprimir. Evita que una selección que desapareció después de abrir el
    // modal termine en una cola equivocada o en un fallo silencioso.
    await _assertPrinterQueueAvailable(printWin.webContents, printerName);

    // Ancho del papel en micrones (printerWidth puede venir "50mm" o número)
    const toMicrons = (value, fallback) => {
      if (typeof value === 'string' && value.trim().toLowerCase().endsWith('mm')) {
        return Math.round(parseFloat(value) * 1000);
      }
      if (typeof value === 'number') return value;
      return parseInt(value, 10) || fallback;
    };
    let paperWidth = 80000;
    if (printerWidth) {
      paperWidth = toMicrons(printerWidth, 80000);
    }

    // Térmica: altura del papel = altura REAL del contenido. Antes se usaba
    // height:999999 (~1 metro), que en muchos drivers térmicos deja salir hojas
    // en blanco o rechaza el trabajo. Medir el contenido lo hace exacto.
    // 1px ≈ 264.58 micrones a 96dpi.
    let thermalHeight = 200000;
    try {
      const px = await printWin.webContents.executeJavaScript('document.body.scrollHeight');
      if (px && px > 0) thermalHeight = Math.round(px * 264.583) + 8000;  // +~3mm de margen
    } catch {}

    const fixedHeight = printerHeight ? toMicrons(printerHeight, thermalHeight) : 0;
    // Papel elegido por el usuario en documentos que lo declaran (p. ej. 607/608).
    const sheetPage = isThermal ? null : explicitSheetPage(html);
    const printOptions = {
      // Imprime DIRECTO (sin diálogo) siempre que haya una impresora elegida —
      // aplica tanto a térmica como a carta/láser. El diálogo solo aparece si no
      // se configuró ninguna impresora (deviceName vacío).
      silent:          !!printerName,
      printBackground: true,
      margins:         isThermal
        // El HTML ya define sus márgenes en mm. Añadir márgenes del driver aquí
        // desplaza y recorta especialmente las etiquetas de ancho completo.
        ? { marginType: 'custom', top: 0, bottom: 0, left: 0, right: 0 }
        : { marginType: 'default' },
      pageSize: isThermal
        ? { width: paperWidth, height: fixedHeight || thermalHeight }
        : pageHint === 'half-letter'
          ? { width: 139700, height: 107950 }
          : (sheetPage?.pageSize || 'Letter'),
      copies: Math.max(1, Math.min(9, parseInt(copies, 10) || 1)),
    };
    if (!isThermal && pageHint !== 'half-letter' && sheetPage?.landscape) printOptions.landscape = true;
    if (printerName) printOptions.deviceName = printerName;
    // Resolución real del rollo: sin ella Windows reescala la imagen y empasta la letra.
    if (isThermal) {
      const dpi = [203, 300].includes(Number(settingsRepo.get('printer_dpi'))) ? Number(settingsRepo.get('printer_dpi')) : 203;
      printOptions.dpi = { horizontal: dpi, vertical: dpi };
    }

    logInfo('print', `Imprimiendo`, { printer: printerName || '(dialogo)', thermal: isThermal, paperWidth, height: isThermal ? thermalHeight : (sheetPage ? `${sheetPage.pageSize}${sheetPage.landscape ? ' horizontal' : ''}` : 'letter') });

    // «Térmica nítida · ESC/POS» (Centro de impresión, igual que VELO Bridge): el
    // ticket como imagen 1-bit al ancho del cabezal, sin reescalar en Windows.
    // Si la impresora rechaza el envío directo, sale por Windows como antes.
    if (printerName && isThermal && !printEngines.isZebra(printerName) && settingsRepo.get('print_engine') === 'escpos') {
      try {
        const cutMode = settingsRepo.get('thermal_cut_mode') || 'driver';
        await printEngines.printEscpos({ html, printerName, copies: printOptions.copies, media: String(printerWidth),
          settings: { dpi: printOptions.dpi?.horizontal || 203, feedLines: Number(settingsRepo.get('thermal_feed_lines') ?? 4) },
          userData: app.getPath('userData'), cut: cutMode !== 'none' });
        logInfo('print', 'Ticket enviado en ESC/POS', { printer: printerName });
        return;
      } catch (error) {
        logWarn('print', 'ESC/POS no disponible; se imprime por Windows', { printer: printerName, error: error.message });
      }
    }

    // «PDF con Acrobat» (Centro de impresión): PDF del tamaño exacto del papel
    // impreso por Acrobat, como hacen otros sistemas. Solo con impresora elegida.
    // Solo hojas: en rollos térmicos Acrobat centra el ticket en la hoja del
    // driver y deja espacio arriba (mismo criterio que VELO Bridge).
    if (printerName && !isThermal && settingsRepo.get('print_engine') === 'pdf' && await printEngines.findAcrobat()) {
      const pageSize = typeof printOptions.pageSize === 'string' ? printOptions.pageSize
        : { width: printOptions.pageSize.width / 25400, height: printOptions.pageSize.height / 25400 };
      const pdf = await printWin.webContents.printToPDF({ pageSize, printBackground: true, landscape: !!printOptions.landscape,
        margins: isThermal ? { top: 0, bottom: 0, left: 0, right: 0 } : { marginType: 'default' } });
      await printEngines.printPdfBuffer({ pdf, printerName, copies: printOptions.copies, userData: app.getPath('userData') });
      await _thermalFeedCut(printerName, isThermal);
      logInfo('print', `Enviado a Acrobat`, { printer: printerName });
      return;
    }
    await new Promise((resolve, reject) => {
      printWin.webContents.print(printOptions, (success, errType) => {
        if (success) resolve();
        else {
          const error = new Error(errType || 'Impresión cancelada o fallida');
          if (/cancel/i.test(errType || '')) error.code = 'PRINT_CANCELLED';
          reject(error);
        }
      });
    });
    await _thermalFeedCut(printerName, isThermal);
    logInfo('print', `Enviado a impresora`, { printer: printerName || 'dialogo' });
  } finally {
    try { printWin.destroy(); } catch {}
    cleanupTmp();
  }
}

// Etiquetas Zebra en ZPL nativo (como Zebra Designer). Mismo motor que VELO
// Bridge (lib/print-engines.js es copia de cloud/apps/bridge/engines.cjs).
ipcMain.handle('print:zpl', async (_, { zpl, printerName, userConfirmed = false } = {}) => {
  try {
    if (userConfirmed !== true) throw new Error('La impresión requiere confirmación explícita');
    if (!printEngines.validZpl(zpl)) throw new Error('Las etiquetas no tienen un formato ZPL válido');
    const requested = String(printerName || '').trim();
    if (!requested) throw new Error('Selecciona la impresora de etiquetas');
    const settings = {
      darkness: Number(settingsRepo.get('barcode_zebra_darkness') || 20),
      speed: Number(settingsRepo.get('barcode_zebra_speed') || 3),
      dpi: Number(settingsRepo.get('barcode_printer_dpi') || 203),
      // Tipo de rollo: espacio entre etiquetas, marca negra o continuo (como VELO Bridge).
      mediaTracking: ['gap', 'mark', 'continuous'].includes(settingsRepo.get('barcode_zebra_tracking')) ? settingsRepo.get('barcode_zebra_tracking') : undefined,
      // Ancho real del cabezal (LP 2824: 56 mm): una etiqueta más ancha se encoge para no salirse.
      maxWidthMm: printEngines.zebraProfile(requested).maxWidthMm,
    };
    // Zebra EPL (LP 2824 original y similares): la misma etiqueta traducida a EPL2 (igual que VELO Bridge).
    const language = printEngines.zebraLanguage(requested, '', settingsRepo.get('barcode_zebra_language') || 'auto');
    const data = language === 'epl' ? printEngines.zplToEpl(zpl, settings) : printEngines.zplWithSettings(zpl, settings);
    await printEngines.printRaw({ printerName: requested, data, userData: app.getPath('userData') });
    logInfo('print', `Etiquetas ${language.toUpperCase()} enviadas`, { printer: requested });
    return { ok: true };
  } catch (e) {
    logError('print', 'Etiquetas ZPL', e);
    return { ok: false, error: e.message };
  }
});
ipcMain.handle('print:acrobat', async () => ({ ok: true, installed: Boolean(await printEngines.findAcrobat()) }));

// Ficha de la impresora: lo que su driver de Windows informa (tipo, papel,
// área imprimible real, cortador, tipo de rollo) y, si es Zebra, modelo,
// lenguaje y ancho de cabezal. Mismo código que VELO Bridge; se guarda 10 min.
const _printerFichaCache = new Map();
ipcMain.handle('print:printerProfile', async (_, { printerName } = {}) => {
  const name = String(printerName || '').trim();
  if (!name) return { ok: false, error: 'Elige una impresora' };
  const cached = _printerFichaCache.get(name);
  if (cached && Date.now() - cached.at < 600_000) return { ok: true, data: cached.data };
  const probe = await printEngines.probePrinter(name, app.getPath('userData')).catch(() => null);
  const zebra = printEngines.isZebra(name, probe?.driver || '');
  const data = { name, platform: process.platform, probe, zebra, zebraProfile: zebra ? printEngines.zebraProfile(name, probe?.driver || '', probe, settingsRepo.get('barcode_zebra_language') || 'auto') : null };
  _printerFichaCache.set(name, { at: Date.now(), data });
  return { ok: true, data };
});

// La validación documental NO es local-only: en una terminal cliente debe
// ejecutarse en el worker del negocio, dueño de la base central.
ipcMain.handle('print:validateReference', async (_, payload = {}) => {
  return validateLocalPrintReference(require('./database').getDB(), payload);
});

ipcMain.handle('print:html', async (_, {
  html, printerName, printerWidth, printerHeight, jobType, referenceId,
  userId, pageHint, copies, userConfirmed = false
}) => {
  try {
    if (userConfirmed !== true) {
      throw new Error('La impresión requiere confirmación explícita desde la vista previa');
    }
    const bridge = require('./src/main/ipc-bridge');
    await validatePrintReferenceForMode({
      mode: bridge.getMode(),
      forwardToServer: bridge.forwardToServer,
      getDB: () => require('./database').getDB(),
      payload: { jobType, referenceId, userId },
    });
    if (jobType === 'barcode_labels' && !String(printerName || '').trim()) {
      throw new Error(
        'Selecciona una impresora de etiquetas; este trabajo no puede usar la impresora de documentos'
      );
    }
    const inferredProfile = inferPrinterProfileId(printerName, 'ticket');
    if (printerWidth && inferredProfile === 'sheet') {
      throw new Error(
        `La impresora “${String(printerName || '').trim()}” usa hojas; no acepta una plantilla térmica`
      );
    }
    if (jobType === 'barcode_labels' && inferredProfile === 'sheet') {
      throw new Error(
        `La impresora “${String(printerName || '').trim()}” es de documentos y no puede usarse para etiquetas`
      );
    }
    try {
      await _attemptPrintHTML({ html, printerName, printerWidth, printerHeight, pageHint, copies });
    } catch (firstErr) {
      // Reintento automático único — solo para impresión silenciosa (térmica),
      // donde un fallo normalmente es un problema transitorio (impresora ocupada
      // o temporalmente no disponible), no una cancelación explícita del usuario.
      // En modo diálogo (carta) un fallo suele ser el usuario cancelando — no reintentar.
      const wasThermalAttempt = !!(printerName && printerWidth);
      if (!wasThermalAttempt || ['PRINTER_UNAVAILABLE', 'PRINT_CANCELLED'].includes(firstErr?.code)) throw firstErr;
      await new Promise(r => setTimeout(r, 1200));
      await _attemptPrintHTML({ html, printerName, printerWidth, printerHeight, pageHint, copies });
    }

    // Registrar trabajo exitoso en print_jobs (en modo consulta del corte no se
    // escribe: reimprimir sigue funcionando y no debe mostrarse como fallo).
    if (jobType && referenceId && !require('./lib/cloud-cutover-freeze').isFrozen()) {
      const dbInst = require('./database').getDB();
      dbInst.prepare(`
        INSERT INTO print_jobs(type, reference_id, status, printer, user_id)
        VALUES(?, ?, 'success', ?, ?)
      `).run(jobType, referenceId, printerName || '', userId || null);
    }

    return { ok: true };

  } catch (e) {
    if (e.code === 'PRINT_CANCELLED') return { ok: false, cancelled: true };
    // Registrar fallo en print_jobs
    if (jobType && referenceId) {
      try {
        const dbInst = require('./database').getDB();
        dbInst.prepare(`
          INSERT INTO print_jobs(type, reference_id, status, error, printer, user_id)
          VALUES(?, ?, 'failed', ?, ?, ?)
        `).run(jobType, referenceId, e.message, printerName || '', userId || null);
      } catch {}
    }
    console.error('[print:html]', e.message);
    return {
      ok: false,
      error: e.message,
      code: e.code || '',
      printerUnavailable: e.code === 'PRINTER_UNAVAILABLE',
    };
  }
});

// Imprimir en la impresora del SERVIDOR (mostrador). NO es local-only: en modo
// cliente el interceptor reenvía esta llamada al servidor, que la ejecuta con SU
// impresora configurada. Es la opción "imprimir por el servidor" cuando la terminal
// no tiene impresora física. Ver docs/multi-terminal-sync.md §8.
ipcMain.handle('print:onServer', async (_, {
  html, jobType, referenceId, userId, channel, copies, userConfirmed = false
} = {}) => {
  try {
    if (userConfirmed !== true) {
      throw new Error('La impresión requiere confirmación explícita del usuario');
    }
    validateLocalPrintReference(require('./database').getDB(), {
      jobType, referenceId, userId,
    });
    let bindings = {}, profiles = {};
    try { bindings = JSON.parse(settingsRepo.get('printer_channel_bindings') || '{}') || {}; } catch {}
    try { profiles = JSON.parse(settingsRepo.get('printer_channel_profiles') || '{}') || {}; } catch {}
    const safeChannel = ['ventas','pagos','caja','oficina','almacen'].includes(channel) ? channel : 'ventas';
    const printerName = Object.hasOwn(bindings, safeChannel)
      ? bindings[safeChannel] || undefined : settingsRepo.get('printer') || undefined;
    const profileId = Object.hasOwn(profiles, safeChannel)
      ? profiles[safeChannel] || '' : settingsRepo.get('printer_profile') || '';
    let ptype = settingsRepo.get('printer_type') || '';
    let resolvedWidth = 0;
    try {
      const { resolvePrinterProfile, printerProfileLegacyType } = require('./src/js/printer-profiles');
      const resolved = resolvePrinterProfile(printerName || '', 'ticket', {
        printer_profile: profileId,
        printer_width_mm: settingsRepo.get('printer_width_mm') || '',
        printer_dpi: settingsRepo.get('printer_dpi') || '',
      });
      ptype = printerProfileLegacyType(resolved);
      resolvedWidth = Number(resolved?.widthMm) || 0;
    } catch {}
    const savedWidth = resolvedWidth || Number(settingsRepo.get('printer_width_mm')) || 0;
    if (jobType === 'reporte') {
      if (!printerName) throw new Error('El servidor no tiene una impresora asignada para reportes.');
      const { printerAcceptsReportSheets } = require('./src/js/printer-profiles');
      if (!printerAcceptsReportSheets(printerName, profileId, { barcode_printer: settingsRepo.get('barcode_printer') })) {
        throw new Error('El canal del servidor requiere una impresora de hojas para imprimir el reporte.');
      }
    }
    const printerWidth = jobType === 'reporte' || ptype === 'carta' ? undefined
      : savedWidth ? Math.round(savedWidth * 1000)
      : ptype === '58mm' ? 58000 : ptype === '72mm' ? 72000
      : ptype === '108mm' ? 108000 : ptype === '80mm' ? 80000 : undefined;
    await _attemptPrintHTML({ html, printerName, printerWidth, copies });
    if (jobType && referenceId) {
      try {
        require('./database').getDB().prepare(
          "INSERT INTO print_jobs(type, reference_id, status, printer, user_id) VALUES(?,?,'success',?,?)"
        ).run(jobType, referenceId, (printerName || '') + ' (servidor)', userId || null);
      } catch {}
    }
    return { ok: true, printedOn: 'server' };
  } catch (e) {
    console.error('[print:onServer]', e.message);
    return { ok: false, error: e.message };
  }
});

// Guardar un documento como PDF (mismo HTML que se imprime) con diálogo "Guardar como".
// Universal: sirve para factura, cotización, conduce, abono, reportes, etc.
// La vista previa de hojas usa el papel del documento. Los trabajos de rollo
// conservan la vista HTML al ancho que resolvió el servicio de impresión.
ipcMain.handle('print:previewPdf', async (_, { html, printerWidth, pageHint } = {}) => {
  if (!html || !String(html).trim()) return { ok: false, error: 'Sin contenido' };
  const layout = buildPdfOptions(html, {}, { printerWidth, pageHint });
  if (layout.profile === 'thermal-roll') return { ok: false, reason: 'roll' };
  const printTempDir = path.join(app.getPath('userData'), 'print-temp');
  fs.mkdirSync(printTempDir, { recursive: true });
  cleanupStaleGeneratedFiles(printTempDir, /^velo_preview_[\w.-]+\.(?:html|pdf)$/i);
  const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const tmpHtml = path.join(printTempDir, `velo_preview_${id}.html`);
  const tmpPdf = path.join(printTempDir, `velo_preview_${id}.pdf`);
  fs.writeFileSync(tmpHtml, html, 'utf8');
  const win = new BrowserWindow({ show: false, paintWhenInitiallyHidden: true, width: 816, height: 1056, backgroundColor: '#ffffff',
    webPreferences: { nodeIntegration: false, contextIsolation: true } });
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Tiempo agotado preparando la vista previa')), 12000);
      win.webContents.once('did-finish-load', () => { clearTimeout(t); resolve(); });
      win.webContents.once('did-fail-load', (_e, _c, e) => { clearTimeout(t); reject(new Error(e || 'No se pudo cargar')); });
      win.loadFile(tmpHtml);
    });
    await waitForPdfDocument(win.webContents);
    const pdfBuf = await win.webContents.printToPDF(layout.options);
    const validation = validatePdfBuffer(pdfBuf);
    fs.writeFileSync(tmpPdf, pdfBuf);
    return { ok: true, url: require('url').pathToFileURL(tmpPdf).href, pages: validation.pageCount };
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
    if (!win.isDestroyed()) win.destroy();
    try { fs.unlinkSync(tmpHtml); } catch {}
  }
});

ipcMain.handle('print:toPDF', async (_, { html, suggestedName, open, temporary, printerWidth, pageHint } = {}) => {
  try {
    if (!html || !String(html).trim()) return { ok: false, error: 'Sin contenido para el PDF' };
    const printTempDir = path.join(app.getPath('userData'), 'print-temp');
    fs.mkdirSync(printTempDir, { recursive: true });
    cleanupStaleGeneratedFiles(printTempDir, /^velo_pdf_[\w.-]+\.html$/i);
    const tmpFile = path.join(printTempDir, `velo_pdf_${Date.now()}_${Math.random().toString(36).slice(2)}.html`);
    fs.writeFileSync(tmpFile, html, 'utf8');
    const paper = buildPdfOptions(html, {}, { printerWidth, pageHint });
    const renderWidth = paper.widthInches ? Math.round(paper.widthInches * 96) : 816;
    const win = new BrowserWindow({ show: false, paintWhenInitiallyHidden: true, width: renderWidth, height: 1056,
      backgroundColor: '#ffffff',
      webPreferences: { nodeIntegration: false, contextIsolation: true } });

    let pdfBuf;
    try {
      await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Tiempo agotado generando el PDF')), 12000);
        win.webContents.once('did-finish-load', () => { clearTimeout(t); resolve(); });
        win.webContents.once('did-fail-load', (_, __, e) => { clearTimeout(t); reject(new Error(e || 'No se pudo cargar')); });
        win.loadFile(tmpFile);
      });
      const renderInfo = await waitForPdfDocument(win.webContents);
      if (!renderInfo?.textLen && !renderInfo?.imageCount && !renderInfo?.svgCount && !renderInfo?.canvasCount) {
        throw new Error('El documento no generó contenido visible para el PDF');
      }
      if (renderInfo?.brokenImages) {
        throw new Error(`El documento contiene ${renderInfo.brokenImages} imagen(es) que no pudieron cargarse`);
      }
      let visualInfo = { sampled: 0, nonWhite: 0 };
      try {
        const shot = await win.webContents.capturePage();
        const bitmap = shot.resize({ width: 120, height: 160 }).toBitmap();
        for (let i = 0; i + 3 < bitmap.length; i += 16) {
          const a = bitmap[i + 3];
          const c1 = bitmap[i];
          const c2 = bitmap[i + 1];
          const c3 = bitmap[i + 2];
          visualInfo.sampled++;
          if (a > 8 && (c1 < 245 || c2 < 245 || c3 < 245)) visualInfo.nonWhite++;
        }
      } catch {}
      if (visualInfo.sampled > 0 && visualInfo.nonWhite < 3) {
        throw new Error('La vista del PDF quedó en blanco. Intenta guardar de nuevo.');
      }
      const pdfLayout = buildPdfOptions(html, renderInfo, { printerWidth, pageHint });
      pdfBuf = await win.webContents.printToPDF(pdfLayout.options);
      const validation = validatePdfBuffer(pdfBuf);
      logInfo('pdf', 'Documento PDF generado', {
        profile: pdfLayout.profile,
        cssSize: pdfLayout.cssSize || 'default',
        paginated: pdfLayout.paginated,
        bytes: validation.bytes,
        pages: validation.pageCount,
        contentWidthPx: renderInfo.contentWidthPx,
        contentHeightPx: renderInfo.contentHeightPx,
        images: renderInfo.imageCount,
        vectors: renderInfo.svgCount,
      });
    } finally {
      try { win.destroy(); } catch {}
      try { fs.unlinkSync(tmpFile); } catch {}
    }

    const safeName = String(suggestedName || 'documento').replace(/[^\w\-. ]/g, '_');
    if (temporary) {
      const shareDir = path.join(app.getPath('temp'), 'velo-pos-whatsapp');
      fs.mkdirSync(shareDir, { recursive: true });
      cleanupStaleGeneratedFiles(shareDir, /^[^/\\]+\.pdf$/i);
      const base = safeName.toLowerCase().endsWith('.pdf') ? safeName : safeName + '.pdf';
      // El número documental ya hace único el nombre. Mantenerlo exacto permite
      // que, al guardarlo desde WhatsApp, conserve cliente/empresa + documento
      // en vez de terminar con un timestamp técnico incomprensible.
      const filePath = path.join(shareDir, base);
      const saved = writePdfFile(filePath, pdfBuf);
      return { ok: true, path: filePath, name: base, temporary: true, pages: saved.pageCount };
    }
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar PDF',
      defaultPath: safeName.endsWith('.pdf') ? safeName : safeName + '.pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    const saved = writePdfFile(filePath, pdfBuf);
    let openError = '';
    if (open) {
      try { openError = await shell.openPath(filePath); }
      catch (error) { openError = error?.message || 'No se pudo abrir el PDF'; }
      if (openError) logWarn('pdf', 'El PDF se guardó pero no pudo abrirse', { error: openError });
    }
    return { ok: true, path: filePath, pages: saved.pageCount, openError: openError || undefined };
  } catch (e) {
    logError('pdf', 'No se pudo generar, validar o guardar el PDF', { error: e.message });
    console.error('[print:toPDF]', e.message);
    return { ok: false, error: e.message };
  }
});

// Exportación local a XLSX. Los datos del reporte pueden venir del servidor,
// pero el archivo siempre se construye y guarda en la terminal que lo solicita.
ipcMain.handle('excel:saveReport', async (_, payload = {}) => {
  try {
    const safeName = String(payload.suggestedName || payload.title || 'Reporte')
      .replace(/[^\w\-. ]/g, '_').slice(0, 120) || 'Reporte';
    const defaultPath = safeName.toLowerCase().endsWith('.xlsx') ? safeName : `${safeName}.xlsx`;
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar reporte en Excel',
      defaultPath,
      filters: [{ name: 'Libro de Excel', extensions: ['xlsx'] }],
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    const buffer = await createExcelReportBuffer(payload);
    fs.writeFileSync(filePath, buffer);
    let openError = '';
    try { openError = await shell.openPath(filePath); }
    catch (error) { openError = error?.message || 'No se pudo abrir el archivo'; }
    if (openError) logWarn('excel', 'El Excel se guardó pero no pudo abrirse', { error: openError });
    else logInfo('excel', 'Reporte Excel generado', { bytes: buffer.length, sheets: payload.sheets?.length || 0 });
    return { ok: true, path: filePath, openError: openError || undefined };
  } catch (error) {
    logError('excel', 'No se pudo generar el reporte Excel', { error: error.message });
    return { ok: false, error: error.message || 'No se pudo generar el Excel' };
  }
});

/**
 * Lista las impresoras instaladas en el sistema.
 * En Windows incluye la AOKIA USB si está instalada.
 */
ipcMain.handle('print:getPrinters', async () => {
  try {
    const printers = await mainWindow.webContents.getPrintersAsync();
    return printers.map(p => ({
      name:      p.name,
      displayName: p.displayName || p.name,
      description: p.description || '',
      isDefault: p.isDefault,
      status:    p.status || 0,
      options:   p.options && typeof p.options === 'object' ? p.options : {},
    }));
  } catch (e) {
    console.error('[print:getPrinters]', e);
    return [];
  }
});

/**
 * Guarda la impresora seleccionada en settings.
 */
ipcMain.handle('print:savePrinter', async (_, { printerName, requestUserId }) => {
  try {
    const reqUser = requestUserId ? authRepo.findById(requestUserId) : null;
    if (!reqUser || !['admin', 'superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Solo administradores pueden configurar impresoras' };
    }
    const safePrinterName = String(printerName || '').trim().slice(0, 255);
    settingsRepo.set('printer', safePrinterName);
    audit(requestUserId || 0, reqUser?.name || 'sistema',
      'impresora_configurada', 'settings', null, safePrinterName);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

/**
 * Guarda la configuración de impresión por categoría de documento
 * (impresora/vista previa/auto-impresión por módulo: ticket, pago,
 * caja, contabilidad, bancos, reporte).
 */
ipcMain.handle('print:saveConfig', async (_, { config, requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin', 'superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Solo administradores pueden modificar la configuración de impresión' };
    }
    const allowedCategories = new Set([
      'ticket', 'cotizacion', 'pago', 'nomina', 'ingreso', 'egreso', 'conduce', 'caja',
      'inventario', 'compras', 'contabilidad', 'bancos', 'reporte',
    ]);
    const allowedChannels = new Set(['ventas', 'pagos', 'caja', 'oficina', 'almacen']);
    // Los recibos de nómina, ingreso y egreso guardan además qué bloques se imprimen.
    // Solo se aceptan interruptores conocidos y siempre como booleanos.
    const RECEIPT_OPTION_KEYS = ['showLogo', 'showBusinessDetails', 'showNotes', 'showSignatures'];
    const safeReceiptOptions = (value) => {
      if (!value || typeof value !== 'object') return null;
      const options = {};
      RECEIPT_OPTION_KEYS.forEach(key => {
        if (Object.prototype.hasOwnProperty.call(value, key)) options[key] = value[key] !== false;
      });
      return Object.keys(options).length ? options : null;
    };
    const safeConfig = {};
    Object.entries(config || {}).forEach(([category, value]) => {
      if (!allowedCategories.has(category) || !value || typeof value !== 'object') return;
      const options = safeReceiptOptions(value.options);
      safeConfig[category] = {
        channel: allowedChannels.has(value.channel) ? value.channel : '',
        // Solo para migración de configuraciones anteriores; el Centro nuevo no
        // envía nombres físicos dentro de una política global.
        printer: String(value.printer || '').trim().slice(0, 255),
        template: String(value.template || '').trim().slice(0, 80),
        profileId: String(value.profileId || '').trim().slice(0, 80),
        copies: Math.max(1, Math.min(9, parseInt(value.copies, 10) || 1)),
        preview: true,
        autoPrint: false,
        ...(options ? { options } : {}),
      };
    });
    // Política global del negocio. Los nombres físicos de impresora viven en
    // printer_channel_bindings, que es local a cada terminal.
    const serialized = JSON.stringify(safeConfig);
    try {
      const bridge = require('./src/main/ipc-bridge');
      if (bridge.getMode() === 'client') {
        return await bridge.forwardToServer('settings:set', {
          key: 'print_route_config',
          value: serialized,
          requestUserId,
        });
      }
    } catch (e) {
      if (e?.offline) return { ok: false, error: 'Sin conexión al servidor' };
      if (e?.message) return { ok: false, error: e.message };
    }
    settingsRepo.set('print_route_config', serialized);
    audit(requestUserId, reqUser.name, 'config_impresion_actualizada', 'settings', null, '');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

/**
 * Historial de trabajos de impresión (para reimpresión auditada).
 */
ipcMain.handle('print:getJobs', async (_, { referenceId, jobType } = {}) => {
  try {
    const dbInst = require('./database').getDB();
    let query = 'SELECT * FROM print_jobs';
    const params = [];
    const where = ['invalidated_at IS NULL'];
    if (referenceId && jobType) {
      where.push('reference_id=?', 'type=?');
      params.push(referenceId, jobType);
    } else if (referenceId) {
      where.push('reference_id=?');
      params.push(referenceId);
    }
    query += ' WHERE ' + where.join(' AND ');
    query += ' ORDER BY created_at DESC LIMIT 50';
    return dbInst.prepare(query).all(...params);
  } catch (e) {
    return [];
  }
});

// ── Versioning ────────────────────────────────
ipcMain.handle('version:getInfo', async () => {
  try {
    return { ok: true, data: getVersionInfo(db, currentDataDir()) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('version:getAppVersion', async () => {
  return APP_VERSION;
});

// ── Backup ────────────────────────────────────
// ══════════════════════════════════════════════
// IPC — RESET COMPLETO DEL NEGOCIO
// Borra todos los datos EXCEPTO:
//   · Usuarios y licencia
//   · API key (velo-ai.key en %APPDATA%)
//   · Configuración del updater
// ══════════════════════════════════════════════
ipcMain.handle('business:resetData', async (_, { requestUserId }) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || reqUser.role !== 'superadmin') {
      return { ok: false, error: 'Solo el Super Admin puede resetear los datos' };
    }

    const db = require('./database').getDB();

    // Tablas a limpiar — en orden para respetar FK
    const TABLAS = [
      'ecf_log',
      'ncf_log',
      'ncf_sequences',
      'deliveries',
      'vehicle_maintenance',
      'vehicles',
      // Inventario por sucursal: dependen de productos, sucursales y movimientos.
      'unit_reservations',
      'product_unit_events',
      'inventory_branch_transfer',
      'inventory_branch_movement',
      'inventory_branch_reservation',
      'inventory_branch_opening_unit',
      'inventory_branch_opening',
      'inventory_branch_opening_state',
      'inventory_terminal_branch_audit',
      'inventory_terminal_branch',
      'branches',
      'expense_budgets',
      'expense_config',
      'recurring_expenses',
      'document_issues',
      'expense_payments',
      'expenses',
      'expense_categories',
      'print_jobs',
      'audit_logs',
      'checkout_order_items',
      'checkout_orders',
      'delivery_note_invoice_links',
      'delivery_note_items',
      'delivery_notes',
      'payments',
      'sale_charges',
      'sale_items',
      'sales',
      'cash_movements',
      'cash_sessions',
      'customer_contacts',
      'customer_phones',
      'customers',
      'inventory_movements',
      'product_price_history',
      'products',
      'categories',
      // Compras
      'purchase_items',
      'purchase_orders',
      'suppliers',
      // Bancos y cuentas
      'financial_movements',
      'financial_accounts',
      // Contabilidad
      'accounting_entry_lines',
      'accounting_entries',
      'accounting_periods',
      'accounting_accounts',
      'accounting_config',
    ];

    db.transaction(() => {
      for (const tabla of TABLAS) {
        try {
          const r = db.prepare(`DELETE FROM ${tabla}`).run();
          db.prepare(`DELETE FROM sqlite_sequence WHERE name=?`).run(tabla);
          console.log(`[reset] ✓ ${tabla}: ${r.changes} filas eliminadas`);
        } catch(e) {
          console.error(`[reset] ✗ ${tabla}:`, e.message);
        }
      }
      // Las definiciones permanecen disponibles; solo reiniciamos el último
      // correlativo después de retirar todas las emisiones del negocio anterior.
      try {
        db.prepare(`
          UPDATE document_sequences
          SET current=0,updated_at=datetime('now','localtime')
        `).run();
      } catch (e) {
        console.error('[reset] ✗ document_sequences:', e.message);
      }

      // Limpiar settings — solo borrar NCF counters
      // Conservar: datos del negocio (biz, rnc, phone, address, email, logo)
      //            configuración del sistema (module_*, license_*, master_*)
      //            updater, barcode_enabled, fiscal_enabled
      const settingsToDelete = [
        'next_ncf_b01','next_ncf_b02','next_ncf_b14','next_ncf_b15',
        'next_ncf_b16','next_ncf_b17',
      ];
      for (const key of settingsToDelete) {
        try { db.prepare(`DELETE FROM settings WHERE key=?`).run(key); } catch {}
      }
    })();

    // Compactar la DB después del reset
    try { db.exec('VACUUM'); } catch {}

    // Recrear Consumidor Final con id=1 — el POS lo necesita para ventas rápidas
    // y el sistema asigna custId=1 cuando no encuentra el cliente por nombre
    try {
      db.prepare(`INSERT INTO customers(name,rnc,credit_limit,balance,active) VALUES('Consumidor Final','',0,0,1)`).run();
      console.log('[reset] Consumidor Final recreado con id=1');
    } catch(e) { console.error('[reset] Error recreando Consumidor Final:', e.message); }

    // Re-sembrar el catálogo contable — el reset borró accounting_accounts/config.
    // El plan de cuentas es estructura, no datos del negocio, así que debe
    // persistir. Idempotente: no duplica si ya existiera.
    try {
      const n = seedAccountingCatalog(db);
      console.log(`[reset] Catálogo contable re-sembrado (${n} cuentas)`);
    } catch(e) { console.error('[reset] Error re-sembrando catálogo contable:', e.message); }

    console.log('[reset] Datos del negocio eliminados por:', reqUser.name);
    return { ok: true };
  } catch(e) {
    console.error('[business:resetData]', e.message);
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('backup:create', async (_, { requestUserId }) => {
  try {
    const biz = currentBusinessLabel();
    const stamp = todayStr();
    const { filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar backup',
      defaultPath: `velo_backup_${safeFileSlug(biz.name)}_${stamp}.db`,
      filters: [{ name: 'Database', extensions: ['db'] }]
    });

    if (!filePath) return { ok: false, error: 'Cancelado' };

    await createManualBackup(db, filePath);

    const reqUser = authRepo.findById(requestUserId);
    audit(requestUserId, reqUser?.name || '', 'backup_creado', 'backup', null,
      `Negocio: ${biz.name} (${biz.id}) | Archivo: ${filePath}`);

    return { ok: true, path: filePath };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('backup:restore', async (_, { requestUserId, fileName } = {}) => {
  let databaseClosed = false;
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!_hasActionPermission(reqUser, 'restore_backup', ['admin', 'superadmin'])) {
      return { ok: false, error: 'No tienes permiso para restaurar backups' };
    }

    let filePath = null;

    if (fileName) {
      filePath = path.join(currentDataDir(), 'backups', fileName);
      if (!fs.existsSync(filePath)) {
        return { ok: false, error: `Backup no encontrado: ${fileName}` };
      }
    } else {
      const { filePaths } = await dialog.showOpenDialog(mainWindow, {
        title:       'Seleccionar backup',
        defaultPath: path.join(currentDataDir(), 'backups'),
        filters:     [{ name: 'Database', extensions: ['db'] }],
        properties:  ['openFile'],
      });
      if (!filePaths?.length) return { ok: false, error: 'Cancelado' };
      filePath = filePaths[0];
    }

    validateSqliteBackup(filePath);
    const biz = currentBusinessLabel();
    // Registrar auditoría ANTES de cerrar la DB
    audit(requestUserId, reqUser.name, 'backup_restaurado', 'backup', null,
      `Negocio: ${biz.name} (${biz.id}) | Archivo: ${fileName || filePath}`);

    // Cerrar la conexión SQLite antes de copiar el archivo (crítico en Windows)
    const dbInst = require('./database').getDB();
    if (dbInst) { dbInst.close(); databaseClosed = true; }

    const result = restoreBackup(currentDataDir(), filePath);

    // Notificar al usuario y reiniciar la aplicación
    await dialog.showMessageBox(mainWindow, {
      type:    'info',
      title:   'Backup restaurado',
      message: 'Backup restaurado correctamente',
      detail:  'La aplicación se reiniciará ahora para aplicar los cambios.',
      buttons: ['Reiniciar ahora'],
    });

    app.relaunch();
    app.exit(0);

    return { ok: true, message: 'Reiniciando...' };
  } catch (e) {
    if (databaseClosed) {
      await dialog.showMessageBox(mainWindow, {
        type: 'error', title: 'No se pudo restaurar',
        message: e.message,
        detail: 'La copia actual se conservó. VELO se reiniciará para reabrir la base.',
        buttons: ['Reiniciar'],
      });
      app.relaunch();
      app.exit(0);
    }
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('backup:getList', async () => {
  try {
    const info = getVersionInfo(db, currentDataDir());
    return { ok: true, backups: info.backups, backupDir: info.backupDir };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

function _canPickContinuityFilesHere() {
  const mode = require('./src/main/ipc-bridge').getMode();
  // Una terminal cliente normal no puede elegir una carpeta del Servidor: la
  // ruta elegida pertenecería a otra PC. La edición Servidor sí usa técnicamente
  // modo cliente, pero su consola y el servicio viven en la misma máquina.
  return mode !== 'client' || !!_serverEditionMarker();
}

ipcMain.handle('backup:pickExternalDirectory', async () => {
  try {
    if (!_canPickContinuityFilesHere()) {
      return { ok:false, error:'Crea la copia externa desde la PC Servidor; una terminal no puede seleccionar unidades conectadas a otra computadora.' };
    }
    const options = {
      title:'Seleccionar carpeta externa para el respaldo cifrado',
      defaultPath: app.getPath('documents'),
      properties:['openDirectory','createDirectory'],
    };
    // En Windows el selector no debe bloquear la ventana principal si el shell
    // tarda o no llega a mostrarlo; el usuario puede pegar la ruta en el modal.
    const selected = process.platform === 'win32'
      ? await dialog.showOpenDialog(options)
      : await dialog.showOpenDialog(mainWindow, options);
    if (!selected.filePaths?.length) return { ok:false, error:'Cancelado' };
    return { ok:true, path:selected.filePaths[0] };
  } catch (e) { return { ok:false, error:e.message }; }
});

ipcMain.handle('backup:pickEncryptedFile', async () => {
  try {
    if (!_canPickContinuityFilesHere()) {
      return { ok:false, error:'Prueba la copia desde la PC Servidor; el archivo debe estar disponible en esa computadora.' };
    }
    const selected = await dialog.showOpenDialog(mainWindow, {
      title:'Seleccionar respaldo cifrado',
      filters:[{name:'Respaldo cifrado VELO',extensions:['velobackup','veloenc']}],
      properties:['openFile'],
    });
    if (!selected.filePaths?.length) return { ok:false, error:'Cancelado' };
    return { ok:true, path:selected.filePaths[0] };
  } catch (e) { return { ok:false, error:e.message }; }
});

const cloudExportsInProgress = new WeakSet();
ipcMain.handle('backup:prepareCloud', async (_, { requestUserId, passphrase, destinationDir } = {}) => {
  const sourceDb = db;
  let started = false;
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin', 'superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede preparar la migración');
    if (cloudExportsInProgress.has(sourceDb)) throw new Error('Ya se está preparando una copia de este negocio');
    cloudExportsInProgress.add(sourceDb); started = true;
    const biz = currentBusinessLabel();
    const result = await createMigrationPackage({ db: sourceDb, dataDir: DATA_DIR, destinationDir, passphrase,
      businessId: biz.id, vertical: require('./src/verticals').activeVerticalId() === 'tech' ? 'TECH' : 'POS', appVersion: app.getVersion() });
    return { ok: true, data: result };
  } catch (e) { return { ok: false, error: e.message }; }
  finally { if (started) cloudExportsInProgress.delete(sourceDb); }
});

// ── Corte final a VELO Cloud (modo consulta) ──────────────────────────────
// Decisión del dueño (7 nov 2026): con la caja cuadrada y cerrada, se congela el
// negocio en todas sus terminales y se saca la copia final que Cloud activa.
// Corren donde vive la base (local o el Servidor); las terminales los reenvían.
ipcMain.handle('cloudCutover:getStatus', async () => ({ ok: true, data: require('./lib/cloud-cutover-freeze').status() }));

ipcMain.handle('cloudCutover:freezeAndExport', async (_, { requestUserId, passphrase, destinationDir, confirm } = {}) => {
  const freezer = require('./lib/cloud-cutover-freeze');
  const sourceDb = db;
  let started = false;
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin', 'superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede hacer el corte a Cloud');
    if (cloudExportsInProgress.has(sourceDb)) throw new Error('Ya se está preparando una copia de este negocio');
    cloudExportsInProgress.add(sourceDb); started = true;
    let frozenAt = freezer.status().frozenAt;
    if (!frozenAt) {
      if (confirm !== 'CONGELAR') throw new Error('Escribe CONGELAR para confirmar el corte');
      // La caja se cuadra y se cierra antes: Cloud empieza con caja nueva.
      const open = sourceDb.prepare("SELECT COUNT(*) AS n FROM cash_sessions WHERE status='open'").get().n;
      if (open) throw new Error(`Hay ${open === 1 ? 'una caja abierta' : `${open} cajas abiertas`}: cuádrala y ciérrala antes del corte`);
      if (sourceDb.pragma('quick_check', { simple: true }) !== 'ok') throw new Error('La base necesita revisión de integridad antes del corte');
      frozenAt = freezer.freeze(sourceDb, currentDataDir(), {
        frozenBy: { id: reqUser.id, name: reqUser.name }, businessId: currentBusinessLabel().id,
        beforeFreeze: at => audit(reqUser.id, reqUser.name, 'corte_cloud_congelado', 'cloud_cutover', null, `Congelado para el corte a VELO Cloud · ${at}`),
      });
      logInfo('cloud-cutover', 'Negocio congelado para el corte', { frozenAt, userId: reqUser.id, dataDir: currentDataDir() });
    }
    // Ya congelado: se puede volver a sacar la copia final (misma hora de congelamiento).
    const biz = currentBusinessLabel();
    const result = await createMigrationPackage({ db: sourceDb, dataDir: DATA_DIR, destinationDir, passphrase,
      businessId: biz.id, vertical: require('./src/verticals').activeVerticalId() === 'tech' ? 'TECH' : 'POS', appVersion: app.getVersion(),
      purpose: 'desktop-cutover-final', frozenAt });
    return { ok: true, data: { ...result, frozenAt } };
  } catch (e) { return { ok: false, error: e.message, frozen: freezer.isFrozen() }; }
  finally { if (started) cloudExportsInProgress.delete(sourceDb); }
});

// Datos de prueba de VELO TECH en un negocio VELO POS (decisión del dueño, 7 nov 2026):
// bloquean el paso a Cloud y Desktop no los podía quitar. Solo superadmin, con las ventas
// con equipo ya anuladas, respaldo previo, una transacción y auditoría.
ipcMain.handle('cloudCutover:techTestDataStatus', async (_, { requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin', 'superadmin'].includes(reqUser.role)) throw new Error('Solo administración');
    if (require('./src/verticals').activeVerticalId() === 'tech') return { ok: true, data: { present: false, edition: 'TECH' } };
    return { ok: true, data: require('./lib/tech-test-data').techTestDataStatus(db) };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('cloudCutover:retireTechTestData', async (_, { requestUserId, confirm } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || reqUser.role !== 'superadmin') throw new Error('Solo el superadmin puede retirar los datos de prueba');
    if (require('./src/verticals').activeVerticalId() === 'tech') throw new Error('En VELO TECH los equipos con IMEI son datos reales');
    if (confirm !== 'RETIRAR') throw new Error('Escribe RETIRAR para confirmar');
    const tool = require('./lib/tech-test-data');
    const before = tool.techTestDataStatus(db);
    if (!before.canRetire) throw new Error(before.present ? before.blockers.join('. ') : 'No hay datos de prueba de VELO TECH');
    // Sin copia recuperable no se toca nada.
    const backupDir = path.join(currentDataDir(), 'backups');
    if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
    const backup = path.join(backupDir, `velo_pre_retiro_datos_tech_${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
    await createManualBackup(db, backup);
    const result = tool.retireTechTestData(db);
    audit(reqUser.id, reqUser.name, 'retiro_datos_prueba_tech', 'products', null,
      `Equipos ${result.units} · líneas ${result.lines} · artículos ${result.articles} · respaldo ${path.basename(backup)}`);
    logInfo('tech-test-data', 'Datos de prueba de VELO TECH retirados', { ...result, backup: path.basename(backup), userId: reqUser.id });
    return { ok: true, data: { ...result, backup: path.basename(backup) } };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('cloudCutover:unfreeze', async (_, { requestUserId, confirm, reason } = {}) => {
  const freezer = require('./lib/cloud-cutover-freeze');
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || reqUser.role !== 'superadmin') throw new Error('Solo el superadmin puede descongelar el negocio');
    if (confirm !== 'DESCONGELAR') throw new Error('Escribe DESCONGELAR para confirmar');
    const why = String(reason || '').trim();
    if (why.length < 10) throw new Error('Explica por qué se descongela (mínimo 10 caracteres)');
    const result = freezer.unfreeze(db, currentDataDir(), { unfrozenBy: { id: reqUser.id, name: reqUser.name }, reason: why });
    audit(reqUser.id, reqUser.name, 'corte_cloud_descongelado', 'cloud_cutover', null, `Congelado ${result.frozenAt} · descongelado ${result.unfrozenAt} · ${why}`.slice(0, 1000));
    logWarn('cloud-cutover', 'Negocio descongelado', { ...result, userId: reqUser.id, dataDir: currentDataDir() });
    return { ok: true, data: result };
  } catch (e) { return { ok: false, error: e.message }; }
});

// ── Pasar a VELO Cloud (sin archivos) ─────────────────────────────────────
// Decisión del dueño (10 nov 2026): Desktop entra a Cloud con la cuenta del negocio,
// ensaya con el negocio trabajando y luego hace el corte. El flujo vive en
// lib/cloud-direct-flow.js; aquí solo se valida quién lo pide y se exponen los canales.
const cloudDirectFlow = require('./lib/cloud-direct-flow').createFlow({
  getDb: () => db,
  dataDir: () => currentDataDir(),
  vertical: () => require('./src/verticals').activeVerticalId() === 'tech' ? 'TECH' : 'POS',
  businessId: () => currentBusinessLabel().id,
  apiUrl: () => process.env.VELO_CLOUD_API_URL || require('./lib/cloud-direct').DEFAULT_API_URL,
  // Copia cifrada en una carpeta temporal propia; se borra al enviarla.
  makePackage: async ({ purpose, frozenAt, passphrase }) => {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'velo-cloud-direct-'));
    try {
      const result = await createMigrationPackage({ db, dataDir: DATA_DIR, destinationDir: dir, passphrase, businessId: currentBusinessLabel().id,
        vertical: require('./src/verticals').activeVerticalId() === 'tech' ? 'TECH' : 'POS', appVersion: app.getVersion(), purpose, ...(frozenAt ? { frozenAt } : {}) });
      return fs.readFileSync(result.path);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
  audit: (actor, action, detail) => audit(actor?.id ?? null, actor?.name || 'VELO', action, 'cloud_cutover', null, detail),
  log: (level, message, data) => (level === 'warn' ? logWarn : logInfo)('cloud-direct', message, data),
});
function cloudDirectAdmin(requestUserId) {
  const reqUser = require('./src/main/ipc-bridge').currentActor() || authRepo.findById(requestUserId);
  if (!reqUser || !['admin', 'superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede pasar el negocio a VELO Cloud');
  return reqUser;
}
const cloudDirectOps = {
  status: () => cloudDirectFlow.status(),
  login: (_, { email, password, tenantId }) => cloudDirectFlow.login({ email, password, tenantId }),
  logout: () => cloudDirectFlow.logout(),
  access: (_, { request }) => cloudDirectFlow.refreshAccess(request === true),
  prepareRehearsal: () => cloudDirectFlow.prepareRehearsal(),
  runRehearsal: (reqUser, { mapping }) => cloudDirectFlow.runRehearsal(mapping, reqUser),
  // El corte devuelve su resultado aunque no se complete (descongelado o por comprobar).
  cutover: (reqUser, { confirm }) => cloudDirectFlow.cutover(reqUser, confirm),
  verify: () => cloudDirectFlow.verify(),
};
async function cloudDirectHere(name, args) {
  if (name === 'progress') return { ok: true, data: cloudDirectFlow.progress() };
  return { ok: true, data: await cloudDirectOps[name](cloudDirectAdmin(args.requestUserId), args) };
}
for (const name of [...Object.keys(cloudDirectOps), 'progress']) {
  ipcMain.handle(`cloudDirect:${name}`, async (_, args = {}) => {
    try {
      const route = require('./lib/cloud-direct-flow').cloudDirectRoute({
        serviceWorker: !!RUNTIME.worker, serviceInstalledHere: !!_installedServiceDataDir(), mode: require('./src/main/ipc-bridge').getMode(),
      });
      if (route === 'refuse') throw new Error('Pasa el negocio a VELO Cloud desde la PC Servidor');
      // La consola del Servidor es una vista: el negocio, su base y el congelamiento son del servicio.
      if (route === 'service') return await require('./src/main/ipc-bridge').forwardToServer(`serverAdmin:cloudDirect:${name}`, args);
      return await cloudDirectHere(name, args);
    } catch (e) { return { ok: false, error: e.offline ? 'El servicio Velo POS Server no responde; revisa que esté iniciado' : e.message }; }
  });
  // En el servicio: solo la consola de esta misma PC llega aquí (el gateway exige loopback
  // para serverAdmin:*) y siempre al negocio principal.
  ipcMain.handle(`serverAdmin:cloudDirect:${name}`, async (_, args = {}) => {
    try {
      if (!RUNTIME.worker || RUNTIME.businessId !== 'principal') return { ok: false, error: 'Servicio no disponible' };
      return await cloudDirectHere(name, args);
    } catch (e) { return { ok: false, error: e.message }; }
  });
}

ipcMain.handle('backup:createEncrypted', async (_, { requestUserId, passphrase, destinationDir } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin','superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede crear respaldos externos');
    if (!path.isAbsolute(String(destinationDir || ''))) throw new Error('Selecciona una carpeta externa válida desde la PC Servidor');
    const biz = currentBusinessLabel();
    const result = await createEncryptedBackup({ db, dataDir:DATA_DIR, businessDataDir:currentDataDir(),
      destinationDir, passphrase, businessId:biz.id, businessName:biz.name,
      vertical:require('./src/verticals').activeVerticalId() === 'tech' ? 'TECH' : 'POS',
      appVersion:app.getVersion() });
    // Modo consulta del corte: la copia se crea igual; solo no se registra en la base.
    if (!require('./lib/cloud-cutover-freeze').isFrozen()) {
    db.prepare(`INSERT INTO continuity_events(event_type,status,destination,checksum,detail) VALUES('encrypted_backup','verified',?,?,?)`)
      .run(result.path, result.checksum, `Snapshot consistente · ${result.bytes} bytes`);
    settingsRepo.set('continuity_external_backup_path', destinationDir);
    }
    audit(reqUser.id, reqUser.name, 'backup_externo_cifrado', 'continuity_events', null, result.path);
    return { ok:true, data:result };
  } catch (e) {
    try { db.prepare(`INSERT INTO continuity_events(event_type,status,detail) VALUES('encrypted_backup','failed',?)`).run(String(e.message)); } catch {}
    return { ok:false, error:e.message };
  }
});

ipcMain.handle('backup:verifyEncrypted', async (_, { requestUserId, passphrase, filePath } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin','superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede verificar respaldos');
    if (!path.isAbsolute(String(filePath || ''))) throw new Error('Selecciona un respaldo válido desde la PC Servidor');
    const result = await verifyEncryptedBackup({ filePath, passphrase, workDir: DATA_DIR });
    const now = new Date().toISOString();
    if (!require('./lib/cloud-cutover-freeze').isFrozen()) {
    db.prepare(`INSERT INTO continuity_events(event_type,status,destination,checksum,detail) VALUES('restore_test','verified',?,?,?)`)
      .run(filePath, result.checksum, 'Descifrado, integrity_check y foreign_key_check aprobados');
    settingsRepo.set('continuity_last_restore_test', now);
    }
    audit(reqUser.id, reqUser.name, 'backup_externo_verificado', 'continuity_events', null, filePath);
    return { ok:true, data:{...result,verified_at:now} };
  } catch (e) {
    try { db.prepare(`INSERT INTO continuity_events(event_type,status,detail) VALUES('restore_test','failed',?)`).run(String(e.message)); } catch {}
    return { ok:false, error:e.message };
  }
});

ipcMain.handle('backup:recoverComplete', async (_, { requestUserId, passphrase, filePath, destinationDir } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin','superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede recuperar respaldos');
    if (!_canPickContinuityFilesHere() || !path.isAbsolute(String(filePath || '')) ||
        !path.isAbsolute(String(destinationDir || ''))) throw new Error('Selecciona el archivo y la carpeta desde la PC Servidor');
    const recoveryDir = path.join(destinationDir, `velo-recuperado-${crypto.randomUUID()}`);
    const result = await restoreCompleteBackupToEmptyDirectory({ filePath, passphrase,
      destinationDir: recoveryDir, workDir: DATA_DIR });
    audit(reqUser.id, reqUser.name, 'backup_recuperado_en_carpeta', 'backup', null,
      `Negocio: ${result.businessId} | Carpeta: ${recoveryDir}`);
    return { ok:true, data:result };
  } catch (e) { return { ok:false, error:e.message }; }
});

ipcMain.handle('backup:importComplete', async (_, { requestUserId, passphrase, filePath } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || reqUser.role !== 'superadmin') throw new Error('Solo superadmin puede incorporar un negocio recuperado');
    if (!_canPickContinuityFilesHere() || !path.isAbsolute(String(filePath || ''))) {
      throw new Error('Selecciona la copia desde la PC Servidor');
    }
    const result = await importCompleteBackupAsBusiness({ filePath, passphrase,
      rootDataDir: DATA_DIR,
      vertical: require('./src/verticals').activeVerticalId() === 'tech' ? 'TECH' : 'POS',
      appVersion: app.getVersion() });
    try {
      audit(reqUser.id, reqUser.name, 'negocio_importado_desde_copia', 'businesses', result.id,
        `Negocio: ${result.name} | Captura: ${result.capturedAt}`);
    } catch (error) {
      logError('backup', 'Negocio incorporado, pero no se pudo registrar en la auditoría activa: ' + error.message);
    }
    return { ok: true, data: result };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('backup:getContinuityStatus', async (_, { requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin','superadmin'].includes(reqUser.role)) throw new Error('Acceso restringido');
    return { ok:true, data:{
      destination:settingsRepo.get('continuity_external_backup_path') || '',
      last_restore_test:settingsRepo.get('continuity_last_restore_test') || '',
      events:db.prepare('SELECT * FROM continuity_events ORDER BY id DESC LIMIT 10').all(),
    }};
  } catch (e) { return { ok:false,error:e.message }; }
});

// ── Licencia ──────────────────────────────────

// La clave privada y la firma viven fuera del cliente instalado.
function requiredLicenseProduct() {
  return require('./src/verticals').activeVerticalId() === 'tech'
    ? 'velo_tech_pos'
    : 'velo_pos';
}

ipcMain.handle('license:getStatus', async () => {
  try {
    const status = getLicenseStatus(DATA_DIR, requiredLicenseProduct());
    return {
      ok: true,
      data: withDevelopmentBypass(status, {
        isPackaged: app.isPackaged,
        explicitDev: RUNTIME.dev,
      }),
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('license:activate', async (_, { licenseKey, requestUserId }) => {
  try {
    const result = activateLicense(DATA_DIR, licenseKey, requiredLicenseProduct());
    if (result.ok) {
      // La activación ya persistió license.key. La auditoría es secundaria:
      // nunca debe hacer fallar la activación. Además user_id tiene FK a
      // users(id) — sin usuario válido se guarda NULL, nunca 0.
      try {
        const reqUser = requestUserId ? authRepo.findById(requestUserId) : null;
        audit(reqUser ? requestUserId : null, reqUser?.name || 'sistema',
          'licencia_activada', 'license', null,
          `Producto: ${result.requiredProduct} | Vence: ${result.expiry}`);
      } catch (auditErr) {
        console.error('[license:activate] auditoría falló (activación ya persistida):', auditErr.message);
      }
    }
    return result;
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('license:getMachineId', async () => {
  try {
    return { ok: true, machineId: getMachineId() };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ── Administrador privado de licencias (solo desarrollo local) ──────────────
// `tools/` no está incluido en build.files. Además, los handlers ni siquiera se
// registran en una app empaquetada: el cliente conserva únicamente verificación.
if (!app.isPackaged && RUNTIME.dev && !RUNTIME.headless) {
  const providerLicenses = require(path.join(__dirname, 'tools', 'license-provider.js'));
  const providerOptions = {
    privateKeyPath: providerLicenses.resolvePrivateKeyPath(),
    historyPath: providerLicenses.resolveHistoryPath(),
    expectedPublicKeyPem: PUBLIC_KEY_PEM,
  };
  const requireProviderUser = (requestUserId) => {
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || reqUser.role !== 'superadmin') {
      throw new Error('Solo el superadministrador local puede gestionar licencias');
    }
    return reqUser;
  };

  ipcMain.handle('providerLicenses:getStatus', async (_, { requestUserId } = {}) => {
    try {
      requireProviderUser(requestUserId);
      return { ok: true, data: providerLicenses.getProviderStatus(providerOptions) };
    } catch (error) { return { ok: false, error: error.message }; }
  });

  ipcMain.handle('providerLicenses:list', async (_, { requestUserId, limit } = {}) => {
    try {
      requireProviderUser(requestUserId);
      return { ok: true, data: providerLicenses.listProviderLicenses({ ...providerOptions, limit }) };
    } catch (error) { return { ok: false, error: error.message }; }
  });

  ipcMain.handle('providerLicenses:create', async (_, { requestUserId, data } = {}) => {
    try {
      const reqUser = requireProviderUser(requestUserId);
      const record = providerLicenses.createProviderLicense(data, providerOptions);
      audit(requestUserId, reqUser.name, 'licencia_proveedor_generada', 'license', null,
        `Negocio: ${record.business} | Productos: ${record.products.join(',')} | Vence: ${record.expiry}`);
      return { ok: true, data: record };
    } catch (error) { return { ok: false, error: error.message }; }
  });

  ipcMain.handle('providerLicenses:cancel', async (_, { requestUserId, id } = {}) => {
    try {
      const reqUser = requireProviderUser(requestUserId);
      const record = providerLicenses.markProviderLicenseCancelled(id, providerOptions);
      audit(requestUserId, reqUser.name, 'licencia_proveedor_anulada_registro', 'license', null,
        `Negocio: ${record.business} | Solo historial local`);
      return { ok: true, data: record };
    } catch (error) { return { ok: false, error: error.message }; }
  });

  ipcMain.handle('providerLicenses:secureKey', async (_, { requestUserId } = {}) => {
    try {
      requireProviderUser(requestUserId);
      return { ok: true, data: providerLicenses.securePrivateKey(providerOptions) };
    } catch (error) { return { ok: false, error: error.message }; }
  });
}

// ══════════════════════════════════════════════
// APP LIFECYCLE
// ══════════════════════════════════════════════
const DATA_DIR = RUNTIME.rootDataDir
  ? path.resolve(RUNTIME.rootDataDir)
  : (app.isPackaged
      ? path.join(app.getPath('userData'), 'data')
      : path.join(__dirname, 'data'));

let ACTIVE_DATA_DIR = RUNTIME.dataDir ? path.resolve(RUNTIME.dataDir) : DATA_DIR;
let ACTIVE_BUSINESS_ID = RUNTIME.businessId && RUNTIME.businessId !== 'principal'
  ? RUNTIME.businessId
  : null;
function currentDataDir() { return ACTIVE_DATA_DIR || DATA_DIR; }
function currentBusinessId() { return ACTIVE_BUSINESS_ID || null; }
function safeFileSlug(value) {
  return String(value || 'principal')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'principal';
}
function currentBusinessLabel() {
  const activeId = currentBusinessId();
  if (activeId) {
    try {
      const list = businessCtx.loadBusinesses(DATA_DIR) || [];
      const meta = list.find(b => String(b.id) === String(activeId));
      return { id: activeId, name: meta?.name || activeId };
    } catch {
      return { id: activeId, name: activeId };
    }
  }
  try {
    const s = settingsRepo.getAll();
    return { id: 'principal', name: s.biz_name || s.business_name || s.biz || 'Principal' };
  } catch {
    return { id: 'principal', name: 'Principal' };
  }
}

// Asegurar que el directorio de datos existe
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// ══════════════════════════════════════════════
// IPC — IMPORTACION UNIVERSAL
// ══════════════════════════════════════════════




ipcMain.handle('importar:readSQLite', async (_, { data }) => {
  try {
    const tmp  = require('os').tmpdir();
    const path = require('path');
    const fs   = require('fs');
    const tmp_path = path.join(tmp, `velo_import_${Date.now()}.db`);

    // Escribir el buffer al disco temporalmente
    fs.writeFileSync(tmp_path, Buffer.from(data));

    const Database = require('better-sqlite3');
    const db2      = new Database(tmp_path, { readonly: true });

    // Listar tablas
    const tables = db2.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
    ).all().map(r => r.name).filter(t => !t.startsWith('sqlite_'));

    // Leer la tabla con más registros
    let bestTable = tables[0];
    let bestCount = 0;
    for (const t of tables) {
      try {
        const count = db2.prepare(`SELECT COUNT(*) as c FROM ${sqliteIdent(t)}`).get().c;
        if (count > bestCount) { bestCount = count; bestTable = t; }
      } catch {}
    }

    if (!bestTable) throw new Error('No se encontraron tablas con datos');

    const rows    = db2.prepare(`SELECT * FROM ${sqliteIdent(bestTable)} LIMIT 500`).all();
    const headers = rows.length ? Object.keys(rows[0]) : [];

    db2.close();
    fs.unlinkSync(tmp_path);

    return { ok: true, data: { headers, rows, tables, bestTable } };
  } catch(e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('importar:readPDF', async (_, { data }) => {
  try {
    const buf  = Buffer.from(data);
    const text = buf.toString('binary');

    // Extraer texto visible del PDF buscando streams de texto
    // Patrón: bloques BT...ET que contienen texto real del PDF
    const textChunks = [];

    // Método 1: Extraer texto de operadores PDF Tj y TJ
    const tjMatches = text.match(/\(([^)]{1,200})\)\s*Tj/g) || [];
    tjMatches.forEach(m => {
      const inner = m.match(/\(([^)]+)\)/)?.[1];
      if (inner) textChunks.push(inner.replace(/\\[0-9]{3}|\\./g, ' ').trim());
    });

    // Método 2: Arrays TJ con strings individuales
    const tjArrMatches = text.match(/\[([^\]]{1,500})\]\s*TJ/g) || [];
    tjArrMatches.forEach(m => {
      const inner = m.replace(/\]\s*TJ$/, '').replace(/^\[/, '');
      const parts = inner.match(/\(([^)]+)\)/g) || [];
      parts.forEach(p => {
        const s = p.slice(1,-1).replace(/\\[0-9]{3}|\\./g, ' ').trim();
        if (s.length > 1) textChunks.push(s);
      });
    });

    // Limpiar y deduplicar
    const cleaned = textChunks
      .map(s => s.replace(/[^\x20-\x7E\xC0-\xFF]/g, ' ').replace(/\s+/g, ' ').trim())
      .filter(s => s.length > 2 && !/^[\d\s.]+$/.test(s));

    // Construir líneas agrupando chunks consecutivos
    const lines = [];
    let current = '';
    cleaned.forEach(chunk => {
      if (current.length + chunk.length < 120) {
        current += (current ? ' ' : '') + chunk;
      } else {
        if (current) lines.push(current);
        current = chunk;
      }
    });
    if (current) lines.push(current);

    // Si no se extrajo texto útil, indicarlo claramente
    if (lines.length < 3) {
      return {
        ok: true,
        data: {
          headers: ['contenido'],
          rows: [{ contenido: 'PDF escaneado o protegido — el texto no es extraíble automáticamente. Usa la IA para procesar la imagen del PDF.' }],
          nota: 'PDF sin texto extraíble — puede ser un PDF escaneado (imagen). Usa la importación IA.',
          isPDFScan: true,
        }
      };
    }

    const rows = lines.slice(0, 300).map((l, i) => ({ linea: i+1, contenido: l }));

    return {
      ok: true,
      data: {
        headers: ['linea', 'contenido'],
        rows,
        nota: `PDF procesado — ${rows.length} líneas de texto extraídas. La IA mapeará los campos automáticamente.`,
        rawText: lines.join('\n'), // texto completo para enviar a la IA
      }
    };
  } catch(e) {
    return { ok: false, error: 'No se pudo leer el PDF: ' + e.message };
  }
});

// ══════════════════════════════════════════════
// IPC — IMPORTAR VENTA HISTÓRICA
// Inserta directamente en la DB sin validar caja,
// sin descontar stock, sin requerir usuario cajero.
// Solo para migraciones históricas.
// ══════════════════════════════════════════════
// ══════════════════════════════════════════════
// IPC — IMPORTAR CRÉDITO / CUENTA POR COBRAR
// Busca el cliente por nombre exacto.
// Si existe → actualiza balance, credit_limit, status.
// Si no existe → lo crea con todos los datos de crédito.
// Registra en payments como "Saldo inicial importado".
// ══════════════════════════════════════════════
ipcMain.handle('importar:importarCredito', async (_, {
  customerName, balance, creditLimit, creditDays,
  creditDue, phone, rnc, status, requestUserId
}) => {
  try {
    const db = require('./database').getDB();

    if (!customerName) return { ok: false, error: 'Nombre de cliente requerido' };
    if (balance < 0)   return { ok: false, error: 'El balance no puede ser negativo' };

    const safeBalance     = Math.round(balance * 100) / 100;
    const safeCreditLimit = Math.max(safeBalance, Math.round((creditLimit || 0) * 100) / 100);
    const safeStatus      = ['activo','bloqueado','moroso'].includes(status) ? status : 'activo';
    const safeCreditDays  = creditDays > 0 ? creditDays : 30;

    // Calcular fecha de vencimiento si no viene y hay balance
    let safeDue = creditDue || null;
    if (!safeDue && safeBalance > 0) {
      safeDue = addDaysStr(todayStr(), safeCreditDays);
    }

    const tx = db.transaction(() => {
      // Buscar cliente existente por nombre (Unicode-safe: SQLite lower() no maneja Ñ/tildes)
      const _allForImport = db.prepare(
        `SELECT id, balance, name FROM customers WHERE active=1`
      ).all();
      const _searchForImport = customerName.trim().toLowerCase().normalize('NFC');
      const existing = _allForImport.find(c =>
        c.name.trim().toLowerCase().normalize('NFC') === _searchForImport
      ) || null;

      let customerId;
      let created = false;

      if (existing) {
        // Cliente existe → actualizar balance y datos de crédito
        customerId = existing.id;
        db.prepare(`
          UPDATE customers
          SET balance=?, credit_limit=?, credit_days=?, credit_due=?,
              status=?, phone=CASE WHEN phone='' THEN ? ELSE phone END,
              rnc=CASE WHEN rnc='' THEN ? ELSE rnc END,
              updated_at=datetime('now')
          WHERE id=?
        `).run(safeBalance, safeCreditLimit, safeCreditDays, safeDue,
               safeStatus, phone || '', rnc || '', customerId);
      } else {
        // Cliente no existe → crear con todos los datos
        const r = db.prepare(`
          INSERT INTO customers(name, rnc, phone, address, email,
            credit_limit, credit_days, balance, credit_due, status)
          VALUES (?, ?, ?, '', '', ?, ?, ?, ?, ?)
        `).run(customerName, rnc || '', phone || '',
               safeCreditLimit, safeCreditDays, safeBalance, safeDue, safeStatus);
        customerId = r.lastInsertRowid;
        created = true;
      }

      // NOTA: No creamos payment de "Saldo inicial importado" por factura
      // porque eso inflaría la card de Ventas/Abonos a Facturas del dashboard.
      // El balance del cliente ya se establece directamente en el campo balance.

      return { customerId, created };
    });

    const result = tx();
    return { ok: true, ...result };

  } catch(e) {
    console.error('[importar:importarCredito]', e.message);
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('importar:importarVenta', async (_, { venta, requestUserId }) => {
  try {
    const db = require('./database').getDB();

    // Validar datos mínimos
    if (!venta?.total || venta.total <= 0) {
      return { ok: false, error: 'Total inválido' };
    }
    if (!venta?.date) {
      return { ok: false, error: 'Fecha requerida' };
    }

    const db_tx = db.transaction(() => {
      // Insertar la venta directamente — sin sesión de caja, sin stock
      // Usar fecha histórica real — NUNCA datetime('now')
      const ventaDatetime = (venta.date || todayStr()) + ' 00:00:00';
      const ventaNotes = venta.invoice_ref
        ? `Factura importada | import_ref:${venta.invoice_ref}`
        : 'Factura importada';

      // Buscar customer_id por nombre (Unicode-safe)
      const _ventaSearchName = (venta.customer_name || 'Consumidor Final').trim().toLowerCase().normalize('NFC');
      const _allForVenta = db.prepare(`SELECT id, name FROM customers WHERE active=1`).all();
      const _custMatch = _allForVenta.find(c =>
        c.name.trim().toLowerCase().normalize('NFC') === _ventaSearchName
      );
      const custId = _custMatch?.id || 1;

      // ── Control de duplicados ──────────────────────────────────────────────
      // El import_ref del sistema viejo NO es único (se reutiliza entre clientes
      // y fechas). Dedup por la combinación completa: ref + fecha + cliente + total.
      // Esto permite importar facturas distintas que comparten el mismo VH-ref.
      if (venta.invoice_ref) {
        const ventaDate = (venta.date || '').slice(0, 10);
        const existing = db.prepare(`
          SELECT id FROM sales
          WHERE cajero = 'Importación histórica'
            AND notes LIKE ?
            AND customer_id = ?
            AND date(created_at) = date(?)
            AND total = ?
          LIMIT 1
        `).get(`%import_ref:${venta.invoice_ref}%`, custId,
               ventaDate + ' 00:00:00', venta.total);
        if (existing) return { ok: true, saleId: existing.id, skipped: true };
      }

      // ── Desglose de ITBIS (precio final con impuesto INCLUIDO) ────────────
      // El sistema viejo factura a precio final: 1,200 = 1,016.95 + 183.05.
      // Si el archivo no trae el ITBIS, se EXTRAE del total (nunca se suma
      // encima, o la factura reimpresa mostraría un total mayor al cobrado).
      const _r2 = n => Math.round((Number(n) || 0) * 100) / 100;
      const _vType = venta.type || 'factura';
      const _vTotal = _r2(venta.total);
      const _vTaxPct = _vType === 'factura' ? 18 : 0;
      let _vTaxAmt = _r2(venta.tax_amt || 0);
      if (_vTaxPct > 0 && _vTaxAmt <= 0 && _vTotal > 0) {
        _vTaxAmt = _r2(_vTotal - _vTotal / (1 + _vTaxPct / 100));
      }
      let _vSubtotal = _r2(venta.subtotal || 0);
      if (!(_vSubtotal > 0) || Math.abs(_vSubtotal + _vTaxAmt - _vTotal) > 0.02) {
        _vSubtotal = _r2(_vTotal - _vTaxAmt);
      }

      const saleR = db.prepare(`
        INSERT INTO sales(
          cash_session_id, customer_id, customer_name, customer_rnc,
          type, status, subtotal, discount_pct, discount_amt,
          tax_pct, tax_amt, total, payment_method, price_mode,
          cajero, user_id, ncf, notes, created_at
        ) VALUES (?, ?, ?, '', ?, 'completed', ?, ?, 0, ?, ?, ?, ?, 'retail', ?, ?, ?, ?, ?)
      `).run(
        null,
        custId,
        venta.customer_name || 'Consumidor Final',
        _vType,
        _vSubtotal,
        venta.discount_pct || 0,
        _vTaxPct,
        _vTaxAmt,
        _vTotal,
        venta.payment_method || 'efectivo',
        'Importación histórica',
        requestUserId || null,
        venta.ncf || '',
        ventaNotes,
        ventaDatetime
      );
      const saleId = saleR.lastInsertRowid;

      // Insertar items — producto genérico de importación (product_id=null),
      // con el mismo desglose de ITBIS incluido por línea
      if (venta.items && venta.items.length) {
        for (const item of venta.items) {
          const _lp = Number(item.unit_price || venta.total) || 0;
          const _lq = Number(item.qty || 1) || 1;
          const _lGross = _r2(_lp * _lq);
          const _lTax = _vTaxPct > 0 ? _r2(_lGross - _lGross / (1 + _vTaxPct / 100)) : 0;
          db.prepare(`
            INSERT INTO sale_items(
              sale_id, product_id, product_code, product_name,
              unit_cost, unit_price, qty, subtotal,
              taxable, tax_pct, tax_amt, net_subtotal
            ) VALUES (?, NULL, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            saleId,
            item.product_code || 'IMP',
            item.product_name || 'Producto importado',
            _lp, _lq, _lGross,
            _vTaxPct > 0 ? 1 : 0, _vTaxPct, _lTax, _r2(_lGross - _lTax)
          );
        }
      }

      return { saleId };
    });

    const result = db_tx();
    return { ok: true, saleId: result.saleId };

  } catch(e) {
    console.error('[importar:importarVenta]', e.message);
    return { ok: false, error: e.message };
  }
});

// ══════════════════════════════════════════════
// IPC — IMPORTAR COMPRA HISTÓRICA
// ══════════════════════════════════════════════
ipcMain.handle('importar:importarCompra', async (_, {
  supplierName, productName, productId, productCode,
  unitCost, qty, date, notes, requestUserId, skipStock
}) => {
  try {
    const db = require('./database').getDB();
    if (!skipStock && require('./lib/inventory-terminal-branch').branchModeActive(db)) {
      return { ok: false, error: 'La importación con existencias no está disponible con inventario por sucursal; usa recepción de compra' };
    }
    const tx = db.transaction(() => {
      // Crear o encontrar proveedor
      let supplierId = null;
      const existing = db.prepare(
        "SELECT id FROM suppliers WHERE lower(trim(name))=lower(trim(?)) AND status='activo' LIMIT 1"
      ).get(supplierName || 'Proveedor Importado');
      if (existing) {
        supplierId = existing.id;
      } else if (supplierName) {
        const r = db.prepare(
          "INSERT INTO suppliers(name,contact,phone,email,rnc,address,notes) VALUES(?,?,?,?,?,?,?)"
        ).run(supplierName,'','','','','','Creado por importación');
        supplierId = r.lastInsertRowid;
      }

      const subtotal = unitCost * qty;
      const poR = db.prepare(`
        INSERT INTO purchase_orders(supplier_id,supplier_name,status,subtotal,total,notes,user_id,cajero,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)
      `).run(supplierId, supplierName||'', 'recibido',
             subtotal, subtotal, notes||'Importado', requestUserId||null, '',
             (date||todayStr()) + ' 00:00:00');
      const poId = poR.lastInsertRowid;

      db.prepare(`
        INSERT INTO purchase_items(purchase_order_id,product_id,product_code,product_name,unit_cost,qty_ordered,qty_received,subtotal)
        VALUES(?,?,?,?,?,?,?,?)
      `).run(poId, productId||null, productCode||'IMP', productName, unitCost, qty, qty, subtotal);

      // Actualizar stock solo si NO es importación histórica
      // (skipStock=true cuando el stock ya viene correcto del CSV de productos)
      if (productId && !skipStock) {
        db.prepare('UPDATE products SET stock=stock+?,updated_at=datetime(\'now\') WHERE id=?')
          .run(qty, productId);
        db.prepare(`
          INSERT INTO inventory_movements(product_id,type,qty,qty_before,qty_after,reason,user_id)
          SELECT id,?,?,stock-?,stock,'Compra importada #${poId}',?
          FROM products WHERE id=?
        `).run('entrada', qty, qty, requestUserId||null, productId);
      }

      return { poId };
    });
    const result = tx();
    return { ok: true, poId: result.poId };
  } catch(e) {
    console.error('[importar:importarCompra]', e.message);
    return { ok: false, error: e.message };
  }
});

// ══════════════════════════════════════════════
// IPC — IMPORTAR GASTO HISTÓRICO
// ══════════════════════════════════════════════
ipcMain.handle('importar:importarAbono', async (_, {
  customerName, amount, date, invoiceRef, paymentMethod, notes, requestUserId,
}) => {
  try {
    const db = require('./database').getDB();
    if (!customerName) return { ok: false, error: 'Cliente requerido' };
    if (!amount || amount <= 0) return { ok: false, error: 'Monto inválido' };

    const result = db.transaction(() => {
      const safeDate = (date || todayStr()) + ' 00:00:00';

      // Buscar la venta histórica por invoice_ref primero (VH-XXXX o número)
      // Estas ventas tienen cajero='Importación histórica' y notes con el ref
      let saleId   = null;
      let custId   = null;
      let custBal  = 0;

      if (invoiceRef) {
        // Buscar primero la venta del MISMO cliente (Unicode-safe), porque el
        // import_ref del sistema viejo se reutiliza entre clientes distintos.
        // Si no hay match por cliente, caer al primero que coincida por ref.
        const _abonoSearchName = (customerName || '').trim().toLowerCase().normalize('NFC');
        const _candidatos = db.prepare(`
          SELECT s.id, s.customer_id, c.balance, c.id as cid, c.name as cname
          FROM sales s
          JOIN customers c ON c.id = s.customer_id
          WHERE s.cajero = 'Importación histórica'
            AND (s.notes LIKE ? OR s.notes LIKE ?)
            AND s.status != 'cancelled'
        `).all(`%import_ref:VH-${invoiceRef}%`, `%import_ref:${invoiceRef}%`);
        const saleByRef = _candidatos.find(c =>
          (c.cname || '').trim().toLowerCase().normalize('NFC') === _abonoSearchName
        ) || _candidatos[0] || null;

        if (saleByRef) {
          // Dedup: mismo abono ya importado para esta venta en la misma fecha
          const existingForSale = db.prepare(
            `SELECT id FROM payments WHERE customer_id=? AND sale_id=? AND cajero='Importación histórica' AND date(created_at)=date(?) LIMIT 1`
          ).get(saleByRef.customer_id, saleByRef.id, safeDate);
          if (existingForSale) return { ok: true, id: existingForSale.id, tipo: 'historico_dup', skipped: true };

          // Es un abono de venta histórica — NO tocar balance CxC del cliente
          saleId  = saleByRef.id;
          custId  = saleByRef.customer_id;
          custBal = saleByRef.balance || 0;

          const histNote = notes || (invoiceRef ? `Abono importado | ref:${invoiceRef}` : 'Abono importado');
          const r = db.prepare(`
            INSERT INTO payments(customer_id, sale_id, amount, method, note,
              balance_before, balance_after, cajero, user_id, created_at)
            VALUES(?, ?, ?, ?, ?, ?, ?, 'Importación histórica', ?, ?)
          `).run(
            custId, saleId, amount,
            paymentMethod || 'efectivo',
            histNote,
            custBal, custBal,           // balance no cambia — ya descontado en CSV
            requestUserId || null,
            safeDate
          );
          return { ok: true, id: r.lastInsertRowid, tipo: 'historico' };
        }
      }

      // Sin venta histórica que referenciar — registrar como histórico sin tocar CxC.
      // El balance del cliente ya viene correcto del CSV de clientes; no debe reducirse.
      // Búsqueda Unicode-safe: SQLite lower() no maneja Ñ/tildes — comparamos en JS
      const _allCusts = db.prepare(
        `SELECT id, balance, name FROM customers WHERE active=1`
      ).all();
      const _searchName = customerName.trim().toLowerCase().normalize('NFC');
      const _custMatch = _allCusts.find(c =>
        c.name.trim().toLowerCase().normalize('NFC') === _searchName
      );
      const cust = _custMatch ? { id: _custMatch.id, balance: _custMatch.balance } : null;
      if (!cust) return { ok: false, error: `Cliente no encontrado: ${customerName}` };

      // Dedup: misma combinación cliente + monto + fecha + ref ya importada
      // Incluir invoiceRef en el dedup para permitir dos abonos legítimamente
      // iguales en monto/fecha pero con distinta referencia de factura
      const _dedupNote = invoiceRef ? `%ref:${invoiceRef}%` : null;
      const existingNoRef = _dedupNote
        ? db.prepare(
            `SELECT id FROM payments WHERE customer_id=? AND amount=? AND cajero='Importación histórica' AND date(created_at)=date(?) AND note LIKE ? LIMIT 1`
          ).get(cust.id, amount, safeDate, _dedupNote)
        : db.prepare(
            `SELECT id FROM payments WHERE customer_id=? AND amount=? AND cajero='Importación histórica' AND date(created_at)=date(?) LIMIT 1`
          ).get(cust.id, amount, safeDate);
      if (existingNoRef) return { ok: true, id: existingNoRef.id, tipo: 'historico_sin_ref_dup', skipped: true };

      const before = cust.balance;

      // Siempre incluir invoiceRef en el note para permitir dedup correcto por ref
      const sinRefNote = invoiceRef ? `${notes || 'Abono importado'} | ref:${invoiceRef}` : (notes || 'Abono importado');
      const r = db.prepare(`
        INSERT INTO payments(customer_id, sale_id, amount, method, note,
          balance_before, balance_after, cajero, user_id, created_at)
        VALUES(?, ?, ?, ?, ?, ?, ?, 'Importación histórica', ?, ?)
      `).run(
        cust.id, null, amount,
        paymentMethod || 'efectivo',
        sinRefNote,
        before, before,
        requestUserId || null,
        safeDate
      );

      return { ok: true, id: r.lastInsertRowid, tipo: 'historico_sin_ref' };
    })();

    return result;
  } catch(e) {
    console.error('[importar:importarAbono]', e.message);
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('importar:importarGasto', async (_, {
  description, total, date, category, payment_method,
  supplier_name, notes, status, requestUserId
}) => {
  try {
    const db = require('./database').getDB();

    // Buscar o crear categoría de gasto
    let categoryId = null;
    if (category && category.trim()) {
      const cat = db.prepare(
        "SELECT id FROM expense_categories WHERE lower(trim(name))=lower(trim(?)) AND active=1 LIMIT 1"
      ).get(category.trim());
      if (cat) categoryId = cat.id;
      else {
        const r = db.prepare(
          "INSERT INTO expense_categories(name,affects_profit,requires_approval,requires_attachment,approval_limit) VALUES(?,1,0,0,0)"
        ).run(category.trim());
        categoryId = r.lastInsertRowid;
      }
    }

    const safeStatus = ['pagado','pendiente_pago','anulado'].includes(status) ? status : 'pagado';
    const safeMethod = ['efectivo','transferencia','tarjeta','cheque','credito','otro'].includes(payment_method)
      ? payment_method : 'efectivo';

    const r = db.prepare(`
      INSERT INTO expenses(type,category_id,description,amount,total,currency,
        payment_method,payment_source,issue_date,status,notes,user_id,paid_amount,updated_at)
      VALUES('gasto',?,?,?,?,'DOP',?,'pendiente',?,?,?,?,?,datetime('now'))
    `).run(
      categoryId, description, total, total,
      safeMethod,
      date || todayStr(),
      safeStatus,
      notes || 'Importado',
      requestUserId || null,
      safeStatus === 'pagado' ? total : 0
    );

    return { ok: true, id: r.lastInsertRowid };
  } catch(e) {
    console.error('[importar:importarGasto]', e.message);
    return { ok: false, error: e.message };
  }
});

// ══════════════════════════════════════════════
// IPC — LEER ZIP (buscar el archivo más útil)
// ══════════════════════════════════════════════
ipcMain.handle('importar:readZIP', async (_, { data, name }) => {
  try {
    const fs   = require('fs');
    const path = require('path');
    const os   = require('os');
    const buf  = Buffer.from(data);
    const tmp  = path.join(os.tmpdir(), `velo_zip_${Date.now()}`);
    fs.mkdirSync(tmp, { recursive: true });

    // Descomprimir usando node (sin librería extra — leer entradas del ZIP manualmente)
    // ZIP central directory está al final — buscar End of Central Directory
    const EOCD_SIG = 0x06054b50;
    let eocdOffset = -1;
    for (let i = buf.length - 22; i >= 0; i--) {
      if (buf.readUInt32LE(i) === EOCD_SIG) { eocdOffset = i; break; }
    }
    if (eocdOffset < 0) throw new Error('No es un archivo ZIP válido');

    const cdOffset = buf.readUInt32LE(eocdOffset + 16);
    const cdSize   = buf.readUInt32LE(eocdOffset + 12);
    const entries  = [];
    let pos = cdOffset;

    while (pos < cdOffset + cdSize) {
      if (buf.readUInt32LE(pos) !== 0x02014b50) break;
      const compMethod   = buf.readUInt16LE(pos + 10);
      const compSize     = buf.readUInt32LE(pos + 20);
      const uncompSize   = buf.readUInt32LE(pos + 24);
      const fnLen        = buf.readUInt16LE(pos + 28);
      const extraLen     = buf.readUInt16LE(pos + 30);
      const commentLen   = buf.readUInt16LE(pos + 32);
      const localOffset  = buf.readUInt32LE(pos + 42);
      const fileName     = buf.slice(pos + 46, pos + 46 + fnLen).toString('utf8');
      entries.push({ fileName, compMethod, compSize, uncompSize, localOffset });
      pos += 46 + fnLen + extraLen + commentLen;
    }

    // Preferir: xlsx > csv > db/sqlite > json > txt/sql
    const priority = ['xlsx','xls','ods','csv','tsv','db','sqlite','json','txt','sql','xml'];
    const sorted   = entries
      .filter(e => !e.fileName.startsWith('__MACOSX') && !e.fileName.endsWith('/'))
      .sort((a, b) => {
        const extA = a.fileName.split('.').pop().toLowerCase();
        const extB = b.fileName.split('.').pop().toLowerCase();
        return (priority.indexOf(extA) === -1 ? 99 : priority.indexOf(extA)) -
               (priority.indexOf(extB) === -1 ? 99 : priority.indexOf(extB));
      });

    if (!sorted.length) throw new Error('El ZIP no contiene archivos procesables');

    const best = sorted[0];
    // Leer el archivo local del ZIP
    const localPos   = best.localOffset;
    const localFnLen = buf.readUInt16LE(localPos + 26);
    const localExLen = buf.readUInt16LE(localPos + 28);
    const dataStart  = localPos + 30 + localFnLen + localExLen;
    const fileData   = buf.slice(dataStart, dataStart + best.compSize);

    // Solo método 0 (store) soportado directamente — método 8 requiere zlib
    let fileBuffer;
    if (best.compMethod === 0) {
      fileBuffer = fileData;
    } else if (best.compMethod === 8) {
      // Deflate
      const zlib = require('zlib');
      fileBuffer = zlib.inflateRawSync(fileData);
    } else {
      throw new Error(`Método de compresión ${best.compMethod} no soportado. Extrae el ZIP manualmente.`);
    }

    const ext      = best.fileName.split('.').pop().toLowerCase();
    const tmpFile  = path.join(tmp, best.fileName.replace(/[/\\]/g, '_'));
    fs.writeFileSync(tmpFile, fileBuffer);

    // Si es SQLite, leer con better-sqlite3
    if (['db','sqlite'].includes(ext)) {
      const Database = require('better-sqlite3');
      const db2      = new Database(tmpFile, { readonly: true });
      const tables   = db2.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()
        .map(r => r.name).filter(t => !t.startsWith('sqlite_'));
      let bestTable = tables[0], bestCount = 0;
      for (const t of tables) {
        try {
          const c = db2.prepare(`SELECT COUNT(*) as c FROM ${sqliteIdent(t)}`).get().c;
          if (c > bestCount) { bestCount = c; bestTable = t; }
        } catch {}
      }
      const rows    = db2.prepare(`SELECT * FROM ${sqliteIdent(bestTable)} LIMIT 1000`).all();
      const headers = rows.length ? Object.keys(rows[0]) : [];
      db2.close();
      fs.unlinkSync(tmpFile);
      fs.rmdirSync(tmp, { recursive: true });
      return { ok: true, data: { headers, rows, tables, bestTable, nota: `ZIP → ${best.fileName}` } };
    }

    // Para otros formatos leer como texto
    const text = fs.readFileSync(tmpFile, 'utf8');
    fs.unlinkSync(tmpFile);
    fs.rmdirSync(tmp, { recursive: true });

    // Devolver como CSV/texto para que el renderer lo procese
    return { ok: true, data: {
      headers: ['contenido'], rows: [{ contenido: text.slice(0, 50000) }],
      rawText: text, ext, fileName: best.fileName,
      nota: `ZIP extraído: ${best.fileName} (${(fileBuffer.length/1024).toFixed(1)} KB)`,
    }};

  } catch(e) {
    console.error('[importar:readZIP]', e.message);
    return { ok: false, error: e.message };
  }
});

// ══════════════════════════════════════════════
// IPC — ROLLBACK DE IMPORTACIÓN
// Elimina los registros insertados en la sesión
// ══════════════════════════════════════════════
ipcMain.handle('importar:rollback', async (_, { ids, requestUserId }) => {
  try {
    const db = require('./database').getDB();
    let deleted = 0;

    const tx = db.transaction(() => {
      // Procesar en orden inverso para respetar FK
      const reversed = [...(ids || [])].reverse();
      for (const entry of reversed) {
        try {
          const { tabla, id } = entry;
          if (tabla === 'products') {
            // Eliminar movimientos de inventario primero
            db.prepare('DELETE FROM inventory_movements WHERE product_id=?').run(id);
            db.prepare('DELETE FROM product_price_history WHERE product_id=?').run(id);
            db.prepare('DELETE FROM sale_items WHERE product_id=?').run(id);
            db.prepare('DELETE FROM products WHERE id=?').run(id);
            deleted++;
          } else if (tabla === 'customers') {
            db.prepare('DELETE FROM payments WHERE customer_id=?').run(id);
            db.prepare('DELETE FROM customer_contacts WHERE customer_id=?').run(id);
            db.prepare('DELETE FROM customers WHERE id=?').run(id);
            deleted++;
          } else if (tabla === 'sales') {
            db.prepare('DELETE FROM sale_items WHERE sale_id=?').run(id);
            db.prepare('DELETE FROM sales WHERE id=?').run(id);
            deleted++;
          } else if (tabla === 'suppliers') {
            db.prepare('DELETE FROM suppliers WHERE id=?').run(id);
            deleted++;
          } else if (tabla === 'purchase_orders') {
            db.prepare('DELETE FROM purchase_items WHERE purchase_order_id=?').run(id);
            db.prepare('DELETE FROM purchase_orders WHERE id=?').run(id);
            deleted++;
          } else if (tabla === 'expenses') {
            db.prepare('DELETE FROM expense_payments WHERE expense_id=?').run(id);
            db.prepare('DELETE FROM expenses WHERE id=?').run(id);
            deleted++;
          }
        } catch(e) {
          console.warn('[rollback] Error en entrada:', entry, e.message);
        }
      }
    });

    tx();
    return { ok: true, deleted };
  } catch(e) {
    console.error('[importar:rollback]', e.message);
    return { ok: false, error: e.message };
  }
});

// ══════════════════════════════════════════════
// ══════════════════════════════════════════════
// IPC — IMPORTAR FACTURA A CRÉDITO CON DETALLE
// ══════════════════════════════════════════════
ipcMain.handle('importar:importarFacturaCredito', async (_, {
  customerName, phone, rnc,
  invoiceRef, date, items, total,
  creditDays, requestUserId,
}) => {
  try {
    const db = require('./database').getDB();
    if (!customerName) return { ok: false, error: 'Nombre de cliente requerido' };
    if (!items || !items.length) return { ok: false, error: 'Sin artículos' };
    if (total <= 0) return { ok: false, error: 'Total inválido' };

    const safeDate  = date || todayStr();
    const safeDays  = creditDays > 0 ? creditDays : 30;
    const safeRef   = (invoiceRef || '').toString().trim();
    const safeTotal = Math.round(total * 100) / 100;
    // Normalizar espacios dobles en nombre de cliente
    const safeCustomerName = customerName.replace(/\s+/g, ' ').trim();

    const result = db.transaction(() => {
      // Búsqueda Unicode-safe: SQLite lower() no convierte Ñ/tildes.
      // Comparar en JS con normalize('NFC') para evitar duplicados (EDUARD PEÑA, etc.)
      const _facSearchName = safeCustomerName.toLowerCase().normalize('NFC');
      const _allFacCusts = db.prepare(
        `SELECT id, balance, credit_limit, credit_days, credit_due, name
         FROM customers WHERE active=1`
      ).all();
      let cust = _allFacCusts.find(c =>
        (c.name || '').trim().replace(/\s+/g, ' ').toLowerCase().normalize('NFC') === _facSearchName
      ) || null;

      let customerId; let customerCreated = false;
      if (cust) {
        customerId = cust.id;
        db.prepare(`UPDATE customers SET
          phone = CASE WHEN phone='' AND ? != '' THEN ? ELSE phone END,
          rnc   = CASE WHEN rnc=''   AND ? != '' THEN ? ELSE rnc   END,
          updated_at = datetime('now') WHERE id=?`
        ).run(phone||'', phone||'', rnc||'', rnc||'', customerId);
      } else {
        const r = db.prepare(`INSERT INTO customers(name,rnc,phone,address,email,
          credit_limit,credit_days,balance,status,active)
          VALUES(?,?,?,?,?,0,?,0,'activo',1)`
        ).run(safeCustomerName, rnc||'', phone||'', '', '', safeDays);
        customerId = r.lastInsertRowid; customerCreated = true;
      }

      if (safeRef) {
        const exists = db.prepare(
          `SELECT id FROM sales WHERE customer_id=? AND notes LIKE ? LIMIT 1`
        ).get(customerId, `%import_ref:${safeRef}%`);
        if (exists) return { ok: true, skipped: true, saleId: exists.id, customerId };
      }

      const subtotal = items.reduce((s, i) => s + (i.price * i.qty), 0);
      // Usar fecha histórica — NUNCA datetime('now')
      const importDatetime = safeDate + ' 00:00:00';
      const saleR = db.prepare(`INSERT INTO sales(
        cash_session_id,customer_id,customer_name,customer_rnc,type,status,
        subtotal,discount_pct,discount_amt,tax_pct,tax_amt,total,payment_method,
        price_mode,cajero,user_id,notes,created_at)
        VALUES(NULL,?,?,?,'factura','completed',?,0,0,0,0,?,'credito','retail',
        'Importación histórica',?,?,?)`
      ).run(customerId, safeCustomerName, rnc||'', subtotal, safeTotal,
            requestUserId||null,
            safeRef ? `Factura importada | import_ref:${safeRef}` : 'Factura importada',
            importDatetime);
      const saleId = saleR.lastInsertRowid;

      for (const item of items) {
        const n = (item.name||'Artículo importado').trim();
        const q = Math.max(1, Math.round(item.qty||1));
        const p = Math.round((item.price||0)*100)/100;
        db.prepare(`INSERT INTO sale_items(sale_id,product_id,product_code,
          product_name,unit_cost,unit_price,qty,subtotal)
          VALUES(?,NULL,'IMP',?,0,?,?,?)`
        ).run(saleId, n, p, q, Math.round(p*q*100)/100);
      }

      const cur = db.prepare('SELECT balance,credit_due FROM customers WHERE id=?').get(customerId);
      const newBal = Math.round(((cur?.balance||0) + safeTotal)*100)/100;
      const thisDue = addDaysStr(safeDate, safeDays);
      const existingDue = cur?.credit_due || null;
      const dueDate = (!existingDue || thisDue > existingDue) ? thisDue : existingDue;
      const newLimit = Math.max(newBal,
        db.prepare('SELECT credit_limit FROM customers WHERE id=?').get(customerId)?.credit_limit||0);
      db.prepare(`UPDATE customers SET balance=?,credit_due=?,credit_limit=?,
        updated_at=datetime('now') WHERE id=?`
      ).run(newBal, dueDate, newLimit, customerId);

      return { saleId, customerId, customerCreated, skipped: false };
    })();

    return { ok: true, ...result };
  } catch(e) {
    console.error('[importar:importarFacturaCredito]', e.message);
    return { ok: false, error: e.message };
  }
});

// ══════════════════════════════════════════════════════════════════════
// IPC — ALL IN ONE (migración Equiparts v2 desde carpeta de CSV)
// ══════════════════════════════════════════════════════════════════════
// Backup automático → RESET total (FK-safe) → import limpio → valida CxC.
// Porta la lógica probada de scripts/importar-equiparts-v2.js a runtime,
// sin proceso externo ni reinicio de Electron. Todo-o-nada.
ipcMain.handle('importar:pickEquipartsCsvSet', async () => {
  try {
    const { filePaths, canceled } = await dialog.showOpenDialog(mainWindow, {
      title: 'Seleccionar carpeta con los 4 CSV de la migración v2',
      properties: ['openDirectory'],
    });
    if (canceled || !filePaths?.length) return { ok: false, error: 'Cancelado' };
    const csvDir = filePaths[0];
    const files = {};
    let totalBytes = 0;
    for (const filename of Object.values(EQUIPARTS_FILES)) {
      const filePath = path.join(csvDir, filename);
      if (!fs.existsSync(filePath)) return { ok: false, error: `No se encontró el CSV: ${filename}` };
      const stat = fs.statSync(filePath);
      totalBytes += stat.size;
      if (!stat.isFile() || totalBytes > 8 * 1024 * 1024) {
        return { ok: false, error: 'Los CSV superan 8 MB; ejecuta la migración directamente en la PC Servidor' };
      }
      files[filename] = fs.readFileSync(filePath, 'utf8');
    }
    return { ok: true, files, sourceName: path.basename(csvDir), bytes: totalBytes };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('importar:allInOneEquiparts', async (_, { dir, files, requestUserId } = {}) => {
  try {
    const db = require('./database').getDB();
    if (!db) return { ok: false, error: 'DB no inicializada' };
    const reqUser = authRepo.findById(requestUserId);
    if (!reqUser || !['admin', 'superadmin'].includes(reqUser.role)) {
      return { ok: false, error: 'Solo un administrador puede ejecutar la migración All-in-One' };
    }
    const openCash = db.prepare(`
      SELECT id,cajero,open_date,open_time,terminal_id
      FROM cash_sessions WHERE status='open' ORDER BY id DESC LIMIT 1
    `).get();
    if (openCash) {
      return { ok: false, ...buildOpenCashBlock(openCash, _reqTerminalId(), _connTerminalNames()) };
    }

    // ── 0) Elegir carpeta si no vino ────────────────────────────────────
    let csvDir = dir;
    if (!csvDir && !files) {
      const { filePaths, canceled } = await dialog.showOpenDialog(mainWindow, {
        title: 'Seleccionar carpeta con los 4 CSV de la migración v2',
        properties: ['openDirectory'],
      });
      if (canceled || !filePaths?.length) return { ok: false, error: 'Cancelado' };
      csvDir = filePaths[0];
    }

    // ── 1) Verificar Fase 1 (columnas v2) ──────────────────────────────
    const salesCols = db.prepare('PRAGMA table_info(sales)').all().map(c => c.name);
    const custCols  = db.prepare('PRAGMA table_info(customers)').all().map(c => c.name);
    const payCols   = db.prepare('PRAGMA table_info(payments)').all().map(c => c.name);
    const itemCols  = db.prepare('PRAGMA table_info(sale_items)').all().map(c => c.name);
    const allocationCols = db.prepare('PRAGMA table_info(payment_allocations)').all().map(c => c.name);
    const legacyPaymentCols = db.prepare('PRAGMA table_info(legacy_payment_details)').all().map(c => c.name);
    const need = [
      ['sales','old_id_factura', salesCols], ['sales','numero_factura', salesCols],
      ['customers','old_id_cliente', custCols],
      ['payments','old_id_pago_detalle', payCols], ['payments','numero_recibo', payCols],
      ['sale_items','taxable', itemCols], ['sale_items','tax_amt', itemCols],
      ['payment_allocations','invoice_balance_after', allocationCols],
      ['legacy_payment_details','old_id_pago_detalle', legacyPaymentCols],
    ];
    const missing = need.filter(([t,c,cols]) => !cols.includes(c)).map(([t,c]) => `${t}.${c}`);
    if (missing.length) return { ok: false, error: 'Faltan columnas v2 (Fase 1): ' + missing.join(', ') };

    // ── 2) Cargar los 4 CSV (valida existencia y nombres) ──────────────
    let clientes, inventario, ventas, recibos, validation;
    try {
      ({ clientes, inventario, ventas, recibos } = files
        ? loadEquipartsCsvPayload(files)
        : loadEquipartsCsvSet(csvDir));
      validation = validateEquipartsData({ clientes, inventario, ventas, recibos });
    } catch (e) {
      return { ok: false, error: e.message };
    }

    // ── 3) BACKUP automático del .db actual ────────────────────────────
    const backupsDir = path.join(currentDataDir(), 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(backupsDir, `velo_before_allinone_${stamp}.db`);
    try {
      // better-sqlite3: backup en caliente, consistente con WAL activo.
      await db.backup(backupPath);
    } catch (e) {
      return { ok: false, error: 'No se pudo crear el backup, se aborta: ' + e.message };
    }

    const stats = {
      prod_new: 0, prod_skip: 0, cli_new: 0, cli_skip: 0,
      fac_new: 0, fac_skip: 0, items: 0, rec_new: 0, rec_skip: 0,
    };

    // ── 4) RESET + IMPORT en UNA transacción todo-o-nada ───────────────
    // FK off dentro de la transacción para limpieza masiva segura.
    db.pragma('foreign_keys = OFF');
    const runAll = db.transaction(() => {
      try {
        stats.accounting_removed = db.prepare('SELECT COUNT(*) count FROM accounting_entries').get()?.count || 0;
      } catch (_) {
        stats.accounting_removed = 0;
      }
      // 4a) RESET: vaciar el núcleo migrado y TODOS sus dependientes. La lista
      // anterior omitía asignaciones, correcciones, sucursales y módulos que
      // referencian productos; con FK desactivadas eso dejaba huérfanos.
      // Los triggers de inmutabilidad fiscal bloquean el DELETE de las tablas de
      // correcciones; se retiran para el reset y se recrean apenas queden vacías,
      // todo dentro de esta misma transacción atómica.
      dropCorrectionImmutabilityTriggers(db);
      wipeEquipartsResetTables(db);
      restoreCorrectionImmutabilityTriggers(db);

      // Gastos y pagos de gastos NO vienen en los CSV: el reset total también los
      // limpia (FK-safe), evitando huérfanas a la caja borrada que abortaban la
      // migración (ver wipeExpensesFkSafe en lib/equiparts-import.js).
      wipeExpensesFkSafe(db);
      // Reset de autoincrement para IDs limpios
      try { db.prepare(`DELETE FROM sqlite_sequence WHERE name IN ('sales','sale_charges','sale_items','payments','payment_allocations','customer_phones','customer_contacts','customer_branches','customers','products','product_price_history','ncf_available_numbers','ncf_log','ncf_sequences','ncf_normalization_log','accounting_entry_lines','accounting_entries','accounting_periods')`).run(); } catch (_) {}
      try {
        db.prepare(`
          UPDATE document_sequences
          SET current=0,updated_at=datetime('now','localtime')
        `).run();
      } catch (_) {}
      // Recrear Consumidor Final (id=1) — resolveCust cae aquí por defecto
      db.prepare(`INSERT INTO customers(id, name, active, balance) VALUES (1, 'Consumidor Final', 1, 0)`).run();

      // 4b) INVENTARIO
      const findProdByCode = db.prepare(`SELECT id FROM products WHERE code = ? LIMIT 1`);
      const insProd = db.prepare(`
        INSERT INTO products(code, barcode, name, brand, category, cost, price, wholesale, taxable, tax_pct, stock, stock_min, unit, active)
        VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`);
      for (const p of inventario) {
        const code = (p.code || '').trim();
        if (!code) continue;
        if (findProdByCode.get(code)) { stats.prod_skip++; continue; }
        // ITBIS por artículo (articulo.itbis en faprodb). El CSV trae taxable 1/0
        // y tax_pct 18. Sin esas columnas (CSV viejo) → gravado al 18%.
        const taxable = (String(p.taxable).trim() === '0') ? 0 : 1;
        const taxPct  = _aioNum(p.tax_pct) || 18;
        insProd.run(code, (p.barcode || code).trim(), (p.name || 'Producto').trim(),
          (p.brand || 'GENERICA').trim(), (p.category || 'GENERICO').trim(),
          _aioNum(p.cost), _aioNum(p.price), _aioNum(p.wholesale),
          taxable, taxPct,
          parseInt(p.stock, 10) || 0, parseInt(p.stock_min, 10) || 5, (p.unit || 'UNIDAD').trim());
        stats.prod_new++;
      }
      const prodByCode = new Map(db.prepare(`SELECT id, code FROM products WHERE active=1`).all().map(x => [x.code, x.id]));

      // 4c) CLIENTES
      const mapCli = new Map();
      const insCli = db.prepare(`
        INSERT INTO customers(name, rnc, phone, address, email, credit_days, balance, active, old_id_cliente, import_source)
        VALUES(?, ?, ?, ?, ?, ?, 0, 1, ?, 'equiparts_bak')`);
      const findCliByOld = db.prepare(`SELECT id FROM customers WHERE old_id_cliente = ? LIMIT 1`);
      for (const c of clientes) {
        const oldId = _aioIntOrNull(c.old_id_cliente);
        if (oldId == null) continue;
        const tel = (c.phone   || '').trim();
        const cel = (c.celular || '').trim();
        const exist = findCliByOld.get(oldId);
        if (exist) {
          syncImportedCustomerPhones(db, exist.id, tel, cel);
          mapCli.set(oldId, exist.id);
          stats.cli_skip++;
          continue;
        }
        // Solo Consumidor Final se reutiliza por nombre. Dos personas reales
        // pueden llamarse igual: old_id_cliente es la identidad autoritativa.
        const isFinalConsumer = _aioNorm(c.name) === _aioNorm('Consumidor Final');
        if (isFinalConsumer) {
          db.prepare(`
            UPDATE customers SET old_id_cliente=?,import_source='equiparts_bak',rnc=?,address=?,email=?,credit_days=?
            WHERE id=1
          `).run(oldId, c.rnc || '', c.address || '', c.email || '', _aioIntOrNull(c.credit_days) || 30);
          syncImportedCustomerPhones(db, 1, tel, cel);
          mapCli.set(oldId, 1);
          stats.cli_skip++;
          continue;
        }
        const r = insCli.run(c.name || 'Cliente', c.rnc || '', '', c.address || '',
          c.email || '', _aioIntOrNull(c.credit_days) || 30, oldId);
        syncImportedCustomerPhones(db, Number(r.lastInsertRowid), tel, cel);
        mapCli.set(oldId, r.lastInsertRowid); stats.cli_new++;
      }
      const custByName = new Map(db.prepare(`SELECT id, name FROM customers WHERE active=1`).all().map(x => [_aioNorm(x.name), x.id]));
      const resolveCust = (oldId, name) => {
        if (oldId != null && mapCli.has(oldId)) return mapCli.get(oldId);
        const byOld = oldId != null ? findCliByOld.get(oldId) : null;
        if (byOld) return byOld.id;
        const byName = custByName.get(_aioNorm(name));
        if (byName) return byName.id;
        return 1;
      };

      // 4d) VENTAS + items
      const findSaleByOld = db.prepare(`SELECT id FROM sales WHERE old_id_factura = ? LIMIT 1`);
      const insSale = db.prepare(`
        INSERT INTO sales(cash_session_id, customer_id, customer_name, customer_rnc, type, status,
          subtotal, discount_pct, discount_amt, tax_pct, tax_amt, total, payment_method, price_mode,
          cajero, user_id, ncf, notes, created_at, numero_factura, numero_factura_fmt, old_id_factura,
          source_balance, import_source)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'retail', 'Importación histórica', NULL, ?, ?, ?, ?, ?, ?, ?, 'equiparts_bak')`);
      const insItem = db.prepare(`
        INSERT INTO sale_items(sale_id, product_id, product_code, product_name, unit_cost, unit_price, qty, subtotal,
          taxable, tax_pct, tax_amt, net_subtotal)
        VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`);
      const facturas = validation.invoices;
      const balByCust = new Map();
      const dueByCust = new Map();   // fecha de vencimiento más antigua por cliente (crédito con saldo)
      const custCreditDays = new Map(
        db.prepare(`SELECT id, COALESCE(credit_days,30) cd FROM customers`).all().map(x => [x.id, x.cd])
      );
      // Suma días a una fecha YYYY-MM-DD y devuelve YYYY-MM-DD
      const addDays = (ymd, days) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || ''))) return null;
        return addDaysStr(ymd, parseInt(days, 10) || 30);
      };
      for (const f of facturas.values()) {
        if (findSaleByOld.get(f.old_id_factura)) { stats.fac_skip++; continue; }
        const custId = resolveCust(f.old_id_cliente, f.customer_name);
        const dt = (f.date || todayStr()) + ' 00:00:00';
        const fmt = f.numero_factura_fmt || (f.numero_factura != null ? String(f.numero_factura).padStart(8,'0') : '');
        const notes = (f.numero_factura != null ? `Factura #${fmt}${f.ncf ? ' | NCF:' + f.ncf : ''}` : 'Factura importada')
          + (f.factura_nota ? ' | ' + f.factura_nota : '')
          + (f.total_recovered_from_detail ? ` | TOTAL RECUPERADO DESDE DETALLE: RD$${f.total.toFixed(2)}` : '')
          + (f.discount_recovered_from_totals ? ` | DESCUENTO LEGADO RECONSTRUIDO: RD$${f.discount_amt.toFixed(2)} (${f.discount_pct.toFixed(2)}%)` : '')
          + (f.reconciliation_from_shortfall ? ` | DIFERENCIA NO DETALLADA CONCILIADA: RD$${f.reconciliation_amt.toFixed(2)}` : '');
        const customer = db.prepare('SELECT rnc FROM customers WHERE id=?').get(custId);
        const items = f.items.length ? f.items
          : [{ product_code: 'IMP', product_name: 'Factura importada', qty: 1, unit_price: f.total, line_total: f.total, taxable: 1, tax_pct: 18 }];
        const breakdown = calculateInvoiceFiscalBreakdown(f, items);
        const { fiscalItems, taxAmt, netSubtotal, saleTaxPct } = breakdown;
        const r = insSale.run(null, custId, f.customer_name, customer?.rnc || '', 'factura', f.status,
          netSubtotal, breakdown.discountPct, breakdown.discountAmt,
          saleTaxPct, taxAmt, f.total, f.payment_method, f.ncf, notes, dt,
          f.numero_factura, fmt, f.old_id_factura, f.balance);
        const saleId = r.lastInsertRowid;
        for (const it of fiscalItems) {
          const pid = prodByCode.get((it.product_code || '').trim()) || null;
          insItem.run(saleId, pid, it.product_code, it.product_name, it.unit_price, it.qty,
            it.lineGross, it.taxable ? 1 : 0, it.taxPct, it.lineTax, it.lineNet);
          stats.items++;
        }
        stats.fac_new++;
        if (f.balance > 0) {
          balByCust.set(custId, (balByCust.get(custId) || 0) + f.balance);
          // Vencimiento = fecha de la factura + días de crédito del cliente.
          // Guardamos la MÁS ANTIGUA (la más vencida) por cliente.
          const facDate = (f.date || '').slice(0, 10);
          const due = facDate ? addDays(facDate, custCreditDays.get(custId) || 30) : null;
          if (due) {
            const prev = dueByCust.get(custId);
            if (!prev || due < prev) dueByCust.set(custId, due);
          }
        }
      }

      // 4e) RECIBOS → un payment por recibo/método y N allocations por factura.
      const findSaleForRec = db.prepare(`SELECT id, customer_id, source_balance FROM sales WHERE old_id_factura = ? LIMIT 1`);
      const insPay = db.prepare(`
        INSERT INTO payments(customer_id, sale_id, amount, method, note, balance_before, balance_after,
          cajero, user_id, created_at, numero_recibo, old_id_pago_detalle, import_source)
        VALUES(?, ?, ?, ?, ?, ?, ?, 'Importación histórica', NULL, ?, ?, ?, 'equiparts_bak')`);
      const insAllocation = db.prepare(`
        INSERT INTO payment_allocations(payment_id,sale_id,amount,invoice_balance_before,invoice_balance_after)
        VALUES(?,?,?,?,?)
      `);
      const insLegacyDetail = db.prepare(`
        INSERT INTO legacy_payment_details(import_source,old_id_pago_detalle,payment_id,sale_id,amount,method)
        VALUES('equiparts_bak',?,?,?,?,?)
      `);
      // Reconstrucción hacia atrás: el BAK entrega el saldo final por factura.
      // Así cada recibo histórico conserva un antes/después coherente aunque
      // haya pagos iniciales que no estén representados como recibo.
      const receiptBalances = new Map();
      const receiptsByInvoice = new Map();
      for (const receipt of recibos) {
        const invoiceId = _aioIntOrNull(receipt.old_id_factura);
        if (!receiptsByInvoice.has(invoiceId)) receiptsByInvoice.set(invoiceId, []);
        receiptsByInvoice.get(invoiceId).push(receipt);
      }
      for (const [invoiceId, rows] of receiptsByInvoice.entries()) {
        const invoice = facturas.get(invoiceId);
        let after = _aioRound2(invoice?.balance || 0);
        const ordered = [...rows].sort((a, b) =>
          String(a.date || '').localeCompare(String(b.date || '')) ||
          (_aioIntOrNull(a.old_id_pago_detalle) - _aioIntOrNull(b.old_id_pago_detalle))
        );
        for (let index = ordered.length - 1; index >= 0; index -= 1) {
          const receipt = ordered[index];
          const before = _aioRound2(after + _aioNum(receipt.amount));
          receiptBalances.set(String(receipt.old_id_pago_detalle), { before, after });
          after = before;
        }
      }
      const groupCustomerBalances = new Map();
      const groupsByCustomer = new Map();
      for (const group of validation.receiptGroups.values()) {
        const customerId = resolveCust(group.old_id_cliente, group.customer_name);
        if (!groupsByCustomer.has(customerId)) groupsByCustomer.set(customerId, []);
        groupsByCustomer.get(customerId).push(group);
      }
      for (const [customerId, groups] of groupsByCustomer.entries()) {
        let after = _aioRound2(balByCust.get(customerId) || 0);
        const ordered = [...groups].sort((a, b) =>
          String(a.date || '').localeCompare(String(b.date || '')) ||
          ((a.numero_recibo ?? 0) - (b.numero_recibo ?? 0)) || a.key.localeCompare(b.key)
        );
        for (let index = ordered.length - 1; index >= 0; index -= 1) {
          const group = ordered[index];
          const before = _aioRound2(after + group.amount);
          groupCustomerBalances.set(group.key, { before, after });
          after = before;
        }
      }
      for (const group of validation.receiptGroups.values()) {
        const allocationBySale = new Map();
        for (const row of group.rows) {
          const sale = findSaleForRec.get(_aioIntOrNull(row.old_id_factura));
          if (!sale) throw new Error(`Recibo ${group.numero_recibo || row.old_id_pago_detalle}: la factura importada no existe`);
          const detailBalance = receiptBalances.get(String(row.old_id_pago_detalle)) || { before: 0, after: 0 };
          const allocation = allocationBySale.get(sale.id) || {
            saleId: sale.id, customerId: sale.customer_id, amount: 0,
            before: detailBalance.before, after: detailBalance.after, rows: [],
          };
          allocation.amount = _aioRound2(allocation.amount + row.amount);
          allocation.before = Math.max(allocation.before, detailBalance.before);
          allocation.after = Math.min(allocation.after, detailBalance.after);
          allocation.rows.push(row);
          allocationBySale.set(sale.id, allocation);
        }
        const allocations = [...allocationBySale.values()];
        if (!allocations.length) continue;
        if (allocations.some(allocation => allocation.customerId !== allocations[0].customerId)) {
          throw new Error(`Recibo ${group.numero_recibo}: contiene facturas de clientes diferentes`);
        }
        const balances = groupCustomerBalances.get(group.key) || { before: 0, after: 0 };
        const firstDetail = group.rows[0].old_id_pago_detalle;
        const noteParts = [`Recibo #${group.numero_recibo || ''}`, ...group.notes];
        const note = noteParts.filter(Boolean).join(' | ');
        const dt = (group.date || todayStr()) + ' 00:00:00';
        const payment = insPay.run(
          allocations[0].customerId, allocations[0].saleId, group.amount, group.method,
          note, balances.before, balances.after, dt, group.numero_recibo, firstDetail
        );
        const paymentId = Number(payment.lastInsertRowid);
        for (const allocation of allocations) {
          insAllocation.run(paymentId, allocation.saleId, allocation.amount, allocation.before, allocation.after);
          for (const row of allocation.rows) {
            insLegacyDetail.run(row.old_id_pago_detalle, paymentId, allocation.saleId, row.amount, group.method);
          }
        }
        stats.rec_new++;
      }

      // 4f) BALANCE del cliente = suma balance_factura pendiente (BAK manda)
      // credit_due = fecha de vencimiento más antigua (fecha factura + credit_days).
      const setBal = db.prepare(`UPDATE customers SET balance = ?, credit_due = ? WHERE id = ?`);
      for (const [custId, bal] of balByCust.entries()) {
        const b = Math.round(bal * 100) / 100;
        const due = b > 0 ? (dueByCust.get(custId) || null) : null;
        setBal.run(b, due, custId);
      }

      // Las validaciones críticas viven DENTRO de la transacción: cualquier
      // diferencia revierte el reset completo, como promete la interfaz.
      const cxcInTransaction = _aioRound2(db.prepare(`
        SELECT COALESCE(SUM(balance),0) total FROM customers WHERE active=1 AND balance>0
      `).get().total);
      if (Math.abs(cxcInTransaction - validation.targetCxc) >= 0.01) {
        throw new Error(`CxC no cuadra: Velo RD$${cxcInTransaction.toFixed(2)} / CSV RD$${validation.targetCxc.toFixed(2)}`);
      }
      assertForeignKeyIntegrity(db);
    });

    let importError = null;
    try { runAll(); }
    catch (e) { importError = e.message; }
    finally { db.pragma('foreign_keys = ON'); }

    if (importError) {
      return { ok: false, error: 'Import falló (transacción revertida): ' + importError, backup: backupPath };
    }

    // ── 5) Validación de integridad (CxC) ──────────────────────────────
    // Target dinámico: se deriva de los propios CSV, no de una constante.
    // El campo `balance` se repite en cada ítem de una misma factura
    // (identificada por old_id_factura); se toma UNA sola vez por factura
    // y se suman solo las que tienen balance > 0.
    const targetCxc = validation.targetCxc;

    const cxc = db.prepare(`
      SELECT COALESCE(SUM(balance),0) AS cxc_total,
             COUNT(*) AS clientes_con_saldo
      FROM customers WHERE balance > 0`).get();
    const facturasImp = db.prepare(`SELECT COUNT(*) AS n FROM sales WHERE import_source='equiparts_bak'`).get().n;
    const cxcTotal = Math.round((cxc.cxc_total || 0) * 100) / 100;
    const cuadra = Math.abs(cxcTotal - targetCxc) < 0.01;

    try {
      audit(requestUserId || null, 'ALL IN ONE', 'migracion_allinone', 'sistema', null,
        `CxC ${cxcTotal} / ${cxc.clientes_con_saldo} clientes / ${facturasImp} facturas / ${stats.accounting_removed || 0} asientos anteriores eliminados / ${validation.warnings.length} advertencias conciliadas`);
    } catch (_) { /* auditoría no debe tumbar el resultado */ }

    return {
      ok: true,
      backup: backupPath,
      stats,
      cxc: cxcTotal,
      clientes_con_saldo: cxc.clientes_con_saldo,
      facturas: facturasImp,
      target: targetCxc,
      cuadra,
      warnings: validation.warnings,
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ══════════════════════════════════════════════
// IPC — ITEMS DE UNA VENTA (para modal cliente)
// ══════════════════════════════════════════════
ipcMain.handle('customers:getSaleItems', async (_, { saleId }) => {
  try {
    const db = require('./database').getDB();
    return { ok: true, items: db.prepare(
      'SELECT * FROM sale_items WHERE sale_id=? ORDER BY id ASC'
    ).all(saleId) };
  } catch(e) { return { ok: false, items: [], error: e.message }; }
});

// ══════════════════════════════════════════════
// IPC — FACTURAS A CRÉDITO PENDIENTES DE CLIENTE
// ══════════════════════════════════════════════
// Trae TODOS los items de las ventas de un cliente en una sola query.
// Usado por "Buscar por Artículo" en el modal de cliente. Rápido: un solo
// JOIN indexado por customer_id. Devuelve items con su venta asociada.
ipcMain.handle('customers:getItemsForCustomer', async (_, { customerId }) => {
  try {
    const db = require('./database').getDB();
    const rows = db.prepare(`
      SELECT si.sale_id, si.product_id, si.product_code, si.product_name,
             si.qty, si.unit_price, si.subtotal,
             s.created_at, s.total AS sale_total, s.payment_method,
             s.numero_factura, s.numero_factura_fmt, s.ncf, s.notes
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      WHERE s.customer_id = ? AND s.status != 'cancelled'
      ORDER BY s.id DESC
    `).all(customerId);
    return { ok: true, items: rows };
  } catch (e) {
    return { ok: false, items: [], error: e.message };
  }
});

ipcMain.handle('customers:getFacturasPendientes', async (_, { customerId }) => {
  try {
    const db = require('./database').getDB();
    const { getPendingInvoices } = require('./lib/pending-invoices');
    return { ok: true, ...getPendingInvoices(db, customerId) };
  } catch(e) { return { ok: false, facturas: [], error: e.message }; }
});

// ══════════════════════════════════════════════
// IPC — PROVEEDORES
// ══════════════════════════════════════════════
registerSuppliersHandlers({
  _moduleAuthorizedUser,
  audit,
  ipcMain,
  suppliersRepo,
});




// ══════════════════════════════════════════════
// IPC — ORDENES DE COMPRA
// ══════════════════════════════════════════════
ipcMain.handle('purchases:getAll', async (_, params) => {
  try { return { ok: true, data: purchasesRepo.getAll(params || {}) }; }
  catch(e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('purchases:getById', async (_, { id }) => {
  try { return { ok: true, data: purchasesRepo.getById(id) }; }
  catch(e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('purchases:create', async (_, data) => {
  try {
    const reqUser = _moduleAuthorizedUser(data?.userId, 'compras');
    if (!data?.items?.length) return { ok: false, error: 'La orden debe tener al menos un producto' };
    for (const item of data.items) {
      if (!item.product_name?.trim()) return { ok: false, error: 'Todos los items deben tener nombre' };
      if (!item.qty_ordered || item.qty_ordered <= 0) return { ok: false, error: 'La cantidad debe ser mayor a 0' };
      if (item.unit_cost < 0) return { ok: false, error: 'El costo no puede ser negativo' };
    }
    const result = purchasesRepo.create({ ...data, cajero: reqUser.name }); return { ok: true, ...result };
  } catch(e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('purchases:receive', async (_, { id, items, userId, costs }) => {
  try {
    const reqUser = _moduleAuthorizedUser(userId, 'compras');
    const result = purchasesRepo.receive(id, { items, userId, userName: reqUser.name, costs, terminalId: _reqTerminalId() });
    // Contabilidad devengada: valor recibido en ESTA recepción → Déb Inventario
    // (+ITBIS Acreditable proporcional) · Créd Cuentas por Pagar.
    const deltaValue = result.receivedValue || (items || []).reduce((s, it) =>
      s + ((it.qty_received > 0 ? it.qty_received : 0) * (it.unit_cost || 0)), 0);
    const taxableBase = result.baseValue || deltaValue;
    _acctHook(() => {
      const po = purchasesRepo.getById(id);
      const deltaTax = (po && po.tax_amt > 0 && po.subtotal > 0)
        ? (taxableBase / po.subtotal) * po.tax_amt : 0;
      const seq = (db.prepare("SELECT COUNT(*) c FROM accounting_entries WHERE source_module='compra' AND source_id=?").get(id)?.c || 0) + 1;
      accountingRepo.generatePurchaseEntry({ poId: id, deltaValue, deltaTax, receiveSeq: seq, userId });
    });
    return { ok: true, ...result };
  } catch(e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('purchases:cancel', async (_, { id, userId }) => {
  try {
    const reqUser = _moduleAuthorizedUser(userId, 'compras');
    purchasesRepo.cancel(id, userId, reqUser.name);
    return { ok: true };
  }
  catch(e) { return { ok: false, error: e.message }; }
});

function _techPurchasesUser(requestUserId) {
  const active = require('./src/verticals').getActiveVertical();
  if (active.id !== 'tech') throw new Error('Esta función solo está disponible en VELO TECH POS');
  return _moduleAuthorizedUser(requestUserId, 'compras');
}

ipcMain.handle('techPrivatePurchases:list', async (_, data = {}) => {
  try { _techPurchasesUser(data.requestUserId); return { ok:true,data:techPrivatePurchasesRepo.list(data) }; }
  catch (e) { return { ok:false,error:e.message }; }
});
ipcMain.handle('techPrivatePurchases:getById', async (_, data = {}) => {
  try { _techPurchasesUser(data.requestUserId); return { ok:true,data:techPrivatePurchasesRepo.getById(data.id) }; }
  catch (e) { return { ok:false,error:e.message }; }
});
ipcMain.handle('techPrivatePurchases:create', async (_, data = {}) => {
  try {
    const reqUser = _techPurchasesUser(data.requestUserId);
    const result = techPrivatePurchasesRepo.create(data.data || {}, reqUser, cashRepo.getOpen(_reqTerminalId()), { terminalId:_reqTerminalId() });
    return { ok:true,...result };
  } catch (e) { return { ok:false,error:e.message }; }
});
ipcMain.handle('techPrivatePurchases:getConfig', async (_, data = {}) => {
  try {
    const reqUser = _techPurchasesUser(data.requestUserId);
    return { ok:true,data:{
      terms:String(settingsRepo.get('tech_private_purchase_terms') || ''),
      default_warranty_days:Number(settingsRepo.get('service_default_warranty_days')) || 30,
      descriptions:techDescriptionTemplatesRepo.list(),
      can_manage:['admin','superadmin'].includes(reqUser.role),
    }};
  } catch (e) { return { ok:false,error:e.message }; }
});
ipcMain.handle('techPrivatePurchases:saveConfig', async (_, data = {}) => {
  try {
    const reqUser = _techPurchasesUser(data.requestUserId);
    if (!['admin','superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede cambiar estos términos');
    const terms = String(data.terms || '').trim();
    if (terms.length < 80) throw new Error('Los términos deben explicar claramente la compra y la procedencia del equipo');
    settingsRepo.set('tech_private_purchase_terms', terms.slice(0,10000));
    settingsRepo.set('service_default_warranty_days', String(Math.max(0,Math.min(3650,Number(data.default_warranty_days)||0))));
    audit(reqUser.id,reqUser.name,'tech_terminos_actualizados','settings',0,'Términos de compra y garantía predeterminada');
    return { ok:true };
  } catch (e) { return { ok:false,error:e.message }; }
});
registerTechDescriptionsHandlers({
  _inventoryAuthorizedUser,
  audit,
  ipcMain,
  techDescriptionTemplatesRepo,
  getActiveVertical: () => require('./src/verticals').getActiveVertical(),
});






// ══════════════════════════════════════════════
// IPC — SUCURSALES
// ══════════════════════════════════════════════
registerBranchesHandlers({
  _moduleAuthorizedUser,
  audit,
  authRepo,
  branchesRepo,
  ipcMain,
});




// ══════════════════════════════════════════════
// IPC — VEHÍCULOS
// ══════════════════════════════════════════════
registerVehiclesHandlers({
  _moduleAuthorizedUser,
  audit,
  getFuelPricesCached,
  ipcMain,
  vehiclesRepo,
});





// ══════════════════════════════════════════════
// IPC — MANTENIMIENTO
// ══════════════════════════════════════════════
ipcMain.handle('maintenance:getTypes', async () => {
  try { return { ok:true, data: maintenanceRepo.getTypes() }; } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('maintenance:getByVehicle', async (_, { vehicleId }) => {
  try { return { ok:true, data: maintenanceRepo.getByVehicle(vehicleId) }; } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('maintenance:getPending', async () => {
  try { return { ok:true, data: maintenanceRepo.getPending() }; } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('maintenance:create', async (_, { data, requestUserId }) => {
  try {
    const u = _moduleAuthorizedUser(requestUserId, 'mantenimiento');
    data.user_id = requestUserId;
    const id = maintenanceRepo.create(data);
    // Actualizar odómetro del vehículo si viene
    if (data.odometer_at) {
      const v = vehiclesRepo.getById(data.vehicle_id);
      if (v && data.odometer_at > v.odometer) {
        vehiclesRepo.update(data.vehicle_id, { ...v, odometer: data.odometer_at });
      }
    }

    // ── Gasto automático (módulo Gastos activo y costo > 0) ──────────────────
    // El mantenimiento es un gasto operativo real: se registra en Gastos y la
    // contabilidad lo devenga (Déb 6110 Mantenimiento · Créd 2101 CxP). Si el
    // usuario indicó cómo lo pagó, se salda de inmediato (Déb CxP · Créd Caja/Banco).
    let expenseId = null, expenseWarning = null;
    const cost = parseFloat(data.cost) || 0;
    if (cost > 0 && settingsRepo.get('module_gastos') === '1') {
      try {
        const v = vehiclesRepo.getById(data.vehicle_id);
        const vName = v ? `${v.brand} ${v.model}${v.plate ? ' (' + v.plate + ')' : ''}` : `vehículo #${data.vehicle_id}`;
        const catId = expensesRepo.ensureCategory('Mantenimiento de vehículos', 'Operación');
        const method = data.payment_method || 'credito';   // 'credito' = queda por pagar
        expenseId = expensesRepo.create({
          type: 'gasto', category_id: catId,
          description: `Mantenimiento: ${data.type} — ${vName}`,
          amount: cost, total: cost,
          payment_method: method,
          payment_source: 'pendiente',
          issue_date: data.date_done || undefined,
          notes: (data.workshop ? `Taller: ${data.workshop}. ` : '') + 'Generado desde Vehículos → Mantenimiento',
          user_id: requestUserId, status: 'pendiente_pago',
        });
        maintenanceRepo.setExpense(id, expenseId);
        audit(requestUserId, u.name, 'gasto_creado', 'expenses', expenseId, `Mantenimiento ${data.type} — ${vName}`);

        // Pago inmediato si el usuario indicó un método real (no crédito).
        // Efectivo: sale de la caja abierta; sin caja abierta, de caja chica.
        // Transferencia/tarjeta/cheque: banco.
        let autoPay = null;
        if (data.pay_now === true && method !== 'credito') {
          const session = method === 'efectivo' ? cashRepo.getOpen(_reqTerminalId()) : null;
          const paySource = method === 'efectivo' ? (session ? 'caja' : 'caja_chica') : 'banco';
          try {
            autoPay = expensesRepo.pay({
              expenseId, amount: cost, payment_method: method, payment_source: paySource,
              cash_session_id: session ? session.id : null,
              userId: requestUserId, userName: u.name,
            });
          } catch (e) { expenseWarning = e.message; }
        }
        _acctHook(() => {
          accountingRepo.generateExpenseAccrualEntry({ expenseId, userId: requestUserId });
          if (autoPay?.paymentId) accountingRepo.generateExpensePaymentEntry({ paymentId: autoPay.paymentId, userId: requestUserId });
        });
      } catch (e) { expenseWarning = e.message; }
    }
    return { ok:true, id, expenseId, expenseWarning };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('maintenance:delete', async (_, { id, requestUserId }) => {
  try {
    const u = _moduleAuthorizedUser(requestUserId, 'mantenimiento');
    // Si el mantenimiento generó un gasto, se anula (devuelve el dinero a caja si
    // aplicó) y se reversan sus asientos — así lo contable no queda descuadrado.
    const m = maintenanceRepo.getById(id);
    if (m?.expense_id) {
      try {
        expensesRepo.cancel(m.expense_id, requestUserId, u.name, 'Mantenimiento de vehículo eliminado');
        _acctHook(() => {
          const motivo = 'Mantenimiento de vehículo eliminado';
          accountingRepo.reverseSourceEntries('gasto',      m.expense_id, requestUserId, motivo);
          accountingRepo.reverseSourceEntries('gasto_dev',  m.expense_id, requestUserId, motivo);
          accountingRepo.reverseSourceEntries('gasto_pago', m.expense_id, requestUserId, motivo);
        });
      } catch (e) {
        // 'Ya está anulado' no debe impedir borrar el registro de mantenimiento
        if (!/anulado/i.test(e.message)) return { ok:false, error:`No se pudo anular el gasto vinculado: ${e.message}` };
      }
    }
    maintenanceRepo.delete(id);
    return { ok:true };
  } catch(e) { return { ok:false, error:e.message }; }
});

// ══════════════════════════════════════════════
// IPC — ENVÍOS
// ══════════════════════════════════════════════
ipcMain.handle('deliveries:getAll', async (_, filters) => {
  try { return { ok:true, data: deliveriesRepo.getAll(filters||{}) }; } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('deliveries:getSummary', async () => {
  try { return { ok:true, data: deliveriesRepo.getSummary() }; } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('deliveries:create', async (_, { data, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u) return { ok:false, error:'Sin sesión' };
    data.user_id = requestUserId;
    // Calcular combustible si tiene vehículo y distancia.
    // Fuente única: precio real de Presto (caché 6h). Así lo que se GUARDA en el
    // envío coincide con lo que el usuario vio en el modal (que ya usa precio live).
    if (data.vehicle_id && data.distance_km) {
      const fuelPrices = (await getFuelPricesCached()).data;
      const calc = vehiclesRepo.calcFuelCost(data.vehicle_id, data.distance_km, fuelPrices);
      if (calc) { data.fuel_used = calc.gallons; data.fuel_cost = calc.cost; }
    }
    const id = deliveriesRepo.create(data);
    audit(requestUserId, u.name, 'envio_creado', 'deliveries', id, data.dest_address);
    return { ok:true, id, fuel_cost: data.fuel_cost };
  } catch(e) { return { ok:false, error:e.message }; }
});
// Edición de un envío existente. Solo mientras está vivo (pendiente/en camino):
// un envío entregado o cancelado es un registro histórico. La tarifa queda
// bloqueada si ya generó gasto (cambiarla descuadraría Gastos/contabilidad).
ipcMain.handle('deliveries:update', async (_, { id, data, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u) return { ok:false, error:'Sin sesión' };
    const delivery = deliveriesRepo.getById(id);
    if (!delivery) return { ok:false, error:'Envío no encontrado' };
    if (!['pendiente','en_camino'].includes(delivery.status)) {
      return { ok:false, error:'Solo se pueden editar envíos pendientes o en camino' };
    }
    if (delivery.expense_id && data?.delivery_fee !== undefined
        && Math.abs((Number(data.delivery_fee) || 0) - (delivery.delivery_fee || 0)) >= 0.005) {
      return { ok:false, error:'La tarifa no se puede cambiar: este envío ya generó un gasto' };
    }
    deliveriesRepo.update(id, data || {});
    audit(requestUserId, u.name, 'envio_editado', 'deliveries', id, String(data?.dest_address || delivery.dest_address || ''));
    return { ok:true };
  } catch(e) { return { ok:false, error:e.message }; }
});

ipcMain.handle('deliveries:updateStatus', async (_, { id, status, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u) return { ok:false, error:'Sin sesión' };
    const delivery = deliveriesRepo.getById(id);
    if (!delivery) return { ok:false, error:'Envío no encontrado' };
    deliveriesRepo.updateStatus(id, status, requestUserId);
    audit(requestUserId, u.name, `envio_${status}`, 'deliveries', id, '');

    // ── Gasto automático del envío (módulo Gastos activo) ────────────────────
    // Expreso/parada: la tarifa se le paga al expreso al despachar → gasto de
    //   Mensajería al pasar a "en_camino".
    // Vehículo propio: el costo real es el combustible estimado del viaje →
    //   gasto de Combustible al confirmar la entrega. (La tarifa cobrada al
    //   cliente es un INGRESO, no un gasto — el código viejo la registraba mal.)
    // Se crean como "por pagar" (devengo Déb gasto · Créd CxP): reflejan la
    // obligación sin sacar dinero de caja que nadie contó. Se pagan desde Gastos.
    let expenseId = null, expenseWarning = null;
    const esExpreso = delivery.delivery_type === 'expreso' || !!delivery.carrier_name;
    if (settingsRepo.get('module_gastos') === '1' && !delivery.expense_id) {
      let catId = null, desc = '', amount = 0;
      if (esExpreso && status === 'en_camino' && (delivery.delivery_fee || 0) > 0) {
        catId  = expensesRepo.ensureCategory('Mensajería', 'Operación');
        desc   = `Envío #${id} vía ${delivery.carrier_name || 'expreso'} → ${delivery.dest_address}`;
        amount = delivery.delivery_fee;
      } else if (!esExpreso && status === 'entregado' && (delivery.fuel_cost || 0) > 0) {
        catId  = expensesRepo.ensureCategory('Combustible', 'Operación');
        desc   = `Combustible envío #${id} → ${delivery.dest_address}` +
                 (delivery.distance_km ? ` (${delivery.distance_km.toFixed(1)} km)` : '');
        amount = delivery.fuel_cost;
      }
      if (catId && amount > 0) {
        try {
          expenseId = expensesRepo.create({
            type: 'gasto', category_id: catId, description: desc,
            amount, total: amount,
            payment_method: 'credito', payment_source: 'pendiente',
            notes: (delivery.carrier_tracking ? `Rastreo: ${delivery.carrier_tracking}. ` : '') +
                   'Generado automáticamente desde Envíos',
            user_id: requestUserId, status: 'pendiente_pago',
          });
          deliveriesRepo.setExpense(id, expenseId);
          audit(requestUserId, u.name, 'gasto_creado', 'expenses', expenseId, desc);
          _acctHook(() => accountingRepo.generateExpenseAccrualEntry({ expenseId, userId: requestUserId }));
        } catch (e) { expenseWarning = e.message; }
      }
    }

    // Cancelación de un envío que ya generó gasto → anular el gasto y reversar
    if (status === 'cancelado' && delivery.expense_id) {
      try {
        expensesRepo.cancel(delivery.expense_id, requestUserId, u.name, `Envío #${id} cancelado`);
        _acctHook(() => {
          const motivo = `Envío #${id} cancelado`;
          accountingRepo.reverseSourceEntries('gasto',      delivery.expense_id, requestUserId, motivo);
          accountingRepo.reverseSourceEntries('gasto_dev',  delivery.expense_id, requestUserId, motivo);
          accountingRepo.reverseSourceEntries('gasto_pago', delivery.expense_id, requestUserId, motivo);
        });
      } catch (e) { if (!/anulado/i.test(e.message)) expenseWarning = e.message; }
    }

    return { ok:true, expenseId, expenseWarning };
  } catch(e) { return { ok:false, error:e.message }; }
});

// Geocoding + distancia por carretera.
// DEBE correr en el proceso main: el CSP del renderer (connect-src 'self')
// bloquea todo fetch externo, por eso desde envios.js daba "Failed to fetch".
// Aquí usamos net.fetch (Electron), que no está sujeto al CSP.
ipcMain.handle('deliveries:geocode', async (_, { address, originLat, originLng } = {}) => {
  try {
    if (!address || !String(address).trim()) return { ok: false, error: 'Ingresa una dirección primero' };
    const { net } = require('electron');
    const q = encodeURIComponent(String(address).trim() + ', República Dominicana');

    // 1) Geocoding con Nominatim (OpenStreetMap). Requiere User-Agent identificable.
    const geoRes = await net.fetch(
      `https://nominatim.openstreetmap.org/search?q=${q}&format=json&limit=1`,
      { headers: { 'User-Agent': 'VeloPOS/1.10 (soporte@velopos.do)' }, signal: AbortSignal.timeout(10000) }
    );
    if (!geoRes.ok) return { ok: false, error: `Servicio de mapas no disponible (${geoRes.status})` };
    const geo = await geoRes.json();
    if (!Array.isArray(geo) || geo.length === 0) {
      return { ok: false, error: 'Dirección no encontrada. Intenta ser más específico.' };
    }
    const lat = parseFloat(geo[0].lat), lng = parseFloat(geo[0].lon);
    const display_name = geo[0].display_name || String(address);

    // 2) Distancia por carretera con OSRM. Origen configurable (default: Santiago).
    const oLat = Number.isFinite(originLat) ? originLat : 19.2207;
    const oLng = Number.isFinite(originLng) ? originLng : -70.5291;
    let distance_km = null;
    try {
      const osrmRes = await net.fetch(
        `https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${lng},${lat}?overview=false`,
        { signal: AbortSignal.timeout(10000) }
      );
      if (osrmRes.ok) {
        const osrm = await osrmRes.json();
        if (osrm && osrm.routes && osrm.routes[0]) {
          distance_km = Math.round((osrm.routes[0].distance / 1000) * 10) / 10;
        }
      }
    } catch {}

    return { ok: true, lat, lng, display_name, distance_km };
  } catch (e) {
    return { ok: false, error: 'No se pudo conectar al servicio de mapas: ' + e.message };
  }
});

// Geocodificación inversa: coordenadas del pin → dirección legible.
ipcMain.handle('deliveries:reverseGeocode', async (_, { lat, lng } = {}) => {
  try {
    const la = Number(lat), ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return { ok: false, error: 'Coordenadas inválidas' };
    const { net } = require('electron');
    const res = await net.fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${la}&lon=${ln}&format=json&zoom=18`,
      { headers: { 'User-Agent': 'VeloPOS/1.16 (soporte@velopos.do)' }, signal: AbortSignal.timeout(10000) }
    );
    if (!res.ok) return { ok: false, error: `Servicio de mapas no disponible (${res.status})` };
    const j = await res.json();
    return { ok: true, address: j.display_name || `${la.toFixed(5)}, ${ln.toFixed(5)}`, lat: la, lng: ln };
  } catch (e) { return { ok: false, error: 'No se pudo obtener la dirección: ' + e.message }; }
});

// Ruta por carretera entre dos coordenadas (origen negocio → pin). OSRM.
ipcMain.handle('deliveries:route', async (_, { originLat, originLng, destLat, destLng } = {}) => {
  try {
    const oLat = Number.isFinite(Number(originLat)) ? Number(originLat) : 19.2207;
    const oLng = Number.isFinite(Number(originLng)) ? Number(originLng) : -70.5291;
    const dLat = Number(destLat), dLng = Number(destLng);
    if (!Number.isFinite(dLat) || !Number.isFinite(dLng)) return { ok: false, error: 'Destino inválido' };
    const { net } = require('electron');
    const res = await net.fetch(
      `https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=false`,
      { signal: AbortSignal.timeout(10000) }
    );
    if (!res.ok) return { ok: false, error: `Ruteo no disponible (${res.status})` };
    const j = await res.json();
    const r = j && j.routes && j.routes[0];
    return { ok: true,
      distance_km:  r ? Math.round((r.distance / 1000) * 10) / 10 : null,
      duration_min: r ? Math.round(r.duration / 60) : null };
  } catch (e) { return { ok: false, error: 'No se pudo calcular la ruta: ' + e.message }; }
});

// Origen del negocio para medir distancias. Usa coords guardadas; si no, geocodifica
// la dirección del negocio (y la cachea); último recurso: centro de RD.
ipcMain.handle('deliveries:getOrigin', async () => {
  try {
    const latS = settingsRepo.get('delivery_origin_lat');
    const lngS = settingsRepo.get('delivery_origin_lng');
    if (latS && lngS) {
      return { ok: true, lat: parseFloat(latS), lng: parseFloat(lngS),
        label: settingsRepo.get('delivery_origin_label') || settingsRepo.get('biz_addr') || 'Negocio' };
    }
    const addr = settingsRepo.get('biz_addr');
    if (addr && String(addr).trim()) {
      const { net } = require('electron');
      const q = encodeURIComponent(String(addr).trim() + ', República Dominicana');
      const res = await net.fetch(`https://nominatim.openstreetmap.org/search?q=${q}&format=json&limit=1`,
        { headers: { 'User-Agent': 'VeloPOS/1.16 (soporte@velopos.do)' }, signal: AbortSignal.timeout(10000) });
      if (res.ok) {
        const g = await res.json();
        if (Array.isArray(g) && g[0]) {
          const lat = parseFloat(g[0].lat), lng = parseFloat(g[0].lon);
          settingsRepo.set('delivery_origin_lat', String(lat));
          settingsRepo.set('delivery_origin_lng', String(lng));
          settingsRepo.set('delivery_origin_label', String(addr));
          return { ok: true, lat, lng, label: addr };
        }
      }
    }
    return { ok: true, lat: 19.2207, lng: -70.5291, label: 'Centro de RD (ajusta la dirección del negocio)', fallback: true };
  } catch (e) {
    return { ok: true, lat: 19.2207, lng: -70.5291, label: 'Centro de RD', fallback: true };
  }
});

// Geolocalización por IP (aproximada, nivel ciudad/zona). Sin GPS ni API key: sirve
// para CENTRAR el mapa cerca del negocio cuando la geolocalización del navegador
// falla; el usuario ajusta el pin al punto exacto. Corre en main (el CSP bloquea
// fetch externo en el renderer).
ipcMain.handle('deliveries:ipLocate', async () => {
  try {
    const { net } = require('electron');
    const res = await net.fetch('https://ipapi.co/json/', {
      headers: { 'User-Agent': 'VeloPOS/1.16' }, signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { ok: false, error: `Servicio no disponible (${res.status})` };
    const j = await res.json();
    const lat = parseFloat(j.latitude), lng = parseFloat(j.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { ok: false, error: 'No se pudo ubicar por IP' };
    return { ok: true, lat, lng, city: j.city || '', region: j.region || '', approximate: true };
  } catch (e) { return { ok: false, error: 'No se pudo detectar por internet: ' + e.message }; }
});

// Guardar el origen del negocio (pin manual desde el mapa).
ipcMain.handle('deliveries:setOrigin', async (_, { lat, lng, label } = {}) => {
  try {
    const la = Number(lat), ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return { ok: false, error: 'Coordenadas inválidas' };
    settingsRepo.set('delivery_origin_lat', String(la));
    settingsRepo.set('delivery_origin_lng', String(ln));
    if (label) settingsRepo.set('delivery_origin_label', String(label));
    return { ok: true, lat: la, lng: ln };
  } catch (e) { return { ok: false, error: e.message }; }
});

// ══════════════════════════════════════════════
// IPC — CONDUCE / NOTA DE ENTREGA
// ──────────────────────────────────────────────
// Documento de entrega. NO fiscal (sin NCF/ITBIS/CxC) y NO mueve inventario.
// Permisos: crear/ver por cualquier sesión; anular solo admin/superadmin.
// Toda acción sensible se audita con estado anterior → nuevo.
// ══════════════════════════════════════════════
ipcMain.handle('conduce:getAll', async (_, filters = {}) => {
  try { return { ok: true, data: conduceRepo.getAll(filters || {}) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('conduce:getById', async (_, { id }) => {
  try { return { ok: true, data: conduceRepo.getById(id) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('conduce:generateNumber', async () => {
  try { return { ok: true, number: conduceRepo.generateNumber() }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('conduce:create', async (_, { header = {}, items = [], charges = [], requestUserId } = {}) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u) return { ok: false, error: 'Sin sesión' };
    if (!Array.isArray(items) || items.length === 0) return { ok: false, error: 'El conduce debe tener al menos un producto' };
    const id = conduceRepo.create({ header, items, charges, userId: requestUserId });
    const dn = conduceRepo.getById(id);
    audit(requestUserId, u.name, 'conduce_creado', 'delivery_notes', id,
      `${dn.number} · ${dn.customer_name} · ${items.length} líneas`);
    return { ok: true, id, data: dn };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('conduce:update', async (_, { id, header = {}, items = null, charges = null, requestUserId } = {}) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u) return { ok: false, error: 'Sin sesión' };
    const dn = conduceRepo.update(id, { header, items, charges });
    audit(requestUserId, u.name, 'conduce_editado', 'delivery_notes', id, dn.number);
    return { ok: true, data: dn };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('conduce:setStatus', async (_, { id, status, data = {}, requestUserId } = {}) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u) return { ok: false, error: 'Sin sesión' };
    const prev = conduceRepo.getById(id);
    if (!prev) return { ok: false, error: 'Conduce no encontrado' };
    const dn = conduceRepo.setStatus(id, status, { ...data, userId: requestUserId });
    audit(requestUserId, u.name, `conduce_${status}`, 'delivery_notes', id,
      `${dn.number}: ${prev.status} → ${status}`);
    return { ok: true, data: dn };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('conduce:cancel', async (_, { id, reason, requestUserId } = {}) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin', 'superadmin'].includes(u.role)) {
      return { ok: false, error: 'Solo admin puede anular un conduce' };
    }
    const prev = conduceRepo.getById(id);
    if (!prev) return { ok: false, error: 'Conduce no encontrado' };
    const dn = conduceRepo.cancel(id, { userId: requestUserId, reason });
    audit(requestUserId, u.name, 'conduce_anulado', 'delivery_notes', id,
      `${dn.number}: ${prev.status} → anulado · Motivo: ${(reason || '').trim()}`);
    return { ok: true, data: dn };
  } catch (e) { return { ok: false, error: e.message }; }
});
// Vista previa de lo facturable (por línea) — para la UI de facturación parcial.
ipcMain.handle('conduce:invoiceable', async (_, { id } = {}) => {
  try { return { ok: true, data: conduceRepo.invoiceableLines(id) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
// Facturar desde conduce: crea la factura (descuenta stock 1 vez) + enlaza.
ipcMain.handle('conduce:invoice', async (_, { id, lines = null, payment = {}, priceMode = 'retail', sessionId = null, requestUserId } = {}) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u) return { ok: false, error: 'Sin sesión' };
    // Caja abierta para la factura (igual que una venta normal)
    const session = cashRepo.getOpen ? cashRepo.getOpen(_reqTerminalId()) : (sessionId ? { id: sessionId } : null);
    const res = conduceRepo.invoiceFromConduce({
      conduceId: id, lines, payment, priceMode,
      session, user: { id: u.id, name: u.name },
    });
    _acctHook(() => accountingRepo.generateSaleEntry({
      saleId: res.saleId,
      userId: requestUserId,
    }));
    audit(requestUserId, u.name, 'conduce_facturado', 'delivery_notes', id,
      `${res.conduce.number} → ${res.documentNumberFmt || 'factura #' + res.saleId} · Total: ${res.total}`);
    return { ok: true, ...res };
  } catch (e) { return { ok: false, error: e.message }; }
});
// Reportes de conduce (agregaciones de solo lectura).
ipcMain.handle('conduce:reports', async (_, filters = {}) => {
  try { return { ok: true, data: conduceRepo.reports(filters || {}) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
// Generar un conduce a partir de una cotización o factura existente.
ipcMain.handle('conduce:fromSale', async (_, { saleId, requestUserId } = {}) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u) return { ok: false, error: 'Sin sesión' };
    const dn = conduceRepo.createFromSale(saleId, { userId: requestUserId });
    audit(requestUserId, u.name, 'conduce_desde_venta', 'delivery_notes', dn.id,
      `${dn.number} desde ${dn.source_type} #${saleId}`);
    return { ok: true, data: dn };
  } catch (e) { return { ok: false, error: e.message }; }
});

// ══════════════════════════════════════════════
// IPC — NCF AVANZADO
// ══════════════════════════════════════════════
ipcMain.handle('ncf:getSequences', async () => {
  try { return { ok:true, data: ncfRepo.getSequences() }; } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('ncf:createSequence', async (_, { data, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Sin permisos' };
    const id = ncfRepo.createSequence(data);
    audit(requestUserId, u.name, 'ncf_secuencia_creada', 'ncf_sequences', id, `${data.type}: ${data.from_num}-${data.to_num}`);
    return { ok:true, id };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('ncf:updateSequence', async (_, { id, data, reason, requestUserId } = {}) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || u.role !== 'superadmin') return { ok:false, error:'Solo un superadministrador puede corregir una secuencia fiscal' };
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 10) return { ok:false, error:'Explica el motivo de la corrección (mínimo 10 caracteres)' };
    const before = ncfRepo.getSequenceUsage(Number(id));
    const backupDir = path.join(currentDataDir(), 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(backupDir, `velo_before_ncf_sequence_${stamp}.db`);
    await db.backup(backupPath);
    const result = ncfRepo.updateSequence({ id: Number(id), ...(data || {}) });
    audit(requestUserId, u.name, 'ncf_secuencia_corregida', 'ncf_sequences', Number(id),
      `${cleanReason} | antes=${JSON.stringify(before.sequence)} | después=${JSON.stringify(result.sequence)} | backup=${path.basename(backupPath)}`);
    return { ok:true, data:result, backup:backupPath };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('ncf:previewMalformedRecovery', async (_, { id, requestUserId } = {}) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || u.role !== 'superadmin') {
      return { ok:false, error:'Solo un superadministrador puede revisar una recuperación fiscal' };
    }
    return { ok:true, data:ncfRepo.previewMalformedRecovery(Number(id)) };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('ncf:recoverMalformedDocuments', async (_, {
  id, previewToken, reason, confirmation, requestUserId,
} = {}) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || u.role !== 'superadmin') {
      return { ok:false, error:'Solo un superadministrador puede ejecutar una recuperación fiscal' };
    }
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 10) {
      return { ok:false, error:'Explica el motivo de la recuperación (mínimo 10 caracteres)' };
    }
    const preview = ncfRepo.previewMalformedRecovery(Number(id));
    const requiredConfirmation = `RECUPERAR ${preview.recoverable_count}`;
    if (String(confirmation || '').trim().toUpperCase() !== requiredConfirmation) {
      return { ok:false, error:`Escribe ${requiredConfirmation} para confirmar la recuperación` };
    }
    if (!preview.can_recover) {
      return { ok:false, error:'La recuperación tiene conflictos y no puede ejecutarse automáticamente' };
    }
    const backupDir = path.join(currentDataDir(), 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(backupDir, `velo_before_ncf_document_recovery_${stamp}.db`);
    await db.backup(backupPath);
    const result = ncfRepo.recoverMalformedDocuments({
      id: Number(id), preview_token: previewToken, reason: cleanReason,
    });
    audit(requestUserId, u.name, 'ncf_documentos_malformados_recuperados',
      'ncf_sequences', Number(id),
      `${cleanReason} | recuperados=${result.recovered} | referencias=${result.references} | próximo=${result.next_ncf || 'rango agotado'} | backup=${path.basename(backupPath)}`);
    result.rows.forEach(row => {
      audit(requestUserId, u.name, 'ncf_factura_recuperada', 'sales', Number(row.sale_id),
        `${row.old_ncf} → ${row.corrected_ncf} | ${cleanReason}`);
    });
    return { ok:true, data:result, backup:backupPath };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('ncf:removeSequence', async (_, { id, reason, requestUserId } = {}) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || u.role !== 'superadmin') return { ok:false, error:'Solo un superadministrador puede retirar una secuencia fiscal' };
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 10) return { ok:false, error:'Explica el motivo del retiro (mínimo 10 caracteres)' };
    const before = ncfRepo.getSequenceUsage(Number(id));
    const backupDir = path.join(currentDataDir(), 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(backupDir, `velo_before_ncf_sequence_${stamp}.db`);
    await db.backup(backupPath);
    const result = ncfRepo.removeSequence(Number(id));
    audit(requestUserId, u.name,
      result.deleted ? 'ncf_secuencia_eliminada_sin_uso' : 'ncf_secuencia_desactivada',
      'ncf_sequences', Number(id),
      `${cleanReason} | emitidos=${before.issuedCount} | rango=${before.sequence.type} ${before.sequence.from_num}-${before.sequence.to_num} | backup=${path.basename(backupPath)}`);
    return { ok:true, data:result, backup:backupPath };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('ncf:getAlerts', async () => {
  try { return { ok:true, data: ncfRepo.getAlerts() }; } catch(e) { return { ok:false, error:e.message }; }
});
// Log de comprobantes — base de los reportes 607 (emitidos) y 608 (anulados).
ipcMain.handle('ncf:getLog', async (_, { from, to, status, type, requestUserId } = {}) => {
  try {
    _moduleAuthorizedUser(requestUserId, 'reportes');
    return { ok:true, data: ncfRepo.getLog({ from, to, status, type }) };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('ncf:getPrintableSales', async (_, { from, to, requestUserId } = {}) => {
  try {
    _moduleAuthorizedUser(requestUserId, 'reportes');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
      throw new Error('Selecciona un período válido para las copias.');
    }
    return { ok: true, data: ncfRepo.getLog({ from, to, status: 'emitido', copies: true }) };
  } catch (error) { return { ok: false, error: error.message }; }
});
ipcMain.handle('ncf:getVoided', async (_, { from, to, requestUserId } = {}) => {
  try {
    _moduleAuthorizedUser(requestUserId, 'reportes');
    return { ok:true, data: ncfRepo.getVoided({ from, to }) };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('ncf:validateRnc', async (_, { rnc }) => {
  try {
    const clean = (rnc || '').replace(/[-\s]/g, '').trim();
    if (clean.length < 9) return { ok:false, error:'RNC debe tener al menos 9 dígitos' };
    if (clean.length > 11) return { ok:false, error:'RNC no puede tener más de 11 dígitos' };

    const { net } = require('electron');

    // ── API principal: rnc.megaplus.com.do ─────────────────────────────
    // API JSON real que consulta directamente la DGII
    // Devuelve 404 cuando el RNC no existe — no hay falsos positivos
    try {
      const url = 'https://rnc.megaplus.com.do/api/consulta?rnc=' + clean;
      const r = await net.fetch(url, {
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'VeloPOS/1.5.5',
        }
      });

      const data = await r.json();

      // HTTP 200 — RNC encontrado y válido
      if (r.ok && data && !data.error) {
        return {
          ok: true,
          rnc:      data.cedula_rnc      || clean,
          nombre:   data.nombre_razon_social || data.nombre_comercial || 'Sin nombre',
          comercial: data.nombre_comercial || '',
          estado:   data.estado          || 'ACTIVO',
          categoria: data.actividad_economica || '',
          regimen:  data.regimen_de_pagos || '',
          electronico: data.facturador_electronico || 'NO',
          fuente:   'DGII vía rnc.megaplus.com.do',
        };
      }

      // HTTP 404 — RNC no inscrito en la DGII
      if (r.status === 404) {
        return { ok:false, error:'RNC ' + clean + ' no se encuentra inscrito como contribuyente en la DGII' };
      }

      // HTTP 400 — formato inválido
      if (r.status === 400) {
        return { ok:false, error:'Formato de RNC inválido. Debe tener 9 o 11 dígitos.' };
      }

      // Otro error de servidor
      return { ok:false, error:'Error del servidor DGII (código ' + r.status + '). Intenta de nuevo.' };

    } catch(e1) {
      console.warn('[RNC] megaplus.com.do error:', e1.message);
      // Fallback: api.rncrd.com si megaplus falla
      try {
        const r2 = await net.fetch('https://api.rncrd.com/api/rnc/' + clean, {
          headers: { 'Accept': 'application/json', 'User-Agent': 'VeloPOS/1.5.5' }
        });
        if (r2.ok) {
          const d2 = await r2.json();
          if (d2 && d2.nombre) {
            return { ok:true, rnc: clean, nombre: d2.nombre, estado: d2.estado||'ACTIVO', fuente: 'api.rncrd.com' };
          }
        }
        return { ok:false, error:'RNC no encontrado en la DGII' };
      } catch(e2) {
        return { ok:false, error:'Sin conexión a internet. Verifica tu red e intenta de nuevo.' };
      }
    }
  } catch(e) {
    return { ok:false, error:'Error inesperado: ' + e.message };
  }
});

// ══════════════════════════════════════════════
// IPC — MÓDULO GASTOS Y CUENTAS POR PAGAR
// ══════════════════════════════════════════════

// ── Configuración ─────────────────────────────
ipcMain.handle('expenses:getConfig', async (_, { requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Sin permisos' };
    return { ok:true, config: expensesRepo.getConfig() };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('expenses:setConfig', async (_, { key, value, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Sin permisos' };
    expensesRepo.setConfig(key, value);
    return { ok:true };
  } catch(e) { return { ok:false, error:e.message }; }
});

// ── Categorías ────────────────────────────────
ipcMain.handle('expenses:getCategories', async () => {
  try { return { ok:true, data: expensesRepo.getCategories() }; }
  catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('expenses:createCategory', async (_, data) => {
  try {
    const u = authRepo.findById(data.requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Sin permisos' };
    const id = expensesRepo.createCategory(data);
    audit(data.requestUserId, u.name, 'categoria_gasto_creada', 'expense_categories', id, data.name);
    return { ok:true, id };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('expenses:updateCategory', async (_, { id, requestUserId, ...data }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Sin permisos' };
    expensesRepo.updateCategory(id, data);
    return { ok:true };
  } catch(e) { return { ok:false, error:e.message }; }
});

// ── Gastos ────────────────────────────────────
ipcMain.handle('expenses:getAll', async (_, filters) => {
  try { return { ok:true, data: expensesRepo.getAll(filters||{}) }; }
  catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('expenses:getById', async (_, { id }) => {
  try { return { ok:true, data: expensesRepo.getById(id) }; }
  catch(e) { return { ok:false, error:e.message }; }
});
// Recibos de egreso de una sesión de caja: pagos de gastos con su efectivo.
ipcMain.handle('expenses:getCashReceipts', async (_, { sessionId, requestUserId } = {}) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin', 'superadmin'].includes(u.role)) {
      return { ok:false, error:'Solo el administrador puede ver los recibos de egreso' };
    }
    return { ok:true, data: expensesRepo.getCashPaymentsBySession(sessionId) };
  } catch(e) { return { ok:false, error:e.message }; }
});
// Historial de recibos de egreso por fechas (todas las sesiones y cuentas).
ipcMain.handle('expenses:searchReceipts', async (_, options = {}) => {
  try {
    const u = authRepo.findById(options.requestUserId);
    if (!u || !['admin', 'superadmin'].includes(u.role)) {
      return { ok:false, error:'Solo el administrador puede ver los recibos de egreso' };
    }
    return { ok:true, data: expensesRepo.searchPaymentReceipts(options) };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('expenses:getSummary', async (_, filters) => {
  try { return { ok:true, data: expensesRepo.getSummary(filters||{}) }; }
  catch(e) { return { ok:false, error:e.message }; }
});

ipcMain.handle('expenses:create', async (_, { data, requestUserId }) => {
  try {
    const u = _moduleAuthorizedUser(requestUserId, 'gastos');

    const beneficiaryName = String(data.beneficiary_name || '').trim();
    const beneficiaryDocument = String(data.beneficiary_document || '').trim();
    if (beneficiaryName && !beneficiaryDocument) {
      return { ok:false, error:'La cédula o pasaporte del beneficiario externo es obligatorio' };
    }
    if (beneficiaryDocument && !beneficiaryName) {
      return { ok:false, error:'El nombre del beneficiario externo es obligatorio' };
    }
    data.beneficiary_name = beneficiaryName;
    data.beneficiary_document = beneficiaryDocument;
    data.beneficiary_phone = String(data.beneficiary_phone || '').trim();

    // Verificar límite de cajero
    const cfg = expensesRepo.getConfig();
    const cajeroLimit = parseFloat(cfg.cajero_limit || 1500);
    let status = data.status || 'pendiente_pago';
    const _method = data.payment_method || 'efectivo';
    // "Pagar ahora": paga el total al registrar. No aplica a crédito (crédito = CxP).
    const wantPayNow = data.pay_now === true && _method !== 'credito';

    // Recibo de egreso hecho desde Caja: sale del efectivo de la caja abierta en
    // esta terminal o no se registra. Nunca cae a caja chica ni a banco.
    if (data.from_cash_register === true) {
      if (!['admin', 'superadmin'].includes(u.role)) {
        return { ok:false, error:'Solo el administrador puede hacer recibos de egreso' };
      }
      const session = cashRepo.getOpen(_reqTerminalId());
      if (!session || Number(session.id) !== Number(data.cash_session_id)) {
        return { ok:false, error:'La caja de esta terminal ya no está abierta. Actualiza la pantalla de Caja.' };
      }
      if (_method !== 'efectivo' || !wantPayNow) {
        return { ok:false, error:'El recibo de egreso de Caja se paga en efectivo al momento' };
      }
    }
    delete data.from_cash_register;

    if (u.role === 'cajero') {
      // Cajero solo puede registrar desde caja abierta
      const session = cashRepo.getOpen(_reqTerminalId());
      if (!session) return { ok:false, error:'Debes tener una caja abierta para registrar gastos' };
      data.cash_session_id = session.id;
      data.payment_source = 'caja';
      if ((data.total || data.amount || 0) > cajeroLimit) {
        status = 'pendiente_aprobacion';
        data.payment_source = 'pendiente';
      }
    }

    data.status = status;
    data.user_id = requestUserId;
    const id = expensesRepo.create(data);
    audit(requestUserId, u.name, 'gasto_creado', 'expenses', id, data.description);

    // Si es cajero, pago directo sin aprobación y caja disponible
    let autoPay = null, payWarning = null;
    if (u.role === 'cajero' && status === 'pendiente_pago' && data.payment_source === 'caja') {
      const session = cashRepo.getOpen(_reqTerminalId());
      if (session) {
        autoPay = expensesRepo.pay({
          expenseId: id, amount: data.total || data.amount,
          payment_method: data.payment_method || 'efectivo',
          payment_source: 'caja', cash_session_id: session.id,
          userId: requestUserId, userName: u.name
        });
      }
    }
    // Admin/superadmin con "Pagar ahora": paga el total de inmediato. Efectivo usa la
    // caja si está abierta, si no caja chica (para no fallar con caja cerrada); los
    // demás métodos van por banco. Si el pago falla, el gasto queda como "por pagar".
    else if (['admin', 'superadmin'].includes(u.role) && wantPayNow) {
      const session = _method === 'efectivo' ? cashRepo.getOpen(_reqTerminalId()) : null;
      const paySource = _method === 'efectivo' ? (session ? 'caja' : 'caja_chica') : 'banco';
      try {
        autoPay = expensesRepo.pay({
          expenseId: id, amount: data.total || data.amount,
          payment_method: _method, payment_source: paySource,
          cash_session_id: session ? session.id : null,
          userId: requestUserId, userName: u.name,
        });
      } catch (e) { payWarning = e.message; }
    }

    // Contabilidad en vivo (devengado): reconoce el gasto y la CxP; si hubo pago
    // inmediato, además salda la CxP contra Caja/Banco.
    _acctHook(() => {
      accountingRepo.generateExpenseAccrualEntry({ expenseId: id, userId: requestUserId });
      if (autoPay?.paymentId) accountingRepo.generateExpensePaymentEntry({ paymentId: autoPay.paymentId, userId: requestUserId });
    });
    return {
      ok:true,
      id,
      status: autoPay?.newStatus || status,
      paid: !!autoPay,
      payWarning,
      paymentId: autoPay?.paymentId || null,
      documentKind: autoPay?.documentKind || '',
      documentNumber: autoPay?.documentNumber || null,
      documentNumberFmt: autoPay?.documentNumberFmt || '',
    };
  } catch(e) { return { ok:false, error:e.message }; }
});

ipcMain.handle('expenses:pay', async (_, { expenseId, amount, payment_method, payment_source, reference, notes, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u) return { ok:false, error:'Usuario no válido' };
    if (u.role === 'cajero' && !['admin','superadmin'].includes(u.role)) {
      return { ok:false, error:'Solo el administrador puede registrar pagos' };
    }
    let cash_session_id = null;
    if (payment_source === 'caja') {
      const session = cashRepo.getOpen(_reqTerminalId());
      if (!session) return { ok:false, error:'No hay caja abierta' };
      cash_session_id = session.id;
    }
    const result = expensesRepo.pay({ expenseId, amount, payment_method, payment_source,
      cash_session_id, reference, notes, userId: requestUserId, userName: u.name });
    // Contabilidad en vivo (devengado): asegura el devengo (idempotente) y salda
    // la CxP con este pago (Déb CxP · Créd Caja/Banco).
    _acctHook(() => {
      accountingRepo.generateExpenseAccrualEntry({ expenseId, userId: requestUserId });
      if (result?.paymentId) accountingRepo.generateExpensePaymentEntry({ paymentId: result.paymentId, userId: requestUserId });
    });
    return result;
  } catch(e) { return { ok:false, error:e.message }; }
});

ipcMain.handle('expenses:approve', async (_, { expenseId, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Sin permisos' };
    return expensesRepo.approve(expenseId, requestUserId, u.name);
  } catch(e) { return { ok:false, error:e.message }; }
});

ipcMain.handle('expenses:reject', async (_, { expenseId, reason, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Sin permisos' };
    if (!reason?.trim()) return { ok:false, error:'El motivo es obligatorio' };
    return expensesRepo.reject(expenseId, requestUserId, u.name, reason);
  } catch(e) { return { ok:false, error:e.message }; }
});

ipcMain.handle('expenses:cancel', async (_, { expenseId, reason, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Solo el administrador puede anular gastos' };
    if (!reason?.trim()) return { ok:false, error:'El motivo de anulación es obligatorio' };
    const openSession = cashRepo.getOpen(_reqTerminalId());
    const r = expensesRepo.cancel(expenseId, requestUserId, u.name, reason,
      { returnCashSessionId: openSession?.id || null, requireCashReturn: true });
    // Contabilidad en vivo: reversar TODOS los asientos del gasto anulado
    // (legacy caja + devengo + pagos).
    _acctHook(() => {
      const motivo = 'Gasto anulado: ' + (reason || '');
      accountingRepo.reverseSourceEntries('gasto',      expenseId, requestUserId, motivo);
      accountingRepo.reverseSourceEntries('gasto_dev',  expenseId, requestUserId, motivo);
      accountingRepo.reverseSourceEntries('gasto_pago', expenseId, requestUserId, motivo);
    });
    return r;
  } catch(e) { return { ok:false, error:e.message }; }
});

// ── Cuentas por pagar ─────────────────────────
ipcMain.handle('expenses:getPayable', async (_, { requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Sin permisos' };
    return { ok:true, data: expensesRepo.getAccountsPayable() };
  } catch(e) { return { ok:false, error:e.message }; }
});

// ── Gastos recurrentes ────────────────────────
ipcMain.handle('expenses:getRecurring', async (_, { requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Sin permisos' };
    return { ok:true, data: expensesRepo.getRecurring() };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('expenses:createRecurring', async (_, { data, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Sin permisos' };
    data.user_id = requestUserId;
    const id = expensesRepo.createRecurring(data);
    return { ok:true, id };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('expenses:toggleRecurring', async (_, { id, active, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Sin permisos' };
    expensesRepo.toggleRecurring(id, active);
    return { ok:true };
  } catch(e) { return { ok:false, error:e.message }; }
});

// ── Presupuestos ──────────────────────────────
ipcMain.handle('expenses:getBudgets', async (_, { month, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Sin permisos' };
    return { ok:true, data: expensesRepo.getBudgets(month) };
  } catch(e) { return { ok:false, error:e.message }; }
});
ipcMain.handle('expenses:upsertBudget', async (_, { data, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || !['admin','superadmin'].includes(u.role)) return { ok:false, error:'Sin permisos' };
    data.user_id = requestUserId;
    expensesRepo.upsertBudget(data);
    return { ok:true };
  } catch(e) { return { ok:false, error:e.message }; }
});

// ══════════════════════════════════════════════
// IPC — VENDEDORES, COMISIONES, VIÁTICOS Y NÓMINA
// ══════════════════════════════════════════════
function _salespeopleAdmin(requestUserId, moduleKey = 'vendedores') {
  try { return _moduleAuthorizedUser(requestUserId, moduleKey); }
  catch { return null; }
}

ipcMain.handle('salespeople:getAll', async (_, filters) => {
  try { return { ok:true, data:salespeopleRepo.getAll(filters||{}) }; }
  catch(e) { return { ok:false,error:e.message }; }
});
ipcMain.handle('salespeople:getDashboard', async (_, filters) => {
  try { return { ok:true,data:salespeopleRepo.getDashboard(filters||{}) }; }
  catch(e) { return { ok:false,error:e.message }; }
});
ipcMain.handle('salespeople:create', async (_, { data,requestUserId }) => {
  try { const u=_salespeopleAdmin(requestUserId);if(!u)return {ok:false,error:'Sin permisos'};
    return {ok:true,id:salespeopleRepo.create(data||{},requestUserId,u.name)};
  } catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:update', async (_, { id,data,requestUserId }) => {
  try { const u=_salespeopleAdmin(requestUserId);if(!u)return {ok:false,error:'Sin permisos'};
    salespeopleRepo.update(id,data||{},requestUserId,u.name);return {ok:true};
  } catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:updateLocation', async (_, { id,data,requestUserId }) => {
  try { const u=_salespeopleAdmin(requestUserId);if(!u)return {ok:false,error:'Sin permisos'};
    return {ok:true,data:salespeopleRepo.updateLocation(id,data||{},requestUserId,u.name)};
  } catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:toggle', async (_, { id,active,requestUserId }) => {
  try { const u=_salespeopleAdmin(requestUserId);if(!u)return {ok:false,error:'Sin permisos'};
    salespeopleRepo.toggle(id,!!active,requestUserId,u.name);return {ok:true};
  } catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:remove', async (_, { id,requestUserId }) => {
  try { const u=_salespeopleAdmin(requestUserId);if(!u||!['admin','superadmin'].includes(u.role))return {ok:false,error:'Solo un administrador puede eliminar colaboradores'};
    return {ok:true,...salespeopleRepo.remove(id,requestUserId,u.name)};
  } catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:getExternalSales', async (_, filters) => {
  try{return {ok:true,data:salespeopleRepo.getExternalSales(filters||{})};}catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:getExternalSaleById', async (_, { id }) => {
  try{return {ok:true,data:salespeopleRepo.getExternalSaleById(id)};}catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:createExternalSale', async (_, { data,requestUserId }) => {
  try{const u=_salespeopleAdmin(requestUserId);if(!u)return {ok:false,error:'Sin permisos'};
    return {ok:true,id:salespeopleRepo.createExternalSale(data||{},requestUserId,u.name)};
  }catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:cancelExternalSale', async (_, { id,reason,requestUserId }) => {
  try{const u=_salespeopleAdmin(requestUserId);if(!u)return {ok:false,error:'Sin permisos'};
    salespeopleRepo.cancelExternalSale(id,reason,requestUserId,u.name);return {ok:true};
  }catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:suggestedPeriod', async (_, { salespersonId,asOf }) => {
  try{return {ok:true,data:salespeopleRepo.suggestedPeriod(salespersonId,asOf)};}catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:previewCommission', async (_, data) => {
  try{return {ok:true,data:salespeopleRepo.previewCommission(data||{})};}catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:generateCommission', async (_, { data,requestUserId }) => {
  try{const u=_salespeopleAdmin(requestUserId,'comisiones');if(!u)return {ok:false,error:'Sin permisos'};
    return {ok:true,data:salespeopleRepo.generateCommission(data||{},requestUserId,u.name)};
  }catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:getCommissionRuns', async (_, filters) => {
  try{return {ok:true,data:salespeopleRepo.getCommissionRuns(filters||{})};}catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:getCommissionById', async (_, { id }) => {
  try{return {ok:true,data:salespeopleRepo.getCommissionById(id)};}catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:approveCommission', async (_, { id,requestUserId }) => {
  try{const u=_salespeopleAdmin(requestUserId,'comisiones');if(!u)return {ok:false,error:'Sin permisos'};
    salespeopleRepo.approveCommission(id,requestUserId,u.name);return {ok:true};
  }catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:createExpense', async (_, { data,requestUserId }) => {
  try{const u=_salespeopleAdmin(requestUserId);if(!u)return {ok:false,error:'Sin permisos'};
    const method=data?.payment_method||'efectivo';let session=null;
    if(data?.pay_now&&data?.payment_source==='caja'){session=cashRepo.getOpen(_reqTerminalId());if(!session)return {ok:false,error:'No hay caja abierta'};}
    const result=salespeopleRepo.createSellerExpense({...data,cash_session_id:session?.id||null},requestUserId,u.name);
    _acctHook(()=>{accountingRepo.generateExpenseAccrualEntry({expenseId:result.expenseId,userId:requestUserId});if(result.paymentId)accountingRepo.generateExpensePaymentEntry({paymentId:result.paymentId,userId:requestUserId});});
    return {ok:true,...result};
  }catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:getExpenses', async (_, filters) => {
  try{return {ok:true,data:salespeopleRepo.getSellerExpenses(filters||{})};}catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:generatePayroll', async (_, { data,requestUserId }) => {
  try{const u=_salespeopleAdmin(requestUserId,'nomina');if(!u)return {ok:false,error:'Sin permisos'};
    return {ok:true,id:salespeopleRepo.generatePayroll(data||{},requestUserId,u.name)};
  }catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:getPayrollRuns', async () => {
  try{return {ok:true,data:salespeopleRepo.getPayrollRuns()};}catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:getPayrollById', async (_, { id }) => {
  try{return {ok:true,data:salespeopleRepo.getPayrollById(id)};}catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:updatePayrollItem', async (_, { id,data,requestUserId }) => {
  try{const u=_salespeopleAdmin(requestUserId,'nomina');if(!u)return {ok:false,error:'Sin permisos'};
    salespeopleRepo.updatePayrollItem(id,data||{});return {ok:true};
  }catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:approvePayroll', async (_, { id,requestUserId }) => {
  try{const u=_salespeopleAdmin(requestUserId,'nomina');if(!u)return {ok:false,error:'Sin permisos'};
    salespeopleRepo.approvePayroll(id,requestUserId,u.name);return {ok:true};
  }catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:payPayroll', async (_, { id,data,requestUserId }) => {
  try{const u=_salespeopleAdmin(requestUserId,'nomina');if(!u)return {ok:false,error:'Sin permisos'};let session=null;
    if(data?.payment_source==='caja'){session=cashRepo.getOpen(_reqTerminalId());if(!session)return {ok:false,error:'No hay caja abierta'};}
    const refs=salespeopleRepo.payPayroll(id,{...data,cash_session_id:session?.id||null},requestUserId,u.name);
    _acctHook(()=>refs.forEach(ref=>{accountingRepo.generateExpenseAccrualEntry({expenseId:ref.expenseId,userId:requestUserId});accountingRepo.generateExpensePaymentEntry({paymentId:ref.paymentId,userId:requestUserId});}));
    return {ok:true,paid:refs.length};
  }catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:quickPayPayroll', async (_, { data,requestUserId }) => {
  try{const u=_salespeopleAdmin(requestUserId,'nomina');if(!u)return {ok:false,error:'Sin permisos'};let session=null;
    if(data?.payment_source==='caja'){session=cashRepo.getOpen(_reqTerminalId());if(!session)return {ok:false,error:'No hay caja abierta'};}
    const result=salespeopleRepo.quickPayPayroll({...data,cash_session_id:session?.id||null},requestUserId,u.name);
    _acctHook(()=>result.refs.forEach(ref=>{accountingRepo.generateExpenseAccrualEntry({expenseId:ref.expenseId,userId:requestUserId});accountingRepo.generateExpensePaymentEntry({paymentId:ref.paymentId,userId:requestUserId});}));
    return {ok:true,id:result.id,paid:result.refs.length};
  }catch(e){return {ok:false,error:e.message};}
});
// Reverso contable de los gastos de nómina anulados: el mismo que hace Gastos
// al anular un gasto (devengo, pago y el asiento antiguo de caja).
function _reversePayrollExpenses(expenseIds, userId, reason) {
  _acctHook(()=>(expenseIds||[]).forEach(expenseId=>{
    accountingRepo.reverseSourceEntries('gasto',expenseId,userId,reason);
    accountingRepo.reverseSourceEntries('gasto_dev',expenseId,userId,reason);
    accountingRepo.reverseSourceEntries('gasto_pago',expenseId,userId,reason);
  }));
}
ipcMain.handle('salespeople:reopenPayroll', async (_, { id,reason,requestUserId }) => {
  try{const u=_salespeopleAdmin(requestUserId,'nomina');if(!u)return {ok:false,error:'Sin permisos'};
    salespeopleRepo.reopenPayroll(id,reason,requestUserId,u.name);return {ok:true};
  }catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:modifyPayroll', async (_, { id,data,requestUserId }) => {
  try{const u=_salespeopleAdmin(requestUserId,'nomina');if(!u||!['admin','superadmin'].includes(u.role))return {ok:false,error:'Solo un administrador puede corregir una nómina pagada'};
    const session=cashRepo.getOpen(_reqTerminalId());
    if(data?.payment_source==='caja'&&!session)return {ok:false,error:'No hay caja abierta'};
    // La caja abierta paga el monto correcto y recibe el reverso del pago malo
    // aunque este haya salido de una caja ya cerrada: en caja queda la diferencia.
    const result=salespeopleRepo.modifyPayroll(id,{...data,cash_session_id:data?.payment_source==='caja'?session.id:null,return_cash_session_id:session?.id||null},requestUserId,u.name);
    _reversePayrollExpenses(result.cancelledExpenseIds,requestUserId,`Nómina corregida: ${data?.reason||''}`);
    _acctHook(()=>result.refs.forEach(ref=>{accountingRepo.generateExpenseAccrualEntry({expenseId:ref.expenseId,userId:requestUserId});accountingRepo.generateExpensePaymentEntry({paymentId:ref.paymentId,userId:requestUserId});}));
    return {ok:true,reissued:result.refs.length,cancelled:result.cancelledExpenseIds.length};
  }catch(e){return {ok:false,error:e.message};}
});
ipcMain.handle('salespeople:cancelPayroll', async (_, { id,reason,requestUserId }) => {
  try{const u=_salespeopleAdmin(requestUserId,'nomina');if(!u||!['admin','superadmin'].includes(u.role))return {ok:false,error:'Solo un administrador puede anular una nómina'};
    const session=cashRepo.getOpen(_reqTerminalId());
    const result=salespeopleRepo.cancelPayroll(id,reason,requestUserId,u.name,{returnCashSessionId:session?.id||null});
    _reversePayrollExpenses(result.cancelledExpenseIds,requestUserId,`Nómina anulada: ${reason||''}`);
    return {ok:true,...result};
  }catch(e){return {ok:false,error:e.message};}
});


// ══════════════════════════════════════════════
// MULTI-NEGOCIOS
// ══════════════════════════════════════════════

function getBusinessesDir() {
  return businessCtx.getBusinessesDir(DATA_DIR);
}

function getBusinessDir(bizId) {
  return businessCtx.getBusinessDir(DATA_DIR, String(bizId));
}

function loadBusinesses() {
  return businessCtx.loadBusinesses(DATA_DIR);
}

function getActiveBusiness() {
  const active = businessCtx.getActiveBusiness(DATA_DIR);
  if (active) return active;
  return currentBusinessId()
    ? { id: currentBusinessId(), dataDir: currentDataDir() }
    : null;
}

function setActiveBusiness(bizId) {
  return businessCtx.setActiveBusiness(DATA_DIR, bizId);
}

function prepareBusinessDb(bizDir, name) {
  // Un negocio congelado para el corte a Cloud abre en modo consulta: no se le escribe nada.
  if (require('./lib/cloud-cutover-freeze').isFrozenDir(bizDir)) return;
  const { initDetachedDB } = require('./database');
  let deviceSettings = {};
  try {
    deviceSettings = businessCtx.pickDeviceSettings(settingsRepo.getAll());
  } catch {}

  initDetachedDB(bizDir, (bizDb) => {
    initVersioning(bizDb, bizDir);
    const setSetting = bizDb.prepare(`
      INSERT INTO settings(key,value) VALUES(?,?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value
    `);
    for (const [key, value] of Object.entries(deviceSettings)) {
      setSetting.run(key, value);
    }
    bizDb.prepare(`
      INSERT INTO settings(key,value) VALUES('module_multi_negocio','1')
      ON CONFLICT(key) DO UPDATE SET value='1'
    `).run();
    if (name) {
      bizDb.prepare(`
        INSERT INTO settings(key,value) VALUES('biz_name',?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value
      `).run(name);
    }
  });
}

// IPC — Multi-negocios
ipcMain.handle('business:getAll', async () => {
  try {
    const bridge = require('./src/main/ipc-bridge');
    if (bridge.getMode() === 'client') {
      const rows = await bridge.forwardToServer('service:businesses:list', {});
      return {
        ok: true,
        // El selector ya agrega "Negocio Principal"; evitamos duplicarlo.
        data: (Array.isArray(rows) ? rows : []).filter(item => item.id !== 'principal'),
      };
    }
    const businesses = loadBusinesses();
    if (!_installedServiceDataDir()) return { ok: true, data: businesses };
    const config = require('./src/main/service-config').loadServiceConfig(DATA_DIR);
    return { ok: true, data: require('./src/main/terminal-handoff').markHandoffCopies(businesses, config.handoffSource) };
  }
  catch(e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('business:getActive', async () => {
  try {
    const bridge = require('./src/main/ipc-bridge');
    if (bridge.getMode() === 'client') {
      const selected = settingsRepo.get('connection_business_id') || 'principal';
      const rows = await bridge.forwardToServer('service:businesses:list', {});
      const active = (Array.isArray(rows) ? rows : []).find(item => item.id === selected);
      if (!active) {
        settingsRepo.set('connection_business_id', 'principal');
        const principal = (Array.isArray(rows) ? rows : []).find(item => item.id === 'principal');
        return { ok: true, data: principal ? { ...principal, id: null } : null };
      }
      return { ok: true, data: active.id === 'principal' ? { ...active, id: null } : active };
    }
    return { ok: true, data: getActiveBusiness() };
  }
  catch(e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('business:selectForLogin', async (_, { bizId } = {}) => {
  try {
    const bridge = require('./src/main/ipc-bridge');
    if (bridge.getMode() === 'client') {
      const nextId = bizId ? String(bizId).trim() : 'principal';
      const rows = await bridge.forwardToServer('service:businesses:list', {});
      const target = (Array.isArray(rows) ? rows : []).find(item => item.id === nextId);
      if (!target) return { ok: false, error: 'Negocio no encontrado o no autorizado para esta terminal' };

      const currentId = settingsRepo.get('connection_business_id') || 'principal';
      if (nextId === currentId) {
        return { ok: true, changed: false, relaunching: false, id: nextId === 'principal' ? null : nextId, target: 'local' };
      }
      settingsRepo.set('connection_business_id', nextId);
      settingsRepo.set('connection_business_name', target.name || '');
      logInfo('business', 'Negocio cambiado solo para esta terminal', {
        businessId: nextId,
        terminalId: settingsRepo.get('terminal_id') || '',
      });
      setTimeout(() => {
        try { app.relaunch(); app.exit(0); }
        catch (e) { logError('business', 'No se pudo reiniciar la terminal: ' + e.message); }
      }, 250);
      return {
        ok: true,
        changed: true,
        relaunching: true,
        id: nextId === 'principal' ? null : nextId,
        target: 'local',
      };
    }

    const remoteTerminal = bridge.currentTerminalId();

    const nextId = bizId ? String(bizId).trim() : null;
    const currentId = currentBusinessId() || null;
    if ((nextId || null) === currentId) {
      return { ok: true, changed: false, relaunching: false, id: currentId, target: remoteTerminal ? 'server' : 'local' };
    }

    if (!nextId) {
      setActiveBusiness(null);
    } else {
      const bizDir = getBusinessDir(nextId);
      const metaPath = path.join(bizDir, 'meta.json');
      if (!fs.existsSync(metaPath)) return { ok: false, error: 'Negocio no encontrado' };
      let meta = {};
      try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch {}
      prepareBusinessDb(bizDir, meta.name || nextId);
      setActiveBusiness(nextId);
    }

    logInfo('business', 'Negocio seleccionado desde login', {
      businessId: nextId || null,
      requestedBy: remoteTerminal ? 'client' : 'local',
      terminalId: remoteTerminal || '',
    });
    setTimeout(() => {
      try {
        app.relaunch();
        app.exit(0);
      } catch (e) {
        logError('business', 'No se pudo reiniciar tras seleccionar negocio: ' + e.message);
      }
    }, 250);

    return { ok: true, changed: true, relaunching: true, id: nextId, target: remoteTerminal ? 'server' : 'local' };
  } catch(e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('business:create', async (_, { name, description, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || u.role !== 'superadmin') return { ok: false, error: 'Solo superadmin' };
    const clean = businessCtx.normalizeBusinessInput({ name, description });

    const bizId = 'biz_' + require('crypto').randomUUID();
    const bizDir = getBusinessDir(bizId);
    fs.mkdirSync(bizDir, { recursive: true });

    // Inicializar DB propia para este negocio SIN cambiar la DB activa del POS.
    // business:create corre en el servidor/main; si dejara la conexión global
    // apuntando al negocio nuevo, el negocio principal podría seguir operando
    // contra la base equivocada hasta reiniciar.
    prepareBusinessDb(bizDir, clean.name);

    // Guardar metadata solo después de que la DB separada existe correctamente.
    fs.writeFileSync(path.join(bizDir, 'meta.json'), JSON.stringify({
      id: bizId, name: clean.name, description: clean.description,
      created_at: new Date().toISOString(), active: true
    }));

    audit(requestUserId, u.name, 'negocio_creado', 'businesses', bizId, clean.name);
    return { ok: true, id: bizId };
  } catch(e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('business:switch', async (_, { bizId, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || u.role !== 'superadmin') return { ok: false, error: 'Solo superadmin' };
    const bridge = require('./src/main/ipc-bridge');
    if (bridge.getMode() === 'client') {
      const nextId = bizId ? String(bizId).trim() : 'principal';
      const rows = await bridge.forwardToServer('service:businesses:list', {});
      const target = (Array.isArray(rows) ? rows : []).find(item => item.id === nextId);
      if (!target) return { ok: false, error: 'Negocio no encontrado o no autorizado para esta terminal' };
      settingsRepo.set('connection_business_id', nextId);
      settingsRepo.set('connection_business_name', target.name || '');
      return { ok: true, restart_required: true, id: nextId === 'principal' ? null : nextId, target: 'local' };
    }
    if (!bizId) {
      setActiveBusiness(null);
      return { ok: true, restart_required: true, id: null };
    }
    const bizDir = getBusinessDir(bizId);
    const metaPath = path.join(bizDir, 'meta.json');
    if (!fs.existsSync(metaPath)) return { ok: false, error: 'Negocio no encontrado' };
    let meta = {};
    try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch {}
    prepareBusinessDb(bizDir, meta.name || bizId);
    setActiveBusiness(bizId);
    return { ok: true, restart_required: true, id: bizId };
  } catch(e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('business:delete', async (_, { bizId, requestUserId }) => {
  try {
    const u = authRepo.findById(requestUserId);
    if (!u || u.role !== 'superadmin') return { ok: false, error: 'Solo superadmin' };
    if (currentBusinessId() === bizId) {
      return { ok: false, error: 'No puedes eliminar el negocio activo. Cambia al negocio principal y reinicia primero.' };
    }
    const archived = businessCtx.archiveBusiness(DATA_DIR, bizId);
    const active = businessCtx.getActiveBusiness(DATA_DIR);
    if (active && active.id === bizId) setActiveBusiness(null);
    audit(requestUserId, u.name, 'negocio_archivado', 'businesses', bizId, archived.dest || '');
    return { ok: true, archived: !!archived.archived, archivedPath: archived.dest || '' };
  } catch(e) { return { ok: false, error: e.message }; }
});



// ══════════════════════════════════════════════
// IPC — DIAGNÓSTICO DEL SISTEMA
// Administración recibe diagnóstico de solo lectura. Las reparaciones y
// cambios sensibles continúan reservados al superadmin.
// ══════════════════════════════════════════════
ipcMain.handle('system:diagnose', async (_, { requestUserId } = {}) => {
  try {
    const reqUser = authRepo.findById(requestUserId);
    if (!_hasActionPermission(reqUser, 'system_health', ['admin', 'superadmin'])) {
      return { ok: false, error: 'Sin permisos' };
    }

    const dbInst = require('./database').getDB();
    return await runSystemDoctor({
      db: dbInst,
      dataDir: currentDataDir(),
      appRoot: __dirname,
      cashRepo,
      settingsRepo,
      getLicenseStatus: (dataDir) => getLicenseStatus(dataDir, requiredLicenseProduct()),
      mainWindow,
    });

  } catch(e) {
    console.error('[system:diagnose]', e);
    return { ok: false, error: e.message };
  }
});


// ── Precio de combustible — scraping Presto + MICM ──────────────
// ══════════════════════════════════════════════
// PRECIOS DE COMBUSTIBLE — FUENTE ÚNICA: Presto (scraping) con caché en main
// ──────────────────────────────────────────────
// Una sola fuente para TODO el sistema (banner, costo/km, costo de envíos):
// se scrapea prestocombustibles.com (respaldo: MICM). El resultado se cachea
// 6h en el proceso main — los precios cambian una vez por semana (viernes),
// así que 6h es "tiempo real" para este dato y evita golpear la web en cada
// cálculo. getFuelPricesCached() es el ÚNICO punto de lectura de precios.
// Red de seguridad si el scraping falla. Valores vigentes semana 27 jun - 3 jul 2026.
const FUEL_FALLBACK = {
  premium:        341.10,
  regular:        310.50,
  diesel:         293.10,  // Gasoil Óptimo
  gasoil_regular: 262.80,
  kerosene:       279.80,
  glp:            137.20,
  gnv:             43.97,
};

function _cleanFuelNum(str) {
  if (!str) return null;
  const n = parseFloat(String(str).replace(/[^\d.]/g, ''));
  // GNV ronda los RD$44, así que el piso debe ser bajo; techo amplio por seguridad.
  return (n > 10 && n < 2000) ? n : null;
}

// Baja los precios de la web. Devuelve { source, data } o null si nada sirve.
async function _scrapeFuelPrices() {
  // ── FUENTE 1: prestocombustibles.com (tabla limpia) ───────────
  try {
    const res = await fetch('https://www.prestocombustibles.com/precios-combustibles/', {
      signal: AbortSignal.timeout(8000),
      headers: { 'User-Agent': 'VeloPOS/1.10' }
    });
    if (res.ok) {
      const html = await res.text();
      // Estructura real de la tabla: <td>Gasolina Premium</td><td>RD$ 341.10</td>
      // etiqueta → hasta 40 chars (cubre </td><td>) → 'RD$' número.
      const get = (label) => {
        const rx = new RegExp(label + '[\\s\\S]{0,40}?RD\\$?\\s*([\\d.,]+)', 'i');
        return _cleanFuelNum(html.match(rx)?.[1]);
      };
      const premium  = get('Gasolina Premium') || get('Premium');
      const regular  = get('Gasolina Regular') || get('Regular');
      const diesel   = get('Gasoil .ptimo');
      const gasoilR  = get('Gasoil Regular');
      const kerosene = get('Kerosene');
      const glp      = get('Gas Licuado') || get('GLP');
      const gnv      = get('Gas Natural') || get('GNV');
      if (premium && premium > 200) {
        return {
          source: 'prestocombustibles',
          data: {
            premium,
            regular:        regular  || Math.round(premium * 0.917 * 10) / 10,
            diesel:         diesel   || Math.round(premium * 0.857 * 10) / 10,
            gasoil_regular: gasoilR  || Math.round(premium * 0.775 * 10) / 10,
            kerosene:       kerosene || FUEL_FALLBACK.kerosene,
            glp:            glp      || FUEL_FALLBACK.glp,
            gnv:            gnv      || FUEL_FALLBACK.gnv,
          }
        };
      }
    }
  } catch(e) { console.warn('[Fuel] Presto error:', e.message); }

  // ── FUENTE 2 (respaldo): micm.gob.do (artículo más reciente) ──
  try {
    const listRes = await fetch('https://micm.gob.do/tag/precios-de-combustible/', {
      signal: AbortSignal.timeout(8000),
      headers: { 'User-Agent': 'VeloPOS/1.10' }
    });
    if (listRes.ok) {
      const listHtml = await listRes.text();
      const urlMatch = listHtml.match(/href="(https:\/\/micm\.gob\.do\/[^"]*(?:combustible|gasolina|reajusta|precio)[^"]*?)"/i);
      if (urlMatch) {
        const artRes = await fetch(urlMatch[1], {
          signal: AbortSignal.timeout(8000),
          headers: { 'User-Agent': 'VeloPOS/1.10' }
        });
        if (artRes.ok) {
          const html    = await artRes.text();
          const matchP  = html.match(/[Gg]asolina\s*[Pp]r[eé]mium[^<\d]{0,40}([\d,.]+)/i);
          const matchR  = html.match(/[Gg]asolina\s*[Rr]egular[^<\d]{0,40}([\d,.]+)/i);
          const matchDO = html.match(/[Gg]asoil\s*[ÓOo]ptimo[^<\d]{0,40}([\d,.]+)/i);
          const matchDR = html.match(/[Gg]asoil\s*[Rr]egular[^<\d]{0,40}([\d,.]+)/i);
          const matchK  = html.match(/[Kk]erosene[^<\d]{0,40}([\d,.]+)/i);
          const matchG  = html.match(/[Gg][Ll][Pp][^<\d]{0,30}([\d,.]+)/i);
          const premium = _cleanFuelNum(matchP?.[1]);
          if (premium && premium > 200) {
            return {
              source: 'micm',
              data: {
                premium,
                regular:        _cleanFuelNum(matchR?.[1])  || Math.round(premium * 0.917 * 10) / 10,
                diesel:         _cleanFuelNum(matchDO?.[1]) || Math.round(premium * 0.857 * 10) / 10,
                gasoil_regular: _cleanFuelNum(matchDR?.[1]) || Math.round(premium * 0.775 * 10) / 10,
                kerosene:       _cleanFuelNum(matchK?.[1])  || FUEL_FALLBACK.kerosene,
                glp:            _cleanFuelNum(matchG?.[1])  || FUEL_FALLBACK.glp,
                gnv:            FUEL_FALLBACK.gnv,
              }
            };
          }
        }
      }
    }
  } catch(e) { console.warn('[Fuel] MICM error:', e.message); }

  return null;
}

// Caché de 6h en el proceso main. ÚNICO punto de lectura de precios de combustible.
let _fuelCache   = null;   // { source, data }
let _fuelCacheTs = 0;
const FUEL_CACHE_MS = 6 * 60 * 60 * 1000;

async function getFuelPricesCached(force = false) {
  if (!force && _fuelCache && (Date.now() - _fuelCacheTs) < FUEL_CACHE_MS) {
    return _fuelCache;
  }
  const fresh = await _scrapeFuelPrices();
  if (fresh && fresh.data && fresh.data.premium > 100) {
    _fuelCache   = fresh;
    _fuelCacheTs = Date.now();
    return _fuelCache;
  }
  // Falló el scraping: usar el último valor bueno si existe; si no, el fallback.
  return _fuelCache || { source: 'fallback', data: FUEL_FALLBACK };
}

ipcMain.handle('fuel:getPrices', async () => {
  const r = await getFuelPricesCached();
  return { ok: true, source: r.source, data: r.data };
});

// ══════════════════════════════════════════════
// TASA DEL DÓLAR (Banreservas) + BANNER DE TASAS
// ══════════════════════════════════════════════
// Fuente 1: banreservas.com publica compra/venta server-side con clases
// tasacambio-compraUS / tasacambio-ventaUS. Fuente 2 (respaldo): infodolar.
async function _scrapeUsdRate() {
  try {
    const res = await fetch('https://www.banreservas.com', {
      signal: AbortSignal.timeout(8000),
      headers: { 'User-Agent': 'Mozilla/5.0 VeloPOS' },
    });
    if (res.ok) {
      const html   = await res.text();
      const compra = parseFloat(html.match(/tasacambio-compraUS[^>]*>\s*([\d.,]+)/i)?.[1]?.replace(/,/g, ''));
      const venta  = parseFloat(html.match(/tasacambio-ventaUS[^>]*>\s*([\d.,]+)/i)?.[1]?.replace(/,/g, ''));
      if (compra > 20 && compra < 500 && venta >= compra && venta < 500) {
        return { source: 'banreservas', compra, venta };
      }
    }
  } catch (e) { console.warn('[USD] Banreservas error:', e.message); }

  try {
    const res = await fetch('https://www.infodolar.com.do/precio-dolar-entidad-banreservas.aspx', {
      signal: AbortSignal.timeout(8000),
      headers: { 'User-Agent': 'Mozilla/5.0 VeloPOS' },
    });
    if (res.ok) {
      const html = await res.text();
      // La página lista: $compra, $compra, $variación, $venta, $venta, $variación
      const nums = [...html.matchAll(/\$\s*([\d]+\.[\d]+)/g)].map(m => parseFloat(m[1]));
      const compra = nums.find(n => n > 20 && n < 500);
      const venta  = nums.find(n => n > 20 && n < 500 && n > compra);
      if (compra && venta) return { source: 'infodolar', compra, venta };
    }
  } catch (e) { console.warn('[USD] Infodolar error:', e.message); }
  return null;
}

let _usdCache = null, _usdCacheTs = 0;
// 30 min, alineado con el refresco del topbar: si Banreservas cambia la
// pizarra durante el día, el banner lo refleja en la siguiente media hora.
const USD_CACHE_MS = 30 * 60 * 1000;

async function getUsdRateCached() {
  if (_usdCache && (Date.now() - _usdCacheTs) < USD_CACHE_MS) return _usdCache;
  const fresh = await _scrapeUsdRate();
  if (fresh) { _usdCache = fresh; _usdCacheTs = Date.now(); }
  return _usdCache; // último valor bueno, o null si nunca hubo
}

// Banner de tasas del topbar: dólar + combustibles con variación vs el valor
// ANTERIOR (persistida en settings — sobrevive reinicios). Al detectar un valor
// nuevo, el actual pasa a "anterior" y la flecha muestra la diferencia.
ipcMain.handle('banner:getRates', async () => {
  try {
    const [usd, fuelRes] = await Promise.all([getUsdRateCached(), getFuelPricesCached()]);
    const fuel = fuelRes?.data || {};

    let state = {};
    try { state = JSON.parse(settingsRepo.get('banner_rate_state') || '{}'); } catch {}
    let changed = false;
    const track = (key, val) => {
      const v = Number(val);
      if (!Number.isFinite(v) || v <= 0) return null;
      const s = state[key];
      if (!s || s.cur !== v) { state[key] = { prev: s ? s.cur : null, cur: v }; changed = true; }
      const prev = state[key].prev;
      return { value: v, delta: prev != null ? Math.round((v - prev) * 100) / 100 : 0 };
    };

    const out = {
      usd: usd ? {
        compra: track('usd_compra', usd.compra),
        venta:  track('usd_venta',  usd.venta),
        source: usd.source,
      } : null,
      fuel: {},
      fuelSource: fuelRes?.source || 'fallback',
    };
    for (const k of ['premium', 'regular', 'diesel', 'gasoil_regular', 'kerosene', 'glp', 'gnv']) {
      const t = track('fuel_' + k, fuel[k]);
      if (t) out.fuel[k] = t;
    }
    if (changed) settingsRepo.set('banner_rate_state', JSON.stringify(state));
    return { ok: true, data: out };
  } catch (e) { return { ok: false, error: e.message }; }
});


// ── e-CF MSeller — handlers IPC ──────────────────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

function ecfAdmin(userId) {
  const user = authRepo.findById(userId);
  if (!user?.active || !['admin', 'superadmin'].includes(user.role)) {
    throw new Error('Solo un administrador puede configurar la facturación electrónica.');
  }
  return user;
}

function ecfConfig() {
  const environment = settingsRepo.get('ecf_environment') || 'test';
  const email = settingsRepo.get('ecf_email') || '';
  const password = settingsRepo.get('ecf_password') || '';
  const apiKey = settingsRepo.get('ecf_api_key') || '';
  return { environment, email, password, apiKey, enabled: settingsRepo.get('ecf_enabled') === '1' };
}

const ecfTokens = new WeakMap();

async function ecfConnection(connectionDb, config) {
  const { environment, email, password, apiKey } = config;
  if (!email || !password || !apiKey) throw new Error('Configura la cuenta y la API Key del proveedor.');
  const base = 'https://ecf.api.mseller.app/' + (environment === 'production' ? 'eCF' : 'TesteCF');
  const cached = ecfTokens.get(connectionDb);
  let token = cached?.environment === environment && cached.email === email &&
    cached.password === password && Date.now() < cached.expires ? cached.token : null;
  if (!token) {
    const response = await fetch(base + '/customer/authentication', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!response.ok) throw new Error('El proveedor rechazó la autenticación (HTTP ' + response.status + ').');
    token = (await response.json()).idToken;
    if (typeof token !== 'string' || !token) throw new Error('El proveedor no devolvió un token válido.');
    ecfTokens.set(connectionDb, { environment, email, password, token, expires: Date.now() + 50 * 60 * 1000 });
  }
  return {
    endpoint: base + '/documentos-ecf',
    headers: { Authorization: 'Bearer ' + token, 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
  };
}

function ecfDocument(connectionDb, saleId) {
  return connectionDb.prepare(`
    SELECT e.*, q.environment, q.expiry_date, q.issuer_rnc, s.status AS sale_status, s.ncf
    FROM ecf_documents e JOIN ecf_sequences q ON q.id=e.sequence_id
    JOIN sales s ON s.id=e.sale_id WHERE e.sale_id=?
  `).get(saleId);
}

function saveEcfResult(connectionDb, doc, result) {
  return connectionDb.transaction(() => {
    const current = ecfDocument(connectionDb, doc.sale_id);
    if (desktopEcf.TERMINAL_STATES.has(current.status)) return current.status;
    connectionDb.prepare(`
      UPDATE ecf_documents
      SET status=?,qr_url=COALESCE(NULLIF(?,''),qr_url),
          security_code=COALESCE(NULLIF(?,''),security_code),
          signed_date=COALESCE(NULLIF(?,''),signed_date)
      WHERE sale_id=?
    `).run(result.status, result.qr, result.code, result.signedDate, doc.sale_id);
    connectionDb.prepare(`
      UPDATE sales SET ecf_status=?,ecf_qr=COALESCE(NULLIF(?,''),ecf_qr),
        updated_at=datetime('now','localtime') WHERE id=?
    `).run(result.status, result.qr, doc.sale_id);
    const previousLog = connectionDb.prepare('SELECT id FROM ecf_log WHERE sale_id=? AND encf=?')
      .get(doc.sale_id, doc.encf);
    if (previousLog) {
      connectionDb.prepare("UPDATE ecf_log SET estado=?,qr_code=COALESCE(NULLIF(?,''),qr_code) WHERE id=?")
        .run(result.status, result.qr, previousLog.id);
    } else {
      connectionDb.prepare('INSERT INTO ecf_log(sale_id,encf,tipo,estado,qr_code) VALUES(?,?,?,?,?)')
        .run(doc.sale_id, doc.encf, doc.encf.slice(1, 3), result.status, result.qr);
    }
    if (doc.environment === 'production' && ['Aceptado', 'Aceptado Condicional'].includes(result.status)) {
      const snapshot = JSON.parse(doc.payload).ECF.Encabezado;
      const fiscalDate = snapshot.Emisor.FechaEmision.split('-').reverse().join('-');
      connectionDb.prepare('UPDATE sales SET fiscal_issued_at=? WHERE id=?').run(fiscalDate, doc.sale_id);
    }
    return result.status;
  }).immediate();
}

ipcMain.handle('ecf:available', () => ({ ok: true, data: ecfRepo.available() }));

ipcMain.handle('ecf:addRange', (_, { from, to, expiry, environment, requestUserId } = {}) => {
  try {
    const user = ecfAdmin(requestUserId);
    if (environment !== ecfConfig().environment) throw new Error('El ambiente cambió. Recarga el panel de e-CF.');
    const { id, usedInRange } = ecfRepo.addRange({ from, to, expiry, environment });
    audit(user.id, user.name, 'ecf_rango_registrado', 'ecf_sequences', id, 'Rango electrónico registrado');
    return { ok: true, data: { id, usedInRange } };
  } catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('ecf:deactivateRange', (_, { id, requestUserId } = {}) => {
  try {
    const user = ecfAdmin(requestUserId);
    const range = ecfRepo.deactivateRange(id);
    audit(user.id, user.name, 'ecf_rango_desactivado', 'ecf_sequences', range.id, `Rango ${range.first_ncf} a ${range.last_ncf} desactivado`);
    return { ok: true };
  } catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('ecf:emit', async (_, { saleId, requestUserId } = {}) => {
  let attempted = false;
  try {
    if (!authRepo.findById(requestUserId)?.active) throw new Error('Sesión no válida.');
    const connectionDb = require('./database').getDB();
    const doc = ecfDocument(connectionDb, saleId);
    if (!doc || doc.ncf !== doc.encf || doc.sale_status !== 'completed') {
      throw new Error('La venta no tiene un e-NCF reservado en Velo.');
    }
    if (doc.status !== 'Reservado') throw new Error('Este e-CF ya se intentó enviar. Consulta su estado.');
    const config = ecfConfig();
    if (!config.enabled || config.environment !== doc.environment || settingsRepo.get('fiscal_enabled') !== '1') {
      throw new Error('Activa la emisión en el ambiente en que se reservó este e-CF.');
    }
    if (!connectionDb.prepare("SELECT 1 WHERE ?>=date('now','localtime')").get(doc.expiry_date)) {
      throw new Error('La secuencia de este e-CF está vencida.');
    }
    const { endpoint, headers } = await ecfConnection(connectionDb, config);
    const latestConfig = ecfConfig();
    if (connectionDb !== require('./database').getDB() ||
        Object.keys(config).some(key => latestConfig[key] !== config[key]) ||
        settingsRepo.get('fiscal_enabled') !== '1') {
      throw new Error('La configuración cambió. Revisa el ambiente antes de enviar.');
    }
    const claimed = connectionDb.transaction(() => {
      const updated = connectionDb.prepare("UPDATE ecf_documents SET status='Por confirmar' WHERE sale_id=? AND status='Reservado'")
        .run(saleId);
      if (updated.changes !== 1) return false;
      connectionDb.prepare("UPDATE sales SET ecf_status='Por confirmar',ecf_sent_at=datetime('now') WHERE id=?")
        .run(saleId);
      return true;
    }).immediate();
    if (!claimed) throw new Error('Este e-CF ya se intentó enviar. Consulta su estado.');
    attempted = true;
    const response = await fetch(endpoint, {
      method: 'POST', redirect: 'error', headers, body: doc.payload, signal: AbortSignal.timeout(25000),
    });
    if (response.status === 401 || response.status === 403) {
      ecfTokens.delete(connectionDb);
      connectionDb.transaction(() => {
        const updated = connectionDb.prepare("UPDATE ecf_documents SET status='Reservado' WHERE sale_id=? AND status='Por confirmar'")
          .run(saleId);
        if (updated.changes) {
          connectionDb.prepare("UPDATE sales SET ecf_status='Reservado',ecf_sent_at=NULL WHERE id=?")
            .run(saleId);
        }
      }).immediate();
      return { ok: false, error: 'El proveedor rechazó las credenciales. Revísalas y vuelve a enviar el mismo e-NCF.' };
    }
    if (!response.ok) {
      return { ok: false, error: 'El proveedor respondió HTTP ' + response.status + '. Consulta el e-NCF antes de reenviar.' };
    }
    const result = desktopEcf.providerResult(await response.json(), doc.encf, doc.issuer_rnc);
    const status = saveEcfResult(connectionDb, doc, result);
    return { ok: true, encf: doc.encf, status };
  } catch (error) {
    return { ok: false, error: attempted ? 'No se pudo confirmar el envío. Consulta el estado del mismo e-NCF.' : error.message };
  }
});

ipcMain.handle('ecf:getStatus', async (_, { saleId, requestUserId } = {}) => {
  try {
    if (!authRepo.findById(requestUserId)?.active) throw new Error('Sesión no válida.');
    const connectionDb = require('./database').getDB();
    const doc = ecfDocument(connectionDb, saleId);
    if (!doc || doc.status === 'Reservado') throw new Error('El e-CF está pendiente de envío.');
    if (desktopEcf.TERMINAL_STATES.has(doc.status)) return { ok: true, status: doc.status };
    const config = ecfConfig();
    if (config.environment !== doc.environment) throw new Error('Selecciona el ambiente en que se reservó este e-CF.');
    const { endpoint, headers } = await ecfConnection(connectionDb, config);
    const response = await fetch(endpoint + '?ecf=' + encodeURIComponent(doc.encf), {
      redirect: 'error', headers, signal: AbortSignal.timeout(15000),
    });
    if (response.status === 401) ecfTokens.delete(connectionDb);
    if (response.status === 404 && doc.status === 'Por confirmar') {
      // El proveedor no recibió este e-CF (por ejemplo, se cortó el internet al enviarlo):
      // vuelve a estar listo para reenviarse con el mismo e-NCF, igual que en Cloud.
      const released = connectionDb.transaction(() => {
        const updated = connectionDb.prepare("UPDATE ecf_documents SET status='Reservado' WHERE sale_id=? AND status='Por confirmar'")
          .run(saleId);
        if (updated.changes) {
          connectionDb.prepare("UPDATE sales SET ecf_status='Reservado',ecf_sent_at=NULL WHERE id=?").run(saleId);
        }
        return updated.changes === 1;
      }).immediate();
      if (released) return { ok: false, error: 'El proveedor no recibió este e-CF. Puedes volver a enviarlo.' };
    }
    if (!response.ok) {
      throw new Error('El proveedor respondió HTTP ' + response.status + '. Conserva este e-NCF para conciliar el envío.');
    }
    const result = desktopEcf.providerResult(await response.json(), doc.encf, doc.issuer_rnc);
    return { ok: true, status: saveEcfResult(connectionDb, doc, result) };
  } catch (error) { return { ok: false, error: error.message }; }
});

// ── Notas electrónicas E33/E34 ────────────────
// La anulación o devolución de un e-CF aceptado reserva su nota E34 en la misma operación
// (solo base de datos). El envío es aparte, desde la pantalla: así una demora o falta de
// internet nunca deshace la anulación y la nota queda lista para enviarse o reenviarse.
function ecfNoteSummary(note) {
  return note ? {
    id: note.id, type: note.document_type, encf: note.encf, status: note.status,
    amount: note.amount, code: note.modification_code, errorMessage: note.error_message || '',
  } : null;
}

function reserveEcfNote({ saleId, sourceKind, sourceSaleId = null, type = 'E34', code, amount = 0, reason, userId, parts }) {
  try {
    const status = ecfNotesRepo.originalStatus(saleId);
    if (!status) return { ecfNote: null, ecfNoteError: '' };
    if (!['Aceptado', 'Aceptado Condicional'].includes(status)) return { ecfNote: null, ecfNoteError: '' };
    const { note } = ecfNotesRepo.reserve({
      saleId, sourceKind, sourceSaleId, type, code, amount, parts,
      reason: String(reason || '').slice(0, 90), userId,
    });
    return { ecfNote: ecfNoteSummary(note), ecfNoteError: '' };
  } catch (error) {
    return { ecfNote: null, ecfNoteError: error.message };
  }
}

async function sendEcfNote(noteId) {
  let attempted = false;
  try {
    const connectionDb = require('./database').getDB();
    const note = ecfNotesRepo.get(noteId);
    if (!note) throw new Error('La nota electrónica no existe.');
    if (note.status !== 'Reservado') throw new Error('Esta nota ya se intentó enviar. Consulta su estado.');
    const config = ecfConfig();
    if (!config.enabled || config.environment !== note.environment || settingsRepo.get('fiscal_enabled') !== '1') {
      throw new Error('Activa la emisión en el ambiente en que se reservó esta nota.');
    }
    if (!connectionDb.prepare("SELECT 1 WHERE ?>=date('now','localtime')").get(note.expiry_date)) {
      throw new Error('La secuencia de esta nota está vencida.');
    }
    const { endpoint, headers } = await ecfConnection(connectionDb, config);
    if (connectionDb !== require('./database').getDB()) throw new Error('La configuración cambió. Revisa el ambiente antes de enviar.');
    if (!ecfNotesRepo.claim(noteId)) throw new Error('Esta nota ya se intentó enviar. Consulta su estado.');
    attempted = true;
    const response = await fetch(endpoint, {
      method: 'POST', redirect: 'error', headers, body: note.payload, signal: AbortSignal.timeout(25000),
    });
    if (response.status === 401 || response.status === 403) {
      ecfTokens.delete(connectionDb);
      ecfNotesRepo.release(noteId, 'El proveedor rechazó las credenciales.');
      return { ok: false, error: 'El proveedor rechazó las credenciales. Revísalas y vuelve a enviar la misma nota.' };
    }
    if (!response.ok) {
      const message = 'El proveedor respondió HTTP ' + response.status + '. Consulta la nota antes de reenviar.';
      ecfNotesRepo.setMessage(noteId, message);
      return { ok: false, error: message };
    }
    const result = desktopEcf.providerResult(await response.json(), note.encf, note.issuer_rnc);
    return { ok: true, encf: note.encf, status: ecfNotesRepo.saveResult(noteId, result) };
  } catch (error) {
    if (attempted) {
      const message = 'No se pudo confirmar el envío. Consulta el estado de la misma nota.';
      try { ecfNotesRepo.setMessage(noteId, message); } catch { /* sin efecto */ }
      return { ok: false, error: message };
    }
    return { ok: false, error: error.message };
  }
}

ipcMain.handle('ecf:noteList', (_, { saleId, requestUserId } = {}) => {
  try {
    if (!authRepo.findById(requestUserId)?.active) throw new Error('Sesión no válida.');
    return { ok: true, data: ecfNotesRepo.forSale(Number(saleId)).map(({ payload, ...note }) => note) };
  } catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('ecf:noteEmit', async (_, { noteId, requestUserId } = {}) => {
  if (!authRepo.findById(requestUserId)?.active) return { ok: false, error: 'Sesión no válida.' };
  return sendEcfNote(Number(noteId));
});

ipcMain.handle('ecf:noteStatus', async (_, { noteId, requestUserId } = {}) => {
  try {
    if (!authRepo.findById(requestUserId)?.active) throw new Error('Sesión no válida.');
    const connectionDb = require('./database').getDB();
    const note = ecfNotesRepo.get(Number(noteId));
    if (!note || note.status === 'Reservado') throw new Error('La nota está pendiente de envío.');
    if (desktopEcf.TERMINAL_STATES.has(note.status)) return { ok: true, status: note.status };
    const config = ecfConfig();
    if (config.environment !== note.environment) throw new Error('Selecciona el ambiente en que se reservó esta nota.');
    const { endpoint, headers } = await ecfConnection(connectionDb, config);
    const response = await fetch(endpoint + '?ecf=' + encodeURIComponent(note.encf), {
      redirect: 'error', headers, signal: AbortSignal.timeout(15000),
    });
    if (response.status === 401) ecfTokens.delete(connectionDb);
    if (response.status === 404 && note.status === 'Por confirmar') {
      // MSeller no recibió la nota: vuelve a estar lista para reenviarse con el mismo e-NCF.
      ecfNotesRepo.release(note.id, 'El proveedor no recibió esta nota. Puedes reenviarla.');
      return { ok: false, error: 'El proveedor no recibió esta nota. Puedes reenviarla.' };
    }
    if (!response.ok) throw new Error('El proveedor respondió HTTP ' + response.status + '. Conserva este e-NCF para conciliar el envío.');
    const result = desktopEcf.providerResult(await response.json(), note.encf, note.issuer_rnc);
    return { ok: true, status: ecfNotesRepo.saveResult(note.id, result) };
  } catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('ecf:saveConfig', (_, { email, password, apiKey, environment, enabled, incomeType, requestUserId } = {}) => {
  try {
    const user = ecfAdmin(requestUserId);
    if (!['test', 'production'].includes(environment)) throw new Error('Selecciona un ambiente válido.');
    if (!/^0[1-6]$/.test(incomeType)) throw new Error('Selecciona el tipo de ingresos del negocio.');
    const prior = ecfConfig();
    const changedAccount = prior.email !== email || prior.environment !== environment;
    if (changedAccount && (!password || !apiKey)) {
      throw new Error('Ingresa las credenciales para la cuenta y el ambiente nuevos.');
    }
    const nextPassword = password || prior.password;
    const nextApiKey = apiKey || prior.apiKey;
    if (enabled && (!email || !nextPassword || !nextApiKey)) {
      throw new Error('Completa las credenciales antes de habilitar el e-CF.');
    }
    const connectionDb = require('./database').getDB();
    connectionDb.transaction(() => {
      settingsRepo.set('ecf_email', email || '');
      settingsRepo.set('ecf_password', nextPassword);
      settingsRepo.set('ecf_api_key', nextApiKey);
      settingsRepo.set('ecf_environment', environment);
      settingsRepo.set('ecf_income_type', incomeType);
      settingsRepo.set('ecf_enabled', enabled === true ? '1' : '0');
      audit(user.id, user.name, 'ecf_configuracion_actualizada', 'settings', null,
        environment + (enabled === true ? ' · Emisión activa' : ' · Emisión en pausa'));
    }).immediate();
    ecfTokens.delete(connectionDb);
    return { ok: true };
  } catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('ecf:getConfig', (_, { requestUserId } = {}) => {
  try {
    ecfAdmin(requestUserId);
    const { environment, email, password, apiKey, enabled } = ecfConfig();
    return { ok: true, data: {
      email, environment, enabled, hasPassword: !!password, hasApiKey: !!apiKey,
      incomeType: settingsRepo.get('ecf_income_type') || '01',
      ranges: ecfRepo.ranges(environment),
    } };
  } catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('ecf:testConnection', async (_, { requestUserId } = {}) => {
  try {
    ecfAdmin(requestUserId);
    const { endpoint, headers } = await ecfConnection(require('./database').getDB(), ecfConfig());
    const response = await fetch(endpoint.replace(/documentos-ecf$/, 'customer/usage'), {
      redirect: 'error', headers, signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('El proveedor rechazó la conexión (HTTP ' + response.status + ').');
    return { ok: true };
  } catch (error) { return { ok: false, error: error.message }; }
});

// ── Historial de e-CF emitidos ────────────────────────────────────────────────
ipcMain.handle('ecf:getLog', async (_, { limit = 50, offset = 0, requestUserId } = {}) => {
  try {
    // Historial fiscal → solo admin/superadmin.
    if (!_requireAccountingRole(requestUserId)) return { ok: false, error: 'Solo un administrador puede ver el historial fiscal (e-CF).' };
    const rows = db.prepare(`
      SELECT el.*, s.total, c.name as cust_name
      FROM ecf_log el
      LEFT JOIN sales s ON el.sale_id = s.id
      LEFT JOIN customers c ON s.customer_id = c.id
      ORDER BY el.emitido_at DESC
      LIMIT ? OFFSET ?
    `).all(limit, offset);
    return { ok: true, data: rows };
  } catch(e) {
    return { ok: false, error: e.message };
  }
});


// ── Multi-terminal (opt-in) — puente mode-aware + servidor RPC ───────────────
// Por defecto connection_mode='local' → NO arranca ningún servidor ni cambia
// nada. Solo se activa si un superadmin configura modo servidor/cliente.
// El puente aún no tiene handlers migrados; esta es la infraestructura de red.
// Ver docs/multi-terminal-sync.md
let _rpcServer = null;
let _syncStream = null;
let _serverService = null;
let _publicPortalServer = null;
let _handoffPoll = null;
let _handoffChecking = false;
async function _checkTerminalHandoff() {
  if (_handoffChecking || _installedServiceDataDir() ||
      (settingsRepo.get('connection_mode') || 'local') !== 'client') return false;
  _handoffChecking = true;
  try {
    const { rpcCall } = require('./src/main/net-client');
    const host = settingsRepo.get('connection_server_ip') || '';
    const port = Number(settingsRepo.get('connection_server_port')) || 8443;
    const accessKey = settingsRepo.get('connection_access_key') || '';
    const terminalId = settingsRepo.get('terminal_id') || '';
    const businessId = settingsRepo.get('connection_business_id') || 'principal';
    if (!host || !terminalId || !accessKey) return false;
    const base = { host, port, accessKey, terminalId, businessId, timeoutMs:3500 };
    const directive = await rpcCall({ ...base, channel:'service:handoff', args:{} });
    if (!directive?.ok || !directive.data) return false;
    const plan = directive.data;
    const mappedId = plan.businessMap?.[businessId];
    if (!mappedId || !plan.targetServiceId || !Array.isArray(plan.addresses) ||
        !Number.isInteger(plan.port)) return false;
    const destination = await require('./src/main/terminal-handoff').probeTerminalDestination(
      plan, businessId, base, rpcCall, APP_VERSION);
    if (destination) {
      // Los tres datos cambian en una sola transacción. Un corte eléctrico no
      // puede dejar la IP vieja con el ID de negocio nuevo.
      require('./database').getDB().transaction(() => {
        settingsRepo.set('connection_business_id', destination.businessId);
        settingsRepo.set('connection_server_port', String(destination.port));
        settingsRepo.set('connection_server_ip', destination.host);
      })();
      setupMultiTerminal();
      try { mainWindow?.webContents.reload(); } catch {}
      return true;
    }
    return false;
  } catch (error) {
    try { logWarn('multiterminal', 'No se pudo probar el Server nuevo', { error:error.message }); } catch {}
    return false;
  } finally { _handoffChecking = false; }
}
function setupMultiTerminal() {
  const bridge = require('./src/main/ipc-bridge');
  const conn   = require('./src/main/connection');
  const getMode = () => RUNTIME.worker ? 'server' : (settingsRepo.get('connection_mode') || 'local');
  const selectedClientBusiness = () => settingsRepo.get('connection_business_id') || 'principal';

  bridge.configureBridge({
    mode: getMode,
    client: () => ({
      host:       settingsRepo.get('connection_server_ip')   || '127.0.0.1',
      port:       Number(settingsRepo.get('connection_server_port')) || 8443,
      accessKey:  settingsRepo.get('connection_access_key')  || '',
      terminalId: settingsRepo.get('terminal_id')            || '',
      businessId: selectedClientBusiness(),
    }),
  });

  const mode = getMode();
  if (_handoffPoll) { clearInterval(_handoffPoll); _handoffPoll = null; }
  if (mode === 'client' && !_installedServiceDataDir()) {
    _handoffPoll = setInterval(() => { _checkTerminalHandoff().catch(() => {}); }, 15000);
    _handoffPoll.unref?.();
    setTimeout(() => { _checkTerminalHandoff().catch(() => {}); }, 1000).unref?.();
  }
  if (mode === 'server') {
    const { startRpcServer } = require('./src/main/net-server');
    // Canales que el servidor NUNCA sirve a clientes remotos (propios de la máquina).
    // OJO: settings:* NO va aquí (el cliente reenvía claves de negocio); print:onServer
    // tampoco (es la opción explícita de imprimir en el servidor).
    const SERVER_DENY = new Set([
      'app:getTerminalInfo',
      'connection:getInfo', 'connection:generateKey', 'connection:test', 'connection:setAllowedTerminal',
      // Gestión de la contraseña de modo local: SOLO desde la PC servidor. Un
      // cliente remoto no debe poder generarla ni quitarla (solo leer el hash).
      'connection:localGuardStatus', 'connection:generateLocalPassword',
      // El modo de conexión del servidor tampoco se cambia por red.
      'connection:setMode',
      // El negocio de una terminal se cambia localmente y el gateway la enruta
      // al worker correcto. Nunca debe reiniciar un worker ni al servicio.
      'business:getAll', 'business:getActive', 'business:selectForLogin', 'business:switch',
      'license:getStatus', 'license:activate', 'license:getMachineId', 'license:revoke',
      'update:check', 'update:download', 'update:install',
      'print:html', 'print:zpl', 'print:acrobat', 'print:previewPdf', 'print:printerProfile', 'print:toPDF', 'excel:saveReport', 'print:getPrinters', 'print:savePrinter', 'print:saveConfig', 'print:getJobs',
      'backup:pickExternalDirectory', 'backup:pickEncryptedFile',
    ]);
    const serviceSecurity = () => {
      if (!RUNTIME.worker) return null;
      try { return require('./src/main/service-config').loadServiceConfig(DATA_DIR); }
      catch { return null; }
    };
    _rpcServer = startRpcServer({
      port: RUNTIME.workerPort || Number(settingsRepo.get('connection_server_port')) || 8443,
      host: RUNTIME.worker ? '127.0.0.1' : '0.0.0.0',
      getAccessKey: () => serviceSecurity()?.accessKey || settingsRepo.get('connection_access_key') || '',
      getAllowlist: () => serviceSecurity()?.allowlist || conn.parseAllowlist(settingsRepo.get('connection_allowlist')),
      dispatch: bridge.dispatch,
      publicHandler: RUNTIME.worker
        ? require('./src/main/service-portal').createServicePortalHandler({
            repo: serviceOrdersRepo,
            businessId: RUNTIME.businessId || 'principal',
          })
        : null,
      denyChannel: (ch) => SERVER_DENY.has(ch),
      onLog: (lvl, msg, extra) => { try { (lvl === 'error' ? logError : lvl === 'warn' ? logWarn : logInfo)('rpc', msg, extra); } catch {} },
    });

    // Push tiempo real (Fase C): tras una mutación de datos compartidos (venta,
    // ajuste de stock, cobro…) avisa a las terminales cliente por SSE y también
    // al renderer del propio servidor (para ver en vivo lo que hacen los clientes).
    // Solo AVISO (scopes), sin datos: cada terminal re-consulta al servidor.
    const { scopesForChannel } = require('./src/main/sync-events');
    bridge.setAfterMutation((channel) => {
      const scopes = scopesForChannel(channel);
      if (!scopes) return;
      try { _rpcServer && _rpcServer.broadcast({ scopes }, RUNTIME.businessId || currentBusinessId() || 'principal'); } catch {}
      try { mainWindow && mainWindow.webContents.send('sync:changed', { scopes }); } catch {}
    });

    logInfo('multiterminal', 'Servidor RPC iniciado', { port: _rpcServer.port, canales: bridge.channelCount() });
  } else if (mode === 'client') {
    // Al recuperar el enlace o cambiar de negocio, usar credenciales actuales.
    if (_syncStream) { try { _syncStream.close(); } catch {} _syncStream = null; }
    // Cliente: abre el stream SSE del servidor y reenvía cada aviso al renderer.
    // Robusto ante servidor caído (reintenta solo); nunca bloquea el arranque.
    try {
      const { openEventStream } = require('./src/main/net-client');
      const cfg = {
        host:       settingsRepo.get('connection_server_ip')   || '127.0.0.1',
        port:       Number(settingsRepo.get('connection_server_port')) || 8443,
        accessKey:  settingsRepo.get('connection_access_key')  || '',
        terminalId: settingsRepo.get('terminal_id')            || '',
        businessId: selectedClientBusiness(),
      };
      _syncStream = openEventStream({
        ...cfg,
        onEvent:  (ev) => { try { mainWindow && mainWindow.webContents.send('sync:changed', ev); } catch {} },
        onStatus: (st) => {
          try { logInfo('multiterminal', 'sse estado', st); } catch {}
          try {
            mainWindow && mainWindow.webContents.send('sync:changed', {
              connection: {
                status: st?.ok ? (st?.reconnected ? 'reconnected' : 'connected') : 'offline',
                code: st?.code || null,
                checkedAt: new Date().toISOString(),
              },
            });
          } catch {}
          if (st?.ok && st?.reconnected) {
            // SSE no promete replay histórico. Tras recuperar conexión hacemos
            // una resincronización dirigida para no conservar un abono, venta o
            // stock que cambió mientras esta terminal estaba desconectada.
            try {
              mainWindow && mainWindow.webContents.send('sync:changed', {
                full: true,
                scopes: ['customers', 'sales', 'products', 'checkout_orders'],
                reason: 'reconnected',
              });
            } catch {}
          }
        },
      });
      logInfo('multiterminal', 'Cliente SSE iniciado', cfg);
    } catch (e) { logError('multiterminal', 'SSE cliente falló: ' + e.message); }
  } else {
    // Modo local: no hay red que avisar, pero el propio renderer sí gana con el
    // aviso. Un cambio hecho desde un módulo llega a los demás sin depender de
    // que cada acción acuerde repintar la pantalla ajena. El renderer descarta
    // los avisos de lo que acaba de refrescar, así que no duplica trabajo.
    try {
      const { scopesForChannel } = require('./src/main/sync-events');
      bridge.setAfterMutation((channel) => {
        const scopes = scopesForChannel(channel);
        if (!scopes) return;
        try { mainWindow && mainWindow.webContents.send('sync:changed', { scopes, local: true }); } catch {}
      });
    } catch (e) { logWarn('multiterminal', 'Aviso local no disponible: ' + e.message); }
    logInfo('multiterminal', 'Modo de conexión', { mode });
  }

  // En una instalación TECH local o con servidor embebido, el portal escucha
  // únicamente en localhost. El listener se mantiene listo y el repositorio
  // corta el acceso inmediatamente cuando el administrador deshabilita el portal.
  if (!RUNTIME.worker && mode !== 'client'
      && require('./src/verticals').activeVerticalId() === 'tech') {
    try {
      _publicPortalServer = require('./src/main/service-portal').startServicePortalServer({
        repo: serviceOrdersRepo,
        businessId: currentBusinessId() || 'principal',
        port: Number(settingsRepo.get('service_public_port')) || 8787,
        onLog: (lvl, msg, extra) => {
          try { (lvl === 'error' ? logError : logInfo)('service-portal', msg, extra); } catch {}
        },
      });
    } catch (e) { logWarn('service-portal', 'No pudo iniciar: ' + e.message); }
  }
}

function _bindProcessErrors() {
  process.on('uncaughtException', (err) => {
    logError('uncaughtException', err?.message || String(err), { stack: err?.stack });
    console.error('[uncaughtException]', err);
  });
  process.on('unhandledRejection', (reason) => {
    logError('unhandledRejection', reason?.message || String(reason), { stack: reason?.stack });
    console.error('[unhandledRejection]', reason);
  });
}

function _launchBusinessWorker({ business, port }) {
  const args = [];
  if (!app.isPackaged) args.push(__dirname);
  args.push(
    '--velo-service-worker',
    `--velo-root-data-dir=${DATA_DIR}`,
    `--velo-data-dir=${business.dataDir}`,
    `--velo-business-id=${business.id}`,
    `--velo-worker-port=${port}`,
    '--disable-gpu',
  );
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return spawn(process.execPath, args, {
    env,
    windowsHide: true,
    stdio: app.isPackaged ? 'ignore' : 'inherit',
  });
}

// ── Reporte diario a VELO Control (Fase D, conectividad F3) ──────────────────
// Versión, modo, licencia y uso de e-CF del mes; nunca clientes ni montos. Si la
// cuenta del cliente está al día, Cloud devuelve una licencia renovada corta que
// se instala solo después de verificarla. Reporta al abrir, una vez al día, al
// despertar la PC y cuando el usuario pulsa «Conectar ahora»; si falla, reintenta
// en una hora. Apagado: settings control_report_enabled='0'.
const _controlReport = { running: null, timer: null, lastAttemptAt: null, lastError: null };
// La última conexión buena es de este equipo (junto a su licencia), no de la base que
// comparten las terminales con el Servidor.
function _controlReportStatePath() { return path.join(DATA_DIR, 'control-report.json'); }
function _controlReportLastOk() {
  try { return JSON.parse(fs.readFileSync(_controlReportStatePath(), 'utf8')).lastOkAt || null; } catch { return null; }
}
function _saveControlReportLastOk(iso) {
  try { fs.writeFileSync(_controlReportStatePath(), JSON.stringify({ lastOkAt: iso }), { mode: 0o600 }); }
  catch (e) { logWarn('control-report', 'No se pudo guardar la última conexión: ' + e.message); }
}
function _controlReportAvailable() {
  return !((!app.isPackaged && process.env.VELO_CONTROL_REPORT !== '1') || RUNTIME.headless);
}
function _controlReportStatus() {
  return {
    available: _controlReportAvailable(),
    enabled: settingsRepo.get('control_report_enabled') !== '0',
    running: !!_controlReport.running,
    lastOkAt: _controlReportLastOk(),
    lastAttemptAt: _controlReport.lastAttemptAt,
    lastError: _controlReport.lastError,
  };
}
function _runControlReport() {
  if (_controlReport.running) return _controlReport.running;
  _controlReport.running = (async () => {
    const controlReport = require('./lib/control-report');
    try {
      if (!_controlReportAvailable()) return { ok: false, skipped: true, error: 'Disponible solo en la versión instalada.' };
      if (settingsRepo.get('control_report_enabled') === '0') return { ok: false, skipped: true, error: 'La conexión está apagada en este equipo.' };
      const status = getLicenseStatus(DATA_DIR, requiredLicenseProduct());
      if (!status.licenseKey || !status.machineId) return { ok: false, skipped: true, error: 'Este equipo no tiene licencia activa.' };
      const configuredMode = settingsRepo.get('connection_mode') || 'local';
      const report = controlReport.buildReport({
        db, licenseKey: status.licenseKey, machineId: status.machineId, appVersion: app.getVersion(),
        mode: ['local', 'server', 'client'].includes(configuredMode) ? configuredMode : 'local',
        today: require('./lib/dates').todayStr(),
      });
      const apiUrl = process.env.VELO_CLOUD_API_URL || require('./lib/cloud-direct').DEFAULT_API_URL;
      _controlReport.lastAttemptAt = new Date().toISOString();
      const result = await controlReport.sendReport({ apiUrl, report });
      if (!result.ok) {
        _controlReport.lastError = controlReport.failureText(result);
        logWarn('control-report', 'No se pudo reportar a VELO Control', { status: result.status || null, offline: !!result.offline });
        return { ok: false, error: _controlReport.lastError };
      }
      _controlReport.lastError = null;
      _saveControlReportLastOk(new Date().toISOString());
      if (!result.license || !controlReport.shouldInstall(status.expiry, result.license, require('./license').parseLicense)) return { ok: true };
      const activation = activateLicense(DATA_DIR, result.license, requiredLicenseProduct());
      if (!activation.ok) {
        logWarn('control-report', 'VELO Control envió una licencia que no se pudo instalar: ' + activation.error);
        return { ok: true, error: 'La licencia renovada no se pudo instalar. Contacta a tu proveedor.' };
      }
      try { audit(null, 'VELO Control', 'licencia_renovada', 'license', null, `Licencia renovada hasta ${activation.expiry}`); } catch {}
      logInfo('control-report', 'Licencia renovada por VELO Control', { expiry: activation.expiry });
      return { ok: true, renewedUntil: activation.expiry };
    } catch (e) {
      _controlReport.lastError = 'No se pudo conectar.';
      logWarn('control-report', 'No se pudo reportar a VELO Control: ' + e.message);
      return { ok: false, error: _controlReport.lastError };
    }
  })().finally(() => { _controlReport.running = null; });
  return _controlReport.running;
}
function _scheduleControlReport(delayMs) {
  if (!_controlReportAvailable()) return;
  if (_controlReport.timer) clearTimeout(_controlReport.timer);
  _controlReport.timer = setTimeout(async () => {
    const result = await _runControlReport();
    // Si se apagó o no hay licencia, se vuelve a mirar al día siguiente.
    _scheduleControlReport(require('./lib/control-report').nextDelayMs(result.skipped ? { ok: true } : result));
  }, delayMs);
  if (_controlReport.timer.unref) _controlReport.timer.unref();
}
function _startControlReport() {
  if (!_controlReportAvailable()) return;
  _scheduleControlReport(2 * 60 * 1000);
  try {
    require('electron').powerMonitor.on('resume', () => {
      if (!require('./lib/control-report').shouldReportOnResume(_controlReportLastOk())) return;
      // Un minuto para que vuelva la red después de despertar.
      _scheduleControlReport(60 * 1000);
    });
  } catch (e) { logWarn('control-report', 'No se pudo escuchar el despertar de la PC: ' + e.message); }
}

ipcMain.handle('license:controlStatus', async () => {
  try { return { ok: true, data: _controlReportStatus() }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('license:controlConnect', async () => {
  try {
    const result = await _runControlReport();
    // Un intento a mano reinicia el calendario: al día siguiente si salió bien, en una hora si no.
    if (!result.skipped) _scheduleControlReport(require('./lib/control-report').nextDelayMs(result));
    return { ok: true, data: { ...result, status: _controlReportStatus() } };
  } catch (e) { return { ok: false, error: e.message }; }
});

function _scheduleAutoBackups() {
  const runAutoBackup = async () => {
    try {
      const dbInst = require('./database').getDB();
      if (!dbInst) return;
      const p = await createAutoBackup(currentDataDir(), dbInst, 10);
      console.log('[Backup] Automático creado:', p);
    } catch (e) {
      console.error('[Backup] Automático falló:', e.message);
    }
  };
  setTimeout(runAutoBackup, 30000);
  setInterval(runAutoBackup, 6 * 60 * 60 * 1000);
}

function _scheduleServiceMessaging() {
  const processDue = async () => {
    try {
      // Modo consulta del corte: los mensajes los envía VELO Cloud.
      if (require('./lib/cloud-cutover-freeze').isFrozen()) return;
      if (String(settingsRepo.get('service_messaging_mode') || 'assisted') !== 'whatsapp_cloud') return;
      if (!fs.existsSync(_whatsAppTokenPath())) return;
      const row = db.prepare(`SELECT * FROM service_message_queue WHERE status IN ('pending','failed')
        AND attempts<5 AND datetime(scheduled_at)<=datetime('now','localtime') ORDER BY scheduled_at,id LIMIT 1`).get();
      if (!row) return;
      db.prepare("UPDATE service_message_queue SET status='processing',attempts=attempts+1,updated_at=datetime('now','localtime') WHERE id=?").run(row.id);
      const rawPhone = String(row.destination || '').replace(/\D/g,'');
      const phone = rawPhone.length===10 ? `1${rawPhone}` : rawPhone;
      const provider = await _sendWhatsAppCloud({
        version:String(settingsRepo.get('service_whatsapp_graph_version') || ''),
        phoneNumberId:String(settingsRepo.get('service_whatsapp_phone_number_id') || ''),
        token:fs.readFileSync(_whatsAppTokenPath(),'utf8').trim(),to:phone,message:row.message,
      }).catch(error=>({ok:false,error:error.message,status:'network_error'}));
      db.prepare(`UPDATE service_message_queue SET status=?,provider_message_id=?,provider_error=?,
        submitted_at=CASE WHEN ? THEN datetime('now','localtime') ELSE submitted_at END,
        updated_at=datetime('now','localtime') WHERE id=?`).run(provider.ok?'submitted':'failed',
        String(provider.messageId||''),String(provider.error||'').slice(0,1000),provider.ok?1:0,row.id);
    } catch (e) { logWarn('service-messaging','Cola automática: '+e.message); }
  };
  const initial=setTimeout(processDue,45000); initial.unref?.();
  const interval=setInterval(processDue,60000); interval.unref?.();
}

async function _configureInstalledServerConsole({ attempts = 10 } = {}) {
  if (!app.isPackaged || RUNTIME.headless) return;
  const marker = path.join(process.resourcesPath, 'server-edition.json');
  if (!fs.existsSync(marker)) return;
  let port = 8443;
  try {
    const parsed = JSON.parse(fs.readFileSync(marker, 'utf8'));
    port = Number(parsed.port) || port;
  } catch {}

  let terminalId = settingsRepo.get('terminal_id');
  if (!terminalId) {
    terminalId = require('crypto').randomUUID();
    settingsRepo.set('terminal_id', terminalId);
  }
  // La consola del servidor es técnicamente otra terminal del servicio. Se deja
  // configurada antes del bootstrap para que nunca opere por accidente en una
  // copia local si el servicio todavía está arrancando.
  settingsRepo.set('connection_mode', 'client');
  settingsRepo.set('connection_server_ip', '127.0.0.1');
  settingsRepo.set('connection_server_port', String(port));
  settingsRepo.set('connection_business_id', settingsRepo.get('connection_business_id') || 'principal');

  const { localBootstrap } = require('./src/main/net-client');
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const result = await localBootstrap({ port, terminalId, name: 'Consola del servidor', timeoutMs: 2500 });
    if (result?.ok && result.data?.accessKey) {
      settingsRepo.set('connection_access_key', result.data.accessKey);
      settingsRepo.set('connection_server_port', String(result.data.port || port));
      logInfo('server-service', 'Consola local enlazada al servicio', { terminalId, port });
      return;
    }
    if (!result?.offline && result?.error === 'FORBIDDEN' && settingsRepo.get('connection_access_key')) return;
    if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, 500));
  }
  if (attempts > 1) logWarn('server-service', 'La consola quedó en modo cliente pero el bootstrap local aún no respondió', { port });
}

app.whenReady().then(async () => {
  // El supervisor es un proceso sin ventana ni base abierta: escucha en el
  // puerto público y mantiene un worker SQLite aislado por cada negocio.
  if (RUNTIME.service) {
    initLogger(DATA_DIR);
    _bindProcessErrors();
    try {
      const { startServerService } = require('./src/main/server-service');
      _serverService = startServerService({
        rootDataDir: DATA_DIR,
        launchWorker: _launchBusinessWorker,
        onLog: (lvl, msg, extra) => {
          try { (lvl === 'error' ? logError : lvl === 'warn' ? logWarn : logInfo)('server-service', msg, extra); } catch {}
        },
      });
      logInfo('server-service', `Servicio ${_runtimeProductName()} iniciado — v${APP_VERSION}`, {
        dataDir: DATA_DIR,
        port: _serverService.port,
      });
    } catch (e) {
      logError('server-service', 'No pudo iniciar: ' + e.message, { stack: e.stack });
      app.exit(1);
    }
    return;
  }

  // Cargar API key de Claude (necesita userData, disponible solo aquí)
  _loadApiKey();

  // Logger persistente + manejadores globales de error (Fase 2)
  initLogger(DATA_DIR);
  logInfo('app', `${_runtimeProductName()} iniciando — v${APP_VERSION}`);
  _bindProcessErrors();

  try {
    if (!RUNTIME.worker) {
      if (_serverEditionMarker()) {
        // La consola del servicio usa la raíz únicamente como almacén de
        // configuración del dispositivo; el negocio real siempre llega por RPC.
        ACTIVE_DATA_DIR = DATA_DIR;
        ACTIVE_BUSINESS_ID = null;
      } else {
        const active = businessCtx.resolveActiveBusiness(DATA_DIR);
        ACTIVE_DATA_DIR = active.dataDir || DATA_DIR;
        ACTIVE_BUSINESS_ID = active.businessId || null;
      }
    }
    db = initDB(currentDataDir());
    initVersioning(db, currentDataDir());
    ensureUppercasePersistence();
    // VELO SUITE: espejar el vertical COMPILADO a settings (autoridad = el build).
    // Aditivo e idempotente; en VELO POS siempre 'auto_parts'. No altera negocio.
    try { settingsRepo.set('business_vertical', require('./src/verticals').activeVerticalId()); }
    catch (e) { logWarn('suite', 'no se pudo fijar business_vertical: ' + e.message); }
    if (require('./src/verticals').activeVerticalId() === 'tech') {
      try { require('./lib/tech-catalog').ensureTechInitialCatalog(db, settingsRepo); }
      catch (e) { logWarn('suite', 'no se pudo preparar el catálogo TECH: ' + e.message); }
    }
    await _configureInstalledServerConsole();
    if (ACTIVE_BUSINESS_ID) {
      logInfo('business', 'Negocio activo al iniciar', {
        businessId: ACTIVE_BUSINESS_ID,
        dataDir: ACTIVE_DATA_DIR,
      });
    }
    // Multi-terminal: configura el puente y (solo en modo servidor) arranca el RPC.
    // Una configuración fallida no puede habilitar operación con otra fuente de datos.
    setupMultiTerminal();
    if (_rpcServer?.server && !_rpcServer.server.listening) {
      await new Promise((resolve,reject) => {
        const ready = () => { _rpcServer.server.removeListener('error',failed); resolve(); };
        const failed = error => { _rpcServer.server.removeListener('listening',ready); reject(error); };
        _rpcServer.server.once('listening',ready); _rpcServer.server.once('error',failed);
      });
    }
    // Corte a Cloud: un negocio congelado abre en modo consulta (después del
    // arranque, que solo hace mantenimiento idempotente de la base).
    try {
      const frozen = require('./lib/cloud-cutover-freeze').applyIfMarked(db, currentDataDir());
      if (frozen) logInfo('cloud-cutover', 'Negocio en modo consulta (corte a Cloud)', { frozenAt: frozen.frozenAt, dataDir: currentDataDir() });
    } catch (e) {
      // Nunca abrir con escritura un negocio que no se pudo confirmar.
      logError('cloud-cutover', 'No se pudo aplicar el modo consulta: ' + e.message);
      dialog.showErrorBox('Modo consulta', 'No se pudo abrir el negocio en modo consulta: ' + e.message);
      app.quit();
      return;
    }
  } catch (e) {
    logError('DB', 'Error al inicializar: ' + e.message);
    console.error('[DB] Error al inicializar:', e);
    if (!RUNTIME.headless) dialog.showErrorBox('Error de base de datos', e.message);
    app.exit(1);
    return;
  }
  if (RUNTIME.worker) {
    logInfo('server-service', 'Worker de negocio listo', {
      businessId: RUNTIME.businessId || 'principal',
      port: RUNTIME.workerPort,
      dataDir: currentDataDir(),
    });
    _scheduleAutoBackups();
    _scheduleServiceMessaging();
    return;
  }
  createWindow();
  _startControlReport();
  // Verificar actualizaciones 8 segundos después del arranque,
  // cuando la ventana ya está completamente cargada y visible.
  setTimeout(() => setupAutoUpdater(), 8000);

  // ── Backup automático asíncrono (Fase 1) ──────────────────────
  // Corre en background con db.backup() (no bloquea ventas). Uno al arrancar
  // (tras 30s para no competir con la carga inicial) y luego cada 6 horas.
  // Cualquier fallo se registra pero nunca interrumpe la operación del POS.
  _scheduleAutoBackups();
  _scheduleServiceMessaging();
});

app.on('window-all-closed', () => {
  if (RUNTIME.headless) return;
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (RUNTIME.headless) return;
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// Cierre limpio
app.on('before-quit', () => {
  isQuitting = true; // cualquier quit programático (update/menú) omite el diálogo
  if (_syncStream) { try { _syncStream.close(); } catch {} _syncStream = null; }
  if (_rpcServer) { try { _rpcServer.close(); } catch {} _rpcServer = null; }
  if (_serverService) { try { _serverService.close(); } catch {} _serverService = null; }
  if (_publicPortalServer) { try { _publicPortalServer.close(); } catch {} _publicPortalServer = null; }
  const dbInst = require('./database').getDB();
  if (dbInst) dbInst.close();
});
// ── Superadmin — recuperar contraseña de esta máquina ──
ipcMain.handle('auth:getSuperPass', async (_, { requestUserId } = {}) => {
  // Solo accesible para usuarios con rol superadmin.
  // Retorna información de la máquina para soporte técnico.
  // La contraseña maestra es fija y la conoce solo el vendedor.
  try {
    if (requestUserId) {
      const reqUser = authRepo.findById(requestUserId);
      if (!reqUser || reqUser.role !== 'superadmin') {
        return { ok: false, error: 'Sin permisos' };
      }
    }
    const os       = require('os');
    const cpuModel = os.cpus()[0]?.model || 'cpu';
    const hostname = os.hostname();
    return { ok: true, hostname, cpu: cpuModel };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ── Importar — análisis con Claude AI ────────
ipcMain.handle('importar:analyzeWithAI', async (_, { headers, rows, tipo, campos }) => {
  try {
    // Usar los campos enviados desde el cliente o calcularlos
    const camposStr = campos || (tipo === 'productos'
      ? 'name (Nombre, requerido), code (Código), barcode (Código barras), price (Precio venta, requerido), cost (Costo), wholesale (Precio mayor), stock (Stock), stock_min (Stock mínimo), category (Categoría), brand (Marca), unit (Unidad), description (Descripción)'
      : tipo === 'clientes'
      ? 'name (Nombre, requerido), phone (Teléfono), email (Email), rnc (RNC/Cédula), address (Dirección), credit_limit (Límite crédito), balance (Deuda actual), credit_days (Días crédito), credit_due (Fecha vencimiento), status (Estado)'
      : tipo === 'ventas'
      ? 'date (Fecha, requerido), customer_name (Cliente), total (Total, requerido), payment_method (Método pago), product_name (Producto), qty (Cantidad), unit_price (Precio unitario), subtotal (Subtotal), tax_amt (ITBIS), discount_pct (Descuento %), ncf (NCF), cajero (Cajero), type (Tipo doc)'
      : tipo === 'cuentas_cobrar'
      ? 'customer_name (Cliente, requerido), balance (Deuda, requerido), credit_limit (Límite crédito), credit_due (Fecha vencimiento), credit_days (Días crédito), status (Estado), phone (Teléfono), rnc (RNC)'
      : tipo === 'proveedores'
      ? 'name (Nombre, requerido), contact (Contacto), phone (Teléfono), email (Email), rnc (RNC), address (Dirección), notes (Notas)'
      : tipo === 'compras'
      ? 'supplier_name (Proveedor, requerido), product_name (Producto, requerido), unit_cost (Costo unitario, requerido), qty (Cantidad, requerido), date (Fecha), notes (Notas)'
      : tipo === 'gastos'
      ? 'description (Descripción, requerido), total (Monto, requerido), date (Fecha), category (Categoría), payment_method (Método pago), supplier_name (Proveedor), notes (Notas), status (Estado)'
      : 'name (Nombre, requerido)');

    const muestra = rows.slice(0, 5);
    const prompt = `Eres un experto en migración de datos para sistemas POS en República Dominicana.
Analiza este archivo y mapea sus columnas a los campos de Velo POS.

Columnas encontradas: ${headers.join(', ')}

Muestra de datos (primeras ${muestra.length} filas):
${JSON.stringify(muestra, null, 2)}

Tipo de importación: ${tipo}
Campos disponibles en Velo POS: ${camposStr}

REGLAS IMPORTANTES:
1. Sé flexible: busca la columna que MÁS se parezca a cada campo aunque el nombre sea diferente.
2. Para "name/nombre": busca articulo, producto, descripcion, item, nombre, name, NOMBRE, ARTICULO, cliente, razon_social.
3. Para "price/precio": busca precio_venta, precio, price, PVP, valor, importe, monto.
4. Para "code/codigo": busca codigo, code, id, sku, referencia, barcode.
5. Para "stock": busca cantidad, existencia, stock, qty, inventario.
6. Para "date/fecha": busca fecha, date, created_at, fecha_venta, fecha_compra — detecta formatos dd/mm/yyyy, yyyy-mm-dd, mm/dd/yyyy.
7. Para "total/monto": busca total, monto, importe, valor, amount.
8. Para "phone/telefono": busca telefono, tel, phone, celular, movil.
9. Si hay columnas con nombres extraños (__EMPTY_1, COL_1, etc.), analiza los DATOS para inferir contenido.
10. SIEMPRE mapea los campos requeridos aunque la confianza sea baja.
11. Para números con formato especial (RD$1,500.00, 1.500,00), mapéalos igual — el sistema los limpiará.

Responde SOLO con JSON sin comentarios ni markdown:
{
  "mapping": {
    "campo_velo": "ColumnaExactaDelArchivo"
  },
  "confidence": 0.85,
  "notas": "Descripción de lo detectado y ajustes que puede necesitar el usuario"
}

Usa null solo si definitivamente no existe esa información. Prefiere mapear con baja confianza a no mapear.`;

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type':      'application/json',
        'x-api-key':         process.env.ANTHROPIC_API_KEY || '',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model:      'claude-haiku-4-5-20251001',
        max_tokens: 1000,
        messages:   [{ role: 'user', content: prompt }],
      }),
    });

    if (!response.ok) {
      const err = await response.text();
      return { ok: false, error: `Claude API error ${response.status}: ${err.slice(0,200)}` };
    }

    const data   = await response.json();
    const texto  = data.content?.[0]?.text || '';
    const clean  = texto.replace(/```json|```/g, '').trim();
    const parsed = JSON.parse(clean);

    return { ok: true, data: parsed };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});


// ── WhatsApp — abrir en navegador del sistema ──
ipcMain.handle('shell:openExternal', async (_, { url }) => {
  try {
    // SEGURIDAD: solo URLs https:// a dominios conocidos.
    // No usar startsWith: valida protocolo y hostname real para evitar bypass.
    if (!isAllowedExternalUrl(url)) return { ok: false, error: 'URL no permitida' };
    await shell.openExternal(url);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// WhatsApp Desktop primero. Si el protocolo whatsapp:// no está registrado en
// el equipo, caer de forma controlada a wa.me en el navegador.
ipcMain.handle('shell:openWhatsApp', async (_, payload = {}) => {
  try {
    const urls = buildWhatsAppUrls(payload);
    try {
      await shell.openExternal(urls.appUrl);
      return { ok: true, target: 'app' };
    } catch {
      await shell.openExternal(urls.webUrl);
      return { ok: true, target: 'web' };
    }
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('shell:showItemInFolder', async (_, { path: filePath } = {}) => {
  try {
    const allowedRoot = path.resolve(app.getPath('temp'), 'velo-pos-whatsapp');
    const resolvedPath = filePath ? path.resolve(String(filePath)) : '';
    const isAllowed = resolvedPath === allowedRoot || resolvedPath.startsWith(`${allowedRoot}${path.sep}`);
    if (!isAllowed || !fs.existsSync(resolvedPath)) {
      return { ok: false, error: 'El archivo PDF ya no está disponible' };
    }
    shell.showItemInFolder(resolvedPath);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ══════════════════════════════════════════════
// IPC — CUENTAS FINANCIERAS (BANCOS)
// ══════════════════════════════════════════════
// Gobierno contable (Fase 2): las mutaciones de contabilidad/bancos solo las hacen
// admin/superadmin. El módulo ya está oculto para cajeros en la UI; esto es defensa
// en profundidad en el backend. NOTA: los asientos AUTOMÁTICOS (venta/abono/gasto)
// pasan por accountingRepo.* directamente (hooks), no por estos handlers, así que
// no se ven afectados por esta guarda.
function _requireAccountingRole(requestUserId) {
  try {
    const u = _moduleAuthorizedUser(requestUserId, 'bancos');
    return u;
  } catch {
    try { return _moduleAuthorizedUser(requestUserId, 'contabilidad'); }
    catch { return null; }
  }
}
const _NO_ACCT_ROLE = { ok: false, error: 'Solo administradores pueden modificar contabilidad y bancos' };

registerBankingHandlers({
  ipcMain,
  getDb: () => require('./database').getDB(),
  financialAccountsRepo,
  bankReconRepo,
  audit,
  requireAccountingRole: _requireAccountingRole,
  noAcctRole: _NO_ACCT_ROLE,
  normalizeFinAcct: _normalizeFinAcct,
  normalizeFinMov: _normalizeFinMov,
});

ipcMain.handle('accounting:getAccounts', async () => {
  try {
    return { ok: true, data: accountingRepo.getAccounts() };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:getAccountByCode', async (_, { code }) => {
  try {
    return { ok: true, data: accountingRepo.getAccountByCode(code) };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:createAccount', async (_, { data, requestUserId }) => {
  try {
    if (!_requireAccountingRole(requestUserId)) return _NO_ACCT_ROLE;
    const account = accountingRepo.createAccount(data);
    audit.log(requestUserId, 'accounting_account_create', `Cuenta contable creada: ${data.code} - ${data.name}`);
    return { ok: true, data: account };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:updateAccount', async (_, { id, data, requestUserId }) => {
  try {
    if (!_requireAccountingRole(requestUserId)) return _NO_ACCT_ROLE;
    accountingRepo.updateAccount(id, data);
    audit.log(requestUserId, 'accounting_account_update', `Cuenta contable actualizada: ${id}`);
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:deleteAccount', async (_, { id, requestUserId }) => {
  try {
    if (!_requireAccountingRole(requestUserId)) return _NO_ACCT_ROLE;
    accountingRepo.deleteAccount(id);
    audit.log(requestUserId, 'accounting_account_delete', `Cuenta contable eliminada: ${id}`);
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:getConfig', async () => {
  try {
    return { ok: true, data: accountingRepo.getConfig() };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:setConfig', async (_, { key, value, requestUserId }) => {
  try {
    if (!_requireAccountingRole(requestUserId)) return _NO_ACCT_ROLE;
    accountingRepo.setConfig(key, value);
    audit.log(requestUserId, 'accounting_config_set', `Config contable: ${key}=${value}`);
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:createEntry', async (_, { data, requestUserId }) => {
  try {
    if (!_requireAccountingRole(requestUserId)) return _NO_ACCT_ROLE;
    // Translate UI field names → repo field names
    const repoData = {
      date:          data.date,
      concept:       data.description || data.concept,
      reference:     data.reference   || '',
      source_module: data.type        || data.source_module || 'manual',
      source_id:     data.source_id   || null,
      lines:         data.lines,
      notes:         data.notes       || '',
      userId:        data.created_by  || requestUserId,
      status:        data.status      || 'confirmado',
    };
    const entry = accountingRepo.createEntry(repoData);
    audit.log(requestUserId, 'accounting_entry_create', `Asiento creado: ${entry.number}`);
    return { ok: true, data: entry };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:getEntries', async (_, { from, to, type, source_module, status, includeHistory, limit } = {}) => {
  try {
    return { ok: true, data: accountingRepo.getEntries({
      from, to, source_module: source_module || type, status,
      includeHistory: includeHistory === true, limit,
    }) };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:getEntryById', async (_, { id }) => {
  try {
    return { ok: true, data: accountingRepo.getEntryById(id) };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:reverseEntry', async (_, { id, reason, requestUserId }) => {
  try {
    if (!_requireAccountingRole(requestUserId)) return _NO_ACCT_ROLE;
    const reversed = accountingRepo.reverseEntry(id, requestUserId, reason);
    audit.log(requestUserId, 'accounting_entry_reverse', `Asiento anulado: ${id}. Razón: ${reason}`);
    return { ok: true, data: reversed };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:deleteEntry', async (_, { id, reason, requestUserId }) => {
  try {
    if (!_requireAccountingRole(requestUserId)) return _NO_ACCT_ROLE;
    const removed = accountingRepo.deleteEntry(id, requestUserId, reason);
    audit.log(requestUserId, 'accounting_entry_delete', `Asiento retirado: ${id}. Motivo: ${reason}`);
    return { ok: true, data: removed };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:getLedger', async (_, { accountId, from, to } = {}) => {
  try {
    const rows = accountingRepo.getLedger({ accountId, from, to });
    // Build enriched ledger with running balance
    let running = 0;
    const lines = rows.map(r => {
      running += (r.debit || 0) - (r.credit || 0);
      return {
        date:            r.date,
        entry_number:    r.number,
        description:     r.concept || r.description || '',
        debit:           r.debit   || 0,
        credit:          r.credit  || 0,
        running_balance: running,
      };
    });
    const totalDebit  = rows.reduce((s, r) => s + (r.debit  || 0), 0);
    const totalCredit = rows.reduce((s, r) => s + (r.credit || 0), 0);
    const first       = rows[0];
    return { ok: true, data: {
      account:         { id: accountId, code: first?.code, name: first?.account_name },
      lines,
      total_debit:     totalDebit,
      total_credit:    totalCredit,
      closing_balance: running,
    }};
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:getTrialBalance', async (_, { asOf, from, to } = {}) => {
  try {
    const rows = accountingRepo.getTrialBalance({ from, to: asOf || to });
    const data = rows.map(r => ({
      code:   r.code,
      name:   r.name,
      type:   r.type,
      debit:  r.net_debit  || 0,
      credit: r.net_credit || 0,
    }));
    return { ok: true, data };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:getIncomeStatement', async (_, { from, to } = {}) => {
  try {
    const rpt = accountingRepo.getIncomeStatement({ from, to });
    return { ok: true, data: {
      revenue_items:   (rpt.revenues || []).map(r => ({ name: r.name, amount: r.net })),
      cogs_items:      (rpt.costs    || []).map(r => ({ name: r.name, amount: r.net })),
      expense_items:   (rpt.expenses || []).map(r => ({ name: r.name, amount: r.net })),
      total_revenue:   rpt.totalRev   || 0,
      total_cogs:      rpt.totalCost  || 0,
      total_expenses:  rpt.totalExp   || 0,
      gross_profit:    rpt.grossProfit|| 0,
      net_income:      rpt.netIncome  || 0,
    }};
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:getBalanceSheet', async (_, { asOf, to } = {}) => {
  try {
    const rpt = accountingRepo.getBalanceSheet({ to: asOf || to });
    return { ok: true, data: {
      asset_items:       (rpt.assets      || []).map(r => ({ code: r.code, name: r.name, balance: r.net })),
      liability_items:   (rpt.liabilities || []).map(r => ({ code: r.code, name: r.name, balance: r.net })),
      equity_items:      (rpt.equity      || []).map(r => ({ code: r.code, name: r.name, balance: r.net })),
      total_assets:      rpt.totalAssets || 0,
      total_liabilities: rpt.totalLiab   || 0,
      total_equity:      rpt.totalEquity || 0,
    }};
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:getDashboardStats', async () => {
  try {
    return { ok: true, data: accountingRepo.getDashboardStats() };
  } catch (e) { return { ok: false, error: e.message }; }
});

// Cuadres auxiliar ↔ mayor (CxC/Inventario/CxP): alerta de descuadre.
ipcMain.handle('accounting:getReconciliation', async () => {
  try {
    return { ok: true, data: accountingRepo.getReconciliation() };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:initializeReconciliation', async (_, { date, requestUserId } = {}) => {
  try {
    if (!_requireAccountingRole(requestUserId)) return _NO_ACCT_ROLE;
    const data = accountingRepo.initializeReconciliation({ date, userId: requestUserId });
    audit.log(requestUserId, 'accounting_reconciliation_initialize',
      `Saldos auxiliares inicializados${data.entry?.number ? `: ${data.entry.number}` : ''}`);
    return { ok: true, data };
  } catch (e) { return { ok: false, error: e.message }; }
});

// Reporte 606 (compras/gastos con NCF — formato DGII preliminar).
ipcMain.handle('accounting:get606', async (_, { from, to } = {}) => {
  try {
    return { ok: true, data: accountingRepo.get606({ from, to }) };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('accounting:getFiscalWorkpaper', async (_, data = {}) => {
  try { return { ok:true, data:accountingRepo.getFiscalWorkpaper(data) }; }
  catch (e) { return { ok:false,error:e.message }; }
});
ipcMain.handle('accounting:saveFiscalWithholding', async (_, data = {}) => {
  try {
    const reqUser = authRepo.findById(data.requestUserId);
    if (!reqUser || !['admin','superadmin'].includes(reqUser.role)) throw new Error('Solo administración puede registrar retenciones');
    const id = accountingRepo.saveFiscalWithholding(data.data || {}, reqUser.id);
    audit(reqUser.id,reqUser.name,'retencion_fiscal_registrada','fiscal_withholdings',id,
      `${data.data?.tax_kind || ''} · ${data.data?.amount || ''}`);
    return { ok:true,id,data:accountingRepo.getFiscalWorkpaper(data.range || {}) };
  } catch (e) { return { ok:false,error:e.message }; }
});

// Estado de flujo de efectivo (método directo).
ipcMain.handle('accounting:getCashFlow', async (_, { from, to } = {}) => {
  try {
    return { ok: true, data: accountingRepo.getCashFlow({ from, to }) };
  } catch (e) { return { ok: false, error: e.message }; }
});

// ── Activos fijos + depreciación ──────────────
registerAssetHandlers({
  ipcMain,
  fixedAssetsRepo,
  audit,
  requireAccountingRole: _requireAccountingRole,
  noAcctRole: _NO_ACCT_ROLE,
});


ipcMain.handle('accounting:syncHistorical', async (_, { requestUserId } = {}) => {
  try {
    // Obtener ventas no vinculadas a asientos contables y generar asientos retroactivos
    const db = require('./database').getDB();
    const sales = db.prepare(`
      SELECT s.* FROM sales s
      WHERE s.status = 'completed'
      AND NOT EXISTS (
        SELECT 1 FROM accounting_entries ae WHERE ae.source_module = 'venta' AND ae.source_id = s.id
      )
      ORDER BY s.created_at ASC
      LIMIT 500
    `).all();

    let created = 0, failed = 0;
    for (const sale of sales) {
      try {
        // BUGFIX: antes se pasaba sale.id (número) a un método que espera { saleId }
        // → saleId=undefined → el sync NUNCA generaba asientos (no-op silencioso).
        if (accountingRepo.generateSaleEntry({ saleId: sale.id, userId: requestUserId })) created++;
      } catch (e) { failed++; console.error(`[accounting:syncHistorical] venta ${sale.id}: ${e.message}`); }
    }

    // Gastos (criterio devengado): reconoce gasto + CxP (devengo) y salda con
    // cada pago. El devengo omite gastos con asiento legacy 'gasto' (no duplica).
    const expenses = db.prepare(`
      SELECT id FROM expenses
      WHERE type IN ('gasto','activo','reembolso')
        AND status NOT IN ('borrador','rechazado','anulado')
      ORDER BY created_at ASC LIMIT 1000
    `).all();
    for (const exp of expenses) {
      try {
        if (accountingRepo.generateExpenseAccrualEntry({ expenseId: exp.id, userId: requestUserId })) created++;
      } catch (e) { failed++; console.error(`[accounting:syncHistorical] gasto devengo ${exp.id}: ${e.message}`); }
    }
    const expPayments = db.prepare(`
      SELECT id FROM expense_payments WHERE status='pagado' AND amount>0
      ORDER BY created_at ASC LIMIT 1000
    `).all();
    for (const p of expPayments) {
      try {
        if (accountingRepo.generateExpensePaymentEntry({ paymentId: p.id, userId: requestUserId })) created++;
      } catch (e) { failed++; console.error(`[accounting:syncHistorical] gasto pago ${p.id}: ${e.message}`); }
    }

    // Compras recibidas (devengado): Déb Inventario (+ITBIS Acreditable) · Créd
    // CxP. Backfill del valor ya recibido, un asiento por OC.
    const pos = db.prepare(`
      SELECT id, subtotal, tax_amt FROM purchase_orders po
      WHERE status IN ('recibido','parcial')
        AND NOT EXISTS (SELECT 1 FROM accounting_entries ae WHERE ae.source_module='compra' AND ae.source_id=po.id)
      ORDER BY created_at ASC LIMIT 1000
    `).all();
    for (const po of pos) {
      try {
        const items = db.prepare('SELECT qty_received, unit_cost, allocated_extra_cost FROM purchase_items WHERE purchase_order_id=?').all(po.id);
        const base = items.reduce((s, it) => s + ((it.qty_received || 0) * (it.unit_cost || 0)), 0);
        const extra = items.reduce((s, it) => s + (it.allocated_extra_cost || 0), 0);
        const val = base + extra;
        const tax = (po.tax_amt > 0 && po.subtotal > 0) ? (base / po.subtotal) * po.tax_amt : 0;
        if (accountingRepo.generatePurchaseEntry({ poId: po.id, deltaValue: val, deltaTax: tax, receiveSeq: 1, userId: requestUserId })) created++;
      } catch (e) { failed++; console.error(`[accounting:syncHistorical] compra ${po.id}: ${e.message}`); }
    }

    // Revalorizaciones de inventario por cambios manuales de costo. Excluye
    // compras porque esas ya se contabilizan por generatePurchaseEntry().
    const priceAdjustments = db.prepare(`
      SELECT h.id FROM product_price_history h
      WHERE COALESCE(h.source,'manual') != 'compra'
        AND ABS(COALESCE(h.cost_delta,0)) >= 0.005
        AND ABS(COALESCE(h.stock_value_delta,0)) >= 0.005
        AND COALESCE(h.stock_at_change,0) > 0
        AND h.accounting_entry_id IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM accounting_entries ae
          WHERE ae.source_module='inventario_valor' AND ae.source_id=h.id
        )
      ORDER BY h.created_at ASC, h.id ASC
      LIMIT 1000
    `).all();
    for (const h of priceAdjustments) {
      try {
        if (accountingRepo.generateInventoryRevaluationEntry({ historyId: h.id, userId: requestUserId })) created++;
      } catch (e) { failed++; console.error(`[accounting:syncHistorical] ajuste inventario ${h.id}: ${e.message}`); }
    }

    // Abonos (pagos de clientes) no vinculados → Débito Caja/Banco · Crédito CxC.
    // generatePaymentEntry ignora monto 0 y el marcador "Saldo inicial importado".
    const payments = db.prepare(`
      SELECT p.id FROM payments p
      WHERE p.amount > 0 AND (p.note IS NULL OR p.note != 'Saldo inicial importado')
      AND NOT EXISTS (SELECT 1 FROM accounting_entries ae WHERE ae.source_module='abono' AND ae.source_id=p.id)
      ORDER BY p.created_at ASC LIMIT 500
    `).all();
    for (const pay of payments) {
      try {
        if (accountingRepo.generatePaymentEntry({ paymentId: pay.id, userId: requestUserId })) created++;
      } catch (e) { failed++; console.error(`[accounting:syncHistorical] abono ${pay.id}: ${e.message}`); }
    }

    // Reconciliar anulaciones: reversar asientos cuyo origen (venta/gasto) fue
    // anulado DESPUÉS de sincronizarse. Sin esto, los estados financieros
    // sobreestiman ingresos/gastos de operaciones ya anuladas.
    let reversed = 0;
    const staleEntries = db.prepare(`
      SELECT ae.id FROM accounting_entries ae
      WHERE ae.status='confirmado' AND ae.source_module IN ('venta','gasto','gasto_dev','gasto_pago') AND ae.source_id IS NOT NULL
        AND (
          (ae.source_module='venta' AND EXISTS(SELECT 1 FROM sales s    WHERE s.id=ae.source_id AND s.status='cancelled'))
          OR
          (ae.source_module IN ('gasto','gasto_dev','gasto_pago') AND EXISTS(SELECT 1 FROM expenses e WHERE e.id=ae.source_id AND e.status='anulado'))
        )
    `).all();
    for (const ae of staleEntries) {
      try {
        accountingRepo.reverseEntry(
          ae.id, requestUserId || 0,
          'Origen anulado (reconciliación de sincronización)',
          { allowSystem: true }
        );
        reversed++;
      }
      catch (e) { failed++; console.error(`[accounting:syncHistorical] reversar asiento ${ae.id}: ${e.message}`); }
    }

    audit.log(requestUserId || 0, 'accounting_sync_historical', `Sincronización: ${created} generados, ${reversed} reversados, ${failed} fallidos`);
    return { ok: true, data: { created, reversed, failed } };
  } catch (e) { return { ok: false, error: e.message }; }
});

// ── Períodos contables (cierre/bloqueo) ──────────────────────────────────────
ipcMain.handle('accounting:getPeriods', async (_, { requestUserId } = {}) => {
  try {
    if (!_requireAccountingRole(requestUserId)) return _NO_ACCT_ROLE;
    return { ok: true, data: accountingRepo.getPeriods() };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:closePeriod', async (_, { name, dateFrom, dateTo, notes, requestUserId } = {}) => {
  try {
    if (!_requireAccountingRole(requestUserId)) return _NO_ACCT_ROLE;
    if (!dateFrom || !dateTo) return { ok: false, error: 'Rango de fechas requerido' };
    const r = accountingRepo.closePeriod({ name: name || `${dateFrom} a ${dateTo}`, dateFrom, dateTo, notes, userId: requestUserId });
    audit.log(requestUserId, 'accounting_period_close', `Período cerrado: ${dateFrom}..${dateTo}`);
    return r;
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('accounting:reopenPeriod', async (_, { id, reason, requestUserId } = {}) => {
  try {
    // Reabrir es sensible → solo superadmin + motivo.
    const u = requestUserId ? authRepo.findById(requestUserId) : null;
    if (!u || u.role !== 'superadmin') return { ok: false, error: 'Solo el superadmin puede reabrir un período' };
    if (!reason?.trim()) return { ok: false, error: 'El motivo es obligatorio' };
    const r = accountingRepo.reopenPeriod(id, requestUserId, reason);
    audit.log(requestUserId, 'accounting_period_reopen', `Período reabierto: ${id}. Razón: ${reason}`);
    return r;
  } catch (e) { return { ok: false, error: e.message }; }
});
