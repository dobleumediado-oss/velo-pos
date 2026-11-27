// Estado del lector privado a esta instancia; colaboradores inyectados.
window.VeloPOSScanner = function createScanner({ getDocument, now: readClock, createAbortController, onInput, onEnter, onScan, onCategory }) {
  let barcodeAbort;
  function _posIsManualNumericEntry(control) {
    return control?.dataset?.posPrice === 'on' || control?.id === 'pos-discount-input';
  }

  function _posBarcodeKeydown(e, scan, barcodeAbort) {
    if (!getDocument().getElementById('pos-search')) {
      barcodeAbort.abort();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    // Los importes manuales no son códigos de barras, aun si se teclean rápido.
    if (_posIsManualNumericEntry(getDocument().activeElement)) {
      scan.buf = '';
      scan.lastTs = 0;
      return;
    }

    const now = readClock();
    const gap = now - scan.lastTs;
    scan.lastTs = now;

    if (e.key === 'Enter') {
      const isScan = scan.buf.length >= 3 && gap <= 30;
      const code = scan.buf;
      scan.buf = '';
      if (isScan) {
        e.preventDefault();
        e.stopPropagation();
        onScan(code);
      }
      return;
    }

    if (e.key.length !== 1) return;
    if (gap > 30) scan.buf = '';
    scan.buf += e.key;

    // En campos ordinarios se bloquea la ráfaga del lector para que un código
    // numérico no se convierta, por ejemplo, en una cantidad del carrito.
    const el = getDocument().activeElement;
    if (el && el.id !== 'pos-search' &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) &&
        gap <= 30 && scan.buf.length >= 2) {
      e.preventDefault();
    }
  }
  function attach() {
    const si = getDocument().getElementById('pos-search');
    const sc = getDocument().getElementById('pos-cat');
    if (si) {
      si.addEventListener('input', e => onInput(e.target.value));
      // Enter en el buscador: resuelve el producto (código interno o de barras).
      si.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onEnter(si.value);
        }
      });
    }
    if (sc) sc.addEventListener('change', onCategory);
    getDocument().getElementById('pos-search')?.focus();

    // ── Captura global del lector de código de barras ─────────────────
    // Un escaneo SIEMPRE debe agregar el producto — nunca debe caer como
    // cantidad en un campo enfocado. El lector USB "teclea" mucho más rápido
    // que una persona; detectamos esa ráfaga por el tiempo entre teclas y la
    // desviamos al alta de producto, bloqueando que contamine el campo de
    // cantidad (donde un código numérico se interpretaba como "todo el stock").
    // Se instala una sola vez y se limpia cuando el POS se desmonta.
    if (barcodeAbort) barcodeAbort.abort();
    barcodeAbort = createAbortController();

    const scan = { buf: '', lastTs: 0 };
    getDocument().addEventListener('keydown', e => _posBarcodeKeydown(e, scan, barcodeAbort),
      { capture: true, signal: barcodeAbort.signal });
  }
  return { attach, keydown: _posBarcodeKeydown, isManual: _posIsManualNumericEntry };
};
