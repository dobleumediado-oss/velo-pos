'use strict';
// Producto nuevo con stock inicial cuando el inventario por sucursal está activo (base temporal, datos ficticios).
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const {openBranchStock}=require('../lib/inventory-branch-opening');
const {assignTerminalBranch}=require('../lib/inventory-terminal-branch');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-branch-initial-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 const u=db.prepare("SELECT id,name FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get();
 const user={id:u.id,name:u.name};
 const branch=Number(db.prepare("INSERT INTO branches(name,active) VALUES('Principal ficticia',1)").run().lastInsertRowid);
 openBranchStock(db,branch); assignTerminalBranch(db,{terminalId:'terminal-ficticia-1',branchId:branch,userId:user.id});
 const data=(code,stock)=>({code,name:`Producto ${code}`,cost:5,price:10,wholesale:10,stock,taxable:0,tax_pct:0});
 // Sin sucursal asignada, el stock inicial se rechaza y no queda producto a medias.
 assert.throws(()=>DB.productsRepo.create(data('INI-0',10),{}),/sucursal de inventario asignada/);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM products WHERE code='INI-0'").get().n,0);
 // Con sucursal: el stock entra como movimiento y la suma por sucursal coincide con el global.
 const id=Number(DB.productsRepo.create(data('INI-1',10),{branchId:branch}));
 assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(id).stock,10);
 assert.equal(db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=? AND branch_id=?').get(id,branch).quantity,10);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_branch_movement b JOIN inventory_movements m ON m.id=b.movement_id WHERE m.product_id=?').get(id).n,1);
 // La primera venta funciona (antes fallaba por saldo distinto al stock global).
 const item={product_id:id,product_code:'INI-1',product_name:'Producto INI-1',unit_cost:5,unit_price:10,taxable:0,tax_pct:0,qty:2};
 DB.salesRepo.create({customer:{id:1},items:[item],payment:{method:'efectivo'},session:{id:null,terminal_id:'terminal-ficticia-1'},user,type:'factura'});
 assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(id).stock,8);
 assert.equal(db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=? AND branch_id=?').get(id,branch).quantity,8);
 // Stock 0 no necesita sucursal ni movimiento.
 const zero=Number(DB.productsRepo.create(data('INI-2',0),{branchId:branch}));
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_movements WHERE product_id=?').get(zero).n,0);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok');
 console.log('Stock inicial por sucursal correcto');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
