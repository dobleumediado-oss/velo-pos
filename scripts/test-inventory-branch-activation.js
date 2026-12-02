'use strict';
// Activación del inventario por sucursal: migración, estado, reconciliación, confirmación y verificación.
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const admin=require('../lib/inventory-branch-admin');
const {branchModeActive}=require('../lib/inventory-terminal-branch');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-branch-activation-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 const exists=n=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(n);
 // La migración crea el esquema pero NO activa el modelo ni toca existencias.
 for (const t of ['inventory_branch_opening','inventory_branch_opening_unit','inventory_branch_reservation','inventory_branch_movement','inventory_terminal_branch','inventory_branch_opening_state']) assert.ok(exists(t),t);
 assert.equal(branchModeActive(db),false);
 assert.ok(db.prepare("SELECT 1 FROM db_migrations WHERE version='1.67.1-inventory-branch-schema'").get());
 const adminRow=db.prepare("SELECT id,name FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get();
 const cashier=Number(db.prepare("INSERT INTO users(name,email,password,role,active) VALUES('Cajero ficticio','cajero-act@ejemplo.test','x','cajero',1)").run().lastInsertRowid);
 const user={id:adminRow.id,name:adminRow.name,role:'admin'};
 const part=Number(DB.productsRepo.create({code:'AC-1',name:'Accesorio ficticio',cost:5,price:10,wholesale:10,stock:10,taxable:0,tax_pct:0}));
 const phone=Number(DB.productsRepo.create({code:'AC-2',name:'Equipo ficticio',cost:100,price:200,wholesale:200,stock:0,taxable:0,tax_pct:0,serialized:1}));
 DB.productUnitsRepo.setSerialized(phone,true);
 const unit=Number(DB.productUnitsRepo.create({product_id:phone,imei:'390000000000001',status:'en_stock',unit_cost:100}));
 // Equipos en taller o devueltos al activar también quedan en la sucursal; los vendidos no.
 const held=Number(DB.productUnitsRepo.create({product_id:phone,imei:'390000000000002',status:'servicio',unit_cost:100}));
 const returned=Number(DB.productUnitsRepo.create({product_id:phone,imei:'390000000000003',status:'devuelto',unit_cost:100}));
 const soldUnit=Number(DB.productUnitsRepo.create({product_id:phone,imei:'390000000000004',status:'vendido',unit_cost:100}));
 // Una reserva de preventa ANTES de activar (sin sucursal) y una caja de otra terminal.
 const order=DB.checkoutOrdersRepo.create({items:[{product_id:part,qty:4,unit_price:10}],terminalId:'terminal-previa-01',createdBy:user.id,createdByName:user.name,customer:{id:1}});
 DB.cashRepo.open({userId:user.id,cajero:user.name,openAmount:100,openBills:{},terminalId:'terminal-caja-0002'});
 const before=admin.getOpeningStatus(db,{currentTerminalId:'terminal-actual-003'});
 assert.equal(before.active,false); assert.equal(before.canOpen,false); // sin sucursal activa
 assert.deepEqual(before.reservations.map(r=>[r.kind,r.reference]),[['checkout',order.number]]);
 assert.deepEqual(before.terminals.map(t=>t.terminalId),['terminal-actual-003','terminal-caja-0002']);
 const branch=Number(db.prepare("INSERT INTO branches(name,active) VALUES('Principal ficticia',1)").run().lastInsertRowid);
 assert.equal(admin.getOpeningStatus(db).canOpen,true);
 // Confirmación y permisos.
 assert.throws(()=>admin.activateInventoryBranches(db,{branchId:branch,userId:user.id,confirm:'si'}),/Escribe ACTIVAR/);
 assert.throws(()=>admin.activateInventoryBranches(db,{branchId:branch,userId:cashier,confirm:'ACTIVAR'}),/Solo un administrador/);
 assert.throws(()=>admin.activateInventoryBranches(db,{branchId:branch+99,userId:user.id,confirm:'ACTIVAR'}),/activa/);
 assert.equal(branchModeActive(db),false);
 // Reconciliación: reservas por encima de la existencia bloquean la apertura sin cambiar nada.
 db.prepare('UPDATE products SET stock=2 WHERE id=?').run(part);
 assert.equal(admin.getOpeningStatus(db).reconciliation.ok,false);
 assert.throws(()=>admin.activateInventoryBranches(db,{branchId:branch,userId:user.id,confirm:'ACTIVAR'}),/revisar existencias o reservas/);
 assert.equal(branchModeActive(db),false); assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_branch_opening').get().n,0);
 db.prepare('UPDATE products SET stock=10 WHERE id=?').run(part);
 // Activación.
 const result=admin.activateInventoryBranches(db,{branchId:branch,userId:user.id,confirm:'ACTIVAR',currentTerminalId:'terminal-actual-003'});
 assert.equal(result.reservations,1); assert.equal(result.terminals,2); assert.equal(branchModeActive(db),true);
 assert.equal(db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=? AND branch_id=?').get(part,branch).quantity,10);
 assert.equal(db.prepare('SELECT branch_id FROM inventory_branch_opening_unit WHERE unit_id=?').get(unit).branch_id,branch);
 for (const id of [held,returned]) assert.equal(db.prepare('SELECT branch_id FROM inventory_branch_opening_unit WHERE unit_id=?').get(id).branch_id,branch);
 assert.equal(db.prepare('SELECT 1 FROM inventory_branch_opening_unit WHERE unit_id=?').get(soldUnit),undefined);
 assert.equal(db.prepare("SELECT branch_id FROM inventory_branch_reservation WHERE kind='checkout'").get().branch_id,branch);
 assert.ok(db.prepare("SELECT 1 FROM audit_logs WHERE action='inventario_sucursal_activado'").get());
 // La reserva previa se cobra desde cualquiera de las terminales asignadas y consume su reserva.
 const sale=DB.salesRepo.create({customer:{id:1},user:{id:user.id,name:user.name},type:'factura',session:{id:null,terminal_id:'terminal-caja-0002'},
   payment:{method:'efectivo',checkoutOrderId:order.id},items:[{product_id:part,product_code:'AC-1',product_name:'Accesorio ficticio',qty:4,unit_price:10,taxable:0,tax_pct:0}]});
 assert.ok(sale.saleId); assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(part).stock,6);
 // Estado final y no repetible.
 const after=admin.getOpeningStatus(db); assert.equal(after.active,true); assert.equal(after.openedBranchId,branch);
 assert.ok(after.terminals.every(t=>t.branchId===branch));
 assert.throws(()=>admin.activateInventoryBranches(db,{branchId:branch,userId:user.id,confirm:'ACTIVAR'}),/ya fue realizada/);
 const second=Number(db.prepare("INSERT INTO branches(name,active) VALUES('Segunda ficticia',1)").run().lastInsertRowid);
 admin.assignKnownTerminal(db,{terminalId:'terminal-caja-0002',branchId:second,userId:user.id});
 assert.equal(db.prepare('SELECT branch_id FROM inventory_terminal_branch WHERE terminal_id=?').get('terminal-caja-0002').branch_id,second);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Activación del inventario por sucursal correcta');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
