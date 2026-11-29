'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
if(!process.versions.electron){
 const {spawnSync}=require('node:child_process');
 // Sin realpath a propósito: la carpeta temporal queda como la da el sistema (en macOS /var es un
 // enlace a /private/var; en Windows suele ser un nombre corto como RUNNER~1). La app debe aceptar
 // su propia ventana aunque su carpeta llegue así (fix/ipc-ruta-confiable).
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'velo-app-smoke-')),copy=path.join(temp,'app');fs.mkdirSync(copy);
 // Lista positiva: ninguna BD, .env, clave del operador ni archivo de licencia.
 for(const name of ['main.js','preload.js','database.js','versioning.js','logger.js','license.js','package.json','lib','src'])fs.cpSync(path.join(root,name),path.join(copy,name),{recursive:true});
 fs.copyFileSync(__filename,path.join(copy,'c5-smoke-driver.cjs'));fs.copyFileSync(path.join(__dirname,'runner-electron-profile.cjs'),path.join(copy,'runner-electron-profile.cjs'));
 const manifest=JSON.parse(fs.readFileSync(path.join(copy,'package.json'),'utf8'));manifest.main='c5-smoke-driver.cjs';fs.writeFileSync(path.join(copy,'package.json'),JSON.stringify(manifest));
 fs.symlinkSync(path.join(root,'node_modules'),path.join(copy,'node_modules'),process.platform==='win32'?'junction':'dir');
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>['PATH','HOME','USERPROFILE','SYSTEMROOT','TEMP','TMP','TMPDIR','COMSPEC','PATHEXT','DISPLAY','NODE_V8_COVERAGE'].includes(k.toUpperCase())));
 env.NODE_ENV='test';env.NODE_OPTIONS='--require '+JSON.stringify(path.join(__dirname,'runner-network-guard.cjs').split(path.sep).join('/'));
 const result=spawnSync(require('electron'),['--no-sandbox',copy,'--isolated-app='+copy,'--velo-root-data-dir='+path.join(temp,'data'),'--velo-data-dir='+path.join(temp,'data')],{cwd:copy,env,encoding:'utf8',timeout:60000});
 const completed=(result.stdout||'').includes('PASS C5 aplicación real aislada');
 console.log(result.stdout||'');if(result.stderr)console.error(result.stderr);
 // Windows suelta los archivos (SQLite, perfil) unos instantes después de cerrar Electron: reintentos.
 try{fs.rmSync(temp,{recursive:true,force:true,maxRetries:10,retryDelay:300});}catch(error){console.error('No se pudo retirar el temporal propio: '+error.message);process.exitCode=1;}
 if(result.status!==0||!completed||result.error){console.error('Falló smoke: '+(result.error?.code||result.status)+'; completado='+completed);process.exitCode=1;}
}else{
 const {app,BrowserWindow}=require('electron');app.disableHardwareAcceleration();
 process.env.VELO_RUNNER_PROFILE=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'velo-runner-')),'electron-user-data');require('./runner-electron-profile.cjs')();
 const copy=process.argv.find(x=>x.startsWith('--isolated-app='))?.split('=').slice(1).join('=');assert(copy&&copy.includes('velo-app-smoke-'));
 let completed=false;const timer=setTimeout(()=>{console.error('Tiempo agotado en smoke');app.exit(1);},45000);
 app.once('browser-window-created',(_e,win)=>{win.webContents.once('did-finish-load',async()=>{
  try{
   const DB=require(path.join(copy,'database.js'));assert.ok(DB.getDB().name.includes('velo-app-smoke-'));
   const password=require('node:crypto').randomUUID();
   const admin=Number(DB.usersRepo.create({name:'Admin sintético',email:'admin@qa.invalid',password,role:'admin'}));
   const cashier=Number(DB.usersRepo.create({name:'Caja sintética',email:'cashier@qa.invalid',password,role:'cajero'}));
   const evaluate=script=>win.webContents.executeJavaScript(script);
   assert.equal(await evaluate('typeof window.api.auth.login'),'function');assert.equal(await evaluate('typeof require'),'undefined');
   assert.equal(await evaluate('window.api.auth.session().then(x=>x.ok)'),false);
   assert.equal(await evaluate(`window.api.users.create({requestUserId:${admin},data:{name:'Nunca crear'}}).then(()=>false,()=>true)`),true);
   assert.equal((await evaluate(`window.api.auth.login(${JSON.stringify({email:'admin@qa.invalid',password})})`)).ok,true);
   assert.equal((await evaluate('window.api.auth.session()')).user.id,admin);
   const list=await evaluate('window.api.users.getAll()');assert.ok(Array.isArray(list)||Array.isArray(list.data));
   assert.equal((await evaluate(`window.api.auth.login(${JSON.stringify({email:'cashier@qa.invalid',password})})`)).ok,true);
   assert.equal((await evaluate('window.api.auth.session()')).user.id,cashier);
   assert.equal(await evaluate(`window.api.users.create({requestUserId:${admin},data:{name:'Nunca crear'}}).then(()=>false,()=>true)`),true);
   completed=true;console.log('PASS C5 aplicación real aislada: main, preload, renderer, SQLite/migraciones, login, terminal, sesión y suplantación denegada; sin facturas');
  }catch(error){
   console.error(error);
   // Diagnóstico: si la app no reconoce su propia ventana, se ve en qué difieren las rutas.
   try{const {pathToFileURL}=require('node:url');console.error('C5 diagnóstico de ruta: '+JSON.stringify({ventana:win.webContents.getURL(),esperada:pathToFileURL(path.resolve(app.getAppPath(),'src/index.html')).href,appPath:app.getAppPath(),mainDir:path.dirname(require.resolve(path.join(copy,'main.js'))),copia:copy,plataforma:process.platform}));}catch{}
  }finally{clearTimeout(timer);app.exit(completed?0:1);}
 });});
 require(path.join(copy,'main.js'));
}
