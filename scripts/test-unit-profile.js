'use strict';
// Ficha 360° de un equipo: datos reales, costos solo con permiso y sin inventar valores (datos ficticios).
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const DB=require('../database'); const {getUnitProfile}=require('../lib/unit-profile'); const L=require('../lib/unit-lifecycle');
const {openBranchStock}=require('../lib/inventory-branch-opening'); const {assignTerminalBranch}=require('../lib/inventory-terminal-branch');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'velo-unit-profile-')); let db;
try {
 db=DB.initDB(directory); require('../versioning').initVersioning(db,directory);
 const u=db.prepare("SELECT id,name FROM users WHERE active=1 AND role IN ('admin','superadmin') LIMIT 1").get(); const admin={id:u.id,name:u.name,role:'admin'};
 const product=Number(DB.productsRepo.create({code:'FI-1',name:'Equipo ficticio',brand:'Marca',model:'M1',cost:0,price:1180,wholesale:1000,stock:0,taxable:1,tax_pct:18,serialized:1}));
 DB.productUnitsRepo.setSerialized(product,true);
 // Compra recibida con el equipo (proveedor y OC reales en la ficha).
 const po=DB.purchasesRepo.create({supplierId:null,supplierName:'Proveedor ficticio',items:[{product_id:product,product_code:'FI-1',product_name:'Equipo ficticio',unit_cost:600,qty_ordered:1}],notes:'',userId:admin.id,cajero:admin.name});
 const poId=po.poId||po.id; const item=db.prepare('SELECT id FROM purchase_items WHERE purchase_order_id=?').get(poId);
 DB.purchasesRepo.receive(poId,{items:[{id:item.id,qty_received:1,unit_cost:600,units:[{imei:'410000000000001',condition:'usado',color:'Negro',capacity:'128 GB',battery_health:88}]}],userId:admin.id,userName:admin.name,costs:{}});
 let unit=db.prepare("SELECT id FROM product_units WHERE imei='410000000000001'").get();
 if(!unit){ unit={id:Number(DB.productUnitsRepo.create({product_id:product,imei:'410000000000001',condition:'usado',color:'Negro',capacity:'128 GB',battery_health:88,status:'en_stock',unit_cost:600,purchase_order_id:poId,supplier_warranty_until:'2099-01-01'}))}; }
 const id=unit.id;
 db.prepare("UPDATE product_units SET unit_cost=600,purchase_order_id=?,supplier_warranty_until='2099-01-01' WHERE id=?").run(poId,id);
 // Sin permiso: ningún costo, margen ni precio neto de venta sale del servidor.
 let p=getUnitProfile(db,{unitId:id,canViewCosts:false});
 assert.equal(p.costs.visible,false); assert.deepEqual(Object.keys(p.costs),['visible']);
 assert.equal(p.unit.imei,'410000000000001'); assert.equal(p.unit.stateLabel,'Disponible'); assert.equal(p.specs.batteryHealth,88); assert.equal(p.specs.condition,'usado');
 assert.equal(p.commercial.purchase.supplier.toLowerCase(),'proveedor ficticio'); assert.equal(p.commercial.purchase.orderId,poId);
 assert.equal(p.warranty.supplierState,'vigente'); assert.equal(p.warranty.customerState,null); assert.equal(p.unit.location,null);
 assert.equal(JSON.stringify(p).includes('"unitCost"'),false);
 // Con permiso: costo registrado, precio neto (sin ITBIS), margen y markup potenciales.
 p=getUnitProfile(db,{unitId:id,canViewCosts:true});
 assert.equal(p.costs.unitCost,600); assert.equal(p.costs.listPriceGross,1180); assert.equal(p.costs.listPriceNet,1000);
 assert.equal(p.costs.potentialProfit,400); assert.equal(p.costs.marginPct,40); assert.equal(p.costs.markupPct,66.67);
 assert.match(p.costs.note,/No es una ganancia realizada/);
 // Venta: historial comercial y ganancia realizada solo con permiso.
 const sold=DB.salesRepo.create({customer:{id:1},user:admin,type:'factura',session:null,payment:{method:'efectivo'},
   items:[{product_id:product,product_code:'FI-1',product_name:'Equipo ficticio',qty:1,unit_price:1000,unit_cost:600,taxable:1,tax_pct:18,product_unit_id:id}]});
 p=getUnitProfile(db,{unitId:id,canViewCosts:true});
 assert.equal(p.unit.state,'vendido'); assert.equal(p.commercial.sales.length,1); assert.equal(p.commercial.sales[0].saleId,sold.saleId);
 assert.equal(typeof p.commercial.sales[0].realizedProfit,'number'); assert.equal(p.warranty.customerUntil,null); // la garantía no nace de la compra
 const hidden=getUnitProfile(db,{unitId:id,canViewCosts:false}); assert.equal(hidden.commercial.sales[0].netPrice,null); assert.equal('realizedProfit' in hidden.commercial.sales[0],false);
 // Estados, garantía y auditoría: los eventos y el usuario salen reales.
 L.transition(db,{unitId:id,toState:'en_garantia',reason:'Cliente reclama garantía',userId:admin.id});
 db.prepare("INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail) VALUES(?,?,?,?,?,?)").run(admin.id,admin.name,'equipo_cambio_estado','product_units',id,'en_garantia | Cliente reclama garantía');
 p=getUnitProfile(db,{unitId:id,canViewCosts:false});
 assert.equal(p.unit.state,'en_garantia'); assert.equal(p.warranty.claims,1); assert.ok(p.movements.events.some(e=>e.to_state==='en_garantia'&&e.user_name===admin.name)); assert.equal(p.audit.length,1);
 // Taller: las órdenes reales del equipo aparecen como diagnóstico/reparaciones.
 DB.salesRepo.cancel(sold.saleId,'Anulación ficticia',admin.id,admin.name);
 const tech=DB.serviceOrdersRepo.saveTechnician({name:'Técnico ficticio',specialty:'Celulares',commission_pct:0});
 const order=DB.serviceOrdersRepo.create({customer_id:1,product_unit_id:id,device_desc:'Equipo ficticio',imei:'410000000000001',problem:'No carga',intake_condition:'ok',accessories_received:[],
   intake_checklist:{power:'funciona',charge:'funciona',physical:[],authorizations:{diagnosis:true,disassembly:true,data_risk:true,no_password:true}},privacy_consent:true,notes:'',service_technician_id:tech},admin);
 p=getUnitProfile(db,{unitId:id,canViewCosts:false});
 assert.equal(p.repairs.length,1); assert.equal(p.repairs[0].number,order.number); assert.equal(p.unit.state,'en_reparacion'); assert.ok(p.unit.blockedBy);
 // Ubicación por sucursal cuando el modelo está activo.
 const branch=Number(db.prepare("INSERT INTO branches(name,active) VALUES('Principal ficticia',1)").run().lastInsertRowid);
 openBranchStock(db,branch); p=getUnitProfile(db,{unitId:id,canViewCosts:false}); assert.equal(p.unit.location.branch,'Principal ficticia');
 // Lo no capturado es null, no cero; un equipo inexistente da un error genérico.
 const bare=Number(DB.productUnitsRepo.create({product_id:product,serial:'SN-FICT-1',status:'en_stock',unit_cost:0},{branchId:branch}));
 p=getUnitProfile(db,{unitId:bare,canViewCosts:false}); assert.equal(p.specs.batteryHealth,null); assert.equal(p.specs.color,null); assert.equal(p.specs.capacity,null); assert.equal(p.commercial.purchase,null);
 assert.throws(()=>getUnitProfile(db,{unitId:999999}),/Equipo no encontrado/);
 assert.equal(p.sections.photosAndDocuments,false);
 assert.equal(db.pragma('integrity_check',{simple:true}),'ok'); console.log('Ficha 360° del equipo correcta');
} finally { if(db) db.close(); fs.rmSync(directory,{recursive:true,force:true}); }
