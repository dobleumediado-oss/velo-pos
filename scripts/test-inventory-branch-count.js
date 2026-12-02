'use strict';
// Conteo físico por sucursal: saldos y equipos de UNA sucursal, ajustes con movimiento (datos ficticios).
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const {openBranchStock}=require('../lib/inventory-branch-opening');
const {assignTerminalBranch}=require('../lib/inventory-terminal-branch'); const {transferStock}=require('../lib/inventory-branch-transfer');
const count=require('../lib/inventory-count');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-branch-count-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 const admin=db.prepare("SELECT id,name FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get();
 const acc=Number(DB.productsRepo.create({code:'CN-1',name:'Accesorio ficticio',cost:5,price:10,wholesale:10,stock:10,taxable:0,tax_pct:0}));
 const phone=Number(DB.productsRepo.create({code:'CN-2',name:'Equipo ficticio',cost:100,price:200,wholesale:200,stock:0,taxable:0,tax_pct:0,serialized:1}));
 DB.productUnitsRepo.setSerialized(phone,true);
 const u1=Number(DB.productUnitsRepo.create({product_id:phone,imei:'370000000000001',status:'en_stock',unit_cost:100}));
 const u2=Number(DB.productUnitsRepo.create({product_id:phone,imei:'370000000000002',status:'en_stock',unit_cost:100}));
 const A=Number(db.prepare("INSERT INTO branches(name,active) VALUES('A ficticia',1)").run().lastInsertRowid);
 const B=Number(db.prepare("INSERT INTO branches(name,active) VALUES('B ficticia',1)").run().lastInsertRowid);
 openBranchStock(db,A);
 transferStock(db,{operationId:'op-conteo-0001',productId:acc,quantity:4,fromBranchId:A,toBranchId:B,reason:'Preparar conteo',userId:admin.id});
 transferStock(db,{operationId:'op-conteo-0002',productId:phone,unitId:u2,fromBranchId:A,toBranchId:B,reason:'Preparar conteo',userId:admin.id});
 const q=(b)=>db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=? AND branch_id=?').get(acc,b).quantity;
 assert.throws(()=>count.startCount(db,admin.id),/sucursal de inventario asignada/);
 const draft=count.startCount(db,admin.id,{branchId:A});
 assert.equal(draft.session.branch_name,'A ficticia');
 const prod=draft.lines.find(l=>l.product_id===acc); assert.equal(prod.snapshot_qty,6);
 assert.deepEqual(draft.lines.filter(l=>l.unit_id).map(l=>l.unit_id),[u1]); // solo equipos de A
 assert.equal(count.getDraft(db,{branchId:B}),null); assert.equal(count.startCount(db,admin.id,{branchId:B}).lines.find(l=>l.product_id===acc).snapshot_qty,4);
 // La sucursal B cuenta otra cosa; el borrador de A no se mezcla.
 for (const line of draft.lines) count.confirmLine(db,{countId:draft.session.id,lineId:line.id,qty:line.product_id===acc?5:1,cost:line.snapshot_cost,present:line.unit_id?false:true,userId:admin.id});
 assert.throws(()=>count.applyCount(db,{countId:draft.session.id,reason:'Conteo ficticio',userId:admin.id,userName:admin.name,audit:()=>{},accountingRepo:null,branchId:B}),/otra sucursal/);
 const out=count.applyCount(db,{countId:draft.session.id,reason:'Conteo ficticio',userId:admin.id,userName:admin.name,audit:()=>{},accountingRepo:null,branchId:A});
 assert.ok(out.changed>=2);
 assert.equal(q(A),5); assert.equal(q(B),4); assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(acc).stock,9); // global = suma de sucursales
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_branch_movement').get().n>=3,true);
 assert.equal(db.prepare('SELECT active FROM inventory_unit_missing WHERE unit_id=?').get(u1).active,1); // faltante en A
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_unit_missing WHERE unit_id=?').get(u2).n,0);  // el equipo de B no se tocó
 assert.throws(()=>count.applyCount(db,{countId:draft.session.id,reason:'Conteo ficticio',userId:admin.id,userName:admin.name,audit:()=>{},accountingRepo:null,branchId:A}),/ya fue aplicado/);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Conteo físico por sucursal correcto');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
