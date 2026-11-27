'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const DB = require('../database');
const mode = process.argv[2] || 'catalog';
const directory = fs.mkdtempSync(path.join(os.tmpdir(),'velo-c2-catalog-'));
const result = {};
const plain = value => value === undefined ? null : JSON.parse(JSON.stringify(value));
function scrub(value) {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value==='object') return Object.fromEntries(Object.entries(value).filter(([key])=>!['created_at','updated_at','last_price_changed_at'].includes(key)).map(([key,item])=>[key,scrub(item)]));
  return value;
}
async function run() {
  try {
    DB.initDB(directory);
    require('../versioning').initVersioning(DB.getDB(),directory);
    const db = DB.getDB();
    const base = {code:'C2-REG',name:'Artículo sintético',model:'Modelo C2',cost:50,price:118,stock:10,stock_min:3};
    const id = DB.productsRepo.create(base);
    DB.productsRepo.update(id,{...base,price:236},{reason:'Caracterización C2'});
    DB.productsRepo.adjustStock(id,-2,'salida','Fixture C2');
    const device = DB.productsRepo.create({code:'C2-TECH',name:'Equipo sintético',cost:0,price:1000,stock:0,serialized:1});
    DB.productUnitsRepo.create({product_id:device,serial:'C2-SERIAL-1',unit_cost:100});
    DB.productUnitsRepo.create({product_id:device,serial:'C2-SERIAL-2',unit_cost:200});
    db.prepare('UPDATE product_units SET received_at=? WHERE product_id=?').run('2026-01-02 10:00:00',device);
    const hidden = DB.productsRepo.create({code:'C2-OFF',name:'Artículo inactivo',cost:1,price:2,stock:1});
    DB.productsRepo.delete(hidden);
    if (mode==='catalog') {
      const listed=DB.productsRepo.getAll();
      const regular=listed.find(p=>p.id===id),serialized=listed.find(p=>p.id===device);
      assert.equal(regular.stock,8);
      assert.equal(serialized.stock,2);
      assert.equal(serialized.effective_cost,150);
      assert.equal(serialized.effective_inventory_value,300);
      assert.equal(listed.some(p=>p.id===hidden),false);
      assert.equal(DB.productsRepo.getById(hidden).active,0);
      assert.equal(DB.productsRepo.getById(-1),undefined);
      assert.equal(DB.productsRepo.getMovements(id).length,1);
      assert.equal(DB.productsRepo.getPriceHistory(id,1).length,1);
      result.keys=Object.keys(DB.productsRepo);
      result.list=scrub(listed);
      result.single=scrub(DB.productsRepo.getById(id));
      result.movements=scrub(DB.productsRepo.getMovements(id));
      result.history=scrub(DB.productsRepo.getPriceHistory(id,0));
      // La lectura no modifica las cantidades, unidades ni historial.
      assert.equal(DB.productsRepo.getById(id).stock,8);
      assert.equal(DB.productUnitsRepo.countInStock(device),2);
      db.close();
      const second=path.join(directory,'second');
      DB.initDB(second);
      require('../versioning').initVersioning(DB.getDB(),second);
      assert.deepEqual(DB.productsRepo.getAll(),[],'lee la conexión del negocio vigente');
    } else if (mode==='ipc') {
      const handlers=new Map();
      let broken=false;
      const getDb=()=>{if(broken)throw new Error('Base no disponible');return db;};
      let register;
      if(process.env.VELO_C2_IPC_ORIGINAL) {
        const module={exports:{}};
        vm.runInNewContext(fs.readFileSync(process.env.VELO_C2_IPC_ORIGINAL,'utf8'),{module,require:()=>({getDB:getDb})});
        register=module.exports.registerCatalogReadHandlers;
      } else register=require('../src/main/ipc/handlers/catalog-read').registerCatalogReadHandlers;
      register({ipcMain:{handle:(name,fn)=>{assert.ok(!handlers.has(name));handlers.set(name,fn);}},productsRepo:DB.productsRepo,productUnitsRepo:DB.productUnitsRepo,db,getDb});
      assert.equal(handlers.size,8);
      result.products=scrub(plain(await handlers.get('products:getAll')()));
      result.models=plain(await handlers.get('products:getModels')());
      assert.ok(result.models.models.includes(DB.productsRepo.getById(id).model));
      result.movements=scrub(plain(await handlers.get('products:getMovements')(null,{productId:id})));
      result.history=scrub(plain(await handlers.get('products:getPriceHistory')(null,{productId:id,limit:1})));
      result.categories=plain(await handlers.get('categories:getAll')());
      result.units=scrub(plain(await handlers.get('productUnits:listForProduct')(null,{productId:device})));
      result.overview=plain(await handlers.get('productUnits:overview')(null,{productId:device}));
      result.found=scrub(plain(await handlers.get('productUnits:findByImei')(null,{imei:'C2-SERIAL-1'})));
      assert.equal(result.found.found,true);
      assert.equal(result.found.product.id,device);
      assert.deepEqual(plain(await handlers.get('productUnits:findByImei')(null,{imei:'NO-EXISTE'})),{ok:true,found:false,data:null});
      broken=true;
      assert.deepEqual(plain(await handlers.get('products:getModels')()),{ok:false,models:[]});
      assert.deepEqual(plain(await handlers.get('categories:getAll')()),{ok:false,error:'Base no disponible'});
      // Los tres lectores originales propagan errores, sin envolverlos en {ok,data}.
      const repoFailure=new Error('Fallo de lector');
      for(const method of ['getAll','getMovements','getPriceHistory']) {
        const saved=DB.productsRepo[method];DB.productsRepo[method]=()=>{throw repoFailure;};
        try {
          const channel={'getAll':'products:getAll','getMovements':'products:getMovements','getPriceHistory':'products:getPriceHistory'}[method];
          await assert.rejects(()=>handlers.get(channel)(null,{productId:id}),/Fallo de lector/);
        } finally {DB.productsRepo[method]=saved;}
      }
    } else throw new Error('Modo no reconocido');
    const baseline=process.env.VELO_C2_BASELINE;
    if(baseline) {
      const normalized=plain(result);
      if(process.env.VELO_C2_RECORD==='1')fs.writeFileSync(baseline,JSON.stringify(normalized,null,2));
      else assert.deepEqual(normalized,JSON.parse(fs.readFileSync(baseline,'utf8')));
    }
    console.log(`✓ C2 ${mode}: datos, contratos y conexión verificados en SQLite sintético`);
  } finally {
    try {DB.getDB().close();} catch {}
    fs.rmSync(directory,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
