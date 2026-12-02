'use strict';
// Equipos serializados (IMEI) con inventario por sucursal (base temporal, datos ficticios).
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const {openBranchStock}=require('../lib/inventory-branch-opening');
const {assignTerminalBranch}=require('../lib/inventory-terminal-branch');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-branch-units-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 const u=db.prepare("SELECT id,name,role FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get(); const user={id:u.id,name:u.name,role:u.role};
 const product=Number(DB.productsRepo.create({code:'SR-1',name:'Equipo ficticio',cost:100,price:200,wholesale:200,stock:0,taxable:0,tax_pct:0,serialized:1}));
 DB.productUnitsRepo.setSerialized(product,true);
 const old=Number(DB.productUnitsRepo.create({product_id:product,imei:'350000000000001',status:'en_stock',unit_cost:100}));
 const branchA=Number(db.prepare("INSERT INTO branches(name,active) VALUES('Principal ficticia',1)").run().lastInsertRowid);
 const branchB=Number(db.prepare("INSERT INTO branches(name,active) VALUES('Segunda ficticia',1)").run().lastInsertRowid);
 openBranchStock(db,branchA);
 assignTerminalBranch(db,{terminalId:'terminal-a-ficticia',branchId:branchA,userId:user.id});
 assignTerminalBranch(db,{terminalId:'terminal-b-ficticia',branchId:branchB,userId:user.id});
 const branchOf=id=>db.prepare('SELECT branch_id FROM inventory_branch_opening_unit WHERE unit_id=?').get(id)?.branch_id;
 assert.equal(branchOf(old),branchA); // la apertura asignó el equipo existente
 // Alta sin sucursal: rechazada y sin rastro.
 assert.throws(()=>DB.productUnitsRepo.create({product_id:product,imei:'350000000000002'}),/sucursal de inventario asignada/);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM product_units WHERE imei='350000000000002'").get().n,0);
 // Lote en la terminal B: toda la unidad queda en su sucursal; un duplicado revierte el lote.
 const batch=DB.productUnitsRepo.createMany(product,[{imei:'350000000000003'},{imei:'350000000000004'}],{branchId:branchB});
 assert.ok(batch.every(id=>branchOf(id)===branchB));
 assert.throws(()=>DB.productUnitsRepo.createMany(product,[{imei:'350000000000005'},{imei:'350000000000003'}],{branchId:branchB}),/ya está registrado|repetido/);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM product_units WHERE imei='350000000000005'").get().n,0);
 // Venta: el equipo solo se vende desde su sucursal.
 const sale=(unit,term)=>DB.salesRepo.create({customer:{id:1},user,type:'factura',session:{id:null,terminal_id:term},payment:{method:'efectivo'},
   items:[{product_id:product,product_code:'SR-1',product_name:'Equipo ficticio',qty:1,unit_price:200,unit_cost:100,taxable:0,tax_pct:0,product_unit_id:unit}]});
 const salesBefore=db.prepare('SELECT COUNT(*) n FROM sales').get().n;
 assert.throws(()=>sale(old,'terminal-b-ficticia'),/otra sucursal/);
 assert.equal(db.prepare('SELECT status FROM product_units WHERE id=?').get(old).status,'en_stock');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM sales').get().n,salesBefore);
 const sold=sale(old,'terminal-a-ficticia');
 assert.equal(db.prepare('SELECT status FROM product_units WHERE id=?').get(old).status,'vendido');
 // Anular reintegra el equipo a su sucursal original; sin sucursal conocida se rechaza.
 DB.salesRepo.cancel(sold.saleId,'Anulación ficticia',user.id,user.name);
 assert.equal(db.prepare('SELECT status FROM product_units WHERE id=?').get(old).status,'en_stock'); assert.equal(branchOf(old),branchA);
 const legacy=Number(db.prepare("INSERT INTO product_units(product_id,imei,status,unit_cost) VALUES(?,?,'vendido',50)").run(product,'350000000000009').lastInsertRowid);
 const legacySale=Number(db.prepare('INSERT INTO sales(subtotal,total,type) VALUES(0,0,?)').run('factura').lastInsertRowid);
 db.prepare('UPDATE product_units SET sale_id=? WHERE id=?').run(legacySale,legacy);
 db.prepare('INSERT INTO sale_items(sale_id,product_id,product_code,product_name,unit_price,qty,subtotal,product_unit_id) VALUES(?,?,?,?,?,?,?,?)').run(legacySale,product,'SR-1','Equipo ficticio',0,1,0,legacy);
 assert.throws(()=>DB.salesRepo.cancel(legacySale,'Anulación ficticia',user.id,user.name),/sucursal de inventario verificable/);
 assert.equal(db.prepare('SELECT status FROM product_units WHERE id=?').get(legacy).status,'vendido');
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Equipos serializados por sucursal correctos');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
