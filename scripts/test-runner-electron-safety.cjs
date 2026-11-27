'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
if(!process.env.VELO_RUNNER_PROFILE)process.env.VELO_RUNNER_PROFILE=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'velo-runner-')),'electron-user-data');
const stats=require('./runner-electron-profile.cjs')();
const {app,BrowserWindow}=require('electron');
let server,failed=false;
app.whenReady().then(async()=>{
 assert.equal(app.getPath('userData'),process.env.VELO_RUNNER_PROFILE);
 server=require('node:http').createServer((_,res)=>{res.setHeader('Access-Control-Allow-Origin','*');res.end('synthetic-loopback');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const win=new BrowserWindow({show:false,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true}});
 await win.loadURL('data:text/html,<title>Runner seguro</title>');
 assert.equal(await win.webContents.executeJavaScript(`fetch('http://127.0.0.1:${server.address().port}').then(r=>r.text())`),'synthetic-loopback');
 assert.equal(await win.webContents.executeJavaScript("fetch('https://example.com').then(()=>false,()=>true)"),true);
 assert.ok(stats.blocked>0,'Chromium debe cancelar la solicitud antes de salir');
 win.destroy();console.log('PASS perfil temporal Electron, loopback y bloqueo Chromium');
}).catch(error=>{console.error(error);failed=true;}).finally(()=>{if(server)server.close();app.exit(failed?1:0);});
