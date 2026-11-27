'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const specs = [
  ['reports','Reports',{'summary':'summary','paymentsHistory':'paymentsHistory','priceChanges':'priceChanges','lowStock':'lowStock','creditAlerts':'creditAlerts','dailyTrend':'dailyTrend','monthlyTrend':'monthlyTrend'}],
  ['crm','Crm',{'overview':'overview','logInteraction':'logInteraction','interactions':'interactionsFor','customer360':'customer360','inventoryOverview':'inventoryOverview','product360':'product360','warehouseReview':'warehouseReview','categoryTemplates':'categoryTemplates','saveCategoryTemplate':'saveCategoryTemplate','setProductCare':'setProductCare','contactToday':'contactToday','learningStats':'learningStats'}],
  ['suppliers','Suppliers',{'getAll':'getAll','create':'create','update':'update','delete':'delete'}],
  ['branches','Branches',{'getAll':'getAll','create':'create','update':'update','delete':'delete'}],
  ['vehicles','Vehicles',{'getAll':'getAll','create':'create','update':'update','delete':'delete','calcFuel':'calcFuelCost'}],
  ['techDescriptions','TechDescriptions',{'save':'save','list':'list','delete':'remove'}],
];
const plain = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
async function run() {
  const originals = process.env.VELO_IPC_ORIGINALS ? JSON.parse(fs.readFileSync(process.env.VELO_IPC_ORIGINALS,'utf8')) : null;
  const observations = [];
  for (const [domain,title,methods] of specs) {
    const handlers = new Map();
    const calls = [];
    let fail = false, denied = false, active = 'tech', absent = '';
    let user = {id:1,name:'QA',role:'superadmin'};
    const repository = new Proxy({}, { get(_,method) { return (...args) => {
      calls.push({method:String(method),args:plain(args)});
      if(fail) throw new Error('Fallo de repositorio');
      if(absent===method) return null;
      if(['create','save','logInteraction'].includes(method)) return 41;
      if(method==='saveCategoryTemplate') return {ok:true,applied:3};
      if(method==='setProductCare') return {ok:true};
      return [{id:41}];
    }; } });
    const authorize = () => { if(denied) throw new Error('Sin permiso de módulo'); return user; };
    const deps = {
      ipcMain:{handle(channel,fn){assert.ok(!handlers.has(channel));handlers.set(channel,fn);}},
      reportsRepo:repository,crmRepo:repository,suppliersRepo:repository,
      branchesRepo:repository,vehiclesRepo:repository,techDescriptionTemplatesRepo:repository,
      authRepo:{findById:()=>user},_moduleAuthorizedUser:authorize,_inventoryAuthorizedUser:authorize,
      audit:()=>{},getFuelPricesCached:async()=>({data:{premium:300}}),getActiveVertical:()=>({id:active}),
    };
    let register;
    if(originals && originals[domain]) {
      const module={exports:{}};
      vm.runInNewContext(originals[domain],{module,console:{error(){}},require:()=>({getActiveVertical:deps.getActiveVertical})});
      register=module.exports[`register${title}Handlers`];
    } else register=require(`../src/main/ipc/handlers/${domain}.js`)[`register${title}Handlers`];
    register(deps);
    assert.equal(handlers.size,Object.keys(methods).length);
    const input=()=>({requestUserId:1,id:3,customerId:2,productId:3,vehicleId:4,distanceKm:70,
      data:{name:'QA',brand:'Marca',model:'Modelo'},template:{category:'QA'},attrs:{},limit:0,fullDetail:'true'});
    for(const [action,method] of Object.entries(methods)) {
      const channel=`${domain}:${action}`;
      calls.length=0;
      const result=plain(await handlers.get(channel)(null,input()));
      if(domain==='reports'&&['lowStock','creditAlerts'].includes(action)) assert.ok(Array.isArray(result));
      else assert.equal(result.ok,true,channel);
      assert.ok(calls.some(c=>c.method===method),channel);
      observations.push({channel,result,calls:plain(calls)});
      fail=true;
      if(domain==='reports'&&['lowStock','creditAlerts'].includes(action)) {
        await assert.rejects(()=>handlers.get(channel)(null,input()),/Fallo de repositorio/);
      } else assert.deepEqual(plain(await handlers.get(channel)(null,input())),{ok:false,error:'Fallo de repositorio'},channel);
      fail=false;
    }
    if(domain==='reports') {
      calls.length=0;await handlers.get('reports:summary')(null,input());
      assert.equal(calls[0].args[3].fullDetail,false,'solo boolean true solicita exportación completa');
      denied=true;
      assert.equal((await handlers.get('reports:summary')(null,input())).ok,false);
      denied=false;user=null;
      assert.equal((await handlers.get('reports:dailyTrend')(null,{})).error,'Usuario no válido');
    }
    const guarded = {
      crm:['logInteraction','saveCategoryTemplate','setProductCare'],
      suppliers:['create','update','delete'],branches:['create','update','delete'],
      vehicles:['create','update','delete'],techDescriptions:['save','list','delete'],
    }[domain]||[];
    denied=true;user={id:2,name:'QA',role:'cajero'};
    for(const action of guarded) {
      calls.length=0;
      const result=await handlers.get(`${domain}:${action}`)(null,input());
      assert.equal(result.ok,false,`${domain}:${action} rechaza sin permiso`);
      assert.equal(calls.length,0,'rechaza antes del repositorio');
    }
    if(domain==='techDescriptions') {
      denied=false;active='pos';
      for(const action of ['save','list','delete']) assert.match((await handlers.get(`${domain}:${action}`)(null,input())).error,/solo está disponible/);
    }
    if(domain==='crm') {
      denied=false;absent='customer360';
      assert.equal((await handlers.get('crm:customer360')(null,input())).error,'Cliente no encontrado');
    }
  }
  const baseline=process.env.VELO_IPC_BASELINE;
  if(baseline) {
    if(process.env.VELO_CAMPAIGN_RECORD==='1')fs.writeFileSync(baseline,JSON.stringify(observations,null,2));
    else assert.deepEqual(observations,JSON.parse(fs.readFileSync(baseline,'utf8')));
  }
  console.log(`✓ Campaña IPC: ${observations.length} canales ejecutados; respuestas, defaults, errores y permisos`);
}
run().catch(error=>{console.error(error);process.exitCode=1;});
