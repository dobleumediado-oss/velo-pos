'use strict';
// La app reconoce su propia ventana comparando rutas de archivo, no el texto de la URL
// (fix/ipc-ruta-confiable). Casos tomados de la Validación Windows y de macOS.
const assert = require('node:assert/strict');
const { isAppIndexUrl } = require('../src/main/trusted-url');

const win = (url, app = 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\velo-app-smoke-x\\app') => isAppIndexUrl(url, app, 'win32');
const nix = (url, app = '/var/folders/ab/T/velo-app-smoke-x/app') => isAppIndexUrl(url, app, 'darwin');

// Windows: la URL real de Chromium y la que escribe Node (~ como %7E) son la misma ventana.
assert.equal(win('file:///C:/Users/RUNNER~1/AppData/Local/Temp/velo-app-smoke-x/app/src/index.html'), true, 'Chromium deja «~»');
assert.equal(win('file:///C:/Users/RUNNER%7E1/AppData/Local/Temp/velo-app-smoke-x/app/src/index.html'), true, 'Node escribe «%7E»');
assert.equal(win('file:///c:/users/runner~1/appdata/local/temp/velo-app-smoke-x/app/SRC/INDEX.HTML'), true, 'NTFS no distingue mayúsculas');
assert.equal(win('file:///C:/Program%20Files/VELO%20POS/resources/app.asar/src/index.html', 'C:\\Program Files\\VELO POS\\resources\\app.asar'), true, 'app instalada con espacios');
assert.equal(win('file:///C:/Users/Jos%C3%A9/AppData/Local/Programs/velo-pos/resources/app.asar/src/index.html', 'C:\\Users\\José\\AppData\\Local\\Programs\\velo-pos\\resources\\app.asar'), true, 'usuario con tilde');
assert.equal(win('file:///C:/Users/RUNNER~1/AppData/Local/Temp/velo-app-smoke-x/app/src/index.html?x=1#y'), true, 'consulta y ancla no cuentan');

// macOS / Linux: exacto, como antes.
assert.equal(nix('file:///var/folders/ab/T/velo-app-smoke-x/app/src/index.html'), true);
assert.equal(nix('file:///var/folders/ab/T/velo-app-smoke-x/app/src/index.html#inicio'), true);
assert.equal(nix('file:///var/folders/ab/T/velo-app-smoke-x/app/src/Index.html'), false, 'fuera de Windows, mayúsculas cuentan');

// Rechazos: nada que no sea exactamente <app>/src/index.html.
for (const [url, why] of [
  ['file:///C:/Users/RUNNER~1/AppData/Local/Temp/velo-app-smoke-x/app/src/otra.html', 'otro archivo'],
  ['file:///C:/Users/RUNNER~1/AppData/Local/Temp/velo-app-smoke-y/app/src/index.html', 'otra carpeta'],
  ['file:///C:/Users/RUNNER~1/AppData/Local/Temp/velo-app-smoke-x/app/src/../../evil/src/index.html', '«..» que sale de la carpeta'],
  ['file:///C:/Users/RUNNER~1/AppData/Local/Temp/velo-app-smoke-x/app/src%2Findex.html', '«/» codificado'],
  ['https://evil.example/src/index.html', 'https'],
  ['http://localhost/src/index.html', 'http'],
  ['data:text/html,<p>x</p>', 'data'],
  ['about:blank', 'about'],
  ['no es una url', 'texto'],
]) assert.equal(win(url), false, `Windows rechaza: ${why}`);
assert.equal(nix('file:///var/folders/ab/T/velo-app-smoke-x/app/src/../../../evil/app/src/index.html'), false, '«..» en macOS');
assert.equal(nix('file://servidor/var/folders/ab/T/velo-app-smoke-x/app/src/index.html'), false, 'host remoto en macOS');
assert.equal(isAppIndexUrl(undefined, 'C:\\app', 'win32'), false);
assert.equal(isAppIndexUrl('file:///C:/app/src/index.html', '', 'win32'), false, 'sin carpeta de la app no confía');

console.log('PASS ruta confiable: la ventana propia se reconoce por su ruta (~ y %7E, mayúsculas en Windows, espacios y tildes); otros archivos, carpetas, «..», «/» codificado y no-archivos se rechazan');
