'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
const root=path.resolve(__dirname,'..');
const modes={supported:'test-c5-supported-runtime.cjs',pdf:'test-pdf-compatibility.js',safety:'test-runner-electron-safety.cjs',inventory:'test-inventory-count-ui.js',excel:'test-excel-ui.js',report:'test-report-export-ecf-ui.js'};
if(process.versions.electron){
 const {app}=require('electron');
 process.on('uncaughtException',()=>{console.error('RUNNER_PROBE_BOOTSTRAP_FAILED');app.exit(1);});
 const mode=process.argv.at(-1),positive=mode.endsWith('-positive'),base=mode.replace('-positive','');
 if(!modes[base])throw Error('Modo de prueba no permitido');
 process.env.VELO_RUNNER_PROFILE=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'velo-runner-')),'electron-user-data');
 const file=path.join(__dirname,modes[base]);let source=fs.readFileSync(file,'utf8');
 if(!positive){
  if(base==='pdf')source=source.replace('app.whenReady().then(run)',"app.whenReady().then(()=>{throw Error('SYNTHETIC_RUNNER_FAILURE')})");
  else source=source.replace(/^(\s*)assert\./m,"$1throw Error('SYNTHETIC_RUNNER_FAILURE');\n$1assert.");
  if(!source.includes("throw Error('SYNTHETIC_RUNNER_FAILURE')"))throw Error('No se inyectó la falla sintética');
 }
 console.log('RUNNER_PROBE_SOURCE:'+path.basename(file));
 const mod=new Module(file);mod.filename=file;mod.paths=Module._nodeModulePaths(path.dirname(file));mod._compile(source,file);
}else{
 const {spawnSync}=require('node:child_process');
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>['PATH','HOME','USERPROFILE','SYSTEMROOT','TEMP','TMP','TMPDIR','COMSPEC','PATHEXT','DISPLAY','NODE_V8_COVERAGE'].includes(k.toUpperCase())));
 env.NODE_OPTIONS='--require '+JSON.stringify(path.join(__dirname,'runner-network-guard.cjs').split(path.sep).join('/'));
 const positive=process.argv[2]==='--positive';
 const results=[];
 for(const mode of positive?['pdf','safety']:Object.keys(modes)){
  const r=spawnSync(require('electron'),['--no-sandbox',__filename,mode+(positive?'-positive':'')],{cwd:root,env,encoding:'utf8',timeout:120000});
  const marker=positive?(mode==='pdf'?'PDF QA:':'PASS perfil temporal'):'SYNTHETIC_RUNNER_FAILURE';
  results.push({mode,code:r.status,expectedCode:positive?0:1,markerFound:(r.stdout+r.stderr).includes(marker),sourceMarkerFound:(r.stdout+r.stderr).includes('RUNNER_PROBE_SOURCE:'+modes[mode]),error:r.error?.code||null});
 }
 console.log(JSON.stringify(results));
 if(results.some(r=>r.code!==r.expectedCode||!r.markerFound||!r.sourceMarkerFound))process.exitCode=1;
}
