// Único propietario del estado efímero y composición de controladores C3/C4.
(window.VeloPOSModules ||= {}).runtime = function createPOSRuntime({ factories, catalog, scanner, drafts, customers, documents, payment }) {
  let search = '';
  let baseTotals;
  return {
    documents,
    payment: factories.payment ? factories.payment(payment) : undefined,
    catalog: factories.catalog(catalog),
    scanner: factories.scanner({ ...scanner, onInput(value) { search = value; scanner.onQueryChanged(); } }),
    drafts: factories.drafts(drafts),
    customers: factories.customers(customers),
    getSearch: () => search,
    setSearch(value) { search = value; },
    getBaseTotals: () => documents ? documents.getModalTotals() : baseTotals,
    setBaseTotals(value) { if (documents) documents.setModalTotals(value); else baseTotals = value; },
  };
};
