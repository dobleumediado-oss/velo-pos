'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const DB=require('../database'),Database=require('better-sqlite3');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'velo-c6-context-')),connections=new Set();
const characterize=process.argv.includes('--characterize');
function clean(value){if(Array.isArray(value))return value.map(clean);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([k])=>!['created_at','updated_at'].includes(k)).map(([k,v])=>[k,clean(v)]));return value;}
try {
 DB.initDB(path.join(root,'a'));const a=DB.getDB();connections.add(a);
 const id=Number(DB.customersRepo.create({name:'Empresa sintética C6',customer_type:'company',phones:[{phone:'8095550123',phone_type:'celular',is_primary:1}]}));
 DB.customersRepo.createContact(id,{name:'Contacto sintético C6',phone:'8095550124',is_primary:1});
 DB.customersRepo.createBranch(id,{name:'Sucursal sintética C6',address:'Dirección ficticia',is_primary:1});
 const fixture=clean({all:DB.customersRepo.getAll(),one:DB.customersRepo.getById(id),missing:DB.customersRepo.getById(-1),contacts:DB.customersRepo.getContacts(id),branches:DB.customersRepo.getBranches(id)});
 const file=path.join(__dirname,'fixtures/c6-customer-read.json');
 if(characterize)fs.writeFileSync(file,JSON.stringify(fixture,null,2)+'\n');else assert.deepEqual(fixture,JSON.parse(fs.readFileSync(file,'utf8')));
 const before=a.prepare('SELECT COUNT(*) n FROM customers').get().n;
 assert.throws(()=>a.transaction(()=>{DB.customersRepo.create({name:'NO PERSISTIR C6'});DB.settingsRepo.set('c6_rollback','x');throw Error('synthetic rollback');})(),/synthetic rollback/);
 assert.equal(a.prepare('SELECT COUNT(*) n FROM customers').get().n,before);assert.equal(DB.settingsRepo.get('c6_rollback'),null);
 let detached;
 assert.throws(()=>DB.initDetachedDB(path.join(root,'detached'),d=>{detached=d;assert.equal(DB.getDB(),d);DB.initDetachedDB(path.join(root,'nested'),n=>assert.equal(DB.getDB(),n));assert.equal(DB.getDB(),d);throw Error('detached failure');}),/detached failure/);
 assert.equal(DB.getDB(),a);assert.equal(detached.open,false);assert.deepEqual(clean(DB.customersRepo.getById(id)),fixture.one);
 if(!characterize){
  const context=DB.getDatabaseContext();assert.equal(context.db,a);assert.equal(Object.isFrozen(context),true);
  assert.equal(typeof DB.withCustomerRead,'function');const reader=DB.withCustomerRead(repo=>repo);
  DB.initDB(path.join(root,'b'));const b=DB.getDB();connections.add(b);assert.notEqual(b,a);
  assert.equal(DB.customersRepo.getById(id),null);assert.deepEqual(clean(reader.getById(id)),fixture.one);
  assert.throws(()=>DB.withUnitOfWork(()=>{assert.equal(DB.getDB(),a);DB.customersRepo.create({name:'UOW ROLLBACK C6'});DB.settingsRepo.set('c6_uow','x');throw Error('uow failure');},context),/uow failure/);
  assert.equal(DB.getDB(),b);assert.equal(a.prepare('SELECT COUNT(*) n FROM customers').get().n,before);assert.equal(a.prepare("SELECT value FROM settings WHERE key='c6_uow'").get(),undefined);
  DB.withUnitOfWork(()=>{DB.settingsRepo.set('c6_outer','ok');assert.throws(()=>DB.withUnitOfWork(()=>{DB.settingsRepo.set('c6_inner','no');throw Error('inner');}),/inner/);assert.equal(DB.settingsRepo.get('c6_inner'),null);assert.equal(DB.settingsRepo.get('c6_outer'),'ok');assert.throws(()=>DB.initDB(path.join(root,'forbidden')),/contexto|Contexto/);});
  assert.equal(fs.existsSync(path.join(root,'forbidden')),false);
  let ran=false;assert.throws(()=>DB.withUnitOfWork(async()=>{ran=true;}),/síncron/);assert.equal(ran,false);
  const {createCustomerReadRepo}=require('../src/main/repos/customer-read-repo');
  const minimal=new Database(':memory:');connections.add(minimal);minimal.exec("CREATE TABLE customers(id INTEGER,name TEXT,active INTEGER,is_walk_in INTEGER);CREATE TABLE customer_contacts(id INTEGER,customer_id INTEGER,active INTEGER,is_primary INTEGER,name TEXT);INSERT INTO customers VALUES(20,'SIN OPCIONALES',1,0)");
  const isolated=createCustomerReadRepo({db:minimal});assert.deepEqual(isolated.getAll()[0].branches,[]);assert.deepEqual(isolated.getAll()[0].phones,[]);assert.deepEqual(isolated.getContacts(20),[]);
  a.close();assert.throws(()=>DB.withUnitOfWork(()=>{},context),/cerrad|disponible/);assert.equal(DB.getDB(),b);
 }
 console.log('PASS C6 contexto: caracterización clientes, negocio/detached/reentrada/rollback'+(characterize?' (antes)':' y UoW/puertos fijados (después)'));
}finally{for(const db of connections)if(db.open)db.close();fs.rmSync(root,{recursive:true,force:true});}
