'use strict';
// Permiso de costos: política, redacción en lecturas del catálogo, guarda de edición y costo en ventas.
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database');
const {canViewCosts}=require('../lib/user-operational-permissions');
const {guardCostUpdate}=require('../lib/cost-redaction');
const {registerCatalogReadHandlers}=require('../src/main/ipc/handlers/catalog-read');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-cost-perm-')); let db;
(async()=>{ try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 // Política: admin siempre; cajero según permiso explícito o, sin política, si administra inventario.
 assert.equal(canViewCosts({role:'admin'}),true); assert.equal(canViewCosts({role:'superadmin'}),true);
 assert.equal(canViewCosts({role:'cajero',can_manage_inventory:0}),false);
 assert.equal(canViewCosts({role:'cajero',can_manage_inventory:1}),true);
 assert.equal(canViewCosts({role:'cajero',can_manage_inventory:1,module_permissions:'{"ver_costos":false}'}),false);
 assert.equal(canViewCosts({role:'cajero',can_manage_inventory:0,module_permissions:{ver_costos:true}}),true);
 assert.equal(canViewCosts(null),false);
 // Lecturas por IPC simulado: sin identidad o sin permiso los costos son null (nunca 0).
 const handlers={}; const ipcMain={handle:(name,fn)=>{handlers[name]=fn;}};
 const allowedIds=new Set([1]);
 registerCatalogReadHandlers({ipcMain,productsRepo:DB.productsRepo,productUnitsRepo:DB.productUnitsRepo,getDb:()=>db,canViewCosts:id=>allowedIds.has(id)});
 const admin=db.prepare("SELECT id FROM users WHERE role IN ('admin','superadmin') LIMIT 1").get().id; allowedIds.clear(); allowedIds.add(admin);
 const product=Number(DB.productsRepo.create({code:'CP-1',name:'Producto ficticio',cost:7,price:20,wholesale:15,stock:3,taxable:0,tax_pct:0}));
 const phone=Number(DB.productsRepo.create({code:'CP-2',name:'Equipo ficticio',cost:0,price:200,wholesale:200,stock:0,taxable:0,tax_pct:0,serialized:1}));
 DB.productUnitsRepo.setSerialized(phone,true);
 DB.productUnitsRepo.create({product_id:phone,imei:'380000000000001',status:'en_stock',unit_cost:90});
 const row=list=>list.find(r=>r.id===product);
 assert.equal(row(await handlers['products:getAll']({}, {requestUserId:admin})).cost,7);
 for (const who of [undefined,{requestUserId:999999}]) {
  const hidden=row(await handlers['products:getAll']({}, who));
  assert.equal(hidden.cost,null); assert.equal(hidden.effective_cost,null); assert.equal(hidden.effective_inventory_value,null);
  assert.equal(hidden.price,20); assert.equal(hidden.stock,3); // lo comercial sigue visible
 }
 assert.equal((await handlers['productUnits:listForProduct']({}, {productId:phone,requestUserId:admin})).data[0].unit_cost,90);
 assert.equal((await handlers['productUnits:listForProduct']({}, {productId:phone})).data[0].unit_cost,null);
 assert.equal((await handlers['productUnits:findByImei']({}, {imei:'380000000000001'})).data.unit_cost,null);
 // Edición: sin permiso el costo se conserva aunque el cliente mande otro.
 const before=DB.productsRepo.getById(product);
 assert.equal(guardCostUpdate(false,before,{name:'X',cost:0}).cost,7); assert.equal(guardCostUpdate(true,before,{cost:9}).cost,9);
 // Venta: si el cliente no conoce el costo (0), el servidor usa el del producto fungible.
 const user=db.prepare("SELECT id,name,role FROM users WHERE id=?").get(admin);
 const sale=DB.salesRepo.create({customer:{id:1},user,type:'factura',session:null,payment:{method:'efectivo'},
   items:[{product_id:product,product_code:'CP-1',product_name:'Producto ficticio',qty:1,unit_price:20,unit_cost:0,taxable:0,tax_pct:0}]});
 assert.equal(db.prepare('SELECT unit_cost FROM sale_items WHERE sale_id=?').get(sale.saleId).unit_cost,7);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Permiso de costos correcto');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); } })().catch(e=>{ console.error(e); process.exit(1); });
