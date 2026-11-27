'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=fs.mkdtempSync(path.join(os.tmpdir(),'velo-unpacked-'));
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>['PATH','HOME','USERPROFILE','SystemRoot','SYSTEMROOT','TEMP','TMP','TMPDIR','COMSPEC','PATHEXT','NODE_V8_COVERAGE'].includes(k.toUpperCase())));
Object.assign(env,{CSC_IDENTITY_AUTO_DISCOVERY:'false',NODE_OPTIONS:'--require '+JSON.stringify(path.join(__dirname,'runner-network-guard.cjs').split(path.sep).join('/'))});
if(process.argv[2]&&process.argv[2]!=='--prepare-cache')throw Error('Argumento no permitido');
// Etapa explícita de preparación del toolchain; nunca ejecutar la app ni publicar.
if(process.argv[2]==='--prepare-cache')delete env.NODE_OPTIONS;
const result=spawnSync(process.execPath,[require.resolve('electron-builder/out/cli/cli.js'),'--dir','--publish','never','--config.npmRebuild=false','--config.electronDist='+path.join(root,'node_modules/electron/dist'),'--config.directories.output='+out],{
 cwd:root,env,stdio:'inherit',timeout:600000,
});
if(result.error)throw result.error;
if(result.status!==0)process.exit(result.status??1);
function archives(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?archives(path.join(dir,e.name)):e.name==='app.asar'?[path.join(dir,e.name)]:[]);}
const found=archives(out);if(found.length!==1)throw Error('Se esperaba un app.asar');
const names=require('@electron/asar').listPackage(found[0]).map(name=>name.replace(/\\/g,'/'));
for(const name of ['/lib/support-access.js','/src/main/ipc-security.js','/src/main/ipc-policy.js','/src/main/console-authority.js','/database.js','/main.js','/src/main/ipc/handlers/catalog-read.js','/src/js/pos/cart-view.js','/src/js/pos/catalog-query.js','/src/js/pos/scanner.js','/src/js/pos/drafts-controller.js','/src/js/pos/customer-selection.js','/src/js/pos/payment-modal-view.js','/src/js/pos/runtime.js'])if(!names.includes(name))throw Error('Falta módulo en asar: '+name);
if(names.some(n=>n.startsWith('/data/')||n.includes('/.env')))throw Error('Datos operativos dentro del paquete');
console.log('PASS paquete temporal sin publicar: '+out);
