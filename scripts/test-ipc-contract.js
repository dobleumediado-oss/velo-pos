#!/usr/bin/env node
'use strict';

// ════════════════════════════════════════════════════════════════════════════
// Contrato IPC — preload ↔ main ↔ renderer (Desktop 1.66.6)
// ────────────────────────────────────────────────────────────────────────────
// Un canal del preload sin handler produce UNKNOWN_CHANNEL en runtime. El main
// registra algunos canales de forma dinámica (`cloudDirect:${name}`), por eso el
// chequeo también acepta prefijos dinámicos; de lo contrario daría un falso
// positivo.
// ════════════════════════════════════════════════════════════════════════════

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
let failed = 0;

const fail = message => { failed++; console.error('  ✗', message); };
const ok = message => console.log('  ✓', message);

const preloadSource = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const mainSource = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const handlerDir = path.join(root, 'src', 'main', 'ipc', 'handlers');
const handlerSources = fs.existsSync(handlerDir)
  ? fs.readdirSync(handlerDir).filter(file => file.endsWith('.js'))
      .map(file => fs.readFileSync(path.join(handlerDir, file), 'utf8'))
  : [];
const allHandlerSource = [mainSource, ...handlerSources].join('\n');

const preloadChannels = [...preloadSource.matchAll(/invoke\(\s*'([^']+)'/g)].map(m => m[1]);
const staticHandlers = [...allHandlerSource.matchAll(/ipcMain\.handle\(\s*'([^']+)'/g)].map(m => m[1]);
// Registros con plantilla: ipcMain.handle(`dominio:${nombre}`, …)
const dynamicPrefixes = [...allHandlerSource.matchAll(/ipcMain\.handle\(\s*`([^`$]*)\$\{/g)]
  .map(m => m[1])
  .filter(Boolean);

const uniquePreload = [...new Set(preloadChannels)];
const handlerSet = new Set(staticHandlers);

const missing = uniquePreload.filter(channel =>
  !handlerSet.has(channel) && !dynamicPrefixes.some(prefix => channel.startsWith(prefix)));

if (missing.length) missing.forEach(channel => fail(`preload llama "${channel}" y main no lo registra`));
else ok(`${uniquePreload.length} canales del preload cubiertos (${dynamicPrefixes.length} prefijos dinámicos)`);

const duplicates = staticHandlers.filter((channel, index) => staticHandlers.indexOf(channel) !== index);
if (duplicates.length) [...new Set(duplicates)].forEach(channel => fail(`handler duplicado: ${channel}`));
else ok(`${staticHandlers.length} handlers estáticos sin duplicados`);

// Todos los módulos del renderer deben estar cargados por index.html.
const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const loaded = new Set([...html.matchAll(/src="js\/([^"]+)"/g)].map(m => m[1]));
function rendererFilesIn(directory, prefix = '') {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const name = prefix + entry.name;
    return entry.isDirectory()
      ? rendererFilesIn(path.join(directory, entry.name), name + '/')
      : (entry.name.endsWith('.js') ? [name] : []);
  });
}
const rendererFiles = rendererFilesIn(path.join(root, 'src', 'js'));
const notLoaded = rendererFiles.filter(file => !loaded.has(file));
const missingFiles = [...loaded].filter(file => !rendererFiles.includes(file));

if (notLoaded.length) notLoaded.forEach(file => fail(`src/js/${file} no se carga en index.html`));
else ok(`${rendererFiles.length} módulos del renderer cargados por index.html`);
if (missingFiles.length) missingFiles.forEach(file => fail(`index.html carga js/${file}, que no existe`));

if (failed) {
  console.error(`\n✗ Contrato IPC roto (${failed} problema(s)).`);
  process.exit(1);
}
console.log('\n✓ Contrato IPC intacto: preload, main (estático + dinámico) y renderer coinciden.');
