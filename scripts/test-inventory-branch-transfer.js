'use strict';
// Traslados entre sucursales: cantidades, equipos, idempotencia, permisos y reservas.
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const {openBranchStock}=require('../lib/inventory-branch-opening');
const {assignTerminalBranch}=require('../lib/inventory-terminal-branch'); const {transferStock}=require('../lib/inventory-branch-transfer');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-branch-transfer-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 const admin=db.prepare("SELECT id FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get().id;
 const part=Number(DB.productsRepo.create({code:'TR-1',name:'Accesorio ficticio',cost:5,price:10,wholesale:10,stock:10,taxable:0,tax_pct:0}));
 const phone=Number(DB.productsRepo.create({code:'TR-2',name:'Equipo ficticio',cost:100,price:200,wholesale:200,stock:0,taxable:0,tax_pct:0,serialized:1}));
 DB.productUnitsRepo.setSerialized(phone,true);
 const unit=Number(DB.productUnitsRepo.create({product_id:phone,imei:'360000000000001',status:'en_stock',unit_cost:100}));
 const sold=Number(DB.productUnitsRepo.create({product_id:phone,imei:'360000000000002',status:'vendido',unit_cost:100}));
 const A=Number(db.prepare("INSERT INTO branches(name,active) VALUES('A ficticia',1)").run().lastInsertRowid);
 const B=Number(db.prepare("INSERT INTO branches(name,active) VALUES('B ficticia',1)").run().lastInsertRowid);
 const cashier=Number(db.prepare("INSERT INTO users(name,email,password,role,active) VALUES('Cajero ficticio','cajero-fict@ejemplo.test','x','cajero',1)").run().lastInsertRowid);
 assert.throws(()=>transferStock(db,{operationId:'op-antes-0001',productId:part,quantity:1,fromBranchId:A,toBranchId:B,reason:'Prueba',userId:admin}),/no está activo/);
 openBranchStock(db,A);
 const q=(p,b)=>db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=? AND branch_id=?').get(p,b)?.quantity??0;
 const base={productId:part,fromBranchId:A,toBranchId:B,reason:'Reposición de sucursal',userId:admin};
 // Cantidad: mueve saldos sin alterar el stock global y es idempotente.
 const first=transferStock(db,{...base,operationId:'op-cantidad-01',quantity:4});
 assert.equal(q(part,A),6); assert.equal(q(part,B),4); assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(part).stock,10);
 assert.equal(transferStock(db,{...base,operationId:'op-cantidad-01',quantity:4}).repeated,true); assert.equal(q(part,A),6);
 assert.throws(()=>transferStock(db,{...base,operationId:'op-cantidad-01',quantity:5}),/ya se usó/) ;
 assert.equal(first.repeated,false);
 // Insuficiente, mismo origen/destino, destino inactivo, permiso.
 assert.throws(()=>transferStock(db,{...base,operationId:'op-cantidad-02',quantity:7}),/insuficiente/); assert.equal(q(part,A),6);
 assert.throws(()=>transferStock(db,{...base,operationId:'op-cantidad-03',quantity:1,toBranchId:A}),/inválidos/);
 assert.throws(()=>transferStock(db,{...base,operationId:'op-cantidad-04',quantity:1,userId:cashier}),/No tienes permiso/);
 // Una reserva vigente impide mover lo comprometido.
 const order=DB.checkoutOrdersRepo.create({items:[{product_id:part,qty:5,unit_price:10}],terminalId:(assignTerminalBranch(db,{terminalId:'terminal-a-ficticia',branchId:A,userId:admin}),'terminal-a-ficticia'),createdBy:admin,createdByName:'Admin',customer:{id:1}});
 assert.ok(order.id);
 assert.throws(()=>transferStock(db,{...base,operationId:'op-cantidad-05',quantity:2}),/reservada/); assert.equal(q(part,A),6);
 // Equipo: cambia de sucursal; solo disponible y en el origen indicado.
 transferStock(db,{operationId:'op-equipo-0001',productId:phone,unitId:unit,fromBranchId:A,toBranchId:B,reason:'Vitrina de sucursal B',userId:admin});
 assert.equal(db.prepare('SELECT branch_id FROM inventory_branch_opening_unit WHERE unit_id=?').get(unit).branch_id,B);
 assert.throws(()=>transferStock(db,{operationId:'op-equipo-0002',productId:phone,unitId:unit,fromBranchId:A,toBranchId:B,reason:'Repetido',userId:admin}),/no está en la sucursal de origen/);
 assert.throws(()=>transferStock(db,{operationId:'op-equipo-0003',productId:phone,unitId:sold,fromBranchId:A,toBranchId:B,reason:'Vendido',userId:admin}),/disponibles/);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_branch_transfer').get().n,2);
 // Lecturas para la pantalla: existencias por sucursal (saldo y disponible) e historial.
 const admin2=require('../lib/inventory-branch-admin');
 const stock=admin2.getProductBranchStock(db,{productId:part});
 const byName=Object.fromEntries(stock.branches.map(b=>[b.name,b]));
 assert.equal(byName['A ficticia'].quantity,6); assert.equal(byName['A ficticia'].available,1); // 5 reservados
 assert.equal(byName['B ficticia'].quantity,4); assert.equal(stock.units.length,0);
 const phoneStock=admin2.getProductBranchStock(db,{productId:phone});
 assert.deepEqual(phoneStock.units.map(u=>[u.id,u.branchId]),[[unit,B]]);
 assert.equal(phoneStock.branches.find(b=>b.id===B).quantity,1);
 const history=admin2.listTransfers(db,{});
 assert.equal(history.length,2); assert.equal(history[0].from_branch,'A ficticia'); assert.equal(history[0].to_branch,'B ficticia'); assert.ok(history[0].imei);
 assert.throws(()=>admin2.getProductBranchStock(db,{productId:999999}),/no encontrado/);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Traslados entre sucursales correctos');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
