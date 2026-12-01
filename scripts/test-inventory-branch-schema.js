'use strict';
const fs=require('fs'), os=require('os'), path=require('path'), assert=require('assert/strict');
const DB=require('../database'); const {openBranchStock}=require('../lib/inventory-branch-opening');
const {applyBranchStockDelta}=require('../lib/inventory-branch-stock');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-branch-schema-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 const branch=Number(db.prepare("INSERT INTO branches(name,active) VALUES('Principal ficticia',1)").run().lastInsertRowid);
 const product=Number(db.prepare("INSERT INTO products(code,name,stock,cost,price) VALUES('SBX-BRANCH','Producto ficticio',3,1,2)").run().lastInsertRowid);
 const user=db.prepare('SELECT id FROM users LIMIT 1').get().id;
 const order=Number(db.prepare("INSERT INTO checkout_orders(created_by,expires_at) VALUES(?,datetime('now','localtime','+1 day'))").run(user).lastInsertRowid);
 const item=Number(db.prepare("INSERT INTO checkout_order_items(order_id,product_id,product_name,qty) VALUES(?,?,?,1)").run(order,product,'Producto ficticio').lastInsertRowid);
 assert.throws(()=>openBranchStock(db,branch),/Asigna cada reserva/);
 openBranchStock(db,branch,{[`checkout:${item}`]:branch});
 assert.equal(db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=?').get(product).quantity,3);
 assert.equal(db.prepare("SELECT branch_id FROM inventory_branch_reservation WHERE kind='checkout' AND source_id=?").get(item).branch_id,branch);
 assert.throws(()=>applyBranchStockDelta(db,{productId:product,branchId:branch,delta:1,type:'entrada',reason:'Ensayo'}),/transacción/);
 const movement=db.transaction(()=>applyBranchStockDelta(db,{productId:product,branchId:branch,delta:-1,type:'salida',reason:'Ensayo ficticio'}))();
 assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(product).stock,2);
 assert.equal(db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=?').get(product).quantity,2);
 assert.equal(db.prepare('SELECT branch_id FROM inventory_branch_movement WHERE movement_id=?').get(movement.movementId).branch_id,branch);
 const extra=Number(db.prepare("INSERT INTO checkout_order_items(order_id,product_id,product_name,qty) VALUES(?,?,?,1)").run(order,product,'Reserva adicional ficticia').lastInsertRowid);
 assert.throws(()=>db.transaction(()=>applyBranchStockDelta(db,{productId:product,branchId:branch,delta:-1,type:'salida',reason:'Ensayo ficticio'}))(),/reservas sin sucursal/);
 db.prepare('DELETE FROM checkout_order_items WHERE id=?').run(extra);
 assert.throws(()=>db.transaction(()=>applyBranchStockDelta(db,{productId:product,branchId:branch,delta:-2,type:'salida',reason:'Ensayo ficticio'}))(),/reservada/);
 assert.throws(()=>db.transaction(()=>applyBranchStockDelta(db,{productId:product,branchId:branch,delta:-3,type:'salida',reason:'Ensayo ficticio'}))(),/Stock insuficiente/);
 assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(product).stock,2);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Esquema temporal: apertura e integridad correctas');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
