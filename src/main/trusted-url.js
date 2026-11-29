'use strict';

// ¿La URL de la ventana es exactamente el index.html de esta app?
//
// Se comparan rutas de archivo, no el texto de la URL: Chromium y Node escriben
// distinto la misma ruta (en Windows, Node pone «~» como «%7E» y Chromium no; un
// nombre corto como RUNNER~1 hacía que la app rechazara su propia ventana). La base
// es la misma que usa loadFile('src/index.html'): app.getAppPath().
//
// Se rechaza todo lo que no sea un archivo local (http, https, data…), una ruta mal
// formada (p. ej. «/» codificado) y cualquier archivo distinto de <app>/src/index.html,
// también si se intenta salir de la carpeta con «..».
const path = require('path');
const { fileURLToPath } = require('url');

function isAppIndexUrl(frameUrl, appPath, platform = process.platform) {
  if (typeof frameUrl !== 'string' || typeof appPath !== 'string' || !appPath) return false;
  const windows = platform === 'win32';
  const paths = windows ? path.win32 : path.posix;
  let filePath;
  try {
    const url = new URL(frameUrl);
    if (url.protocol !== 'file:') return false;
    url.search = '';
    url.hash = '';
    filePath = fileURLToPath(url, { windows });
  } catch {
    return false;
  }
  const actual = paths.resolve(filePath);
  const expected = paths.resolve(appPath, 'src', 'index.html');
  // NTFS no distingue mayúsculas; en macOS y Linux se compara exacto, como antes.
  return windows ? actual.toLowerCase() === expected.toLowerCase() : actual === expected;
}

module.exports = { isAppIndexUrl };
