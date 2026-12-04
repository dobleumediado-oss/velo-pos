// ══════════════════════════════════════════════
// preload.js — Puente seguro Main ↔ Renderer
// Solo expone lo que el renderer necesita
// NUNCA expone Node.js completo
// ══════════════════════════════════════════════

const { contextBridge, ipcRenderer } = require('electron');

// ── API expuesta al renderer ──────────────────
const api = {

  // ── Auth ──────────────────────────────────
  auth: {
    session:      ()         => ipcRenderer.invoke('auth:session'),
    login:        (data)     => ipcRenderer.invoke('auth:login', data),
    logout:       (data)     => ipcRenderer.invoke('auth:logout', data),
    heartbeat:    (data)     => ipcRenderer.invoke('auth:heartbeat', data),
    authorizePrivilegedAction: (data) => ipcRenderer.invoke('auth:authorizePrivilegedAction', data),
    setPriceChangePassword: (data) => ipcRenderer.invoke('auth:setPriceChangePassword', data),
    getSuperPass: ()         => ipcRenderer.invoke('auth:getSuperPass'),
  },

  // ── Settings ──────────────────────────────
  settings: {
    getAll: ()               => ipcRenderer.invoke('settings:getAll'),
    set:    (data)           => ipcRenderer.invoke('settings:set', data),
  },

  // ── Usuarios ──────────────────────────────
  users: {
    getAll:         ()         => ipcRenderer.invoke('users:getAll'),
    getById:        (id)       => ipcRenderer.invoke('users:getById', id),
    create:         (data)     => ipcRenderer.invoke('users:create', data),
    update:         (data)     => ipcRenderer.invoke('users:update', data),
    setModulePolicy:(data)     => ipcRenderer.invoke('users:setModulePolicy', data),
    changePassword: (data)     => ipcRenderer.invoke('users:changePassword', data),
  },

  // ── Productos ─────────────────────────────
  products: {
    getAll:       (data)     => ipcRenderer.invoke('products:getAll', data),
    getModels:    ()         => ipcRenderer.invoke('products:getModels'),
    create:       (data)     => ipcRenderer.invoke('products:create', data),
    update:       (data)     => ipcRenderer.invoke('products:update', data),
    adjustStock:  (data)     => ipcRenderer.invoke('products:adjustStock', data),
    delete:       (data)     => ipcRenderer.invoke('products:delete', data),
    getMovements: (data)     => ipcRenderer.invoke('products:getMovements', data),
    getPriceHistory: (data)  => ipcRenderer.invoke('products:getPriceHistory', data),
  },

  unitReservations: {
    create: (data) => ipcRenderer.invoke('unitReservations:create', data),
    cancel: (data) => ipcRenderer.invoke('unitReservations:cancel', data),
    list:   (data) => ipcRenderer.invoke('unitReservations:list', data),
  },
  inventoryLedger: {
    query: (data) => ipcRenderer.invoke('inventoryLedger:query', data),
  },
  inventoryTable: {
    meta:       (data) => ipcRenderer.invoke('inventoryTable:meta', data),
    query:      (data) => ipcRenderer.invoke('inventoryTable:query', data),
    setPrefs:   (data) => ipcRenderer.invoke('inventoryTable:setPrefs', data),
    saveView:   (data) => ipcRenderer.invoke('inventoryTable:saveView', data),
    deleteView: (data) => ipcRenderer.invoke('inventoryTable:deleteView', data),
    export:     (data) => ipcRenderer.invoke('inventoryTable:export', data),
    bulkState:  (data) => ipcRenderer.invoke('inventoryTable:bulkState', data),
  },
  inventoryRecs: {
    list:          (data) => ipcRenderer.invoke('inventoryRecs:list', data),
    update:        (data) => ipcRenderer.invoke('inventoryRecs:update', data),
    replenishment: (data) => ipcRenderer.invoke('inventoryRecs:replenishment', data),
  },
  inventoryFinance: {
    overview: (data) => ipcRenderer.invoke('inventoryFinance:overview', data),
  },
  unitImport: {
    template: (data) => ipcRenderer.invoke('unitImport:template', data),
    preview:  (data) => ipcRenderer.invoke('unitImport:preview', data),
    confirm:  (data) => ipcRenderer.invoke('unitImport:confirm', data),
  },
  unitQr: {
    labelData: (data) => ipcRenderer.invoke('unitQr:labelData', data),
    resolve:   (data) => ipcRenderer.invoke('unitQr:resolve', data),
  },
  productUnitProfile: {
    get: (data) => ipcRenderer.invoke('productUnits:profile', data),
  },
  productUnitLifecycle: {
    get:        (data) => ipcRenderer.invoke('productUnits:lifecycle', data),
    transition: (data) => ipcRenderer.invoke('productUnits:transition', data),
  },
  inventoryBranch: {
    transfer: (data) => ipcRenderer.invoke('inventoryBranch:transfer', data),
    status: (data) => ipcRenderer.invoke('inventoryBranch:status', data),
    current: (data) => ipcRenderer.invoke('inventoryBranch:current', data),
    productStock: (data) => ipcRenderer.invoke('inventoryBranch:productStock', data),
    transfers: (data) => ipcRenderer.invoke('inventoryBranch:transfers', data),
    activate: (data) => ipcRenderer.invoke('inventoryBranch:activate', data),
    assignTerminal: (data) => ipcRenderer.invoke('inventoryBranch:assignTerminal', data),
  },
  inventoryCount: {
    getDraft:    (data) => ipcRenderer.invoke('inventoryCount:getDraft', data),
    start:       (data) => ipcRenderer.invoke('inventoryCount:start', data),
    confirmLine: (data) => ipcRenderer.invoke('inventoryCount:confirmLine', data),
    refresh:     (data) => ipcRenderer.invoke('inventoryCount:refresh', data),
    cancel:      (data) => ipcRenderer.invoke('inventoryCount:cancel', data),
    apply:       (data) => ipcRenderer.invoke('inventoryCount:apply', data),
  },

  consignmentPhysical: {
    list:       (data) => ipcRenderer.invoke('consignmentPhysical:list', data),
    movements:  (data) => ipcRenderer.invoke('consignmentPhysical:movements', data),
    create:     (data) => ipcRenderer.invoke('consignmentPhysical:create', data),
    move:       (data) => ipcRenderer.invoke('consignmentPhysical:move', data),
  },

  // ── Inventario serializado (VELO TECH POS) ────────────────
  productUnits: {
    listForProduct: (data) => ipcRenderer.invoke('productUnits:listForProduct', data),
    overview:       (data) => ipcRenderer.invoke('productUnits:overview', data),
    findByImei:     (data) => ipcRenderer.invoke('productUnits:findByImei', data),
    setSerialized:  (data) => ipcRenderer.invoke('productUnits:setSerialized', data),
    create:         (data) => ipcRenderer.invoke('productUnits:create', data),
    updateWarranty: (data) => ipcRenderer.invoke('productUnits:updateWarranty', data),
    updateDetails:  (data) => ipcRenderer.invoke('productUnits:updateDetails', data),
  },

  // ── Servicio / reparación (VELO TECH POS) ────────────────
  serviceOrders: {
    list:    (data) => ipcRenderer.invoke('serviceOrders:list', data),
    getIntakeConfig: (data) => ipcRenderer.invoke('serviceOrders:getIntakeConfig', data),
    getById: (data) => ipcRenderer.invoke('serviceOrders:getById', data),
    create:  (data) => ipcRenderer.invoke('serviceOrders:create', data),
    update:  (data) => ipcRenderer.invoke('serviceOrders:update', data),
    advance: (data) => ipcRenderer.invoke('serviceOrders:advance', data),
    deliver: (data) => ipcRenderer.invoke('serviceOrders:deliver', data),
    cancel:  (data) => ipcRenderer.invoke('serviceOrders:cancel', data),
    decideEstimate: (data) => ipcRenderer.invoke('serviceOrders:decideEstimate', data),
    reopenEstimate: (data) => ipcRenderer.invoke('serviceOrders:reopenEstimate', data),
    retryReservations: (data) => ipcRenderer.invoke('serviceOrders:retryReservations', data),
    saveQuality: (data) => ipcRenderer.invoke('serviceOrders:saveQuality', data),
    addDeposit: (data) => ipcRenderer.invoke('serviceOrders:addDeposit', data),
    refundDeposit: (data) => ipcRenderer.invoke('serviceOrders:refundDeposit', data),
    registerPickupNotice: (data) => ipcRenderer.invoke('serviceOrders:registerPickupNotice', data),
    markAbandoned: (data) => ipcRenderer.invoke('serviceOrders:markAbandoned', data),
    identifierHistory: (data) => ipcRenderer.invoke('serviceOrders:identifierHistory', data),
    createWarrantyReturn: (data) => ipcRenderer.invoke('serviceOrders:createWarrantyReturn', data),
    technicians: (data) => ipcRenderer.invoke('serviceOrders:technicians', data),
    saveTechnician: (data) => ipcRenderer.invoke('serviceOrders:saveTechnician', data),
    report: (data) => ipcRenderer.invoke('serviceOrders:report', data),
    addEvidence: (data) => ipcRenderer.invoke('serviceOrders:addEvidence', data),
    getEvidenceData: (data) => ipcRenderer.invoke('serviceOrders:getEvidenceData', data),
    appointments: (data) => ipcRenderer.invoke('serviceOrders:appointments', data),
    saveAppointment: (data) => ipcRenderer.invoke('serviceOrders:saveAppointment', data),
    startTimer: (data) => ipcRenderer.invoke('serviceOrders:startTimer', data),
    stopTimer: (data) => ipcRenderer.invoke('serviceOrders:stopTimer', data),
    requestPart: (data) => ipcRenderer.invoke('serviceOrders:requestPart', data),
    techCatalog: (data) => ipcRenderer.invoke('serviceOrders:techCatalog', data),
    saveDeviceModel: (data) => ipcRenderer.invoke('serviceOrders:saveDeviceModel', data),
    saveCompatibility: (data) => ipcRenderer.invoke('serviceOrders:saveCompatibility', data),
    getPublicAccess: (data) => ipcRenderer.invoke('serviceOrders:getPublicAccess', data),
    regeneratePublicAccess: (data) => ipcRenderer.invoke('serviceOrders:regeneratePublicAccess', data),
    revokePublicAccess: (data) => ipcRenderer.invoke('serviceOrders:revokePublicAccess', data),
    preparePublicApproval: (data) => ipcRenderer.invoke('serviceOrders:preparePublicApproval', data),
    getSharePayload: (data) => ipcRenderer.invoke('serviceOrders:getSharePayload', data),
    markNotificationSent: (data) => ipcRenderer.invoke('serviceOrders:markNotificationSent', data),
    getPortalConfig: (data) => ipcRenderer.invoke('serviceOrders:getPortalConfig', data),
    testPublicAccess: (data) => ipcRenderer.invoke('serviceOrders:testPublicAccess', data),
    savePortalConfig: (data) => ipcRenderer.invoke('serviceOrders:savePortalConfig', data),
    getMessagingConfig: (data) => ipcRenderer.invoke('serviceOrders:getMessagingConfig', data),
    saveMessagingConfig: (data) => ipcRenderer.invoke('serviceOrders:saveMessagingConfig', data),
    sendNotification: (data) => ipcRenderer.invoke('serviceOrders:sendNotification', data),
  },

  // ── Clientes ──────────────────────────────
  customers: {
    getWalkInPurchases: () => ipcRenderer.invoke('customers:getWalkInPurchases'),
    promoteWalkIn: (data) => ipcRenderer.invoke('customers:promoteWalkIn', data),
    getAll:        ()          => ipcRenderer.invoke('customers:getAll'),
    create:        (data)      => ipcRenderer.invoke('customers:create', data),
    update:        (data)      => ipcRenderer.invoke('customers:update', data),
    getContacts:   (data)      => ipcRenderer.invoke('customers:getContacts', data),
    createContact: (data)      => ipcRenderer.invoke('customers:createContact', data),
    updateContact: (data)      => ipcRenderer.invoke('customers:updateContact', data),
    deleteContact: (data)      => ipcRenderer.invoke('customers:deleteContact', data),
    getBranches:   (data)      => ipcRenderer.invoke('customers:getBranches', data),
    createBranch:  (data)      => ipcRenderer.invoke('customers:createBranch', data),
    updateBranch:  (data)      => ipcRenderer.invoke('customers:updateBranch', data),
    deleteBranch:  (data)      => ipcRenderer.invoke('customers:deleteBranch', data),
    delete:        (data)      => ipcRenderer.invoke('customers:delete', data),
    deleteAll:     (data)      => ipcRenderer.invoke('customers:deleteAll', data),
    addPayment:    (data)      => ipcRenderer.invoke('customers:addPayment', data),
    getPaymentByOperation: (data) => ipcRenderer.invoke('customers:getPaymentByOperation', data),
    getPaymentStatus: (data) => ipcRenderer.invoke('customers:getPaymentStatus', data),
    cancelPayment: (data)      => ipcRenderer.invoke('customers:cancelPayment', data),
    getPayments:   (data)      => ipcRenderer.invoke('customers:getPayments', data),
    getCancellationCredits: (data) => ipcRenderer.invoke('customers:getCancellationCredits', data),
    getAccountSales: (data)    => ipcRenderer.invoke('customers:getAccountSales', data),
    getAllPayments: (data)      => ipcRenderer.invoke('customers:getAllPayments', data),
    getHistory:             (data) => ipcRenderer.invoke('customers:getHistory',             data),
    getSaleItems:           (data) => ipcRenderer.invoke('customers:getSaleItems',           data),
    getFacturasPendientes:  (data) => ipcRenderer.invoke('customers:getFacturasPendientes',  data),
    getItemsForCustomer:    (data) => ipcRenderer.invoke('customers:getItemsForCustomer',    data),
  },

  // ── CRM Cerebro (F0) ─────────────────────────
  crm: {
    overview:          ()  => ipcRenderer.invoke('crm:overview'),
    customer360:       (d) => ipcRenderer.invoke('crm:customer360',      d),
    inventoryOverview: ()  => ipcRenderer.invoke('crm:inventoryOverview'),
    product360:        (d) => ipcRenderer.invoke('crm:product360',       d),
    warehouseReview:   ()  => ipcRenderer.invoke('crm:warehouseReview'),
    categoryTemplates: ()  => ipcRenderer.invoke('crm:categoryTemplates'),
    saveCategoryTemplate: (d) => ipcRenderer.invoke('crm:saveCategoryTemplate', d),
    setProductCare:    (d) => ipcRenderer.invoke('crm:setProductCare',    d),
    contactToday:      ()  => ipcRenderer.invoke('crm:contactToday'),
    learningStats:     ()  => ipcRenderer.invoke('crm:learningStats'),
    logInteraction:    (d) => ipcRenderer.invoke('crm:logInteraction',   d),
    interactions:      (d) => ipcRenderer.invoke('crm:interactions',     d),
  },

  // ── Caja ──────────────────────────────────
  cash: {
    getOpen:         (data)  => ipcRenderer.invoke('cash:getOpen', data),
    open:            (data)  => ipcRenderer.invoke('cash:open', data),
    close:           (data)  => ipcRenderer.invoke('cash:close', data),
    closePending:    (data)  => ipcRenderer.invoke('cash:closePending', data),
    getSessions:     ()      => ipcRenderer.invoke('cash:getSessions'),
    getSessionSales: (data)  => ipcRenderer.invoke('cash:getSessionSales', data),
    getSessionPayments: (data) => ipcRenderer.invoke('cash:getSessionPayments', data),
    getSessionCashSummary: (data) => ipcRenderer.invoke('cash:getSessionCashSummary', data),
    getSessionReport: (data) => ipcRenderer.invoke('cash:getSessionReport', data),
    getIncomeReceipts: (data) => ipcRenderer.invoke('cash:getIncomeReceipts', data),
    searchIncomeReceipts: (data) => ipcRenderer.invoke('cash:searchIncomeReceipts', data),
    createIncomeReceipt: (data) => ipcRenderer.invoke('cash:createIncomeReceipt', data),
    updateIncomeReceipt: (data) => ipcRenderer.invoke('cash:updateIncomeReceipt', data),
    cancelIncomeReceipt: (data) => ipcRenderer.invoke('cash:cancelIncomeReceipt', data),
  },

  // ── Ventas ────────────────────────────────
  sales: {
    create:  (data)          => ipcRenderer.invoke('sales:create', data),
    getByOperation: (data)   => ipcRenderer.invoke('sales:getByOperation', data),
    getById: (data)          => ipcRenderer.invoke('sales:getById', data),
    getAll:  (data)          => ipcRenderer.invoke('sales:getAll', data),
    count:   (data)          => ipcRenderer.invoke('sales:count', data),
    search:  (data)          => ipcRenderer.invoke('sales:search', data),
    updateDate: (data)       => ipcRenderer.invoke('sales:updateDate', data),
    reuseNcfModel: (data) => ipcRenderer.invoke('sales:reuseNcfModel', data),
    corrections: {
      getImpact:            (data) => ipcRenderer.invoke('sales:corrections:getImpact', data),
      changeDate:           (data) => ipcRenderer.invoke('sales:corrections:changeDate', data),
      updateAdministrative: (data) => ipcRenderer.invoke('sales:corrections:updateAdministrative', data),
      getProductModel:      (data) => ipcRenderer.invoke('sales:corrections:getProductModel', data),
      correctProducts:      (data) => ipcRenderer.invoke('sales:corrections:correctProducts', data),
      getMonetaryCreditModel: (data) => ipcRenderer.invoke('sales:corrections:getMonetaryCreditModel', data),
      createMonetaryCredit:   (data) => ipcRenderer.invoke('sales:corrections:createMonetaryCredit', data),
      getPaymentMethodModel: (data) => ipcRenderer.invoke('sales:corrections:getPaymentMethodModel', data),
      changePaymentMethod:   (data) => ipcRenderer.invoke('sales:corrections:changePaymentMethod', data),
      getDebitNoteModel:     (data) => ipcRenderer.invoke('sales:corrections:getDebitNoteModel', data),
      createDebitNote:       (data) => ipcRenderer.invoke('sales:corrections:createDebitNote', data),
      getReplacementModel:   (data) => ipcRenderer.invoke('sales:corrections:getReplacementModel', data),
      getHistory:           (data) => ipcRenderer.invoke('sales:corrections:getHistory', data),
    },
    getCancellationOptions: (data) => ipcRenderer.invoke('sales:getCancellationOptions', data),
    cancel:  (data)          => ipcRenderer.invoke('sales:cancel', data),
    deleteQuote: (data)      => ipcRenderer.invoke('sales:deleteQuote', data),
    return:  (data)          => ipcRenderer.invoke('sales:return', data),
  },

  documents: {
    issue: (data)            => ipcRenderer.invoke('documents:issue', data),
    getSequences: (data)     => ipcRenderer.invoke('documents:getSequences', data),
    peekNextInvoice: ()      => ipcRenderer.invoke('documents:peekNextInvoice'),
    updateSequence: (data)   => ipcRenderer.invoke('documents:updateSequence', data),
  },

  // ── Preventa / órdenes compartidas de cobro ─────
  checkout: {
    create:     (data) => ipcRenderer.invoke('checkout:create', data),
    list:       (data) => ipcRenderer.invoke('checkout:list', data),
    getById:    (data) => ipcRenderer.invoke('checkout:getById', data),
    cancel:     (data) => ipcRenderer.invoke('checkout:cancel', data),
    dispatch:   (data) => ipcRenderer.invoke('checkout:dispatch', data),
    pay:        (data) => ipcRenderer.invoke('checkout:pay', data),
  },

  // ── Vendedores, comisiones, viáticos y nómina ──────────────
  salespeople: {
    getAll:             (d) => ipcRenderer.invoke('salespeople:getAll', d),
    getDashboard:       (d) => ipcRenderer.invoke('salespeople:getDashboard', d),
    create:             (d) => ipcRenderer.invoke('salespeople:create', d),
    update:             (d) => ipcRenderer.invoke('salespeople:update', d),
    updateLocation:     (d) => ipcRenderer.invoke('salespeople:updateLocation', d),
    toggle:             (d) => ipcRenderer.invoke('salespeople:toggle', d),
    getExternalSales:   (d) => ipcRenderer.invoke('salespeople:getExternalSales', d),
    getExternalSaleById:(d) => ipcRenderer.invoke('salespeople:getExternalSaleById', d),
    createExternalSale: (d) => ipcRenderer.invoke('salespeople:createExternalSale', d),
    cancelExternalSale: (d) => ipcRenderer.invoke('salespeople:cancelExternalSale', d),
    suggestedPeriod:    (d) => ipcRenderer.invoke('salespeople:suggestedPeriod', d),
    previewCommission:  (d) => ipcRenderer.invoke('salespeople:previewCommission', d),
    generateCommission: (d) => ipcRenderer.invoke('salespeople:generateCommission', d),
    getCommissionRuns:  (d) => ipcRenderer.invoke('salespeople:getCommissionRuns', d),
    getCommissionById:  (d) => ipcRenderer.invoke('salespeople:getCommissionById', d),
    approveCommission:  (d) => ipcRenderer.invoke('salespeople:approveCommission', d),
    createExpense:      (d) => ipcRenderer.invoke('salespeople:createExpense', d),
    getExpenses:        (d) => ipcRenderer.invoke('salespeople:getExpenses', d),
    generatePayroll:    (d) => ipcRenderer.invoke('salespeople:generatePayroll', d),
    getPayrollRuns:     ()  => ipcRenderer.invoke('salespeople:getPayrollRuns'),
    getPayrollById:     (d) => ipcRenderer.invoke('salespeople:getPayrollById', d),
    updatePayrollItem:  (d) => ipcRenderer.invoke('salespeople:updatePayrollItem', d),
    approvePayroll:     (d) => ipcRenderer.invoke('salespeople:approvePayroll', d),
    payPayroll:         (d) => ipcRenderer.invoke('salespeople:payPayroll', d),
    quickPayPayroll:    (d) => ipcRenderer.invoke('salespeople:quickPayPayroll', d),
    reopenPayroll:      (d) => ipcRenderer.invoke('salespeople:reopenPayroll', d),
    modifyPayroll:      (d) => ipcRenderer.invoke('salespeople:modifyPayroll', d),
    cancelPayroll:      (d) => ipcRenderer.invoke('salespeople:cancelPayroll', d),
    remove:             (d) => ipcRenderer.invoke('salespeople:remove', d),
  },

  // ── Reportes ──────────────────────────────
  reports: {
    summary:      (data)     => ipcRenderer.invoke('reports:summary', data),
    paymentsHistory: (data)  => ipcRenderer.invoke('reports:paymentsHistory', data),
    dailyTrend:   (data)     => ipcRenderer.invoke('reports:dailyTrend', data),
    lowStock:     ()         => ipcRenderer.invoke('reports:lowStock'),
    creditAlerts: ()         => ipcRenderer.invoke('reports:creditAlerts'),
    monthlyTrend: (data)     => ipcRenderer.invoke('reports:monthlyTrend', data),
    priceChanges: (data)     => ipcRenderer.invoke('reports:priceChanges', data),
  },

  // ── Auditoría ─────────────────────────────
  audit: {
    getLogs: (data)          => ipcRenderer.invoke('audit:getLogs', data),
    getLogsPage: (data)      => ipcRenderer.invoke('audit:getLogsPage', data),
    log:     (data)          => ipcRenderer.invoke('audit:log', data),
  },
  // ── Shell — abrir links en navegador del sistema ──
  shell: {
    openExternal: (url)      => ipcRenderer.invoke('shell:openExternal', { url }),
    openWhatsApp: (data)     => ipcRenderer.invoke('shell:openWhatsApp', data),
    showItemInFolder: (path) => ipcRenderer.invoke('shell:showItemInFolder', { path }),
  },


  // ── Impresión ─────────────────────────────
  print: {
    html:         (data)      => ipcRenderer.invoke('print:html', data),
    zpl:          (data)      => ipcRenderer.invoke('print:zpl', data),
    acrobat:      ()          => ipcRenderer.invoke('print:acrobat'),
    onServer:     (data)      => ipcRenderer.invoke('print:onServer', data),
    toPDF:        (data)      => ipcRenderer.invoke('print:toPDF', data),
    previewPdf:   (data)      => ipcRenderer.invoke('print:previewPdf', data),
    printerProfile: (data)    => ipcRenderer.invoke('print:printerProfile', data),
    getPrinters:  ()          => ipcRenderer.invoke('print:getPrinters'),
    savePrinter:  (data)      => ipcRenderer.invoke('print:savePrinter', data),
    saveConfig:   (data)      => ipcRenderer.invoke('print:saveConfig', data),
    getJobs:      (data)      => ipcRenderer.invoke('print:getJobs', data),
  },

  excel: {
    saveReport:   (data)      => ipcRenderer.invoke('excel:saveReport', data),
  },

  // ── Backup ────────────────────────────────
  backup: {
    create:  (data)          => ipcRenderer.invoke('backup:create', data),
    restore: (data)          => ipcRenderer.invoke('backup:restore', data),
    getList: ()              => ipcRenderer.invoke('backup:getList'),
    pickExternalDirectory:()=> ipcRenderer.invoke('backup:pickExternalDirectory'),
    pickEncryptedFile:()    => ipcRenderer.invoke('backup:pickEncryptedFile'),
    createEncrypted: (data)  => ipcRenderer.invoke('backup:createEncrypted', data),
    prepareCloud: (data)     => ipcRenderer.invoke('backup:prepareCloud', data),
    verifyEncrypted: (data)  => ipcRenderer.invoke('backup:verifyEncrypted', data),
    recoverComplete: (data)  => ipcRenderer.invoke('backup:recoverComplete', data),
    importComplete: (data)   => ipcRenderer.invoke('backup:importComplete', data),
    getContinuityStatus:(data)=> ipcRenderer.invoke('backup:getContinuityStatus', data),
  },

  // ── Corte final a VELO Cloud (modo consulta) ──
  cloudDirect: {
    status:           (data) => ipcRenderer.invoke('cloudDirect:status', data),
    login:            (data) => ipcRenderer.invoke('cloudDirect:login', data),
    logout:           (data) => ipcRenderer.invoke('cloudDirect:logout', data),
    access:           (data) => ipcRenderer.invoke('cloudDirect:access', data),
    progress:         ()     => ipcRenderer.invoke('cloudDirect:progress'),
    prepareRehearsal: (data) => ipcRenderer.invoke('cloudDirect:prepareRehearsal', data),
    runRehearsal:     (data) => ipcRenderer.invoke('cloudDirect:runRehearsal', data),
    cutover:          (data) => ipcRenderer.invoke('cloudDirect:cutover', data),
    verify:           (data) => ipcRenderer.invoke('cloudDirect:verify', data),
  },
  cloudCutover: {
    getStatus:       ()       => ipcRenderer.invoke('cloudCutover:getStatus'),
    freezeAndExport: (data)   => ipcRenderer.invoke('cloudCutover:freezeAndExport', data),
    unfreeze:        (data)   => ipcRenderer.invoke('cloudCutover:unfreeze', data),
    techTestDataStatus: (data) => ipcRenderer.invoke('cloudCutover:techTestDataStatus', data),
    retireTechTestData: (data) => ipcRenderer.invoke('cloudCutover:retireTechTestData', data),
  },

  // ── Version ───────────────────────────────
  version: {
    getInfo:       ()        => ipcRenderer.invoke('version:getInfo'),
    getAppVersion: ()        => ipcRenderer.invoke('version:getAppVersion'),
  },

  // ── Licencia ──────────────────────────────
  license: {
    getStatus:   ()          => ipcRenderer.invoke('license:getStatus'),
    activate:    (data)      => ipcRenderer.invoke('license:activate', data),
    getMachineId:()          => ipcRenderer.invoke('license:getMachineId'),
    revoke:      (data)      => ipcRenderer.invoke('license:revoke', data),
    // Conexión con VELO Control: estado y «Conectar ahora» (renueva la licencia si está al día).
    controlStatus:  ()       => ipcRenderer.invoke('license:controlStatus'),
    controlConnect: ()       => ipcRenderer.invoke('license:controlConnect'),
  },

  // ── Terminal / conexión (multi-terminal) ──
  app: {
    getTerminalInfo: () => ipcRenderer.invoke('app:getTerminalInfo'),
    getVertical:     () => ipcRenderer.invoke('app:getVertical'),
    respondToClose:  (data) => ipcRenderer.invoke('app:respondToClose', data),
    onCloseRequested:(cb) => {
      const listener = () => cb();
      ipcRenderer.on('app:close-requested', listener);
      return () => ipcRenderer.removeListener('app:close-requested', listener);
    },
  },
  connection: {
    getInfo:            (data) => ipcRenderer.invoke('connection:getInfo', data),
    generateKey:        (data) => ipcRenderer.invoke('connection:generateKey', data),
    test:               (data) => ipcRenderer.invoke('connection:test', data),
    setAllowedTerminal: (data) => ipcRenderer.invoke('connection:setAllowedTerminal', data),
    setTerminalBusinesses: (data) => ipcRenderer.invoke('connection:setTerminalBusinesses', data),
    handoffLock:          (data) => ipcRenderer.invoke('connection:handoffLock', data),
    handoffUnlock:        (data) => ipcRenderer.invoke('connection:handoffUnlock', data),
    handoffExport:        (data) => ipcRenderer.invoke('connection:handoffExport', data),
    handoffImportPreview: (data) => ipcRenderer.invoke('connection:handoffImportPreview', data),
    handoffImportApply:   (data) => ipcRenderer.invoke('connection:handoffImportApply', data),
    handoffPrepare:       (data) => ipcRenderer.invoke('connection:handoffPrepare', data),
    handoffActivate:      (data) => ipcRenderer.invoke('connection:handoffActivate', data),
    clientPreflight:    ()     => ipcRenderer.invoke('connection:clientPreflight'),
    setMode:            (data) => ipcRenderer.invoke('connection:setMode', data),
    localGuardStatus:      (data) => ipcRenderer.invoke('connection:localGuardStatus', data),
    generateLocalPassword: (data) => ipcRenderer.invoke('connection:generateLocalPassword', data),
  },

  // ── Categorías ────────────────────────────────
  categories: {
    getAll:  ()       => ipcRenderer.invoke('categories:getAll'),
    create:  (data)   => ipcRenderer.invoke('categories:create', data),
    delete:  (data)   => ipcRenderer.invoke('categories:delete', data),
  },

  // ── DB Tools ──────────────────────────────
  db: {
    vacuum: (data) => ipcRenderer.invoke('db:vacuum', data),
  },

  // ── Sync tiempo real (Fase C, multi-terminal) ──────────────
  // El main avisa "cambió el scope X" en otra terminal; el renderer re-consulta.
  sync: {
    onChanged: (cb) => ipcRenderer.on('sync:changed', (_, data) => cb(data)),
  },

  // ── Auto-updater ──────────────────────────
  updater: {
    onProgress: (cb) => ipcRenderer.on('update:progress', (_, data) => cb(data)),
    onState:    (cb) => ipcRenderer.on('update:state',    (_, data) => cb(data)),
    getState:   ()   => ipcRenderer.invoke('update:getState'),
    check:      ()   => ipcRenderer.invoke('update:check'),
    download:   ()   => ipcRenderer.invoke('update:download'),
    install:    (data) => ipcRenderer.invoke('update:install', data),
  },

  // ── Importación universal ────────────────
  importar: {
    readSQLite:      (data) => ipcRenderer.invoke('importar:readSQLite',      data),
    readPDF:         (data) => ipcRenderer.invoke('importar:readPDF',         data),
    analyzeWithAI:   (data) => ipcRenderer.invoke('importar:analyzeWithAI',   data),
    importarVenta:   (data) => ipcRenderer.invoke('importar:importarVenta',   data),
    importarCredito: (data) => ipcRenderer.invoke('importar:importarCredito', data),
    importarCompra:  (data) => ipcRenderer.invoke('importar:importarCompra',  data),
    importarGasto:   (data) => ipcRenderer.invoke('importar:importarGasto',   data),
    importarAbono:   (data) => ipcRenderer.invoke('importar:importarAbono',   data),
    readZIP:         (data) => ipcRenderer.invoke('importar:readZIP',         data),
    pickEquipartsCsvSet: () => ipcRenderer.invoke('importar:pickEquipartsCsvSet'),
    allInOneEquiparts: (data) => ipcRenderer.invoke('importar:allInOneEquiparts', data),
    rollback:               (data) => ipcRenderer.invoke('importar:rollback',               data),
    importarFacturaCredito: (data) => ipcRenderer.invoke('importar:importarFacturaCredito', data),
  },

  // ── Proveedores ───────────────────────────
  suppliers: {
    getAll:  ()           => ipcRenderer.invoke('suppliers:getAll'),
    create:  (data)       => ipcRenderer.invoke('suppliers:create', data),
    update:  (data)       => ipcRenderer.invoke('suppliers:update', data),
    delete:  (data)       => ipcRenderer.invoke('suppliers:delete', data),
  },

  // ── Órdenes de compra ─────────────────────
  purchases: {
    getAll:   (params)    => ipcRenderer.invoke('purchases:getAll', params),
    getById:  (data)      => ipcRenderer.invoke('purchases:getById', data),
    create:   (data)      => ipcRenderer.invoke('purchases:create', data),
    receive:  (data)      => ipcRenderer.invoke('purchases:receive', data),
    cancel:   (data)      => ipcRenderer.invoke('purchases:cancel', data),
  },

  techPrivatePurchases: {
    list:       (data) => ipcRenderer.invoke('techPrivatePurchases:list', data),
    getById:    (data) => ipcRenderer.invoke('techPrivatePurchases:getById', data),
    create:     (data) => ipcRenderer.invoke('techPrivatePurchases:create', data),
    getConfig:  (data) => ipcRenderer.invoke('techPrivatePurchases:getConfig', data),
    saveConfig: (data) => ipcRenderer.invoke('techPrivatePurchases:saveConfig', data),
  },
  techDescriptions: {
    list:   (data) => ipcRenderer.invoke('techDescriptions:list', data),
    save:   (data) => ipcRenderer.invoke('techDescriptions:save', data),
    delete: (data) => ipcRenderer.invoke('techDescriptions:delete', data),
  },

  // ── Diagnóstico del sistema ───────────────
  system: {
    diagnose: (data) => ipcRenderer.invoke('system:diagnose', data),
  },

  // ── Multi-negocios ──────────────────────
  business: {
    resetData: (data) => ipcRenderer.invoke('business:resetData', data),
    getAll:    ()  => ipcRenderer.invoke('business:getAll'),
    getActive: ()  => ipcRenderer.invoke('business:getActive'),
    selectForLogin: (d) => ipcRenderer.invoke('business:selectForLogin', d),
    create:    (d) => ipcRenderer.invoke('business:create', d),
    switch:    (d) => ipcRenderer.invoke('business:switch', d),
    delete:    (d) => ipcRenderer.invoke('business:delete', d),
  },

  // ── Multi-negocios ──────────────────────────
  // ── Sucursales ───────────────────────────
  branches: {
    getAll:   ()  => ipcRenderer.invoke('branches:getAll'),
    create:   (d) => ipcRenderer.invoke('branches:create', d),
    update:   (d) => ipcRenderer.invoke('branches:update', d),
    delete:   (d) => ipcRenderer.invoke('branches:delete', d),
  },

  // ── Vehículos ────────────────────────────
  vehicles: {
    getAll:   ()  => ipcRenderer.invoke('vehicles:getAll'),
    create:   (d) => ipcRenderer.invoke('vehicles:create', d),
    update:   (d) => ipcRenderer.invoke('vehicles:update', d),
    delete:   (d) => ipcRenderer.invoke('vehicles:delete', d),
    calcFuel: (d) => ipcRenderer.invoke('vehicles:calcFuel', d),
  },

  // ── Mantenimiento ────────────────────────
  maintenance: {
    getTypes:     ()  => ipcRenderer.invoke('maintenance:getTypes'),
    getByVehicle: (d) => ipcRenderer.invoke('maintenance:getByVehicle', d),
    getPending:   ()  => ipcRenderer.invoke('maintenance:getPending'),
    create:       (d) => ipcRenderer.invoke('maintenance:create', d),
    delete:       (d) => ipcRenderer.invoke('maintenance:delete', d),
  },

  // ── Envíos ───────────────────────────────
  deliveries: {
    getAll:        (d) => ipcRenderer.invoke('deliveries:getAll', d),
    getSummary:    ()  => ipcRenderer.invoke('deliveries:getSummary'),
    create:        (d) => ipcRenderer.invoke('deliveries:create', d),
    update:        (d) => ipcRenderer.invoke('deliveries:update', d),
    updateStatus:  (d) => ipcRenderer.invoke('deliveries:updateStatus', d),
    geocode:       (d) => ipcRenderer.invoke('deliveries:geocode', d),
    reverseGeocode:(d) => ipcRenderer.invoke('deliveries:reverseGeocode', d),
    route:         (d) => ipcRenderer.invoke('deliveries:route', d),
    getOrigin:     ()  => ipcRenderer.invoke('deliveries:getOrigin'),
    setOrigin:     (d) => ipcRenderer.invoke('deliveries:setOrigin', d),
    ipLocate:      ()  => ipcRenderer.invoke('deliveries:ipLocate'),
  },

  // ── Conduce / Nota de Entrega ────────────
  conduce: {
    getAll:         (d) => ipcRenderer.invoke('conduce:getAll', d),
    getById:        (d) => ipcRenderer.invoke('conduce:getById', d),
    generateNumber: ()  => ipcRenderer.invoke('conduce:generateNumber'),
    create:         (d) => ipcRenderer.invoke('conduce:create', d),
    update:         (d) => ipcRenderer.invoke('conduce:update', d),
    setStatus:      (d) => ipcRenderer.invoke('conduce:setStatus', d),
    cancel:         (d) => ipcRenderer.invoke('conduce:cancel', d),
    invoiceable:    (d) => ipcRenderer.invoke('conduce:invoiceable', d),
    invoice:        (d) => ipcRenderer.invoke('conduce:invoice', d),
    fromSale:       (d) => ipcRenderer.invoke('conduce:fromSale', d),
    reports:        (d) => ipcRenderer.invoke('conduce:reports', d),
  },

  // ── NCF Avanzado ─────────────────────────
  ncf: {
    getSequences:    ()  => ipcRenderer.invoke('ncf:getSequences'),
    createSequence:  (d) => ipcRenderer.invoke('ncf:createSequence', d),
    updateSequence:  (d) => ipcRenderer.invoke('ncf:updateSequence', d),
    removeSequence:  (d) => ipcRenderer.invoke('ncf:removeSequence', d),
    previewMalformedRecovery: (d) => ipcRenderer.invoke('ncf:previewMalformedRecovery', d),
    recoverMalformedDocuments: (d) => ipcRenderer.invoke('ncf:recoverMalformedDocuments', d),
    getAlerts:       ()  => ipcRenderer.invoke('ncf:getAlerts'),
    validateRnc:     (d) => ipcRenderer.invoke('ncf:validateRnc', d),
    getLog:          (d) => ipcRenderer.invoke('ncf:getLog', d),
    getVoided:       (d) => ipcRenderer.invoke('ncf:getVoided', d),
    getPrintableSales: (d) => ipcRenderer.invoke('ncf:getPrintableSales', d),
  },

  // ── Gastos y cuentas por pagar ───────────
  expenses: {
    getConfig:        (d) => ipcRenderer.invoke('expenses:getConfig', d),
    setConfig:        (d) => ipcRenderer.invoke('expenses:setConfig', d),
    getCategories:    ()  => ipcRenderer.invoke('expenses:getCategories'),
    createCategory:   (d) => ipcRenderer.invoke('expenses:createCategory', d),
    updateCategory:   (d) => ipcRenderer.invoke('expenses:updateCategory', d),
    getAll:           (d) => ipcRenderer.invoke('expenses:getAll', d),
    getById:          (d) => ipcRenderer.invoke('expenses:getById', d),
    getCashReceipts:  (d) => ipcRenderer.invoke('expenses:getCashReceipts', d),
    searchReceipts:   (d) => ipcRenderer.invoke('expenses:searchReceipts', d),
    getSummary:       (d) => ipcRenderer.invoke('expenses:getSummary', d),
    create:           (d) => ipcRenderer.invoke('expenses:create', d),
    pay:              (d) => ipcRenderer.invoke('expenses:pay', d),
    approve:          (d) => ipcRenderer.invoke('expenses:approve', d),
    reject:           (d) => ipcRenderer.invoke('expenses:reject', d),
    cancel:           (d) => ipcRenderer.invoke('expenses:cancel', d),
    getPayable:       (d) => ipcRenderer.invoke('expenses:getPayable', d),
    getRecurring:     (d) => ipcRenderer.invoke('expenses:getRecurring', d),
    createRecurring:  (d) => ipcRenderer.invoke('expenses:createRecurring', d),
    toggleRecurring:  (d) => ipcRenderer.invoke('expenses:toggleRecurring', d),
    getBudgets:       (d) => ipcRenderer.invoke('expenses:getBudgets', d),
    upsertBudget:     (d) => ipcRenderer.invoke('expenses:upsertBudget', d),
  },

  // ── Precio combustible (scraping Presto + MICM) ──────────────
  fuel: {
    getPrices: () => ipcRenderer.invoke('fuel:getPrices'),
  },

  // ── Banner de tasas del topbar (dólar Banreservas + combustible) ──
  banner: {
    getRates: () => ipcRenderer.invoke('banner:getRates'),
  },

  // ── Facturación Electrónica e-CF (MSeller) ────────────────────
  ecf: {
    available:  () => ipcRenderer.invoke('ecf:available'),
    addRange:   (d) => ipcRenderer.invoke('ecf:addRange', d),
    deactivateRange: (d) => ipcRenderer.invoke('ecf:deactivateRange', d),
    testConnection: (d) => ipcRenderer.invoke('ecf:testConnection', d),
    emit:       (d) => ipcRenderer.invoke('ecf:emit',       d),
    getStatus:  (d) => ipcRenderer.invoke('ecf:getStatus',  d),
    noteList:   (d) => ipcRenderer.invoke('ecf:noteList',   d),
    noteEmit:   (d) => ipcRenderer.invoke('ecf:noteEmit',   d),
    noteStatus: (d) => ipcRenderer.invoke('ecf:noteStatus', d),
    saveConfig: (d) => ipcRenderer.invoke('ecf:saveConfig', d),
    getConfig:  (d) => ipcRenderer.invoke('ecf:getConfig', d),
    getLog:     (d) => ipcRenderer.invoke('ecf:getLog',     d),
  },

  // ── Cuentas Financieras (Bancos) ─────────────
  financial: {
    getAll:          ()  => ipcRenderer.invoke('financial:getAll'),
    getById:         (d) => ipcRenderer.invoke('financial:getById',        d),
    create:          (d) => ipcRenderer.invoke('financial:create',         d),
    update:          (d) => ipcRenderer.invoke('financial:update',         d),
    toggleActive:    (d) => ipcRenderer.invoke('financial:toggleActive',   d),
    getMovements:    (d) => ipcRenderer.invoke('financial:getMovements',   d),
    addMovement:     (d) => ipcRenderer.invoke('financial:addMovement',    d),
    transfer:        (d) => ipcRenderer.invoke('financial:transfer',       d),
    cancelMovement:  (d) => ipcRenderer.invoke('financial:cancelMovement', d),
    getSummary:      ()  => ipcRenderer.invoke('financial:getSummary'),
  },

  // ── Conciliación bancaria ─────────────────────
  bank: {
    getReconciliation: (d) => ipcRenderer.invoke('bank:getReconciliation', d),
    importStatement:   (d) => ipcRenderer.invoke('bank:importStatement',   d),
    autoMatch:         (d) => ipcRenderer.invoke('bank:autoMatch',         d),
    manualMatch:       (d) => ipcRenderer.invoke('bank:manualMatch',       d),
    unmatch:           (d) => ipcRenderer.invoke('bank:unmatch',           d),
    ignoreLine:        (d) => ipcRenderer.invoke('bank:ignoreLine',        d),
    clearBatch:        (d) => ipcRenderer.invoke('bank:clearBatch',        d),
  },

  // ── Contabilidad ──────────────────────────────
  accounting: {
    getAccounts:        ()  => ipcRenderer.invoke('accounting:getAccounts'),
    getAccountByCode:   (d) => ipcRenderer.invoke('accounting:getAccountByCode',   d),
    createAccount:      (d) => ipcRenderer.invoke('accounting:createAccount',      d),
    updateAccount:      (d) => ipcRenderer.invoke('accounting:updateAccount',      d),
    deleteAccount:      (d) => ipcRenderer.invoke('accounting:deleteAccount',      d),
    getConfig:          ()  => ipcRenderer.invoke('accounting:getConfig'),
    setConfig:          (d) => ipcRenderer.invoke('accounting:setConfig',          d),
    createEntry:        (d) => ipcRenderer.invoke('accounting:createEntry',        d),
    getEntries:         (d) => ipcRenderer.invoke('accounting:getEntries',         d),
    getEntryById:       (d) => ipcRenderer.invoke('accounting:getEntryById',       d),
    reverseEntry:       (d) => ipcRenderer.invoke('accounting:reverseEntry',       d),
    deleteEntry:        (d) => ipcRenderer.invoke('accounting:deleteEntry',        d),
    getLedger:          (d) => ipcRenderer.invoke('accounting:getLedger',          d),
    getTrialBalance:    (d) => ipcRenderer.invoke('accounting:getTrialBalance',    d),
    getIncomeStatement: (d) => ipcRenderer.invoke('accounting:getIncomeStatement', d),
    getBalanceSheet:    (d) => ipcRenderer.invoke('accounting:getBalanceSheet',    d),
    getDashboardStats:  ()  => ipcRenderer.invoke('accounting:getDashboardStats'),
    syncHistorical:     (d) => ipcRenderer.invoke('accounting:syncHistorical',     d),
    getPeriods:         (d) => ipcRenderer.invoke('accounting:getPeriods',         d),
    closePeriod:        (d) => ipcRenderer.invoke('accounting:closePeriod',        d),
    reopenPeriod:       (d) => ipcRenderer.invoke('accounting:reopenPeriod',       d),
    getReconciliation:  ()  => ipcRenderer.invoke('accounting:getReconciliation'),
    initializeReconciliation:(d) => ipcRenderer.invoke('accounting:initializeReconciliation', d),
    get606:             (d) => ipcRenderer.invoke('accounting:get606',             d),
    getFiscalWorkpaper: (d) => ipcRenderer.invoke('accounting:getFiscalWorkpaper', d),
    saveFiscalWithholding:(d)=> ipcRenderer.invoke('accounting:saveFiscalWithholding', d),
    getCashFlow:        (d) => ipcRenderer.invoke('accounting:getCashFlow',        d),
  },

  // ── Activos fijos ─────────────────────────────
  assets: {
    getAll:          (d) => ipcRenderer.invoke('assets:getAll',          d),
    getById:         (d) => ipcRenderer.invoke('assets:getById',         d),
    getSummary:      ()  => ipcRenderer.invoke('assets:getSummary'),
    create:          (d) => ipcRenderer.invoke('assets:create',          d),
    update:          (d) => ipcRenderer.invoke('assets:update',          d),
    dispose:         (d) => ipcRenderer.invoke('assets:dispose',         d),
    runDepreciation: (d) => ipcRenderer.invoke('assets:runDepreciation', d),
  },

  log: {
    error: (tag, message, extra) => ipcRenderer.invoke('log:error', { tag, message, extra }),
  },

};

// Esta señal solo la añade BrowserWindow desde el proceso principal cuando se
// cumplen a la vez: app no empaquetada + --dev explícito. Así funciona igual en
// todas las versiones de Electron sin depender de process.defaultApp.
if (process.argv.includes('--velo-provider-tools')) {
  api.providerLicenses = {
    getStatus: (data) => ipcRenderer.invoke('providerLicenses:getStatus', data),
    list:      (data) => ipcRenderer.invoke('providerLicenses:list', data),
    create:    (data) => ipcRenderer.invoke('providerLicenses:create', data),
    cancel:    (data) => ipcRenderer.invoke('providerLicenses:cancel', data),
    secureKey: (data) => ipcRenderer.invoke('providerLicenses:secureKey', data),
  };
}

contextBridge.exposeInMainWorld('api', api);
