'use strict';
// Ventas, órdenes de cobro y compras con inventario por sucursal (base temporal, datos ficticios).
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const {openBranchStock}=require('../lib/inventory-branch-opening');
const {assignTerminalBranch}=require('../lib/inventory-terminal-branch');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-branch-sales-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 const u=db.prepare("SELECT id,name FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get();
 const user={id:u.id,name:u.name};
 const product=Number(DB.productsRepo.create({code:'BR-SAL',name:'Producto ficticio',cost:5,price:10,wholesale:10,stock:10,taxable:0,tax_pct:0}));
 const item={product_id:product,product_code:'BR-SAL',product_name:'Producto ficticio',unit_cost:5,unit_price:10,taxable:0,tax_pct:0,qty:1};
 const branch=Number(db.prepare("INSERT INTO branches(name,active) VALUES('Principal ficticia',1)").run().lastInsertRowid);
 openBranchStock(db,branch);
 const TERM='terminal-ficticia-1', OTHER='terminal-sin-sucursal';
 assignTerminalBranch(db,{terminalId:TERM,branchId:branch,userId:user.id});
 const qty=()=>db.prepare('SELECT quantity FROM inventory_branch_opening WHERE product_id=? AND branch_id=?').get(product,branch).quantity;
 const stock=()=>db.prepare('SELECT stock FROM products WHERE id=?').get(product).stock;
 const sales=()=>db.prepare('SELECT COUNT(*) n FROM sales').get().n;
 const sell=(term,extra={})=>DB.salesRepo.create({customer:{id:1},items:[item],payment:{method:'efectivo',...extra},session:{id:null,terminal_id:term},user,type:'factura'});

 // Venta con terminal asignada: baja el saldo de la sucursal y deja movimiento trazable.
 const s1=sell(TERM);
 assert.equal(stock(),9); assert.equal(qty(),9);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM inventory_branch_movement b JOIN inventory_movements m ON m.id=b.movement_id WHERE m.sale_id=?').get(s1.saleId).n,1);
 // Terminal sin sucursal o sin identidad: la venta completa se revierte.
 const before=sales();
 assert.throws(()=>sell(OTHER),/sucursal activa asignada/);
 assert.throws(()=>sell(null),/no tiene identidad/);
 assert.equal(sales(),before); assert.equal(stock(),9); assert.equal(qty(),9);

 // Orden de cobro: reserva en la sucursal de la terminal y disponibilidad por sucursal.
 const orderItem={product_id:product,qty:8,unit_price:10};
 const order=DB.checkoutOrdersRepo.create({items:[orderItem],terminalId:TERM,createdBy:user.id,createdByName:user.name,customer:{id:1}});
 assert.equal(db.prepare("SELECT COUNT(*) n FROM inventory_branch_reservation WHERE kind='checkout'").get().n,1);
 assert.throws(()=>DB.checkoutOrdersRepo.create({items:[{...orderItem,qty:2}],terminalId:TERM,createdBy:user.id,createdByName:user.name,customer:{id:1}}),/Disponible insuficiente/);
 assert.throws(()=>DB.checkoutOrdersRepo.create({items:[orderItem],terminalId:OTHER,createdBy:user.id,createdByName:user.name,customer:{id:1}}),/sucursal activa asignada/);
 // Una venta mostrador no puede tocar lo reservado.
 assert.throws(()=>DB.salesRepo.create({customer:{id:1},items:[{...item,qty:2}],payment:{method:'efectivo'},session:{id:null,terminal_id:TERM},user,type:'factura'}),/insuficiente|reservada/);
 assert.equal(stock(),9);
 // Cobro de la orden: consume la reserva y descuenta una sola vez.
 const sold=DB.salesRepo.create({customer:{id:1},items:[{...item,qty:8}],payment:{method:'efectivo',checkoutOrderId:order.id},session:{id:null,terminal_id:TERM},user,type:'factura'});
 assert.equal(stock(),1); assert.equal(qty(),1);
 assert.equal(db.prepare("SELECT consumed_quantity FROM inventory_branch_reservation WHERE kind='checkout'").get().consumed_quantity,8);
 assert.ok(sold.saleId);

 // Compra recibida en la sucursal de la terminal.
 const po=DB.purchasesRepo.create({supplierId:null,supplierName:'Proveedor ficticio',items:[{product_id:product,product_code:'BR-SAL',product_name:'Producto ficticio',unit_cost:5,qty_ordered:4}],notes:'',userId:user.id,cajero:user.name});
 const poId=po.id||po.poId||po;
 const poItem=db.prepare('SELECT id FROM purchase_items WHERE purchase_order_id=?').get(poId);
 DB.purchasesRepo.receive(poId,{items:[{id:poItem.id,qty_received:4,unit_cost:5}],userId:user.id,userName:user.name,costs:{},terminalId:TERM});
 assert.equal(stock(),5); assert.equal(qty(),5);
 // Eliminar cotización con salida previa regresa a la sucursal de la salida.
 // El conteo físico global queda bloqueado mientras el modelo por sucursal esté activo.
 assert.throws(()=>require('../lib/inventory-count').applyCount(db,{countId:1,reason:'Ensayo',userId:user.id,userName:user.name}),/conteo físico por sucursal/);
 assert.equal(stock(),5);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok');
 console.log('Ventas, órdenes de cobro y compras por sucursal correctas');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
