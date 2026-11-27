'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');

// Usa el orden de carga real; no presupone que todo el POS viva en un archivo.
function readPosSource() {
  const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
  const files = [...html.matchAll(/<script[^>]*\bsrc="(js\/[^"]+)"/g)]
    .map(match => match[1])
    .filter(file => file === 'js/pos.js' || file.startsWith('js/pos/'));
  if (!files.includes('js/pos.js')) throw new Error('index.html no carga el punto de entrada POS');
  return files.map(file => fs.readFileSync(path.join(root, 'src', file), 'utf8')).join('\n');
}
module.exports = { readPosSource };
