'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),pkg=require('../package.json');
const profile=process.argv[2]||'quick',cloud=pkg.name==='velo-cloud';
if(!['quick','full'].includes(profile))throw Error('Perfil permitido: quick o full');
const out=fs.mkdtempSync(path.join(os.tmpdir(),'velo-runner-')),results=[];
fs.mkdirSync(path.join(out,'coverage'));
if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,'report='+out+'\n');
// No heredar variables de aplicación, tokens ni archivos .env del operador.
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>['PATH','HOME','USERPROFILE','SystemRoot','SYSTEMROOT','TEMP','TMP','TMPDIR','COMSPEC','PATHEXT','DISPLAY'].includes(k.toUpperCase())));
Object.assign(env,{LC_ALL:'C',LANG:'C',VELO_RUNNER_PROFILE:path.join(out,'electron-user-data'),NODE_ENV:'test',CI:'1',MAIL_PROVIDER:'disabled',OBJECT_STORAGE_PROVIDER:'disabled',RESET_TOKEN_DELIVERY:'disabled',NEXT_TELEMETRY_DISABLED:'1',VELO_ENV_FILE:path.join(out,'test.env'),NODE_V8_COVERAGE:path.join(out,'coverage'),NODE_OPTIONS:'--require '+JSON.stringify(path.join(__dirname,'runner-network-guard.cjs').split(path.sep).join('/'))});
fs.writeFileSync(env.VELO_ENV_FILE,'# Entorno sintético exclusivo del runner\n',{mode:0o600});
const npm=process.platform==='win32'?'npm.cmd':'npm';
let cluster=false;
async function run(name,cmd,args,options={}){
 const start=Date.now(),log=path.join(out,name.replace(/[^\w-]/g,'_')+'.log');
 const fd=fs.openSync(log,'w');
 const childEnv={...env,...options.env};
 if(!/^(test:|vitest$|upgrade-synthetic$|sandbox-api$|electron-safety$|electron-exit-codes$)/.test(name))delete childEnv.NODE_V8_COVERAGE;
 const code=await new Promise(resolve=>{
  const child=spawn(cmd,args,{cwd:root,env:childEnv,stdio:[options.input?'pipe':'ignore',fd,fd],detached:process.platform!=='win32',shell:process.platform==='win32'&&cmd===npm});
  let timed=false;const timer=setTimeout(()=>{timed=true;if(process.platform==='win32'){require('node:child_process').spawnSync('taskkill',['/pid',String(child.pid),'/T','/F']);}else{try{process.kill(-child.pid,'SIGTERM');}catch{child.kill();}}},options.timeout||600000);
  child.on('error',()=>{clearTimeout(timer);resolve(127);});
  child.on('close',code=>{clearTimeout(timer);resolve(timed?124:code??1);});
  if(options.input){child.stdin.on('error',()=>{});child.stdin.end(options.input);}
 });
 fs.closeSync(fd);results.push({name,code,coverageEnabled:Boolean(childEnv.NODE_V8_COVERAGE),status:code===0?'PASS':code===124?'TIMEOUT':'FAIL',seconds:(Date.now()-start)/1000,log});
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({profile,cloud,runtime:{node:process.version,v8:process.versions.v8,platform:process.platform,arch:process.arch,packageVersion:pkg.version},results},null,2));
 console.log(`${code===0?'PASS':'FAIL'} ${name} (${results.at(-1).seconds}s)`);
 if(code&&!options.allowFailure)throw Error('Falló '+name+'; ver '+log);
}
const npmRun=name=>run(name,npm,['run',name]);
async function database(){
 if(process.platform==='win32')throw Error('PostgreSQL aislado local requiere pg_ctl/initdb POSIX; usar runner hospedado Linux');
 const port=await new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolve(port));});});
 const bin=process.env.VELO_PG_BIN||'/usr/local/bin';
 const data=path.join(out,'postgres');fs.mkdirSync(path.join(out,'socket'));
 await run('pg-init',path.join(bin,'initdb'),['-D',data,'-U','velo_runner_admin','--auth=trust','--no-locale','-E','UTF8']);
 await run('pg-start',path.join(bin,'pg_ctl'),['-D',data,'-l',path.join(out,'postgres.log'),'-o',`-h 127.0.0.1 -p ${port} -k ${path.join(out,'socket')}`,'-w','start']);cluster=true;
 await run('pg-role',path.join(bin,'psql'),['-h','127.0.0.1','-p',String(port),'-U','velo_runner_admin','-d','postgres','-v','ON_ERROR_STOP=1'],{input:'CREATE ROLE velo_runner_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;\nCREATE DATABASE velo_runner_sandbox OWNER velo_runner_app;\n'});
 env.DATABASE_URL=`postgresql://velo_runner_app@127.0.0.1:${port}/velo_runner_sandbox?schema=public`;
 env.RUN_DB_TESTS='1';
 await run('pg-runtime-role',path.join(bin,'psql'),[env.DATABASE_URL.split('?')[0],'-v','ON_ERROR_STOP=1','-c',"DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)) THEN RAISE EXCEPTION 'Rol inseguro'; END IF; END $$;"]);
 await npmRun('db:migrate:deploy');
}
async function main(){
 console.log('Informes: '+out);
 await run('runner-safety',process.execPath,['scripts/test-runner-safety.cjs']);
 if(cloud){
  env.DATABASE_URL='postgresql://disabled@127.0.0.1:1/velo_runner_disabled';
  await npmRun('db:generate');await npmRun('lint');await npmRun('typecheck');
  if(profile==='full')await database();
  await run('vitest',process.execPath,['node_modules/vitest/vitest.mjs','run','--no-file-parallelism','--reporter=default','--reporter=json','--outputFile='+path.join(out,'vitest.json')],{timeout:1800000});
  if(profile==='full')await npmRun('build');
 }else{
  await run('syntax',process.execPath,['scripts/test-runner-syntax.cjs']);
  if(profile==='full')await run('electron-safety',process.execPath,['node_modules/electron/cli.js','--no-sandbox','scripts/test-runner-electron-safety.cjs']);
  if(profile==='full')await run('electron-exit-codes',process.execPath,['scripts/test-runner-electron-exit.cjs']);
  const quick=['test:c6-ipc', 'test:c6-modal', 'test:c6-pos','test:c6-context','test:c5-runtime-dependencies','test:c5-supported-runtime','test:c5-app-smoke','test:c5-runtime','test:c5-electron','test:c5-startup','test:c5-authorization','test:c4-pos','test:c3-pos','test:url','test:business-dates','test:ipc-contract','test:banking-handlers','test:c2-catalog','test:c2-catalog-ipc','test:c2-presentation','test:campaign-ipc','test:pos','test:user-permissions','verify:packaging'];
  const all=[...new Set(['test','test:tech-readiness'].flatMap(k=>pkg.scripts[k].split(' && ').map(x=>x.replace('npm run ','').trim())).concat(['test:crm','verify:packaging','test:ipc-contract']))];
  for(const name of profile==='quick'?quick:all){
   if(!pkg.scripts[name]||/publish always|createReleaseTag|resetDB/.test(pkg.scripts[name]))throw Error('Comando no permitido: '+name);
   await npmRun(name);
  }
  if(profile==='full'){
   await run('upgrade-synthetic',process.execPath,['scripts/run-electron-node.js','scripts/test-runner-upgrade.cjs']);
   await run('package-unpacked',process.execPath,['scripts/test-runner-package.cjs']);
  }
 }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(async()=>{
 if(cluster||fs.existsSync(path.join(out,'postgres','postmaster.pid')))await run('pg-stop',path.join(process.env.VELO_PG_BIN||'/usr/local/bin','pg_ctl'),['-D',path.join(out,'postgres'),'-m','fast','-w','stop'],{allowFailure:true});
 if(results.at(-1)?.name==='pg-stop'&&results.at(-1).code)process.exitCode=1;
 require('./runner-coverage.cjs')(path.join(out,'coverage'),root);
 console.log('Resultados conservados: '+out);
});
