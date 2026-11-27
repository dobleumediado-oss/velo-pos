'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
if(!process.env.VELO_RUNNER_PROFILE)process.env.VELO_RUNNER_PROFILE=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'velo-runner-')),'electron-user-data');
require('./runner-electron-profile.cjs')();
const {app,BrowserWindow,ipcMain}=require('electron');app.disableHardwareAcceleration();
let server,failed=false;
app.whenReady().then(async()=>{
 const anchor=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true}});assert.ok(!anchor.isDestroyed());
 const profile=app.getPath('userData'),html=path.join(profile,'sandbox-preload.html');fs.writeFileSync(html,'<!doctype html><title>Preload sintético</title>');
 let calls=0;ipcMain.handle('auth:session',()=>{calls++;return {ok:false};});
 const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,preload:path.join(__dirname,'../preload.js')}});
 try{
  await win.loadFile(html);
  const state=await win.webContents.executeJavaScript(`Promise.all(Array.from({length:50},()=>window.api.auth.session())).then(rows=>({count:rows.length,anonymous:rows.every(row=>row.ok===false),node:typeof require}))`);
  assert.deepEqual(state,{count:50,anonymous:true,node:'undefined'});assert.equal(calls,50);
 }finally{win.destroy();}
 const {MacUpdater,NsisUpdater,AppImageUpdater}=require('electron-updater');let version=app.getVersion(),requests=0,downloads=0;
 server=require('node:http').createServer((req,res)=>{if(!req.url.split('?')[0].endsWith('.yml')){downloads++;res.statusCode=403;res.end();return;}requests++;res.setHeader('Content-Type','text/yaml');res.end(`version: ${version}\nfiles:\n  - url: never-download.zip\n    sha512: ${Buffer.alloc(64).toString('base64')}\n    size: 2\nreleaseDate: '2026-11-25T00:00:00.000Z'\n`);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url=`http://127.0.0.1:${server.address().port}/`,config=path.join(profile,'synthetic-update.yml');fs.writeFileSync(config,`provider: generic\nurl: ${url}\n`);
 const Updater=process.platform==='darwin'?MacUpdater:process.platform==='win32'?NsisUpdater:AppImageUpdater;
 const updater=new Updater({provider:'generic',url});updater.logger=null;updater.autoDownload=false;updater.autoInstallOnAppQuit=false;updater.forceDevUpdateConfig=true;updater.updateConfigPath=config;
 let available=0,notAvailable=0;updater.on('update-available',()=>available++);updater.on('update-not-available',()=>notAvailable++);
 const current=await updater.checkForUpdates();assert.equal(current.updateInfo.version,app.getVersion());assert.equal(notAvailable,1);
 version='99.0.0';const first=updater.checkForUpdates(),second=updater.checkForUpdates();assert.equal(first,second,'Concurrencia comparte la verificación pendiente');
 const [a,b]=await Promise.all([first,second]);assert.equal(a.updateInfo.version,'99.0.0');assert.equal(b.updateInfo.version,'99.0.0');assert.equal(available,1);assert.equal(requests,2);assert.equal(downloads,0);
 console.log('PASS C5 supported runtime: preload productivo sandbox, 50 IPC concurrentes y updater real con feed sintético/no-update/update-available; sin descargar ni instalar');
}).catch(error=>{console.error(error);failed=true;}).finally(()=>{server?.close();app.exit(failed?1:0);});
