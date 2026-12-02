// ══════════════════════════════════════════════
// data.js — Estado global del renderer
// Usa window.api (IPC) para todo acceso a datos
// NUNCA accede a localStorage ni a Node directamente
// ══════════════════════════════════════════════

// ── Estado global en memoria ──────────────────
let user        = null;   // usuario autenticado
let page        = 'dash'; // página actual
let sbSm        = false;  // sidebar colapsado
let cajaOpen    = false;  // caja abierta
let cajaSession = null;   // sesión de caja activa

// ── Cache en memoria (se recarga via IPC) ─────
const DB = {
  products:  [],
  customers: [],
  sales:     [],
  caja:      [],
  payments:  [],
  settings:  {},
  financialAccounts: [],
  salespeople: [],
  activeBusiness: null,
  // Alias para compatibilidad con módulos viejos
  get clients() { return this.customers; },
  get users()   { return window._cachedUsers || []; },
};

// Usuario de la sesión del renderer. Antes cada módulo tenía su propia copia
// (_cajaUser, _cfgUser, _eUser, _sUser, _vUser, _cndUser); ahora hay una sola.
function sessionUser() {
  if (window._currentUser) return window._currentUser;
  try { return JSON.parse(sessionStorage.getItem('vp_user')); } catch { return null; }
}

// ── Fechas del NEGOCIO (America/Santo_Domingo) ────────────────
// Una sola fuente para main y renderer: ver src/js/business-dates.js.
// Nunca usar toISOString() para una fecha de negocio: en RD, de 20:00 a
// medianoche devuelve el día siguiente y la venta queda fechada en el futuro.
// Se define al inicio porque newInvObj() ya necesita today() al cargar.
const BUSINESS_TIME_ZONE = VeloBusinessDates.BUSINESS_TIME_ZONE;
const localDateStr = (date = new Date()) => VeloBusinessDates.localDateStr(date);
const localMonthStr = (date = new Date()) => VeloBusinessDates.localMonthStr(date);
const today = () => localDateStr();

// Hora actual HH:MM
const nowt = () =>
  new Date().toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit' });

// Formatear fecha legible
const fdate = d =>
  d ? new Date(d + 'T12:00').toLocaleDateString('es-DO', {
    day: '2-digit', month: 'short', year: 'numeric'
  }) : '—';

// Sumar N días a YYYY-MM-DD (calendario puro, sin zonas horarias)
function addDays(date, n) {
  return VeloBusinessDates.addDaysStr(date, n);
}

// Diferencia en días (calendario puro, sin zonas horarias)
function daysDiff(dateA, dateB) {
  return VeloBusinessDates.daysBetween(dateA, dateB);
}

// ── Número de factura mostrable (helper global) ───────────────
// Prioridad: correlativo documental → número histórico importado → id interno.
// Acepta objetos de venta (s), factura pendiente (f), pago con JOIN (p) o
// match de búsqueda por artículo (m); reconoce los alias equivalentes de cada campo.
// `fallbackRef` (opcional) se usa antes del id interno — p.ej. la referencia de
// importación de una factura sin número real todavía. Devuelve con '#' incluido.
// NOTA: se define en data.js (carga primero) para estar disponible en TODOS los
// módulos (clientes, ventas, pos, reportes, plantillas, print).
function facturaLabel(o, fallbackRef) {
  if (!o) return fallbackRef || '';
  const documentFmt = o.document_number_fmt || o.sale_document_number_fmt;
  if (documentFmt) return documentFmt;
  const fmt = o.numero_factura_fmt || o.sale_numero_factura_fmt || o.numFact;
  if (fmt) return '#' + fmt;
  const num = o.numero_factura != null ? o.numero_factura : o.sale_numero_factura;
  if (num != null && num !== '') return '#' + String(num).padStart(8, '0');
  if (fallbackRef) return fallbackRef;
  const id = o.id != null ? o.id : (o.sale_id != null ? o.sale_id : o.saleId);
  return '#' + String(id != null ? id : '').padStart(5, '0');
}

function documentTypeLabel(o) {
  if (o?.correction_kind === 'product_addition') return 'Documento de aumento';
  if (o?.correction_kind === 'debit_note') return 'Nota de débito';
  const kind = o?.document_kind || '';
  const byKind = {
    factura_contado: 'Factura al contado',
    factura_credito: 'Factura a crédito',
    cotizacion: 'Cotización',
    nota_credito: 'Nota de crédito',
    nota_debito: 'Nota de débito',
    abono: 'Abono',
    recibo: 'Recibo',
    pago_proveedor: 'Pago a proveedor',
    pago_gasto_externo: 'Pago de gasto a persona externa',
    conduce: 'Conduce',
    reporte: 'Reporte',
  };
  if (byKind[kind]) return byKind[kind];
  if (o?.type === 'cotizacion') return 'Cotización';
  if (o?.type === 'devolucion') return 'Nota de crédito';
  return 'Factura';
}

function reciboLabel(o) {
  if (!o) return '';
  if (o.document_number_fmt) return o.document_number_fmt;
  const n = o.numero_recibo != null ? o.numero_recibo : o.id;
  return n != null ? `REC-${String(n).padStart(6, '0')}` : '';
}

// "Histórico" en Velo significa exclusivamente importado desde otro sistema.
// La antigüedad de un registro nativo nunca lo convierte en histórico.
function isImportedRecord(record) {
  return !!String(record?.import_source || '').trim()
    || String(record?.cajero || '').trim() === 'Importación histórica'
    || String(record?.note || '').trim() === 'Saldo inicial importado';
}

function paymentAllocationsOf(payment) {
  if (Array.isArray(payment?.allocations) && payment.allocations.length) {
    return payment.allocations;
  }
  if (!payment?.sale_id) return [];
  return [{
    sale_id: payment.sale_id,
    amount: payment.amount,
    document_number_fmt: payment.sale_document_number_fmt || '',
    numero_factura: payment.sale_numero_factura,
    numero_factura_fmt: payment.sale_numero_factura_fmt || '',
    ncf: payment.sale_ncf || '',
  }];
}

function paymentAllocationLabel(allocation) {
  return facturaLabel({
    id: allocation?.sale_id,
    document_number_fmt: allocation?.document_number_fmt,
    numero_factura: allocation?.numero_factura,
    numero_factura_fmt: allocation?.numero_factura_fmt,
  });
}

function paymentInvoiceSummary(payment) {
  const allocations = paymentAllocationsOf(payment);
  if (!allocations.length) {
    return isImportedRecord(payment) ? 'Saldo importado' : 'Saldo no vinculado';
  }
  if (allocations.length === 1) return paymentAllocationLabel(allocations[0]);
  return `${allocations.length} facturas`;
}

// Nombre legible y estable para PDFs de clientes:
// PrimerNombre-PrimerApellido-NUMERO-DOCUMENTO.pdf
function clientDocumentFilename(customerName, documentNumber, fallback = 'Documento') {
  const customer = customerName && typeof customerName === 'object' ? customerName : null;
  const displayName = customer
    ? (customer.customer_type === 'company'
      ? (customer.trade_name || customer.customer_trade_name || customer.name || customer.customer_name)
      : (customer.name || customer.customer_name))
    : customerName;
  const words = String(displayName || '').trim().split(/\s+/).filter(Boolean);
  const firstName = words[0] || 'Cliente';
  const legalSuffix = /^(SRL|S\.?R\.?L\.?|SA|S\.?A\.?|EIRL|E\.?I\.?R\.?L\.?)$/i;
  const firstSurname = customer?.customer_type === 'company'
    ? (words.find((word, index) => index > 0 && !legalSuffix.test(word)) || '')
    : (words.length >= 4 ? words[2] : (words[1] || ''));
  const clean = value => String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return [clean(firstName), clean(firstSurname), clean(documentNumber)]
    .filter(Boolean).join('-') || clean(fallback) || 'Documento';
}

// Etiqueta de la factura ORIGINAL de una devolución/nota de crédito.
// Usa el número real de la venta original (original_numero_factura_fmt, provisto
// por getById/getAll) y cae al id interno (original_sale_id) solo si no existe.
function facturaLabelOriginal(sale) {
  if (!sale) return '';
  return facturaLabel({
    document_number_fmt: sale.original_document_number_fmt,
    numero_factura_fmt: sale.original_numero_factura_fmt,
    numero_factura:     sale.original_numero_factura,
    id:                 sale.original_sale_id,
  });
}

// ── Configuración del negocio ─────────────────
// Se carga desde settings al iniciar
let CFG = {
  biz:          'Velo POS',
  rnc:          '',
  addr:         '',
  phone:        '',
  itbis:        0,
  invoiceTaxToggleEnabled: false,
  fiscalEnabled:           false,
  module_gastos:           '0',
  module_sucursales:       '0',
  module_vehiculos:        '0',
  module_mantenimiento:    '0',
  module_envios:           '0',
  module_ncf_avanzado:     '0',
  module_multi_negocio:    '0',
  module_contabilidad:     '0',
  module_vendedores:       '0',
  module_preventa:         '1',
  activeBusinessId:        '',
  activeBusinessName:      '',
  connectionMode:          'local',
  businessCloseTime:       '',
  cashCloseRequiredAfterHours: '0',
};

// ── Denominaciones de billetes RD$ ────────────
const DENS = [2000,1000,500,200,100,50,25,10,5,1];

// ── Categorías ────────────────────────────────
// Se cargan desde SQLite en loadAppData()
// Fallback a categorías de auto parts si la DB aún no cargó
let CATS = [
  'Filtros','Eléctrico','Frenos','Suspensión',
  'Motor','Lubricantes','Encendido','Enfriamiento','Otros'
];
let appDataLoadGeneration = 0;

async function reloadCategories() {
  try {
    const r = await window.api.categories.getAll();
    if (r?.ok && r.data?.length) {
      CATS = r.data.map(c => c.name);
    }
  } catch {}
}

// ══════════════════════════════════════════════
// CARGAR DATOS INICIALES (IPC)
// Carga lo mínimo necesario al arrancar.
// Cada módulo recarga lo que necesita bajo demanda.
// ══════════════════════════════════════════════
async function loadAppData() {
  const loadGeneration = ++appDataLoadGeneration;
  try {
    // ── OPTIMIZACIÓN: Carga en 2 fases ────────────────────────────
    // Fase 1: crítico — lo que el usuario ve primero (productos + settings)
    // Fase 2: secundario — en background sin bloquear la UI
    // Resiliencia multi-terminal: en modo cliente estas llamadas se reenvían al
    // servidor; con .catch evitamos que un fallo de red rompa el arranque (el
    // preflight ya bloquea el caso servidor-caído, esto es defensa en profundidad).
    const [products, settings, activeBusinessRes] = await Promise.all([
      window.api.products.getAll({ requestUserId: window._currentUser?.id }).catch(() => null),
      window.api.settings.getAll().catch(() => null),
      window.api.business?.getActive
        ? window.api.business.getActive().catch(() => null)
        : Promise.resolve(null),
    ]);

    // Si otra recarga comenzó mientras esperábamos, este snapshot ya es viejo
    // y no debe sobrescribir datos más recientes.
    if (loadGeneration !== appDataLoadGeneration) return;

    DB.products = products || [];
    DB.settings = settings || {};
    DB.activeBusiness = activeBusinessRes?.data || null;

    // Aplicar configuración inmediatamente — la UI ya puede renderizar
    if (settings) {
      CFG.biz            = settings.biz_name      || CFG.biz;
      CFG.rnc            = settings.biz_rnc       || CFG.rnc;
      CFG.addr           = settings.biz_addr      || CFG.addr;
      CFG.phone          = settings.biz_phone     || CFG.phone;
      CFG.biz_logo       = settings.biz_logo      || '';
      CFG.biz_logo_2     = settings.biz_logo_2    || '';
      CFG.receipt_msg    = settings.receipt_msg   || '¡Gracias por su compra!';
      CFG.print_template = settings.print_template || '';
      CFG.fiscalEnabled        = settings.fiscal_enabled === '1';
      CFG.module_sucursales    = settings.module_sucursales    || '0';
      CFG.module_vehiculos     = settings.module_vehiculos     || '0';
      CFG.module_mantenimiento = settings.module_mantenimiento || '0';
      if (CFG.module_mantenimiento === '1') CFG.module_vehiculos = '1';
      CFG.module_envios        = settings.module_envios        || '0';
      CFG.module_ncf_avanzado  = settings.module_ncf_avanzado  || '0';
      CFG.module_gastos        = settings.module_gastos        || '0';
      CFG.module_multi_negocio = settings.module_multi_negocio || '0';
      CFG.module_contabilidad  = settings.module_contabilidad  || '0';
      CFG.module_vendedores    = settings.module_vendedores    || '0';
      CFG.module_preventa      = settings.module_preventa      || '1';
      CFG.module_crm           = settings.module_crm           || '0';
      CFG.activeBusinessId     = DB.activeBusiness?.id || '';
      CFG.activeBusinessName   = DB.activeBusiness?.name || (CFG.activeBusinessId ? CFG.biz : '');
      CFG.connectionMode       = settings.connection_mode || CFG.connectionMode || 'local';
      CFG.businessCloseTime    = settings.business_close_time || '';
      CFG.cashCloseRequiredAfterHours = settings.cash_close_required_after_hours || '0';
      // Combustibles a mostrar en el banner del topbar (JSON array de grados).
      // Vacío/ausente → el banner cae al default (premium) y su localStorage.
      CFG.banner_fuels         = settings.banner_fuels || '';

      // Permisos por rol — qué roles pueden acceder a cada módulo
      CFG.module_gastos_roles        = settings.module_gastos_roles        || 'admin';
      CFG.module_contabilidad_roles  = settings.module_contabilidad_roles  || 'admin';
      CFG.module_vendedores_roles    = settings.module_vendedores_roles    || 'admin';
      CFG.module_preventa_roles      = settings.module_preventa_roles      || 'admin,cajero';
      CFG.module_crm_roles           = settings.module_crm_roles           || 'admin';
      CFG.barcode_enabled_roles      = settings.barcode_enabled_roles      || 'admin';
      CFG.module_sucursales_roles    = settings.module_sucursales_roles    || 'admin';
      CFG.module_vehiculos_roles     = settings.module_vehiculos_roles     || 'admin';
      CFG.module_mantenimiento_roles = settings.module_mantenimiento_roles || 'admin';
      CFG.module_envios_roles        = settings.module_envios_roles        || 'admin,cajero';
      CFG.module_ncf_avanzado_roles  = settings.module_ncf_avanzado_roles  || 'admin';
      CFG.fiscal_enabled_roles       = settings.fiscal_enabled_roles       || 'admin';
      CFG.itbis = parseFloat(settings.tax_pct) || 18;
      // Regla del negocio, no del cajero: el carrito la usa para mostrar el
      // mismo desglose que se guardará en la factura.
      CFG.charges_taxable = settings.charges_taxable === '1';
      CFG.invoiceTaxToggleEnabled = settings.pos_invoice_tax_toggle === '1';
      window._bcEnabled = settings.barcode_enabled === '1' || settings.barcode_enabled === true;

      // Carga GENÉRICA de módulos: copia a CFG CUALQUIER setting 'module_*'
      // (activación y '*_roles'). Así módulos como Conduce —o cualquiera nuevo—
      // persisten su activación al reiniciar sin tener que listarlos uno por uno.
      // (Antes: module_conduce no se cargaba y desaparecía del sidebar al cerrar.)
      Object.keys(settings).forEach(k => {
        if (k.indexOf('module_') === 0 && CFG[k] === undefined) CFG[k] = settings[k];
        if (k.indexOf('permission_') === 0) CFG[k] = settings[k];
      });
    }

    // Verificar caja — necesario antes de mostrar POS
    await chkCaja();

    // Fase 2: cargar el resto en background sin bloquear
    Promise.allSettled([
      window.api.customers.getAll(),
      window.api.cash.getSessions(),
      window.api.users.getAll(),
      window.api.customers.getAllPayments
        ? window.api.customers.getAllPayments({ limit: PAYMENTS_WINDOW }).catch(() => [])
        : Promise.resolve([]),
      window.api.salespeople?.getAll
        ? window.api.salespeople.getAll({ status:'activo', commercialOnly:true }).catch(() => ({ok:false,data:[]}))
        : Promise.resolve({ok:false,data:[]}),
      window.api.customers.getWalkInPurchases?.() || Promise.resolve([]),
    ]).then(results => {
      if (loadGeneration !== appDataLoadGeneration) return;
      const [customers, sessions, users, payments, sellers, walkIn] = results;
      if (users.status === 'fulfilled') window._cachedUsers = users.value || [];
      if (customers.status === 'fulfilled') DB.customers = customers.value || [];
      if (walkIn.status === 'fulfilled') DB.walkInPurchases = walkIn.value || [];
      if (sessions.status === 'fulfilled') DB.caja = sessions.value || [];
      if (payments.status === 'fulfilled') {
        DB.payments = payments.value || [];
        DB.paymentsComplete = DB.payments.length < PAYMENTS_WINDOW;
      }
      if (sellers.status === 'fulfilled') DB.salespeople = sellers.value?.data || [];
      const rejected = results.filter(item => item.status === 'rejected');
      if (rejected.length) {
        console.warn('[loadAppData phase2]', `${rejected.length} consulta(s) secundaria(s) fallaron`);
      }
    }).catch(e => console.warn('[loadAppData phase2]', e));

    // Fase 2 también: ventas de hoy y categorías
    reloadSales({ range: 'today' }).catch(() => {});
    reloadCategories().catch(() => {});
    reloadFinancialAccounts().catch(() => {});

    // No vaciar aquí los datos de la fase 2. Ese bloque se ejecutaba justo
    // después de lanzar Promise.all() y creaba una carrera: clientes, abonos y
    // sesiones podían aparecer, desaparecer y volver a aparecer según la
    // velocidad del disco o de la red. Conservamos el cache previo hasta que la
    // consulta secundaria entregue un snapshot completo y coherente.
    DB.customers = DB.customers || [];
    DB.caja      = DB.caja      || [];
    DB.payments  = DB.payments  || [];
    DB.sales     = DB.sales     || [];

    // (CFG ya aplicado en Fase 1 — ver arriba)

  } catch (e) {
    console.error('[loadAppData]', e);
  }
}

async function reloadProducts() {
  return _coalesceReload('products', async () => {
    DB.products = await window.api.products.getAll({ requestUserId: window._currentUser?.id }) || [];
    return DB.products;
  });
}

// Cuentas financieras (Bancos y Cuentas) — cacheadas para el cobro (selección de
// cuenta en transferencia) y para la plantilla A4 (datos bancarios en factura).
async function reloadFinancialAccounts() {
  try {
    const r = await window.api.financial?.getAll?.();
    DB.financialAccounts = (r?.ok ? r.data : (Array.isArray(r) ? r : [])) || [];
  } catch { DB.financialAccounts = DB.financialAccounts || []; }
  return DB.financialAccounts;
}

async function reloadCustomers() {
  return _coalesceReload('customers', async () => {
    const [customers, walkIn] = await Promise.all([
      window.api.customers.getAll(),
      window.api.customers.getWalkInPurchases?.() || Promise.resolve([]),
    ]);
    DB.customers = customers || [];
    DB.walkInPurchases = walkIn || [];
    return DB.customers;
  });
}

// Un repintado completo del módulo devolvía la vista al tope y perdía el foco
// del campo activo: una acción en el medio de una tabla larga descolocaba al
// usuario aunque el dato ya estuviera correcto. Se conserva la posición y el
// foco alrededor del repintado. No aplica a navegar entre módulos: ahí empezar
// arriba es lo correcto.
function veloRepaint(render) {
  const page = document.getElementById('page');
  const scrollTop = page ? page.scrollTop : 0;
  const scrollLeft = page ? page.scrollLeft : 0;
  const active = document.activeElement;
  const activeId = active && active.id ? active.id : '';
  const selectionStart = activeId && typeof active.selectionStart === 'number'
    ? active.selectionStart : null;
  const restore = () => {
    const target = document.getElementById('page');
    if (target && (scrollTop || scrollLeft)) {
      // El contenedor anima su scroll; restaurar debe ser instantáneo.
      const previous = target.style.scrollBehavior;
      target.style.scrollBehavior = 'auto';
      target.scrollTop = scrollTop;
      target.scrollLeft = scrollLeft;
      target.style.scrollBehavior = previous;
    }
    if (!activeId) return;
    const again = document.getElementById(activeId);
    if (!again || typeof again.focus !== 'function') return;
    again.focus();
    if (selectionStart != null && typeof again.setSelectionRange === 'function') {
      try { again.setSelectionRange(selectionStart, selectionStart); } catch {}
    }
  };
  let result;
  try {
    result = render();
  } finally {
    if (result && typeof result.then === 'function') result.then(restore).catch(restore);
    else restore();
  }
  return result;
}

// Varias acciones seguidas disparaban la MISMA recarga en paralelo. Una
// consulta ya en vuelo se comparte en vez de repetirse contra la base.
const _reloadInFlight = new Map();
// Cuándo se refrescó por última vez cada ámbito. El aviso de mutación en modo
// local llega justo después de que la propia acción ya recargó lo suyo; sin
// esta marca, cada acción costaría el doble.
const _scopeRefreshedAt = new Map();
const SYNC_ECHO_WINDOW_MS = 700;
function _scopeJustRefreshed(scope) {
  const at = _scopeRefreshedAt.get(scope);
  return !!at && (Date.now() - at) < SYNC_ECHO_WINDOW_MS;
}
function _coalesceReload(key, run) {
  const pending = _reloadInFlight.get(key);
  if (pending) return pending;
  const promise = Promise.resolve().then(run)
    .then(value => { _scopeRefreshedAt.set(key, Date.now()); return value; })
    .finally(() => _reloadInFlight.delete(key));
  _reloadInFlight.set(key, promise);
  return promise;
}

// Solo Ventas, Clientes y Caja muestran abonos. Recargar los de todo el
// historial cuando ninguna de esas pantallas está abierta bloqueaba el proceso
// principal sin que nadie viera el resultado; se marca pendiente y se recupera
// al entrar a una pantalla que sí los use.
const PAYMENT_SCREENS = new Set(['ventas', 'clientes', 'caja']);
// El historial de abonos crece para siempre. En memoria se sostiene solo una
// ventana de los más recientes. Caja ya no depende de ella —consulta los abonos
// de su sesión— y el detalle de un cliente tiene su propia consulta, así que la
// ventana solo cubre búsquedas puntuales. El historial completo se pide cuando
// una pantalla lo necesita de verdad, y ahí queda cargado.
const PAYMENTS_WINDOW = 500;
let _paymentsStale = false;
async function reloadPayments({ force = false, complete = false } = {}) {
  const active = (typeof page !== 'undefined') ? page : null;
  if (!force && !complete && active && !PAYMENT_SCREENS.has(active)) {
    _paymentsStale = true;
    return DB.payments || [];
  }
  const wantComplete = complete || DB.paymentsComplete === true;
  return _coalesceReload(wantComplete ? 'payments-all' : 'payments', async () => {
    const limit = wantComplete ? 0 : PAYMENTS_WINDOW;
    const rows = window.api.customers.getAllPayments
      ? (await window.api.customers.getAllPayments({ limit }) || [])
      : [];
    DB.payments = rows;
    // Si la ventana no se llenó, ya es el historial completo.
    DB.paymentsComplete = wantComplete || rows.length < PAYMENTS_WINDOW;
    _paymentsStale = false;
    return DB.payments;
  });
}

// La llama el router antes de pintar una pantalla que muestra abonos.
async function ensurePaymentsFresh() {
  if (!_paymentsStale) return DB.payments || [];
  return reloadPayments({ force: true });
}

// La llaman las pantallas que pueden consultar cualquier fecha del historial.
async function ensurePaymentsComplete() {
  if (DB.paymentsComplete === true && !_paymentsStale) return DB.payments || [];
  return reloadPayments({ force: true, complete: true });
}

// Alias de compatibilidad que espera el resto de los módulos. Vive aparte
// porque Caja y Dashboard consultan sus propias ventas y tienen que verlas
// exactamente igual que el historial de Ventas.
function normalizeSaleRow(s) {
  return {
    ...s,
    clientId:     s.customer_id    || s.clientId,
    clientName:   s.customer_name  || s.clientName  || 'Consumidor Final',
    clientCedula: s.customer_rnc   || s.clientCedula || '',
    pay:          s.payment_method || s.pay          || 'efectivo',
    date:         (s.sale_date     || s.date || '').split('T')[0].split(' ')[0],
    time:         s.created_at
      ? new Date(s.created_at).toLocaleTimeString('es-DO',
          { hour: '2-digit', minute: '2-digit' })
      : (s.time || ''),
    itbis:        s.tax_amt        || s.itbis        || 0,
    disc:         s.discount_pct   || s.disc         || 0,
    discAmt:      s.discount_amt   || s.discAmt      || 0,
    cajaId:       s.cash_session_id|| s.cajaId,
    // items_summary viene como "Producto x2 | Otro x1"; se conserva el arreglo
    // real cuando el backend ya lo trajo.
    items: s.items || [],
  };
}

let salesLoadGeneration = 0;
async function reloadSales(filters = {}) {
  // Para el historial completo (range:'all') subimos el límite por defecto:
  // antes se cortaba en 200 y el usuario no veía todas sus ventas. El render
  // incremental del frontend evita que traer más filas congele la UI.
  // El backend soporta offset para paginar más allá de este tope si hiciera falta.
  const f = { ...filters };
  if ((f.range === 'all' || !f.range) && f.limit == null) f.limit = 1000;
  const generation = ++salesLoadGeneration;
  const sales = await window.api.sales.getAll(f) || [];
  const normalized = sales.map(normalizeSaleRow);

  // Si el usuario cambió de período mientras esperaba, la respuesta anterior
  // no puede sobrescribir la página más reciente ni provocar un repintado doble.
  if (generation !== salesLoadGeneration) return DB.sales;
  DB.sales = normalized;
  _scopeRefreshedAt.set('sales', Date.now());

  // Sincronizar con compat
  if (window._syncDB) window._syncDB({ sales: DB.sales });
  return DB.sales;
}

// ══════════════════════════════════════════════
// SYNC EN TIEMPO REAL (Fase C, multi-terminal)
// ══════════════════════════════════════════════
// El main avisa "cambió el scope X" cuando otra terminal muta datos compartidos.
// Aquí SOLO re-consultamos al servidor (fuente de verdad) y refrescamos de forma
// DIRIGIDA: nunca re-renderizamos el POS entero ni tocamos el carrito del cajero;
// como mucho se repinta la grilla de productos o la tabla del listado abierto.
// Debounce: una ráfaga de avisos colapsa en un solo refresco.
let _syncPending = new Set();
let _syncTimer = null;
async function _applyRemoteSync() {
  const s = _syncPending; _syncPending = new Set(); _syncTimer = null;
  const at = (typeof page !== 'undefined') ? page : null;
  // Eco de la propia acción: si el ámbito se refrescó hace un instante por la
  // ruta explícita del módulo, volver a consultarlo sería trabajo duplicado.
  ['products', 'customers', 'sales'].forEach(scope => {
    if (s.has(scope) && _scopeJustRefreshed(scope)) s.delete(scope);
  });
  if (!s.size) return;
  try {
    if (s.has('products')) {
      await reloadProducts();
      if (at === 'pos'        && typeof renderPOSGrid   === 'function') renderPOSGrid();
      else if (at === 'inventario' && typeof renderInvTable === 'function') renderInvTable();
    }
    if (s.has('customers')) {
      await Promise.all([reloadCustomers(), reloadPayments()]);
      if (at === 'clientes' && typeof renderCliTable === 'function') renderCliTable();
      if (at === 'caja' && typeof renderCaja === 'function') veloRepaint(() => renderCaja(document.getElementById('page')));
    }
    if (s.has('sales')) {
      await reloadSales({ range: (typeof ventasRange !== 'undefined' ? ventasRange : 'today') });
      if (at === 'ventas' && typeof renderVentasTable === 'function') renderVentasTable();
    }
    if (s.has('checkout_orders') && typeof preventaHandleSync === 'function') {
      await preventaHandleSync();
    }
  } catch (e) { console.error('[sync]', e); }
}
function _onRemoteSync(data) {
  const scopes = data && Array.isArray(data.scopes) ? data.scopes : null;
  if (!scopes || !scopes.length) return;
  scopes.forEach(sc => _syncPending.add(sc));
  if (_syncTimer) return;
  // Un aviso local no atravesó la red y puede atenderse antes; el de otra
  // terminal conserva su ventana para agrupar la ráfaga en un solo refresco.
  _syncTimer = setTimeout(_applyRemoteSync, data && data.local ? 120 : 250);
}
try {
  if (window.api && window.api.sync && typeof window.api.sync.onChanged === 'function') {
    window.api.sync.onChanged(_onRemoteSync);
  }
} catch { /* sin multi-terminal → nunca llega ningún evento */ }

// ══════════════════════════════════════════════
// TERMINAL (multi-terminal) — identidad estable de esta máquina
// ══════════════════════════════════════════════
let TERMINAL_ID = '';
async function ensureTerminalId() {
  if (TERMINAL_ID) return TERMINAL_ID;
  try {
    const info = await window.api.app.getTerminalInfo();
    if (info && info.ok) {
      TERMINAL_ID = info.terminalId || '';
      if (typeof CFG !== 'undefined') { CFG.terminalId = TERMINAL_ID; CFG.connectionMode = info.mode || 'local'; }
    }
  } catch { /* si falla, TERMINAL_ID queda '' → comportamiento local histórico */ }
  return TERMINAL_ID;
}

// ══════════════════════════════════════════════
// CAJA
// ══════════════════════════════════════════════
async function chkCaja() {
  // Caja por terminal: cada máquina consulta SU caja abierta. Sin terminalId
  // (no cargado aún) degrada al comportamiento histórico (caja global).
  const terminalId = await ensureTerminalId();
  const [session, sessions] = await Promise.all([
    window.api.cash.getOpen({ terminalId }),
    window.api.cash.getSessions().catch(() => null),
  ]);
  cajaOpen    = !!session;
  cajaSession = session || null;
  if (Array.isArray(sessions)) DB.caja = sessions;
}

// ══════════════════════════════════════════════
// POS — MÚLTIPLES FACTURAS
// ══════════════════════════════════════════════
function newInvObj(id) { return window.VeloPOSModules.documentState.newInvoice(id, today); }

const posDocumentState = window.VeloPOSModules.documentState.createWorkspace({ createInvoice: newInvObj });
// Fachadas para HTML y consumidores legados; el almacenamiento pertenece al dueño.
Object.defineProperties(globalThis, {
 invoices: { configurable: true, get: () => posDocumentState.invoices, set: value => { posDocumentState.invoices = value; } },
 activeInvoice: { configurable: true, get: () => posDocumentState.activeInvoice, set: value => { posDocumentState.activeInvoice = value; } },
 invCounter: { configurable: true, get: () => posDocumentState.counter, set: value => { posDocumentState.counter = value; } },
});

const POS_WORKSPACE_RECOVERY_PREFIX = 'velo.pos.workspace.v1';
const POS_DRAFTS_PREFIX = 'velo.pos.drafts.v1';
let _posWorkspaceRecoveryUser = '';
let _posWorkspaceSaveTimer = null;

function _posWorkspaceUserKey() {
  const id = Number((window._currentUser || user)?.id) || 0;
  const businessId = String(
    CFG?.activeBusinessId || CFG?.business_id || DB?.settings?.active_business_id || 'principal'
  ).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60) || 'principal';
  return id ? `${POS_WORKSPACE_RECOVERY_PREFIX}:business:${businessId}:user:${id}` : '';
}

function _posDraftsUserKey() {
  const workspaceKey = _posWorkspaceUserKey();
  return workspaceKey ? workspaceKey.replace(POS_WORKSPACE_RECOVERY_PREFIX, POS_DRAFTS_PREFIX) : '';
}

function posListDrafts() {
  const key = _posDraftsUserKey();
  if (!key || !window.localStorage) return [];
  try {
    const rows = JSON.parse(window.localStorage.getItem(key) || '[]');
    return (Array.isArray(rows) ? rows : [])
      .filter(row => row?.id && row?.invoice)
      .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  } catch { return []; }
}

function posSaveDraft(inv) {
  if (!inv || (!(inv.cart || []).length && !(inv.charges || []).length)) return null;
  const key = _posDraftsUserKey();
  if (!key || !window.localStorage) return null;
  try {
    const rows = posListDrafts();
    const draftId = String(inv.draftId || `draft-${Date.now()}-${Math.random().toString(36).slice(2,8)}`);
    const now = Date.now();
    const invoice = _posWorkspaceCleanInvoice(inv, 1);
    invoice.draftId = draftId;
    invoice.draftSavedAt = now;
    const row = { id: draftId, createdAt: Number(inv.draftCreatedAt) || now, updatedAt: now, invoice };
    const index = rows.findIndex(item => item.id === draftId);
    if (index >= 0) rows[index] = row;
    else rows.unshift(row);
    window.localStorage.setItem(key, JSON.stringify(rows.slice(0, 50)));
    inv.draftId = draftId;
    inv.draftCreatedAt = row.createdAt;
    inv.draftSavedAt = now;
    return row;
  } catch (error) {
    console.warn('[POS] No se pudo guardar el borrador:', error?.message || error);
    return null;
  }
}

function posDeleteDraft(draftId) {
  const key = _posDraftsUserKey();
  if (!key || !draftId || !window.localStorage) return false;
  try {
    const rows = posListDrafts();
    const next = rows.filter(row => row.id !== String(draftId));
    if (next.length === rows.length) return false;
    if (next.length) window.localStorage.setItem(key, JSON.stringify(next));
    else window.localStorage.removeItem(key);
    return true;
  } catch (error) {
    console.warn('[POS] No se pudo eliminar el borrador:', error?.message || error);
    return false;
  }
}

function _posWorkspaceCleanInvoice(source, id) {
  const raw = source && typeof source === 'object' ? source : {};
  const clean = {
    ...newInvObj(id),
    ...raw,
    id,
    cart: (Array.isArray(raw.cart) ? raw.cart : []).slice(0, 100).map(item => ({ ...item })),
    charges: (Array.isArray(raw.charges) ? raw.charges : []).slice(0, 20).map(charge => ({
      description: String(charge?.description || '').slice(0, 120),
      amount: Math.max(0, Number(charge?.amount) || 0),
    })).filter(charge => charge.description && charge.amount > 0),
    taxDisabled: raw.itype === 'factura' && raw.taxDisabled === true,
    saleOperationId: '',
    saleSubmitting: false,
    conduceSubmitting: false,
    discMode: raw.discMode === 'amt' ? 'amt' : 'pct',
    discAmtInput: Math.max(0, Number(raw.discAmtInput) || 0),
    discAuthToken: null,
    discApprovedBy: null,
    priceChangeAuthToken: null,
    priceChangeAuthExpiresAt: 0,
    priceChangeApprovedBy: null,
    creditLimitAuthToken: '',
    creditLimitAuthExpiresAt: 0,
    creditLimitApprovedBy: null,
    creditLimitAuthCustomerId: null,
    creditLimitAuthAmount: 0,
  };
  delete clean.checkoutOrderId;
  delete clean.checkoutOrderNumber;
  delete clean.checkoutLocked;
  return clean;
}

function posPersistWorkspaceNow(expectedKey = '') {
  const currentKey = _posWorkspaceUserKey();
  if (expectedKey && expectedKey !== currentKey) return false;
  const key = expectedKey || currentKey;
  if (!key || !window.localStorage) return false;
  try {
    const activeSource = invoices[activeInvoice];
    const recoverableSources = (invoices || [])
      .filter(inv => !inv?.checkoutOrderId && ((inv?.cart || []).length || (inv?.charges || []).length))
      .slice(0, 20);
    const activeRecovered = Math.max(0, recoverableSources.findIndex(inv => inv === activeSource));
    const recoverable = recoverableSources
      .map((inv, index) => _posWorkspaceCleanInvoice(inv, index + 1));
    if (!recoverable.length) {
      window.localStorage.removeItem(key);
      return true;
    }
    window.localStorage.setItem(key, JSON.stringify({
      version: 1,
      savedAt: Date.now(),
      activeInvoice: activeRecovered,
      invoices: recoverable,
    }));
    return true;
  } catch (error) {
    console.warn('[POS] No se pudo guardar la recuperación de tickets:', error?.message || error);
    return false;
  }
}

function posScheduleWorkspaceSave() {
  clearTimeout(_posWorkspaceSaveTimer);
  const key = _posWorkspaceUserKey();
  _posWorkspaceSaveTimer = setTimeout(() => posPersistWorkspaceNow(key), 80);
}

function posRestoreWorkspace() {
  const key = _posWorkspaceUserKey();
  if (!key || !window.localStorage || _posWorkspaceRecoveryUser === key) return 0;
  _posWorkspaceRecoveryUser = key;
  try {
    const payload = JSON.parse(window.localStorage.getItem(key) || 'null');
    const age = Date.now() - Number(payload?.savedAt || 0);
    if (!payload || payload.version !== 1 || age < 0 || age > 30 * 24 * 60 * 60 * 1000) {
      if (payload) window.localStorage.removeItem(key);
      return 0;
    }
    const restored = (Array.isArray(payload.invoices) ? payload.invoices : [])
      .filter(inv => !inv?.checkoutOrderId && ((inv?.cart || []).length || (inv?.charges || []).length))
      .slice(0, 20)
      .map((inv, index) => _posWorkspaceCleanInvoice(inv, index + 1));
    if (!restored.length) {
      window.localStorage.removeItem(key);
      return 0;
    }
    posDocumentState.restore(restored, payload.activeInvoice);
    return restored.length;
  } catch (error) {
    console.warn('[POS] Recuperación de tickets descartada:', error?.message || error);
    try { window.localStorage.removeItem(key); } catch {}
    return 0;
  }
}

window.addEventListener?.('beforeunload', posPersistWorkspaceNow);

function currentInv() { return posDocumentState.current(); }

function addInvoice() { return posDocumentState.add(); }

function renumberInvoices() { return posDocumentState.renumber(); }

function removeInvoice(idx) { return posDocumentState.remove(idx); }

function resetInvoices() { return posDocumentState.reset(); }

// ══════════════════════════════════════════════
// UTILIDADES
// ══════════════════════════════════════════════

// Formato moneda RD$
const fmt = n =>
  'RD$' + Number(n || 0).toLocaleString('es-DO', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });

// ── Helpers de búsqueda (motor único de todos los buscadores) ──
// Normaliza para comparar texto: minúsculas + quita tildes/acentos.
// "FAÑA" → "fana", "José" → "jose", "ESCAÑO" → "escano".
// Así "faña", "fana", "FAÑA" se encuentran entre sí. Maneja Ñ/Ç/tildes
// que SQLite lower() y un toLowerCase() crudo no equiparan.
// Se llama miles de veces por teclazo sobre los MISMOS textos: el nombre de un
// producto no cambia entre una letra y la siguiente, pero se volvía a descomponer
// en Unicode cada vez. Se recuerda lo ya calculado —misma función, mismo valor,
// sin repetir el trabajo— y la tabla se vacía al llegar al tope para no crecer
// sin techo si algún día se usara con textos siempre distintos.
const SEARCH_NORM_CACHE_LIMIT = 20000;
const _searchNormCache = new Map();
const searchNorm = (s) => {
  const key = String(s == null ? '' : s);
  const remembered = _searchNormCache.get(key);
  if (remembered !== undefined) return remembered;
  const value = key
    .normalize('NFD')              // separa letra + acento
    .replace(/[\u0300-\u036f]/g, '') // elimina los acentos
    .toLowerCase()
    .trim();
  if (_searchNormCache.size >= SEARCH_NORM_CACHE_LIMIT) _searchNormCache.clear();
  _searchNormCache.set(key, value);
  return value;
};

// Extrae solo dígitos de una cadena (para teléfonos/RNC con guiones).
// "809-555-1234" → "8095551234". Devuelve '' si no hay dígitos.
const digitsOf = (s) => String(s == null ? '' : s).replace(/\D/g, '');

// Todas las palabras deben aparecer, sin obligar al usuario a escribirlas en
// el mismo orden del nombre. Una sola palabra conserva la coincidencia parcial.
const matchText = (hay, qNorm) => {
  const query = searchNorm(qNorm);
  if (!query) return true;
  const value = searchNorm(hay);
  return query.split(/\s+/).every(word => value.includes(word));
};

// ¿Coincide por dígitos? GUARDA anti-falso-positivo: si la búsqueda no
// tiene dígitos, devuelve false (no aporta match) en vez de includes('')
// que siempre da true. Este era el bug de "abanico" en Ventas.
const matchDigits = (hay, qDigits) =>
  !!qDigits && digitsOf(hay).includes(qDigits);

// ── DOM helpers ───────────────────────────────
function h(tag, attr, ...ch) {
  const el = document.createElement(tag);
  if (attr) for (const [k, v] of Object.entries(attr)) {
    if (v == null) continue;
    if (k === 'class')                      el.className = v;
    else if (k === 'html')                  el.innerHTML = v;
    else if (k.startsWith('on'))            el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else                                    el.setAttribute(k, v);
  }
  ch.flat(9).forEach(c => {
    if (c == null) return;
    if (typeof c === 'string' || typeof c === 'number') {
      el.appendChild(document.createTextNode(String(c)));
    } else if (c instanceof Node) {
      el.appendChild(c);
    }
    // Ignore anything else (booleans, objects, etc.)
  });
  return el;
}

// Toast
// Velo Experience (F9, igual que Cloud): el aviso se inserta en una región
// persistente que el lector de pantalla anuncia (errores: assertive; los demás:
// polite) y sale con una animación corta (data-leaving en ves.css). La región
// no ocupa espacio: el .toast sigue con position:fixed. Si animationend no
// llega (movimiento reducido, ventana oculta), se retira igual a los 400 ms.
function _toastRegion(t) {
  const isErr = t === 'err';
  const id = isErr ? 'ves-toast-alert' : 'ves-toast-status';
  let host = document.getElementById(id);
  if (!host) {
    host = document.createElement('div');
    host.id = id;
    host.setAttribute('role', isErr ? 'alert' : 'status');
    host.setAttribute('aria-live', isErr ? 'assertive' : 'polite');
    host.setAttribute('aria-atomic', 'false');
    document.body.appendChild(host);
  }
  return host;
}

// Avisos seguidos se apilan en vez de taparse: el más nuevo queda junto al
// borde y cada uno se separa lo que miden los más nuevos, con 8 px entre ellos.
// Se usa margin (no transform, que usan las animaciones de entrada y salida) y
// en los dos lados: vale si la hoja de estilos ancla el aviso abajo o arriba
// (en el celular, arriba cuando hay una ventana abierta).
let _toastSeq = 0;
function _toastRestack() {
  const list = [...document.querySelectorAll('#ves-toast-status > .toast, #ves-toast-alert > .toast')]
    .sort((a, b) => Number(b.dataset.seq) - Number(a.dataset.seq));
  let offset = 0;
  for (const el of list) {
    el.style.marginBottom = el.style.marginTop = offset ? `${offset}px` : '';
    // offsetHeight: alto real, sin la escala de la animación de entrada.
    offset += el.offsetHeight + 8;
  }
}

function toast(msg, t = 'ok') {
  const el = document.createElement('div');
  el.className = 'toast';
  el.style.background =
    t === 'err' ? 'var(--red)' :
    t === 'w'   ? 'var(--amber)' : 'var(--ink)';
  el.textContent = msg;
  el.dataset.seq = String(++_toastSeq);
  _toastRegion(t).appendChild(el);
  _toastRestack();
  setTimeout(() => {
    el.dataset.leaving = 'true';
    const remove = () => {
      if (!el.isConnected) return;
      el.remove();
      _toastRestack();
    };
    el.addEventListener('animationend', remove, { once: true });
    setTimeout(remove, 400);
  }, 3500);
}

// ── Alertas de crédito ────────────────────────
function getCreditAlerts() {
  const td = today();
  // Valida que credit_due sea una fecha YYYY-MM-DD real (evita NaN por datos corruptos)
  const validDue = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
  return DB.customers
    .filter(c => c.balance > 0 && c.id !== 1)
    .map(c => {
      const daysLeft = validDue(c.credit_due) ? daysDiff(td, c.credit_due) : -999;
      const status   = daysLeft < 0 ? 'overdue' : daysLeft <= 5 ? 'soon' : 'ok';
      return { client: c, daysLeft, status };
    })
    .filter(a => a.status !== 'ok')
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

// ══════════════════════════════════════════════
// WHATSAPP — Modal universal
// Intenta WhatsApp Desktop y usa wa.me solo cuando la aplicación no está
// instalada o el protocolo whatsapp:// no está registrado.
// ══════════════════════════════════════════════
function _waPhoneDigits(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 10) return `1${digits}`;
  return digits;
}

function openWhatsAppModal(msg, defPhone = '', clientName = 'cliente', options = {}) {
  // Escapar todo lo dinámico antes de interpolarlo en el HTML del modal —
  // msg/clientName pueden venir de datos del cliente (nombre, notas, etc.)
  const escapedMsg   = _escHtml(msg);
  const escapedName  = _escHtml(clientName);
  const escapedPhone = _escHtml(_waPhoneDigits(defPhone));
  const attachmentPath = String(options.attachmentPath || '');
  const attachmentName = _escHtml(options.attachmentName || 'Documento PDF');

  openModal(`
    <div class="modal-title" style="display:flex;align-items:center;gap:10px">
      <div style="width:36px;height:36px;background:#25D366;border-radius:9px;
                  display:flex;align-items:center;justify-content:center;flex-shrink:0">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="#fff">
          <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/>
          <path d="M12 0C5.373 0 0 5.373 0 12c0 2.124.557 4.118 1.529 5.847L0 24l6.335-1.501A11.934 11.934 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.801 9.801 0 01-5.002-1.367l-.359-.214-3.72.881.896-3.614-.234-.371A9.818 9.818 0 012.182 12C2.182 6.575 6.575 2.182 12 2.182S21.818 6.575 21.818 12 17.425 21.818 12 21.818z"/>
        </svg>
      </div>
      Enviar por WhatsApp
    </div>
    <div class="modal-sub">A: ${escapedName}</div>

    ${attachmentPath ? `
    <div class="card" style="background:var(--green-bg,#ecfdf5);border-color:#86efac;margin-bottom:12px">
      <div style="font-size:12px;font-weight:700;color:#166534">✓ PDF preparado: ${attachmentName}.pdf</div>
      <div style="font-size:11px;color:#4b5563;margin-top:3px">
        Al abrir WhatsApp también mostraremos el archivo en su carpeta. Arrástralo al chat o usa el clip para adjuntarlo.
      </div>
      <button class="btn btn-out btn-sm" style="margin-top:8px" onclick="_waShowAttachment()">
        ${typeof svg === 'function' ? svg('pdf') : ''} Mostrar PDF
      </button>
    </div>` : ''}

    <div class="fg">
      <label class="lbl">Número de WhatsApp</label>
      <div class="inp-ic">
        <div class="ic" style="font-size:11px;font-weight:700;color:var(--muted)">+</div>
        <input class="inp" id="wa-phone-input" type="tel"
               placeholder="18091234567  (con código de país)"
               value="${escapedPhone}"
               onkeydown="if(event.key==='Enter') _waEnviar()"
               style="font-size:15px;font-weight:600;letter-spacing:.5px"/>
      </div>
      <div style="font-size:11px;color:var(--muted2);margin-top:4px">
        República Dominicana: <strong>1809</strong>, <strong>1829</strong> o <strong>1849</strong> + 7 dígitos
      </div>
    </div>

    <div style="margin-top:12px">
      <label class="lbl">Mensaje <span style="font-weight:400;color:var(--muted)">(puedes editarlo antes de abrir WhatsApp)</span></label>
      <textarea class="inp" id="wa-message-input" rows="8" maxlength="4000"
                style="padding:12px;font-size:12px;line-height:1.55;resize:vertical;font-family:var(--mono)">${escapedMsg}</textarea>
    </div>

    <div class="modal-foot">
      <button class="btn btn-out" onclick="closeModal()">Cancelar</button>
      <button class="btn" style="background:#25D366;color:#fff;border-color:#25D366"
              onclick="_waEnviar()">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" style="flex-shrink:0">
          <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/>
          <path d="M12 0C5.373 0 0 5.373 0 12c0 2.124.557 4.118 1.529 5.847L0 24l6.335-1.501A11.934 11.934 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.801 9.801 0 01-5.002-1.367l-.359-.214-3.72.881.896-3.614-.234-.371A9.818 9.818 0 012.182 12C2.182 6.575 6.575 2.182 12 2.182S21.818 6.575 21.818 12 17.425 21.818 12 21.818z"/>
        </svg>
        ${attachmentPath ? 'Abrir WhatsApp y adjuntar PDF' : 'Abrir WhatsApp'}
      </button>
    </div>
  `);

  // Guardar msg para que _waEnviar lo use
  window._waPendingMsg = msg;
  window._waPendingAttachment = attachmentPath;
  setTimeout(() => {
    const inp = document.getElementById('wa-phone-input');
    if (inp) { inp.focus(); inp.select(); }
  }, 100);
}

async function _waShowAttachment() {
  const filePath = window._waPendingAttachment || '';
  if (!filePath || !window.api?.shell?.showItemInFolder) return;
  const result = await window.api.shell.showItemInFolder(filePath);
  if (result?.ok === false) toast(result.error || 'No se pudo mostrar el PDF', 'err');
}

async function _waEnviar() {
  const inp   = document.getElementById('wa-phone-input');
  const phone = _waPhoneDigits(inp?.value);
  const msg   = document.getElementById('wa-message-input')?.value ?? window._waPendingMsg ?? '';

  if (!phone) {
    inp?.classList.add('inp-err');
    toast('Ingresa el número de WhatsApp', 'w');
    return;
  }
  if (phone.length < 10) {
    toast('Número muy corto — incluye el código de país (ej: 18091234567)', 'w');
    return;
  }
  if (phone.length > 15) {
    toast('Número muy largo — verifica el número de WhatsApp', 'w');
    return;
  }

  closeModal();

  if (window._waPendingAttachment) {
    await window.api?.shell?.showItemInFolder?.(window._waPendingAttachment).catch(() => null);
  }
  const result = window.api.shell.openWhatsApp
    ? await window.api.shell.openWhatsApp({ phone, message: msg }).catch(() => ({ ok: false }))
    : await window.api.shell.openExternal(
        'https://wa.me/' + phone + '?text=' + encodeURIComponent(msg)
      ).catch(() => ({ ok: false, target: 'web' }));
  if (result?.ok === false) {
    toast('No se pudo abrir WhatsApp — verifica la instalación o el navegador', 'e');
  } else {
    const destination = result?.target === 'app' ? 'WhatsApp Desktop' : 'WhatsApp Web';
    toast(window._waPendingAttachment
      ? `✓ ${destination} abierto · adjunta el PDF que mostramos en la carpeta`
      : `✓ ${destination} abierto`, 'ok');
  }
}
