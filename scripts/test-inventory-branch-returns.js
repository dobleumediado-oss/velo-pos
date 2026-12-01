'use strict';
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const {openBranchStock}=require('../lib/inventory-branch-opening');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-branch-returns-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 const userRow=db.prepare("SELECT id,name FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get();
 const user={id:userRow.id,name:userRow.name};
 const product=Number(DB.productsRepo.create({code:'BR-RET',name:'Producto ficticio',cost:5,price:10,wholesale:10,stock:5,taxable:0,tax_pct:0}));
 const item={product_id:product,product_code:'BR-RET',product_name:'Producto ficticio',unit_cost:5,unit_price:10,taxable:0,tax_pct:0,qty:1};
 const sale=()=>DB.salesRepo.create({customer:{id:1},items:[item],payment:{method:'efectivo'},session:null,user,type:'factura'});
 const known=sale(), unknown=sale();
 const branch=Number(db.prepare("INSERT INTO branches(name,active) VALUES('Principal ficticia',1)").run().lastInsertRowid);
 openBranchStock(db,branch);
 const original=db.prepare("SELECT id FROM inventory_movements WHERE sale_id=? AND product_id=? AND type='salida'").get(known.saleId,product);
 db.prepare('INSERT INTO inventory_branch_movement(movement_id,branch_id,quantity_before,quantity_after) VALUES(?,?,?,?)').run(original.id,branch,5,4);
 const before=db.prepare('SELECT stock FROM products WHERE id=?').get(product).stock;
 assert.throws(()=>DB.returnsRepo.create({originalSaleId:unknown.saleId,items:[item],session:null,user,reason:'Devolución ficticia'}),/no tiene sucursal/);
 assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(product).stock,before);
 const ret=DB.returnsRepo.create({originalSaleId:known.saleId,items:[item],session:null,user,reason:'Devolución ficticia'});
 assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(product).stock,before+1);
 assert.equal(db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=? AND branch_id=?').get(product,branch).quantity,before+1);
 DB.returnsRepo.cancel(ret.returnId,'Anulación ficticia',user.id,user.name);
 assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(product).stock,before);
 DB.salesRepo.cancel(known.saleId,'Anulación ficticia',user.id,user.name);
 assert.equal(db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=? AND branch_id=?').get(product,branch).quantity,before+1);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Devoluciones y anulaciones por sucursal correctas');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
