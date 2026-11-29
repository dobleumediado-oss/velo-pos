'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
if(!process.env.VELO_RUNNER_PROFILE)process.env.VELO_RUNNER_PROFILE=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'velo-runner-')),'electron-user-data');
require('./runner-electron-profile.cjs')();
const {app,BrowserWindow,ipcMain}=require('electron');
const bridge=require('../src/main/ipc-bridge');
const {createSessionAuthority}=require('../src/main/ipc-security');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'velo-c5-electron-'));
fs.mkdirSync(path.join(root,'src'));
fs.writeFileSync(path.join(root,'src/index.html'),'<!doctype html><title>C5 sintético</title>');
// La app se abre por un enlace (en macOS /var → /private/var; en Windows, nombres cortos como
// RUNNER~1): Node resuelve __dirname y Electron carga la ventana desde la carpeta tal como llegó.
// La ventana propia debe ser de confianza igual (fix/ipc-ruta-confiable).
const appPath=path.join(os.tmpdir(),'velo-c5-link-'+process.pid+'-'+Date.now());
fs.symlinkSync(root,appPath,process.platform==='win32'?'junction':'dir');
const preload=path.join(root,'preload.cjs');
fs.writeFileSync(preload,`const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('probe',{login:p=>ipcRenderer.invoke('auth:login',p),create:p=>ipcRenderer.invoke('users:create',p),session:()=>ipcRenderer.invoke('auth:session')});`);
let mainWindow,otherWindow,failed=false,creates=0;
app.whenReady().then(async()=>{
 const source=fs.readFileSync(path.join(__dirname,'../main.js'),'utf8');
 const begin=source.indexOf('  trustedEvent: event => '),end=source.indexOf('\n  verifyRemote:',begin);
 assert(begin>=0&&end>begin);
 const predicate=source.slice(begin+'  trustedEvent: '.length,end).trim().replace(/,$/,'');
 const users=new Map([[11,{id:11,name:'Caja sintética',role:'cajero',active:1,password:'synthetic'}],[91,{id:91,name:'Admin sintético',role:'admin',active:1,password:'synthetic'}]]);
 const options={show:false,webPreferences:{preload,nodeIntegration:false,contextIsolation:true,sandbox:true}};
 mainWindow=new BrowserWindow(options);
 const {isAppIndexUrl}=require('../src/main/trusted-url');
 const trustedEvent=vm.runInNewContext('('+predicate+')',{mainWindow,require,isAppIndexUrl,__dirname:fs.realpathSync(appPath),app:{getAppPath:()=>appPath}});
 const authority=createSessionAuthority({readUser:id=>users.get(id),businessId:()=> 'principal',terminalId:()=> 'synthetic-terminal',localScope:()=>root,trustedEvent});
 bridge.installIpcInterceptor(ipcMain,{security:authority});
 ipcMain.handle('auth:login',async(_e,args)=>args.password==='synthetic-test-only'?{ok:true,user:users.get(args.id)}:{ok:false});
 ipcMain.handle('auth:session',async()=>({ok:false}));
 const a=source.indexOf("ipcMain.handle('users:create'"),z=source.indexOf("ipcMain.handle('users:update'",a);
 vm.runInNewContext(source.slice(a,z),{ipcMain,authRepo:{findById:id=>users.get(id)},usersRepo:{create:()=>{creates++;return 1;}},audit:()=>{}});
 await mainWindow.loadFile(path.join(appPath,'src/index.html'));
 const evaluate=script=>mainWindow.webContents.executeJavaScript(script);
 assert.equal(await evaluate(`probe.create({requestUserId:91,data:{}}).then(()=>false,()=>true)`),true);
 assert.equal((await evaluate(`probe.login({id:11,password:'synthetic-test-only'})`)).ok,true);
 assert.equal(await evaluate(`probe.create({requestUserId:91,data:{name:'Sintético',role:'cajero'}}).then(()=>false,()=>true)`),true);assert.equal(creates,0);
 assert.equal((await evaluate(`probe.login({id:91,password:'synthetic-test-only'})`)).ok,true);
 assert.equal((await evaluate(`probe.create({requestUserId:91,data:{name:'Sintético',role:'cajero'}})`)).ok,true);assert.equal(creates,1);
 await mainWindow.webContents.reload();
 if(mainWindow.webContents.isLoading())await new Promise(resolve=>mainWindow.webContents.once('did-finish-load',resolve));
 assert.equal((await evaluate('probe.session()')).user.id,91,'reload restaura desde main sin usuario declarado');
 otherWindow=new BrowserWindow(options);await otherWindow.loadFile(path.join(appPath,'src/index.html'));
 assert.equal(await otherWindow.webContents.executeJavaScript(`probe.login({id:91,password:'synthetic-test-only'}).then(()=>false,()=>true)`),true,'otra ventana no recibe autoridad');
 assert.equal(creates,1);
 console.log('PASS C5 Electron real: emisor/frame, sesión IPC, suplantación, permiso legítimo, reload y carpeta abierta por un enlace; ninguna base abierta');
}).catch(error=>{console.error(error);failed=true;}).finally(()=>{
 try{otherWindow?.destroy();mainWindow?.destroy();fs.rmSync(appPath,{force:true});fs.rmSync(root,{recursive:true,force:true});}finally{app.exit(failed?1:0);}
});
