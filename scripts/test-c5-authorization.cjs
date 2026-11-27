'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createSessionAuthority } = require('../src/main/ipc-security');
const { BOOTSTRAP, rolesFor, publicResult } = require('../src/main/ipc-policy');
const { signConsoleRequest, createConsoleVerifier } = require('../src/main/console-authority');
const bridge = require('../src/main/ipc-bridge');
let passed = 0;
const test = async (label, run) => { await run(); passed++; console.log('PASS '+label); };
const user = (id, role) => ({ id,role,name:'Usuario sintético '+id,active:1,password:'synthetic-hash-'+id,module_permissions:'{}' });
const users = new Map([[11,user(11,'cajero')],[91,user(91,'admin')],[99,user(99,'superadmin')]]);
let time = 1000, business = 'principal';
const event = { sender:{ id:7 },senderFrame:{ url:'file:///synthetic/index.html' } };
const event2 = { sender:{ id:8 },senderFrame:event.senderFrame };
function authority(extra = {}) {
  return createSessionAuthority({ readUser:id=>users.get(Number(id)),businessId:()=>business,
    terminalId:()=> 'terminal-synthetic',localScope:()=>business,trustedEvent:e=>e === event || e === event2,
    now:()=>time,ttlMs:1000,maxAgeMs:5000,...extra });
}
const ipc = { transport:'ipc',event };
const rpc = token => ({ transport:'rpc',terminalId:'terminal-synthetic',businessId:business,sessionToken:token });
async function login(auth,id,context=ipc) {
  const ticket = await auth.begin('auth:login',{ email:'synthetic',password:'synthetic',terminalId:context.terminalId || 'terminal-synthetic' },context);
  return auth.complete('auth:login',{ ok:true,user:users.get(id) },ticket);
}
async function rejectsCode(run, code) { await assert.rejects(run, error=>error.code === code); }

(async () => {
  const auth = authority();
  await test('sin sesión no consulta ni muta negocio',()=>rejectsCode(()=>auth.begin('sales:getAll',{},ipc),'SESSION_REQUIRED'));
  await test('emisor no confiable rechazado antes de login',()=>rejectsCode(()=>auth.begin('auth:login',{}, { transport:'ipc',event:{ sender:{ id:7 } } }),'UNTRUSTED_SENDER'));
  await login(auth,11);
  await test('requestUserId administrativo no eleva cajero',()=>rejectsCode(()=>auth.begin('users:create',{ requestUserId:99 },ipc),'FORBIDDEN'));
  await test('suplantación de actor rechazada aun en una operación permitida',()=>rejectsCode(()=>auth.begin('sales:create',{ requestUserId:99 },ipc),'IDENTITY_MISMATCH'));
  await test('suplantación anidada rechazada',()=>rejectsCode(()=>auth.begin('sales:create',{ data:{ requestUserId:99 } },ipc),'IDENTITY_MISMATCH'));
  await test('userId de compras también es actor',()=>rejectsCode(()=>auth.begin('purchases:create',{ userId:99 },ipc),'IDENTITY_MISMATCH'));
  await test('ID de recurso no se reemplaza por actor',async()=>{
    const t = await auth.begin('users:changePassword',{ id:91,requestUserId:11 },ipc);
    assert.equal(t.args.id,91);assert.equal(t.args.requestUserId,11);
  });
  await test('no acepta token IPC desde otra ventana',()=>rejectsCode(()=>auth.begin('sales:getAll',{}, { transport:'ipc',event:event2 }),'SESSION_REQUIRED'));
  await test('privilegios se releen tras cambio de rol',async()=>{
    await login(auth,91);users.get(91).role='cajero';
    await rejectsCode(()=>auth.begin('users:create',{ requestUserId:91 },ipc),'FORBIDDEN');users.get(91).role='admin';
  });
  await test('revocación de cuenta invalida sesión',async()=>{
    users.get(91).active=0;await rejectsCode(()=>auth.begin('sales:getAll',{},ipc),'SESSION_REVOKED');users.get(91).active=1;
  });
  await test('cambio de contraseña invalida sesión previa',async()=>{
    await login(auth,91);users.get(91).password+='-rotated';
    await rejectsCode(()=>auth.begin('sales:getAll',{},ipc),'SESSION_REVOKED');
  });
  await test('cambio propio autorizado conserva sesión para el asistente inicial',async()=>{
    const a=authority();await login(a,91);
    const t=await a.begin('users:changePassword',{id:91,requestUserId:91},ipc);
    users.get(91).password+='-self-change';a.complete('users:changePassword',{ok:true},t);
    assert.equal((await a.begin('sales:getAll',{},ipc)).actor.id,91);
  });
  await test('sesión expirada rechazada',async()=>{
    await login(auth,91);time+=1001;await rejectsCode(()=>auth.begin('sales:getAll',{},ipc),'SESSION_INVALID');
  });
  await test('heartbeat no prolonga sesión vencida',()=>rejectsCode(()=>auth.begin('auth:heartbeat',{ userId:91 },ipc),'SESSION_REQUIRED'));
  await test('heartbeat conserva actor y terminal confiables',async()=>{
    await login(auth,11);const t=await auth.begin('auth:heartbeat',{ userId:11,terminalId:'forged' },ipc);
    assert.equal(t.args.terminalId,'terminal-synthetic');auth.complete('auth:heartbeat',{ ok:true },t);
  });
  await test('logout invalida sesión de main',async()=>{
    auth.complete('auth:logout',{ ok:true },await auth.begin('auth:logout',{ userId:11 },ipc));
    await rejectsCode(()=>auth.begin('sales:getAll',{},ipc),'SESSION_REQUIRED');
  });
  await test('cambio de negocio invalida sesión anterior',async()=>{
    await login(auth,91);business='second';await rejectsCode(()=>auth.begin('sales:getAll',{},ipc),'SESSION_INVALID');business='principal';
  });
  await test('bootstrap no entrega claves ni permisos internos',()=>{
    assert.deepEqual(publicResult('settings:getAll',{ biz_name:'Sintético',connection_access_key:'not-a-real-key',local_mode_password_hash:'synthetic',ecf_password:'synthetic' },false),{ biz_name:'Sintético' });
    const rows=publicResult('users:getAll',[users.get(11)],false);assert.equal(rows[0].password,undefined);assert.equal(rows[0].module_permissions,undefined);
    assert.equal(publicResult('settings:getAll',{ connection_access_key:'synthetic',pos_price_change_password_set:'1' },true).pos_price_change_password_set,'1');
  });
  await test('RPC exige sesión además de dispositivo autorizado',()=>rejectsCode(()=>auth.begin('sales:getAll',{},rpc()),'SESSION_REQUIRED'));
  let token;
  await test('login RPC emite token y conserva identidad servidor',async()=>{
    const result=await login(auth,11,rpc());token=result.transportSessionToken;assert.match(token,/^[a-f0-9]{64}$/);
    assert.equal((await auth.begin('sales:getAll',{},rpc(token))).actor.id,11);
  });
  await test('token RPC ajeno/falso no autoriza',()=>rejectsCode(()=>auth.begin('sales:getAll',{ requestUserId:99 },rpc('forged')),'SESSION_REQUIRED'));
  await test('token no funciona en otra terminal',()=>rejectsCode(()=>auth.begin('sales:getAll',{}, { ...rpc(token),terminalId:'another-terminal' }),'SESSION_INVALID'));
  await test('token no funciona en otro negocio',()=>rejectsCode(()=>auth.begin('sales:getAll',{}, { ...rpc(token),businessId:'other' }),'SESSION_INVALID'));
  await test('login RPC no acepta terminal declarada por payload',()=>rejectsCode(()=>auth.begin('auth:login',{ terminalId:'another-terminal' },rpc()),'IDENTITY_MISMATCH'));
  await test('token remoto nunca llega al renderer',async()=>{
    const client=authority({ verifyRemote:async t=>({ ok:t===token,user:users.get(11) }) });
    const t=await client.begin('auth:login',{ terminalId:'terminal-synthetic' },ipc);
    const result=client.complete('auth:login',{ ok:true,user:users.get(11),transportSessionToken:token },t);
    assert.equal(result.transportSessionToken,undefined);assert.equal((await client.begin('sales:getAll',{},ipc)).remoteToken,token);
  });
  await test('revocación remota se propaga al cliente',async()=>{
    const client=authority({ verifyRemote:async()=>({ ok:false }) });const t=await client.begin('auth:login',{},ipc);
    client.complete('auth:login',{ ok:true,user:users.get(11),transportSessionToken:'b'.repeat(64) },t);
    await rejectsCode(()=>client.begin('sales:getAll',{},ipc),'SESSION_INVALID');
  });
  await test('prueba consola ligada a canal/payload/terminal y sin replay',()=>{
    const secret='a'.repeat(64),channel='serverAdmin:getInfo',args={ requestUserId:99 };
    const proof=signConsoleRequest({ channel,args,terminalId:'terminal-synthetic',actor:users.get(99),secret,now:time });
    const verify=createConsoleVerifier({ secret:()=>secret,now:()=>time });const ctx={ terminalId:'terminal-synthetic',businessId:'principal',consoleProof:proof };
    assert.equal(verify(channel,{ requestUserId:11 },ctx),null);assert.equal(verify(channel,args,{ ...ctx,terminalId:'forged' }),null);
    assert.equal(verify(channel,args,ctx).id,99);assert.equal(verify(channel,args,ctx),null);
    time+=30001;assert.equal(createConsoleVerifier({ secret:()=>secret,now:()=>time })(channel,args,ctx),null);
  });
  await test('ningún canal serverAdmin acepta solo requestUserId',()=>rejectsCode(()=>auth.begin('serverAdmin:getInfo',{ requestUserId:99 },rpc()),'FORBIDDEN'));
  await test('un administrador de otro negocio no obtiene capacidad sobre el principal',()=>{
    const request={channel:'serverAdmin:cloudDirect:status',args:{},terminalId:'synthetic',actor:users.get(91),secret:'a'.repeat(64)};
    assert.throws(()=>signConsoleRequest({...request,sourceBusinessId:'other',remote:true}),/FORBIDDEN/);
    assert.throws(()=>signConsoleRequest({...request,remote:false}),/FORBIDDEN/);
    assert(signConsoleRequest({...request,sourceBusinessId:'principal',remote:true}).signature);
  });

  const callbacks=new Map(),actualAuth=authority();
  const fakeIpc={ handle(channel,fn){ callbacks.set(channel,fn); } };
  bridge.installIpcInterceptor(fakeIpc,{ security:actualAuth,localOnly:new Set(['auth:login','auth:session']) });
  fakeIpc.handle('auth:login',async(_event,args)=> args.password==='synthetic-password'
    ? { ok:true,user:users.get(args.id) } : { ok:false });
  fakeIpc.handle('auth:session',async()=>({ ok:false }));
  let creates=0;
  const main=fs.readFileSync(path.join(__dirname,'../main.js'),'utf8');
  const start=main.indexOf("ipcMain.handle('users:create'");const end=main.indexOf("ipcMain.handle('users:update'",start);
  assert(start>=0&&end>start);
  vm.runInNewContext(main.slice(start,end),{ ipcMain:fakeIpc,authRepo:{ findById:id=>users.get(id) },usersRepo:{ create:()=>{ creates++;return 1; } },audit:()=>{} });
  await test('callback real users:create protegido por interceptor, cajero no suplanta admin',async()=>{
    await callbacks.get('auth:login')(event,{ id:11,password:'synthetic-password' });
    await assert.rejects(()=>callbacks.get('users:create')(event,{ requestUserId:99,data:{ name:'Sintético',role:'cajero' } }));
    assert.equal(creates,0);
  });
  await test('callback real conserva creación legítima de admin',async()=>{
    await callbacks.get('auth:login')(event,{ id:91,password:'synthetic-password' });
    const result=await callbacks.get('users:create')(event,{ requestUserId:91,data:{ name:'Sintético',role:'cajero' } });
    assert.equal(result.ok,true);assert.equal(creates,1);
  });
  await test('login fallido no crea sesión en otra ventana',async()=>{
    await callbacks.get('auth:login')(event2,{ id:99,password:'wrong' });
    await assert.rejects(()=>callbacks.get('users:create')(event2,{ requestUserId:99,data:{} }));assert.equal(creates,1);
  });
  await test('restaurar UI consulta identidad main y nunca confía en cache',async()=>{
    assert.equal((await callbacks.get('auth:session')(event)).user.id,91);
    const app=fs.readFileSync(path.join(__dirname,'../src/js/app.js'),'utf8');assert(app.includes('identity = await window.api.auth.session()'));
  });
  await test('roles sensibles explícitos y política operativa conservada',()=>{
    assert.deepEqual(rolesFor('users:update'),['admin','superadmin']);assert.deepEqual(rolesFor('connection:getInfo'),['superadmin']);
    assert.equal(rolesFor('sales:create'),null);assert(main.includes('security:sessionAuthority'));
  });
  await test('recuperación pública no permite cambiar a modo servidor',()=>rejectsCode(()=>authority().begin('connection:setMode',{ mode:'server' },ipc),'SESSION_REQUIRED'));
  await test('soporte requiere opt-in, instalación correcta y caducidad',()=>{
    const bcrypt=require('bcryptjs'),{ supportExpiry,verifySupportPassword }=require('../lib/support-access');
    const password='Synthetic-support-only';
    const env={ VELO_SUPPORT_PASSWORD_HASH:bcrypt.hashSync(password,10),VELO_SUPPORT_MACHINE_ID:'synthetic-machine',VELO_SUPPORT_EXPIRES_AT:new Date(time+60_000).toISOString() };
    const options={ env,machineId:'synthetic-machine',now:time };
    assert.equal(verifySupportPassword(password,{ env:{},machineId:'synthetic-machine',now:time }),false);
    assert.equal(verifySupportPassword(password,options),true);assert.equal(verifySupportPassword('wrong',options),false);
    assert.equal(verifySupportPassword(password,{ ...options,machineId:'other-machine' }),false);
    assert.equal(supportExpiry({ ...options,now:time+60_001 }),null);
    assert.equal(supportExpiry({ ...options,env:{ ...env,VELO_SUPPORT_EXPIRES_AT:new Date(time+25*3600_000).toISOString() } }),null);
  });
  await test('sesión de soporte no sobrevive a la vigencia del permiso',async()=>{
    const a=authority();const t=await a.begin('auth:login',{},ipc);
    const reply=a.complete('auth:login',{ ok:true,user:users.get(99),supportExpiresAt:time+100 },t);
    assert.equal(reply.supportExpiresAt,undefined);time+=101;
    await rejectsCode(()=>a.begin('users:create',{},ipc),'SESSION_INVALID');
  });
  await test('heartbeat pendiente no revive una sesión cerrada',async()=>{
    const a=authority();await login(a,11);
    const heartbeat=await a.begin('auth:heartbeat',{userId:11},ipc);
    a.complete('auth:logout',{ok:true},await a.begin('auth:logout',{},ipc));
    assert.throws(()=>a.complete('auth:heartbeat',{ok:true},heartbeat),error=>error.code==='SESSION_INVALID');
    await rejectsCode(()=>a.begin('sales:getAll',{},ipc),'SESSION_REQUIRED');
  });
  await test('logout tardío no elimina una sesión nueva',async()=>{
    const a=authority();await login(a,11);const logout=await a.begin('auth:logout',{},ipc);
    await login(a,91);a.complete('auth:logout',{ok:true},logout);
    assert.equal((await a.begin('sales:getAll',{},ipc)).actor.id,91);
  });
  await test('heartbeat tardío no restaura la credencial anterior al cambio propio',async()=>{
    const a=authority();await login(a,91);
    const heartbeat=await a.begin('auth:heartbeat',{userId:91},ipc);
    const change=await a.begin('users:changePassword',{id:91},ipc);
    users.get(91).password+='-concurrent-change';a.complete('users:changePassword',{ok:true},change);
    a.complete('auth:heartbeat',{ok:true},heartbeat);
    assert.equal((await a.begin('sales:getAll',{},ipc)).actor.id,91);
  });
  await test('administrador no crea ni modifica una cuenta superadmin',async()=>{
    const a=authority();await login(a,91);
    await rejectsCode(()=>a.begin('users:create',{data:{role:'superadmin'}},ipc),'FORBIDDEN');
    await rejectsCode(()=>a.begin('users:update',{id:99,data:{role:'cajero'}},ipc),'FORBIDDEN');
    await rejectsCode(()=>a.begin('users:changePassword',{id:99,password:'synthetic'},ipc),'FORBIDDEN');
    await rejectsCode(()=>a.begin('users:update',{id:91,data:{role:'superadmin'}},ipc),'FORBIDDEN');
  });
  await test('consulta de cliente ocasional escapa HTML no confiable',()=>{
    const context=vm.createContext({ window:{} });
    const sourceDir=path.join(__dirname,'../src/js');
    vm.runInContext(fs.readFileSync(path.join(sourceDir,'pos/customer-selection.js'),'utf8'),context);
    const pos=fs.readFileSync(path.join(sourceDir,'pos.js'),'utf8');
    const start=pos.indexOf('function posEscHtml('),end=pos.indexOf('\n}',start)+2;
    vm.runInContext(pos.slice(start,end),context);
    const node={ innerHTML:'',classList:{add(){},remove(){}} },invoice={ cliId:1 };
    const selection=context.window.VeloPOSModules.customers({ getCustomers:()=>[],getDocument:()=>({getElementById:()=>node}),currentInv:()=>invoice,
      searchNorm:v=>String(v).toLowerCase(),digitsOf:()=>'',matchText:()=>false,posEscHtml:context.posEscHtml });
    selection.cbrFilterCli('<img src=x onerror="synthetic()">');
    assert(!node.innerHTML.includes('<img'));assert(node.innerHTML.includes('&lt;img'));
  });
  await test('HTTP RPC real: clave de terminal no sustituye sesión; login/logout y suplantación',async()=>{
    const { once } = require('node:events');
    const { startRpcServer } = require('../src/main/net-server');
    const { rpcCall } = require('../src/main/net-client');
    fakeIpc.handle('auth:logout',async()=>({ ok:true }));
    const server=startRpcServer({ host:'127.0.0.1',port:0,getAccessKey:()=> 'synthetic-device-key',getAllowlist:()=> ['terminal-synthetic'],dispatch:bridge.dispatch });
    try {
      if (!server.server.listening) await once(server.server,'listening');
      const config={ host:'127.0.0.1',port:server.server.address().port,accessKey:'synthetic-device-key',terminalId:'terminal-synthetic',businessId:'principal' };
      const payload={ requestUserId:91,data:{ name:'Sintético',role:'cajero' } };
      const denied=await rpcCall({ ...config,channel:'users:create',args:payload });assert.equal(denied.error,'SESSION_REQUIRED');assert.equal(creates,1);
      const signed=await rpcCall({ ...config,channel:'auth:login',args:{ id:91,password:'synthetic-password' } });assert.equal(signed.ok,true);
      const sessionToken=signed.data.transportSessionToken;assert.match(sessionToken,/^[a-f0-9]{64}$/);
      const forged=await rpcCall({ ...config,sessionToken,channel:'users:create',args:{ ...payload,requestUserId:99 } });assert.equal(forged.error,'IDENTITY_MISMATCH');assert.equal(creates,1);
      const accepted=await rpcCall({ ...config,sessionToken,channel:'users:create',args:payload });assert.equal(accepted.data.ok,true);assert.equal(creates,2);
      const out=await rpcCall({ ...config,sessionToken,channel:'auth:logout',args:{ userId:91 } });assert.equal(out.data.ok,true);
      const revoked=await rpcCall({ ...config,sessionToken,channel:'users:create',args:payload });assert.equal(revoked.error,'SESSION_REQUIRED');assert.equal(creates,2);
    } finally { await server.close(); }
  });
  await test('servidor antiguo sin token no se convierte en identidad local por coincidencia de ID',async()=>{
    const http=require('node:http'),{once}=require('node:events');
    const server=http.createServer((_request,response)=>{response.setHeader('Content-Type','application/json');response.end(JSON.stringify({ok:true,data:{ok:true,user:{...users.get(99),role:'cajero'}}}));});
    server.listen(0,'127.0.0.1');await once(server,'listening');
    try {
      const entries=new Map(),registration={handle:(name,fn)=>entries.set(name,fn)};
      bridge.installIpcInterceptor(registration,{security:authority(),localOnly:new Set(['auth:login','auth:session'])});
      bridge.configureBridge({mode:()=> 'client',client:()=>({host:'127.0.0.1',port:server.address().port,terminalId:'terminal-synthetic',businessId:'principal',accessKey:'synthetic-device'})});
      registration.handle('auth:login',(_event,args)=>bridge.forwardToServer('auth:login',args));
      registration.handle('auth:session',async()=>({ok:false}));
      await assert.rejects(()=>entries.get('auth:login')(event,{email:'synthetic',password:'synthetic'}),error=>error.code==='SESSION_INVALID');
      assert.equal((await entries.get('auth:session')(event)).ok,false);
    } finally { bridge.configureBridge({mode:()=> 'local',client:()=>({})});await new Promise(resolve=>server.close(resolve)); }
  });
  await test('todos los canales registrados de negocio rechazan sesión ausente antes del callback',async()=>{
    const texts=[main,...fs.readdirSync(path.join(__dirname,'../src/main/ipc/handlers')).filter(file=>file.endsWith('.js')).map(file=>fs.readFileSync(path.join(__dirname,'../src/main/ipc/handlers',file),'utf8'))];
    const names=new Set(texts.flatMap(text=>[...text.matchAll(/ipcMain\.handle\(\s*'([^']+)'/g)].map(match=>match[1])));
    const ops=main.slice(main.indexOf('const cloudDirectOps = {'),main.indexOf('async function cloudDirectHere('));
    const dynamic=[...ops.matchAll(/^  (\w+):/gm)].map(match=>match[1]).concat('progress');
    for(const name of dynamic)for(const prefix of ['cloudDirect:','serverAdmin:cloudDirect:'])names.add(prefix+name);
    const entries=new Map();let executed=0,checked=0;
    const registration={handle:(name,fn)=>entries.set(name,fn)};
    bridge.installIpcInterceptor(registration,{security:authority()});
    for(const name of names)registration.handle(name,async()=>{executed++;return {ok:true};});
    for(const name of names){
      if(BOOTSTRAP.has(name)||name==='auth:logout')continue;
      await assert.rejects(()=>entries.get(name)(event,{requestUserId:99}),undefined,name);checked++;
    }
    assert(checked>400);assert.equal(executed,0);
    console.log('Cobertura de entrada: '+names.size+' canales enumerados, '+checked+' protegidos sin ejecutar callbacks');
  });
  console.log('C5 autorización: '+passed+' escenarios aprobados; solo datos/dobles sintéticos');
})().catch(error=>{ console.error(error);process.exitCode=1; });
